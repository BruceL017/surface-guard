import { installCanvasProtection } from "../protection/canvas";
import { installWebGLProtection } from "../protection/webgl";

type ProtectionInstaller = () => void;

const installers: ProtectionInstaller[] = [];
const completedInstallers = new WeakSet<ProtectionInstaller>();
let installed = false;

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

installMainWorldProtections();
