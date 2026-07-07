import { describe, expect, it, vi } from "vitest";

import {
  CONTENT_SCRIPT_ID,
  HEALTH_CONTENT_SCRIPT_ID,
  ISOLATED_HEALTH_CONTENT_SCRIPT,
  MAIN_WORLD_CONTENT_SCRIPT,
  syncMainWorldContentScriptRegistration,
  type ContentRegistrationDependencies,
  type RegisteredContentScript,
} from "../../src/background/content-registration";

const activePolicy = {
  schemaVersion: 2,
  protectedOrigins: ["https://protected.example/path"],
  excludedOrigins: [],
  mode: "per-site",
};

function deps(options: {
  hasPermission?: boolean;
  grantedOrigins?: string[];
  registered?: RegisteredContentScript[];
} = {}): ContentRegistrationDependencies {
  return {
    permissions: {
      contains: vi.fn(({ origins }: { origins: string[] }) => {
        if (options.grantedOrigins) {
          return Promise.resolve(origins.every((origin) => options.grantedOrigins!.includes(origin)));
        }

        return Promise.resolve(options.hasPermission ?? true);
      }),
    },
    scripting: {
      getRegisteredContentScripts: vi
        .fn()
        .mockResolvedValue(options.registered ?? []),
      registerContentScripts: vi.fn().mockResolvedValue(undefined),
      updateContentScripts: vi.fn().mockResolvedValue(undefined),
      unregisterContentScripts: vi.fn().mockResolvedValue(undefined),
    },
  };
}

function expectedScripts(matches: string[], excludeMatches: string[] = []): RegisteredContentScript[] {
  return [
    {
      ...ISOLATED_HEALTH_CONTENT_SCRIPT,
      matches,
      excludeMatches,
    },
    {
      ...MAIN_WORLD_CONTENT_SCRIPT,
      matches,
      excludeMatches,
    },
  ];
}

const scriptIds = [CONTENT_SCRIPT_ID, HEALTH_CONTENT_SCRIPT_ID];

