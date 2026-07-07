import { REQUIRED_HOST_PERMISSIONS } from "../shared/constants";
import { isPolicyActive, normalizeStoredPolicy } from "../policy/policy-engine";
import { originToMatchPattern } from "../policy/origin";

export const CONTENT_SCRIPT_ID = "surface-guard-main-world";

export interface RegisteredContentScript {
  id: string;
  js?: string[];
  matches?: string[];
  excludeMatches?: string[];
  world?: "MAIN" | "ISOLATED" | string;
  runAt?: "document_start" | "document_end" | "document_idle" | string;
  allFrames?: boolean;
  matchAboutBlank?: boolean;
  matchOriginAsFallback?: boolean;
}

export interface ScriptingApi {
  getRegisteredContentScripts(filter?: {
    ids?: string[];
  }): Promise<RegisteredContentScript[]>;
  registerContentScripts(scripts: RegisteredContentScript[]): Promise<void>;
  updateContentScripts(scripts: RegisteredContentScript[]): Promise<void>;
  unregisterContentScripts(filter: { ids: string[] }): Promise<void>;
}

export interface PermissionsApi {
  contains(permissions: { origins: string[] }): Promise<boolean>;
}

export interface ContentRegistrationDependencies {
  permissions: PermissionsApi;
  scripting: ScriptingApi;
}

export const MAIN_WORLD_CONTENT_SCRIPT: RegisteredContentScript = {
  id: CONTENT_SCRIPT_ID,
  js: ["content/main-world.js"],
  matches: ["http://*/*", "https://*/*"],
  world: "MAIN",
  runAt: "document_start",
  allFrames: true,
  matchAboutBlank: false,
  matchOriginAsFallback: false,
};

function sorted(values: string[] | undefined): string[] {
  return [...(values ?? [])].sort();
}

function sameStringArray(left: string[] | undefined, right: string[] | undefined) {
  const normalizedLeft = sorted(left);
  const normalizedRight = sorted(right);

  return (
    normalizedLeft.length === normalizedRight.length &&
    normalizedLeft.every((value, index) => value === normalizedRight[index])
  );
}

function hasRequiredRegistrationSettings(
  registered: RegisteredContentScript,
): boolean {
  return (
    registered.id === MAIN_WORLD_CONTENT_SCRIPT.id &&
    sameStringArray(registered.js, MAIN_WORLD_CONTENT_SCRIPT.js) &&
    sameStringArray(registered.matches, MAIN_WORLD_CONTENT_SCRIPT.matches) &&
    registered.world === MAIN_WORLD_CONTENT_SCRIPT.world &&
    registered.runAt === MAIN_WORLD_CONTENT_SCRIPT.runAt &&
    registered.allFrames === MAIN_WORLD_CONTENT_SCRIPT.allFrames &&
    registered.matchAboutBlank === MAIN_WORLD_CONTENT_SCRIPT.matchAboutBlank &&
    registered.matchOriginAsFallback ===
      MAIN_WORLD_CONTENT_SCRIPT.matchOriginAsFallback
  );
}

function isDuplicateRegistrationError(error: unknown): boolean {
  return (
    error instanceof Error &&
    error.message.toLowerCase().includes("duplicate")
  );
}

function buildExcludeMatches(excludedOrigins: string[]): string[] | null {
  const excludeMatches: string[] = [];

  for (const excludedOrigin of excludedOrigins) {
    const matchPattern = originToMatchPattern(excludedOrigin);

    if (matchPattern === null) {
      return null;
    }

    excludeMatches.push(matchPattern);
  }

  return [...new Set(excludeMatches)].sort();
}

async function unregisterIfRegistered(
  scripting: ScriptingApi,
  registeredScripts: RegisteredContentScript[],
): Promise<void> {
  if (registeredScripts.length > 0) {
    await scripting.unregisterContentScripts({ ids: [CONTENT_SCRIPT_ID] });
  }
}

async function registerContentScript(
  dependencies: ContentRegistrationDependencies,
  contentScript: RegisteredContentScript,
): Promise<void> {
  try {
    await dependencies.scripting.registerContentScripts([contentScript]);
  } catch (error) {
    if (!isDuplicateRegistrationError(error)) {
      throw error;
    }

    await dependencies.scripting.unregisterContentScripts({
      ids: [CONTENT_SCRIPT_ID],
    });
    await dependencies.scripting.registerContentScripts([contentScript]);
  }
}

export async function syncMainWorldContentScriptRegistration(
  storedPolicy: unknown,
  dependencies: ContentRegistrationDependencies,
): Promise<void> {
  const policy = normalizeStoredPolicy(storedPolicy);
  const registeredScripts =
    await dependencies.scripting.getRegisteredContentScripts({
      ids: [CONTENT_SCRIPT_ID],
    });

  if (!isPolicyActive(policy)) {
    await unregisterIfRegistered(dependencies.scripting, registeredScripts);
    return;
  }

  const hasPermission = await dependencies.permissions.contains({
    origins: [...REQUIRED_HOST_PERMISSIONS],
  });

  if (!hasPermission) {
    await unregisterIfRegistered(dependencies.scripting, registeredScripts);
    return;
  }

  const excludeMatches = buildExcludeMatches(policy.excludedOrigins);

  if (excludeMatches === null) {
    await unregisterIfRegistered(dependencies.scripting, registeredScripts);
    return;
  }

  const desiredContentScript = {
    ...MAIN_WORLD_CONTENT_SCRIPT,
    excludeMatches,
  };

  if (registeredScripts.length === 0) {
    await registerContentScript(dependencies, desiredContentScript);
    return;
  }

  if (registeredScripts.length > 1) {
    await dependencies.scripting.unregisterContentScripts({
      ids: [CONTENT_SCRIPT_ID],
    });
    await registerContentScript(dependencies, desiredContentScript);
    return;
  }

  const [registeredScript] = registeredScripts;

  if (!hasRequiredRegistrationSettings(registeredScript)) {
    await dependencies.scripting.unregisterContentScripts({
      ids: [CONTENT_SCRIPT_ID],
    });
    await registerContentScript(dependencies, desiredContentScript);
    return;
  }

  if (!sameStringArray(registeredScript.excludeMatches, excludeMatches)) {
    await dependencies.scripting.updateContentScripts([
      { id: CONTENT_SCRIPT_ID, excludeMatches },
    ]);
  }
}
