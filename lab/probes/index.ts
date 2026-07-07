import { canvasProbes } from "./canvas.ts";
import type { ProbeDefinition } from "./types";
import { webglProbes } from "./webgl.ts";

export const labProbes: ProbeDefinition[] = [...canvasProbes, ...webglProbes];
