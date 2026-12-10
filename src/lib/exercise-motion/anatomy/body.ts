/**
 * The athlete's torso, neck, head and shorts, in the side view and the front view. Torso muscles are authored on the
 * torso's surface: `y` in centimetres up the spine from the pelvis (the waist is about 14, the bottom of the ribcage
 * 25, the nipple line 44, the base of the neck 56.5) and `v` across it (side view: back -1 to front +1; front view:
 * the athlete's right -1 to left +1, as seen on screen).
 */
import { BODY, add, frontOf, up } from "../skeleton";
import type { Frame, Vec } from "../types";
import type { Highlight } from "../athlete";
import { clamp, mid, seg, smooth, torsoOutline, torsoSurface, union, type Seg, type Station, type Surface } from "./geometry";
import { CLOTH_NEAR, HAIR, SKIN_NEAR, form, glowOf, ink, inkS, muscle, muscleW, patch, type Ctx, type Group, type Tone } from "./paint";

const RAD = Math.PI / 180;
/** The head is drawn a little larger than the rig's skull radius implies (about 7.6 heads tall). */
const HEAD = 1.05;

/** Head points in its own frame (face toward +x, y up, centre at the origin), mapped to the world. */
function headFrame(head: Vec, angleDeg: number) {
  const a = angleDeg * RAD;
  const c = Math.cos(a) * HEAD;
  const s = Math.sin(a) * HEAD;
  return (x: number, y: number): Vec => [head[0] + x * c + y * s, head[1] - x * s + y * c];
}

// ---------------------------------------------------------------------------------------------------- Side view

