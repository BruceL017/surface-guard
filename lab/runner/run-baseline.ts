import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { collectLabRun } from "./collect.ts";

const out = argValue("--out") ?? "lab/output/baseline.json";
const samples = Number(argValue("--samples") ?? process.env.LAB_SAMPLES ?? "20");
const port = Number(argValue("--port") ?? process.env.LAB_PORT ?? "17391");
const extensionCompatibleBaseline = booleanFlag(
  "--extension-compatible",
  "LAB_EXTENSION_COMPATIBLE_BASELINE",
  true
);

const run = await collectLabRun({
  kind: "baseline",
  samples,
  fixture: "none",
  port,
  extensionCompatibleBaseline
});
writeOutput(out, `${JSON.stringify(run, null, 2)}\n`);
console.log(`Wrote baseline lab run to ${out}.`);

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

function booleanFlag(argName: string, envName: string, defaultValue = false): boolean {
  const envValue = process.env[envName];

  if (hasArg(argName)) {
    return true;
  }

  if (envValue === undefined) {
    return defaultValue;
  }

  return envValue === "1" || envValue === "true";
}
