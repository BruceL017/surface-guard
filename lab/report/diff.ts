import { labProbes } from "../probes/index.ts";
import type {
  LabReport,
  LabReportRow,
  LabRunFile,
  ProbeDefinition,
  ProbeSample,
  ProbeWorld
} from "../probes/types.ts";
import { stabilityRate, stableHash } from "./stability.ts";

const worlds: ProbeWorld[] = ["main", "isolated"];

export function buildLabReport(baseline: LabRunFile, withExtension: LabRunFile): LabReport {
  const baselineGroups = groupSamples(baseline.samples);
  const withExtensionGroups = groupSamples(withExtension.samples);

  const rows = labProbes.flatMap((probe) => worlds.map((world) => {
    const baselineSamples = baselineGroups.get(sampleKey(probe, world)) ?? [];
    const withExtensionSamples = withExtensionGroups.get(sampleKey(probe, world)) ?? [];
    return buildRow(baseline, withExtension, probe, world, baselineSamples, withExtensionSamples);
  }));

  return {
    status: rows.every(rowPasses) ? "pass" : "fail",
    rows
  };
}

function buildRow(
  baseline: LabRunFile,
  withExtension: LabRunFile,
  probe: ProbeDefinition,
  world: ProbeWorld,
  baselineSamples: ProbeSample[],
  withExtensionSamples: ProbeSample[]
): LabReportRow {
  const baselineHashes = baselineSamples.map((sample) => sample.hash);
  const withExtensionHashes = withExtensionSamples.map((sample) => sample.hash);
  const baselineHash = stableHash(baselineHashes);
  const withExtensionHash = stableHash(withExtensionHashes);
  const expectedChanged = probe.expectedChanged && world === "main";
  const actualChanged = baselineHash !== "missing"
    && withExtensionHash !== "missing"
    && baselineHash !== withExtensionHash;
  const stability = Math.min(stabilityRate(baselineHashes), stabilityRate(withExtensionHashes));

  return {
    browserVersion: withExtension.metadata.browserVersion || baseline.metadata.browserVersion,
    extensionBuildId: withExtension.metadata.extensionBuildId,
    origin: withExtension.metadata.origin,
    surface: probe.surface,
    probe: probe.probe,
    world,
    baselineHash,
    withExtensionHash,
    expectedChanged,
    actualChanged,
    stabilityRate: stability,
    notes: rowNotes(expectedChanged, actualChanged, stability, baselineSamples, withExtensionSamples)
  };
}

function groupSamples(samples: ProbeSample[]): Map<string, ProbeSample[]> {
  const groups = new Map<string, ProbeSample[]>();

  for (const sample of samples) {
    const key = sampleKey(sample, sample.world);
    const group = groups.get(key) ?? [];
    group.push(sample);
    groups.set(key, group);
  }

  return groups;
}

function sampleKey(sample: Pick<ProbeSample | ProbeDefinition, "surface" | "probe">, world: ProbeWorld): string {
  return `${sample.surface}:${sample.probe}:${world}`;
}

function rowPasses(row: LabReportRow): boolean {
  return row.expectedChanged === row.actualChanged && row.stabilityRate === 1;
}

function rowNotes(
  expectedChanged: boolean,
  actualChanged: boolean,
  stability: number,
  baselineSamples: ProbeSample[],
  withExtensionSamples: ProbeSample[]
): string {
  const notes = new Set<string>();

  if (baselineSamples.length === 0) {
    notes.add("missing baseline sample");
  }

  if (withExtensionSamples.length === 0) {
    notes.add("missing with-extension sample");
  }

  for (const sample of [...baselineSamples, ...withExtensionSamples]) {
    for (const note of sample.notes) {
      notes.add(note);
    }
  }

  if (expectedChanged && !actualChanged) {
    notes.add("expected main-world change was not observed");
  }

  if (!expectedChanged && actualChanged) {
    notes.add("isolated world changed unexpectedly");
  }

  if (stability !== 1) {
    notes.add("probe hash was unstable");
  }

  return [...notes].join("; ");
}