/** Torso and neck as one silhouette (the neck flows into the trapezius and the chest). */
export function torsoSide(ctx: Ctx, f: Frame, hl: Highlight): Group {
  const { pelvis, mid: m, neckBase, head } = f.pts;
  const T1 = f.seg.T1;
  const T2 = f.seg.T2;
  const f1 = frontOf(T1);
  const f2 = frontOf(T2);
  const fm = frontOf((T1 + T2) / 2);
  const u1 = up(T1);
  const u2 = up(T2);
  const th = BODY.thorax;
  const lum = BODY.lumbar;
  // Waist narrowest above the hips; the lats flare behind from the lower ribs to the armpit; the chest is fullest
  // below the clavicle and turns under into the abdominal wall; the trapezius rises into the neck.
  const st: Station[] = [
    { y: -2, c: add(pelvis, u1, -2), n: f1, f: 11.0, b: 12.4 },
    { y: 7, c: add(pelvis, u1, 7), n: f1, f: 10.2, b: 9.6 },
    { y: 14, c: add(pelvis, u1, 14), n: f1, f: 10.8, b: 9.3 },
    { y: lum, c: m, n: fm, f: 12.0, b: 10.8 },
    { y: lum + th * 0.2, c: add(m, u2, th * 0.2), n: f2, f: 13.4, b: 13.6 },
    { y: lum + th * 0.36, c: add(m, u2, th * 0.36), n: f2, f: 15.0, b: 15.0 },
    { y: lum + th * 0.52, c: add(m, u2, th * 0.52), n: f2, f: 15.9, b: 15.0 },
    { y: lum + th * 0.7, c: add(m, u2, th * 0.7), n: f2, f: 16.0, b: 14.0 },
    { y: lum + th * 0.88, c: add(m, u2, th * 0.88), n: f2, f: 14.2, b: 13.0 },
    { y: lum + th + 1.5, c: add(neckBase, u2, 1.5), n: f2, f: 8.6, b: 11.8 },
  ];
  const T = torsoSurface(st);
  const a = f.seg.head;
  const fa = frontOf(a);
  const base = add(neckBase, up(a), -2);
  const H = headFrame(head, a);
  const top = H(0, -7);
  const nm = mid(base, top);
  // The throat starts behind the chin, under the jaw; the back of the neck rises to the base of the skull.
  const neck = [add(base, f2, 6.4), add(nm, fa, 4.8), H(2.2, -9.4), H(-0.6, -6.9), H(-5.6, -3.4), add(nm, fa, -6.4), add(base, f2, -10.6)];
  const outline = union(torsoOutline(st), neck);
  const tone = SKIN_NEAR;
  const g = (r: keyof Highlight) => glowOf(hl[r]);
  const spine: Seg = { ...seg(pelvis, neckBase), n: fm };
  return {
    outline,
    tone,
    regions: [
      {
        paint: () => {
          // Back: the erector spinae beside the lumbar spine, the latissimus sweeping from the waist to the armpit,
          // the muscles over the shoulder blade, the trapezius up the back of the neck.
          muscle(ctx, T, [[1, -0.66], [2, -1.0], [12, -1.02], [23, -1.02], [25, -0.7], [13, -0.64]], tone, g("lowerBack"), { belly: 0.05 });
          muscle(ctx, T, [[47.2, -0.04], [47.6, -0.5], [45, -0.92], [37, -1.0], [26, -1.0], [15.5, -0.92], [12, -0.66], [18, -0.36], [29, -0.22], [40, -0.06]], tone, g("lats"), { belly: 0.08 });
          muscle(ctx, T, [[48.2, -0.54], [48.6, -1.0], [53.4, -1.02], [53.8, -0.54], [51, -0.32]], tone, g("upperBack"), { belly: 0.05 });
          muscleW(ctx, [T(53.4, -0.4), T(53, -1.0), T(57.6, -1.0), add(nm, fa, -7.0), H(-6.2, -3.2), H(-3.8, -4.6), add(nm, fa, -2.6), T(57, -0.2)], tone, g("traps"), { belly: 0.05 });
          // Front: the external oblique at the waist, the serratus on the ribs, the rectus abdominis, the pectoral.
          muscle(ctx, T, [[35, 0.56], [31, 0.14], [27, -0.2], [20, -0.3], [11, -0.28], [7, 0.0], [6.4, 0.4], [9, 0.6], [20, 0.6], [30, 0.62]], tone, g("obliques"), { belly: 0.04 });
          muscle(ctx, T, [[38.6, 0.74], [38.8, 1.0], [30, 1.02], [20, 1.02], [9, 1.02], [4.5, 0.9], [7, 0.66], [20, 0.62], [30, 0.64]], tone, g("abs"), { belly: 0.08 });
          muscle(ctx, T, [[52.8, 0.3], [53.2, 0.7], [51, 1.0], [46, 1.04], [41.5, 1.0], [39.4, 0.74], [41, 0.36], [46, 0.2]], tone, g("chest"), { belly: 0.14 });
          // The sternomastoid, from behind the ear to the top of the breastbone.
          muscleW(ctx, [H(-3.0, -3.4), H(-1.0, -4.8), add(nm, fa, 2.2), add(base, f2, 6.2), add(base, f2, 3.4), add(nm, fa, -0.6)], tone, g("neck"), { belly: 0.08, line: 0.3 });
          form(ctx, outline, spine, 14, 13, tone);
          // The abdominal tendons, the serratus' digitations, the collarbone, the shadow under the jaw.
          for (const y of [33, 27, 21]) inkS(ctx, T, [[y, 0.64], [y - 0.4, 0.9], [y, 1.1]], tone, 0.36);
          for (const y of [38.6, 35.8, 33]) inkS(ctx, T, [[y, 0.14], [y - 1.5, 0.36], [y - 0.5, 0.6]], tone, 0.34);
          inkS(ctx, T, [[54.2, 0.8], [55.5, 0.4], [55.3, 0.02]], tone, 0.3);
          patch(ctx, [H(2.4, -9.8), H(-0.8, -7.0), H(-5.0, -4.0), add(nm, fa, -2), add(nm, fa, 4.4)], tone.shade, 0.3);
        },
      },
    ],
  };
}

