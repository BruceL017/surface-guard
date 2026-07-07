import { OFF_POLICY, normalizeStoredPolicy as normalizePolicy } from "../policy/policy-engine";
import { parseHttpOrigin } from "../policy/origin";
import type { StoredPolicy } from "../policy/policy-types";
import { POLICY_STORAGE_KEY, REQUIRED_HOST_PERMISSIONS } from "../shared/constants";

export type { StoredPolicy } from "../policy/policy-types";
export { POLICY_STORAGE_KEY, parseHttpOrigin };

interface ChromeApi {
  permissions?: {
    contains(details: { origins: string[] }, callback: (granted: boolean) => void): void;
    request(details: { origins: string[] }, callback: (granted: boolean) => void): void;
    remove(details: { origins: string[] }, callback: (removed: boolean) => void): void;
  };
  runtime?: {
    lastError?: { message?: string };
    sendMessage?(message: unknown, callback?: () => void): void;
  };
  storage?: {
    local?: {
      clear?(callback?: () => void): void;
      get(keys: string, callback: (items: Record<string, unknown>) => void): void;
      remove(keys: string, callback?: () => void): void;
      set(items: Record<string, unknown>, callback?: () => void): void;
    };
  };
}

export const OPTIONAL_HOST_ORIGINS = [...REQUIRED_HOST_PERMISSIONS];
export const SYNC_MESSAGE_TYPE = "surfaceGuard.settingsChanged";

export function defaultStoredPolicy(): StoredPolicy {
  return { ...OFF_POLICY, excludedOrigins: [] };
}

export function normalizeStoredPolicy(value: unknown): StoredPolicy {
  return normalizePolicy(value);
}

export function setProtectionEnabled(current: StoredPolicy, enabled: boolean): StoredPolicy {
  return {
    ...current,
    enabled,
    mode: enabled ? "compatibility" : "off"
  };
}

export function addExcludedOrigin(current: StoredPolicy, origin: string): StoredPolicy {
  return {
    ...current,
    excludedOrigins: uniqueOrigins([...current.excludedOrigins, origin])
  };
}

export function removeExcludedOrigin(current: StoredPolicy, origin: string): StoredPolicy {
  return {
    ...current,
    excludedOrigins: current.excludedOrigins.filter((entry) => entry !== origin)
  };
}

export async function mountOptionsPage(doc: Document = document, api: ChromeApi | null = getChromeApi()): Promise<void> {
  const page = requiredElement<HTMLElement>(doc, ".page");
  const protectionStatus = requiredElement<HTMLElement>(doc, "#protectionStatus");
  const hostAccessStatus = requiredElement<HTMLElement>(doc, "#hostAccessStatus");
  const requestHostAccessButton = requiredElement<HTMLButtonElement>(doc, "#requestHostAccess");
  const revokeHostAccessButton = requiredElement<HTMLButtonElement>(doc, "#revokeHostAccess");
  const enableProtectionInput = requiredElement<HTMLInputElement>(doc, "#enableProtection");
  const exclusionForm = requiredElement<HTMLFormElement>(doc, "#exclusionForm");
  const originInput = requiredElement<HTMLInputElement>(doc, "#originInput");
  const exclusionList = requiredElement<HTMLUListElement>(doc, "#exclusionList");
  const clearSettingsButton = requiredElement<HTMLButtonElement>(doc, "#clearSettings");
  const message = requiredElement<HTMLElement>(doc, "#message");

  let current = await readStoredPolicy(api);
  let hostAccessGranted = await hasHostAccess(api);

  function showMessage(text: string): void {
    message.textContent = text;
  }

  function render(): void {
    page.classList.toggle("is-on", current.enabled);
    protectionStatus.textContent = current.enabled ? "On" : "Off";
    hostAccessStatus.textContent = hostAccessGranted ? "Granted" : "Not granted";
    enableProtectionInput.checked = current.enabled;
    revokeHostAccessButton.disabled = !hostAccessGranted;
    renderExclusionList(doc, exclusionList, current.excludedOrigins);
  }

  async function save(next: StoredPolicy): Promise<boolean> {
    const saved = await writeStoredPolicy(api, next);
    if (saved) {
      current = next;
      await notifySettingsChanged(api);
      showMessage("Settings saved.");
    } else {
      showMessage("Settings could not be saved in this browser context.");
    }
    render();
    return saved;
  }

  requestHostAccessButton.addEventListener("click", () => {
    void (async () => {
      hostAccessGranted = await requestHostAccess(api);
      showMessage(hostAccessGranted ? "Host access granted." : "Host access was not granted.");
      render();
    })();
  });

  revokeHostAccessButton.addEventListener("click", () => {
    void (async () => {
      hostAccessGranted = !(await revokeHostAccess(api));
      await save(setProtectionEnabled(current, false));
      showMessage(hostAccessGranted ? "Host access could not be revoked." : "Host access revoked.");
    })();
  });

  enableProtectionInput.addEventListener("change", () => {
    void (async () => {
      if (enableProtectionInput.checked && !hostAccessGranted) {
        hostAccessGranted = await requestHostAccess(api);
      }

      if (enableProtectionInput.checked && !hostAccessGranted) {
        await save(setProtectionEnabled(current, false));
        showMessage("Host access is required before protection can turn on.");
        return;
      }

      await save(setProtectionEnabled(current, enableProtectionInput.checked));
    })();
  });

  exclusionForm.addEventListener("submit", (event) => {
    event.preventDefault();
    void (async () => {
      const origin = parseHttpOrigin(originInput.value);
      if (origin === null) {
        showMessage("Enter a full http or https URL.");
        return;
      }

      if (await save(addExcludedOrigin(current, origin))) {
        originInput.value = "";
      }
    })();
  });

  exclusionList.addEventListener("click", (event) => {
    const target = event.target;
    if (!(target instanceof HTMLButtonElement)) {
      return;
    }

    void save(removeExcludedOrigin(current, target.value));
  });

  clearSettingsButton.addEventListener("click", () => {
    void (async () => {
      const cleared = await clearLocalSettings(api);
      if (cleared) {
        current = defaultStoredPolicy();
        await notifySettingsChanged(api);
        showMessage("Local settings cleared.");
      } else {
        showMessage("Local settings could not be cleared in this browser context.");
      }
      render();
    })();
  });

  render();
}

