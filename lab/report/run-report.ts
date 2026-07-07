import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { buildLabReport } from "./diff.ts";
import { renderMarkdownReport } from "./render-markdown.ts";
import type { LabRunFile } from "../probes/types.ts";

const baselinePath = argValue("--baseline") ?? "lab/output/baseline.json";
const withExtensionPath = argValue("--with-extension") ?? "lab/output/with-extension.json";
const jsonOut = argValue("--json") ?? "lab/output/report.json";
const markdownOut = argValue("--markdown") ?? "lab/output/report.md";

const report = buildLabReport(readRunFile(baselinePath), readRunFile(withExtensionPath));
writeOutput(jsonOut, `${JSON.stringify(report, null, 2)}\n`);
writeOutput(markdownOut, renderMarkdownReport(report));

if (report.status !== "pass") {
  console.error(`Lab report failed. See ${jsonOut} and ${markdownOut}.`);
  process.exitCode = 1;
} else {
  console.log(`Lab report passed. Wrote ${jsonOut} and ${markdownOut}.`);
}

function readRunFile(path: string): LabRunFile {
  return JSON.parse(readFileSync(resolve(path), "utf8")) as LabRunFile;
}

function writeOutput(path: string, body: string): void {
  const absolutePath = resolve(path);
  mkdirSync(dirname(absolutePath), { recursive: true });
  writeFileSync(absolutePath, body);
}

function argValue(name: string): string | undefined {
  const index = process.argv.indexOf(name);
  return index === -1 ? undefined : process.argv[index + 1];
}
