import { describe, expect, it, vi } from "vitest";

import {
  CONTENT_SCRIPT_ID,
  MAIN_WORLD_CONTENT_SCRIPT,
  syncMainWorldContentScriptRegistration,
  type ContentRegistrationDependencies,
  type RegisteredContentScript,
} from "../../src/background/content-registration";

const activePolicy = {
  schemaVersion: 1,
  enabled: true,
  excludedOrigins: ["https://excluded.example/path"],
  mode: "compatibility",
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
      origins: ["http://*/*", "https://*/*"],
    });
    expect(chrome.scripting.registerContentScripts).toHaveBeenCalledWith([
      {
        ...MAIN_WORLD_CONTENT_SCRIPT,
        excludeMatches: ["https://excluded.example/*"],
      },
    ]);
  });

  it("uses the required dynamic content script settings", () => {
    expect(MAIN_WORLD_CONTENT_SCRIPT).toMatchObject({
      id: CONTENT_SCRIPT_ID,
      js: ["content/main-world.js"],
      matches: ["http://*/*", "https://*/*"],
      world: "MAIN",
      runAt: "document_start",
      allFrames: true,
      matchAboutBlank: false,
      matchOriginAsFallback: false,
    });
  });

  it("unregisters when disabled", async () => {
    const chrome = deps({
      registered: [{ ...MAIN_WORLD_CONTENT_SCRIPT, excludeMatches: [] }],
    });

    await syncMainWorldContentScriptRegistration(
      {
        schemaVersion: 1,
        enabled: false,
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
      registered: [{ ...MAIN_WORLD_CONTENT_SCRIPT, excludeMatches: [] }],
    });

    await syncMainWorldContentScriptRegistration(activePolicy, chrome);

    expect(chrome.scripting.unregisterContentScripts).toHaveBeenCalledWith({
      ids: [CONTENT_SCRIPT_ID],
    });
  });

  it("updates excludeMatches when exclusions change", async () => {
    const chrome = deps({
      registered: [{ ...MAIN_WORLD_CONTENT_SCRIPT, excludeMatches: [] }],
    });

    await syncMainWorldContentScriptRegistration(activePolicy, chrome);

    expect(chrome.scripting.updateContentScripts).toHaveBeenCalledWith([
      {
        id: CONTENT_SCRIPT_ID,
        excludeMatches: ["https://excluded.example/*"],
      },
    ]);
    expect(chrome.scripting.registerContentScripts).not.toHaveBeenCalled();
  });

  it("does nothing when the existing registration already matches", async () => {
    const chrome = deps({
      registered: [
        {
          ...MAIN_WORLD_CONTENT_SCRIPT,
          excludeMatches: ["https://excluded.example/*"],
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
        { ...MAIN_WORLD_CONTENT_SCRIPT, excludeMatches: [] },
        { ...MAIN_WORLD_CONTENT_SCRIPT, excludeMatches: [] },
      ],
    });

    await syncMainWorldContentScriptRegistration(activePolicy, chrome);

    expect(chrome.scripting.unregisterContentScripts).toHaveBeenCalledWith({
      ids: [CONTENT_SCRIPT_ID],
    });
    expect(chrome.scripting.registerContentScripts).toHaveBeenCalledWith([
      {
        ...MAIN_WORLD_CONTENT_SCRIPT,
        excludeMatches: ["https://excluded.example/*"],
      },
    ]);
  });

  it("fails closed for invalid origin entries", async () => {
    const chrome = deps({
      registered: [{ ...MAIN_WORLD_CONTENT_SCRIPT, excludeMatches: [] }],
    });

    await syncMainWorldContentScriptRegistration(
      {
        schemaVersion: 1,
        enabled: true,
        excludedOrigins: ["not a url"],
        mode: "compatibility",
      },
      chrome,
    );

    expect(chrome.scripting.unregisterContentScripts).toHaveBeenCalledWith({
      ids: [CONTENT_SCRIPT_ID],
    });
    expect(chrome.scripting.registerContentScripts).not.toHaveBeenCalled();
  });
});
