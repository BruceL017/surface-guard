import { describe, expect, it } from "vitest";
import { isFingerprintLikeCanvas } from "../../src/protection/guards";

describe("isFingerprintLikeCanvas", () => {
  it("classifies small canvases as fingerprint-like", () => {
    expect(isFingerprintLikeCanvas({ width: 128, height: 64, visible: true })).toBe(true);
  });

  it("lets visible medium canvases pass through", () => {
    expect(isFingerprintLikeCanvas({ width: 300, height: 150, visible: true })).toBe(false);
  });

  it("classifies hidden small canvases as fingerprint-like", () => {
    expect(isFingerprintLikeCanvas({ width: 128, height: 64, visible: false })).toBe(true);
  });

  it("classifies hidden export buffers as fingerprint-like", () => {
    expect(isFingerprintLikeCanvas({ width: 800, height: 600, visible: false })).toBe(true);
  });

  it("classifies large export buffers as fingerprint-like", () => {
    expect(isFingerprintLikeCanvas({ width: 800, height: 300, visible: true })).toBe(true);
  });

  it("classifies off-viewport canvases as fingerprint-like", () => {
    expect(isFingerprintLikeCanvas({ width: 800, height: 600, visible: false, offViewport: true })).toBe(true);
  });
});
