export const WEBGL_DEBUG_RENDERER_INFO_EXTENSION = "WEBGL_debug_renderer_info";
export const UNMASKED_VENDOR_WEBGL = 0x9245;
export const UNMASKED_RENDERER_WEBGL = 0x9246;

const scalarBaselines = new Map<number, number>([
  [0x0d33, 4096],
  [0x851c, 4096],
  [0x84e8, 4096],
  [0x8073, 256],
  [0x88ff, 256],
  [0x8d57, 4],
  [0x8869, 8],
  [0x8872, 8],
  [0x8b4c, 8],
  [0x8b4d, 16],
  [0x8dfb, 128],
  [0x8dfc, 8],
  [0x8dfd, 64]
]);

const rangeBaselines = new Map<number, readonly [number, number]>([
  [0x846d, [1, 64]],
  [0x846e, [1, 1]],
  [0x0d3a, [4096, 4096]]
]);

export function isWebGLDebugRendererParameter(parameter: number): boolean {
  return parameter === UNMASKED_VENDOR_WEBGL || parameter === UNMASKED_RENDERER_WEBGL;
}

export function normalizeWebGLParameter(parameter: number, nativeValue: unknown): unknown {
  const scalarBaseline = scalarBaselines.get(parameter);
  if (scalarBaseline !== undefined) {
    return normalizeScalar(nativeValue, scalarBaseline);
  }

  const rangeBaseline = rangeBaselines.get(parameter);
  if (rangeBaseline) {
    return normalizeRange(nativeValue, rangeBaseline);
  }

  return nativeValue;
}

function normalizeScalar(nativeValue: unknown, baseline: number): number {
  if (typeof nativeValue !== "number") {
    return baseline;
  }

  return Math.min(nativeValue, baseline);
}

function normalizeRange(nativeValue: unknown, baseline: readonly [number, number]): unknown {
  const normalized = baseline.map((value, index) => {
    const nativeNumber = readArrayNumber(nativeValue, index);
    return nativeNumber === undefined ? value : Math.min(nativeNumber, value);
  });

  if (nativeValue instanceof Float32Array) {
    return new Float32Array(normalized);
  }

  if (nativeValue instanceof Uint32Array) {
    return new Uint32Array(normalized);
  }

  if (nativeValue instanceof Int32Array) {
    return new Int32Array(normalized);
  }

  if (Array.isArray(nativeValue)) {
    return normalized;
  }

  return new Int32Array(normalized);
}

function readArrayNumber(value: unknown, index: number): number | undefined {
  if (!isArrayLikeNumberValue(value)) {
    return undefined;
  }

  const item = value[index];
  return typeof item === "number" ? item : undefined;
}

function isArrayLikeNumberValue(value: unknown): value is ArrayLike<unknown> {
  return Array.isArray(value) || ArrayBuffer.isView(value);
}
