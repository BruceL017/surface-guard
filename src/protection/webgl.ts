import { isFingerprintLikeCanvas } from "./guards";
import { isWebGLDebugRendererParameter, normalizeWebGLParameter } from "./webgl-baseline";

interface WebGLState {
  installed: boolean;
  getContext?: typeof HTMLCanvasElement.prototype.getContext;
}

interface ProtectedWebGLContext {
  canvas: HTMLCanvasElement | OffscreenCanvas;
  getExtension(name: string): unknown;
  getParameter(parameter: number): unknown;
  readPixels(...args: unknown[]): void;
}

interface FillableArrayBufferView extends ArrayBufferView {
  fill(value: number): void;
}

const state: WebGLState = {
  installed: false
};

const protectedContexts = new WeakSet<object>();
const webglContextIds = new Set(["webgl", "experimental-webgl", "webgl2"]);

export function installWebGLProtection(): void {
  if (state.installed) {
    return;
  }

  state.installed = true;

  if (typeof HTMLCanvasElement === "undefined") {
    return;
  }

  state.getContext = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext =
    protectedGetContext as typeof HTMLCanvasElement.prototype.getContext;
}

function protectedGetContext(
  this: HTMLCanvasElement,
  contextId: string,
  ...args: unknown[]
): RenderingContext | null {
  const context = state.getContext!.call(this, contextId, ...args);

  if (context && webglContextIds.has(contextId.toLowerCase())) {
    protectWebGLContext(context);
  }

  return context;
}

function protectWebGLContext(context: RenderingContext): void {
  if (protectedContexts.has(context)) {
    return;
  }

  const webglContext = context as unknown as ProtectedWebGLContext;
  const nativeGetExtension = webglContext.getExtension;
  const nativeGetParameter = webglContext.getParameter;
  const nativeReadPixels = webglContext.readPixels;

  webglContext.getExtension = function getExtension(name: string): unknown {
    if (name === "WEBGL_debug_renderer_info") {
      return null;
    }

    return nativeGetExtension.call(this, name);
  };

  webglContext.getParameter = function getParameter(parameter: number): unknown {
    if (isWebGLDebugRendererParameter(parameter)) {
      return null;
    }

    return normalizeWebGLParameter(parameter, nativeGetParameter.call(this, parameter));
  };

  webglContext.readPixels = function readPixels(...args: unknown[]): void {
    const pixelBuffer = findPixelBuffer(args);

    if (pixelBuffer && isProtectedCanvas(this.canvas)) {
      writeLowEntropyPixels(pixelBuffer);
      return;
    }

    nativeReadPixels.apply(this, args);
  };

  protectedContexts.add(context);
}

function findPixelBuffer(args: unknown[]): ArrayBufferView | undefined {
  const candidate = args[6];
  return candidate && ArrayBuffer.isView(candidate) ? candidate : undefined;
}

function writeLowEntropyPixels(buffer: ArrayBufferView): void {
  if (isFillableArrayBufferView(buffer)) {
    buffer.fill(0);
    return;
  }

  new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength).fill(0);
}

function isFillableArrayBufferView(value: ArrayBufferView): value is FillableArrayBufferView {
  return typeof (value as { fill?: unknown }).fill === "function";
}

function isProtectedCanvas(canvas: HTMLCanvasElement | OffscreenCanvas): boolean {
  if (typeof OffscreenCanvas !== "undefined" && canvas instanceof OffscreenCanvas) {
    return isFingerprintLikeCanvas({ width: canvas.width, height: canvas.height, visible: false });
  }

  return isFingerprintLikeCanvas({
    width: canvas.width,
    height: canvas.height,
    visible: isVisibleCanvas(canvas as HTMLCanvasElement)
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
