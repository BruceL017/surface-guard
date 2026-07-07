import { syncMainWorldContentScriptRegistration } from "./content-registration";
import { readStoredPolicy } from "../policy/policy-engine";
import {
  MAIN_WORLD_HEALTH_MESSAGE_TYPE,
  MAIN_WORLD_HEALTH_STORAGE_KEY,
  POLICY_STORAGE_KEY,
  SYNC_MESSAGE_TYPE,
} from "../shared/constants";
import type { PermissionsApi, ScriptingApi } from "./content-registration";
import type { StorageArea } from "../shared/storage";

type Listener<T extends (...args: never[]) => void> = {
  addListener(listener: T): void;
};

type MessageSender = unknown;
type SendResponse = (response?: { ok: boolean; error?: string }) => void;

export interface ServiceWorkerChromeApi {
  storage: {
    local: StorageArea;
    onChanged?: Listener<
      (
        changes: Record<string, unknown>,
        areaName: "local" | "sync" | "managed" | string,
      ) => void
    >;
  };
  runtime?: {
    onInstalled?: Listener<() => void>;
    onStartup?: Listener<() => void>;
    onMessage?: Listener<
      (message: unknown, sender: MessageSender, sendResponse: SendResponse) => true | void
    >;
  };
  permissions: PermissionsApi & {
    onAdded?: Listener<(permissions: { origins?: string[] }) => void>;
    onRemoved?: Listener<(permissions: { origins?: string[] }) => void>;
  };
  scripting: ScriptingApi;
}

declare const chrome: ServiceWorkerChromeApi | undefined;

const syncState = new WeakMap<
  ServiceWorkerChromeApi,
  { running: Promise<void> | null; pending: boolean }
>();

function stateFor(api: ServiceWorkerChromeApi) {
  let state = syncState.get(api);

  if (!state) {
    state = { running: null, pending: false };
    syncState.set(api, state);
  }

  return state;
}

async function runLatestSync(api: ServiceWorkerChromeApi): Promise<void> {
  const state = stateFor(api);

  state.pending = true;

  if (state.running) {
    return state.running;
  }

  state.running = (async () => {
    while (state.pending) {
      state.pending = false;
      const policy = await readStoredPolicy(api.storage.local);
      await syncMainWorldContentScriptRegistration(policy, {
        permissions: api.permissions,
        scripting: api.scripting,
      });
    }
  })();

  try {
    await state.running;
  } finally {
    state.running = null;
  }
}

export async function syncRegistrationFromStorage(
  api: ServiceWorkerChromeApi,
): Promise<void> {
  await runLatestSync(api);
}

function affectsRequiredHostPermissions(permissions: { origins?: string[] }): boolean {
  return (
    permissions.origins?.some(
      (origin) => origin.startsWith("http://") || origin.startsWith("https://"),
    ) ?? false
  );
}

export function installServiceWorkerListeners(api: ServiceWorkerChromeApi): void {
  const sync = () => {
    void syncRegistrationFromStorage(api);
  };

  api.runtime?.onInstalled?.addListener(sync);
  api.runtime?.onStartup?.addListener(sync);
  api.storage.onChanged?.addListener((changes, areaName) => {
    if (areaName === "local" && POLICY_STORAGE_KEY in changes) {
      sync();
    }
  });
  api.runtime?.onMessage?.addListener((message, _sender, sendResponse) => {
    if (
      typeof message === "object" &&
      message !== null &&
      "type" in message &&
      message.type === MAIN_WORLD_HEALTH_MESSAGE_TYPE
    ) {
      const healthMessage = message as { ok?: unknown; origin?: unknown };
      const ok = Boolean(healthMessage.ok);
      if (!ok) {
        void api.storage.local.set?.({
          [MAIN_WORLD_HEALTH_STORAGE_KEY]: {
            ok,
            origin: typeof healthMessage.origin === "string" ? healthMessage.origin : "",
          },
        });
      }

      sendResponse({ ok });
      return undefined;
    }

    if (
      typeof message === "object" &&
      message !== null &&
      "type" in message &&
      message.type === SYNC_MESSAGE_TYPE
    ) {
      void syncRegistrationFromStorage(api).then(
        () => {
          sendResponse({ ok: true });
        },
        (error: unknown) => {
          sendResponse({
            ok: false,
            error: error instanceof Error ? error.message : "Registration sync failed.",
          });
        },
      );
      return true;
    }

    return undefined;
  });
  api.permissions.onAdded?.addListener((permissions) => {
    if (affectsRequiredHostPermissions(permissions)) {
      sync();
    }
  });
  api.permissions.onRemoved?.addListener((permissions) => {
    if (affectsRequiredHostPermissions(permissions)) {
      sync();
    }
  });
}

if (typeof chrome !== "undefined") {
  installServiceWorkerListeners(chrome);
}
