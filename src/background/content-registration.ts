import { normalizeStoredPolicy } from "../policy/policy-engine";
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
  matches: [],
  world: "MAIN",
  runAt: "document_start",
  allFrames: true,
  matchOriginAsFallback: true,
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
    registered.world === MAIN_WORLD_CONTENT_SCRIPT.world &&
    registered.runAt === MAIN_WORLD_CONTENT_SCRIPT.runAt &&
    registered.allFrames === MAIN_WORLD_CONTENT_SCRIPT.allFrames &&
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

function buildExcludeMatches(excludedOrigins: string[], protectedOrigins: string[]): string[] | null {
  const excludeMatches: string[] = [];
  const protectedOriginSet = new Set(protectedOrigins);

  for (const excludedOrigin of excludedOrigins) {
    if (!protectedOriginSet.has(excludedOrigin)) {
      continue;
    }

    const matchPattern = originToMatchPattern(excludedOrigin);

    if (matchPattern === null) {
      return null;
    }

    excludeMatches.push(matchPattern);
  }

  return [...new Set(excludeMatches)].sort();
}

function buildProtectedMatches(protectedOrigins: string[]): string[] | null {
  const matches: string[] = [];

  for (const protectedOrigin of protectedOrigins) {
    const matchPattern = originToMatchPattern(protectedOrigin);

    if (matchPattern === null) {
      return null;
    }

    matches.push(matchPattern);
  }

  return [...new Set(matches)].sort();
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

  if (policy.mode !== "per-site" || policy.protectedOrigins.length === 0) {
    await unregisterIfRegistered(dependencies.scripting, registeredScripts);
    return;
  }

  const matches = buildProtectedMatches(policy.protectedOrigins);
  if (matches === null) {
    await unregisterIfRegistered(dependencies.scripting, registeredScripts);
    return;
  }

  const hasPermission = await dependencies.permissions.contains({ origins: matches });

  if (!hasPermission) {
    await unregisterIfRegistered(dependencies.scripting, registeredScripts);
    return;
  }

  const excludeMatches = buildExcludeMatches(policy.excludedOrigins, policy.protectedOrigins);

  if (excludeMatches === null) {
    await unregisterIfRegistered(dependencies.scripting, registeredScripts);
    return;
  }

  const desiredContentScript = {
    ...MAIN_WORLD_CONTENT_SCRIPT,
    matches,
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

  if (
    !sameStringArray(registeredScript.matches, matches) ||
    !sameStringArray(registeredScript.excludeMatches, excludeMatches)
  ) {
    await dependencies.scripting.updateContentScripts([
      { id: CONTENT_SCRIPT_ID, matches, excludeMatches },
    ]);
  }
}
