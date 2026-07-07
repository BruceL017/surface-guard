import { existsSync, readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { chromium, expect, test, type BrowserContext } from "@playwright/test";
import { startLabServer } from "../../lab/server/index.ts";

const extensionDir = resolve("dist");

declare const chrome: {
  scripting: {
    getRegisteredContentScripts(): Promise<unknown[]>;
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
      expect(canvasResult.dataUrl).toBe(
        "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII="
      );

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
  serviceWorker: Awaited<ReturnType<typeof waitForServiceWorker>>,
  expected: unknown[]
): Promise<void> {
  const registered = await serviceWorker.evaluate(async () => chrome.scripting.getRegisteredContentScripts());
  expect(registered).toEqual(expected);
}
