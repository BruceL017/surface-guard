import { describe, expect, it } from "vitest";

import {
  OFF_POLICY,
  evaluatePolicyForUrl,
  isPolicyActive,
  normalizeStoredPolicy,
  normalizeStoredPolicyWithReason,
} from "../../src/policy/policy-engine";
import { originToMatchPattern } from "../../src/policy/origin";

describe("policy engine", () => {
  it("returns Off for unknown or invalid stored policies", () => {
    expect(normalizeStoredPolicy(undefined)).toEqual(OFF_POLICY);
    expect(normalizeStoredPolicy({ mode: "per-site" })).toEqual(OFF_POLICY);
    expect(
      normalizeStoredPolicy({
        schemaVersion: 3,
        excludedOrigins: [],
        protectedOrigins: [],
        mode: "per-site",
      }),
    ).toEqual(OFF_POLICY);
    expect(
      normalizeStoredPolicy({
        schemaVersion: 2,
        excludedOrigins: ["not a url"],
        protectedOrigins: [],
        mode: "per-site",
      }),
    ).toEqual(OFF_POLICY);
  });

  it("reports why invalid stored policies were reset", () => {
    expect(normalizeStoredPolicyWithReason(undefined)).toEqual({
      policy: OFF_POLICY,
      resetReason: "missing-policy",
    });
    expect(
      normalizeStoredPolicyWithReason({
        schemaVersion: 3,
        excludedOrigins: [],
        protectedOrigins: [],
        mode: "per-site",
      }),
    ).toEqual({
      policy: OFF_POLICY,
      resetReason: "unsupported-schema",
    });
    expect(
      normalizeStoredPolicyWithReason({
        schemaVersion: 2,
        excludedOrigins: ["file:///tmp/page.html"],
        protectedOrigins: ["https://example.com"],
        mode: "per-site",
      }),
    ).toEqual({
      policy: OFF_POLICY,
      resetReason: "invalid-excluded-origin",
    });
  });

  it("normalizes valid policies and preserves exact origins", () => {
    expect(
      normalizeStoredPolicy({
        schemaVersion: 2,
        excludedOrigins: [
          "https://Example.COM/path",
          "https://example.com",
          "http://example.com:8080/page",
        ],
        protectedOrigins: [
          "https://Protected.example/path",
          "https://protected.example",
        ],
        mode: "per-site",
      }),
    ).toEqual({
      schemaVersion: 2,
      excludedOrigins: ["https://example.com", "http://example.com:8080"],
      protectedOrigins: ["https://protected.example"],
      mode: "per-site",
    });
  });

  it("treats per-site policy with protected origins as active", () => {
    expect(
      isPolicyActive({
        schemaVersion: 2,
        excludedOrigins: [],
        protectedOrigins: ["https://example.com"],
        mode: "per-site",
      }),
    ).toBe(true);
    expect(
      isPolicyActive({
        schemaVersion: 2,
        excludedOrigins: [],
        protectedOrigins: [],
        mode: "off",
      }),
    ).toBe(false);
  });

  it("returns Off for invalid page URLs", () => {
    expect(
      evaluatePolicyForUrl(
        {
          schemaVersion: 2,
          excludedOrigins: [],
          protectedOrigins: ["https://example.com"],
          mode: "per-site",
        },
        "not a url",
      ),
    ).toEqual({ enabled: false, mode: "off", origin: null });
  });

  it("uses an explicit document origin for inherited-origin frame URLs", () => {
    const policy = {
      schemaVersion: 2,
      excludedOrigins: [],
      protectedOrigins: ["https://example.com"],
      mode: "per-site",
    };

    expect(evaluatePolicyForUrl(policy, "about:blank", "https://example.com/page")).toEqual({
      enabled: true,
      mode: "per-site",
      origin: "https://example.com",
    });
    expect(evaluatePolicyForUrl(policy, "blob:https://example.com/id")).toEqual({
      enabled: true,
      mode: "per-site",
      origin: "https://example.com",
    });
  });

  it("resets unimplemented global research mode instead of treating it as valid off state", () => {
    expect(
      normalizeStoredPolicyWithReason({
        schemaVersion: 2,
        excludedOrigins: [],
        protectedOrigins: ["https://example.com"],
        mode: "global-research",
      }),
    ).toEqual({
      policy: OFF_POLICY,
      resetReason: "invalid-mode",
    });
  });

  it("uses exact origin exclusions instead of eTLD+1 grouping", () => {
    const policy = normalizeStoredPolicy({
      schemaVersion: 2,
      excludedOrigins: ["https://a.example.com"],
      protectedOrigins: ["https://a.example.com"],
      mode: "per-site",
    });

    expect(evaluatePolicyForUrl(policy, "https://a.example.com/page")).toEqual({
      enabled: false,
      mode: "off",
      origin: "https://a.example.com",
    });
    expect(evaluatePolicyForUrl(policy, "https://b.example.com/page")).toEqual({
      enabled: false,
      mode: "off",
      origin: "https://b.example.com",
    });
  });

  it("migrates v1 enabled policy to off so users reselect protected sites", () => {
    expect(
      normalizeStoredPolicyWithReason({
        schemaVersion: 1,
        enabled: true,
        excludedOrigins: ["https://excluded.example/path"],
        mode: "compatibility",
      }),
    ).toEqual({
      policy: {
        schemaVersion: 2,
        excludedOrigins: ["https://excluded.example"],
        protectedOrigins: [],
        mode: "off",
      },
      resetReason: "legacy-enabled-reset",
    });
  });

  it("converts origins to concrete content-script match patterns", () => {
    expect(originToMatchPattern("https://Example.COM/path")).toBe("https://example.com/*");
    expect(originToMatchPattern("http://localhost/page")).toBe("http://localhost/*");
    expect(originToMatchPattern("http://localhost:5173/page")).toBeNull();
    expect(originToMatchPattern("file:///tmp/page.html")).toBeNull();
  });
});
