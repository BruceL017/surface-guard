import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  checkManifestText,
  runSecurityGate,
  scanSourceText
} from "../../lab/security/static-rules";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../..");
const fixtures = resolve(here, "fixtures");

function readFixture(name: string): string {
  return readFileSync(resolve(fixtures, name), "utf8");
}

function ids(result: Array<{ id: string }>): string[] {
  return result.map((finding) => finding.id);
}

describe("project static security gate", () => {
  it("passes the real project manifest, docs, and runtime source scan", () => {
    expect(runSecurityGate(root)).toEqual([]);
  });
});

describe("manifest security fixtures", () => {
  it("rejects broad permissions and default host access", () => {
    expect(ids(checkManifestText(readFixture("bad-manifest-broad-permissions.json")))).toEqual(
      expect.arrayContaining([
        "manifest.permissions.exact",
        "manifest.optional-hosts.exact",
        "manifest.host-permissions",
        "manifest.static-content-scripts",
        "manifest.forbidden-permission"
      ])
    );
  });

  it("rejects web accessible resources and remote scripts", () => {
    expect(ids(checkManifestText(readFixture("bad-manifest-war-remote-script.json")))).toEqual(
      expect.arrayContaining([
        "manifest.web-accessible-resources",
        "manifest.remote-script"
      ])
    );
  });
});

describe("source security fixtures", () => {
  it("rejects wildcard page messaging", () => {
    expect(ids(scanSourceText(readFixture("bad-postmessage.ts"), "bad-postmessage.ts"))).toContain(
      "source.postmessage-wildcard"
    );
  });

  it("rejects DOM secret exposure", () => {
    expect(ids(scanSourceText(readFixture("bad-dom-seed.ts"), "bad-dom-seed.ts"))).toContain("source.dom-secret");
  });

  it("rejects remote runtime scripts", () => {
    expect(ids(scanSourceText(readFixture("bad-remote-script.html"), "bad-remote-script.html"))).toContain(
      "source.remote-script"
    );
  });

  it("rejects fixed console banners", () => {
    expect(ids(scanSourceText(readFixture("bad-console-banner.ts"), "bad-console-banner.ts"))).toContain(
      "source.console-banner"
    );
  });

  it("rejects network exfil patterns", () => {
    expect(ids(scanSourceText(readFixture("bad-network-exfil.ts"), "bad-network-exfil.ts"))).toContain(
      "source.network-exfil"
    );
  });
});
