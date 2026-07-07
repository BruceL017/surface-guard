import type { ProbeDefinition } from "./types";

export const canvasProbes: ProbeDefinition[] = [
  {
    surface: "canvas",
    probe: "canvas.getImageData.small",
    pagePath: "/canvas.html",
    expectedChanged: true
  },
  {
    surface: "canvas",
    probe: "canvas.toDataURL.small",
    pagePath: "/canvas.html",
    expectedChanged: true
  }
];
