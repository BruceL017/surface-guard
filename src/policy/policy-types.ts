export type ProtectionMode = "off" | "compatibility";

export interface StoredPolicy {
  schemaVersion: 1;
  enabled: boolean;
  excludedOrigins: string[];
  mode: ProtectionMode;
}

export interface PolicyDecision {
  enabled: boolean;
  mode: ProtectionMode;
  origin: string | null;
}
