import { isFingerprintLikeCanvas } from "./guards";
import {
  isWebGLDebugRendererParameter,
  normalizeWebGLParameter,
  WEBGL_DEBUG_RENDERER_INFO_EXTENSION
} from "./webgl-baseline";

interface WebGLState {
  installed: boolean;
  htmlCanvasGetContext?: typeof HTMLCanvasElement.prototype.getContext;
  offscreenCanvasGetContext?: OffscreenCanvas["getContext"];
}

interface WebGLPrototype {
  getExtension(name: string): unknown;
  getParameter(parameter: number): unknown;
  getSupportedExtensions?(): string[] | null;
  getError(): number;
  readPixels(...args: unknown[]): void;
}

interface WebGLContextLike extends WebGLPrototype {
  readonly canvas: HTMLCanvasElement | OffscreenCanvas;
}

interface FillableArrayBufferView extends ArrayBufferView {
  fill(value: number, start?: number, end?: number): void;
}

const state: WebGLState = {
  installed: false
};

const protectedWebGLMethods = new WeakSet<Function>();
const protectedWebGLPrototypes = new WeakSet<object>();
const protectedContexts = new WeakSet<object>();
const pendingErrors = new WeakMap<object, number[]>();
const webglContextIds = new Set(["webgl", "experimental-webgl", "webgl2"]);
const INVALID_ENUM = 0x0500;
const INVALID_OPERATION = 0x0502;

export function installWebGLProtection(): void {
  if (state.installed) {
    return;
  }

  state.installed = true;

  patchWebGLPrototype(typeof WebGLRenderingContext === "undefined" ? undefined : WebGLRenderingContext.prototype);
  patchWebGLPrototype(typeof WebGL2RenderingContext === "undefined" ? undefined : WebGL2RenderingContext.prototype);

  if (typeof HTMLCanvasElement !== "undefined" && !isSurfaceGuardMethod(HTMLCanvasElement.prototype.getContext)) {
    state.htmlCanvasGetContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext =
      markSurfaceGuardMethod(protectedHTMLCanvasGetContext) as typeof HTMLCanvasElement.prototype.getContext;
  }

  const offscreenPrototype = (typeof OffscreenCanvas === "undefined"
    ? undefined
    : OffscreenCanvas.prototype) as { getContext?: OffscreenCanvas["getContext"] } | undefined;

  if (offscreenPrototype?.getContext && !isSurfaceGuardMethod(offscreenPrototype.getContext)) {
    state.offscreenCanvasGetContext = offscreenPrototype.getContext;
    offscreenPrototype.getContext =
      markSurfaceGuardMethod(protectedOffscreenCanvasGetContext) as OffscreenCanvas["getContext"];
  }
}

function protectedHTMLCanvasGetContext(
  this: HTMLCanvasElement,
  contextId: string,
  ...args: unknown[]
): RenderingContext | null {
  const context = state.htmlCanvasGetContext!.call(this, contextId, ...args);
  protectContextIfWebGL(context, toDOMString(contextId));

  return context;
}

function protectedOffscreenCanvasGetContext(
  this: OffscreenCanvas,
  contextId: OffscreenRenderingContextId,
  options?: unknown
): OffscreenRenderingContext | null {
  const context = state.offscreenCanvasGetContext!.call(this, contextId, options);
  protectContextIfWebGL(context, toDOMString(contextId));

  return context;
}

function protectContextIfWebGL(context: unknown, contextId: unknown): void {
  if (!context || !isWebGLContextId(contextId)) {
    return;
  }

  const prototype = Object.getPrototypeOf(context);
  if (prototype) {
    patchWebGLPrototype(prototype);
  }

  protectedContexts.add(context as object);
}

function patchWebGLPrototype(prototype: unknown): void {
  if (!prototype || typeof prototype !== "object" || protectedWebGLPrototypes.has(prototype)) {
    return;
  }

  const webglPrototype = prototype as Partial<WebGLPrototype>;
  if (
    typeof webglPrototype.getExtension !== "function" ||
    typeof webglPrototype.getParameter !== "function" ||
    typeof webglPrototype.getError !== "function" ||
    typeof webglPrototype.readPixels !== "function"
  ) {
    return;
  }

  const nativeGetExtension = webglPrototype.getExtension;
  const nativeGetParameter = webglPrototype.getParameter;
  const nativeGetSupportedExtensions = webglPrototype.getSupportedExtensions;
  const nativeGetError = webglPrototype.getError;
  const nativeReadPixels = webglPrototype.readPixels;

  webglPrototype.getExtension = markSurfaceGuardMethod(function getExtension(
    this: WebGLContextLike,
    name: string
  ): unknown {
    const normalizedName = toDOMString(name);

    if (normalizedName === WEBGL_DEBUG_RENDERER_INFO_EXTENSION) {
      return null;
    }

    return nativeGetExtension.call(this, normalizedName);
  });

  webglPrototype.getParameter = markSurfaceGuardMethod(function getParameter(
    this: WebGLContextLike,
    parameter: number
  ): unknown {
    const normalizedParameter = Number(parameter);

    if (isWebGLDebugRendererParameter(normalizedParameter)) {
      queueWebGLError(this, INVALID_ENUM);
      return null;
    }

    return normalizeWebGLParameter(normalizedParameter, nativeGetParameter.call(this, parameter));
  });

  if (nativeGetSupportedExtensions) {
    webglPrototype.getSupportedExtensions = markSurfaceGuardMethod(function getSupportedExtensions(
      this: WebGLContextLike
    ): string[] | null {
      const extensions = nativeGetSupportedExtensions.call(this);

      if (!extensions) {
        return extensions;
      }

      return extensions.filter((extensionName) => extensionName !== WEBGL_DEBUG_RENDERER_INFO_EXTENSION);
    });
  }

  webglPrototype.getError = markSurfaceGuardMethod(function getError(this: WebGLContextLike): number {
    const error = shiftQueuedError(this);

    if (error !== undefined) {
      return error;
    }

    return nativeGetError.call(this);
  });

  webglPrototype.readPixels = markSurfaceGuardMethod(function readPixels(
    this: WebGLContextLike,
    ...args: unknown[]
  ): void {
    if (!isProtectedCanvas(this.canvas)) {
      nativeReadPixels.apply(this, args);
      return;
    }

    if (typeof args[6] === "number") {
      queueWebGLError(this, INVALID_OPERATION);
      return;
    }

    nativeReadPixels.apply(this, args);
    suppressReadPixelsOutput(args);
  });

  protectedWebGLPrototypes.add(prototype);
}

