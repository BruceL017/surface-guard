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

    if (isWebGLDebugRendererExtension(normalizedName)) {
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

      return extensions.filter((extensionName) => !isWebGLDebugRendererExtension(extensionName));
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
    writeLowEntropyPixels(destination);
    return;
  }
}

function writeLowEntropyPixels(buffer: ArrayBufferView): void {
  if (isFillableArrayBufferView(buffer)) {
    buffer.fill(0);
    return;
  }

  const bytes = new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength);
  bytes.fill(0);
}

function isFillableArrayBufferView(value: ArrayBufferView): value is FillableArrayBufferView {
  return typeof (value as { fill?: unknown }).fill === "function";
}

function isWebGLContextId(contextId: unknown): boolean {
  return typeof contextId === "string" && webglContextIds.has(contextId.toLowerCase());
}

function toDOMString(value: unknown): string {
  return `${value}`;
}

function isWebGLDebugRendererExtension(name: string): boolean {
  return name.toLowerCase() === WEBGL_DEBUG_RENDERER_INFO_EXTENSION.toLowerCase();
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
