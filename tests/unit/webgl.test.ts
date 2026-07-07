import { afterEach, describe, expect, it, vi } from "vitest";

const RGBA = 0x1908;
const UNSIGNED_BYTE = 0x1401;
const INVALID_ENUM = 0x0500;
const INVALID_OPERATION = 0x0502;
const NO_ERROR = 0;
const PACK_ROW_LENGTH = 0x0d02;

class TestHTMLCanvasElement {
  public width = 300;
  public height = 150;
  public isConnected = true;
  public readonly style: Partial<CSSStyleDeclaration> = {};
  public readonly twoDimensionalContext = { kind: "2d" };
  public rect = {
    x: 0,
    y: 0,
    top: 0,
    left: 0,
    right: this.width,
    bottom: this.height,
    width: this.width,
    height: this.height
  };

  getBoundingClientRect(): DOMRect {
    return {
      ...this.rect,
      toJSON: () => ({})
    } as DOMRect;
  }

  getContext(contextId: string): RenderingContext | null {
    if (contextId === "2d") {
      return this.twoDimensionalContext as unknown as RenderingContext;
    }

    if (contextId === "webgl" || contextId === "experimental-webgl") {
      return new TestWebGLRenderingContext(this as unknown as HTMLCanvasElement) as unknown as RenderingContext;
    }

    if (contextId === "webgl2") {
      return new TestWebGL2RenderingContext(this as unknown as HTMLCanvasElement) as unknown as RenderingContext;
    }

    return null;
  }
}

class TestOffscreenCanvas {
  public constructor(
    public readonly width: number,
    public readonly height: number
  ) {}

  getContext(contextId: string): OffscreenRenderingContext | null {
    if (contextId === "webgl") {
      return new TestWebGLRenderingContext(this as unknown as OffscreenCanvas) as unknown as OffscreenRenderingContext;
    }

    if (contextId === "webgl2") {
      return new TestWebGL2RenderingContext(this as unknown as OffscreenCanvas) as unknown as OffscreenRenderingContext;
    }

    return null;
  }
}

class TestWebGLRenderingContext {
  public readonly extensionCalls: string[] = [];
  public readonly parameterCalls: number[] = [];
  public readonly errors: number[] = [];
  public readPixelsCalls = 0;
  public packRowLength = 0;

  public constructor(public readonly canvas: HTMLCanvasElement | OffscreenCanvas) {}

  getExtension(name: string): unknown {
    this.extensionCalls.push(name);
    return { name };
  }