function renderExclusionList(doc: Document, list: HTMLUListElement, origins: string[]): void {
  list.replaceChildren();

  if (origins.length === 0) {
    const empty = doc.createElement("li");
    empty.className = "empty";
    empty.textContent = "No excluded sites.";
    list.append(empty);
    return;
  }

  for (const origin of origins) {
    const item = doc.createElement("li");
    const label = doc.createElement("span");
    const removeButton = doc.createElement("button");

    label.textContent = origin;
    removeButton.type = "button";
    removeButton.className = "button-secondary";
    removeButton.value = origin;
    removeButton.textContent = "Remove";

    item.append(label, removeButton);
    list.append(item);
  }
}

async function readStoredPolicy(api: ChromeApi | null): Promise<StoredPolicy> {
  const storage = api?.storage?.local;
  if (!storage) {
    return defaultStoredPolicy();
  }

  return new Promise((resolve) => {
    storage.get(POLICY_STORAGE_KEY, (items) => {
      resolve(hasLastError(api) ? defaultStoredPolicy() : normalizeStoredPolicy(items[POLICY_STORAGE_KEY]));
    });
  });
}

async function writeStoredPolicy(api: ChromeApi | null, next: StoredPolicy): Promise<boolean> {
  const storage = api?.storage?.local;
  if (!storage) {
    return false;
  }

  return new Promise((resolve) => {
    storage.set({ [POLICY_STORAGE_KEY]: next }, () => {
      resolve(!hasLastError(api));
    });
  });
}

async function clearLocalSettings(api: ChromeApi | null): Promise<boolean> {
  const storage = api?.storage?.local;
  if (!storage) {
    return false;
  }

  return new Promise((resolve) => {
    const callback = () => {
      resolve(!hasLastError(api));
    };

    if (storage.clear) {
      storage.clear(callback);
    } else {
      storage.remove(POLICY_STORAGE_KEY, callback);
    }
  });
}

async function hasHostAccess(api: ChromeApi | null): Promise<boolean> {
  return permissionAction(api, "contains");
}

async function requestHostAccess(api: ChromeApi | null): Promise<boolean> {
  return permissionAction(api, "request");
}

async function revokeHostAccess(api: ChromeApi | null): Promise<boolean> {
  return permissionAction(api, "remove");
}

async function permissionAction(
  api: ChromeApi | null,
  action: "contains" | "request" | "remove"
): Promise<boolean> {
  const permissions = api?.permissions;
  if (!permissions) {
    return false;
  }

  return new Promise((resolve) => {
    permissions[action]({ origins: OPTIONAL_HOST_ORIGINS }, (result) => {
      resolve(hasLastError(api) ? false : result);
    });
  });
}

async function notifySettingsChanged(api: ChromeApi | null): Promise<void> {
  if (!api?.runtime?.sendMessage) {
    return;
  }

  await new Promise<void>((resolve) => {
    api.runtime?.sendMessage?.({ type: SYNC_MESSAGE_TYPE }, () => {
      resolve();
    });
  });
}

function getChromeApi(): ChromeApi | null {
  const globalWithChrome = globalThis as typeof globalThis & { chrome?: ChromeApi };
  return globalWithChrome.chrome ?? null;
}

function hasLastError(api: ChromeApi | null): boolean {
  return Boolean(api?.runtime?.lastError);
}

function uniqueOrigins(origins: string[]): string[] {
  return [...new Set(origins)];
}

function requiredElement<T extends Element>(doc: Document, selector: string): T {
  const element = doc.querySelector(selector);
  if (!element) {
    throw new Error(`Missing options element: ${selector}`);
  }
  return element as T;
}

if (typeof document !== "undefined") {
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => {
      void mountOptionsPage();
    }, { once: true });
  } else {
    void mountOptionsPage();
  }
}
