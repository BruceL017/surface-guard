import { POLICY_STORAGE_KEY } from "../shared/constants";
import { readStorageValue, type StorageArea } from "../shared/storage";
import { parseDocumentOrigin, parseHttpOrigin } from "./origin";
import type {
  NormalizedStoredPolicy,
  PolicyDecision,
  PolicyResetReason,
  StoredPolicy,
} from "./policy-types";

export const OFF_POLICY: StoredPolicy = {
  schemaVersion: 2,
  excludedOrigins: [],
  protectedOrigins: [],
  mode: "off",
};

function offPolicy(): StoredPolicy {
  return { ...OFF_POLICY, excludedOrigins: [], protectedOrigins: [] };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isProtectionMode(value: unknown): value is StoredPolicy["mode"] {
  return value === "off" || value === "per-site";
}

export function normalizeStoredPolicy(value: unknown): StoredPolicy {
  return normalizeStoredPolicyWithReason(value).policy;
}

function reset(resetReason: PolicyResetReason): NormalizedStoredPolicy {
  return { policy: offPolicy(), resetReason };
}

export function normalizeStoredPolicyWithReason(
  value: unknown,
): NormalizedStoredPolicy {
  if (!isRecord(value)) {
    return reset("missing-policy");
  }

  if (value.schemaVersion === 1) {
    return normalizeLegacyPolicy(value);
  }

  if (value.schemaVersion !== 2) {
    return reset("unsupported-schema");
  }

  if (!Array.isArray(value.excludedOrigins)) {
    return reset("invalid-excluded-origins");
  }

  if (!Array.isArray(value.protectedOrigins)) {
    return reset("invalid-protected-origins");
  }

  if (!isProtectionMode(value.mode)) {
    return reset("invalid-mode");
  }

  const excludedOrigins = normalizeOriginList(value.excludedOrigins);
  if (!excludedOrigins.ok) {
    return reset("invalid-excluded-origin");
  }

  const protectedOrigins = normalizeOriginList(value.protectedOrigins);
  if (!protectedOrigins.ok) {
    return reset("invalid-protected-origin");
  }

  return {
    policy: {
      schemaVersion: 2,
      excludedOrigins: excludedOrigins.origins,
      protectedOrigins: protectedOrigins.origins,
      mode: value.mode,
    },
    resetReason: null,
  };
}

export function isPolicyActive(policy: StoredPolicy): boolean {
  return policy.mode === "per-site" && policy.protectedOrigins.length > 0;
}

export function evaluatePolicyForUrl(
  storedPolicy: unknown,
  urlInput: string,
  inheritedOriginInput?: string,
): PolicyDecision {
  const policy = normalizeStoredPolicy(storedPolicy);
  const origin = parseDocumentOrigin(urlInput, inheritedOriginInput);

  if (origin === null || !isPolicyActive(policy)) {
    return { enabled: false, mode: "off", origin };
  }

  if (!policy.protectedOrigins.includes(origin)) {
    return { enabled: false, mode: "off", origin };
  }

  if (policy.excludedOrigins.includes(origin)) {
    return { enabled: false, mode: "off", origin };
  }

  return { enabled: true, mode: policy.mode, origin };
}

function normalizeLegacyPolicy(value: Record<string, unknown>): NormalizedStoredPolicy {
  if (typeof value.enabled !== "boolean") {
    return reset("invalid-enabled");
  }

  if (!Array.isArray(value.excludedOrigins)) {
    return reset("invalid-excluded-origins");
  }

  const excludedOrigins = normalizeOriginList(value.excludedOrigins);
  if (!excludedOrigins.ok) {
    return reset("invalid-excluded-origin");
  }

  const policy = {
    ...offPolicy(),
    excludedOrigins: excludedOrigins.origins,
  };

  return {
    policy,
    resetReason: value.enabled ? "legacy-enabled-reset" : "legacy-policy-migrated",
  };
}

function normalizeOriginList(value: unknown[]): { ok: true; origins: string[] } | { ok: false } {
  const origins = new Set<string>();

  for (const entry of value) {
    if (typeof entry !== "string") {
      return { ok: false };
    }

    const origin = parseHttpOrigin(entry);
    if (origin === null) {
      return { ok: false };
    }

    origins.add(origin);
  }

  return { ok: true, origins: [...origins] };
}

export async function readStoredPolicy(
  storage: StorageArea,
): Promise<StoredPolicy> {
  return (await readStoredPolicyWithNormalization(storage)).policy;
}

export async function readStoredPolicyWithNormalization(
  storage: StorageArea,
): Promise<NormalizedStoredPolicy> {
  try {
    const value = await readStorageValue<unknown>(storage, POLICY_STORAGE_KEY);
    const normalized = normalizeStoredPolicyWithReason(value);

    if (normalized.resetReason !== null) {
      try {
        await storage.set?.({ [POLICY_STORAGE_KEY]: normalized.policy });
      } catch {
        return normalized;
      }
    }

    return normalized;
  } catch {
    return { policy: offPolicy(), resetReason: "storage-read-error" };
  }
}
