export interface CanvasGuardInput {
  width: number;
  height: number;
  visible: boolean;
}

const MIN_USER_FACING_WIDTH = 300;
const MIN_USER_FACING_HEIGHT = 150;
const MIN_USER_FACING_AREA = MIN_USER_FACING_WIDTH * MIN_USER_FACING_HEIGHT;

export function isFingerprintLikeCanvas(input: CanvasGuardInput): boolean {
  if (!input.visible) {
    return true;
  }

  if (input.width <= 0 || input.height <= 0) {
    return true;
  }

  return input.width * input.height < MIN_USER_FACING_AREA;
}
