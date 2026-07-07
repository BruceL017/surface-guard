import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { execFileSync } from "node:child_process";
import { chromium, type Browser, type BrowserContext, type Page, type Worker } from "@playwright/test";
import { labProbes } from "../probes/index.ts";
import type { LabRunFile, ProbeDefinition, ProbeSample, ProbeWorld } from "../probes/types.ts";
import { startLabServer } from "../server/index.ts";
import { hashProbeValue } from "./hash.ts";
import { mainWorldProtectionFixture, probeExpression } from "./probe-expressions.ts";

export type WithExtensionFixture = "main-world" | "isolated-only" | "none";

declare const chrome: {
  permissions: {
    contains(details: { origins: string[] }): Promise<boolean>;
    request(details: { origins: string[] }, callback: (granted: boolean) => void): void;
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

interface HostAccessRequestResult {
  granted: boolean;
  error: string | null;
}

export interface CollectOptions {
  kind: "baseline" | "with-extension";
  samples: number;
  port?: number;
  extensionDir?: string;
  fixture?: WithExtensionFixture;
  pregrantHostAccess?: boolean;
  extensionCompatibleBaseline?: boolean;
}

const deterministicCollectedAt = "1970-01-01T00:00:00.000Z";
const policyStorageKey = "policy";
const contentScriptId = "surface-guard-main-world";

export async function collectLabRun(options: CollectOptions): Promise<LabRunFile> {
  const server = await startLabServer(options.port);
  const launch = await launchBrowser(options, server.origin);

  try {
    const samples: ProbeSample[] = [];
    for (let index = 0; index < options.samples; index += 1) {
      for (const probe of labProbes) {
        samples.push(await collectProbe(launch.context, server.origin, probe, "main", options));
        samples.push(await collectProbe(launch.context, server.origin, probe, "isolated", options));
      }
    }

    return {
      metadata: {
        kind: options.kind,
        browserVersion: launch.browserVersion,
        extensionBuildId: extensionBuildId(options),
        origin: server.origin,
        collectedAt: deterministicCollectedAt,
        sampleCount: options.samples
      },
      samples
    };
  } finally {
    await launch.context.close();
    if (launch.browser) {
      await launch.browser.close();
    }
    if (launch.userDataDir) {
      rmSync(launch.userDataDir, { force: true, recursive: true });
    }
    if (launch.extensionTempDir) {
      rmSync(launch.extensionTempDir, { force: true, recursive: true });
    }
    await server.close();
  }
}

async function collectProbe(
  context: BrowserContext,
  origin: string,
  probe: ProbeDefinition,
  world: ProbeWorld,
  options: CollectOptions
): Promise<ProbeSample> {
  const page = await context.newPage();

  try {
    await page.goto(`${origin}${probe.pagePath}`);
    const result = world === "main"
      ? await page.evaluate(probeExpression(probe.probe))
      : await evaluateInIsolatedWorld(page, probe.probe, options.fixture);

    return {
      surface: probe.surface,
      probe: probe.probe,
      world,
      hash: hashProbeValue((result as { value?: unknown }).value),
      supported: Boolean((result as { supported?: boolean }).supported),
      notes: sampleNotes(result)
    };
  } finally {
    await page.close();
  }
}

async function evaluateInIsolatedWorld(
  page: Page,
  probe: string,
  fixture: WithExtensionFixture | undefined
): Promise<unknown> {
  const client = await page.context().newCDPSession(page);
  const frameTree = await client.send("Page.getFrameTree");
  const frameId = frameTree.frameTree.frame.id as string;
  const { executionContextId } = await client.send("Page.createIsolatedWorld", {
    frameId,
    worldName: "surface-guard-lab",
    grantUniveralAccess: false
  });

  if (fixture === "isolated-only") {
    await client.send("Runtime.evaluate", {
      contextId: executionContextId,
      expression: mainWorldProtectionFixture,
      awaitPromise: true,
      returnByValue: true
    });
  }

  const result = await client.send("Runtime.evaluate", {
    contextId: executionContextId,
    expression: probeExpression(probe),
    awaitPromise: true,
    returnByValue: true
  });

  if (result.exceptionDetails) {
    throw new Error(`Isolated probe failed: ${result.exceptionDetails.text}`);
  }

  return result.result.value;
}

async function launchBrowser(options: CollectOptions, origin: string): Promise<{
  browser?: Browser;
  browserVersion: string;
  context: BrowserContext;
  userDataDir?: string;
  extensionTempDir?: string;
}> {
  if (options.extensionDir || options.extensionCompatibleBaseline) {
    const extensionDir = options.extensionDir
      ? prepareExtensionDir(resolve(options.extensionDir))
      : undefined;

    const userDataDir = mkdtempSync(join(tmpdir(), "fg-lab-"));
    try {
      const context = await chromium.launchPersistentContext(userDataDir, {
        headless: false,
        args: [
          ...(extensionDir
            ? [
              `--disable-extensions-except=${extensionDir}`,
              `--load-extension=${extensionDir}`
            ]
            : [])
        ]
      });
      if (extensionDir) {
        const serviceWorker = await waitForServiceWorker(context);
        await enableRealExtension(context, serviceWorker, origin);
      }

      return {
        browserVersion: context.browser()?.version() ?? "unknown",
        context,
        userDataDir,
        extensionTempDir: undefined
      };
    } catch (error) {
      rmSync(userDataDir, { force: true, recursive: true });
      throw error;
    }
  }

  const browser = await chromium.launch();
  const context = await browser.newContext();

  if (options.kind === "with-extension" && (options.fixture ?? "main-world") === "main-world") {
    await context.addInitScript(readBuiltMainWorldScript());
  }

  return {
    browser,
    browserVersion: browser.version(),
    context
  };
}

function prepareExtensionDir(sourceExtensionDir: string): string {
  assertBuiltExtension(sourceExtensionDir);
  return sourceExtensionDir;
}

function sampleNotes(result: unknown): string[] {
  if (!result || typeof result !== "object") {
    return [];
  }

  const supported = (result as { supported?: boolean }).supported;
  return supported === false ? ["unsupported"] : [];
}

function extensionBuildId(options: CollectOptions): string {
  if (options.kind === "baseline") {
    return "none";
  }

  if (!options.extensionDir) {
    return `fixture:${options.fixture ?? "main-world"}`;
  }

  const manifestPath = join(resolve(options.extensionDir), "manifest.json");
  const version = existsSync(manifestPath)
    ? (JSON.parse(readFileSync(manifestPath, "utf8")) as { version?: string }).version ?? "unknown"
    : "unknown";

  const prefix = options.pregrantHostAccess ? "extension-pregranted" : "extension";
  return `${prefix}:${version}:${localCommit()}`;
}

function readBuiltMainWorldScript(): string {
  const scriptPath = resolve("dist/content/main-world.js");

  if (!existsSync(scriptPath)) {
    throw new Error("Built content script missing. Run `pnpm build` before lab:with-extension.");
  }

  return readFileSync(scriptPath, "utf8");
}

function assertBuiltExtension(extensionDir: string): void {
  const required = [
    "manifest.json",
    "content/main-world.js",
    "background/service-worker.js"
  ];
  const missing = required.filter((file) => !existsSync(join(extensionDir, file)));

  if (missing.length > 0) {
    throw new Error(`Built extension missing ${missing.join(", ")}. Run \`pnpm build\` before lab:with-extension.`);
  }
}

async function waitForServiceWorker(context: BrowserContext): Promise<Worker> {
  if (context.serviceWorkers().length > 0) {
    return context.serviceWorkers()[0];
  }

  return context.waitForEvent("serviceworker", { timeout: 10_000 });
}

async function enableRealExtension(context: BrowserContext, serviceWorker: Worker, origin: string): Promise<void> {
  const hostAccess = await ensureHostAccess(context, serviceWorker, origin);
  if (!hostAccess.granted) {
    throw new Error(
      hostAccess.error
        ?? "Chrome did not grant optional host permissions required for real lab:with-extension mode."
    );
  }

  await enableProtectionPolicy(context, serviceWorker, origin);
  await waitForMainWorldRegistration(serviceWorker, origin);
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

    if (response?.ok !== true) {
      throw new Error(response?.error ?? "Extension settings sync did not acknowledge policy enablement.");
    }
  } finally {
    await optionsPage.close();
  }
}

async function waitForMainWorldRegistration(serviceWorker: Worker, origin: string): Promise<void> {
  const deadline = Date.now() + 10_000;

  while (Date.now() < deadline) {
    const registered = await serviceWorker.evaluate(
      async (id) => chrome.scripting.getRegisteredContentScripts({ ids: [id] }),
      contentScriptId
    );

    if (registered.some((script) => {
      const candidate = script as {
        id?: unknown;
        js?: unknown;
        matches?: unknown;
        world?: unknown;
        runAt?: unknown;
      };

      return candidate.id === contentScriptId
        && Array.isArray(candidate.js)
        && candidate.js.includes("content/main-world.js")
        && Array.isArray(candidate.matches)
        && candidate.matches.length === 1
        && candidate.matches.includes(originToMatchPattern(origin))
        && candidate.world === "MAIN"
        && candidate.runAt === "document_start";
    })) {
      return;
    }

    await new Promise((resolve) => setTimeout(resolve, 250));
  }

  throw new Error("Real extension did not register the MAIN world content script after policy enablement.");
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

function localCommit(): string {
  try {
    return execFileSync("git", ["rev-parse", "--short", "HEAD"], {
      cwd: resolve(import.meta.dirname, "../.."),
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"]
    }).trim();
  } catch {
    return "no-git";
  }
}
