import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { execFileSync } from "node:child_process";
import { chromium, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { labProbes } from "../probes/index.ts";
import type { LabRunFile, ProbeDefinition, ProbeSample, ProbeWorld } from "../probes/types.ts";
import { startLabServer } from "../server/index.ts";
import { hashProbeValue } from "./hash.ts";
import { mainWorldProtectionFixture, probeExpression } from "./probe-expressions.ts";

export type WithExtensionFixture = "main-world" | "isolated-only" | "none";

export interface CollectOptions {
  kind: "baseline" | "with-extension";
  samples: number;
  port?: number;
  extensionDir?: string;
  fixture?: WithExtensionFixture;
}

const deterministicCollectedAt = "1970-01-01T00:00:00.000Z";

export async function collectLabRun(options: CollectOptions): Promise<LabRunFile> {
  const server = await startLabServer(options.port);
  const launch = await launchBrowser(options);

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

async function launchBrowser(options: CollectOptions): Promise<{
  browser?: Browser;
  browserVersion: string;
  context: BrowserContext;
  userDataDir?: string;
}> {
  if (options.extensionDir) {
    const extensionDir = resolve(options.extensionDir);
    const userDataDir = mkdtempSync(join(tmpdir(), "fg-lab-"));
    const context = await chromium.launchPersistentContext(userDataDir, {
      headless: false,
      args: [
        `--disable-extensions-except=${extensionDir}`,
        `--load-extension=${extensionDir}`
      ]
    });
    return {
      browserVersion: context.browser()?.version() ?? "unknown",
      context,
      userDataDir
    };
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

  return `extension:${version}:${localCommit()}`;
}

function readBuiltMainWorldScript(): string {
  const scriptPath = resolve("dist/content/main-world.js");

  if (!existsSync(scriptPath)) {
    throw new Error("Built content script missing. Run `pnpm build` before lab:with-extension.");
  }

  return readFileSync(scriptPath, "utf8");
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