/** The shorts in the side view: the seat (waistband to the gluteal fold, turning with the pelvis) and the near leg. */
export function shortsSide(ctx: Ctx, f: Frame, hl: Highlight, sleeve: Vec[], sleevePaint: (cloth: Tone) => void): Group {
  const { pelvis } = f.pts;
  const f1 = frontOf(f.seg.T1);
  const u1 = up(f.seg.T1);
  const P = (fw: number, uh: number): Vec => add(add(pelvis, f1, fw), u1, uh);
  const seat = [P(11.0, 9.6), P(11.8, 3), P(11.0, -4.5), P(3.4, -10.8), P(-5.2, -11.6), P(-12.6, -7.4), P(-14.4, 0.2), P(-12.4, 7.6), P(-10.8, 9.2), P(0, 9.9)];
  const outline = union(seat, sleeve);
  const tone = CLOTH_NEAR;
  return {
    outline,
    tone,
    regions: [
      {
        paint: () => {
          // The gluteus maximus and the hip flexors under the cloth show through it when they are working.
          muscleW(ctx, [P(-2.0, 7.0), P(-12.6, 6.4), P(-15.4, -1.6), P(-11, -10.4), P(-3, -10.6), P(1.0, -3)], tone, glowOf(hl.glutes), { belly: 0, line: 0 });
          muscleW(ctx, [P(3.6, 6.0), P(11, 5.6), P(11.4, -3.4), P(6, -6.4), P(2.6, -1)], tone, glowOf(hl.hipFlexors), { belly: 0, line: 0 });
          sleevePaint(tone);
          form(ctx, smooth(seat), { ...seg(P(0, -10), P(0, 9)), n: f1 }, 12, 14, tone);
          // The gluteal fold, and the waistband.
          ink(ctx, [P(-12.4, -7.2), P(-7, -10.6), P(-2, -9.6)], tone, 0.5, 0.36);
          ink(ctx, [P(10.9, 7.4), P(0, 7.4), P(-11.4, 6.6)], { ...tone, ink: tone.light }, 0.5, 0.4);
        },
      },
    ],
  };
}

/** Profile of the head, facing +x: brow, nose, lips, chin, jaw, nape, crown. */
const PROFILE: Vec[] = [
  [0.2, 11.6],
  [4.8, 10.6],
  [7.6, 7.8],
  [8.7, 4.4],
  [8.5, 3.0],
  [8.4, 2.0],
  [9.4, 0.4],
  [10.5, -1.6],
  [9.2, -2.6],
  [9.3, -3.6],
  [8.8, -4.5],
  [9.0, -5.3],
  [8.4, -6.5],
  [8.6, -8.0],
  [7.4, -9.9],
  [4.4, -10.0],
  [1.4, -8.6],
  [-0.4, -6.4],
  [-3.4, -4.6],
  [-7.2, -2.0],
  [-8.9, 2.0],
  [-8.4, 6.8],
  [-5.4, 10.4],
];
/** Short hair: fuller on top, tapered at the temple, faded at the nape, a sideburn in front of the ear. */
const HAIR_SIDE: Vec[] = [
  [5.4, 8.6],
  [7.2, 9.9],
  [6.4, 12.1],
  [2.6, 13.4],
  [-2.8, 13.2],
  [-7.3, 11.0],
  [-9.5, 5.8],
  [-9.3, 1.8],
  [-7.6, -1.0],
  [-5.6, 0.4],
  [-3.4, 1.2],
  [-1.2, 2.4],
  [0.6, 0.8],
  [1.5, -0.8],
  [2.4, 1.8],
  [3.8, 6.2],
];

