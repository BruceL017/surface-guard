import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";

export interface SecurityFinding {
  id: string;
  file: string;
  message: string;
}

const requiredPermissions = ["scripting", "storage"];
const requiredOptionalHosts = ["http://*/*", "https://*/*"];
const forbiddenPermissions = [
  "tabs",
  "cookies",
  "webRequest",
  "declarativeNetRequest",
  "debugger",
  "downloads"
];

const sourceExtensions = new Set([
  ".css",
  ".cjs",
  ".html",
  ".js",
  ".jsx",
  ".mjs",
  ".ts",
  ".tsx"
]);

const skippedProjectDirs = new Set([
  ".git",
  "coverage",
  "dist",
  "node_modules",
  "playwright-report",
  "test-results"
]);

const skippedProjectFiles = new Set([
  "lab/security/static-rules.ts"
]);

function sameStringSet(actual: unknown, expected: string[]): boolean {
  return Array.isArray(actual)
    && actual.length === expected.length
    && [...actual].sort().every((value, index) => value === [...expected].sort()[index]);
}

function hasOwn(value: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(value, key);
}

function finding(id: string, file: string, message: string): SecurityFinding {
  return { id, file, message };
}

export function checkManifestText(text: string, file = "manifest.json"): SecurityFinding[] {
  let manifest: Record<string, unknown>;

  try {
    manifest = JSON.parse(text) as Record<string, unknown>;
  } catch {
    return [finding("manifest.invalid-json", file, "manifest.json must be valid JSON.")];
  }

  const findings: SecurityFinding[] = [];

  if (manifest.manifest_version !== 3) {
    findings.push(finding("manifest.mv3", file, "Manifest must use manifest_version 3."));
  }

  if (!sameStringSet(manifest.permissions, requiredPermissions)) {
    findings.push(
      finding("manifest.permissions.exact", file, "Permissions must be exactly storage and scripting.")
    );
  }

  if (!sameStringSet(manifest.optional_host_permissions, requiredOptionalHosts)) {
    findings.push(
      finding(
        "manifest.optional-hosts.exact",
        file,
        "Optional host permissions must be exactly http://*/* and https://*/*."
      )
    );
  }

  if (hasOwn(manifest, "host_permissions")) {
    findings.push(finding("manifest.host-permissions", file, "Default host_permissions are forbidden in v1."));
  }

  if (hasOwn(manifest, "content_scripts")) {
    findings.push(finding("manifest.static-content-scripts", file, "Static content_scripts are forbidden in v1."));
  }

  if (hasOwn(manifest, "web_accessible_resources")) {
    findings.push(finding("manifest.web-accessible-resources", file, "web_accessible_resources are forbidden in v1."));
  }

  if (hasOwn(manifest, "externally_connectable")) {
    findings.push(finding("manifest.externally-connectable", file, "externally_connectable is forbidden in v1."));
  }

  const allPermissionLists = [
    ...(Array.isArray(manifest.permissions) ? manifest.permissions : []),
    ...(Array.isArray(manifest.optional_permissions) ? manifest.optional_permissions : [])
  ];

  for (const permission of allPermissionLists) {
    if (typeof permission === "string" && forbiddenPermissions.includes(permission)) {
      findings.push(finding("manifest.forbidden-permission", file, `Forbidden permission declared: ${permission}.`));
    }
  }

  const background = manifest.background as Record<string, unknown> | undefined;
  if (!background || typeof background.service_worker !== "string" || background.type !== "module") {
    findings.push(
      finding("manifest.background-module", file, "Manifest must declare a module background service worker.")
    );
  }

  if (typeof manifest.options_page !== "string" || manifest.options_page.length === 0) {
    findings.push(finding("manifest.options-page", file, "Manifest must declare an options page."));
  }

  if (/(?:https?:)?\/\/[^"']+\.(?:js|mjs)\b/i.test(text)) {
    findings.push(finding("manifest.remote-script", file, "Remote script URLs are forbidden."));
  }

  return findings;
}

export function scanSourceText(text: string, file: string): SecurityFinding[] {
  const findings: SecurityFinding[] = [];

  if (/\bpostMessage\s*\([^)]*,\s*["']\*["']/s.test(text)) {
    findings.push(finding("source.postmessage-wildcard", file, "postMessage with a wildcard target is forbidden."));
  }

  if (/\bdataset\s*\.\s*(?:seed|salt|policy)\b/i.test(text)
    || /\bsetAttribute\s*\(\s*["']data-(?:seed|salt|policy)["']/i.test(text)
    || /\bwindow\s*\.[A-Za-z0-9_$]*(?:seed|salt|policy)[A-Za-z0-9_$]*\s*=/i.test(text)) {
    findings.push(finding("source.dom-secret", file, "Seed, salt, and policy data must not cross into page DOM/window state."));
  }

  if (/\b(?:localStorage|sessionStorage)\s*\.[^;\n]*(?:seed|salt|policy)/i.test(text)
    || /\b(?:location\.(?:hash|href|search)\s*=|history\.(?:pushState|replaceState)\s*\()[^;\n]*(?:seed|salt|policy)/i.test(text)
    || /\b(?:textContent|innerText|innerHTML|outerHTML)\s*=\s*[^;\n]*(?:seed|salt|policy)/i.test(text)
    || /\bconsole\.(?:debug|log|info|warn|error)\s*\([^)]*(?:seed|salt|policy)/i.test(text)
    || /\bpostMessage\s*\([^)]*(?:seed|salt|policy)/i.test(text)
    || /\baddEventListener\s*\(\s*["']message["'][^)]*(?:seed|salt|policy)/i.test(text)) {
    findings.push(finding("source.secret-boundary", file, "Seed, salt, and policy data must not cross page storage, URLs, messages, broad DOM text, or console sinks."));
  }

  if (/\b(?:import|importScripts)\s*\(\s*["']https?:\/\//i.test(text)
    || /<script\b[^>]*\bsrc\s*=\s*["']https?:\/\//i.test(text)) {
    findings.push(finding("source.remote-script", file, "Remote runtime scripts are forbidden."));
  }

  if (/\bconsole\.(?:log|info|warn|error)\s*\(\s*["'`][^"'`]*(?:Surface Guard|surface guard|protection enabled|canvas protected|webgl protected)/i.test(text)) {
    findings.push(finding("source.console-banner", file, "Fixed console banners are forbidden."));
  }

  if (/\b(?:globalThis\.|window\.)?fetch\s*\(/i.test(text)
    || /\b(?:navigator\.)?sendBeacon\s*\(/i.test(text)
    || /\bnew\s+(?:WebSocket|EventSource)\s*\(/i.test(text)
    || /\bnew\s+XMLHttpRequest\s*\(/i.test(text)
    || /\bXMLHttpRequest\s*\.\s*prototype\s*\.\s*open\s*\(/i.test(text)
    || /\.\s*open\s*\(\s*["'](?:GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)["']/i.test(text)
    || /\bnew\s+Image\s*\([^)]*\)\s*\.\s*src\s*=/i.test(text)
    || /\b(?:src|href)\s*=\s*["'`]https?:\/\//i.test(text)
    || /\burl\s*\(\s*["']?https?:\/\//i.test(text)) {
    findings.push(finding("source.network-exfil", file, "External network APIs are forbidden in runtime source."));
  }

  return findings;
}

export function runReleaseArtifactGate(root: string): SecurityFinding[] {
  const findings: SecurityFinding[] = [];
  const distRoot = join(root, "dist");

  if (!existsSync(distRoot)) {
    return findings;
  }

  for (const file of collectFiles(distRoot)) {
    const relativeFile = `dist/${relative(distRoot, file)}`;

    if (file.endsWith(".map")) {
      findings.push(finding("release.sourcemap", relativeFile, "Release artifacts must not include sourcemaps."));
      continue;
    }

    if (!sourceExtensions.has(file.slice(file.lastIndexOf(".")))) {
      continue;
    }

    const text = readFileSync(file, "utf8");
    if (/sourceMappingURL=/i.test(text)) {
      findings.push(finding("release.sourcemap-reference", relativeFile, "Release artifacts must not reference sourcemaps."));
    }
    findings.push(...scanSourceText(text, relativeFile));
  }

  return findings;
}

export function checkDocs(root: string): SecurityFinding[] {
  const docs = ["README.md", "docs/acceptable-use.md", "docs/privacy-boundaries.md", "docs/measurement.md"];
  const text = docs
    .filter((doc) => existsSync(join(root, doc)))
    .map((doc) => readFileSync(join(root, doc), "utf8"))
    .join("\n")
    .toLowerCase();

  const findings: SecurityFinding[] = [];
  const requiredPhrases = [
    "privacy research",
    "defensive fingerprint reduction",
    "limitations",
    "no anti-sybil bypass",
    "no risk-control evasion",
    "no anti-cheat evasion",
    "no bulk accounts",
    "no promise of undetectability"
  ];

  for (const phrase of requiredPhrases) {
    if (!text.includes(phrase)) {
      findings.push(finding("docs.required-boundary", "README.md/docs", `Missing docs boundary phrase: ${phrase}.`));
    }
  }

  return findings;
}

export function runSecurityGate(root: string): SecurityFinding[] {
  const findings: SecurityFinding[] = [];
  const manifestPath = join(root, "manifest.json");

  if (!existsSync(manifestPath)) {
    findings.push(finding("manifest.missing", "manifest.json", "manifest.json is required."));
  } else {
    findings.push(...checkManifestText(readFileSync(manifestPath, "utf8")));
  }

  findings.push(...checkDocs(root));

  for (const file of collectSourceFiles(root)) {
    findings.push(...scanSourceText(readFileSync(join(root, file), "utf8"), file));
  }

  return findings;
}

function collectSourceFiles(root: string): string[] {
  const files: string[] = [];
  walk(root, "");
  return files;

  function walk(absDir: string, relDir: string): void {
    for (const entry of readdirSync(absDir, { withFileTypes: true })) {
      const relPath = relDir ? `${relDir}/${entry.name}` : entry.name;

      if (entry.isDirectory()) {
        if (!skippedProjectDirs.has(entry.name)) {
          walk(join(absDir, entry.name), relPath);
        }
        continue;
      }

      if (!entry.isFile() || skippedProjectFiles.has(relPath)) {
        continue;
      }

      if (!relPath.startsWith("src/") && !relPath.startsWith("lab/")) {
        continue;
      }

      const extension = relPath.slice(relPath.lastIndexOf("."));
      if (sourceExtensions.has(extension)) {
        files.push(relative(root, join(root, relPath)));
      }
    }
  }
}

function collectFiles(root: string): string[] {
  const files: string[] = [];

  const walkAbsolute = (directory: string) => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const absolutePath = join(directory, entry.name);
      if (entry.isDirectory()) {
        walkAbsolute(absolutePath);
        continue;
      }

      if (entry.isFile()) {
        files.push(absolutePath);
      }
    }
  };

  walkAbsolute(root);
  return files;
}
