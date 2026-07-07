import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../../src/protection/canvas", () => ({
  installCanvasProtection: vi.fn()
}));

vi.mock("../../src/protection/webgl", () => ({
  installWebGLProtection: vi.fn()
}));

const legacyMarker = "__surfaceGuardMainWorldInstalled__";
const originalLegacyMarker = Object.getOwnPropertyDescriptor(globalThis, legacyMarker);

afterEach(() => {
  vi.resetModules();
  vi.clearAllMocks();

  if (originalLegacyMarker) {
    Object.defineProperty(globalThis, legacyMarker, originalLegacyMarker);
  } else {
    Reflect.deleteProperty(globalThis, legacyMarker);
  }
});

describe("installMainWorldProtections", () => {
  it("installs built-in protections once", async () => {
    const canvas = await import("../../src/protection/canvas");
    const webgl = await import("../../src/protection/webgl");
    const mainWorld = await import("../../src/content/main-world");

    mainWorld.installMainWorldProtections();
    mainWorld.installMainWorldProtections();

    expect(canvas.installCanvasProtection).toHaveBeenCalledTimes(1);
    expect(webgl.installWebGLProtection).toHaveBeenCalledTimes(1);
  });

  it("runs registered integration hooks once", async () => {
    const mainWorld = await import("../../src/content/main-world");
    const installWebGLProtection = vi.fn();

    mainWorld.registerMainWorldProtection(installWebGLProtection);
    mainWorld.installMainWorldProtections();
    mainWorld.installMainWorldProtections();

    expect(installWebGLProtection).toHaveBeenCalledTimes(1);
  });

  it("does not expose page-world install markers", async () => {
    const mainWorld = await import("../../src/content/main-world");

    mainWorld.installMainWorldProtections();

    expect(Object.hasOwn(globalThis, legacyMarker)).toBe(false);
    expect(Object.getOwnPropertySymbols(globalThis).some((symbol) => String(symbol).includes("surfaceGuard"))).toBe(false);
  });

});
