import { afterEach, describe, expect, it, vi } from "vitest";

class TestHTMLCanvasElement {
  public width = 300;
  public height = 150;
  public isConnected = true;
  public readonly style: Partial<CSSStyleDeclaration> = {};
  public readonly twoDimensionalContext = { kind: "2d" };

  getBoundingClientRect(): DOMRect {
    return {
      x: 0,
      y: 0,
      top: 0,
      left: 0,
      right: this.width,
      bottom: this.height,
      width: this.width,
      height: this.height,
      toJSON: () => ({})
    } as DOMRect;
  }

  getContext(contextId: string): RenderingContext | null {
    if (contextId === "2d") {
      return this.twoDimensionalContext as unknown as RenderingContext;
    }

    if (contextId === "webgl" || contextId === "experimental-webgl" || contextId === "webgl2") {
      return new TestWebGLContext(this as unknown as HTMLCanvasElement) as unknown as RenderingContext;
    }

    return null;
  }
}

class TestWebGLContext {
  public readonly extensionCalls: string[] = [];
  public readonly parameterCalls: number[] = [];
  public readPixelsCalls = 0;

  public constructor(public readonly canvas: HTMLCanvasElement) {}

  getExtension(name: string): unknown {
    this.extensionCalls.push(name);
    return { name };
  }

  getParameter(parameter: number): unknown {
    this.parameterCalls.push(parameter);

    if (parameter === 0x0d33) {
      return 16384;
    }

    if (parameter === 0x0d3a) {
      return new Int32Array([32768, 32768]);
    }

    return `native:${parameter}`;
  }

  readPixels(...args: unknown[]): void {
    this.readPixelsCalls += 1;
    const pixels = args[6];

    if (pixels && ArrayBuffer.isView(pixels) && "fill" in pixels) {
      (pixels as Uint8Array).fill(255);
    }
  }
}

const nativeHTMLCanvasElement = globalThis.HTMLCanvasElement;
const nativeGetComputedStyle = globalThis.getComputedStyle;

function installTestEnvironment(): void {
  Object.defineProperty(globalThis, "HTMLCanvasElement", {
    configurable: true,
    writable: true,
    value: TestHTMLCanvasElement
  });

  Object.defineProperty(globalThis, "getComputedStyle", {
    configurable: true,
    writable: true,
    value: (element: Element) => ({
      display: (element as HTMLElement).style.display || "block",
      visibility: (element as HTMLElement).style.visibility || "visible",
      opacity: (element as HTMLElement).style.opacity || "1"
    })
  });
}

function makeCanvas(width: number, height: number, hidden = false): HTMLCanvasElement {
  const canvas = new HTMLCanvasElement();
  canvas.width = width;
  canvas.height = height;
  Object.defineProperty(canvas, "isConnected", {
    configurable: true,
    value: !hidden
  });
  canvas.getBoundingClientRect = () => ({
    x: 0,
    y: 0,
    top: 0,
    left: 0,
    right: hidden ? 0 : width,
    bottom: hidden ? 0 : height,
    width: hidden ? 0 : width,
    height: hidden ? 0 : height,
    toJSON: () => ({})
  });

  return canvas;
}

async function installWebGLProtection(): Promise<void> {
  const protection = await import("../../src/protection/webgl");
  protection.installWebGLProtection();
}

afterEach(() => {
  Object.defineProperty(globalThis, "HTMLCanvasElement", {
    configurable: true,
    writable: true,
    value: nativeHTMLCanvasElement
  });

  Object.defineProperty(globalThis, "getComputedStyle", {
    configurable: true,
    writable: true,
    value: nativeGetComputedStyle
  });

  vi.resetModules();
});

describe("installWebGLProtection", () => {
  it.each(["webgl", "experimental-webgl", "webgl2"])(
    "blocks debug renderer info for %s contexts",
    async (contextId) => {
      installTestEnvironment();
      await installWebGLProtection();

      const context = makeCanvas(128, 64).getContext(contextId) as unknown as TestWebGLContext;

      expect(context.getExtension("WEBGL_debug_renderer_info")).toBeNull();
      expect(context.getExtension("EXT_texture_filter_anisotropic")).toEqual({
        name: "EXT_texture_filter_anisotropic"
      });
      expect(context.extensionCalls).toEqual(["EXT_texture_filter_anisotropic"]);
    }
  );

  it.each(["webgl", "experimental-webgl", "webgl2"])(
    "low-entropyizes fingerprint-like readPixels buffers for %s contexts",
    async (contextId) => {
      installTestEnvironment();
      await installWebGLProtection();

      const context = makeCanvas(128, 64).getContext(contextId) as unknown as TestWebGLContext;
      const pixels = new Uint8Array(16).fill(7);

      context.readPixels(0, 0, 2, 2, 0, 0, pixels);

      expect([...pixels]).toEqual(new Array(16).fill(0));
      expect(context.readPixelsCalls).toBe(0);
    }
  );

  it("passes non-WebGL getContext calls through unchanged", async () => {
    installTestEnvironment();
    await installWebGLProtection();

    const canvas = makeCanvas(800, 300);

    expect(canvas.getContext("2d")).toBe((canvas as unknown as TestHTMLCanvasElement).twoDimensionalContext);
  });

  it("passes large visible WebGL readPixels calls through", async () => {
    installTestEnvironment();
    await installWebGLProtection();

    const context = makeCanvas(800, 300).getContext("webgl") as unknown as TestWebGLContext;
    const pixels = new Uint8Array(16).fill(7);

    context.readPixels(0, 0, 2, 2, 0, 0, pixels);

    expect([...pixels]).toEqual(new Array(16).fill(255));
    expect(context.readPixelsCalls).toBe(1);
  });

  it("normalizes high-entropy capability parameters", async () => {
    installTestEnvironment();
    await installWebGLProtection();

    const context = makeCanvas(800, 300).getContext("webgl") as unknown as TestWebGLContext;

    expect(context.getParameter(0x9246)).toBeNull();
    expect(context.getParameter(0x0d33)).toBe(4096);
    expect(context.getParameter(0x0d3a)).toEqual(new Int32Array([4096, 4096]));
    expect(context.getParameter(0x1234)).toBe("native:4660");
    expect(context.parameterCalls).toEqual([0x0d33, 0x0d3a, 0x1234]);
  });

  it("is idempotent", async () => {
    installTestEnvironment();
    await installWebGLProtection();
    const protectedGetContext = HTMLCanvasElement.prototype.getContext;

    await installWebGLProtection();

    expect(HTMLCanvasElement.prototype.getContext).toBe(protectedGetContext);
  });
});
