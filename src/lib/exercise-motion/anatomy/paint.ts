/**
 * How the anatomical athlete is painted. Every body part is a crisp silhouette with a dark contour. Inside it:
 *  1. the muscles, each drawn in its own anatomical outline: a faint lighter belly and a fine border on resting muscles,
 *     gold on an exercise's primary movers and steel blue on its secondary muscles (colours shared with the key);
 *  2. form: one smooth tone across the part, from its side facing the light to its side turned away, so limbs read as
 *     round and the worked muscles are shaded like the skin around them;
 *  3. a soft darkening along the contour where the surface turns away from the viewer.
 * No blur, no gloss, no images: paths and linear tones only, so the figure is sharp at any pixel density.
 */
import type { Vec } from "../types";
import { PRIMARY_RGB, SECONDARY_RGB } from "../muscle-colors";
import { at, blob, clamp, dot, inset, smooth, type Seg, type Surface } from "./geometry";

export type Ctx = CanvasRenderingContext2D;
export type LayerFn = (name: string) => void;

export interface Tone {
  /** Base colour of the material. */
  base: string;
  /** The light and shadow laid over it (rgb triplets) and how strong each gets. */
  light: string;
  lightA: number;
  shade: string;
  shadeA: number;
  /** Fine lines on it (muscle borders, folds): colour and overall strength. */
  ink: string;
  inkA: number;
  /** How bright a worked muscle's colour is on this part (the far side of the body is dimmer). */
  glow: number;
}

export const SKIN_NEAR: Tone = { base: "#c08d6c", light: "255,224,190", lightA: 0.3, shade: "40,16,10", shadeA: 0.5, ink: "66,30,18", inkA: 1, glow: 1 };
export const SKIN_FAR: Tone = { base: "#7c5843", light: "255,224,190", lightA: 0.12, shade: "22,9,6", shadeA: 0.45, ink: "36,16,10", inkA: 0.8, glow: 0.62 };
export const CLOTH_NEAR: Tone = { base: "#222226", light: "170,172,190", lightA: 0.2, shade: "0,0,0", shadeA: 0.5, ink: "0,0,0", inkA: 1, glow: 0.62 };
export const CLOTH_FAR: Tone = { base: "#151518", light: "170,172,190", lightA: 0.08, shade: "0,0,0", shadeA: 0.45, ink: "0,0,0", inkA: 0.8, glow: 0.4 };
export const SHOE_NEAR: Tone = { base: "#2b2b31", light: "190,192,205", lightA: 0.22, shade: "0,0,0", shadeA: 0.5, ink: "0,0,0", inkA: 1, glow: 0 };
export const SHOE_FAR: Tone = { base: "#1a1a1e", light: "190,192,205", lightA: 0.1, shade: "0,0,0", shadeA: 0.45, ink: "0,0,0", inkA: 0.8, glow: 0 };
export const HAIR: Tone = { base: "#1d1611", light: "150,118,88", lightA: 0.3, shade: "0,0,0", shadeA: 0.4, ink: "0,0,0", inkA: 1, glow: 0 };

/** The key light: from the front and above, in world space (mirrored scenes mirror it with the canvas). */
const LIGHT: Vec = [0.55, 0.835];
/** How much a surface facing `n` faces the key light, -1..1. Continuous in `n`. */
export const facing = (n: Vec) => clamp(dot(n, LIGHT), -1, 1);

// ---------------------------------------------------------------------------------------------------- Worked muscles

/** A worked muscle's colour: its strength and its tier (primary gold, secondary steel blue). */
export interface Glow {
  k: number;
  secondary: boolean;
}
/** Below this a region counts as secondary (highlightFor gives primary muscles 1 and secondary ones 0.42). */
const PRIMARY_MIN = 0.7;
export function glowOf(v: number | undefined): Glow | null {
  const x = v ?? 0;
  return x > 0 ? { k: x, secondary: x < PRIMARY_MIN } : null;
}

const PRIMARY_EDGE = "120,78,18";
const SECONDARY_EDGE = "34,66,104";
const PRIMARY_LIGHT = "255,232,160";
const SECONDARY_LIGHT = "206,230,250";

interface MuscleOpts {
  /** Strength of the border line on the resting muscle, 0..1. */
  line?: number;
  /** Strength of the lighter belly on the resting muscle, 0..1. */
  belly?: number;
  /** Scales the worked colour (a muscle seen through cloth is dimmer). */
  dim?: number;
}

