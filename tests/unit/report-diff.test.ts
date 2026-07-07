import { describe, expect, it } from "vitest";
import { buildLabReport } from "../../lab/report/diff.ts";
import type { FingerprintSurface, LabRunFile, ProbeWorld } from "../../lab/probes/types.ts";

describe("lab report diff", () => {
  it("passes when main-world probes change to expected low-entropy values and isolated-world probes stay stable", () => {
    const report = buildLabReport(runFile("baseline"), runFile("with-extension", { mainChanged: true, lowEntropy: true }));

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

  it("fails when changed hashes do not match expected low-entropy probe outputs", () => {
    const report = buildLabReport(runFile("baseline"), runFile("with-extension", { mainChanged: true }));

    expect(report.status).toBe("fail");
    expect(report.rows).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          probe: "canvas.getImageData.small",
          world: "main",
          notes: expect.stringContaining("protected probe value did not match expected low-entropy output")
        })
      ])
    );
  });

  it("fails when a supported baseline probe becomes unsupported with the extension", () => {
    const withExtension = runFile("with-extension", { mainChanged: true, lowEntropy: true });
    for (const sample of withExtension.samples) {
      if (sample.probe === "webgl.readPixels.small" && sample.world === "main") {
        sample.supported = false;
        sample.notes = ["unsupported"];
      }
    }

    const report = buildLabReport(runFile("baseline"), withExtension);

    expect(report.status).toBe("fail");
    expect(report.rows).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          probe: "webgl.readPixels.small",
          world: "main",
          notes: expect.stringContaining("support changed unexpectedly")
        })
      ])
    );
  });

  it("fails when sample count is below the report minimum", () => {
    const report = buildLabReport(
      runFile("baseline", { sampleCount: 1 }),
      runFile("with-extension", { mainChanged: true, lowEntropy: true, sampleCount: 1 })
    );

    expect(report.status).toBe("fail");
    expect(report.rows).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          notes: expect.stringContaining("metadata sampleCount below minimum")
        })
      ])
    );
  });

  it("fails before comparing incompatible run metadata", () => {
    const baseline = runFile("baseline");
    const withExtension = runFile("with-extension", { mainChanged: true });
    withExtension.metadata.origin = "http://127.0.0.1:9999";
    withExtension.metadata.browserVersion = "chromium-other";
    withExtension.metadata.sampleCount = 1;

    const report = buildLabReport(baseline, withExtension);

    expect(report.status).toBe("fail");
    expect(report.rows).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          notes: expect.stringContaining("metadata origin mismatch")
        }),
        expect.objectContaining({
          notes: expect.stringContaining("metadata browserVersion mismatch")
        }),
        expect.objectContaining({
          notes: expect.stringContaining("metadata sampleCount mismatch")
        })
      ])
    );
  });

  it("fails when the baseline and with-extension probe sets differ", () => {
    const withExtension = runFile("with-extension", { mainChanged: true });
    withExtension.samples = withExtension.samples.filter((sample) => sample.probe !== "webgl.readPixels.small");

    const report = buildLabReport(runFile("baseline"), withExtension);

    expect(report.status).toBe("fail");
    expect(report.rows).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          notes: expect.stringContaining("metadata probe set mismatch")
        })
      ])
    );
  });

  it("fails when actual samples do not match metadata sampleCount", () => {
    const baseline = runFile("baseline");
    baseline.samples = baseline.samples.filter(
      (sample, index) => !(sample.probe === "canvas.toDataURL.small" && sample.world === "main" && index % 2 === 0)
    );

    const report = buildLabReport(baseline, runFile("with-extension", { mainChanged: true }));

    expect(report.status).toBe("fail");
    expect(report.rows).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          notes: expect.stringContaining("baseline sampleCount mismatch for canvas:canvas.toDataURL.small:main")
        })
      ])
    );
  });
});

function runFile(
  kind: "baseline" | "with-extension",
  options: {
    mainChanged?: boolean;
    isolatedChanged?: boolean;
    unstableProbe?: string;
    lowEntropy?: boolean;
    sampleCount?: number;
  } = {}
): LabRunFile {
  const sampleCount = options.sampleCount ?? 2;

  return {
    metadata: {
      kind,
      browserVersion: "chromium-test",
      extensionBuildId: kind === "baseline" ? "none" : "fixture:test",
      origin: "http://127.0.0.1:17391",
      collectedAt: "1970-01-01T00:00:00.000Z",
      sampleCount
    },
    samples: probeDefinitions.flatMap((probe) => worlds.flatMap((world) => {
      const changed = world === "main" ? options.mainChanged : options.isolatedChanged;
      const lowEntropyHash = expectedLowEntropyHashes[probe.probe];
      const firstHash = changed
        ? (options.lowEntropy && world === "main" && lowEntropyHash ? lowEntropyHash : `${probe.probe}:${world}:changed`)
        : `${probe.probe}:${world}:base`;
      const secondHash = options.unstableProbe === probe.probe && world === "main"
        ? `${firstHash}:unstable`
        : firstHash;

      return Array.from({ length: sampleCount }, (_, index) => sample(
        probe.surface,
        probe.probe,
        world,
        index === 0 ? firstHash : secondHash
      ));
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

const expectedLowEntropyHashes: Record<string, string> = {
  "canvas.getImageData.small": "sha256:3be4126f233253cd4e8a140cea042a60102f54b82b2bbc00d32dea0ca4992f61",
  "canvas.toDataURL.small": "sha256:7eddc95655c46e34491153058e08e7ad92b35ca83b1ed5f431ffea35b3bf9341",
  "webgl.debugRendererInfo": "sha256:2f23153b8755d11f12592c7d93c59a116bedf28cbecb588b3e4239bcd37730f1",
  "webgl.readPixels.small": "sha256:3be4126f233253cd4e8a140cea042a60102f54b82b2bbc00d32dea0ca4992f61"
};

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
