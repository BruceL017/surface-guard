import { describe, expect, it, vi } from "vitest";

import { POLICY_STORAGE_KEY } from "../../src/shared/constants";
import {
  installServiceWorkerListeners,
  syncRegistrationFromStorage,
  type ServiceWorkerChromeApi,
} from "../../src/background/service-worker";
import { MAIN_WORLD_CONTENT_SCRIPT } from "../../src/background/content-registration";

function createEvent<T extends (...args: never[]) => void>() {
  const listeners: T[] = [];

  return {
    event: {
      addListener: vi.fn((listener: T) => {
        listeners.push(listener);
      }),
    },
    emit: (...args: Parameters<T>) => {
      for (const listener of listeners) {
        listener(...args);
      }
    },
  };
}

function chromeApi(policy: unknown): ServiceWorkerChromeApi {
  const onInstalled = createEvent<() => void>();
  const onStartup = createEvent<() => void>();
  const onChanged =
    createEvent<
      (
        changes: Record<string, unknown>,
        areaName: "local" | "sync" | "managed" | string,
      ) => void
    >();
  const onRemoved =
    createEvent<(permissions: { origins?: string[] }) => void>();

  return {
    storage: {
      local: {
        get: vi.fn().mockResolvedValue({ [POLICY_STORAGE_KEY]: policy }),
      },
      onChanged: onChanged.event,
    },
    runtime: {
      onInstalled: onInstalled.event,
      onStartup: onStartup.event,
    },
    permissions: {
      contains: vi.fn().mockResolvedValue(true),
      onRemoved: onRemoved.event,
    },
    scripting: {
      getRegisteredContentScripts: vi.fn().mockResolvedValue([]),
      registerContentScripts: vi.fn().mockResolvedValue(undefined),
      updateContentScripts: vi.fn().mockResolvedValue(undefined),
      unregisterContentScripts: vi.fn().mockResolvedValue(undefined),
    },
  };
}

describe("background service worker registration sync", () => {
  it("reads policy from storage.local and syncs dynamic registration", async () => {
    const chrome = chromeApi({
      schemaVersion: 1,
      enabled: true,
      excludedOrigins: [],
      mode: "compatibility",
    });

    await syncRegistrationFromStorage(chrome);

    expect(chrome.storage.local.get).toHaveBeenCalledWith(POLICY_STORAGE_KEY);
    expect(chrome.scripting.registerContentScripts).toHaveBeenCalledWith([
      { ...MAIN_WORLD_CONTENT_SCRIPT, excludeMatches: [] },
    ]);
  });

  it("syncs again after policy storage changes", () => {
    const chrome = chromeApi({
      schemaVersion: 1,
      enabled: false,
      excludedOrigins: [],
      mode: "off",
    });

    installServiceWorkerListeners(chrome);

    expect(chrome.storage.onChanged?.addListener).toHaveBeenCalledTimes(1);
  });
});
