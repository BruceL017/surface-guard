import { normalizeStoredPolicy } from "../policy/policy-engine";
import { originToMatchPattern } from "../policy/origin";

export const CONTENT_SCRIPT_ID = "surface-guard-main-world";
export const HEALTH_CONTENT_SCRIPT_ID = "surface-guard-isolated-health";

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

export const ISOLATED_HEALTH_CONTENT_SCRIPT: RegisteredContentScript = {
  id: HEALTH_CONTENT_SCRIPT_ID,
  js: ["content/isolated-health.js"],
  matches: [],
  world: "ISOLATED",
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
  template: RegisteredContentScript,
): boolean {
  return (
    registered.id === template.id &&
    sameStringArray(registered.js, template.js) &&
    registered.world === template.world &&
    registered.runAt === template.runAt &&
    registered.allFrames === template.allFrames &&
    registered.matchOriginAsFallback === template.matchOriginAsFallback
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

async function filterGrantedMatches(
  permissions: PermissionsApi,
  matches: string[],
): Promise<string[]> {
  const grantedMatches: string[] = [];

  for (const match of matches) {
    if (await permissions.contains({ origins: [match] })) {
      grantedMatches.push(match);
    }
  }

  return grantedMatches;
}

async function unregisterIfRegistered(
  scripting: ScriptingApi,
  registeredScripts: RegisteredContentScript[],
): Promise<void> {
  if (registeredScripts.length > 0) {
    await scripting.unregisterContentScripts({ ids: [CONTENT_SCRIPT_ID, HEALTH_CONTENT_SCRIPT_ID] });
  }
}

async function registerContentScripts(
  dependencies: ContentRegistrationDependencies,
  contentScripts: RegisteredContentScript[],
): Promise<void> {
  try {
    await dependencies.scripting.registerContentScripts(contentScripts);
  } catch (error) {
    if (!isDuplicateRegistrationError(error)) {
      throw error;
    }

    await dependencies.scripting.unregisterContentScripts({
      ids: [CONTENT_SCRIPT_ID, HEALTH_CONTENT_SCRIPT_ID],
    });
    await dependencies.scripting.registerContentScripts(contentScripts);
  }
}

export async function syncMainWorldContentScriptRegistration(
  storedPolicy: unknown,
  dependencies: ContentRegistrationDependencies,
): Promise<void> {
  const policy = normalizeStoredPolicy(storedPolicy);
  const registeredScripts =
    await dependencies.scripting.getRegisteredContentScripts({
      ids: [CONTENT_SCRIPT_ID, HEALTH_CONTENT_SCRIPT_ID],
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

  const grantedMatches = await filterGrantedMatches(dependencies.permissions, matches);

  if (grantedMatches.length === 0) {
    await unregisterIfRegistered(dependencies.scripting, registeredScripts);
    return;
  }

  const excludeMatches = buildExcludeMatches(policy.excludedOrigins, policy.protectedOrigins);

  if (excludeMatches === null) {
    await unregisterIfRegistered(dependencies.scripting, registeredScripts);
    return;
  }

  const grantedMatchSet = new Set(grantedMatches);
  const grantedProtectedOrigins = policy.protectedOrigins.filter((origin) => {
    const matchPattern = originToMatchPattern(origin);
    return matchPattern !== null && grantedMatchSet.has(matchPattern);
  });
  const grantedExcludeMatches = buildExcludeMatches(policy.excludedOrigins, grantedProtectedOrigins);

  if (grantedExcludeMatches === null) {
    await unregisterIfRegistered(dependencies.scripting, registeredScripts);
    return;
  }

  const desiredContentScript = {
    ...MAIN_WORLD_CONTENT_SCRIPT,
    matches: grantedMatches,
    excludeMatches: grantedExcludeMatches,
  };
  const desiredHealthScript = {
    ...ISOLATED_HEALTH_CONTENT_SCRIPT,
    matches: grantedMatches,
    excludeMatches: grantedExcludeMatches,
  };
  const desiredContentScripts = [desiredHealthScript, desiredContentScript];

  if (registeredScripts.length === 0) {
    await registerContentScripts(dependencies, desiredContentScripts);
    return;
  }

  if (registeredScripts.length !== desiredContentScripts.length) {
    await dependencies.scripting.unregisterContentScripts({
      ids: [CONTENT_SCRIPT_ID, HEALTH_CONTENT_SCRIPT_ID],
    });
    await registerContentScripts(dependencies, desiredContentScripts);
    return;
  }

  const registeredById = new Map(registeredScripts.map((script) => [script.id, script]));

  if (desiredContentScripts.some((script) => {
    const registered = registeredById.get(script.id);
    return !registered || !hasRequiredRegistrationSettings(registered, script);
  })) {
    await dependencies.scripting.unregisterContentScripts({
      ids: [CONTENT_SCRIPT_ID, HEALTH_CONTENT_SCRIPT_ID],
    });
    await registerContentScripts(dependencies, desiredContentScripts);
    return;
  }

  const needsMatchUpdate = desiredContentScripts.some((script) => {
    const registered = registeredById.get(script.id);
    return !sameStringArray(registered?.matches, grantedMatches)
      || !sameStringArray(registered?.excludeMatches, grantedExcludeMatches);
  });

  if (needsMatchUpdate) {
    await dependencies.scripting.updateContentScripts(desiredContentScripts.map((script) => ({
      id: script.id,
      matches: grantedMatches,
      excludeMatches: grantedExcludeMatches,
    })));
  }
}
