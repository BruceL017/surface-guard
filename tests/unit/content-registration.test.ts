import { describe, expect, it, vi } from "vitest";

import {
  CONTENT_SCRIPT_ID,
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
  registered?: RegisteredContentScript[];
} = {}): ContentRegistrationDependencies {
  return {
    permissions: {
      contains: vi.fn().mockResolvedValue(options.hasPermission ?? true),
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

describe("dynamic MAIN-world content script registration", () => {
  it("registers only when policy is active and host permission exists", async () => {
    const chrome = deps();

    await syncMainWorldContentScriptRegistration(activePolicy, chrome);

    expect(chrome.permissions.contains).toHaveBeenCalledWith({
      origins: ["https://protected.example/*"],
    });
    expect(chrome.scripting.registerContentScripts).toHaveBeenCalledWith([
      {
        ...MAIN_WORLD_CONTENT_SCRIPT,
        matches: ["https://protected.example/*"],
        excludeMatches: [],
      },
    ]);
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
      ids: [CONTENT_SCRIPT_ID],
    });
    expect(chrome.scripting.registerContentScripts).toHaveBeenCalledWith([
      {
        ...MAIN_WORLD_CONTENT_SCRIPT,
        matches: ["https://protected.example/*"],
        excludeMatches: [],
      },
    ]);
  });

  it("unregisters when disabled", async () => {
    const chrome = deps({
      registered: [{ ...MAIN_WORLD_CONTENT_SCRIPT, matches: ["https://protected.example/*"], excludeMatches: [] }],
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
      ids: [CONTENT_SCRIPT_ID],
    });
    expect(chrome.scripting.registerContentScripts).not.toHaveBeenCalled();
  });

  it("unregisters when permission is revoked while enabled", async () => {
    const chrome = deps({
      hasPermission: false,
      registered: [{ ...MAIN_WORLD_CONTENT_SCRIPT, matches: ["https://protected.example/*"], excludeMatches: [] }],
    });

    await syncMainWorldContentScriptRegistration(activePolicy, chrome);

    expect(chrome.scripting.unregisterContentScripts).toHaveBeenCalledWith({
      ids: [CONTENT_SCRIPT_ID],
    });
  });

  it("keeps excludeMatches limited to protected origins", async () => {
    const chrome = deps({
      registered: [{ ...MAIN_WORLD_CONTENT_SCRIPT, matches: ["https://protected.example/*"], excludeMatches: [] }],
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
        id: CONTENT_SCRIPT_ID,
        matches: ["https://protected.example/*"],
        excludeMatches: ["https://protected.example/*"],
      },
    ]);
    expect(chrome.scripting.registerContentScripts).not.toHaveBeenCalled();
  });

  it("does nothing when the existing registration already matches", async () => {
    const chrome = deps({
      registered: [
        {
          ...MAIN_WORLD_CONTENT_SCRIPT,
          matches: ["https://protected.example/*"],
          excludeMatches: [],
        },
      ],
    });

    await syncMainWorldContentScriptRegistration(activePolicy, chrome);

    expect(chrome.scripting.updateContentScripts).not.toHaveBeenCalled();
    expect(chrome.scripting.registerContentScripts).not.toHaveBeenCalled();
    expect(chrome.scripting.unregisterContentScripts).not.toHaveBeenCalled();
  });

  it("repairs duplicate registrations by unregistering before registering", async () => {
    const chrome = deps({
      registered: [
        { ...MAIN_WORLD_CONTENT_SCRIPT, matches: ["https://protected.example/*"], excludeMatches: [] },
        { ...MAIN_WORLD_CONTENT_SCRIPT, matches: ["https://protected.example/*"], excludeMatches: [] },
      ],
    });

    await syncMainWorldContentScriptRegistration(activePolicy, chrome);

    expect(chrome.scripting.unregisterContentScripts).toHaveBeenCalledWith({
      ids: [CONTENT_SCRIPT_ID],
    });
    expect(chrome.scripting.registerContentScripts).toHaveBeenCalledWith([
      {
          ...MAIN_WORLD_CONTENT_SCRIPT,
          matches: ["https://protected.example/*"],
          excludeMatches: [],
      },
    ]);
  });

  it("fails closed for invalid origin entries", async () => {
    const chrome = deps({
      registered: [{ ...MAIN_WORLD_CONTENT_SCRIPT, matches: ["https://protected.example/*"], excludeMatches: [] }],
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
      ids: [CONTENT_SCRIPT_ID],
    });
    expect(chrome.scripting.registerContentScripts).not.toHaveBeenCalled();
  });
});
