import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { collectLabRun } from "./collect.ts";

const out = argValue("--out") ?? "lab/output/baseline.json";
const samples = Number(argValue("--samples") ?? process.env.LAB_SAMPLES ?? "20");
const port = Number(argValue("--port") ?? process.env.LAB_PORT ?? "17391");

const run = await collectLabRun({ kind: "baseline", samples, fixture: "none", port });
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
