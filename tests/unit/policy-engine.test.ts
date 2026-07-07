import { describe, expect, it } from "vitest";

import {
  OFF_POLICY,
  evaluatePolicyForUrl,
  isPolicyActive,
  normalizeStoredPolicy,
} from "../../src/policy/policy-engine";

describe("policy engine", () => {
  it("returns Off for unknown or invalid stored policies", () => {
    expect(normalizeStoredPolicy(undefined)).toEqual(OFF_POLICY);
    expect(normalizeStoredPolicy({ enabled: true })).toEqual(OFF_POLICY);
    expect(
      normalizeStoredPolicy({
        schemaVersion: 2,
        enabled: true,
        excludedOrigins: [],
        mode: "compatibility",
      }),
    ).toEqual(OFF_POLICY);
    expect(
      normalizeStoredPolicy({
        schemaVersion: 1,
        enabled: true,
        excludedOrigins: ["not a url"],
        mode: "compatibility",
      }),
    ).toEqual(OFF_POLICY);
  });

  it("normalizes valid policies and preserves exact origins", () => {
    expect(
      normalizeStoredPolicy({
        schemaVersion: 1,
        enabled: true,
        excludedOrigins: [
          "https://Example.COM/path",
          "https://example.com",
          "http://example.com:8080/page",
        ],
        mode: "compatibility",
      }),
    ).toEqual({
      schemaVersion: 1,
      enabled: true,
      excludedOrigins: ["https://example.com", "http://example.com:8080"],
      mode: "compatibility",
    });
  });

  it("only treats enabled compatibility policy as active", () => {
    expect(
      isPolicyActive({
        schemaVersion: 1,
        enabled: true,
        excludedOrigins: [],
        mode: "compatibility",
      }),
    ).toBe(true);
    expect(
      isPolicyActive({
        schemaVersion: 1,
        enabled: true,
        excludedOrigins: [],
        mode: "off",
      }),
    ).toBe(false);
  });

  it("returns Off for invalid page URLs", () => {
    expect(
      evaluatePolicyForUrl(
        {
          schemaVersion: 1,
          enabled: true,
          excludedOrigins: [],
          mode: "compatibility",
        },
        "not a url",
      ),
    ).toEqual({ enabled: false, mode: "off", origin: null });
  });

  it("uses exact origin exclusions instead of eTLD+1 grouping", () => {
    const policy = normalizeStoredPolicy({
      schemaVersion: 1,
      enabled: true,
      excludedOrigins: ["https://a.example.com"],
      mode: "compatibility",
    });

    expect(evaluatePolicyForUrl(policy, "https://a.example.com/page")).toEqual({
      enabled: false,
      mode: "off",
      origin: "https://a.example.com",
    });
    expect(evaluatePolicyForUrl(policy, "https://b.example.com/page")).toEqual({
      enabled: true,
      mode: "compatibility",
      origin: "https://b.example.com",
    });
  });
});
