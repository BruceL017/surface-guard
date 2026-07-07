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
const MIN_SAMPLE_COUNT = 2;
const expectedProtectedHashes = new Map([
  ["canvas.getImageData.small", "sha256:3be4126f233253cd4e8a140cea042a60102f54b82b2bbc00d32dea0ca4992f61"],
  ["canvas.toDataURL.small", "sha256:7eddc95655c46e34491153058e08e7ad92b35ca83b1ed5f431ffea35b3bf9341"],
  ["webgl.debugRendererInfo", "sha256:2f23153b8755d11f12592c7d93c59a116bedf28cbecb588b3e4239bcd37730f1"],
  ["webgl.readPixels.small", "sha256:3be4126f233253cd4e8a140cea042a60102f54b82b2bbc00d32dea0ca4992f61"]
]);

export function buildLabReport(baseline: LabRunFile, withExtension: LabRunFile): LabReport {
  const metadataNotes = validateRunPair(baseline, withExtension);
  const baselineGroups = groupSamples(baseline.samples);
  const withExtensionGroups = groupSamples(withExtension.samples);

  const rows = labProbes.flatMap((probe) => worlds.map((world) => {
    const baselineSamples = baselineGroups.get(sampleKey(probe, world)) ?? [];
    const withExtensionSamples = withExtensionGroups.get(sampleKey(probe, world)) ?? [];
    return buildRow(
      baseline,
      withExtension,
      probe,
      world,
      baselineSamples,
      withExtensionSamples,
      metadataNotes
    );
  }));

  return {
    status: metadataNotes.length === 0 && rows.every(rowPasses) ? "pass" : "fail",
    rows
  };
}

function buildRow(
  baseline: LabRunFile,
  withExtension: LabRunFile,
  probe: ProbeDefinition,
  world: ProbeWorld,
  baselineSamples: ProbeSample[],
  withExtensionSamples: ProbeSample[],
  metadataNotes: string[]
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
    notes: rowNotes(probe, world, expectedChanged, actualChanged, baselineHash, withExtensionHash, stability, baselineSamples, withExtensionSamples, metadataNotes)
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
  return row.expectedChanged === row.actualChanged && row.stabilityRate === 1 && row.notes === "";
}

function rowNotes(
  probe: ProbeDefinition,
  world: ProbeWorld,
  expectedChanged: boolean,
  actualChanged: boolean,
  baselineHash: string,
  withExtensionHash: string,
  stability: number,
  baselineSamples: ProbeSample[],
  withExtensionSamples: ProbeSample[],
  metadataNotes: string[]
): string {
  const notes = new Set<string>();

  for (const note of metadataNotes) {
    notes.add(note);
  }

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

  if (expectedChanged && actualChanged && expectedProtectedHashes.get(probe.probe) !== withExtensionHash) {
    notes.add("protected probe value did not match expected low-entropy output");
  }

  if (!expectedChanged && actualChanged) {
    notes.add("isolated world changed unexpectedly");
  }

  if (world === "main" && baselineHash !== "missing" && supportChanged(baselineSamples, withExtensionSamples)) {
    notes.add("support changed unexpectedly");
  }

  if (stability !== 1) {
    notes.add("probe hash was unstable");
  }

  return [...notes].join("; ");
}

function validateRunPair(baseline: LabRunFile, withExtension: LabRunFile): string[] {
  const notes: string[] = [];

  if (baseline.metadata.sampleCount < MIN_SAMPLE_COUNT || withExtension.metadata.sampleCount < MIN_SAMPLE_COUNT) {
    notes.push(`metadata sampleCount below minimum ${MIN_SAMPLE_COUNT}`);
  }

  if (baseline.metadata.kind !== "baseline") {
    notes.push(`baseline metadata kind mismatch: ${baseline.metadata.kind}`);
  }

  if (withExtension.metadata.kind !== "with-extension") {
    notes.push(`with-extension metadata kind mismatch: ${withExtension.metadata.kind}`);
  }

  if (baseline.metadata.origin !== withExtension.metadata.origin) {
    notes.push(`metadata origin mismatch: baseline=${baseline.metadata.origin} with-extension=${withExtension.metadata.origin}`);
  }

  if (baseline.metadata.browserVersion !== withExtension.metadata.browserVersion) {
    notes.push(
      `metadata browserVersion mismatch: baseline=${baseline.metadata.browserVersion} with-extension=${withExtension.metadata.browserVersion}`
    );
  }

  if (baseline.metadata.sampleCount !== withExtension.metadata.sampleCount) {
    notes.push(
      `metadata sampleCount mismatch: baseline=${baseline.metadata.sampleCount} with-extension=${withExtension.metadata.sampleCount}`
    );
  }

  const baselineProbeSet = probeSet(baseline.samples);
  const withExtensionProbeSet = probeSet(withExtension.samples);
  if (!sameStringArray(baselineProbeSet, withExtensionProbeSet)) {
    notes.push(
      `metadata probe set mismatch: baseline=${baselineProbeSet.join(",")} with-extension=${withExtensionProbeSet.join(",")}`
    );
  }

  const sampleCountNotes = validateActualSampleCounts("baseline", baseline);
  notes.push(...sampleCountNotes);
  notes.push(...validateActualSampleCounts("with-extension", withExtension));

  return notes;
}

function supportChanged(baselineSamples: ProbeSample[], withExtensionSamples: ProbeSample[]): boolean {
  if (baselineSamples.length === 0 || withExtensionSamples.length === 0) {
    return false;
  }

  return baselineSamples.some((sample) => sample.supported)
    && withExtensionSamples.some((sample) => !sample.supported);
}

function probeSet(samples: ProbeSample[]): string[] {
  return [...new Set(samples.map((sample) => sampleKey(sample, sample.world)))].sort();
}

function validateActualSampleCounts(label: string, run: LabRunFile): string[] {
  const notes: string[] = [];
  const counts = new Map<string, number>();

  for (const sample of run.samples) {
    const key = sampleKey(sample, sample.world);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }

  for (const key of probeSet(run.samples)) {
    const actual = counts.get(key) ?? 0;
    if (actual !== run.metadata.sampleCount) {
      notes.push(`${label} sampleCount mismatch for ${key}: metadata=${run.metadata.sampleCount} actual=${actual}`);
    }
  }

  return notes;
}

function sameStringArray(left: string[], right: string[]): boolean {
  return left.length === right.length
    && left.every((value, index) => value === right[index]);
}
