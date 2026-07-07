import { isFingerprintLikeCanvas } from "./guards";

interface CanvasState {
  installed: boolean;
  toDataURL?: typeof HTMLCanvasElement.prototype.toDataURL;
  toBlob?: typeof HTMLCanvasElement.prototype.toBlob;
  getImageData?: typeof CanvasRenderingContext2D.prototype.getImageData;
  convertToBlob?: OffscreenCanvas["convertToBlob"];
}

const state: CanvasState = {
  installed: false
};

const TRANSPARENT_PNG_DATA_URL =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII=";

export function installCanvasProtection(): void {
  if (state.installed) {
    return;
  }

  state.installed = true;

  if (typeof HTMLCanvasElement !== "undefined") {
    state.toDataURL = HTMLCanvasElement.prototype.toDataURL;
    state.toBlob = HTMLCanvasElement.prototype.toBlob;
    const context2D = typeof CanvasRenderingContext2D === "undefined"
      ? undefined
      : CanvasRenderingContext2D;

    state.getImageData = context2D?.prototype.getImageData;

    HTMLCanvasElement.prototype.toDataURL = protectedToDataURL;
    HTMLCanvasElement.prototype.toBlob = protectedToBlob;

    if (context2D?.prototype.getImageData) {
      context2D.prototype.getImageData = protectedGetImageData;
    }
  }

  const offscreenPrototype = (typeof OffscreenCanvas === "undefined"
    ? undefined
    : OffscreenCanvas.prototype) as { convertToBlob?: OffscreenCanvas["convertToBlob"] } | undefined;

  if (offscreenPrototype?.convertToBlob) {
    state.convertToBlob = offscreenPrototype.convertToBlob;
    offscreenPrototype.convertToBlob = protectedConvertToBlob;
  }
}

function protectedToDataURL(
  this: HTMLCanvasElement,
  type?: string,
  quality?: number
): string {
  if (isProtectedCanvas(this)) {
    return TRANSPARENT_PNG_DATA_URL;
  }

  return state.toDataURL!.call(this, type, quality);
}

function protectedToBlob(
  this: HTMLCanvasElement,
  callback: BlobCallback,
  type?: string,
  quality?: number
): void {
  if (isProtectedCanvas(this)) {
    callback(new Blob([], { type: type ?? "image/png" }));
    return;
  }

  state.toBlob!.call(this, callback, type, quality);
}

function protectedGetImageData(
  this: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  sw: number,
  sh: number,
  settings?: ImageDataSettings
): ImageData {
  if (isProtectedCanvas(this.canvas)) {
    return createTransparentImageData(sw, sh, settings);
  }

  return state.getImageData!.call(this, sx, sy, sw, sh, settings);
}

function protectedConvertToBlob(
  this: OffscreenCanvas,
  options?: ImageEncodeOptions
): Promise<Blob> {
  if (isFingerprintLikeCanvas({ width: this.width, height: this.height, visible: false })) {
    return Promise.resolve(new Blob([], { type: options?.type ?? "image/png" }));
  }

  return state.convertToBlob!.call(this, options);
}

function isProtectedCanvas(canvas: HTMLCanvasElement): boolean {
  return isFingerprintLikeCanvas({
    width: canvas.width,
    height: canvas.height,
    visible: isVisibleCanvas(canvas)
  });
}

function isVisibleCanvas(canvas: HTMLCanvasElement): boolean {
  if (!canvas.isConnected) {
    return false;
  }

  const rect = canvas.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) {
    return false;
  }

  const style = globalThis.getComputedStyle?.(canvas);
  if (!style) {
    return true;
  }

  return style.display !== "none" && style.visibility !== "hidden" && style.opacity !== "0";
}

function createTransparentImageData(
  width: number,
  height: number,
  settings?: ImageDataSettings
): ImageData {
  const normalizedWidth = Math.max(0, Math.trunc(width));
  const normalizedHeight = Math.max(0, Math.trunc(height));
  const data = new Uint8ClampedArray(normalizedWidth * normalizedHeight * 4);

  if (typeof ImageData !== "undefined") {
    return new ImageData(data, normalizedWidth, normalizedHeight, settings);
  }

  return {
    width: normalizedWidth,
    height: normalizedHeight,
    data,
    colorSpace: settings?.colorSpace ?? "srgb"
  } as ImageData;
}
