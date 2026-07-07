import { describe, expect, it, vi } from "vitest";

import {
  MAIN_WORLD_HEALTH_MESSAGE_TYPE,
  MAIN_WORLD_HEALTH_STORAGE_KEY,
  POLICY_STORAGE_KEY,
} from "../../src/shared/constants";
import {
  installServiceWorkerListeners,
  syncRegistrationFromStorage,
  type ServiceWorkerChromeApi,
} from "../../src/background/service-worker";
import {
  ISOLATED_HEALTH_CONTENT_SCRIPT,
  MAIN_WORLD_CONTENT_SCRIPT,
} from "../../src/background/content-registration";
import type { StoredPolicy } from "../../src/policy/policy-types";

const protectedOrigin = "https://protected.example";
const protectedMatch = "https://protected.example/*";
const activePolicy: StoredPolicy = {
  schemaVersion: 2,
  excludedOrigins: [],
  protectedOrigins: [protectedOrigin],
  mode: "per-site",
};
const offPolicy: StoredPolicy = {
  schemaVersion: 2,
  excludedOrigins: [],
  protectedOrigins: [],
  mode: "off",
};

function expectedScripts(matches: string[]) {
  return [
    { ...ISOLATED_HEALTH_CONTENT_SCRIPT, matches, excludeMatches: [] },
    { ...MAIN_WORLD_CONTENT_SCRIPT, matches, excludeMatches: [] },
  ];
}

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
  const onAdded =
    createEvent<(permissions: { origins?: string[] }) => void>();

  return {
    storage: {
      local: {
        get: vi.fn().mockResolvedValue({ [POLICY_STORAGE_KEY]: policy }),
        set: vi.fn().mockResolvedValue(undefined),
      },
      onChanged: onChanged.event,
    },
    runtime: {
      onInstalled: onInstalled.event,
      onStartup: onStartup.event,
    },
    permissions: {
      contains: vi.fn().mockResolvedValue(true),
      onAdded: onAdded.event,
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

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((innerResolve) => {
    resolve = innerResolve;
  });

  return { promise, resolve };
}

async function flushAsyncWork(): Promise<void> {
  await new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

describe("background service worker registration sync", () => {
  it("reads policy from storage.local and syncs dynamic registration", async () => {
    const chrome = chromeApi({
      ...activePolicy,
    });

    await syncRegistrationFromStorage(chrome);

    expect(chrome.storage.local.get).toHaveBeenCalledWith(POLICY_STORAGE_KEY);
    expect(chrome.scripting.registerContentScripts).toHaveBeenCalledWith(expectedScripts([protectedMatch]));
  });

  it("acknowledges main-world health messages", () => {
    const chrome = chromeApi(offPolicy);
    const onMessage = createEvent<
      (message: unknown, sender: unknown, sendResponse: (response?: { ok: boolean; error?: string }) => void) => true | void
    >();
    const sendResponse = vi.fn();
    chrome.runtime = { onMessage: onMessage.event };

    installServiceWorkerListeners(chrome);
    onMessage.emit({ type: MAIN_WORLD_HEALTH_MESSAGE_TYPE, ok: false }, {}, sendResponse);

    expect(sendResponse).toHaveBeenCalledWith({ ok: false });
    expect(chrome.storage.local.set).toHaveBeenCalledWith({
      [MAIN_WORLD_HEALTH_STORAGE_KEY]: {
        ok: false,
        origin: "",
      },
    });
  });

  it("syncs again after policy storage changes", () => {
    const chrome = chromeApi(offPolicy);

    installServiceWorkerListeners(chrome);

    expect(chrome.storage.onChanged?.addListener).toHaveBeenCalledTimes(1);
  });

  it("syncs when any optional http or https origin permission changes", async () => {
    const chrome = chromeApi({
      ...activePolicy,
    });
    const onAdded = createEvent<(permissions: { origins?: string[] }) => void>();
    const onRemoved =
      createEvent<(permissions: { origins?: string[] }) => void>();
    chrome.permissions.onAdded = onAdded.event;
    chrome.permissions.onRemoved = onRemoved.event;

    installServiceWorkerListeners(chrome);

    onAdded.emit({ origins: ["https://example.com/*"] });
    onRemoved.emit({ origins: ["http://localhost:3000/*"] });
    onRemoved.emit({ origins: ["file:///tmp/*"] });
    await flushAsyncWork();

    expect(chrome.storage.local.get).toHaveBeenCalledTimes(2);
  });

  it("serializes registration sync and lets the latest storage state win", async () => {
    const firstGet = deferred<Record<string, unknown>>();
    const firstRegistration = deferred<void>();
    const chrome = chromeApi({
      ...activePolicy,
    });

    chrome.storage.local.get = vi
      .fn()
      .mockReturnValueOnce(firstGet.promise)
      .mockResolvedValueOnce({
        [POLICY_STORAGE_KEY]: {
          ...offPolicy,
        },
      });
    chrome.scripting.registerContentScripts = vi
      .fn()
      .mockReturnValueOnce(firstRegistration.promise);
    chrome.scripting.getRegisteredContentScripts = vi
      .fn()
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce(expectedScripts([protectedMatch]));

    const firstSync = syncRegistrationFromStorage(chrome);
    const secondSync = syncRegistrationFromStorage(chrome);

    firstGet.resolve({
      [POLICY_STORAGE_KEY]: {
        ...activePolicy,
      },
    });
    await Promise.resolve();
    expect(chrome.storage.local.get).toHaveBeenCalledTimes(1);

    firstRegistration.resolve();
    await Promise.all([firstSync, secondSync]);

    expect(chrome.storage.local.get).toHaveBeenCalledTimes(2);
    expect(chrome.scripting.unregisterContentScripts).toHaveBeenCalledWith({
      ids: ["surface-guard-main-world", "surface-guard-isolated-health"],
    });
  });
});