export function headSide(ctx: Ctx, f: Frame): Group[] {
  const { head } = f.pts;
  const a = f.seg.head;
  const W = headFrame(head, a);
  const skull = smooth(PROFILE.map(([x, y]) => W(x, y)));
  const hair = smooth(HAIR_SIDE.map(([x, y]) => W(x, y)));
  const tone = SKIN_NEAR;
  const dark = { ...tone, ink: "24,12,8" };
  return [
    {
      outline: skull,
      tone,
      regions: [
        {
          paint: () => {
            form(ctx, skull, seg(W(0, 12), W(0, -10)), 9, 9, tone, 0.9);
            // The jaw's underside, the eye socket and the hollow of the cheek.
            patch(ctx, [W(-7.4, -1.8), W(-3.6, -3.9), W(-0.6, -6.1), W(2.6, -8.2), W(6.8, -9.4), W(7.4, -9.9), W(4.4, -10.0), W(1.4, -8.6), W(-0.4, -6.4), W(-3.4, -4.6), W(-7.2, -2.0)], tone.shade, 0.3);
            patch(ctx, [W(5.6, 3.0), W(8.2, 2.8), W(8.0, 1.0), W(6.2, 0.9)], tone.shade, 0.22);
            patch(ctx, [W(2.6, -1.4), W(5.6, -2.2), W(6.2, -5.6), W(3.4, -6.4)], tone.shade, 0.1);
            // Ear.
            const ear = smooth([W(-2.9, 2.4), W(-0.6, 2.8), W(0.3, 0.8), W(-0.5, -2.2), W(-1.8, -3.5), W(-2.8, -2.4), W(-3.2, 0)]);
            ctx.fillStyle = tone.base;
            ctx.fill(ear);
            ctx.strokeStyle = `rgba(${tone.ink},0.7)`;
            ctx.lineWidth = 0.3;
            ctx.stroke(ear);
            ink(ctx, [W(-2.2, 1.6), W(-0.9, 1.4), W(-0.8, -0.6), W(-1.6, -1.8)], tone, 0.5, 0.26);
            // Eye and upper lid, brow, the nostril's wing, the lips, the fold above the chin, the jaw line.
            patch(ctx, [W(6.3, 1.6), W(7.3, 2.25), W(8.2, 1.7), W(7.3, 1.2)], "16,10,8", 0.95);
            ink(ctx, [W(5.9, 2.1), W(7.2, 2.8), W(8.3, 2.1)], dark, 0.8, 0.3);
            ink(ctx, [W(5.3, 3.5), W(7.1, 4.1), W(8.6, 3.6)], dark, 0.95, 0.62);
            ink(ctx, [W(8.6, -2.4), W(9.3, -2.1), W(9.6, -2.7)], dark, 0.7, 0.3);
            ink(ctx, [W(7.9, -4.5), W(9.2, -4.55)], dark, 0.75, 0.3);
            ink(ctx, [W(8.2, -5.6), W(8.7, -5.9), W(9.0, -5.7)], tone, 0.6, 0.28);
            ink(ctx, [W(7.8, -7.1), W(8.3, -7.4), W(8.6, -7.0)], tone, 0.5, 0.28);
            ink(ctx, [W(7.0, -9.0), W(3.0, -8.6), W(0.6, -5.6)], tone, 0.55, 0.3);
          },
        },
      ],
    },
    {
      outline: hair,
      tone: HAIR,
      contour: 0.5,
      turn: 0.4,
      regions: [{ paint: () => patch(ctx, [W(5.6, 10.2), W(5.4, 12.2), W(0, 12.9), W(-4.6, 11.6), W(0, 11.2)], HAIR.light, 0.3) }],
    },
  ];
}

// ---------------------------------------------------------------------------------------------------- Front view

export interface FrontTorso {
  torso: Group;
  /** The pelvis' frame, for the shorts: a point `x` cm to screen right and `y` cm up from the pelvis. */
  P: (x: number, y: number) => Vec;
  /** Screen right across the pelvis. */
  right: Vec;
}

