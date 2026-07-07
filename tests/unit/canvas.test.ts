import { afterEach, describe, expect, it, vi } from "vitest";

class TestHTMLCanvasElement {
  public width = 300;
  public height = 150;
  public isConnected = true;
  public readonly style: Partial<CSSStyleDeclaration> = {};
  public tainted = false;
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
      return new TestContext2D(this as unknown as HTMLCanvasElement) as unknown as RenderingContext;
    }

    return null;
  }

  toBlob(callback: BlobCallback, type?: string): void {
    assertHTMLCanvas(this);

    if (this.tainted) {
      throw new DOMException("Tainted canvases may not be exported", "SecurityError");
    }

    callback(createNativeBlob(this, type));
  }

  toDataURL(type?: string): string {
    assertHTMLCanvas(this);

    if (this.tainted) {
      throw new DOMException("Tainted canvases may not be exported", "SecurityError");
    }

    if (this.width === 0 || this.height === 0) {
      return "data:,";
    }

    return `data:${normalizeNativeMimeType(type)};base64,native-${this.width}x${this.height}`;
  }
}

class TestOffscreenCanvas {
  public constructor(
    public readonly width: number,
    public readonly height: number
  ) {}

  getContext(contextId: string): OffscreenRenderingContext | null {
    if (contextId === "2d") {
      return new TestOffscreenContext2D(this as unknown as OffscreenCanvas) as unknown as OffscreenRenderingContext;
    }

    return null;
  }

  convertToBlob(options?: ImageEncodeOptions): Promise<Blob> {
    assertOffscreenCanvas(this);

    if (this.width === 0 || this.height === 0) {
      return Promise.reject(new DOMException("Cannot encode a zero-size canvas", "IndexSizeError"));
    }

    return Promise.resolve(new Blob([`native:${this.width}x${this.height}`], {
      type: normalizeNativeMimeType(options?.type)
    }));
  }
}

class TestContext2D {
  public constructor(public readonly canvas: HTMLCanvasElement) {}

  getImageData(sx: number, sy: number, sw: number, sh: number): ImageData {
    if (!(this instanceof TestContext2D)) {
      throw new TypeError("Illegal invocation");
    }

    if (sw === 0 || sh === 0) {
      throw new DOMException("The source width is 0", "IndexSizeError");
    }

    return {
      width: sw,
      height: sh,
      data: new Uint8ClampedArray(sw * sh * 4).fill(7),
      colorSpace: "srgb",
      sx,
      sy
    } as ImageData;
  }
}

class TestImageData {
  public readonly data: Uint8ClampedArray | Float32Array;
  public readonly colorSpace: PredefinedColorSpace;

  constructor(
    data: Uint8ClampedArray | Float32Array,
    public readonly width: number,
    public readonly height: number,
    settings: ImageDataSettings = {}
  ) {
    if ((settings as { pixelFormat?: string }).pixelFormat === "rgba-float16" && !(data instanceof Float32Array)) {
      throw new DOMException("Float16 ImageData requires float data", "InvalidStateError");
    }

    this.data = data;
    this.colorSpace = settings.colorSpace ?? "srgb";
  }
}

class TestOffscreenContext2D {
  public constructor(public readonly canvas: OffscreenCanvas) {}

  getImageData(sx: number, sy: number, sw: number, sh: number): ImageData {
    if (!(this instanceof TestOffscreenContext2D)) {
      throw new TypeError("Illegal invocation");
    }

    if (sw === 0 || sh === 0) {
      throw new DOMException("The source width is 0", "IndexSizeError");
    }

    return {
      width: sw,
      height: sh,
      data: new Uint8ClampedArray(sw * sh * 4).fill(9),
      colorSpace: "srgb",
      sx,
      sy
    } as ImageData;
  }
}

class TestBlob {
  public readonly parts: unknown[];
  public readonly type: string;

  constructor(parts: unknown[] = [], options: BlobPropertyBag = {}) {
    this.parts = parts;
    this.type = options.type ?? "";
  }
}

