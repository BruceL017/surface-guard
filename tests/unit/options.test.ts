import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  addExcludedOrigin,
  addProtectedOrigin,
  createPolicySaveQueue,
  defaultStoredPolicy,
  getProtectionLifecycleState,
  getProtectionStatusText,
  hasProtectedSitePermissions,
  messageForPolicyReset,
  normalizeStoredPolicy,
  OPEN_PAGES_REFRESH_MESSAGE,
  parseHttpOrigin,
  parseSupportedSiteOrigin,
  removeOriginPermission,
  removeProtectedOrigin,
  requestOriginPermission,
  setProtectionEnabled
} from "../../src/options/options";

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((innerResolve) => {
    resolve = innerResolve;
  });

  return { promise, resolve };
}

function permissionsApi(result = true) {
  return {
    permissions: {
      contains: vi.fn((_details: { origins: string[] }, callback: (granted: boolean) => void) => {
        callback(result);
      }),
      request: vi.fn((_details: { origins: string[] }, callback: (granted: boolean) => void) => {
        callback(result);
      }),
      remove: vi.fn((_details: { origins: string[] }, callback: (removed: boolean) => void) => {
        callback(result);
      }),
    },
    runtime: {},
  };
}

describe("options policy helpers", () => {
  it("defaults fresh installs to per-site protection off", () => {
    expect(defaultStoredPolicy()).toEqual({
      schemaVersion: 2,
      excludedOrigins: [],
      protectedOrigins: [],
      mode: "off",
    });

    expect(normalizeStoredPolicy(undefined)).toEqual(defaultStoredPolicy());
  });

  it("does not enable protection until a protected site exists", () => {
    expect(setProtectionEnabled(defaultStoredPolicy(), true)).toEqual(defaultStoredPolicy());

    const protectedPolicy = addProtectedOrigin(defaultStoredPolicy(), parseHttpOrigin("https://example.com/path")!);
    expect(protectedPolicy).toEqual({
      schemaVersion: 2,
      excludedOrigins: [],
      protectedOrigins: ["https://example.com"],
      mode: "per-site",
    });
    expect(setProtectionEnabled(protectedPolicy, false)).toEqual({
      ...protectedPolicy,
      mode: "off",
    });
  });

  it("normalizes only http and https origins for site inputs", () => {
    expect(parseHttpOrigin("https://example.com/path?x=1")).toBe("https://example.com");
    expect(parseHttpOrigin("http://localhost:5173/page")).toBe("http://localhost:5173");
    expect(parseHttpOrigin("ftp://example.com")).toBeNull();
    expect(parseHttpOrigin("not a url")).toBeNull();
  });

  it("rejects non-default ports for configurable site origins", () => {
    expect(parseSupportedSiteOrigin("https://example.com:443/path")).toBe("https://example.com");
    expect(parseSupportedSiteOrigin("http://localhost/page")).toBe("http://localhost");
    expect(parseSupportedSiteOrigin("http://localhost:5173/page")).toBeNull();
  });

  it("adds and removes protected sites without duplicate entries", () => {
    const withSite = addProtectedOrigin(
      addProtectedOrigin(defaultStoredPolicy(), "https://example.com"),
      "https://example.com",
    );

    expect(withSite).toEqual({
      schemaVersion: 2,
      excludedOrigins: [],
      protectedOrigins: ["https://example.com"],
      mode: "per-site",
    });
    expect(removeProtectedOrigin(withSite, "https://example.com")).toEqual(defaultStoredPolicy());
  });

  it("deduplicates excluded origins without changing protected sites", () => {
    const protectedPolicy = addProtectedOrigin(defaultStoredPolicy(), "https://protected.example");

    expect(
      addExcludedOrigin(
        addExcludedOrigin(protectedPolicy, "https://example.com"),
        "https://example.com",
      ),
    ).toEqual({
      schemaVersion: 2,
      excludedOrigins: ["https://example.com"],
      protectedOrigins: ["https://protected.example"],
      mode: "per-site",
    });
  });

  it("keeps protected and excluded origins mutually exclusive", () => {
    const protectedPolicy = addProtectedOrigin(
      {
        ...defaultStoredPolicy(),
        excludedOrigins: ["https://example.com"],
      },
      "https://example.com",
    );

    expect(protectedPolicy).toEqual({
      schemaVersion: 2,
      excludedOrigins: [],
      protectedOrigins: ["https://example.com"],
      mode: "per-site",
    });
    expect(addExcludedOrigin(protectedPolicy, "https://example.com")).toEqual(protectedPolicy);
  });

  it("treats invalid stored settings as off", () => {
    expect(
      normalizeStoredPolicy({
        schemaVersion: 2,
        excludedOrigins: [],
        protectedOrigins: ["file:///tmp/page.html"],
        mode: "per-site",
      }),
    ).toEqual(defaultStoredPolicy());
  });

  it("distinguishes active, needs site permission, off, and error lifecycle states", () => {
    const active = addProtectedOrigin(defaultStoredPolicy(), "https://example.com");

    expect(getProtectionLifecycleState(active, true, false)).toBe("active");
    expect(getProtectionStatusText("active")).toBe("Active");
    expect(getProtectionLifecycleState(active, false, false)).toBe("needs-host-access");
    expect(getProtectionStatusText("needs-host-access")).toBe("Needs site permission");
    expect(getProtectionLifecycleState(defaultStoredPolicy(), false, false)).toBe("off");
    expect(getProtectionStatusText("off")).toBe("Off");
    expect(getProtectionLifecycleState(active, true, true)).toBe("error");
    expect(getProtectionStatusText("error")).toBe("Error");
  });

  it("requests and checks permissions with concrete origin match patterns", async () => {
    const api = permissionsApi();

    await expect(hasProtectedSitePermissions(api, ["https://example.com/path"])).resolves.toBe(true);
    await expect(requestOriginPermission(api, "http://localhost/page")).resolves.toBe(true);
    await expect(requestOriginPermission(api, "http://localhost:5173/page")).resolves.toBe(false);
    await expect(removeOriginPermission(api, "https://example.com/path")).resolves.toBe(true);

    expect(api.permissions.contains).toHaveBeenCalledWith(
      { origins: ["https://example.com/*"] },
      expect.any(Function),
    );
    expect(api.permissions.request).toHaveBeenCalledWith(
      { origins: ["http://localhost/*"] },
      expect.any(Function),
    );
    expect(api.permissions.remove).toHaveBeenCalledWith(
      { origins: ["https://example.com/*"] },
      expect.any(Function),
    );
  });

  it("queues policy saves so quick edits build on the latest saved policy", async () => {
    const firstSave = deferred<boolean>();
    const persist = vi
      .fn()
      .mockReturnValueOnce(firstSave.promise)
      .mockResolvedValueOnce(true);
    const queue = createPolicySaveQueue(defaultStoredPolicy(), persist);

    const first = queue.enqueue((current) => addProtectedOrigin(current, "https://a.example"));
    const second = queue.enqueue((current) => addExcludedOrigin(current, "https://b.example"));

    await Promise.resolve();
    expect(persist).toHaveBeenCalledTimes(1);
    expect(persist).toHaveBeenLastCalledWith({
      ...defaultStoredPolicy(),
      protectedOrigins: ["https://a.example"],
      mode: "per-site",
    });

    firstSave.resolve(true);
    await Promise.all([first, second]);

    expect(persist).toHaveBeenCalledTimes(2);
    expect(queue.current()).toEqual({
      ...defaultStoredPolicy(),
      excludedOrigins: ["https://b.example"],
      protectedOrigins: ["https://a.example"],
      mode: "per-site",
    });
  });

  it("shows policy reset reasons instead of silently falling back to off", () => {
    expect(messageForPolicyReset("legacy-enabled-reset")).toMatch(/choose protected sites/i);
    expect(messageForPolicyReset("unsupported-schema")).toMatch(/reset/i);
    expect(messageForPolicyReset("invalid-protected-origin")).toMatch(/protected site/i);
  });
});

describe("options copy", () => {
  it("does not promise hidden operation or access-rule workarounds", () => {
    const html = readFileSync(resolve(process.cwd(), "src/options/index.html"), "utf8").toLowerCase();

    expect(html).not.toMatch(/undetect|stealth|bypass|risk-control|anti-cheat|anti-sybil/);
  });

  it("sets expectations for per-site host access and already-open pages", () => {
    const html = readFileSync(resolve(process.cwd(), "src/options/index.html"), "utf8").toLowerCase();

    expect(html).toContain("exact origin permission");
    expect(html).toContain("protected sites");
    expect(OPEN_PAGES_REFRESH_MESSAGE.toLowerCase()).toContain("refresh");
  });
});
