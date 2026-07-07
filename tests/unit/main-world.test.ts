import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../../src/protection/canvas", () => ({
  installCanvasProtection: vi.fn()
}));

const marker = "__surfaceGuardMainWorldInstalled__";
const originalMarker = Object.getOwnPropertyDescriptor(globalThis, marker);

afterEach(() => {
  vi.resetModules();
  vi.clearAllMocks();

  if (originalMarker) {
    Object.defineProperty(globalThis, marker, originalMarker);
  } else {
    Reflect.deleteProperty(globalThis, marker);
  }
});

describe("installMainWorldProtections", () => {
  it("installs canvas once", async () => {
    const canvas = await import("../../src/protection/canvas");
    const mainWorld = await import("../../src/content/main-world");

    mainWorld.installMainWorldProtections();
    mainWorld.installMainWorldProtections();

    expect(canvas.installCanvasProtection).toHaveBeenCalledTimes(1);
  });

  it("runs registered WebGL integration hooks once", async () => {
    const mainWorld = await import("../../src/content/main-world");
    const installWebGLProtection = vi.fn();

    mainWorld.registerMainWorldProtection(installWebGLProtection);
    mainWorld.installMainWorldProtections();
    mainWorld.installMainWorldProtections();

    expect(installWebGLProtection).toHaveBeenCalledTimes(1);
  });

  it("does not expose a writable install marker", async () => {
    const mainWorld = await import("../../src/content/main-world");

    mainWorld.installMainWorldProtections();

    const descriptor = Object.getOwnPropertyDescriptor(globalThis, marker);

    expect(descriptor).toMatchObject({
      configurable: false,
      enumerable: false,
      writable: false,
      value: true
    });
  });
});
