import { installCanvasProtection } from "../protection/canvas";
import { installWebGLProtection } from "../protection/webgl";

const MAIN_WORLD_READY_ATTRIBUTE = "data-surface-guard-main-world";

type ProtectionInstaller = () => void;

const installers: ProtectionInstaller[] = [];
const completedInstallers = new WeakSet<ProtectionInstaller>();
let installed = false;
let workersInstalled = false;

export function registerMainWorldProtection(installer: ProtectionInstaller): void {
  installers.push(installer);

  if (isMainWorldInstalled()) {
    runInstaller(installer);
  }
}

export function installMainWorldProtections(): void {
  if (isMainWorldInstalled()) {
    return;
  }

  installed = true;

  installCanvasProtection();
  installWebGLProtection();
  installWorkerProtection();
  markMainWorldReady();

  for (const installer of installers) {
    runInstaller(installer);
  }
}

function isMainWorldInstalled(): boolean {
  return installed;
}

function runInstaller(installer: ProtectionInstaller): void {
  if (completedInstallers.has(installer)) {
    return;
  }

  completedInstallers.add(installer);
  installer();
}

function markMainWorldReady(): void {
  globalThis.document?.documentElement?.setAttribute(MAIN_WORLD_READY_ATTRIBUTE, "installed");
}

function installWorkerProtection(): void {
  if (workersInstalled || typeof Worker === "undefined" || typeof Blob === "undefined" || typeof URL === "undefined") {
    return;
  }

  workersInstalled = true;
  const NativeWorker = Worker;

  globalThis.Worker = class SurfaceGuardWorker extends NativeWorker {
    constructor(scriptURL: string | URL, options?: WorkerOptions) {
      const wrappedUrl = wrapWorkerUrl(scriptURL);
      super(wrappedUrl, options);
    }
  };
}

function wrapWorkerUrl(scriptURL: string | URL): string | URL {
  const url = String(scriptURL);
  if (!shouldWrapWorkerUrl(url)) {
    return scriptURL;
  }

  const script = `${workerProtectionBootstrap()}\nimportScripts(${JSON.stringify(url)});`;
  return URL.createObjectURL(new Blob([script], { type: "text/javascript" }));
}

function shouldWrapWorkerUrl(url: string): boolean {
  if (url.startsWith("blob:") || url.startsWith("data:")) {
    return true;
  }

  try {
    const pageLocation = globalThis.location;
    if (!pageLocation) {
      return false;
    }

    return new URL(url, pageLocation.href).origin === pageLocation.origin;
  } catch {
    return false;
  }
}

function workerProtectionBootstrap(): string {
  return `(() => {
    const zero = (value) => {
      if (value && typeof value.fill === "function") {
        value.fill(0);
      }
      return value;
    };

    const patch2D = (prototype) => {
      if (!prototype || !prototype.getImageData || prototype.__surfaceGuardWorker2D) {
        return;
      }
      Object.defineProperty(prototype, "__surfaceGuardWorker2D", { value: true });
      const nativeGetImageData = prototype.getImageData;
      prototype.getImageData = function getImageData(...args) {
        const imageData = nativeGetImageData.apply(this, args);
        zero(imageData.data);
        return imageData;
      };
    };

    const patchWebGL = (prototype) => {
      if (!prototype || !prototype.getExtension || !prototype.readPixels || prototype.__surfaceGuardWorkerWebGL) {
        return;
      }
      Object.defineProperty(prototype, "__surfaceGuardWorkerWebGL", { value: true });
      const nativeGetExtension = prototype.getExtension;
      const nativeGetSupportedExtensions = prototype.getSupportedExtensions;
      const nativeReadPixels = prototype.readPixels;
      prototype.getExtension = function getExtension(name) {
        return String(name).toLowerCase() === "webgl_debug_renderer_info" ? null : nativeGetExtension.call(this, name);
      };
      if (nativeGetSupportedExtensions) {
        prototype.getSupportedExtensions = function getSupportedExtensions() {
          const extensions = nativeGetSupportedExtensions.call(this);
          return extensions && extensions.filter((name) => String(name).toLowerCase() !== "webgl_debug_renderer_info");
        };
      }
      prototype.readPixels = function readPixels(...args) {
        if (typeof args[6] === "number") {
          return;
        }
        nativeReadPixels.apply(this, args);
        zero(args[6]);
      };
    };

    patch2D(globalThis.OffscreenCanvasRenderingContext2D && OffscreenCanvasRenderingContext2D.prototype);
    patchWebGL(globalThis.WebGLRenderingContext && WebGLRenderingContext.prototype);
    patchWebGL(globalThis.WebGL2RenderingContext && WebGL2RenderingContext.prototype);

    if (globalThis.OffscreenCanvas && OffscreenCanvas.prototype.convertToBlob) {
      const nativeConvertToBlob = OffscreenCanvas.prototype.convertToBlob;
      OffscreenCanvas.prototype.convertToBlob = function convertToBlob(options) {
        return nativeConvertToBlob.call(this, options).then((blob) => new Blob([], { type: blob.type || "image/png" }));
      };
    }
  })();`;
}

installMainWorldProtections();