const nativeHTMLCanvasElement = globalThis.HTMLCanvasElement;
const nativeCanvasRenderingContext2D = globalThis.CanvasRenderingContext2D;
const nativeOffscreenCanvas = globalThis.OffscreenCanvas;
const nativeOffscreenCanvasRenderingContext2D = globalThis.OffscreenCanvasRenderingContext2D;
const nativeDocument = globalThis.document;
const nativeGetComputedStyle = globalThis.getComputedStyle;
const nativeBlob = globalThis.Blob;
const nativeImageData = globalThis.ImageData;
const nativeAtob = globalThis.atob;
const nativeInnerWidth = globalThis.innerWidth;
const nativeInnerHeight = globalThis.innerHeight;

function installTestEnvironment(): void {
  Object.defineProperty(globalThis, "HTMLCanvasElement", {
    configurable: true,
    writable: true,
    value: TestHTMLCanvasElement
  });

  Object.defineProperty(globalThis, "CanvasRenderingContext2D", {
    configurable: true,
    writable: true,
    value: TestContext2D
  });

  Object.defineProperty(globalThis, "OffscreenCanvas", {
    configurable: true,
    writable: true,
    value: TestOffscreenCanvas
  });

  Object.defineProperty(globalThis, "OffscreenCanvasRenderingContext2D", {
    configurable: true,
    writable: true,
    value: TestOffscreenContext2D
  });

  Object.defineProperty(globalThis, "document", {
    configurable: true,
    writable: true,
    value: {
      createElement: (tagName: string) => {
        if (tagName !== "canvas") {
          throw new Error(`Unsupported test element: ${tagName}`);
        }

        return new TestHTMLCanvasElement() as unknown as HTMLCanvasElement;
      }
    }
  });

  Object.defineProperty(globalThis, "Blob", {
    configurable: true,
    writable: true,
    value: TestBlob
  });

  Object.defineProperty(globalThis, "ImageData", {
    configurable: true,
    writable: true,
    value: TestImageData
  });

  Object.defineProperty(globalThis, "atob", {
    configurable: true,
    writable: true,
    value: (value: string) => Buffer.from(value, "base64").toString("binary")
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

function makeCanvas(width: number, height: number, hidden = false): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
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

async function installCanvasProtection(): Promise<void> {
  const protection = await import("../../src/protection/canvas");
  protection.installCanvasProtection();
}

afterEach(() => {
  Object.defineProperty(globalThis, "HTMLCanvasElement", {
    configurable: true,
    writable: true,
    value: nativeHTMLCanvasElement
  });

  Object.defineProperty(globalThis, "CanvasRenderingContext2D", {
    configurable: true,
    writable: true,
    value: nativeCanvasRenderingContext2D
  });

  Object.defineProperty(globalThis, "OffscreenCanvas", {
    configurable: true,
    writable: true,
    value: nativeOffscreenCanvas
  });

  Object.defineProperty(globalThis, "OffscreenCanvasRenderingContext2D", {
    configurable: true,
    writable: true,
    value: nativeOffscreenCanvasRenderingContext2D
  });

  Object.defineProperty(globalThis, "document", {
    configurable: true,
    writable: true,
    value: nativeDocument
  });

  Object.defineProperty(globalThis, "getComputedStyle", {
    configurable: true,
    writable: true,
    value: nativeGetComputedStyle
  });

  Object.defineProperty(globalThis, "Blob", {
    configurable: true,
    writable: true,
    value: nativeBlob
  });

  Object.defineProperty(globalThis, "ImageData", {
    configurable: true,
    writable: true,
    value: nativeImageData
  });

  Object.defineProperty(globalThis, "atob", {
    configurable: true,
    writable: true,
    value: nativeAtob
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

describe("installCanvasProtection", () => {
  it("returns transparent ImageData for small canvas reads after native validation", async () => {
    installTestEnvironment();
    await installCanvasProtection();

    const canvas = makeCanvas(128, 64);
    const context = canvas.getContext("2d");
    const imageData = context?.getImageData(0, 0, 8, 8);

    expect([...imageData!.data]).toEqual(new Array(8 * 8 * 4).fill(0));
  });

  it("preserves native getImageData brand and argument errors", async () => {
    installTestEnvironment();
    await installCanvasProtection();

    const context = makeCanvas(128, 64).getContext("2d") as CanvasRenderingContext2D;

    expect(() => context.getImageData(0, 0, 0, 8)).toThrow(DOMException);
    expect(() => CanvasRenderingContext2D.prototype.getImageData.call({}, 0, 0, 8, 8)).toThrow(TypeError);
  });

  it("returns deterministic low-entropy data URLs with native MIME fallback", async () => {
    installTestEnvironment();
    await installCanvasProtection();

    const canvas = makeCanvas(128, 64);

    expect(canvas.toDataURL()).toBe(canvas.toDataURL());
    expect(canvas.toDataURL()).toMatch(/^data:image\/png;base64,/);
    expect(canvas.toDataURL("image/jpeg")).toMatch(/^data:image\/jpeg;base64,/);
    expect(canvas.toDataURL("image/unknown")).toMatch(/^data:image\/png;base64,/);
  });

  it("preserves native data URL security and zero-size behavior", async () => {
    installTestEnvironment();
    await installCanvasProtection();

    const taintedCanvas = makeCanvas(128, 64) as unknown as TestHTMLCanvasElement & HTMLCanvasElement;
    taintedCanvas.tainted = true;

    expect(() => taintedCanvas.toDataURL()).toThrow(DOMException);
    expect(makeCanvas(0, 64).toDataURL()).toBe("data:,");
  });

  it("returns asynchronous decodable low-entropy blobs for protected canvases", async () => {
    installTestEnvironment();
    await installCanvasProtection();

    const canvas = makeCanvas(128, 64);
    const calls: string[] = [];

    const blobPromise = new Promise<Blob | null>((resolve) => {
      canvas.toBlob((blob) => {
        calls.push("callback");
        resolve(blob);
      }, "image/jpeg");
      calls.push("after");
    });

    expect(calls).toEqual(["after"]);

    const blob = await blobPromise;

    expect(calls).toEqual(["after", "callback"]);
    expect(blob).toBeInstanceOf(Blob);
    expect(blob?.type).toBe("image/jpeg");
    expect((blob as Blob & { parts: Uint8Array[] }).parts[0].byteLength).toBeGreaterThan(0);
  });

  it("preserves native toBlob security errors", async () => {
    installTestEnvironment();
    await installCanvasProtection();

    const canvas = makeCanvas(128, 64) as unknown as TestHTMLCanvasElement & HTMLCanvasElement;
    canvas.tainted = true;

    expect(() => canvas.toBlob(() => undefined)).toThrow(DOMException);
  });

  it("protects large visible export buffers", async () => {
    installTestEnvironment();
    await installCanvasProtection();

    const canvas = makeCanvas(800, 300);
    const context = canvas.getContext("2d") as unknown as TestContext2D;

    expect(canvas.toDataURL()).not.toBe("data:image/png;base64,native-800x300");
    expect([...context.getImageData(0, 0, 2, 2).data]).toEqual(new Array(2 * 2 * 4).fill(0));
  });

  it("protects hidden export buffers instead of letting size opt out", async () => {
    installTestEnvironment();
    await installCanvasProtection();

    const canvas = makeCanvas(800, 600, true);
    const context = canvas.getContext("2d") as unknown as TestContext2D;

    expect(canvas.toDataURL()).toMatch(/^data:image\/png;base64,/);
    expect(canvas.toDataURL()).not.toBe("data:image/png;base64,native-800x600");
    expect([...context.getImageData(0, 0, 2, 2).data]).toEqual(new Array(2 * 2 * 4).fill(0));
  });

  it("does not rely on live canvas constructors for protection checks", async () => {
    installTestEnvironment();
    await installCanvasProtection();

    const canvas = makeCanvas(128, 64);
    const context = canvas.getContext("2d") as unknown as TestContext2D;
    Object.defineProperty(globalThis, "HTMLCanvasElement", {
      configurable: true,
      writable: true,
      value: function ReplacedHTMLCanvasElement() {}
    });

    expect(canvas.toDataURL()).not.toBe("data:image/png;base64,native-128x64");
    expect([...context.getImageData(0, 0, 2, 2).data]).toEqual(new Array(2 * 2 * 4).fill(0));
  });

  it("does not rely on live OffscreenCanvas constructors for protection checks", async () => {
    installTestEnvironment();
    await installCanvasProtection();

    const canvas = new OffscreenCanvas(512, 512);
    Object.defineProperty(globalThis, "OffscreenCanvas", {
      configurable: true,
      writable: true,
      value: function ReplacedOffscreenCanvas() {}
    });

    const blob = await canvas.convertToBlob({ type: "image/png" });

    expect((blob as Blob & { parts: unknown[] }).parts[0]).not.toBe("native:512x512");
  });

  it("zeros native ImageData in place for non-uint8 pixel formats", async () => {
    installTestEnvironment();
    const nativeGetImageData = CanvasRenderingContext2D.prototype.getImageData;
    CanvasRenderingContext2D.prototype.getImageData = function getImageData(
      this: TestContext2D,
      sx: number,
      sy: number,
      sw: number,
      sh: number,
      settings?: ImageDataSettings
    ): ImageData {
      if ((settings as { pixelFormat?: string } | undefined)?.pixelFormat === "rgba-float16") {
        return {
          width: sw,
          height: sh,
          data: new Float32Array(sw * sh * 4).fill(0.5),
          colorSpace: "srgb",
        } as unknown as ImageData;
      }

      return nativeGetImageData.call(this, sx, sy, sw, sh, settings);
    } as typeof CanvasRenderingContext2D.prototype.getImageData;
    await installCanvasProtection();

    const canvas = makeCanvas(128, 64);
    const context = canvas.getContext("2d") as unknown as {
      getImageData(sx: number, sy: number, sw: number, sh: number, settings?: ImageDataSettings): ImageData;
    };

    const imageData = context.getImageData(0, 0, 2, 2, { pixelFormat: "rgba-float16" } as ImageDataSettings);

    expect(imageData.data).toBeInstanceOf(Float32Array);
    expect([...imageData.data as unknown as Float32Array]).toEqual(new Array(2 * 2 * 4).fill(0));
  });

  it("preserves native toBlob callback validation", async () => {
    installTestEnvironment();
    await installCanvasProtection();

    expect(() => makeCanvas(128, 64).toBlob(null as unknown as BlobCallback)).toThrow(TypeError);
  });

  it("protects offscreen 2D getImageData and convertToBlob", async () => {
    installTestEnvironment();
    await installCanvasProtection();

    const canvas = new OffscreenCanvas(512, 512);
    const context = canvas.getContext("2d");
    const imageData = context?.getImageData(0, 0, 2, 2);
    const blob = await canvas.convertToBlob({ type: "image/webp" });

    expect([...imageData!.data]).toEqual(new Array(2 * 2 * 4).fill(0));
    expect(blob.type).toBe("image/webp");
    expect((blob as Blob & { parts: Uint8Array[] }).parts[0].byteLength).toBeGreaterThan(0);
  });

  it("preserves native OffscreenCanvas convertToBlob rejections", async () => {
    installTestEnvironment();
    await installCanvasProtection();

    await expect(new OffscreenCanvas(0, 64).convertToBlob()).rejects.toThrow(DOMException);
  });

  it("is idempotent", async () => {
    installTestEnvironment();

    await installCanvasProtection();
    const protectedToDataURL = HTMLCanvasElement.prototype.toDataURL;
    const protectedGetImageData = CanvasRenderingContext2D.prototype.getImageData;

    await installCanvasProtection();

    expect(HTMLCanvasElement.prototype.toDataURL).toBe(protectedToDataURL);
    expect(CanvasRenderingContext2D.prototype.getImageData).toBe(protectedGetImageData);
  });
});

function assertHTMLCanvas(value: unknown): asserts value is TestHTMLCanvasElement {
  if (!(value instanceof TestHTMLCanvasElement)) {
    throw new TypeError("Illegal invocation");
  }
}

function assertOffscreenCanvas(value: unknown): asserts value is TestOffscreenCanvas {
  if (!(value instanceof TestOffscreenCanvas)) {
    throw new TypeError("Illegal invocation");
  }
}

function createNativeBlob(canvas: TestHTMLCanvasElement, type: string | undefined): Blob {
  return new Blob([`native:${canvas.width}x${canvas.height}`], { type: normalizeNativeMimeType(type) });
}

function normalizeNativeMimeType(type: string | undefined): string {
  if (type === "image/jpeg" || type === "image/webp") {
    return type;
  }

  return "image/png";
}