export function torsoFront(ctx: Ctx, f: Frame, hl: Highlight): FrontTorso {
  const p = f.pts;
  const T1 = f.seg.T1;
  const T2 = f.seg.T2;
  const r1 = frontOf(T1); // screen right across the pelvis
  const r2 = frontOf(T2);
  const u1 = up(T1);
  const u2 = up(T2);
  // A torso leaning toward or away from the viewer is seen shortened.
  const fs = Math.max(0.35, Math.cos(f.pose.trunkD * RAD));
  const th = BODY.thorax * fs;
  const lum = BODY.lumbar;
  const TH = BODY.thorax;
  // A chest turned about the spine (pose.turn): the ribcage is about 0.62 as deep as it is wide, so its outline narrows
  // toward that as it turns, and everything on its front (breastbone, pectorals, abdomen) slides toward the turn. The
  // turn grows from the pelvis (about a third of it) to the shoulders (all of it).
  const turnAt = (y: number) => f.pose.turn * RAD * clamp(0.35 + (0.65 * y) / (lum + TH - 8), 0.35, 1);
  const narrow = (y: number) => Math.hypot(Math.cos(turnAt(y)), 0.62 * Math.sin(turnAt(y)));
  const sym = (y: number, c: Vec, n: Vec, w: number): Station => ({ y, c, n, f: w * narrow(y), b: w * narrow(y) });
  const st: Station[] = [
    sym(-3, add(p.pelvis, u1, -3), r1, 14.2),
    sym(7, add(p.pelvis, u1, 7), r1, 14.8),
    sym(lum - 6, add(p.mid, u1, -6), r1, 14.4),
    sym(lum + TH * 0.2, add(p.mid, u2, th * 0.2), r2, 17.0),
    sym(lum + TH * 0.55, add(p.mid, u2, th * 0.55), r2, 20.0),
    sym(lum + TH - 6, add(p.neckBase, u2, -6 * fs), r2, 22.2),
    sym(lum + TH - 1, add(p.neckBase, u2, -1), r2, 15.4),
    sym(lum + TH + 1.6, add(p.neckBase, u2, 1.6), r2, 6.6),
  ];
  const T0 = torsoSurface(st);
  const T: Surface = f.pose.turn
    ? (y, v) => {
        const a = Math.min(1, Math.abs(v));
        const over = Math.abs(v) - a;
        const ang = clamp(Math.asin(Math.sign(v) * a) + turnAt(y), -Math.PI / 2, Math.PI / 2);
        return T0(y, Math.sin(ang) + Math.sign(v) * over);
      }
    : T0;
  const ha = f.seg.head;
  const nb = add(p.neckBase, up(ha), -2);
  const nt = add(p.head, up(ha), -7 * HEAD);
  const neck = [add(nb, r2, 8.6), add(nt, r2, 5.4), add(nt, r2, -5.4), add(nb, r2, -8.6)];
  const outline = union(torsoOutline(st), neck);
  const tone = SKIN_NEAR;
  const g = (r: keyof Highlight) => glowOf(hl[r]);
  const side = (pts: readonly (readonly [number, number])[], k: number): [number, number][] => pts.map(([y, v]) => [y, v * k]);
  const torso: Group = {
    outline,
    tone,
    regions: [
      {
        paint: () => {
          for (const k of [1, -1]) {
            // The latissimus' edge under the armpit, the trapezius from the neck to the shoulder, the external oblique,
            // the rectus abdominis, the pectoral.
            muscle(ctx, T, side([[47, 0.84], [46.6, 1.14], [38, 1.16], [30, 1.1], [32, 0.94], [40, 0.88]], k), tone, g("lats"), { belly: 0.05 });
            muscle(ctx, T, side([[54.0, 0.3], [55.6, 0.34], [58.4, 1.0], [56.6, 1.1], [54.6, 1.05], [53.6, 0.7]], k), tone, g("traps"), { belly: 0.08 });
            muscle(ctx, T, side([[37, 0.52], [35.5, 0.98], [26, 1.08], [15, 1.1], [9, 1.0], [5.5, 0.5], [12, 0.5], [24, 0.5]], k), tone, g("obliques"), { belly: 0.05 });
            muscle(ctx, T, side([[39.6, 0.03], [39.8, 0.4], [32, 0.44], [22, 0.46], [12, 0.42], [5, 0.24], [3.5, 0.03]], k), tone, g("abs"), { belly: 0.1 });
            muscle(ctx, T, side([[52.5, 0.05], [53.4, 0.42], [51.5, 0.78], [47, 0.92], [42.5, 0.84], [40.2, 0.5], [40.6, 0.06]], k), tone, g("chest"), { belly: 0.16 });
            // The sternomastoid, from behind the jaw to the top of the breastbone.
            muscleW(ctx, [add(nt, r2, k * 5.6), add(nt, r2, k * 3.4), add(nb, r2, k * 0.8), add(nb, r2, k * 3.2)], tone, g("neck"), { belly: 0.06, line: 0.3 });
          }
          form(ctx, outline, { ...seg(p.pelvis, p.neckBase), n: r2 }, 20, 20, tone, 0.85);
          for (const k of [1, -1]) {
            // The abdominal tendons, the serratus' digitations, the collarbone.
            for (const y of [33.5, 27.5, 21.5]) inkS(ctx, T, side([[y, 0.04], [y - 0.5, 0.24], [y, 0.43]], k), tone, 0.36);
            for (const y of [39, 36.4, 33.8]) inkS(ctx, T, side([[y, 0.92], [y - 1.4, 0.76], [y - 0.4, 0.6]], k), tone, 0.34);
            inkS(ctx, T, side([[54.2, 0.12], [54.9, 0.5], [55.3, 0.94]], k), tone, 0.34);
          }
          // The line down the middle of the abdomen, the navel, the hollow of the throat, the shadow under the jaw.
          inkS(ctx, T, [[39.4, 0], [22, 0], [5, 0]], tone, 0.32);
          inkS(ctx, T, [[17.4, -0.035], [16.6, 0], [17.4, 0.035]], tone, 0.6, 0.36);
          inkS(ctx, T, [[52.6, 0], [46, 0], [40.4, 0]], tone, 0.34);
          patch(ctx, [add(nt, r2, 6), add(nt, r2, -6), add(add(nt, r2, -4.2), up(ha), -3.4), add(add(nt, r2, 4.2), up(ha), -3.4)], tone.shade, 0.3);
        },
      },
    ],
  };
  return { torso, P: (x, y) => add(add(p.pelvis, r1, x), u1, y), right: r1 };
}

