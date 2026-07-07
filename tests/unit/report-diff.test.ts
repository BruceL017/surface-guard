import { describe, expect, it } from "vitest";
import { buildLabReport } from "../../lab/report/diff.ts";
import type { FingerprintSurface, LabRunFile, ProbeWorld } from "../../lab/probes/types.ts";

describe("lab report diff", () => {
  it("passes when main-world probes change and isolated-world probes stay stable", () => {
    const report = buildLabReport(runFile("baseline"), runFile("with-extension", { mainChanged: true }));

    expect(report.status).toBe("pass");
    expect(report.rows).toHaveLength(8);
    expect(report.rows.filter((row) => row.world === "main").every((row) => row.actualChanged)).toBe(true);
    expect(report.rows.filter((row) => row.world === "isolated").every((row) => !row.actualChanged)).toBe(true);
  });

  it("fails when an isolated-only fake hook changes isolated world but not main world", () => {
    const report = buildLabReport(runFile("baseline"), runFile("with-extension", { isolatedChanged: true }));

    expect(report.status).toBe("fail");
    expect(report.rows.filter((row) => row.world === "main")).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          actualChanged: false,
          expectedChanged: true,
          notes: expect.stringContaining("expected main-world change was not observed")
        })
      ])
    );
    expect(report.rows.filter((row) => row.world === "isolated")).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          actualChanged: true,
          expectedChanged: false,
          notes: expect.stringContaining("isolated world changed unexpectedly")
        })
      ])
    );
  });

  it("fails unstable samples even when hashes changed in the expected world", () => {
    const report = buildLabReport(
      runFile("baseline"),
      runFile("with-extension", { mainChanged: true, unstableProbe: "canvas.getImageData.small" })
    );

    expect(report.status).toBe("fail");
    expect(report.rows).toContainEqual(
      expect.objectContaining({
        probe: "canvas.getImageData.small",
        world: "main",
        stabilityRate: 0.5,
        notes: expect.stringContaining("probe hash was unstable")
      })
    );
  });
});

function runFile(
  kind: "baseline" | "with-extension",
  options: {
    mainChanged?: boolean;
    isolatedChanged?: boolean;
    unstableProbe?: string;
  } = {}
): LabRunFile {
  return {
    metadata: {
      kind,
      browserVersion: "chromium-test",
      extensionBuildId: kind === "baseline" ? "none" : "fixture:test",
      origin: "http://127.0.0.1:17391",
      collectedAt: "1970-01-01T00:00:00.000Z",
      sampleCount: 2
    },
    samples: probeDefinitions.flatMap((probe) => worlds.flatMap((world) => {
      const changed = world === "main" ? options.mainChanged : options.isolatedChanged;
      const firstHash = changed ? `${probe.probe}:${world}:changed` : `${probe.probe}:${world}:base`;
      const secondHash = options.unstableProbe === probe.probe && world === "main"
        ? `${firstHash}:unstable`
        : firstHash;

      return [
        sample(probe.surface, probe.probe, world, firstHash),
        sample(probe.surface, probe.probe, world, secondHash)
      ];
    }))
  };
}

const worlds: ProbeWorld[] = ["main", "isolated"];

const probeDefinitions: Array<{ surface: FingerprintSurface; probe: string }> = [
  { surface: "canvas", probe: "canvas.getImageData.small" },
  { surface: "canvas", probe: "canvas.toDataURL.small" },
  { surface: "webgl", probe: "webgl.debugRendererInfo" },
  { surface: "webgl", probe: "webgl.readPixels.small" }
];

function sample(surface: FingerprintSurface, probe: string, world: ProbeWorld, hash: string) {
  return {
    surface,
    probe,
    world,
    hash,
    supported: true,
    notes: []
  };
}
