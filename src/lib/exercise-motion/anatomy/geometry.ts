/**
 * Geometry for the anatomical athlete: bones as segments, body parts as silhouettes built from width profiles, and
 * "surfaces" that place a point on a body part from two numbers (how far along it, how far across it). Muscles are
 * authored on those surfaces, so they stay inside the body and move with it in every pose.
 */
import type { Vec } from "../types";

export interface Seg {
  a: Vec;
  b: Vec;
  /** Unit direction a → b. */
  d: Vec;
  /** "Front" normal: counter-clockwise of the direction (the front of a limb hanging down in the side view). */
  n: Vec;
  L: number;
}

export function seg(a: Vec, b: Vec): Seg {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const L = Math.hypot(dx, dy) || 0.001;
  const d: Vec = [dx / L, dy / L];
  return { a, b, d, n: [-d[1], d[0]], L };
}

/** A point along a segment: fraction `t` of its length, `off` cm toward its front normal. */
export function at(s: Seg, t: number, off: number): Vec {
  return [s.a[0] + s.d[0] * s.L * t + s.n[0] * off, s.a[1] + s.d[1] * s.L * t + s.n[1] * off];
}

export const mid = (p: Vec, q: Vec): Vec => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
export const dot = (p: Vec, q: Vec) => p[0] * q[0] + p[1] * q[1];
export const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
export const lerp = (a: number, b: number, k: number) => a + (b - a) * k;

/** A smooth closed outline: each point is a control point and the curve runs through the midpoints between them. */
export function smoothInto(p: Path2D, pts: readonly Vec[]) {
  const n = pts.length;
  const m0 = mid(pts[n - 1]!, pts[0]!);
  p.moveTo(m0[0], m0[1]);
  for (let i = 0; i < n; i++) {
    const c = pts[i]!;
    const m = mid(c, pts[(i + 1) % n]!);
    p.quadraticCurveTo(c[0], c[1], m[0], m[1]);
  }
  p.closePath();
}

export function smooth(pts: readonly Vec[]): Path2D {
  const p = new Path2D();
  smoothInto(p, pts);
  return p;
}

/**
 * A closed curve that passes through every point (a Catmull-Rom spline): muscles are authored by the points on their
 * borders, so the shape drawn is the shape written down.
 */
export function blob(pts: readonly Vec[], tension = 0.85): Path2D {
  const p = new Path2D();
  const n = pts.length;
  const k = tension / 6;
  p.moveTo(pts[0]![0], pts[0]![1]);
  for (let i = 0; i < n; i++) {
    const p0 = pts[(i - 1 + n) % n]!;
    const p1 = pts[i]!;
    const p2 = pts[(i + 1) % n]!;
    const p3 = pts[(i + 2) % n]!;
    p.bezierCurveTo(p1[0] + (p2[0] - p0[0]) * k, p1[1] + (p2[1] - p0[1]) * k, p2[0] - (p3[0] - p1[0]) * k, p2[1] - (p3[1] - p1[1]) * k, p2[0], p2[1]);
  }
  p.closePath();
  return p;
}

/** The same outline drawn smaller about its centre: the belly of a muscle inside its border. */
export function inset(pts: readonly Vec[], scale: number): Vec[] {
  let cx = 0;
  let cy = 0;
  for (const q of pts) {
    cx += q[0];
    cy += q[1];
  }
  cx /= pts.length;
  cy /= pts.length;
  return pts.map((q): Vec => [cx + (q[0] - cx) * scale, cy + (q[1] - cy) * scale]);
}

/** Twice the signed area of a polygon (its sign is the direction the points run in). */
function area2(pts: readonly Vec[]): number {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i]!;
    const q = pts[(i + 1) % pts.length]!;
    a += p[0] * q[1] - q[0] * p[1];
  }
  return a;
}

/**
 * One silhouette from several outlines. Each is wound the same way before it is added, so that under the nonzero
 * fill rule overlapping outlines always merge (two outlines wound in opposite directions would cut a hole where they
 * overlap: a mirrored limb's hand, a joint's disc).
 */
export function union(...outlines: (readonly Vec[])[]): Path2D {
  const p = new Path2D();
  for (const o of outlines) smoothInto(p, area2(o) < 0 ? [...o].reverse() : o);
  return p;
}

/** Half-widths along a body part, in cm: [fraction along it, toward the front, toward the back]. */
export type Profile = readonly (readonly [number, number, number])[];

export const flipProfile = (p: Profile): Profile => p.map(([t, f, b]) => [t, b, f] as const);

