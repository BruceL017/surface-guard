import { installCanvasProtection } from "../protection/canvas";
import { installWebGLProtection } from "../protection/webgl";

type ProtectionInstaller = () => void;

const installMarker = "__surfaceGuardMainWorldInstalled__";
const installers: ProtectionInstaller[] = [];
const completedInstallers = new WeakSet<ProtectionInstaller>();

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

  Object.defineProperty(globalThis, installMarker, {
    configurable: false,
    enumerable: false,
    writable: false,
    value: true
  });

  installCanvasProtection();
  installWebGLProtection();

  for (const installer of installers) {
    runInstaller(installer);
  }
}

function isMainWorldInstalled(): boolean {
  return Boolean((globalThis as Record<string, unknown>)[installMarker]);
}

function runInstaller(installer: ProtectionInstaller): void {
  if (completedInstallers.has(installer)) {
    return;
  }

  completedInstallers.add(installer);
  installer();
}

installMainWorldProtections();