  getSupportedExtensions(): string[] {
    return ["OES_texture_float", "WEBGL_debug_renderer_info", "EXT_texture_filter_anisotropic"];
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

  getError(): number {
    return this.errors.shift() ?? NO_ERROR;
  }

  pixelStorei(parameter: number, value: number): void {
    if (parameter === PACK_ROW_LENGTH) {
      this.packRowLength = value;
    }
  }

  readPixels(...args: unknown[]): void {
    this.readPixelsCalls += 1;
    const pixels = args[6];

    if (pixels && ArrayBuffer.isView(pixels) && "fill" in pixels) {
      const offset = typeof args[7] === "number" ? args[7] : 0;
      const width = Number(args[2]);
      const height = Number(args[3]);
      const rowLength = this.packRowLength > 0 ? this.packRowLength : width;

      for (let row = 0; row < height; row += 1) {
        const start = offset + (row * rowLength * 4);
        (pixels as Uint8Array).fill(255, start, start + (width * 4));
      }
      return;
    }

    if (typeof pixels === "number") {
      this.errors.push(NO_ERROR);
    }
  }
}

class TestWebGL2RenderingContext extends TestWebGLRenderingContext {}

const nativeHTMLCanvasElement = globalThis.HTMLCanvasElement;
const nativeOffscreenCanvas = globalThis.OffscreenCanvas;
const nativeWebGLRenderingContext = globalThis.WebGLRenderingContext;
const nativeWebGL2RenderingContext = globalThis.WebGL2RenderingContext;
const nativeGetComputedStyle = globalThis.getComputedStyle;
const nativeInnerWidth = globalThis.innerWidth;
const nativeInnerHeight = globalThis.innerHeight;

function installTestEnvironment(): void {
  resetTestPrototypes();

  Object.defineProperty(globalThis, "HTMLCanvasElement", {
    configurable: true,
    writable: true,
    value: TestHTMLCanvasElement
  });

  Object.defineProperty(globalThis, "OffscreenCanvas", {
    configurable: true,
    writable: true,
    value: TestOffscreenCanvas
  });

  Object.defineProperty(globalThis, "WebGLRenderingContext", {
    configurable: true,
    writable: true,
    value: TestWebGLRenderingContext
  });

  Object.defineProperty(globalThis, "WebGL2RenderingContext", {
    configurable: true,
    writable: true,
    value: TestWebGL2RenderingContext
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

  Object.defineProperty(globalThis, "innerWidth", {
    configurable: true,
    writable: true,
    value: 1024
  });

  Object.defineProperty(globalThis, "innerHeight", {
    configurable: true,
    writable: true,
    value: 768
  });
}

function resetTestPrototypes(): void {
  TestHTMLCanvasElement.prototype.getContext = testHTMLCanvasGetContext;
  TestOffscreenCanvas.prototype.getContext = testOffscreenCanvasGetContext;
  TestWebGLRenderingContext.prototype.getExtension = testGetExtension;
  TestWebGLRenderingContext.prototype.getSupportedExtensions = testGetSupportedExtensions;
  TestWebGLRenderingContext.prototype.getParameter = testGetParameter;
  TestWebGLRenderingContext.prototype.getError = testGetError;
  TestWebGLRenderingContext.prototype.pixelStorei = testPixelStorei;
  TestWebGLRenderingContext.prototype.readPixels = testReadPixels;

  Reflect.deleteProperty(TestWebGL2RenderingContext.prototype, "getExtension");
  Reflect.deleteProperty(TestWebGL2RenderingContext.prototype, "getSupportedExtensions");
  Reflect.deleteProperty(TestWebGL2RenderingContext.prototype, "getParameter");
  Reflect.deleteProperty(TestWebGL2RenderingContext.prototype, "getError");
  Reflect.deleteProperty(TestWebGL2RenderingContext.prototype, "pixelStorei");
  Reflect.deleteProperty(TestWebGL2RenderingContext.prototype, "readPixels");
}

function testHTMLCanvasGetContext(this: TestHTMLCanvasElement, contextId: string): RenderingContext | null {
  if (contextId === "2d") {
    return this.twoDimensionalContext as unknown as RenderingContext;
  }

  if (contextId === "webgl" || contextId === "experimental-webgl") {
    return new TestWebGLRenderingContext(this as unknown as HTMLCanvasElement) as unknown as RenderingContext;
  }

  if (contextId === "webgl2") {
    return new TestWebGL2RenderingContext(this as unknown as HTMLCanvasElement) as unknown as RenderingContext;
  }

  return null;
}

function testOffscreenCanvasGetContext(this: TestOffscreenCanvas, contextId: string): OffscreenRenderingContext | null {
  if (contextId === "webgl") {
    return new TestWebGLRenderingContext(this as unknown as OffscreenCanvas) as unknown as OffscreenRenderingContext;
  }

  if (contextId === "webgl2") {
    return new TestWebGL2RenderingContext(this as unknown as OffscreenCanvas) as unknown as OffscreenRenderingContext;
  }

  return null;
}

function testGetExtension(this: TestWebGLRenderingContext, name: string): unknown {
  this.extensionCalls.push(name);
  return { name };
}

function testGetSupportedExtensions(): string[] {
  return ["OES_texture_float", "WEBGL_debug_renderer_info", "EXT_texture_filter_anisotropic"];
}

function testGetParameter(this: TestWebGLRenderingContext, parameter: number): unknown {
  this.parameterCalls.push(parameter);

  if (parameter === 0x0d33) {
    return 16384;
  }

  if (parameter === 0x0d3a) {
    return new Int32Array([32768, 32768]);
  }

  return `native:${parameter}`;
}

function testGetError(this: TestWebGLRenderingContext): number {
  return this.errors.shift() ?? NO_ERROR;
}

function testPixelStorei(this: TestWebGLRenderingContext, parameter: number, value: number): void {
  if (parameter === PACK_ROW_LENGTH) {
    this.packRowLength = value;
  }
}

function testReadPixels(this: TestWebGLRenderingContext, ...args: unknown[]): void {
  this.readPixelsCalls += 1;
  const pixels = args[6];

  if (pixels && ArrayBuffer.isView(pixels) && "fill" in pixels) {
    const offset = typeof args[7] === "number" ? args[7] : 0;
    const width = Number(args[2]);
    const height = Number(args[3]);
    const rowLength = this.packRowLength > 0 ? this.packRowLength : width;

    for (let row = 0; row < height; row += 1) {
      const start = offset + (row * rowLength * 4);
      (pixels as Uint8Array).fill(255, start, start + (width * 4));
    }
    return;
  }

  if (typeof pixels === "number") {
    this.errors.push(NO_ERROR);
  }
}

function makeCanvas(width: number, height: number, hidden = false): HTMLCanvasElement {
  const canvas = new HTMLCanvasElement();
  canvas.width = width;
  canvas.height = height;
  Object.defineProperty(canvas, "isConnected", {
    configurable: true,
    value: !hidden
  });
  (canvas as unknown as TestHTMLCanvasElement).rect = {
    x: hidden ? -width : 0,
    y: hidden ? -height : 0,
    top: hidden ? -height : 0,
    left: hidden ? -width : 0,
    right: hidden ? 0 : width,
    bottom: hidden ? 0 : height,
    width: hidden ? 0 : width,
    height: hidden ? 0 : height
  };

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

  Object.defineProperty(globalThis, "OffscreenCanvas", {
    configurable: true,
    writable: true,
    value: nativeOffscreenCanvas
  });

  Object.defineProperty(globalThis, "WebGLRenderingContext", {
    configurable: true,
    writable: true,
    value: nativeWebGLRenderingContext
  });

  Object.defineProperty(globalThis, "WebGL2RenderingContext", {
    configurable: true,
    writable: true,
    value: nativeWebGL2RenderingContext
  });

  Object.defineProperty(globalThis, "getComputedStyle", {
    configurable: true,
    writable: true,
    value: nativeGetComputedStyle
  });

  Object.defineProperty(globalThis, "innerWidth", {
    configurable: true,
    writable: true,
    value: nativeInnerWidth
  });

  Object.defineProperty(globalThis, "innerHeight", {
    configurable: true,
    writable: true,
    value: nativeInnerHeight
  });

  vi.resetModules();
});

describe("installWebGLProtection", () => {
  it.each(["webgl", "experimental-webgl", "webgl2"])(
    "blocks debug renderer info for %s contexts through prototype calls",
    async (contextId) => {
      installTestEnvironment();
      await installWebGLProtection();

      const context = makeCanvas(128, 64).getContext(contextId) as unknown as TestWebGLRenderingContext;
      const prototype = Object.getPrototypeOf(context) as TestWebGLRenderingContext;
      const coercibleName = { toString: () => "WEBGL_debug_renderer_info" };

      expect(prototype.getExtension.call(context, coercibleName as unknown as string)).toBeNull();
      expect(prototype.getSupportedExtensions.call(context)).toEqual([
        "OES_texture_float",
        "EXT_texture_filter_anisotropic"
      ]);
      expect(context.getExtension("EXT_texture_filter_anisotropic")).toEqual({
        name: "EXT_texture_filter_anisotropic"
      });
      expect(context.getExtension("webgl_debug_renderer_info")).toBeNull();
      expect(context.extensionCalls).toEqual(["EXT_texture_filter_anisotropic"]);
    }
  );

  it("matches missing debug extension getError behavior for debug enums", async () => {
    installTestEnvironment();
    await installWebGLProtection();

    const context = makeCanvas(128, 64).getContext("webgl") as unknown as TestWebGLRenderingContext;

    expect(context.getParameter(0x9246)).toBeNull();
    expect(context.getError()).toBe(INVALID_ENUM);
    expect(context.getError()).toBe(NO_ERROR);
    expect(context.parameterCalls).toEqual([]);
  });

  it("normalizes high-entropy capability parameters", async () => {
    installTestEnvironment();
    await installWebGLProtection();

    const context = makeCanvas(800, 300).getContext("webgl") as unknown as TestWebGLRenderingContext;

    expect(context.getParameter(0x0d33)).toBe(4096);
    expect(context.getParameter(0x0d3a)).toEqual(new Int32Array([4096, 4096]));
    expect(context.getParameter(0x1234)).toBe("native:4660");
    expect(context.parameterCalls).toEqual([0x0d33, 0x0d3a, 0x1234]);
  });

  it.each(["webgl", "webgl2"])(
    "low-entropyizes fingerprint-like readPixels buffers for %s contexts through prototype calls",
    async (contextId) => {
      installTestEnvironment();
      await installWebGLProtection();

      const context = makeCanvas(128, 64).getContext(contextId) as unknown as TestWebGLRenderingContext;
      const prototype = Object.getPrototypeOf(context) as TestWebGLRenderingContext;
      const pixels = new Uint8Array(16).fill(7);

      prototype.readPixels.call(context, 0, 0, 2, 2, RGBA, UNSIGNED_BYTE, pixels);

      expect([...pixels]).toEqual(new Array(16).fill(0));
      expect(context.readPixelsCalls).toBe(1);
    }
  );

  it("clears the full destination buffer when WebGL2 pack state can stride writes", async () => {
    installTestEnvironment();
    await installWebGLProtection();

    const context = makeCanvas(128, 64).getContext("webgl2") as unknown as TestWebGL2RenderingContext;
    const pixels = new Uint8Array(32).fill(7);

    context.pixelStorei(PACK_ROW_LENGTH, 4);
    context.readPixels(0, 0, 1, 2, RGBA, UNSIGNED_BYTE, pixels, 4);

    expect([...pixels]).toEqual(new Array(32).fill(0));
  });

  it("blocks protected WebGL2 PBO offset readPixels with a fixed error", async () => {
    installTestEnvironment();
    await installWebGLProtection();

    const context = makeCanvas(128, 64).getContext("webgl2") as unknown as TestWebGL2RenderingContext;

    context.readPixels(0, 0, 1, 1, RGBA, UNSIGNED_BYTE, 8);

    expect(context.readPixelsCalls).toBe(0);
    expect(context.getError()).toBe(INVALID_OPERATION);
  });

  it("protects OffscreenCanvas WebGL contexts", async () => {
    installTestEnvironment();
    await installWebGLProtection();

    const context = new OffscreenCanvas(512, 512).getContext("webgl2") as unknown as TestWebGL2RenderingContext;
    const pixels = new Uint8Array(16).fill(7);

    context.readPixels(0, 0, 2, 2, RGBA, UNSIGNED_BYTE, pixels);

    expect([...pixels]).toEqual(new Array(16).fill(0));
    expect(context.getExtension("WEBGL_debug_renderer_info")).toBeNull();
  });

  it("passes non-WebGL getContext calls through unchanged", async () => {
    installTestEnvironment();
    await installWebGLProtection();

    const canvas = makeCanvas(800, 300);

    expect(canvas.getContext("2d")).toBe((canvas as unknown as TestHTMLCanvasElement).twoDimensionalContext);
  });

  it("protects large visible WebGL readPixels calls", async () => {
    installTestEnvironment();
    await installWebGLProtection();

    const context = makeCanvas(800, 300).getContext("webgl") as unknown as TestWebGLRenderingContext;
    const pixels = new Uint8Array(16).fill(7);

    context.readPixels(0, 0, 2, 2, RGBA, UNSIGNED_BYTE, pixels);

    expect([...pixels]).toEqual(new Array(16).fill(0));
    expect(context.readPixelsCalls).toBe(1);
  });

  it("is idempotent", async () => {
    installTestEnvironment();
    await installWebGLProtection();
    const protectedGetContext = HTMLCanvasElement.prototype.getContext;
    const protectedReadPixels = WebGLRenderingContext.prototype.readPixels;

    await installWebGLProtection();

    expect(HTMLCanvasElement.prototype.getContext).toBe(protectedGetContext);
    expect(WebGLRenderingContext.prototype.readPixels).toBe(protectedReadPixels);
  });
});
