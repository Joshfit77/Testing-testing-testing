/**
 * The athlete's arms and legs: silhouettes from anatomical width profiles and the muscles of each segment in their
 * own outlines. Side view: `v` +1 is the front of the limb, -1 the back. Front view: +1 is the outer (lateral) side,
 * -1 the inner (medial) side. Lengths come from the rig (BODY in skeleton.ts); widths here are in centimetres for a
 * lean, trained adult about 180 cm tall.
 */
import { BODY, depthScale } from "../skeleton";
import type { Vec } from "../types";
import type { Highlight, MuscleRegion } from "../athlete";
import { at, clamp, dot, flipProfile, jointHalf, limbOutline, limbSurface, seg, smooth, union, widthsAt, type Profile, type Seg, type Surface } from "./geometry";
import { blend, form, glowOf, ink, inkS, muscle, patch, type Ctx, type Group, type Tone } from "./paint";

type Pts = readonly (readonly [number, number])[];
interface MuscleDef {
  /** The highlight region this muscle belongs to (none: drawn for definition only). */
  region?: MuscleRegion;
  pts: Pts;
  line?: number;
  belly?: number;
}

// ---------------------------------------------------------------------------------------------------- Profiles

// Shoulder to elbow, from the side: the deltoid cap (widest just below the joint), the groove at its insertion, the
// biceps in front and the triceps behind peaking mid-arm, tapering to the elbow.
const UPPER_ARM: Profile = [
  [-0.04, 6.2, 6.6],
  [0.1, 7.4, 7.2],
  [0.22, 6.9, 6.8],
  [0.32, 5.9, 6.4],
  [0.5, 6.7, 6.8],
  [0.66, 6.3, 6.1],
  [0.82, 5.0, 5.0],
  [0.94, 4.1, 4.3],
  [1, 3.9, 4.2],
];
// Elbow to the centre of the hand: thick at the brachioradialis and flexor bellies, tapering to the wrist.
const FOREARM: Profile = [
  [0, 4.2, 4.4],
  [0.14, 5.3, 4.8],
  [0.32, 4.8, 4.2],
  [0.52, 3.7, 3.3],
  [0.7, 2.9, 2.7],
  [0.82, 2.7, 2.6],
];
// Hip to knee: the quadriceps' sweep in front, the hamstrings behind, narrowing to the knee.
const THIGH: Profile = [
  [0, 11.2, 12.4],
  [0.2, 12.2, 11.8],
  [0.42, 12.0, 10.4],
  [0.62, 10.9, 8.7],
  [0.8, 9.2, 7.2],
  [0.92, 7.5, 6.2],
  [1, 6.5, 5.8],
];
// Knee to ankle: the gastrocnemius behind, the shin nearly straight in front, the Achilles tendon into the heel.
const SHIN: Profile = [
  [0, 6.1, 5.8],
  [0.08, 5.7, 7.8],
  [0.24, 5.3, 10.2],
  [0.4, 4.8, 9.0],
  [0.58, 4.1, 6.2],
  [0.76, 3.5, 4.2],
  [0.95, 3.2, 3.6],
];
// The same four seen from the front (outer side, inner side).
const UPPER_ARM_F: Profile = [
  [-0.05, 3.0, 2.6],
  [0.0, 5.5, 3.7],
  [0.07, 6.8, 4.3],
  [0.18, 7.1, 4.6],
  [0.34, 6.1, 4.9],
  [0.5, 5.6, 5.4],
  [0.66, 5.3, 5.2],
  [0.82, 4.6, 4.7],
  [0.94, 4.2, 4.5],
  [1, 4.1, 4.4],
];
const FOREARM_F: Profile = [
  [0, 4.2, 4.5],
  [0.14, 5.6, 5.3],
  [0.3, 5.2, 4.8],
  [0.5, 4.0, 3.8],
  [0.7, 3.1, 3.0],
  [0.82, 2.9, 2.9],
];
// From the front the thigh runs from the greater trochanter outside and the groin inside to the knee, with the vastus
// medialis' teardrop just above it on the inner side.
const THIGH_F: Profile = [
  [0, 7.6, 8.4],
  [0.12, 8.9, 8.8],
  [0.3, 9.6, 8.6],
  [0.48, 9.2, 7.8],
  [0.66, 8.0, 6.9],
  [0.8, 6.7, 6.6],
  [0.9, 5.9, 6.3],
  [1, 5.3, 5.6],
];
// The calf from the front: the inner head of the gastrocnemius is fuller and sits lower than the outer one.
const SHIN_F: Profile = [
  [0, 5.1, 5.3],
  [0.1, 5.6, 6.0],
  [0.24, 6.1, 6.9],
  [0.38, 5.4, 6.4],
  [0.55, 4.2, 4.7],
  [0.75, 3.2, 3.4],
  [0.95, 3.1, 3.3],
];

