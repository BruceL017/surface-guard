export type FingerprintSurface = "canvas" | "webgl";
export type ProbeWorld = "main" | "isolated";

export interface ProbeDefinition {
  surface: FingerprintSurface;
  probe: string;
  pagePath: string;
  expectedChanged: boolean;
}

export interface ProbeSample {
  surface: FingerprintSurface;
  probe: string;
  world: ProbeWorld;
  hash: string;
  supported: boolean;
  notes: string[];
}

export interface LabRunMetadata {
  kind: "baseline" | "with-extension";
  browserVersion: string;
  extensionBuildId: string;
  origin: string;
  collectedAt: string;
  sampleCount: number;
}

export interface LabRunFile {
  metadata: LabRunMetadata;
  samples: ProbeSample[];
}

export interface LabReportRow {
  browserVersion: string;
  extensionBuildId: string;
  origin: string;
  surface: FingerprintSurface;
  probe: string;
  world: ProbeWorld;
  baselineHash: string;
  withExtensionHash: string;
  expectedChanged: boolean;
  actualChanged: boolean;
  stabilityRate: number;
  notes: string;
}

export interface LabReport {
  status: "pass" | "fail";
  rows: LabReportRow[];
}
