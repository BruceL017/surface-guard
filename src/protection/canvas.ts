import { isFingerprintLikeCanvas } from "./guards";

interface CanvasState {
  installed: boolean;
  toDataURL?: typeof HTMLCanvasElement.prototype.toDataURL;
  toBlob?: typeof HTMLCanvasElement.prototype.toBlob;
  convertToBlob?: OffscreenCanvas["convertToBlob"];
  offscreenGetContext?: OffscreenCanvas["getContext"];
}

const state: CanvasState = {
  installed: false
};

const protectedCanvasMethods = new WeakSet<Function>();
const context2DPrototypes = new WeakSet<object>();
const TRANSPARENT_PNG_MIME_TYPE = "image/png";
const LOW_ENTROPY_IMAGES = {
  "image/png": "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYGBgAAAABQABpfZFQAAAAABJRU5ErkJggg==",
  "image/jpeg":
    "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAYEBQYFBAYGBQYHBwYIChAKCgkJChQODwwQFxQYGBcUFhYaHSUfGhsjHBYWICwgIyYnKSopGR8tMC0oMCUoKSj/2wBDAQcHBwoIChMKChMoGhYaKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCj/wAARCAABAAEDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwD6pooooA//2Q==",
  "image/webp": "UklGRkAAAABXRUJQVlA4WAoAAAAQAAAAAAAAAAAAQUxQSAIAAAAAAFZQOCAYAAAAMAEAnQEqAQABAAFAJiWkAANwAP79NmgA"
} as const;

export function installCanvasProtection(): void {
  if (state.installed) {
    return;
  }

  state.installed = true;

  if (typeof HTMLCanvasElement !== "undefined") {
    if (!isSurfaceGuardMethod(HTMLCanvasElement.prototype.toDataURL)) {
      state.toDataURL = HTMLCanvasElement.prototype.toDataURL;
      HTMLCanvasElement.prototype.toDataURL = markSurfaceGuardMethod(protectedToDataURL);
    }

    if (!isSurfaceGuardMethod(HTMLCanvasElement.prototype.toBlob)) {
      state.toBlob = HTMLCanvasElement.prototype.toBlob;
      HTMLCanvasElement.prototype.toBlob = markSurfaceGuardMethod(protectedToBlob);
    }
  }

  patchCanvasRenderingContext2DPrototype(
    typeof CanvasRenderingContext2D === "undefined" ? undefined : CanvasRenderingContext2D.prototype
  );
  patchCanvasRenderingContext2DPrototype(
    typeof OffscreenCanvasRenderingContext2D === "undefined"
      ? undefined
      : OffscreenCanvasRenderingContext2D.prototype
  );

  const offscreenPrototype = (typeof OffscreenCanvas === "undefined"
    ? undefined
    : OffscreenCanvas.prototype) as {
      convertToBlob?: OffscreenCanvas["convertToBlob"];
      getContext?: OffscreenCanvas["getContext"];
    } | undefined;

  if (offscreenPrototype?.convertToBlob && !isSurfaceGuardMethod(offscreenPrototype.convertToBlob)) {
    state.convertToBlob = offscreenPrototype.convertToBlob;
    offscreenPrototype.convertToBlob = markSurfaceGuardMethod(protectedConvertToBlob);
  }

  if (offscreenPrototype?.getContext && !isSurfaceGuardMethod(offscreenPrototype.getContext)) {
    state.offscreenGetContext = offscreenPrototype.getContext;
    offscreenPrototype.getContext = markSurfaceGuardMethod(protectedOffscreenGetContext) as OffscreenCanvas["getContext"];
  }
}

function protectedToDataURL(
  this: HTMLCanvasElement,
  type?: string,
  quality?: number
): string {
  const nativeResult = state.toDataURL!.call(this, type, quality);

  if (!isProtectedCanvas(this)) {
    return nativeResult;
  }

  return createLowEntropyDataURL(nativeResult);
}

function protectedToBlob(
  this: HTMLCanvasElement,
  callback: BlobCallback,
  type?: string,
  quality?: number
): void {
  state.toBlob!.call(this, (nativeBlob) => {
    const protectedCanvas = isProtectedCanvas(this);

    if (!protectedCanvas || nativeBlob === null) {
      callback(nativeBlob);
      return;
    }

    queueCallback(() => callback(createLowEntropyBlob(readBlobType(nativeBlob))));
  }, type, quality);
}

function protectedConvertToBlob(
  this: OffscreenCanvas,
  options?: ImageEncodeOptions
): Promise<Blob> {
  const nativePromise = state.convertToBlob!.call(this, options);

  return nativePromise.then((nativeBlob) => {
    if (!isProtectedCanvas(this)) {
      return nativeBlob;
    }

    return createLowEntropyBlob(readBlobType(nativeBlob));
  });
}

function protectedOffscreenGetContext(
  this: OffscreenCanvas,
  contextId: OffscreenRenderingContextId,
  options?: unknown
): OffscreenRenderingContext | null {
  const context = state.offscreenGetContext!.call(this, contextId, options);

  if (context && hasImageDataReader(context)) {
    patchCanvasRenderingContext2DPrototype(Object.getPrototypeOf(context));
  }

  return context;
}

