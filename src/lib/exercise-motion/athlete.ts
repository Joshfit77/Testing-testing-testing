/**
 * The athlete for the 2D demonstrations: one rigged figure (the skeleton in skeleton.ts) drawn as a realistic 2D
 * anatomical illustration. This file names the muscle regions an exercise can highlight and maps the muscle names used
 * in the exercise library onto them; the drawing itself lives in ./anatomy (painter.ts, limbs.ts, body.ts).
 *
 * The muscles an exercise trains are filled in their anatomical outlines: gold for primary movers, steel blue for
 * secondary ones (colours shared with the on-screen key, muscle-colors.ts). Only muscles are highlighted: training
 * goals such as cardiovascular fitness are not muscles and have no region here.
 */
import type { Frame } from "./types";
import { drawAnatomicalAthlete } from "./anatomy/painter";

type Ctx = CanvasRenderingContext2D;
type LayerFn = (name: string) => void;

// ---------------------------------------------------------------------------------------------------- Muscles

export type MuscleRegion =
  | "biceps"
  | "triceps"
  | "forearms"
  | "frontDelts"
  | "sideDelts"
  | "rearDelts"
  | "chest"
  | "abs"
  | "obliques"
  | "lats"
  | "upperBack"
  | "traps"
  | "lowerBack"
  | "glutes"
  | "quads"
  | "hamstrings"
  | "adductors"
  | "hipFlexors"
  | "calves"
  | "shins"
  | "neck";

/** How strongly each region glows, 0..1 (primary muscles 1, secondary about 0.45). */
export type Highlight = Partial<Record<MuscleRegion, number>>;

const ALIASES: Record<string, MuscleRegion[]> = {
  biceps: ["biceps"],
  brachialis: ["biceps"],
  triceps: ["triceps"],
  "triceps (long head)": ["triceps"],
  forearms: ["forearms"],
  grip: ["forearms"],
  shoulders: ["frontDelts", "sideDelts", "rearDelts"],
  "front delts": ["frontDelts"],
  "front deltoids": ["frontDelts"],
  "side delts": ["sideDelts"],
  "side deltoids": ["sideDelts"],
  "rear delts": ["rearDelts"],
  "rear deltoids": ["rearDelts"],
  "rotator cuff": ["rearDelts"],
  "teres major": ["lats"],
  chest: ["chest"],
  "upper chest": ["chest"],
  serratus: ["obliques"],
  core: ["abs", "obliques"],
  abs: ["abs"],
  abdominals: ["abs"],
  obliques: ["obliques"],
  lats: ["lats"],
  "upper back": ["upperBack", "traps"],
  rhomboids: ["upperBack"],
  "middle traps": ["upperBack"],
  traps: ["traps"],
  "upper traps": ["traps"],
  "thoracic spine": ["upperBack"],
  "spinal erectors": ["lowerBack"],
  "lower back": ["lowerBack"],
  spine: ["lowerBack"],
  glutes: ["glutes"],
  hips: ["glutes", "hipFlexors"],
  "hip flexors": ["hipFlexors"],
  "hip rotators": ["glutes"],
  quadriceps: ["quads"],
  hamstrings: ["hamstrings"],
  adductors: ["adductors"],
  legs: ["quads", "hamstrings", "calves"],
  calves: ["calves"],
  "calves (soleus)": ["calves"],
  "calves (gastrocnemius)": ["calves"],
  ankles: ["calves", "shins"],
  "foot and ankle stabilizers": ["calves", "shins"],
  "foot stabilizers": ["calves", "shins"],
  neck: ["neck"],
  "full body": ["quads", "glutes", "abs", "upperBack", "lats", "frontDelts"],
};

/** The glow for an exercise's primary and secondary muscles (names as in src/data/exercises.ts). */
export function highlightFor(primary: readonly string[] = [], secondary: readonly string[] = []): Highlight {
  const out: Highlight = {};
  const put = (names: readonly string[], k: number) => {
    for (const name of names) for (const r of ALIASES[name.trim().toLowerCase()] ?? []) out[r] = Math.max(out[r] ?? 0, k);
  };
  put(secondary, 0.42);
  put(primary, 1);
  return out;
}

/** Draw the athlete for one frame; `layer` draws the equipment that sits at each depth. */
export function drawAthlete(ctx: Ctx, f: Frame, layer: LayerFn, hl: Highlight = {}) {
  drawAnatomicalAthlete(ctx, f, layer, hl);
}