/** One muscle, in its anatomical outline on a body part's surface. Call inside the part's clip. */
export function muscle(ctx: Ctx, S: Surface, pts: readonly (readonly [number, number])[], tone: Tone, glow: Glow | null, o: MuscleOpts = {}) {
  muscleW(ctx, pts.map(([t, v]) => S(t, v)), tone, glow, o);
}

/** The same, from the points on its border in world coordinates. */
export function muscleW(ctx: Ctx, w: readonly Vec[], tone: Tone, glow: Glow | null, o: MuscleOpts = {}) {
  const dim = (o.dim ?? 1) * tone.glow;
  ctx.lineJoin = "round";
  if (glow && dim > 0) {
    // A worked muscle: its colour, a lighter belly inside it, and a crisp darker border.
    const path = blob(w);
    const ambient = ctx.globalAlpha;
    ctx.globalAlpha = ambient * (glow.secondary ? 0.8 : 0.95) * dim;
    ctx.fillStyle = `rgb(${glow.secondary ? SECONDARY_RGB : PRIMARY_RGB})`;
    ctx.fill(path);
    ctx.globalAlpha = ambient;
    if (dim >= 1) {
      ctx.fillStyle = `rgba(${glow.secondary ? SECONDARY_LIGHT : PRIMARY_LIGHT},0.2)`;
      ctx.fill(blob(inset(w, 0.66)));
    }
    ctx.strokeStyle = `rgba(${glow.secondary ? SECONDARY_EDGE : PRIMARY_EDGE},${0.85 * Math.min(1, dim + 0.2)})`;
    ctx.lineWidth = 0.34;
    ctx.stroke(path);
    return;
  }
  // A resting muscle: a faint lighter belly in two steps, and a hairline along its border.
  const belly = (o.belly ?? 0.1) * tone.lightA * 2.2;
  const ln = (o.line ?? 0.11) * tone.inkA;
  if (belly <= 0.004 && ln <= 0.01) return;
  const path = blob(w);
  if (belly > 0.004) {
    ctx.fillStyle = `rgba(${tone.light},${belly})`;
    ctx.fill(path);
    ctx.fill(blob(inset(w, 0.6)));
  }
  if (ln > 0.01) {
    ctx.strokeStyle = `rgba(${tone.ink},${ln})`;
    ctx.lineWidth = 0.28;
    ctx.stroke(path);
  }
}

// ---------------------------------------------------------------------------------------------------- Form and line

/**
 * Form: light on the side of the segment that faces the key light, shadow on the side turned away, as one smooth tone
 * across the part (`wf` / `wb`: its half-widths toward the front and the back), plus a darkening at both edges where the
 * surface turns away from the viewer (`turn`). The light and shadow fade to nothing as the light comes to run along the
 * segment, so they change side while invisible and never jump.
 */
export function form(ctx: Ctx, area: Path2D, s: Seg, wf: number, wb: number, tone: Tone, strength = 1, turn = 1) {
  const f = facing(s.n);
  const a = Math.min(1, Math.abs(f) * 1.5) * strength;
  const e = 0.2 * turn;
  if (a < 0.02 && e < 0.02) return;
  const p0 = at(s, 0.5, f > 0 ? wf : -wb);
  const p1 = at(s, 0.5, f > 0 ? -wb : wf);
  const g = ctx.createLinearGradient(p0[0], p0[1], p1[0], p1[1]);
  g.addColorStop(0, `rgba(${tone.shade},${e})`);
  g.addColorStop(0.12, `rgba(${tone.light},${tone.lightA * a})`);
  g.addColorStop(0.4, `rgba(${tone.light},0)`);
  g.addColorStop(0.54, `rgba(${tone.shade},0)`);
  g.addColorStop(0.9, `rgba(${tone.shade},${tone.shadeA * a * 0.8 + e * 0.4})`);
  g.addColorStop(1, `rgba(${tone.shade},${Math.min(1, tone.shadeA * a + e * 1.3)})`);
  ctx.fillStyle = g;
  ctx.fill(area);
}

/** The part's own colour laid back over a round area, fading out: removes shading where two parts run into each other. */
export function blend(ctx: Ctx, area: Path2D, c: Vec, r: number, tone: Tone) {
  const g = ctx.createRadialGradient(c[0], c[1], r * 0.35, c[0], c[1], r);
  const rgb = hexRgb(tone.base);
  g.addColorStop(0, `rgba(${rgb},1)`);
  g.addColorStop(1, `rgba(${rgb},0)`);
  ctx.fillStyle = g;
  ctx.fill(area);
}
const hexRgb = (hex: string) => `${parseInt(hex.slice(1, 3), 16)},${parseInt(hex.slice(3, 5), 16)},${parseInt(hex.slice(5, 7), 16)}`;

