import type { ProbeDefinition } from "./types";

export const webglProbes: ProbeDefinition[] = [
  {
    surface: "webgl",
    probe: "webgl.debugRendererInfo",
    pagePath: "/webgl.html",
    expectedChanged: true
  },
  {
    surface: "webgl",
    probe: "webgl.readPixels.small",
    pagePath: "/webgl.html",
    expectedChanged: true
  }
];
