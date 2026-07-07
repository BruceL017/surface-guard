import { syncMainWorldContentScriptRegistration } from "./content-registration";
import { readStoredPolicy } from "../policy/policy-engine";
import { POLICY_STORAGE_KEY, REQUIRED_HOST_PERMISSIONS } from "../shared/constants";
import type { PermissionsApi, ScriptingApi } from "./content-registration";
import type { StorageArea } from "../shared/storage";

type Listener<T extends (...args: never[]) => void> = {
  addListener(listener: T): void;
};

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
  };
  permissions: PermissionsApi & {
    onAdded?: Listener<(permissions: { origins?: string[] }) => void>;
    onRemoved?: Listener<(permissions: { origins?: string[] }) => void>;
  };
  scripting: ScriptingApi;
}

declare const chrome: ServiceWorkerChromeApi | undefined;

export async function syncRegistrationFromStorage(
  api: ServiceWorkerChromeApi,
): Promise<void> {
  const policy = await readStoredPolicy(api.storage.local);
  await syncMainWorldContentScriptRegistration(policy, {
    permissions: api.permissions,
    scripting: api.scripting,
  });
}

function affectsRequiredHostPermissions(permissions: { origins?: string[] }): boolean {
  return (
    permissions.origins?.some((origin) =>
      REQUIRED_HOST_PERMISSIONS.includes(
        origin as (typeof REQUIRED_HOST_PERMISSIONS)[number],
      ),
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
