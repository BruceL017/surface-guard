import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  addExcludedOrigin,
  defaultStoredPolicy,
  normalizeStoredPolicy,
  parseHttpOrigin,
  setProtectionEnabled
} from "../../src/options/options";

describe("options policy helpers", () => {
  it("defaults fresh installs to protection off", () => {
    expect(defaultStoredPolicy()).toEqual({
      schemaVersion: 1,
      enabled: false,
      excludedOrigins: [],
      mode: "off"
    });

    expect(normalizeStoredPolicy(undefined)).toEqual(defaultStoredPolicy());
  });

  it("keeps enabled state compatible with StoredPolicy mode", () => {
    expect(setProtectionEnabled(defaultStoredPolicy(), true)).toEqual({
      schemaVersion: 1,
      enabled: true,
      excludedOrigins: [],
      mode: "compatibility"
    });

    expect(setProtectionEnabled(setProtectionEnabled(defaultStoredPolicy(), true), false)).toEqual(
      defaultStoredPolicy()
    );
  });

  it("normalizes only http and https origins for exclusions", () => {
    expect(parseHttpOrigin("https://example.com/path?x=1")).toBe("https://example.com");
    expect(parseHttpOrigin("http://localhost:5173/page")).toBe("http://localhost:5173");
    expect(parseHttpOrigin("ftp://example.com")).toBeNull();
    expect(parseHttpOrigin("not a url")).toBeNull();
  });

  it("deduplicates excluded origins without changing other settings", () => {
    const enabled = setProtectionEnabled(defaultStoredPolicy(), true);

    expect(addExcludedOrigin(addExcludedOrigin(enabled, "https://example.com"), "https://example.com")).toEqual({
      schemaVersion: 1,
      enabled: true,
      excludedOrigins: ["https://example.com"],
      mode: "compatibility"
    });
  });

  it("treats invalid stored settings as off", () => {
    expect(normalizeStoredPolicy({
      schemaVersion: 1,
      enabled: true,
      excludedOrigins: ["file:///tmp/page.html"],
      mode: "compatibility"
    })).toEqual(defaultStoredPolicy());
  });
});

describe("options copy", () => {
  it("does not promise hidden operation or access-rule workarounds", () => {
    const html = readFileSync(resolve(process.cwd(), "src/options/index.html"), "utf8").toLowerCase();

    expect(html).not.toMatch(/undetect|stealth|bypass|risk-control|anti-cheat|anti-sybil/);
  });
});