// ---------------------------------------------------------------------------------------------------- Muscles

// The upper arm from the outside: the deltoid's three heads converging on the humerus, the biceps in front, the
// brachialis showing between it and the triceps, the triceps' lateral head and its tendon to the elbow behind.
const ARM_UPPER_SIDE: MuscleDef[] = [
  { region: "triceps", pts: [[0.24, -0.5], [0.3, -0.84], [0.44, -1.0], [0.6, -1.0], [0.72, -0.86], [0.74, -0.5], [0.62, -0.24], [0.46, -0.16], [0.4, -0.3]] },
  { region: "triceps", pts: [[0.66, -0.3], [0.76, -0.6], [0.76, -0.94], [0.9, -1.0], [1.02, -0.86], [1.0, -0.4], [0.9, -0.26], [0.78, -0.22]], belly: 0.04 },
  { region: "biceps", pts: [[0.3, 0.5], [0.36, 0.9], [0.5, 1.0], [0.68, 1.0], [0.84, 0.92], [0.96, 0.7], [0.97, 0.36], [0.82, 0.22], [0.6, 0.16], [0.44, 0.14], [0.38, 0.3]], belly: 0.16 },
  { region: "biceps", pts: [[0.5, 0.1], [0.7, 0.1], [0.9, 0.2], [0.98, 0.1], [0.96, -0.14], [0.76, -0.2], [0.54, -0.1]], belly: 0.03 },
  { region: "rearDelts", pts: [[-0.15, -0.3], [-0.1, -0.8], [0.02, -1.0], [0.16, -1.0], [0.3, -0.68], [0.43, -0.08], [0.2, -0.36], [0.0, -0.42]] },
  { region: "frontDelts", pts: [[-0.15, 0.1], [-0.12, 0.7], [0.0, 1.0], [0.14, 1.0], [0.28, 0.66], [0.42, 0.06], [0.2, 0.24], [0.0, 0.2]] },
  { region: "sideDelts", pts: [[-0.17, -0.34], [-0.17, 0.12], [0.0, 0.22], [0.2, 0.26], [0.43, 0.04], [0.43, -0.04], [0.2, -0.32], [0.0, -0.36]], belly: 0.14 },
];
// The forearm: the extensors along the back, the brachioradialis and flexors in front, tapering into tendon above the wrist.
const ARM_FORE_SIDE: MuscleDef[] = [
  { region: "forearms", pts: [[-0.04, -0.2], [0.02, -0.8], [0.14, -1.0], [0.34, -1.0], [0.56, -0.96], [0.72, -0.8], [0.74, -0.1], [0.5, 0.0], [0.2, 0.0]] },
  { region: "forearms", pts: [[-0.1, 0.3], [-0.02, 0.86], [0.14, 1.0], [0.34, 1.0], [0.56, 0.96], [0.72, 0.8], [0.74, 0.14], [0.5, 0.06], [0.2, 0.06]], belly: 0.12 },
];
// The arm from the front: the anterior deltoid over the shoulder, the lateral head outside it, the biceps down the
// middle with the triceps showing at both edges; the brachioradialis outside and the flexors inside on the forearm.
const ARM_UPPER_FRONT: MuscleDef[] = [
  { region: "triceps", pts: [[0.38, 0.72], [0.46, 1.0], [0.7, 1.0], [0.86, 0.9], [0.8, 0.7], [0.6, 0.66]], belly: 0.03 },
  { region: "triceps", pts: [[0.3, -0.8], [0.5, -1.0], [0.75, -1.0], [0.9, -0.86], [0.8, -0.76], [0.55, -0.78]], belly: 0.03 },
  { region: "biceps", pts: [[0.3, -0.5], [0.33, 0.2], [0.44, 0.56], [0.62, 0.64], [0.82, 0.6], [0.96, 0.36], [0.99, -0.1], [0.92, -0.54], [0.74, -0.74], [0.5, -0.76]], belly: 0.16 },
  { region: "frontDelts", pts: [[-0.15, -0.6], [-0.14, 0.2], [0.0, 0.42], [0.2, 0.4], [0.4, 0.3], [0.36, -0.1], [0.2, -0.6], [0.02, -0.92]] },
  { region: "sideDelts", pts: [[-0.16, 0.26], [-0.12, 0.8], [0.02, 1.0], [0.2, 1.0], [0.34, 0.84], [0.43, 0.36], [0.22, 0.46], [0.02, 0.48]], belly: 0.14 },
];
const ARM_FORE_FRONT: MuscleDef[] = [
  { region: "forearms", pts: [[-0.04, -0.3], [0.02, -0.9], [0.16, -1.0], [0.4, -1.0], [0.62, -0.9], [0.72, -0.5], [0.5, -0.06], [0.2, -0.02]] },
  { region: "forearms", pts: [[-0.1, 0.5], [-0.02, 0.94], [0.16, 1.0], [0.4, 1.0], [0.62, 0.9], [0.72, 0.5], [0.5, 0.1], [0.2, 0.08], [0.0, 0.14]], belly: 0.12 },
];

