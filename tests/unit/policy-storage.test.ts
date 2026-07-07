import { describe, expect, it, vi } from "vitest";

import { POLICY_STORAGE_KEY } from "../../src/shared/constants";
import {
  OFF_POLICY,
  readStoredPolicy,
  readStoredPolicyWithNormalization,
} from "../../src/policy/policy-engine";
import type { StorageArea } from "../../src/shared/storage";

describe("policy storage", () => {
  it("returns Off when storage cannot be read", async () => {
    const storage: StorageArea = {
      get: vi.fn().mockRejectedValue(new Error("storage unavailable")),
    };

    await expect(readStoredPolicy(storage)).resolves.toEqual(OFF_POLICY);
  });

  it("returns Off when stored value is invalid", async () => {
    const storage: StorageArea = {
      get: vi.fn().mockResolvedValue({
        [POLICY_STORAGE_KEY]: {
          schemaVersion: 2,
          excludedOrigins: [],
          protectedOrigins: "yes",
          mode: "per-site",
        },
      }),
    };

    await expect(readStoredPolicy(storage)).resolves.toEqual(OFF_POLICY);
  });

  it("persists normalized Off policy when stored value had to reset", async () => {
    const storage: StorageArea = {
      get: vi.fn().mockResolvedValue({
        [POLICY_STORAGE_KEY]: {
          schemaVersion: 3,
          excludedOrigins: [],
          protectedOrigins: [],
          mode: "per-site",
        },
      }),
      set: vi.fn().mockResolvedValue(undefined),
    };

    await expect(readStoredPolicyWithNormalization(storage)).resolves.toEqual({
      policy: OFF_POLICY,
      resetReason: "unsupported-schema",
    });
    expect(storage.set).toHaveBeenCalledWith({ [POLICY_STORAGE_KEY]: OFF_POLICY });
  });

  it("keeps the reset reason when normalized policy persistence fails", async () => {
    const storage: StorageArea = {
      get: vi.fn().mockResolvedValue({
        [POLICY_STORAGE_KEY]: {
          schemaVersion: 3,
          excludedOrigins: [],
          protectedOrigins: [],
          mode: "per-site",
        },
      }),
      set: vi.fn().mockRejectedValue(new Error("storage unavailable")),
    };

    await expect(readStoredPolicyWithNormalization(storage)).resolves.toEqual({
      policy: OFF_POLICY,
      resetReason: "unsupported-schema",
    });
  });
});
