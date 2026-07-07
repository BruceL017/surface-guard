import { existsSync, readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { chromium, expect, test, type BrowserContext, type Page, type Worker } from "@playwright/test";
import { startLabServer } from "../../lab/server/index.ts";

const extensionDir = resolve("dist");
const contentScriptId = "surface-guard-main-world";
const policyStorageKey = "policy";

interface HostAccessRequestResult {
  granted: boolean;
  error: string | null;
}

declare const chrome: {
  permissions: {
    contains(details: { origins: string[] }): Promise<boolean>;
    request(details: { origins: string[] }, callback: (granted: boolean) => void): void;
    remove(details: { origins: string[] }, callback: (removed: boolean) => void): void;
  };
  runtime: {
    lastError?: { message?: string };
    sendMessage(message: unknown, callback: (response?: { ok?: boolean; error?: string }) => void): void;
  };
  scripting: {
    getRegisteredContentScripts(filter?: { ids?: string[] }): Promise<unknown[]>;
  };
  storage: {
    local: {
      set(items: Record<string, unknown>, callback?: () => void): void;
    };
  };
};

test.describe("extension boundaries and main-world behavior", () => {
  test("fresh install is inert until host access and policy enable it", async () => {
    test.skip(!hasBuiltExtension(), "Built extension files are not present in dist/.");

    const lab = await startLabServer();
    const userDataDir = await mkdtemp(join(tmpdir(), "fg-e2e-"));
    let context: BrowserContext | undefined;

    try {
      context = await chromium.launchPersistentContext(userDataDir, {
        headless: false,
        args: [
          `--disable-extensions-except=${extensionDir}`,
          `--load-extension=${extensionDir}`
        ]
      });
      const serviceWorker = await waitForServiceWorker(context);

      await expectRegisteredScripts(serviceWorker, []);

      const page = await context.newPage();
      await page.goto(`${lab.origin}/canvas.html`);

      const result = await page.evaluate(() => {
        const probe = (globalThis as unknown as {
          __fgProbe: Record<string, () => unknown>;
        }).__fgProbe;

        const pixels = probe["canvas.getImageData.small"]() as number[];
        const dataUrl = probe["canvas.toDataURL.small"]() as string;

        return {
          allPixelsZero: pixels.every((pixel) => pixel === 0),
          dataUrl
        };
      });

      expect(result.allPixelsZero).toBe(false);
      expect(result.dataUrl).not.toBe(
        "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII="
      );
      await expectRegisteredScripts(serviceWorker, []);
    } finally {
      if (context) {
        await context.close();
      }
      await lab.close();
      await rm(userDataDir, { force: true, recursive: true });
    }
  });

  test("built extension with granted host access registers and protects page-world probes", async () => {
    test.skip(!hasBuiltExtension(), "Built extension files are not present in dist/.");

    const lab = await startLabServer();
    const otherLab = await startLabServer();
    const userDataDir = await mkdtemp(join(tmpdir(), "fg-e2e-real-"));
    let context: BrowserContext | undefined;

    try {
      context = await chromium.launchPersistentContext(userDataDir, {
        headless: false,
        args: [
          `--disable-extensions-except=${extensionDir}`,
          `--load-extension=${extensionDir}`
        ]
      });
      const serviceWorker = await waitForServiceWorker(context);

      await expectRegisteredScripts(serviceWorker, []);

      const hostAccess = await ensureHostAccess(context, serviceWorker, lab.origin);
      expect(
        hostAccess.granted,
        hostAccess.error
          ?? "Chrome did not grant optional host permissions required for the real extension test."
      ).toBe(true);

      await enableProtectionPolicy(context, serviceWorker, lab.origin);
      await expectRealMainWorldRegistration(serviceWorker, lab.origin);

      const page = await context.newPage();
      await page.goto(`${lab.origin}/canvas.html?real-extension=1`);

      const canvasResult = await page.evaluate(() => {
        const probe = (globalThis as unknown as {
          __fgProbe: Record<string, () => unknown>;
        }).__fgProbe;

        const pixels = probe["canvas.getImageData.small"]() as number[];
        const dataUrl = probe["canvas.toDataURL.small"]() as string;

        return {
          allPixelsZero: pixels.every((pixel) => pixel === 0),
          dataUrl
        };
      });

      expect(canvasResult.allPixelsZero).toBe(true);
      expect(canvasResult.dataUrl).toBe(await transparentPixelDataUrl(page));

      await page.goto(`${lab.origin}/webgl.html?real-extension=1`);
      const webglResult = await page.evaluate(() => {
        const probe = (globalThis as unknown as {
          __fgProbe: Record<string, () => unknown>;
        }).__fgProbe;

        return {
          debugInfo: probe["webgl.debugRendererInfo"](),
          readPixels: probe["webgl.readPixels.small"]()
        };
      });

      expect(webglResult.debugInfo).toEqual({
        supported: true,
        hasDebugRendererInfo: false
      });
      expect((webglResult.readPixels as { supported: boolean; pixels: number[] }).supported).toBe(true);
      expect((webglResult.readPixels as { pixels: number[] }).pixels.every((pixel) => pixel === 0)).toBe(true);

      const otherPage = await context.newPage();
      await otherPage.goto(`${otherLab.origin.replace("127.0.0.1", "localhost")}/canvas.html?real-extension=1`);
      const unprotectedResult = await otherPage.evaluate(() => {
        const probe = (globalThis as unknown as {
          __fgProbe: Record<string, () => unknown>;
        }).__fgProbe;

        const pixels = probe["canvas.getImageData.small"]() as number[];
        return {
          allPixelsZero: pixels.every((pixel) => pixel === 0),
        };
      });

      expect(unprotectedResult.allPixelsZero).toBe(false);

      await revokeHostAccess(context, serviceWorker, lab.origin);
      await expectRegisteredScripts(serviceWorker, []);
    } finally {
      if (context) {
        await context.close();
      }
      await lab.close();
      await otherLab.close();
      await rm(userDataDir, { force: true, recursive: true });
    }
  });

  test("built main-world script protects page-world canvas and WebGL probes", async ({ page }) => {
    test.skip(!existsSync(join(extensionDir, "content/main-world.js")), "Build content script first.");

    const lab = await startLabServer();
    const mainWorldScript = readFileSync(join(extensionDir, "content/main-world.js"), "utf8");

    try {
      await page.addInitScript(mainWorldScript);
      await page.goto(`${lab.origin}/canvas.html`);

      const canvasResult = await page.evaluate(() => {
        const probe = (globalThis as unknown as {
          __fgProbe: Record<string, () => unknown>;
        }).__fgProbe;

        const pixels = probe["canvas.getImageData.small"]() as number[];
        const dataUrl = probe["canvas.toDataURL.small"]() as string;

        return {
          allPixelsZero: pixels.every((pixel) => pixel === 0),
          dataUrl
        };
      });

      expect(canvasResult.allPixelsZero).toBe(true);
      expect(canvasResult.dataUrl).toBe(await transparentPixelDataUrl(page));

      await page.goto(`${lab.origin}/webgl.html`);
      const webglResult = await page.evaluate(() => {
        const probe = (globalThis as unknown as {
          __fgProbe: Record<string, () => unknown>;
        }).__fgProbe;

        return {
          debugInfo: probe["webgl.debugRendererInfo"](),
          readPixels: probe["webgl.readPixels.small"]()
        };
      });

      expect(webglResult.debugInfo).toEqual({
        supported: true,
        hasDebugRendererInfo: false
      });
      expect((webglResult.readPixels as { supported: boolean; pixels: number[] }).supported).toBe(true);
      expect((webglResult.readPixels as { pixels: number[] }).pixels.every((pixel) => pixel === 0)).toBe(true);
    } finally {
      await lab.close();
    }
  });
});

function hasBuiltExtension(): boolean {
  return existsSync(join(extensionDir, "manifest.json"))
    && existsSync(join(extensionDir, "content/main-world.js"))
    && existsSync(join(extensionDir, "background/service-worker.js"));
}

async function waitForServiceWorker(context: BrowserContext) {
  if (context.serviceWorkers().length > 0) {
    return context.serviceWorkers()[0];
  }

  return context.waitForEvent("serviceworker", { timeout: 10_000 });
}

async function expectRegisteredScripts(
  serviceWorker: Worker,
  expected: unknown[]
): Promise<void> {
  const registered = await serviceWorker.evaluate(async () => chrome.scripting.getRegisteredContentScripts());
  expect(registered).toEqual(expected);
}

async function ensureHostAccess(
  context: BrowserContext,
  serviceWorker: Worker,
  origin: string
): Promise<HostAccessRequestResult> {
  if (await hasHostAccess(serviceWorker, origin)) {
    return { granted: true, error: null };
  }

  const extensionId = new URL(serviceWorker.url()).host;
  const optionsPage = await context.newPage();

  try {
    await optionsPage.goto(`chrome-extension://${extensionId}/options/index.html`);
    const result = await optionsPage.evaluate(
      (origins) => new Promise<HostAccessRequestResult>((resolve) => {
        let settled = false;
        const finish = (value: HostAccessRequestResult) => {
          if (!settled) {
            settled = true;
            resolve(value);
          }
        };

        chrome.permissions.request({ origins }, (granted) => {
          finish({
            granted,
            error: chrome.runtime.lastError?.message ?? null
          });
        });

        setTimeout(() => {
          finish({
            granted: false,
            error: "chrome.permissions.request did not resolve; Chromium may be waiting on a native host access prompt."
          });
        }, 5_000);
      }),
      [originToMatchPattern(origin)]
    );

    if (!result.granted) {
      return result;
    }

    return {
      granted: await hasHostAccess(serviceWorker, origin),
      error: null
    };
  } finally {
    await optionsPage.close();
  }
}

async function hasHostAccess(serviceWorker: Worker, origin: string): Promise<boolean> {
  return serviceWorker.evaluate(
    async (origins) => chrome.permissions.contains({ origins }),
    [originToMatchPattern(origin)]
  );
}

async function enableProtectionPolicy(context: BrowserContext, serviceWorker: Worker, origin: string): Promise<void> {
  const extensionId = new URL(serviceWorker.url()).host;
  const optionsPage = await context.newPage();

  try {
    await optionsPage.goto(`chrome-extension://${extensionId}/options/index.html`);
    await optionsPage.evaluate(
      ({ key, protectedOrigin }) => new Promise<void>((resolve, reject) => {
        chrome.storage.local.set({
          [key]: {
            schemaVersion: 2,
            excludedOrigins: [],
            protectedOrigins: [protectedOrigin],
            mode: "per-site"
          }
        }, () => {
          const error = chrome.runtime.lastError?.message;
          if (error) {
            reject(new Error(error));
          } else {
            resolve();
          }
        });
      }),
      { key: policyStorageKey, protectedOrigin: originWithoutPort(origin) }
    );

    const response = await optionsPage.evaluate(
      () => new Promise<{ ok?: boolean; error?: string } | undefined>((resolve) => {
        chrome.runtime.sendMessage({ type: "surfaceGuard.settingsChanged" }, (value) => {
          resolve(value);
        });
      })
    );

    expect(response).toEqual({ ok: true });
  } finally {
    await optionsPage.close();
  }
}

async function expectRealMainWorldRegistration(serviceWorker: Worker, origin: string): Promise<void> {
  await expect.poll(
    async () => serviceWorker.evaluate(
      async (ids) => chrome.scripting.getRegisteredContentScripts({ ids }),
      [contentScriptId, "surface-guard-isolated-health"]
    ),
    { timeout: 10_000 }
  ).toEqual([
    expect.objectContaining({
      id: "surface-guard-isolated-health",
      js: ["content/isolated-health.js"],
      matches: [originToMatchPattern(origin)],
      world: "ISOLATED",
      runAt: "document_start"
    }),
    expect.objectContaining({
      id: contentScriptId,
      js: ["content/main-world.js"],
      matches: [originToMatchPattern(origin)],
      world: "MAIN",
      runAt: "document_start"
    })
  ]);
}

async function transparentPixelDataUrl(page: Page): Promise<string> {
  return page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 1;
    canvas.height = 1;
    return canvas.toDataURL("image/png");
  });
}