// The thigh from the outside: rectus femoris along the front, vastus lateralis the broad outer mass, the iliotibial
// band between it and the biceps femoris. (The gluteals and hip flexors belong to the pelvis: body.ts.)
const THIGH_SIDE: MuscleDef[] = [
  { region: "hamstrings", pts: [[0.14, -0.3], [0.5, -0.33], [0.84, -0.3], [0.98, -0.4], [1.0, -0.8], [0.9, -1.0], [0.6, -1.0], [0.36, -1.0], [0.16, -0.94]] },
  { region: "quads", pts: [[0.1, 0.5], [0.4, 0.52], [0.7, 0.54], [0.88, 0.6], [0.97, 0.4], [0.97, -0.08], [0.84, -0.22], [0.55, -0.25], [0.3, -0.23], [0.1, -0.16]], belly: 0.12 },
  { region: "quads", pts: [[0.02, 0.6], [0.08, 0.94], [0.3, 1.0], [0.55, 1.0], [0.78, 0.98], [0.92, 0.86], [0.9, 0.64], [0.7, 0.58], [0.4, 0.56], [0.12, 0.54]] },
];
/** The far leg in a side view shows its inner face: the adductors fill the upper inner thigh. */
const THIGH_SIDE_INNER: MuscleDef = { region: "adductors", pts: [[0.02, -0.3], [0.04, 0.5], [0.3, 0.4], [0.6, 0.2], [0.74, -0.1], [0.5, -0.4], [0.25, -0.42]], belly: 0, line: 0 };
// The lower leg from the outside: the gastrocnemius, the soleus under it running into the Achilles tendon, the
// tibialis anterior beside the shin bone.
const SHIN_SIDE: MuscleDef[] = [
  { region: "calves", pts: [[0.34, -0.2], [0.5, -0.32], [0.54, -0.7], [0.56, -1.0], [0.72, -1.0], [0.84, -0.9], [0.86, -0.5], [0.66, -0.2]], belly: 0.04 },
  { region: "calves", pts: [[-0.03, -0.5], [0.02, -0.9], [0.14, -1.0], [0.3, -1.0], [0.44, -0.9], [0.5, -0.6], [0.44, -0.3], [0.26, -0.2], [0.08, -0.2]], belly: 0.14 },
  { region: "shins", pts: [[0.03, 0.4], [0.08, 0.9], [0.26, 1.0], [0.5, 1.0], [0.72, 0.9], [0.74, 0.5], [0.5, 0.3], [0.24, 0.26]] },
];
// The thigh from the front: rectus femoris down the middle, vastus lateralis outside, the vastus medialis teardrop
// above the knee, the adductors filling the inner thigh.
const THIGH_FRONT: MuscleDef[] = [
  { region: "adductors", pts: [[0.0, -0.4], [0.02, -1.0], [0.25, -1.0], [0.5, -1.0], [0.68, -0.86], [0.6, -0.5], [0.4, -0.38], [0.2, -0.34]] },
  { region: "quads", pts: [[0.1, 0.56], [0.18, 0.94], [0.42, 1.0], [0.68, 1.0], [0.88, 0.9], [0.93, 0.5], [0.8, 0.44], [0.55, 0.56], [0.28, 0.6]] },
  { region: "quads", pts: [[0.54, -0.4], [0.66, -0.56], [0.78, -0.9], [0.9, -1.0], [0.97, -0.8], [0.95, -0.3], [0.82, -0.3]], belly: 0.12 },
  { region: "quads", pts: [[0.05, 0.0], [0.1, 0.4], [0.3, 0.52], [0.55, 0.5], [0.78, 0.38], [0.9, 0.1], [0.84, -0.22], [0.6, -0.32], [0.3, -0.28], [0.12, -0.2]], belly: 0.14 },
];
const SHIN_FRONT: MuscleDef[] = [
  { region: "calves", pts: [[0.05, 0.8], [0.12, 1.0], [0.28, 1.0], [0.4, 0.92], [0.34, 0.78], [0.2, 0.74]], belly: 0.05 },
  { region: "calves", pts: [[0.05, -0.64], [0.1, -1.0], [0.3, -1.0], [0.44, -0.96], [0.5, -0.66], [0.3, -0.48]], belly: 0.08 },
  { region: "shins", pts: [[0.03, 0.14], [0.08, 0.66], [0.3, 0.74], [0.55, 0.6], [0.76, 0.34], [0.7, 0.06], [0.4, -0.04]] },
];

