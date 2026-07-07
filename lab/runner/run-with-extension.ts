import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { collectLabRun, type WithExtensionFixture } from "./collect.ts";

const out = argValue("--out") ?? "lab/output/with-extension.json";
const samples = Number(argValue("--samples") ?? process.env.LAB_SAMPLES ?? "20");
const fixture = fixtureMode();
const extensionDir = fixture === "none"
  ? (argValue("--extension-dir") ?? process.env.LAB_EXTENSION_DIR ?? "dist")
  : undefined;
const pregrantHostAccess = fixture === "none" && booleanFlag("--pregrant-host-access", "LAB_PREGRANT_HOST_ACCESS");
const port = Number(argValue("--port") ?? process.env.LAB_PORT ?? "17391");

const run = await collectLabRun({ kind: "with-extension", samples, extensionDir, fixture, port, pregrantHostAccess });
writeOutput(out, `${JSON.stringify(run, null, 2)}\n`);
console.log(`Wrote with-extension lab run to ${out}.`);

function writeOutput(path: string, body: string): void {
  const absolutePath = resolve(path);
  mkdirSync(dirname(absolutePath), { recursive: true });
  writeFileSync(absolutePath, body);
}

function argValue(name: string): string | undefined {
  const index = process.argv.indexOf(name);
  return index === -1 ? undefined : process.argv[index + 1];
}

function hasArg(name: string): boolean {
  return process.argv.includes(name);
}

function fixtureMode(): WithExtensionFixture {
  const value = argValue("--fixture") ?? process.env.LAB_EXTENSION_FIXTURE;

  if (value === undefined) {
    return "none";
  }

  if (value === "main-world" || value === "isolated-only") {
    return value;
  }

  if (value === "none" && hasArg("--fixture")) {
    throw new Error("Use the default command for real extension mode; --fixture must be main-world or isolated-only.");
  }

  throw new Error("LAB_EXTENSION_FIXTURE/--fixture must be main-world or isolated-only.");
}

function booleanFlag(argName: string, envName: string): boolean {
  const envValue = process.env[envName];

  if (hasArg(argName)) {
    return true;
  }

  return envValue === "1" || envValue === "true";
}
