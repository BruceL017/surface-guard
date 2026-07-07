export type ProtectionMode = "off" | "per-site" | "global-research";

export interface StoredPolicy {
  schemaVersion: 2;
  excludedOrigins: string[];
  protectedOrigins: string[];
  mode: ProtectionMode;
}

export type PolicyResetReason =
  | "missing-policy"
  | "unsupported-schema"
  | "legacy-policy-migrated"
  | "legacy-enabled-reset"
  | "invalid-enabled"
  | "invalid-excluded-origins"
  | "invalid-excluded-origin"
  | "invalid-protected-origins"
  | "invalid-protected-origin"
  | "invalid-mode"
  | "storage-read-error";

export interface NormalizedStoredPolicy {
  policy: StoredPolicy;
  resetReason: PolicyResetReason | null;
}

export interface PolicyDecision {
  enabled: boolean;
  mode: ProtectionMode;
  origin: string | null;
}
