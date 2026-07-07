import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../../src/protection/canvas", () => ({
  installCanvasProtection: vi.fn()
}));

vi.mock("../../src/protection/webgl", () => ({
  installWebGLProtection: vi.fn()
}));

class TestWorker {
  public static readonly urls: string[] = [];
  public readonly url: string | URL;

  constructor(url: string | URL) {
    this.url = url;
    TestWorker.urls.push(String(url));
  }
}

const nativeWorker = globalThis.Worker;
const nativeLocation = globalThis.location;
const nativeURLCreateObjectURL = URL.createObjectURL;
const nativeURLRevokeObjectURL = URL.revokeObjectURL;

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

  Object.defineProperty(globalThis, "Worker", {
    configurable: true,
    writable: true,
    value: nativeWorker
  });
  Object.defineProperty(globalThis, "location", {
    configurable: true,
    value: nativeLocation
  });
  URL.createObjectURL = nativeURLCreateObjectURL;
  URL.revokeObjectURL = nativeURLRevokeObjectURL;
  TestWorker.urls.length = 0;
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

  it("wraps same-origin workers with the worker protection bootstrap", async () => {
    Object.defineProperty(globalThis, "Worker", {
      configurable: true,
      writable: true,
      value: TestWorker
    });
    Object.defineProperty(globalThis, "location", {
      configurable: true,
      value: {
        href: "https://protected.example/page",
        origin: "https://protected.example"
      }
    });
    URL.createObjectURL = vi.fn(() => "blob:https://protected.example/wrapped");
    URL.revokeObjectURL = vi.fn();

    const mainWorld = await import("../../src/content/main-world");
    mainWorld.installMainWorldProtections();

    new Worker("https://protected.example/worker.js");

    expect(URL.createObjectURL).toHaveBeenCalledWith(expect.any(Blob));
    expect(TestWorker.urls).toEqual(["blob:https://protected.example/wrapped"]);
  });

});
