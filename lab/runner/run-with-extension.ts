import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { collectLabRun, type WithExtensionFixture } from "./collect.ts";

const out = argValue("--out") ?? "lab/output/with-extension.json";
const samples = Number(argValue("--samples") ?? process.env.LAB_SAMPLES ?? "20");
const extensionDir = argValue("--extension-dir") ?? process.env.LAB_EXTENSION_DIR;
const fixture = (argValue("--fixture") ?? process.env.LAB_EXTENSION_FIXTURE ?? "main-world") as WithExtensionFixture;
const port = Number(argValue("--port") ?? process.env.LAB_PORT ?? "17391");

const run = await collectLabRun({ kind: "with-extension", samples, extensionDir, fixture, port });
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
