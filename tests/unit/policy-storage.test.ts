import { describe, expect, it, vi } from "vitest";

import { POLICY_STORAGE_KEY } from "../../src/shared/constants";
import { OFF_POLICY, readStoredPolicy } from "../../src/policy/policy-engine";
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
          schemaVersion: 1,
          enabled: "yes",
          excludedOrigins: [],
          mode: "compatibility",
        },
      }),
    };

    await expect(readStoredPolicy(storage)).resolves.toEqual(OFF_POLICY);
  });
});
