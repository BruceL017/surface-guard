const MAIN_WORLD_HEALTH_MESSAGE_TYPE = "surfaceGuard.mainWorldHealth";
const MAIN_WORLD_READY_ATTRIBUTE = "data-surface-guard-main-world";

declare const chrome: {
  runtime?: {
    sendMessage?(message: unknown): void;
  };
} | undefined;

const HEALTH_CHECK_DELAY_MS = 0;

queueHealthCheck();

function queueHealthCheck(): void {
  setTimeout(() => {
    chrome?.runtime?.sendMessage?.({
      type: MAIN_WORLD_HEALTH_MESSAGE_TYPE,
      ok: document.documentElement?.getAttribute(MAIN_WORLD_READY_ATTRIBUTE) === "installed",
      origin: location.origin,
    });
  }, HEALTH_CHECK_DELAY_MS);
}