/** A fine line through the points (a muscle border, a fold, a tendon). World coordinates. */
export function ink(ctx: Ctx, ps: readonly Vec[], tone: Tone, alpha: number, w = 0.3) {
  const a = alpha * tone.inkA;
  if (a <= 0.01 || ps.length < 2) return;
  ctx.beginPath();
  ctx.moveTo(ps[0]![0], ps[0]![1]);
  if (ps.length === 2) ctx.lineTo(ps[1]![0], ps[1]![1]);
  for (let i = 1; i < ps.length - 1; i++) {
    const c = ps[i]!;
    const nx = ps[i + 1]!;
    const m: Vec = i === ps.length - 2 ? nx : [(c[0] + nx[0]) / 2, (c[1] + nx[1]) / 2];
    ctx.quadraticCurveTo(c[0], c[1], m[0], m[1]);
  }
  ctx.strokeStyle = `rgba(${tone.ink},${Math.min(1, a)})`;
  ctx.lineWidth = w;
  ctx.lineCap = "round";
  ctx.stroke();
}

/** The same, with its points on a body part's surface. */
export function inkS(ctx: Ctx, S: Surface, pts: readonly (readonly [number, number])[], tone: Tone, alpha: number, w = 0.3) {
  ink(ctx, pts.map(([t, v]) => S(t, v)), tone, alpha, w);
}

/** A flat shape (a shadow under the jaw, a light on the kneecap). World coordinates; call inside a clip. */
export function patch(ctx: Ctx, pts: readonly Vec[], rgb: string, alpha: number) {
  if (alpha <= 0.01) return;
  ctx.fillStyle = `rgba(${rgb},${Math.min(1, alpha)})`;
  ctx.fill(smooth(pts));
}

// ---------------------------------------------------------------------------------------------------- Body parts

/** One body part: a silhouette of one material, painted in one or more regions (a limb: one per bone). */
export interface Group {
  outline: Path2D;
  tone: Tone;
  regions: { clip?: Path2D; paint: () => void }[];
  /** Strength of the dark contour around the silhouette (0: none). */
  contour?: number;
  /** No contour within this circle (where a limb joins the body, e.g. over the shoulder). */
  contourSkip?: [Vec, number];
  /** Strength of a darkening along the contour inside the silhouette. Only for a silhouette made of one outline. */
  turn?: number;
}
export type Item = Group | { layer: string };

/** Paint the body parts back to front; `layer` draws the equipment that sits at each depth. */
export function paintItems(ctx: Ctx, items: readonly Item[], layer: LayerFn) {
  for (const it of items) {
    if (!("outline" in it)) {
      layer(it.layer);
      continue;
    }
    const contour = it.contour ?? 1;
    if (contour > 0) {
      // Stroked first and then covered by the fill, so only its outer half shows: one crisp line around the silhouette.
      ctx.save();
      if (it.contourSkip) {
        const [c, r] = it.contourSkip;
        const hole = new Path2D();
        hole.rect(c[0] - 1e4, c[1] - 1e4, 2e4, 2e4);
        hole.arc(c[0], c[1], r, 0, Math.PI * 2);
        ctx.clip(hole, "evenodd");
      }
      ctx.strokeStyle = `rgba(12,7,5,${Math.min(1, contour)})`;
      ctx.lineWidth = 1.0;
      ctx.lineJoin = "round";
      ctx.stroke(it.outline);
      ctx.restore();
    }
    ctx.fillStyle = it.tone.base;
    ctx.fill(it.outline);
    const turn = it.turn ?? 0;
    if (it.regions.length === 0 && turn <= 0) continue;
    // Everything painted on the part stays inside its silhouette. The silhouette is set as the clip once for the whole
    // part, not once per region: building a clip from a curved outline is the most expensive step of a frame when the
    // picture is drawn on the processor, and the result is the same.
    ctx.save();
    ctx.clip(it.outline);
    for (const r of it.regions) {
      ctx.save();
      if (r.clip) ctx.clip(r.clip);
      r.paint();
      ctx.restore();
    }
    if (turn > 0) {
      ctx.lineJoin = "round";
      ctx.strokeStyle = `rgba(${it.tone.shade},${0.1 * turn})`;
      ctx.lineWidth = 5.2;
      ctx.stroke(it.outline);
      ctx.strokeStyle = `rgba(${it.tone.shade},${0.16 * turn})`;
      ctx.lineWidth = 2.2;
      ctx.stroke(it.outline);
    }
    ctx.restore();
  }
}