function drawMuscles(ctx: Ctx, S: Surface, defs: readonly MuscleDef[], tone: Tone, hl: Highlight, dim = 1) {
  for (const m of defs) muscle(ctx, S, m.pts, tone, m.region ? glowOf(hl[m.region]) : null, { line: m.line, belly: m.belly, dim });
}
/** The worked muscles alone, dimmed: what shows through cloth lying over them. */
function drawThroughCloth(ctx: Ctx, S: Surface, defs: readonly MuscleDef[], tone: Tone, hl: Highlight) {
  for (const m of defs) {
    const g = m.region ? glowOf(hl[m.region]) : null;
    if (g) muscle(ctx, S, m.pts, tone, g);
  }
}

/** A round outline (a joint's own bulk). */
function disc(c: Vec, r: number): Vec[] {
  const out: Vec[] = [];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    out.push([c[0] + Math.cos(a) * r * 1.08, c[1] + Math.sin(a) * r * 1.08]);
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------- Arm

export interface LimbOpts {
  /** Front view (the profiles and muscles seen from the front). */
  front?: boolean;
  /** Mirror across the bone: the right-hand limb in the front view. */
  flip?: boolean;
  /** Side view only: the limb on the far side of the body, seen from its inner face. */
  far?: boolean;
  /**
   * Front-view arm only: how far its elbow and hand are toward the camera from the shoulder, in cm. The arm is drawn
   * with depth: each part as many times its size as it is nearer (skeleton.ts: depthScale), so an arm held out toward
   * the viewer widens toward its fist instead of reading as a short arm folded against the chest.
   */
  depth?: { elbow: number; hand: number };
}

/** A profile widened along its length, from `s0` times at its start to `s1` times at its end. */
const widen = (p: Profile, s0: number, s1: number): Profile => p.map(([t, f, b]) => {
  const k = s0 + (s1 - s0) * clamp(t, 0, 1);
  return [t, f * k, b * k] as const;
});

/** Shoulder to fist as one silhouette: deltoid, upper arm, forearm and the closed hand. */
export function arm(ctx: Ctx, sh: Vec, el: Vec, hd: Vec, tone: Tone, hl: Highlight, o: LimbOpts = {}): Group {
  const upper = seg(sh, el);
  const fore = seg(el, hd);
  const flip = !!o.flip;
  const sgn = flip ? -1 : 1;
  // The biceps rounds up and the triceps flattens a little as the elbow bends (continuous in the elbow angle).
  const flex = clamp(1 - (dot(upper.d, fore.d) + 1) / 1.6, 0, 1);
  const swell = (t: number) => (t > 0.3 && t < 0.86 ? Math.sin(((t - 0.3) / 0.56) * Math.PI) : 0);
  // Depth (front view, opt-in): the elbow's and the hand's size on screen; 1 and 1 for an arm in the picture plane.
  const sE = o.depth ? depthScale(o.depth.elbow) : 1;
  const sH = o.depth ? depthScale(o.depth.hand) : 1;
  const ua0: Profile = o.front
    ? UPPER_ARM_F.map(([t, f, b]) => [t, f + flex * 0.5 * swell(t), b + flex * 0.5 * swell(t)] as const)
    : UPPER_ARM.map(([t, f, b]) => [t, f + flex * 1.5 * swell(t), b - flex * 0.3 * swell(t)] as const);
  const ua = o.depth ? widen(ua0, 1, sE) : ua0;
  const fa0 = o.front ? FOREARM_F : FOREARM;
  const fa = o.depth ? widen(fa0, sE, sH) : fa0;
  const out = (s: Seg, p: Profile, a: number, b: number) => limbOutline(s, flip ? flipProfile(p) : p, a, b);
  const SU = limbSurface(upper, ua, flip);
  const SF = limbSurface(fore, fa, flip);
  // The fist around the grip point: the back of the hand from the wrist to the knuckles, the fingers curled under.
  const g = fore.b;
  const fn: Vec = [fore.n[0] * sgn, fore.n[1] * sgn];
  // With depth: a forearm that points at the camera shows its fist end-on, so the fist's length along the forearm is
  // seen shortened (not to nothing: a fist is as deep as it is long), and it is drawn at the hand's size on screen.
  const fx = o.depth ? 0.5 + 0.5 * clamp(fore.L / BODY.forearm, 0, 1) : 1;
  const P = (x: number, y: number): Vec => [g[0] + (fore.d[0] * x * fx + fn[0] * y) * sH, g[1] + (fore.d[1] * x * fx + fn[1] * y) * sH];
  // The thumb closes over the fingers on the side of the fist that is up on screen (a handle that stands upright in
  // the hand). `th`: +1 or -1 for that side, shrinking to nothing as the forearm comes to hang straight down or up, where
  // neither side is up, so the thumb never jumps from one side to the other.
  const th = clamp(fn[1] * 2.5, -1, 1);
  const fist = o.depth
    ? // Seen from the front, closed round an upright handle: the four fingers stacked across the forearm, each knuckle
      // its own bump on the far edge, the thumb lying over the top.
      [
        P(-6.4, 2.9), P(-3.2, 3.9 + 0.5 * Math.max(0, th)), P(0.2, 4.4 + 1.3 * Math.max(0, th)), P(2.8, 4.4 + 0.9 * Math.max(0, th)), P(4.1, 4.0),
        P(5.0, 3.2), P(4.3, 2.12), P(5.15, 1.08), P(4.4, 0.02), P(5.1, -1.02), P(4.3, -2.08), P(4.8, -3.1),
        P(4.0, -4.0), P(2.8, -4.4 + 0.9 * Math.min(0, th)), P(0.2, -4.4 + 1.3 * Math.min(0, th)), P(-3.2, -3.9 + 0.5 * Math.min(0, th)), P(-6.4, -2.9),
      ]
    : [P(-6.6, 2.5), P(-3, 3.5), P(0.8, 4.1), P(3.4, 3.6), P(4.6, 1.6), P(4.6, -1.2), P(3.2, -3.2), P(-0.5, -3.6), P(-3.4, -3.0), P(-6.6, -2.4)];
  const outline = union(out(fore, fa, 3.2 * sE, 1.4 * sH), fist, out(upper, ua, o.front ? 1.0 : 5.2, 3.0 * sE), disc(el, (o.front ? 3.9 : 4.1) * sE));
  const [uf, ub] = widthsAt(ua, 0.5);
  return {
    outline,
    tone,
    contourSkip: [sh, 7.5],
    regions: [
      {
        clip: jointHalf(upper, fore, true),
        paint: () => {
          drawMuscles(ctx, SF, o.front ? ARM_FORE_FRONT : ARM_FORE_SIDE, tone, hl);
          form(ctx, outline, flip ? { ...fore, n: fn } : fore, 5, 4.6, tone);
          // The ulna's edge down the forearm, the wrist crease, the knuckles, the thumb lying over the fingers.
          inkS(ctx, SF, [[0.04, 0.06], [0.3, 0.02], [0.62, 0.04]], tone, 0.3);
          if (o.depth) {
            // The wrist crease, the grooves between the four fingers, the line of the knuckles' first joints, and the
            // thumb's edge where it lies over the index finger.
            const w = 0.3 * sH;
            ink(ctx, [P(-5.6, 2.6), P(-5.9, 0), P(-5.6, -2.6)], tone, 0.35, w);
            for (const y of [2.12, 0.02, -2.08]) ink(ctx, [P(4.4, y), P(2.6, y * 0.98), P(0.6, y * 0.94)], tone, 0.62, w);
            ink(ctx, [P(0.9, 3.4), P(0.5, 1.1), P(0.5, -1.1), P(0.9, -3.4)], tone, 0.3, w);
            const k = Math.abs(th);
            const sg2 = th >= 0 ? 1 : -1;
            ink(ctx, [P(-3.4, sg2 * 3.0), P(-0.6, sg2 * 3.5), P(2.2, sg2 * 3.45), P(3.6, sg2 * 3.9)], tone, 0.6 * k, w);
            ink(ctx, [P(2.9, sg2 * 5.0), P(3.5, sg2 * 4.4), P(3.2, sg2 * 3.8)], tone, 0.45 * k, w);
          } else {
            ink(ctx, [P(-6.0, 2.3), P(-6.3, 0), P(-6.0, -2.1)], tone, 0.35);
            ink(ctx, [P(1.0, 3.9), P(3.3, 3.1), P(4.3, 0.9)], tone, 0.55);
            ink(ctx, [P(4.4, -0.2), P(2.4, -0.5)], tone, 0.45, 0.26);
            ink(ctx, [P(3.9, -1.9), P(2.0, -1.9)], tone, 0.4, 0.26);
            ink(ctx, [P(-3.6, 0.9), P(-0.8, 2.2), P(1.9, 1.7), P(2.5, 0.4)], tone, 0.5);
          }
        },
      },
      {
        clip: jointHalf(upper, fore, false),
        paint: () => {
          drawMuscles(ctx, SU, o.front ? ARM_UPPER_FRONT : ARM_UPPER_SIDE, tone, hl);
          form(ctx, outline, flip ? { ...upper, n: [upper.n[0] * sgn, upper.n[1] * sgn] } : upper, uf, ub, tone);
          if (o.front) {
            // Where the shoulder runs into the chest there is no edge: the arm's inner shading fades out toward the top.
            blend(ctx, outline, SU(0.0, -1.0), 7.5, tone);
            // The deltoid's lower border, and the groove between it and the chest.
            inkS(ctx, SU, [[0.22, 1.0], [0.36, 0.7], [0.43, 0.3], [0.38, -0.1]], tone, 0.34);
            inkS(ctx, SU, [[0.38, -0.1], [0.3, -0.62], [0.2, -1.0]], tone, 0.3);
          } else {
            // The deltoid's lower border (a V into its insertion), the groove between biceps and triceps, the elbow.
            inkS(ctx, SU, [[0.14, 1.0], [0.3, 0.6], [0.43, 0.0]], tone, 0.36);
            inkS(ctx, SU, [[0.43, 0.0], [0.3, -0.64], [0.16, -1.0]], tone, 0.36);
            inkS(ctx, SU, [[0.44, -0.12], [0.7, -0.2], [0.96, -0.14]], tone, 0.26);
            inkS(ctx, SU, [[0.9, -0.7], [0.98, -0.95], [1.05, -0.6]], tone, 0.4);
          }
        },
      },
    ],
  };
}

// ---------------------------------------------------------------------------------------------------- Leg

/** Where the shorts' legs end, as a fraction of the thigh. */
const HEM = 0.36;

export interface LegParts {
  skin: Group;
  shoe: Group;
  /** The shorts' leg over the top of this thigh: its outline, and what is painted on it. */
  sleeve: Vec[];
  sleevePaint: (cloth: Tone) => void;
}

/** Hip to ankle as one silhouette (thigh, knee, shin); the shoe and the shorts' leg are separate parts. */
export function leg(ctx: Ctx, hip: Vec, knee: Vec, ankle: Vec, footRot: number, tone: Tone, shoeTone: Tone, hl: Highlight, o: LimbOpts = {}): LegParts {
  const thigh = seg(hip, knee);
  const shin = seg(knee, ankle);
  const flip = !!o.flip;
  const sgn = flip ? -1 : 1;
  const tp = o.front ? THIGH_F : THIGH;
  const sp = o.front ? SHIN_F : SHIN;
  const out = (s: Seg, p: Profile, a: number, b: number) => limbOutline(s, flip ? flipProfile(p) : p, a, b);
  const ST = limbSurface(thigh, tp, flip);
  const SS = limbSurface(shin, sp, flip);
  // The knee: the end of the thigh bone and the kneecap in front of it keep the joint round when it bends.
  const kneeFront: Vec = o.front ? knee : [knee[0] + (thigh.n[0] + shin.n[0]) * 0.6, knee[1] + (thigh.n[1] + shin.n[1]) * 0.6];
  const outline = union(out(shin, sp, 3.8, 2), out(thigh, tp, 8, 3.6), disc(kneeFront, o.front ? 5.2 : 6.0));
  const thighDefs = o.front ? THIGH_FRONT : o.far ? [...THIGH_SIDE, THIGH_SIDE_INNER] : THIGH_SIDE;
  const nT: Seg = flip ? { ...thigh, n: [thigh.n[0] * sgn, thigh.n[1] * sgn] } : thigh;
  const nS: Seg = flip ? { ...shin, n: [shin.n[0] * sgn, shin.n[1] * sgn] } : shin;
  const skin: Group = {
    outline,
    tone,
    regions: [
      {
        clip: jointHalf(thigh, shin, true),
        paint: () => {
          drawMuscles(ctx, SS, o.front ? SHIN_FRONT : SHIN_SIDE, tone, hl);
          form(ctx, outline, nS, o.front ? 5.6 : 4.6, o.front ? 6 : 8, tone);
          if (o.front) {
            // The shin bone's inner edge, and the ankle bones.
            inkS(ctx, SS, [[0.06, -0.1], [0.5, -0.2], [0.9, -0.3]], tone, 0.26);
            inkS(ctx, SS, [[0.9, 0.9], [0.95, 1.1], [1.0, 0.9]], tone, 0.35);
            inkS(ctx, SS, [[0.87, -0.9], [0.92, -1.1], [0.97, -0.9]], tone, 0.35);
          } else {
            // The gastrocnemius' lower edge, the Achilles tendon into the heel, the shin bone's edge, the ankle bone.
            inkS(ctx, SS, [[0.3, -1.0], [0.46, -0.84], [0.5, -0.5], [0.44, -0.3]], tone, 0.34);
            inkS(ctx, SS, [[0.56, -0.5], [0.76, -0.5], [0.94, -0.56]], tone, 0.34);
            inkS(ctx, SS, [[0.1, 0.36], [0.5, 0.3], [0.88, 0.3]], tone, 0.16);
            inkS(ctx, SS, [[0.9, -0.1], [0.95, 0.3], [1.0, -0.1]], tone, 0.35);
          }
        },
      },
      {
        clip: jointHalf(thigh, shin, false),
        paint: () => {
          drawMuscles(ctx, ST, thighDefs, tone, hl);
          form(ctx, outline, nT, o.front ? 8.8 : 11.6, o.front ? 8.2 : 10.6, tone);
          if (o.front) {
            // The sartorius from the hip across to the inner knee; the kneecap and the tendon below it.
            inkS(ctx, ST, [[0.04, 0.5], [0.4, -0.3], [0.86, -0.92]], tone, 0.16);
            patch(ctx, [ST(0.94, 0.4), ST(0.94, -0.4), ST(1.04, -0.42), ST(1.07, 0), ST(1.04, 0.42)], tone.light, 0.08 * tone.lightA * 3);
            inkS(ctx, ST, [[0.955, 0.4], [0.93, 0], [0.955, -0.4]], tone, 0.26);
            inkS(ctx, ST, [[1.02, 0.46], [1.075, 0], [1.02, -0.46]], tone, 0.36);
          } else {
            // The iliotibial band, the groove between rectus femoris and vastus lateralis, the kneecap.
            inkS(ctx, ST, [[0.16, -0.26], [0.55, -0.28], [0.95, -0.2]], tone, 0.2);
            inkS(ctx, ST, [[0.12, 0.52], [0.5, 0.55], [0.88, 0.62]], tone, 0.14);
            inkS(ctx, ST, [[0.92, 0.6], [0.97, 0.96], [1.04, 0.66]], tone, 0.3);
          }
        },
      },
    ],
  };
  // The shorts' leg: a sleeve a little wider than the thigh, ending in a straight hem.
  const grow = 0.7;
  const ts = [-0.05, 0.1, 0.22, HEM];
  const sideF: Vec[] = ts.map((t) => at(thigh, t, sgn * (widthsAt(tp, t)[0] + grow)));
  const sideB: Vec[] = ts.map((t) => at(thigh, t, -sgn * (widthsAt(tp, t)[1] + grow))).reverse();
  const hemF = sideF[sideF.length - 1]!;
  const hemB = sideB[0]!;
  const sleeve: Vec[] = [...sideF, hemF, hemB, ...sideB, at(thigh, -9 / thigh.L, 0)];
  const sleevePaint = (cloth: Tone) => {
    // Worked muscles under the cloth show through it, dimmed; then the sleeve's own form and its hem.
    drawThroughCloth(ctx, ST, thighDefs, cloth, hl);
    form(ctx, smooth(sleeve), nT, o.front ? 9.4 : 12.4, o.front ? 9 : 11.6, cloth);
    ink(ctx, [at(thigh, HEM - 0.014, sgn * (widthsAt(tp, HEM)[0] + grow)), at(thigh, HEM - 0.014, -sgn * (widthsAt(tp, HEM)[1] + grow))], { ...cloth, ink: cloth.light }, 0.5, 0.4);
  };
  const shoe = o.front ? shoeFront(ctx, ankle, shin, shoeTone) : shoeSide(ctx, ankle, footRot, shoeTone);
  return { skin, shoe, sleeve, sleevePaint };
}

// ---------------------------------------------------------------------------------------------------- Shoes

/** The lighter band of the midsole (dimmed on the far foot). */
const midsole = (t: Tone) => (t.glow === 0 && t.lightA < 0.15 ? "#5d5a55" : "#bcb7ae");

function shoeSide(ctx: Ctx, ankle: Vec, rot: number, tone: Tone): Group {
  const r = (rot * Math.PI) / 180;
  const f: Vec = [Math.cos(r), Math.sin(r)];
  const u: Vec = [-f[1], f[0]];
  const P = (fw: number, uh: number): Vec => [ankle[0] + f[0] * fw + u[0] * uh, ankle[1] + f[1] * fw + u[1] * uh];
  const H = BODY.ankleH;
  const B = BODY.footBack;
  const F = BODY.footFront + BODY.toeExtra;
  // A low training shoe: heel counter, padded collar under the ankle bone, tongue, vamp sloping to a rounded toe box.
  const upper = [P(-B - 1.4, -H + 2.0), P(-B - 2.0, -1.6), P(-B - 1.0, 2.7), P(-3.4, 3.3), P(-0.4, 2.0), P(3.0, 3.2), P(5.6, 1.6), P(10, -1.5), P(F - 5.5, -H + 4.9), P(F - 0.6, -H + 4.0), P(F + 1.0, -H + 2.2), P(F + 0.6, -H + 1.0), P(-B - 1.2, -H + 1.0)];
  const sole = [P(-B - 2.0, -H + 2.3), P(-B - 2.0, -H + 2.3), P(F - 2, -H + 1.9), P(F + 1.1, -H + 2.3), P(F + 1.3, -H + 1.0), P(F - 0.6, -H - 0.2), P(F - 0.6, -H - 0.2), P(-B - 1.6, -H - 0.2), P(-B - 1.6, -H - 0.2)];
  const outline = union(upper, sole);
  return {
    outline,
    tone,
    turn: 0.6,
    regions: [
      {
        paint: () => {
          form(ctx, outline, seg(P(-B, -3), P(F, -3)), 6, 5, tone, 0.8);
          // The heel counter, the eyestay and laces, the toe cap's seam.
          patch(ctx, [P(-B - 2.4, 2.6), P(-B + 2.2, 2.2), P(-B + 3.6, -H + 2.0), P(-B - 2.4, -H + 2.0)], tone.shade, 0.35);
          ink(ctx, [P(2.6, 2.6), P(6, 0.6), P(11.4, -2.6)], { ...tone, ink: tone.light }, 0.4, 0.34);
          for (const x of [4.4, 6.6, 8.8]) ink(ctx, [P(x - 0.9, 1.9 - (x - 4.4) * 0.62), P(x + 0.9, 0.1 - (x - 4.4) * 0.62)], { ...tone, ink: tone.light }, 0.55, 0.3);
          ink(ctx, [P(F - 6.5, -H + 4.9), P(F - 5, -H + 3.4), P(F - 4.6, -H + 2.1)], tone, 0.5, 0.28);
          ctx.fillStyle = midsole(tone);
          ctx.fill(smooth(sole));
          ink(ctx, [P(-B - 1.5, -H + 0.05), P(F - 0.8, -H + 0.05)], tone, 0.85, 0.5);
        },
      },
    ],
  };
}

function shoeFront(ctx: Ctx, ankle: Vec, shin: Seg, tone: Tone): Group {
  // Seen from the front: the toe box toward the viewer, wider than the ankle, flat on the floor.
  const x = ankle[0] + shin.d[0] * 2;
  const top = ankle[1] + 2.6;
  const floor = ankle[1] - BODY.ankleH;
  const pts: Vec[] = [[x - 3.7, top], [x + 3.7, top], [x + 5.6, top - 4], [x + 6.7, floor + 2.6], [x + 6.3, floor - 0.2], [x - 6.3, floor - 0.2], [x - 6.7, floor + 2.6], [x - 5.6, top - 4]];
  const outline = smooth(pts);
  return {
    outline,
    tone,
    turn: 0.6,
    regions: [
      {
        paint: () => {
          form(ctx, outline, seg([x, top], [x, floor]), 6.5, 6.5, tone, 0.8);
          for (let i = 0; i < 3; i++) ink(ctx, [[x - 1.9, top - 1.3 - i * 1.4], [x + 1.9, top - 1.3 - i * 1.4]], { ...tone, ink: tone.light }, 0.55, 0.3);
          ink(ctx, [[x - 4.6, floor + 4.4], [x, floor + 5.4], [x + 4.6, floor + 4.4]], tone, 0.5, 0.28);
          ctx.fillStyle = midsole(tone);
          ctx.fillRect(x - 7, floor - 0.4, 14, 2.5);
          ink(ctx, [[x - 6.4, floor + 0.05], [x + 6.4, floor + 0.05]], tone, 0.85, 0.5);
        },
      },
    ],
  };
}
