export interface CanvasGuardInput {
  width: number;
  height: number;
  visible: boolean;
  offViewport?: boolean;
}

const MIN_FINGERPRINT_AREA = 16_384;
const MIN_EXPORT_BUFFER_WIDTH = 256;
const MIN_EXPORT_BUFFER_HEIGHT = 256;
const MIN_EXPORT_BUFFER_AREA = MIN_EXPORT_BUFFER_WIDTH * MIN_EXPORT_BUFFER_HEIGHT;

export function isFingerprintLikeCanvas(input: CanvasGuardInput): boolean {
  if (input.width <= 0 || input.height <= 0) {
    return true;
  }

  if (input.offViewport) {
    return true;
  }

  const area = input.width * input.height;

  if (!input.visible) {
    return true;
  }

  return area <= MIN_FINGERPRINT_AREA || isLikelyExportBuffer(input.width, input.height, area);
}

function isLikelyExportBuffer(width: number, height: number, area: number): boolean {
  return width >= MIN_EXPORT_BUFFER_WIDTH && height >= MIN_EXPORT_BUFFER_HEIGHT && area >= MIN_EXPORT_BUFFER_AREA;
}
