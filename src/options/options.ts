import {
  OFF_POLICY,
  normalizeStoredPolicy as normalizePolicy,
  normalizeStoredPolicyWithReason,
} from "../policy/policy-engine";
import { originToMatchPattern, parseHttpOrigin, parseSupportedSiteOrigin } from "../policy/origin";
import type { PolicyResetReason, StoredPolicy } from "../policy/policy-types";
import {
  MAIN_WORLD_HEALTH_STORAGE_KEY,
  POLICY_STORAGE_KEY,
  SYNC_MESSAGE_TYPE,
} from "../shared/constants";

export type { StoredPolicy } from "../policy/policy-types";
export { POLICY_STORAGE_KEY, parseHttpOrigin, parseSupportedSiteOrigin };

interface ChromeApi {
  permissions?: {
    contains(details: { origins: string[] }, callback: (granted: boolean) => void): void;
    request(details: { origins: string[] }, callback: (granted: boolean) => void): void;
    remove(details: { origins: string[] }, callback: (removed: boolean) => void): void;
  };
  runtime?: {
    lastError?: { message?: string };
    sendMessage?(
      message: unknown,
      callback?: (response?: SyncRegistrationResponse) => void
    ): void;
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

export const OPEN_PAGES_REFRESH_MESSAGE = "Refresh already open pages for changes to fully apply.";

export type ProtectionLifecycleState = "active" | "needs-host-access" | "off" | "error";

interface ReadPolicyResult {
  policy: StoredPolicy;
  resetReason: PolicyResetReason | null;
}

interface MainWorldHealthStatus {
  ok: boolean;
  origin: string;
}

interface SyncRegistrationResponse {
  ok: boolean;
  error?: string;
}

interface SyncNotificationResult {
  ok: boolean;
  error?: string;
}

export interface PolicySaveQueue {
  current(): StoredPolicy;
  setCurrent(next: StoredPolicy): void;
  enqueue(update: (current: StoredPolicy) => StoredPolicy): Promise<boolean>;
  clear(update: () => Promise<boolean>, next: StoredPolicy): Promise<boolean>;
}

export function defaultStoredPolicy(): StoredPolicy {
  return { ...OFF_POLICY, excludedOrigins: [], protectedOrigins: [] };
}

export function normalizeStoredPolicy(value: unknown): StoredPolicy {
  return normalizePolicy(value);
}

export function getProtectionLifecycleState(
  policy: StoredPolicy,
  protectedSitePermissionsGranted: boolean,
  registrationError: boolean
): ProtectionLifecycleState {
  if (registrationError) {
    return "error";
  }

  if (policy.mode !== "per-site" || policy.protectedOrigins.length === 0) {
    return "off";
  }

  return protectedSitePermissionsGranted ? "active" : "needs-host-access";
}

export function getProtectionStatusText(state: ProtectionLifecycleState): string {
  switch (state) {
    case "active":
      return "Active";
    case "needs-host-access":
      return "Needs site permission";
    case "error":
      return "Error";
    case "off":
      return "Off";
  }
}

export function messageForPolicyReset(reason: PolicyResetReason): string {
  switch (reason) {
    case "invalid-excluded-origin":
    case "invalid-excluded-origins":
      return "Saved settings were reset because an excluded site entry was invalid.";
    case "invalid-protected-origin":
    case "invalid-protected-origins":
      return "Saved settings were reset because a protected site entry was invalid.";
    case "legacy-policy-migrated":
      return "";
    case "legacy-enabled-reset":
      return "Old global protection settings were reset. Choose protected sites again.";
    case "unsupported-schema":
      return "Saved settings were reset because they used an unsupported schema.";
    case "missing-policy":
      return "";
    case "storage-read-error":
      return "Saved settings could not be read in this browser context.";
    case "invalid-enabled":
    case "invalid-mode":
      return "Saved settings were reset because required fields were invalid.";
  }
}

export function createPolicySaveQueue(
  initialPolicy: StoredPolicy,
  persist: (next: StoredPolicy) => Promise<boolean>
): PolicySaveQueue {
  let current = initialPolicy;
  let chain = Promise.resolve();

  return {
    current() {
      return current;
    },
    setCurrent(next) {
      current = next;
    },
    enqueue(update) {
      const run = async () => {
        const next = update(current);
        const saved = await persist(next);

        if (saved) {
          current = next;
        }

        return saved;
      };

      const result = chain.then(run, run);
      chain = result.then(
        () => undefined,
        () => undefined
      );
      return result;
    },
    clear(update, next) {
      const run = async () => {
        const saved = await update();
        if (saved) {
          current = next;
        }

        return saved;
      };

      const result = chain.then(run, run);
      chain = result.then(
        () => undefined,
        () => undefined
      );
      return result;
    }
  };
}

export function setProtectionEnabled(current: StoredPolicy, enabled: boolean): StoredPolicy {
  return {
    ...current,
    mode: enabled && current.protectedOrigins.length > 0 ? "per-site" : "off"
  };
}

export function addProtectedOrigin(current: StoredPolicy, origin: string): StoredPolicy {
  const protectedOrigins = uniqueOrigins([...current.protectedOrigins, origin]);

  return {
    ...current,
    excludedOrigins: current.excludedOrigins.filter((entry) => entry !== origin),
    protectedOrigins,
    mode: protectedOrigins.length > 0 ? "per-site" : "off"
  };
}

export function removeProtectedOrigin(current: StoredPolicy, origin: string): StoredPolicy {
  const protectedOrigins = current.protectedOrigins.filter((entry) => entry !== origin);

  return {
    ...current,
    protectedOrigins,
    mode: protectedOrigins.length > 0 ? "per-site" : "off"
  };
}

export function addExcludedOrigin(current: StoredPolicy, origin: string): StoredPolicy {
  if (current.protectedOrigins.includes(origin)) {
    return current;
  }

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
  const protectedSiteForm = requiredElement<HTMLFormElement>(doc, "#protectedSiteForm");
  const protectedOriginInput = requiredElement<HTMLInputElement>(doc, "#protectedOriginInput");
  const protectedSiteList = requiredElement<HTMLUListElement>(doc, "#protectedSiteList");
  const exclusionForm = requiredElement<HTMLFormElement>(doc, "#exclusionForm");
  const originInput = requiredElement<HTMLInputElement>(doc, "#originInput");
  const exclusionList = requiredElement<HTMLUListElement>(doc, "#exclusionList");
  const clearSettingsButton = requiredElement<HTMLButtonElement>(doc, "#clearSettings");
  const message = requiredElement<HTMLElement>(doc, "#message");

  const readResult = await readStoredPolicy(api);
  const healthStatus = await readMainWorldHealthStatus(api);
  const saveQueue = createPolicySaveQueue(readResult.policy, async (next) => writeStoredPolicy(api, next));
  let current = saveQueue.current();
  let protectedSitePermissionsGranted = await hasProtectedSitePermissions(api, current.protectedOrigins);
  let registrationError = false;
  let isSaving = false;

  const resetMessage =
    readResult.resetReason === null ? "" : messageForPolicyReset(readResult.resetReason);

  function showMessage(text: string): void {
    message.textContent = text;
  }

  function render(): void {
    const state = getProtectionLifecycleState(
      current,
      protectedSitePermissionsGranted,
      registrationError
    );

    page.classList.toggle("is-on", state === "active");
    page.classList.toggle("has-error", state === "error");
    protectionStatus.textContent = getProtectionStatusText(state);
    hostAccessStatus.textContent = protectedSitePermissionText(current, protectedSitePermissionsGranted);
    protectedOriginInput.disabled = isSaving;
    protectedSiteForm
      .querySelector<HTMLButtonElement>("button[type='submit']")
      ?.toggleAttribute("disabled", isSaving);
    originInput.disabled = isSaving;
    exclusionForm
      .querySelector<HTMLButtonElement>("button[type='submit']")
      ?.toggleAttribute("disabled", isSaving);
    clearSettingsButton.disabled = isSaving;
    renderProtectedSiteList(doc, protectedSiteList, current.protectedOrigins);
    renderExclusionList(doc, exclusionList, current.excludedOrigins);
  }

  async function save(update: (current: StoredPolicy) => StoredPolicy): Promise<boolean> {
    isSaving = true;
    render();

    const saved = await saveQueue.enqueue(update);
    current = saveQueue.current();

    if (saved) {
      const syncResult = await notifySettingsChanged(api);
      registrationError = !syncResult.ok;
      showMessage(syncResult.ok
        ? `Settings saved. ${OPEN_PAGES_REFRESH_MESSAGE}`
        : `Settings saved, but protection registration failed: ${syncResult.error ?? "Registration sync failed."}`);
    } else {
      registrationError = true;
      showMessage("Settings could not be saved in this browser context.");
    }

    protectedSitePermissionsGranted = await hasProtectedSitePermissions(api, current.protectedOrigins);
    isSaving = false;
    render();
    return saved;
  }

  protectedSiteForm.addEventListener("submit", (event) => {
    event.preventDefault();
    void (async () => {
      const origin = parseSupportedSiteOrigin(protectedOriginInput.value);
      if (origin === null) {
        showMessage("Enter a full http or https URL without a custom port.");
        return;
      }

      const granted = await requestOriginPermission(api, origin);
      if (!granted) {
        showMessage("Site permission was not granted.");
        return;
      }

      const saved = await save((latest) => addProtectedOrigin(latest, origin));
      if (saved) {
        protectedOriginInput.value = "";
        if (!registrationError) {
          showMessage(`Protected site added. ${OPEN_PAGES_REFRESH_MESSAGE}`);
        }
      } else {
        await removeOriginPermission(api, origin);
      }
    })();
  });

  protectedSiteList.addEventListener("click", (event) => {
    const target = event.target;
    if (!(target instanceof HTMLButtonElement)) {
      return;
    }

    void (async () => {
      const origin = target.value;
      if (await save((latest) => removeProtectedOrigin(latest, origin))) {
        const removed = await removeOriginPermission(api, origin);
        protectedSitePermissionsGranted = await hasProtectedSitePermissions(api, current.protectedOrigins);
        if (!removed) {
          showMessage("Protected site removed from settings, but Chrome did not revoke site permission.");
        } else if (!registrationError) {
          showMessage(`Protected site removed and permission revoked. ${OPEN_PAGES_REFRESH_MESSAGE}`);
        }
        render();
      }
    })();
  });

  exclusionForm.addEventListener("submit", (event) => {
    event.preventDefault();
    void (async () => {
      const origin = parseSupportedSiteOrigin(originInput.value);
      if (origin === null) {
        showMessage("Enter a full http or https URL without a custom port.");
        return;
      }

      if (await save((latest) => addExcludedOrigin(latest, origin))) {
        originInput.value = "";
      }
    })();
  });

  exclusionList.addEventListener("click", (event) => {
    const target = event.target;
    if (!(target instanceof HTMLButtonElement)) {
      return;
    }

    void save((latest) => removeExcludedOrigin(latest, target.value));
  });

  clearSettingsButton.addEventListener("click", () => {
    void (async () => {
      isSaving = true;
      render();
      const originsToRevoke = current.protectedOrigins;
      const cleared = await saveQueue.clear(() => clearLocalSettings(api), defaultStoredPolicy());
      if (cleared) {
        const permissionsRevoked = await removeOriginPermissions(api, originsToRevoke);
        current = saveQueue.current();
        const syncResult = await notifySettingsChanged(api);
        registrationError = !syncResult.ok;
        protectedSitePermissionsGranted = false;
        if (!permissionsRevoked) {
          showMessage("Local settings cleared, but Chrome did not revoke all site permissions.");
        } else {
          showMessage(syncResult.ok
            ? `Local settings cleared and permissions revoked. ${OPEN_PAGES_REFRESH_MESSAGE}`
            : `Local settings cleared, but protection registration failed: ${syncResult.error ?? "Registration sync failed."}`);
        }
      } else {
        registrationError = true;
        showMessage("Local settings could not be cleared in this browser context.");
      }
      isSaving = false;
      render();
    })();
  });

  if (resetMessage !== "") {
    showMessage(`${resetMessage} ${OPEN_PAGES_REFRESH_MESSAGE}`);
  } else if (healthStatus?.ok === false) {
    showMessage(`Protection health check failed${healthStatus.origin ? ` on ${healthStatus.origin}` : ""}. ${OPEN_PAGES_REFRESH_MESSAGE}`);
  }

  render();
}

function protectedSitePermissionText(policy: StoredPolicy, permissionsGranted: boolean): string {
  if (policy.protectedOrigins.length === 0) {
    return "No protected sites";
  }

  return permissionsGranted ? "Granted for protected sites" : "Needs site permission";
}

function renderProtectedSiteList(doc: Document, list: HTMLUListElement, origins: string[]): void {
  renderOriginList(doc, list, origins, "No protected sites.");
}

function renderExclusionList(doc: Document, list: HTMLUListElement, origins: string[]): void {
  renderOriginList(doc, list, origins, "No excluded sites.");
}

function renderOriginList(doc: Document, list: HTMLUListElement, origins: string[], emptyText: string): void {
  list.replaceChildren();

  if (origins.length === 0) {
    const empty = doc.createElement("li");
    empty.className = "empty";
    empty.textContent = emptyText;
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
    removeButton.disabled = false;
    removeButton.setAttribute("aria-label", `Remove ${origin}`);
    removeButton.textContent = "Remove";

    item.append(label, removeButton);
    list.append(item);
  }
}

async function readStoredPolicy(api: ChromeApi | null): Promise<ReadPolicyResult> {
  const storage = api?.storage?.local;
  if (!storage) {
    return { policy: defaultStoredPolicy(), resetReason: null };
  }

  return new Promise((resolve) => {
    storage.get(POLICY_STORAGE_KEY, (items) => {
      if (hasLastError(api)) {
        resolve({
          policy: defaultStoredPolicy(),
          resetReason: "storage-read-error",
        });
        return;
      }

      const normalized = normalizeStoredPolicyWithReason(items[POLICY_STORAGE_KEY]);

      if (normalized.resetReason === null) {
        resolve(normalized);
        return;
      }

      storage.set({ [POLICY_STORAGE_KEY]: normalized.policy }, () => {
        resolve(normalized);
      });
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

async function readMainWorldHealthStatus(api: ChromeApi | null): Promise<MainWorldHealthStatus | null> {
  const storage = api?.storage?.local;
  if (!storage) {
    return null;
  }

  return new Promise((resolve) => {
    storage.get(MAIN_WORLD_HEALTH_STORAGE_KEY, (items) => {
      const value = items[MAIN_WORLD_HEALTH_STORAGE_KEY];
      if (!value || typeof value !== "object") {
        resolve(null);
        return;
      }

      const candidate = value as Partial<MainWorldHealthStatus>;
      resolve({
        ok: candidate.ok === true,
        origin: typeof candidate.origin === "string" ? candidate.origin : "",
      });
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

export async function hasProtectedSitePermissions(api: ChromeApi | null, origins: string[]): Promise<boolean> {
  if (origins.length === 0) {
    return false;
  }

  return permissionAction(api, "contains", origins);
}

export async function requestOriginPermission(api: ChromeApi | null, origin: string): Promise<boolean> {
  return permissionAction(api, "request", [origin]);
}

export async function removeOriginPermission(api: ChromeApi | null, origin: string): Promise<boolean> {
  return permissionAction(api, "remove", [origin]);
}

async function removeOriginPermissions(api: ChromeApi | null, origins: string[]): Promise<boolean> {
  if (origins.length === 0) {
    return true;
  }

  return permissionAction(api, "remove", origins);
}

async function permissionAction(
  api: ChromeApi | null,
  action: "contains" | "request" | "remove",
  origins: string[]
): Promise<boolean> {
  const permissions = api?.permissions;
  if (!permissions) {
    return false;
  }

  const matchPatterns = origins.map(originToMatchPattern);
  if (matchPatterns.some((pattern) => pattern === null)) {
    return false;
  }

  return new Promise((resolve) => {
    permissions[action]({ origins: matchPatterns as string[] }, (result) => {
      resolve(hasLastError(api) ? false : result);
    });
  });
}

async function notifySettingsChanged(api: ChromeApi | null): Promise<SyncNotificationResult> {
  if (!api?.runtime?.sendMessage) {
    return { ok: true };
  }

  return new Promise<SyncNotificationResult>((resolve) => {
    api.runtime?.sendMessage?.({ type: SYNC_MESSAGE_TYPE }, (response) => {
      if (hasLastError(api)) {
        resolve({ ok: false, error: api.runtime?.lastError?.message });
        return;
      }

      resolve({
        ok: response?.ok !== false,
        error: response?.error,
      });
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