export function shortsFront(ctx: Ctx, P: (x: number, y: number) => Vec, right: Vec, hl: Highlight, sleeves: Vec[][], sleevePaints: ((cloth: Tone) => void)[]): Group {
  const seat = [P(14.8, 8), P(16.2, -2), P(4, -10.4), P(-4, -10.4), P(-16.2, -2), P(-14.8, 8)];
  const outline = union(seat, ...sleeves);
  const tone = CLOTH_NEAR;
  return {
    outline,
    tone,
    regions: [
      {
        paint: () => {
          for (const k of [1, -1]) {
            // From the front: the gluteus medius at the side of the hip, and the hip flexors below the hip bone.
            muscleW(ctx, [P(k * 9, 7.4), P(k * 15.4, 6.6), P(k * 16.6, -1.6), P(k * 13, -4.4), P(k * 9.6, 0.6)], tone, glowOf(hl.glutes), { belly: 0, line: 0 });
            muscleW(ctx, [P(k * 3.6, 6.2), P(k * 10.6, 5.6), P(k * 11.6, -3.6), P(k * 6.4, -7), P(k * 3.2, -1)], tone, glowOf(hl.hipFlexors), { belly: 0, line: 0 });
          }
          for (const paint of sleevePaints) paint(tone);
          form(ctx, smooth(seat), { ...seg(P(0, -10), P(0, 9)), n: right }, 16, 16, tone, 0.8);
          ink(ctx, [P(14.6, 6), P(0, 5.6), P(-14.6, 6)], { ...tone, ink: tone.light }, 0.5, 0.4);
          ink(ctx, [P(0, 5), P(0.3, -4), P(0, -9.6)], tone, 0.4, 0.3);
        },
      },
    ],
  };
}

