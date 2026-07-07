import { POLICY_STORAGE_KEY } from "../shared/constants";
import { readStorageValue, type StorageArea } from "../shared/storage";
import { parseHttpOrigin } from "./origin";
import type { PolicyDecision, StoredPolicy } from "./policy-types";

export const OFF_POLICY: StoredPolicy = {
  schemaVersion: 1,
  enabled: false,
  excludedOrigins: [],
  mode: "off",
};

function offPolicy(): StoredPolicy {
  return { ...OFF_POLICY, excludedOrigins: [] };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isProtectionMode(value: unknown): value is StoredPolicy["mode"] {
  return value === "off" || value === "compatibility";
}

export function normalizeStoredPolicy(value: unknown): StoredPolicy {
  if (!isRecord(value)) {
    return offPolicy();
  }

  if (
    value.schemaVersion !== 1 ||
    typeof value.enabled !== "boolean" ||
    !Array.isArray(value.excludedOrigins) ||
    !isProtectionMode(value.mode)
  ) {
    return offPolicy();
  }

  const excludedOrigins = new Set<string>();

  for (const excludedOrigin of value.excludedOrigins) {
    if (typeof excludedOrigin !== "string") {
      return offPolicy();
    }

    const origin = parseHttpOrigin(excludedOrigin);

    if (origin === null) {
      return offPolicy();
    }

    excludedOrigins.add(origin);
  }

  return {
    schemaVersion: 1,
    enabled: value.enabled,
    excludedOrigins: [...excludedOrigins],
    mode: value.mode,
  };
}

export function isPolicyActive(policy: StoredPolicy): boolean {
  return policy.enabled && policy.mode === "compatibility";
}

export function evaluatePolicyForUrl(
  storedPolicy: unknown,
  urlInput: string,
): PolicyDecision {
  const policy = normalizeStoredPolicy(storedPolicy);
  const origin = parseHttpOrigin(urlInput);

  if (origin === null || !isPolicyActive(policy)) {
    return { enabled: false, mode: "off", origin };
  }

  if (policy.excludedOrigins.includes(origin)) {
    return { enabled: false, mode: "off", origin };
  }

  return { enabled: true, mode: policy.mode, origin };
}

export async function readStoredPolicy(
  storage: StorageArea,
): Promise<StoredPolicy> {
  try {
    const value = await readStorageValue<unknown>(storage, POLICY_STORAGE_KEY);
    return normalizeStoredPolicy(value);
  } catch {
    return offPolicy();
  }
}