function patchCanvasRenderingContext2DPrototype(prototype: unknown): void {
  if (!prototype || typeof prototype !== "object" || context2DPrototypes.has(prototype)) {
    return;
  }

  const candidate = prototype as {
    getImageData?: CanvasRenderingContext2D["getImageData"];
  };

  if (!candidate.getImageData || isSurfaceGuardMethod(candidate.getImageData)) {
    context2DPrototypes.add(prototype);
    return;
  }

  const nativeGetImageData = candidate.getImageData;
  candidate.getImageData = markSurfaceGuardMethod(function getImageData(
    this: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
    sx: number,
    sy: number,
    sw: number,
    sh: number,
    settings?: ImageDataSettings
  ): ImageData {
    const nativeImageData = nativeGetImageData.call(this as CanvasRenderingContext2D, sx, sy, sw, sh, settings);

    if (!isProtectedCanvas(this.canvas)) {
      return nativeImageData;
    }

    return createTransparentImageData(nativeImageData, settings);
  });

  context2DPrototypes.add(prototype);
}

function isProtectedCanvas(canvas: HTMLCanvasElement | OffscreenCanvas): boolean {
  if (typeof OffscreenCanvas !== "undefined" && canvas instanceof OffscreenCanvas) {
    return canvas.width > 0 && canvas.height > 0;
  }

  if (typeof HTMLCanvasElement === "undefined" || !(canvas instanceof HTMLCanvasElement)) {
    return false;
  }

  const visibility = getCanvasVisibility(canvas);

  return isFingerprintLikeCanvas({
    width: canvas.width,
    height: canvas.height,
    visible: visibility.visible,
    offViewport: visibility.offViewport
  });
}

function getCanvasVisibility(canvas: HTMLCanvasElement): { visible: boolean; offViewport: boolean } {
  if (!canvas.isConnected) {
    return { visible: false, offViewport: false };
  }

  const rect = canvas.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) {
    return { visible: false, offViewport: false };
  }

  const style = globalThis.getComputedStyle?.(canvas);
  if (style && (style.display === "none" || style.visibility === "hidden" || style.opacity === "0")) {
    return { visible: false, offViewport: false };
  }

  const viewportWidth = globalThis.innerWidth ?? Number.POSITIVE_INFINITY;
  const viewportHeight = globalThis.innerHeight ?? Number.POSITIVE_INFINITY;
  const offViewport =
    rect.right <= 0 || rect.bottom <= 0 || rect.left >= viewportWidth || rect.top >= viewportHeight;

  return { visible: !offViewport, offViewport };
}

function createTransparentImageData(
  imageData: ImageData,
  settings?: ImageDataSettings
): ImageData {
  const normalizedWidth = imageData.width;
  const normalizedHeight = imageData.height;
  const data = new Uint8ClampedArray(normalizedWidth * normalizedHeight * 4);

  if (typeof ImageData !== "undefined") {
    return new ImageData(data, normalizedWidth, normalizedHeight, settings);
  }

  return {
    width: normalizedWidth,
    height: normalizedHeight,
    data,
    colorSpace: settings?.colorSpace ?? imageData.colorSpace ?? "srgb"
  } as ImageData;
}

function createLowEntropyBlob(type: string): Blob {
  const mimeType = normalizeImageMimeType(type);
  const bytes = decodeBase64Image(LOW_ENTROPY_IMAGES[mimeType]);
  const buffer = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(buffer).set(bytes);

  return new Blob([buffer], { type: mimeType });
}

function createLowEntropyDataURL(nativeResult: string): string {
  if (nativeResult === "data:,") {
    return nativeResult;
  }

  const mimeType = normalizeImageMimeType(nativeResult.slice(5, nativeResult.indexOf(";")));

  return `data:${mimeType};base64,${LOW_ENTROPY_IMAGES[mimeType]}`;
}

function normalizeImageMimeType(type: string): keyof typeof LOW_ENTROPY_IMAGES {
  const normalizedType = type.toLowerCase();

  if (normalizedType === "image/jpeg" || normalizedType === "image/webp") {
    return normalizedType;
  }

  return TRANSPARENT_PNG_MIME_TYPE;
}

function readBlobType(blob: Blob): string {
  return blob.type || TRANSPARENT_PNG_MIME_TYPE;
}

function hasImageDataReader(context: OffscreenRenderingContext): boolean {
  return typeof (context as { getImageData?: unknown }).getImageData === "function";
}

function queueCallback(callback: () => void): void {
  if (typeof queueMicrotask === "function") {
    queueMicrotask(callback);
    return;
  }

  setTimeout(callback, 0);
}

function decodeBase64Image(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);

  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }

  return bytes;
}

function markSurfaceGuardMethod<T extends Function>(method: T): T {
  protectedCanvasMethods.add(method);
  return method;
}

function isSurfaceGuardMethod(method: Function): boolean {
  return protectedCanvasMethods.has(method);
}