const FACE: Vec[] = [[0, 11.4], [6.6, 9.4], [8.3, 3.2], [8.1, -2.2], [6.6, -7.2], [3.2, -10.4], [0, -11.0], [-3.2, -10.4], [-6.6, -7.2], [-8.1, -2.2], [-8.3, 3.2], [-6.6, 9.4]];
const HAIR_FRONT: Vec[] = [[0, 13.0], [7.4, 10.9], [9.0, 4.8], [7.4, 6.8], [3.6, 8.0], [0, 7.6], [-3.6, 8.0], [-7.4, 6.8], [-9.0, 4.8], [-7.4, 10.9]];

export function headFront(ctx: Ctx, f: Frame): Group[] {
  const { head } = f.pts;
  const W = headFrame(head, f.seg.head);
  const face = smooth(FACE.map(([x, y]) => W(x, y)));
  const hair = smooth(HAIR_FRONT.map(([x, y]) => W(x, y)));
  const tone = SKIN_NEAR;
  const dark = { ...tone, ink: "24,12,8" };
  const ears = union([W(8.0, 2.6), W(9.6, 2.8), W(9.8, 0), W(8.9, -2.6), W(7.8, -2.2)], [W(-8.0, 2.6), W(-9.6, 2.8), W(-9.8, 0), W(-8.9, -2.6), W(-7.8, -2.2)]);
  return [
    { outline: ears, tone, turn: 0.6, regions: [] },
    {
      outline: face,
      tone,
      regions: [
        {
          paint: () => {
            form(ctx, face, { ...seg(W(0, 12), W(0, -11)), n: seg(W(-1, 0), W(1, 0)).d }, 8.4, 8.4, tone, 0.8);
            // The eye sockets, the side of the nose away from the light, under the lower lip.
            for (const k of [1, -1]) patch(ctx, [W(k * 1.4, 3.3), W(k * 5.8, 3.4), W(k * 5.6, 1.0), W(k * 1.8, 0.9)], tone.shade, 0.16);
            patch(ctx, [W(-0.2, 1.6), W(-1.7, -2.6), W(-1.6, -3.9), W(-0.2, -3.6)], tone.shade, 0.2);
            patch(ctx, [W(-2.2, -7.2), W(2.2, -7.2), W(1.2, -8.2), W(-1.2, -8.2)], tone.shade, 0.16);
            for (const k of [1, -1]) {
              // Eye, upper lid, brow.
              patch(ctx, [W(k * 2.2, 1.75), W(k * 3.3, 2.3), W(k * 4.5, 1.75), W(k * 3.3, 1.25)], "16,10,8", 0.95);
              ink(ctx, [W(k * 1.9, 2.1), W(k * 3.3, 2.8), W(k * 4.8, 2.1)], dark, 0.8, 0.3);
              ink(ctx, [W(k * 1.3, 3.5), W(k * 3.4, 4.2), W(k * 5.7, 3.6)], dark, 0.95, 0.66);
              // The nostril's wing and the fold from it toward the mouth.
              ink(ctx, [W(k * 0.5, -3.8), W(k * 1.4, -3.9), W(k * 1.7, -3.0)], dark, 0.6, 0.3);
            }
            // The mouth, the lower lip's edge, the chin.
            ink(ctx, [W(-2.2, -6.0), W(0, -5.8), W(2.2, -6.0)], dark, 0.8, 0.34);
            ink(ctx, [W(-1.2, -7.2), W(0, -7.4), W(1.2, -7.2)], tone, 0.5, 0.28);
            ink(ctx, [W(-1.6, -9.6), W(0, -9.9), W(1.6, -9.6)], tone, 0.3, 0.28);
          },
        },
      ],
    },
    {
      outline: hair,
      tone: HAIR,
      contour: 0.5,
      turn: 0.4,
      regions: [{ paint: () => patch(ctx, [W(0.5, 12.4), W(6, 10.6), W(7.4, 8), W(3, 9.6)], HAIR.light, 0.3) }],
    },
  ];
}