async function revokeHostAccess(
  context: BrowserContext,
  serviceWorker: Worker,
  origin: string
): Promise<void> {
  const extensionId = new URL(serviceWorker.url()).host;
  const optionsPage = await context.newPage();

  try {
    await optionsPage.goto(`chrome-extension://${extensionId}/options/index.html`);
    const removed = await optionsPage.evaluate(
      (origins) => new Promise<boolean>((resolve) => {
        chrome.permissions.remove({ origins }, (value) => {
          resolve(value);
        });
      }),
      [originToMatchPattern(origin)]
    );
    expect(removed).toBe(true);

    const response = await optionsPage.evaluate(
      () => new Promise<{ ok?: boolean; error?: string } | undefined>((resolve) => {
        chrome.runtime.sendMessage({ type: "surfaceGuard.settingsChanged" }, (value) => {
          resolve(value);
        });
      })
    );
    expect(response).toEqual({ ok: true });
  } finally {
    await optionsPage.close();
  }
}

function originToMatchPattern(originInput: string): string {
  const origin = new URL(originInput).origin;
  const url = new URL(origin);
  return `${url.protocol}//${url.hostname}/*`;
}

function originWithoutPort(originInput: string): string {
  const url = new URL(originInput);
  return `${url.protocol}//${url.hostname}`;
}
