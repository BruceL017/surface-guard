import { afterEach, describe, expect, it, vi } from "vitest";

class TestHTMLCanvasElement {
  public width = 300;
  public height = 150;
  public isConnected = true;
  public readonly style: Partial<CSSStyleDeclaration> = {};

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

  getContext(): RenderingContext | null {
    return null;
  }

  toBlob(callback: BlobCallback): void {
    callback(null);
  }

  toDataURL(): string {
    return "";
  }
}

Object.defineProperty(globalThis, "HTMLCanvasElement", {
  configurable: true,
  writable: true,
  value: TestHTMLCanvasElement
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

const nativeToDataURL = HTMLCanvasElement.prototype.toDataURL;
const nativeToBlob = HTMLCanvasElement.prototype.toBlob;
const nativeGetContext = HTMLCanvasElement.prototype.getContext;
const nativeDocument = globalThis.document;
const nativeGetComputedStyle = globalThis.getComputedStyle;
const nativeBlob = globalThis.Blob;

const nativeCanvasRenderingContext2D = globalThis.CanvasRenderingContext2D;
const nativeOffscreenCanvas = globalThis.OffscreenCanvas;

class TestContext2D {
  public readonly calls: string[] = [];

  getImageData(sx: number, sy: number, sw: number, sh: number): ImageData {
    this.calls.push(`${sx},${sy},${sw},${sh}`);

    return {
      width: sw,
      height: sh,
      data: new Uint8ClampedArray(sw * sh * 4).fill(7),
      colorSpace: "srgb"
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

function installTestEnvironment(): void {
  Object.defineProperty(globalThis, "CanvasRenderingContext2D", {
    configurable: true,
    writable: true,
    value: TestContext2D
  });

  Object.defineProperty(globalThis, "Blob", {
    configurable: true,
    writable: true,
    value: TestBlob
  });

  HTMLCanvasElement.prototype.toDataURL = function toDataURL(this: HTMLCanvasElement): string {
    return `native:${this.width}x${this.height}`;
  };

  HTMLCanvasElement.prototype.toBlob = function toBlob(
    this: HTMLCanvasElement,
    callback: BlobCallback,
    type?: string
  ): void {
    callback(new Blob([`native:${this.width}x${this.height}`], { type: type ?? "image/png" }));
  };

  HTMLCanvasElement.prototype.getContext = function getContext(this: HTMLCanvasElement, contextId: string) {
    if (contextId === "2d") {
      const context = new TestContext2D();
      Object.defineProperty(context, "canvas", {
        configurable: true,
        value: this
      });

      return context;
    }

    return null;
  } as typeof HTMLCanvasElement.prototype.getContext;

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
  const canvas = document.createElement("canvas");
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

async function installCanvasProtection(): Promise<void> {
  const protection = await import("../../src/protection/canvas");
  protection.installCanvasProtection();
}

afterEach(() => {
  HTMLCanvasElement.prototype.toDataURL = nativeToDataURL;
  HTMLCanvasElement.prototype.toBlob = nativeToBlob;
  HTMLCanvasElement.prototype.getContext = nativeGetContext;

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

  Object.defineProperty(globalThis, "CanvasRenderingContext2D", {
    configurable: true,
    writable: true,
    value: nativeCanvasRenderingContext2D
  });

  Object.defineProperty(globalThis, "Blob", {
    configurable: true,
    writable: true,
    value: nativeBlob
  });

  Object.defineProperty(globalThis, "OffscreenCanvas", {
    configurable: true,
    writable: true,
    value: nativeOffscreenCanvas
  });

  vi.resetModules();
});

describe("installCanvasProtection", () => {
  it("returns transparent ImageData for small canvas reads", async () => {
    installTestEnvironment();
    await installCanvasProtection();

    const canvas = makeCanvas(128, 64);
    const context = canvas.getContext("2d");
    const imageData = context?.getImageData(0, 0, 8, 8);

    expect([...imageData!.data]).toEqual(new Array(8 * 8 * 4).fill(0));
  });

  it("returns deterministic low-entropy data URLs for small canvases", async () => {
    installTestEnvironment();
    await installCanvasProtection();

    const canvas = makeCanvas(128, 64);

    expect(canvas.toDataURL()).toBe(canvas.toDataURL());
    expect(canvas.toDataURL()).not.toBe("native:128x64");
    expect(canvas.toDataURL()).toMatch(/^data:image\/png;base64,/);
  });

  it("returns low-entropy blobs for hidden canvases", async () => {
    installTestEnvironment();
    await installCanvasProtection();

    const canvas = makeCanvas(800, 300, true);
    const blob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob(resolve, "image/png");
    });

    expect(blob).toBeInstanceOf(Blob);
    expect(blob?.type).toBe("image/png");
    expect((blob as Blob & { parts: unknown[] }).parts).not.toEqual(["native:800x300"]);
  });

  it("passes large visible canvases through to native implementations", async () => {
    installTestEnvironment();
    await installCanvasProtection();

    const canvas = makeCanvas(800, 300);
    const context = canvas.getContext("2d") as unknown as TestContext2D;

    expect(canvas.toDataURL()).toBe("native:800x300");
    expect([...context.getImageData(0, 0, 2, 2).data]).toEqual(new Array(2 * 2 * 4).fill(7));
  });

  it("keeps offscreen conversion deterministic when OffscreenCanvas exists", async () => {
    installTestEnvironment();

    class TestOffscreenCanvas {
      public constructor(
        public readonly width: number,
        public readonly height: number
      ) {}

      convertToBlob(): Promise<Blob> {
        return Promise.resolve(new Blob([`native:${this.width}x${this.height}`], { type: "image/png" }));
      }
    }

    Object.defineProperty(globalThis, "OffscreenCanvas", {
      configurable: true,
      writable: true,
      value: TestOffscreenCanvas
    });

    await installCanvasProtection();

    const canvas = new OffscreenCanvas(128, 64);

    await expect(canvas.convertToBlob()).resolves.toEqual(await canvas.convertToBlob());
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