function suppressReadPixelsOutput(args: unknown[]): void {
  const destination = args[6];

  if (destination === null || destination === undefined) {
    return;
  }

  if (ArrayBuffer.isView(destination)) {
    writeLowEntropyPixels(destination, readDestinationOffset(args[7]), readPixelWriteElementCount(args, destination));
    return;
  }
}

function readDestinationOffset(offset: unknown): number {
  if (typeof offset !== "number" || !Number.isFinite(offset)) {
    return 0;
  }

  return Math.max(0, Math.trunc(offset));
}

function writeLowEntropyPixels(
  buffer: ArrayBufferView,
  elementOffset: number,
  elementCount: number | undefined
): void {
  const length = readBufferLength(buffer);
  const start = Math.min(elementOffset, length);
  const end = Math.min(length, start + (elementCount ?? length));

  if (isFillableArrayBufferView(buffer)) {
    buffer.fill(0, start, end);
    return;
  }

  const bytes = new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength);
  bytes.fill(0, start, end);
}

function readBufferLength(buffer: ArrayBufferView): number {
  const length = (buffer as unknown as { length?: unknown }).length;

  return typeof length === "number"
    ? length
    : buffer.byteLength;
}

function isFillableArrayBufferView(value: ArrayBufferView): value is FillableArrayBufferView {
  return typeof (value as { fill?: unknown }).fill === "function";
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

function isWebGLContextId(contextId: unknown): boolean {
  return typeof contextId === "string" && webglContextIds.has(contextId.toLowerCase());
}

function readPixelWriteElementCount(args: unknown[], buffer: ArrayBufferView): number | undefined {
  const width = readNonNegativeInteger(args[2]);
  const height = readNonNegativeInteger(args[3]);
  const bytesPerPixel = readBytesPerPixel(args[4], args[5]);

  if (width === undefined || height === undefined || bytesPerPixel === undefined) {
    return undefined;
  }

  const bytesPerElement = readBytesPerElement(buffer);

  return Math.ceil((width * height * bytesPerPixel) / bytesPerElement);
}

function readNonNegativeInteger(value: unknown): number | undefined {
  const numberValue = Number(value);

  if (!Number.isFinite(numberValue) || numberValue < 0) {
    return undefined;
  }

  return Math.trunc(numberValue);
}

function readBytesPerPixel(format: unknown, type: unknown): number | undefined {
  const componentCount = readFormatComponentCount(Number(format));
  const bytesPerComponent = readTypeBytes(Number(type));

  if (componentCount === undefined || bytesPerComponent === undefined) {
    return undefined;
  }

  return componentCount * bytesPerComponent;
}

function readFormatComponentCount(format: number): number | undefined {
  switch (format) {
    case 0x1906:
    case 0x1909:
    case 0x1903:
    case 0x8d94:
      return 1;
    case 0x190a:
    case 0x8227:
    case 0x8228:
      return 2;
    case 0x1907:
    case 0x8d98:
      return 3;
    case 0x1908:
    case 0x8d99:
      return 4;
    default:
      return undefined;
  }
}

function readTypeBytes(type: number): number | undefined {
  switch (type) {
    case 0x1400:
    case 0x1401:
      return 1;
    case 0x1402:
    case 0x1403:
    case 0x140b:
    case 0x8033:
    case 0x8034:
    case 0x8363:
    case 0x8c3a:
      return 2;
    case 0x1404:
    case 0x1405:
    case 0x1406:
    case 0x8035:
    case 0x8c3b:
    case 0x8c3c:
      return 4;
    default:
      return undefined;
  }
}

function readBytesPerElement(buffer: ArrayBufferView): number {
  const bytesPerElement = (buffer as unknown as { BYTES_PER_ELEMENT?: unknown }).BYTES_PER_ELEMENT;

  return typeof bytesPerElement === "number"
    ? bytesPerElement
    : 1;
}

function toDOMString(value: unknown): string {
  return `${value}`;
}

function queueWebGLError(context: object, error: number): void {
  if (!protectedContexts.has(context)) {
    return;
  }

  const errors = pendingErrors.get(context);
  if (errors) {
    errors.push(error);
    return;
  }

  pendingErrors.set(context, [error]);
}

function shiftQueuedError(context: object): number | undefined {
  const errors = pendingErrors.get(context);
  if (!errors?.length) {
    return undefined;
  }

  const error = errors.shift();
  if (errors.length === 0) {
    pendingErrors.delete(context);
  }

  return error;
}

function markSurfaceGuardMethod<T extends Function>(method: T): T {
  protectedWebGLMethods.add(method);
  return method;
}

function isSurfaceGuardMethod(method: Function): boolean {
  return protectedWebGLMethods.has(method);
}
