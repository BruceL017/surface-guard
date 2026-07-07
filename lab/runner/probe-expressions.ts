export function probeExpression(probe: string): string {
  const expression = probeExpressions[probe];
  if (!expression) {
    throw new Error(`Unknown lab probe: ${probe}`);
  }
  return `(${expression})()`;
}

const canvasSetup = `
  const canvas = document.createElement("canvas");
  canvas.width = 64;
  canvas.height = 32;
  canvas.hidden = true;
  document.documentElement.appendChild(canvas);
  const context = canvas.getContext("2d", { willReadFrequently: true });
  context.clearRect(0, 0, canvas.width, canvas.height);
  context.fillStyle = "#f60";
  context.fillRect(0, 0, 16, 16);
  context.fillStyle = "#069";
  context.font = "11px serif";
  context.fillText("FG canvas probe", 2, 20);
  context.globalCompositeOperation = "multiply";
  context.fillStyle = "rgba(80, 180, 120, 0.75)";
  context.fillRect(8, 8, 40, 12);
  context.globalCompositeOperation = "source-over";
`;

const probeExpressions: Record<string, string> = {
  "canvas.getImageData.small": `() => {
    ${canvasSetup}
    try {
      return { supported: true, value: Array.from(context.getImageData(0, 0, 64, 32).data) };
    } finally {
      canvas.remove();
    }
  }`,
  "canvas.toDataURL.small": `() => {
    ${canvasSetup}
    try {
      return { supported: true, value: canvas.toDataURL("image/png") };
    } finally {
      canvas.remove();
    }
  }`,
  "webgl.debugRendererInfo": `() => {
    const canvas = document.createElement("canvas");
    canvas.width = 64;
    canvas.height = 32;
    canvas.hidden = true;
    document.documentElement.appendChild(canvas);
    try {
      const gl = canvas.getContext("webgl") || canvas.getContext("experimental-webgl");
      if (!gl) {
        return { supported: false, value: "webgl-unavailable" };
      }
      const extension = gl.getExtension("WEBGL_debug_renderer_info");
      if (!extension) {
        return { supported: true, value: { hasDebugRendererInfo: false } };
      }
      return {
        supported: true,
        value: {
          hasDebugRendererInfo: true,
          vendor: gl.getParameter(extension.UNMASKED_VENDOR_WEBGL),
          renderer: gl.getParameter(extension.UNMASKED_RENDERER_WEBGL)
        }
      };
    } finally {
      canvas.remove();
    }
  }`,
  "webgl.readPixels.small": `() => {
    const canvas = document.createElement("canvas");
    canvas.width = 64;
    canvas.height = 32;
    canvas.hidden = true;
    document.documentElement.appendChild(canvas);
    try {
      const gl = canvas.getContext("webgl") || canvas.getContext("experimental-webgl");
      if (!gl) {
        return { supported: false, value: "webgl-unavailable" };
      }
      const pixels = new Uint8Array(64 * 32 * 4);
      gl.clearColor(0.2, 0.4, 0.6, 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.readPixels(0, 0, 64, 32, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      return { supported: true, value: Array.from(pixels) };
    } finally {
      canvas.remove();
    }
  }`
};

export const mainWorldProtectionFixture = `(() => {
  if (globalThis.__fgLabMainFixtureInstalled) {
    return;
  }
  Object.defineProperty(globalThis, "__fgLabMainFixtureInstalled", { value: true });

  const canvasToDataURL = HTMLCanvasElement.prototype.toDataURL;
  HTMLCanvasElement.prototype.toDataURL = function toDataURL(type, quality) {
    if (this.width <= 128 && this.height <= 128) {
      return "data:image/png;base64,fg-low-entropy-canvas";
    }
    return canvasToDataURL.call(this, type, quality);
  };

  const canvasGetImageData = CanvasRenderingContext2D.prototype.getImageData;
  CanvasRenderingContext2D.prototype.getImageData = function getImageData(sx, sy, sw, sh, settings) {
    const imageData = canvasGetImageData.call(this, sx, sy, sw, sh, settings);
    if (sw <= 128 && sh <= 128) {
      imageData.data.fill(0);
    }
    return imageData;
  };

  const webglGetExtension = WebGLRenderingContext.prototype.getExtension;
  WebGLRenderingContext.prototype.getExtension = function getExtension(name) {
    if (name === "WEBGL_debug_renderer_info") {
      return null;
    }
    return webglGetExtension.call(this, name);
  };

  const webglReadPixels = WebGLRenderingContext.prototype.readPixels;
  WebGLRenderingContext.prototype.readPixels = function readPixels(...args) {
    webglReadPixels.apply(this, args);
    const pixels = args[6];
    if (pixels && typeof pixels.fill === "function") {
      pixels.fill(0);
    }
  };
})();`;