/** The part's half-widths at `t` (straight-line interpolation between the profile's stations). */
export function widthsAt(prof: Profile, t: number): [number, number] {
  const first = prof[0]!;
  if (t <= first[0]) return [first[1], first[2]];
  for (let i = 1; i < prof.length; i++) {
    const q = prof[i]!;
    if (t <= q[0]) {
      const p = prof[i - 1]!;
      const k = (t - p[0]) / (q[0] - p[0] || 1);
      return [lerp(p[1], q[1], k), lerp(p[2], q[2], k)];
    }
  }
  const last = prof[prof.length - 1]!;
  return [last[1], last[2]];
}

/** Outline of a limb from its width profile, with rounded ends (`capA` / `capB` cm beyond the ends). */
export function limbOutline(s: Seg, prof: Profile, capA: number, capB: number): Vec[] {
  const front = prof.map(([t, f]) => at(s, t, f));
  const back = prof.map(([t, , b]) => at(s, t, -b)).reverse();
  const t1 = prof[prof.length - 1]![0];
  const t0 = prof[0]![0];
  return [...front, at(s, t1 + capB / s.L, 0), ...back, at(s, t0 - capA / s.L, 0)];
}

/**
 * A body part as a surface. `t` runs along the part; `v` runs across it: +1 is the front contour (the outer one in the
 * front view), -1 the back contour (the inner one), 0 the bone. Values a little beyond ±1 reach past the contour, for
 * shapes that should run off the edge of the silhouette.
 */
export type Surface = (t: number, v: number) => Vec;

/** `flip` mirrors the part across its bone (the other side's limb in the front view); `prof` is the unmirrored profile. */
export function limbSurface(s: Seg, prof: Profile, flip = false): Surface {
  const sgn = flip ? -1 : 1;
  return (t, v) => {
    const [f, b] = widthsAt(prof, t);
    return at(s, t, sgn * v * (v >= 0 ? f : b));
  };
}

/** A cross-section of the torso: `y` cm up the spine from the pelvis, its centre, its front normal and half-depths. */
export interface Station {
  y: number;
  c: Vec;
  n: Vec;
  f: number;
  b: number;
}

/** The torso as a surface: `y` in cm up the spine from the pelvis, `v` from the back contour (-1) to the front (+1). */
export function torsoSurface(st: readonly Station[]): Surface {
  return (y, v) => {
    let i = 1;
    while (i < st.length - 1 && y > st[i]!.y) i++;
    const p = st[i - 1]!;
    const q = st[i]!;
    const k = (y - p.y) / (q.y - p.y || 1);
    const kw = clamp(k, 0, 1);
    const w = v >= 0 ? lerp(p.f, q.f, kw) : lerp(p.b, q.b, kw);
    const nx = lerp(p.n[0], q.n[0], kw);
    const ny = lerp(p.n[1], q.n[1], kw);
    return [lerp(p.c[0], q.c[0], k) + nx * v * w, lerp(p.c[1], q.c[1], k) + ny * v * w];
  };
}

/** The outline through a torso's stations: up the front, down the back. */
export function torsoOutline(st: readonly Station[]): Vec[] {
  const front = st.map((s): Vec => [s.c[0] + s.n[0] * s.f, s.c[1] + s.n[1] * s.f]);
  const back = st.map((s): Vec => [s.c[0] - s.n[0] * s.b, s.c[1] - s.n[1] * s.b]).reverse();
  return [...front, ...back];
}

/**
 * The half of the plane on one side of a joint: everything beyond the line that bisects the joint's inner angle.
 * A two-bone limb is shaded in two halves that meet along that line, which is where the skin creases when it bends
 * (and nowhere when it is straight).
 */
export function jointHalf(upper: Seg, lower: Seg, lowerSide: boolean): Path2D {
  let mx = upper.d[0] + lower.d[0];
  let my = upper.d[1] + lower.d[1];
  const ml = Math.hypot(mx, my);
  if (ml < 1e-3) {
    mx = upper.d[0];
    my = upper.d[1];
  } else {
    mx /= ml;
    my /= ml;
  }
  const k = lowerSide ? 1 : -1;
  const J = upper.b;
  const R = 400;
  const px = -my * R;
  const py = mx * R;
  const p = new Path2D();
  p.moveTo(J[0] + px, J[1] + py);
  p.lineTo(J[0] - px, J[1] - py);
  p.lineTo(J[0] - px + mx * R * k, J[1] - py + my * R * k);
  p.lineTo(J[0] + px + mx * R * k, J[1] + py + my * R * k);
  p.closePath();
  return p;
}
