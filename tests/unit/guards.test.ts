import { describe, expect, it } from "vitest";
import { isFingerprintLikeCanvas } from "../../src/protection/guards";

describe("isFingerprintLikeCanvas", () => {
  it("classifies small canvases as fingerprint-like", () => {
    expect(isFingerprintLikeCanvas({ width: 128, height: 64, visible: true })).toBe(true);
  });

  it("classifies hidden canvases as fingerprint-like", () => {
    expect(isFingerprintLikeCanvas({ width: 800, height: 300, visible: false })).toBe(true);
  });

  it("lets large visible canvases pass through", () => {
    expect(isFingerprintLikeCanvas({ width: 800, height: 300, visible: true })).toBe(false);
  });
});