describe("dynamic MAIN-world content script registration", () => {
  it("registers only when policy is active and host permission exists", async () => {
    const chrome = deps();

    await syncMainWorldContentScriptRegistration(activePolicy, chrome);

    expect(chrome.permissions.contains).toHaveBeenCalledWith({
      origins: ["https://protected.example/*"],
    });
    expect(chrome.scripting.registerContentScripts).toHaveBeenCalledWith(expectedScripts(["https://protected.example/*"]));
  });

  it("uses the required dynamic content script settings", () => {
    expect(MAIN_WORLD_CONTENT_SCRIPT).toMatchObject({
      id: CONTENT_SCRIPT_ID,
      js: ["content/main-world.js"],
      matches: [],
      world: "MAIN",
      runAt: "document_start",
      allFrames: true,
      matchOriginAsFallback: true,
    });
    expect(ISOLATED_HEALTH_CONTENT_SCRIPT).toMatchObject({
      id: HEALTH_CONTENT_SCRIPT_ID,
      js: ["content/isolated-health.js"],
      matches: [],
      world: "ISOLATED",
      runAt: "document_start",
      allFrames: true,
      matchOriginAsFallback: true,
    });
  });

  it("repairs registrations that would miss inherited-origin frames", async () => {
    const chrome = deps({
      registered: [
        {
          ...MAIN_WORLD_CONTENT_SCRIPT,
          matches: ["https://protected.example/*"],
          matchOriginAsFallback: false,
          excludeMatches: [],
        },
      ],
    });

    await syncMainWorldContentScriptRegistration(activePolicy, chrome);

    expect(chrome.scripting.unregisterContentScripts).toHaveBeenCalledWith({
      ids: scriptIds,
    });
    expect(chrome.scripting.registerContentScripts).toHaveBeenCalledWith(expectedScripts(["https://protected.example/*"]));
  });

  it("unregisters when disabled", async () => {
    const chrome = deps({
      registered: expectedScripts(["https://protected.example/*"]),
    });

    await syncMainWorldContentScriptRegistration(
      {
        schemaVersion: 2,
        protectedOrigins: [],
        excludedOrigins: [],
        mode: "off",
      },
      chrome,
    );

    expect(chrome.scripting.unregisterContentScripts).toHaveBeenCalledWith({
      ids: scriptIds,
    });
    expect(chrome.scripting.registerContentScripts).not.toHaveBeenCalled();
  });

  it("unregisters when permission is revoked while enabled", async () => {
    const chrome = deps({
      hasPermission: false,
      registered: expectedScripts(["https://protected.example/*"]),
    });

    await syncMainWorldContentScriptRegistration(activePolicy, chrome);

    expect(chrome.scripting.unregisterContentScripts).toHaveBeenCalledWith({
      ids: scriptIds,
    });
  });

  it("keeps granted protected origins registered when another origin lacks permission", async () => {
    const chrome = deps({
      grantedOrigins: ["https://a.example/*"],
    });

    await syncMainWorldContentScriptRegistration(
      {
        schemaVersion: 2,
        protectedOrigins: ["https://a.example/path", "https://b.example/path"],
        excludedOrigins: [],
        mode: "per-site",
      },
      chrome,
    );

    expect(chrome.permissions.contains).toHaveBeenCalledWith({
      origins: ["https://a.example/*"],
    });
    expect(chrome.permissions.contains).toHaveBeenCalledWith({
      origins: ["https://b.example/*"],
    });
    expect(chrome.scripting.registerContentScripts).toHaveBeenCalledWith(expectedScripts(["https://a.example/*"]));
    expect(chrome.scripting.unregisterContentScripts).not.toHaveBeenCalled();
  });

  it("keeps excludeMatches limited to protected origins", async () => {
    const chrome = deps({
      registered: expectedScripts(["https://protected.example/*"]),
    });

    await syncMainWorldContentScriptRegistration(
      {
        schemaVersion: 2,
        protectedOrigins: ["https://protected.example/path"],
        excludedOrigins: ["https://other.example/path", "https://protected.example/path"],
        mode: "per-site",
      },
      chrome,
    );

    expect(chrome.scripting.updateContentScripts).toHaveBeenCalledWith([
      {
        id: HEALTH_CONTENT_SCRIPT_ID,
        matches: ["https://protected.example/*"],
        excludeMatches: ["https://protected.example/*"],
      },
      {
        id: CONTENT_SCRIPT_ID,
        matches: ["https://protected.example/*"],
        excludeMatches: ["https://protected.example/*"],
      },
    ]);
    expect(chrome.scripting.registerContentScripts).not.toHaveBeenCalled();
  });

  it("does nothing when the existing registration already matches", async () => {
    const chrome = deps({
      registered: expectedScripts(["https://protected.example/*"]),
    });

    await syncMainWorldContentScriptRegistration(activePolicy, chrome);

    expect(chrome.scripting.updateContentScripts).not.toHaveBeenCalled();
    expect(chrome.scripting.registerContentScripts).not.toHaveBeenCalled();
    expect(chrome.scripting.unregisterContentScripts).not.toHaveBeenCalled();
  });

  it("repairs duplicate registrations by unregistering before registering", async () => {
    const chrome = deps({
      registered: [
        { ...ISOLATED_HEALTH_CONTENT_SCRIPT, matches: ["https://protected.example/*"], excludeMatches: [] },
        { ...MAIN_WORLD_CONTENT_SCRIPT, matches: ["https://protected.example/*"], excludeMatches: [] },
        { ...MAIN_WORLD_CONTENT_SCRIPT, matches: ["https://protected.example/*"], excludeMatches: [] },
      ],
    });

    await syncMainWorldContentScriptRegistration(activePolicy, chrome);

    expect(chrome.scripting.unregisterContentScripts).toHaveBeenCalledWith({
      ids: scriptIds,
    });
    expect(chrome.scripting.registerContentScripts).toHaveBeenCalledWith(expectedScripts(["https://protected.example/*"]));
  });

  it("fails closed for invalid origin entries", async () => {
    const chrome = deps({
      registered: expectedScripts(["https://protected.example/*"]),
    });

    await syncMainWorldContentScriptRegistration(
      {
        schemaVersion: 2,
        protectedOrigins: ["https://protected.example"],
        excludedOrigins: ["not a url"],
        mode: "per-site",
      },
      chrome,
    );

    expect(chrome.scripting.unregisterContentScripts).toHaveBeenCalledWith({
      ids: scriptIds,
    });
    expect(chrome.scripting.registerContentScripts).not.toHaveBeenCalled();
  });
});
