import { BODY, applyLimbIK, forwardKinematics, lerp, lerpV, yawShift, type Skeleton } from "./skeleton";
import type { Anchor, Ease, Frame, Keyframe, Landmark, MotionDef, Pose, PoseKey, PropDef, ResolvedProp, RootRule, RunPath, Vec, View } from "./types";

export interface CompiledMotion {
  def: MotionDef;
  starts: number[];
  duration: number;
}

export function compileMotion(def: MotionDef): CompiledMotion {
  const starts: number[] = [];
  let t = 0;
  for (const k of def.keyframes) {
    starts.push(t);
    t += (k.hold ?? 0) + k.dur;
  }
  return { def, starts, duration: t };
}

const EASE: Record<Exclude<Ease, "spline">, (u: number) => number> = {
  linear: (u) => u,
  in: (u) => u * u,
  out: (u) => 1 - (1 - u) * (1 - u),
  inOut: (u) => 0.5 - 0.5 * Math.cos(Math.PI * u),
};

const POSE_KEYS = [
  "trunk",
  "spine",
  "neck",
  "hipL",
  "hipR",
  "kneeL",
  "kneeR",
  "ankleL",
  "ankleR",
  "shL",
  "shR",
  "elL",
  "elR",
  "armDL",
  "armDR",
  "foreDL",
  "foreDR",
  "legDL",
  "legDR",
  "shinDL",
  "shinDR",
  "trunkD",
  "turn",
] as const satisfies readonly PoseKey[];

function lerpPose(a: Pose, b: Pose, w: number): Pose {
  const out = { ...a };
  for (const k of POSE_KEYS) out[k] = lerp(a[k], b[k], w);
  return out;
}

/**
 * Smooth interpolation through the keyframes: a cubic Hermite curve per joint whose velocity at each keyframe comes
 * from the slopes to its neighbours, measured in seconds, so the motion keeps a continuous speed even when one phase
 * is slower than the next (a 2 s descent into a 1 s drive). A keyframe with a hold has zero velocity, so the body eases
 * into and out of the pause instead of snapping into motion.
 *   "spline" keys (dense, evenly sampled gait and drill tables): the Catmull-Rom slope through the neighbours.
 *   "inOut" keys (sparse, hand-authored positions): the monotone (Fritsch-Carlson) slope, so a joint keeps moving
 *   through a position it passes on the way somewhere else instead of stopping dead at every key, comes to rest
 *   exactly where it reverses (a squat's bottom, a curl's top) and never overshoots a key's value.
 */
function tangent(c: CompiledMotion, j: number, key: PoseKey): number {
  const kfs = c.def.keyframes;
  const n = kfs.length;
  const K = kfs[j]!;
  if ((K.hold ?? 0) > 0) return 0;
  const prev = kfs[(j - 1 + n) % n]!;
  const next = kfs[(j + 1) % n]!;
  const d0 = Math.max(1e-6, prev.dur);
  const d1 = Math.max(1e-6, K.dur);
  if ((K.ease ?? "inOut") === "spline") return (next.pose[key] - prev.pose[key]) / (d0 + d1);
  const s0 = (K.pose[key] - prev.pose[key]) / d0;
  const s1 = (next.pose[key] - K.pose[key]) / d1;
  if (s0 * s1 <= 0) return 0;
  return (3 * (d0 + d1)) / ((2 * d1 + d0) / s0 + (d1 + 2 * d0) / s1);
}

function hermitePose(c: CompiledMotion, i: number, u: number): Pose {
  const kfs = c.def.keyframes;
  const n = kfs.length;
  const A = kfs[i]!;
  const B = kfs[(i + 1) % n]!;
  const out = { ...A.pose };
  const u2 = u * u;
  const u3 = u2 * u;
  const h00 = 2 * u3 - 3 * u2 + 1;
  const h10 = u3 - 2 * u2 + u;
  const h01 = -2 * u3 + 3 * u2;
  const h11 = u3 - u2;
  for (const k of POSE_KEYS) out[k] = h00 * A.pose[k] + h10 * A.dur * tangent(c, i, k) + h01 * B.pose[k] + h11 * A.dur * tangent(c, (i + 1) % n, k);
  return out;
}

/** Points that may touch the floor, with their thickness. */
const CONTACTS_SIDE: [Landmark, number][] = [
  ["heelL", 0],
  ["heelR", 0],
  ["ballL", 0],
  ["ballR", 0],
  ["toeL", 0],
  ["toeR", 0],
  ["kneeCapL", 0],
  ["kneeCapR", 0],
  ["handL", BODY.r.hand],
  ["handR", BODY.r.hand],
  ["elbowPadL", 0],
  ["elbowPadR", 0],
  ["forearmL", 0],
  ["forearmR", 0],
  ["butt", 0],
  ["upperBack", 0],
  ["lowBack", 0],
  ["chest", 0],
  ["belly", 0],
  ["head", BODY.r.hand + 7],
  ["shinL", 0],
  ["shinR", 0],
  ["thighL", 6.5],
  ["thighR", 6.5],
];
const CONTACTS_FRONT: [Landmark, number][] = [
  ["soleL", 0],
  ["soleR", 0],
  ["ankleL", 4],
  ["ankleR", 4],
  ["handL", BODY.r.hand],
  ["handR", BODY.r.hand],
  ["elbowL", BODY.r.elbow],
  ["elbowR", BODY.r.elbow],
  ["kneeL", BODY.r.knee],
  ["kneeR", BODY.r.knee],
  ["pelvis", 9],
  ["mid", 10],
  ["shoulderL", 6],
  ["shoulderR", 6],
  ["head", BODY.r.hand + 7],
];

export function lowestContact(sk: Skeleton, view: View): number {
  let m = Infinity;
  for (const [lm, r] of view === "side" ? CONTACTS_SIDE : CONTACTS_FRONT) m = Math.min(m, sk.pts[lm][1] - r);
  return m;
}

function rootOffset(rule: RootRule, sk0: Skeleton, view: View): Vec {
  if ("pin" in rule) {
    const p = sk0.pts[rule.pin];
    return [rule.at[0] - p[0], rule.at[1] - p[1]];
  }
  const p = sk0.pts.pelvis;
  return [rule.ground - p[0], (rule.lift ?? 0) - lowestContact(sk0, view)];
}

export function resolveAnchor(a: Anchor, sk: Skeleton, shift = 0): Vec {
  if (Array.isArray(a)) return [a[0] + shift, a[1]];
  const p = sk.pts[a.lm];
  return [p[0] + (a.dx ?? 0), a.y ?? p[1] + (a.dy ?? 0)];
}

const LIMB_KEYS: Record<"handL" | "handR" | "footL" | "footR", PoseKey[]> = {
  handL: ["shL", "elL"],
  handR: ["shR", "elR"],
  footL: ["hipL", "kneeL", "ankleL"],
  footR: ["hipR", "kneeR", "ankleR"],
};

export interface EvalOptions {
  /** Skip the floor-penetration clamp (used by the tests to detect bad poses). */
  noClamp?: boolean;
  /** Internal: place the body by its keyframes only (flightPath measures the push and the landing this way). */
  noFlight?: boolean;
}

/** The keyframe segment and the interpolated (raw) pose at time `time`. */
function interpolate(c: CompiledMotion, time: number) {
  const kfs = c.def.keyframes;
  const n = kfs.length;
  const T = c.duration;
  const t = ((time % T) + T) % T;
  let i = n - 1;
  for (let j = 0; j < n; j++) {
    const next = j + 1 < n ? c.starts[j + 1]! : T;
    if (t < next) {
      i = j;
      break;
    }
  }
  const A = kfs[i]!;
  const local = t - c.starts[i]!;
  const hold = A.hold ?? 0;
  const u = local < hold ? 0 : Math.min(1, (local - hold) / Math.max(1e-6, A.dur));
  const ease = A.ease ?? "inOut";
  const smooth = ease === "spline" || ease === "inOut";
  const w = smooth ? u : EASE[ease](u);
  const pose = smooth ? hermitePose(c, i, u) : lerpPose(A.pose, kfs[(i + 1) % n]!.pose, w);
  return { t, i, u, w, ease, pose };
}

/**
 * Where a travelling body is (pelvis x on the ground, and its lift off the floor) between two keyframes, on the same
 * smooth curve as the joints. Interpolating it in straight lines changed the body's speed abruptly at every keyframe: a
 * runner lurched forward and dropped onto each step. Null unless the keyframe and its neighbours all place the body by
 * ground position (gait), so pinned movements keep their exact contacts.
 */
function groundSpline(c: CompiledMotion, i: number, u: number): [number, number] | null {
  const kfs = c.def.keyframes;
  const n = kfs.length;
  const travel = c.def.travel ?? 0;
  const g = (j: number): [number, number] | null => {
    const r = kfs[((j % n) + n) % n]!.root;
    if (!("ground" in r)) return null;
    const lap = Math.floor(j / n);
    return [r.ground + lap * travel, r.lift ?? 0];
  };
  const dur = (j: number) => kfs[((j % n) + n) % n]!.dur;
  const p0 = g(i - 1);
  const p1 = g(i);
  const p2 = g(i + 1);
  const p3 = g(i + 2);
  if (!p0 || !p1 || !p2 || !p3) return null;
  const m1 = (dur(i - 1) + dur(i)) || 1;
  const m2 = (dur(i) + dur(i + 1)) || 1;
  const d = dur(i);
  const u2 = u * u;
  const u3 = u2 * u;
  const out: [number, number] = [0, 0];
  for (const k of [0, 1] as const) {
    const t1 = ((p2[k] - p0[k]) / m1) * d;
    const t2 = ((p3[k] - p1[k]) / m2) * d;
    out[k] = (2 * u3 - 3 * u2 + 1) * p1[k] + (u3 - 2 * u2 + u) * t1 + (-2 * u3 + 3 * u2) * p2[k] + (u3 - u2) * t2;
  }
  out[1] = Math.max(0, out[1]);
  return out;
}

const GRAVITY = 981; // cm/s²
const FOOT = 24; // heel → ball of a flat foot (as in trackSteps)

/**
 * Pelvis height of a runner at time `t` of the loop. Airborne between steps it follows a ballistic arc (gravity); on the
 * support foot it dips and rises again on one smooth curve that meets the arc with the same speed at touchdown and at
 * toe-off, so the runner never drops onto a step or stops dead.
 */
function runHeight(r: RunPath, T: number, t: number): number {
  const Ts = T / 2;
  const tf = Ts * (1 - r.stance);
  const ts = Ts * r.stance;
  const up = (r.land - r.push) / tf + (GRAVITY * tf) / 2; // launch speed at toe-off
  const down = up - GRAVITY * tf; // speed at touchdown
  const ph = ((t % Ts) + Ts) % Ts;
  if (ph >= ts) {
    const a = ph - ts;
    return r.push + up * a - (GRAVITY * a * a) / 2;
  }
  const u = ph / ts;
  const u2 = u * u;
  const u3 = u2 * u;
  return (2 * u3 - 3 * u2 + 1) * r.land + (u3 - 2 * u2 + u) * down * ts + (-2 * u3 + 3 * u2) * r.push + (u3 - u2) * up * ts;
}

/**
 * A point that keyframes place (a limb's target, the body's root, a moving piece of equipment) between keyframe `i` and
 * the next, on the same smooth curve as the joints: each coordinate a cubic Hermite with the keyframes' timing. `at(j)`
 * gives the point at keyframe j (any integer: neighbours wrap around the loop), or null when that keyframe does not
 * place it, and then the curve is not used (null). Tangents: Catmull-Rom at "spline" keyframes (dense gait tables),
 * otherwise monotone (no overshoot, zero at a turning point), zero after a hold.
 */
function keySpline(c: CompiledMotion, i: number, u: number, at: (j: number) => Vec | null): Vec | null {
  const kfs = c.def.keyframes;
  const n = kfs.length;
  const p0 = at(i - 1);
  const p1 = at(i);
  const p2 = at(i + 1);
  const p3 = at(i + 2);
  if (!p0 || !p1 || !p2 || !p3) return null;
  const K = (j: number) => kfs[((j % n) + n) % n]!;
  const d0 = Math.max(1e-6, K(i - 1).dur);
  const d1 = Math.max(1e-6, K(i).dur);
  const d2 = Math.max(1e-6, K(i + 1).dur);
  const slope = (a: number, b: number, c2: number, da: number, db: number, held: boolean, spline: boolean) => {
    if (held) return 0;
    if (spline) return (c2 - a) / (da + db);
    const s0 = (b - a) / da;
    const s1 = (c2 - b) / db;
    if (s0 * s1 <= 0) return 0;
    return (3 * (da + db)) / ((2 * db + da) / s0 + (db + 2 * da) / s1);
  };
  const u2 = u * u;
  const u3 = u2 * u;
  const out: Vec = [0, 0];
  for (const k of [0, 1] as const) {
    const t1 = slope(p0[k], p1[k], p2[k], d0, d1, (K(i).hold ?? 0) > 0, (K(i).ease ?? "inOut") === "spline") * d1;
    const t2 = slope(p1[k], p2[k], p3[k], d1, d2, (K(i + 1).hold ?? 0) > 0, (K(i + 1).ease ?? "inOut") === "spline") * d1;
    out[k] = (2 * u3 - 3 * u2 + 1) * p1[k] + (u3 - 2 * u2 + u) * t1 + (-2 * u3 + 3 * u2) * p2[k] + (u3 - u2) * t2;
  }
  return out;
}

/**
 * Where a limb pinned by inverse kinematics reaches between two keyframes. In straight lines the target kept its full
 * speed right up to a keyframe: a pressed bar arrived at lockout at speed and the solver snapped the elbow straight in a
 * frame or two (a straight limb's angle changes fastest just before it locks). On the curve the bar slows into lockout
 * and the joint eases straight, as in a real press, and passes through mid-rep keyframes without stopping. Null when a
 * neighbouring keyframe does not pin this limb (the plain blend applies).
 */
function ikSpline(c: CompiledMotion, i: number, u: number, limb: keyof NonNullable<Keyframe["ik"]>, sk: Skeleton): Vec | null {
  const kfs = c.def.keyframes;
  const n = kfs.length;
  const travel = c.def.travel ?? 0;
  return keySpline(c, i, u, (j) => {
    const a = kfs[((j % n) + n) % n]!.ik?.[limb];
    if (!a) return null;
    // A world point repeats one loop's travel further on each lap; a landmark anchor moves with the body already.
    return resolveAnchor(a, sk, Array.isArray(a) ? Math.floor(j / n) * travel : 0);
  });
}

/**
 * Where the body is placed (its root offset) between two keyframes whose placement differs: a jump's take-off, flight
 * and landing, a burpee's jump back to the feet, a step onto a box. In straight lines the body set off at full speed
 * and stopped dead at each keyframe (flying up and reversing at the top of a jump in a single frame); on the curve it
 * speeds up and slows down through them like a body carried by its own momentum. Every keyframe's placement is
 * measured on the current pose, so a change of pinned landmark between keyframes stays continuous.
 */
function rootSpline(c: CompiledMotion, i: number, u: number, sk0: Skeleton, view: View): Vec | null {
  const kfs = c.def.keyframes;
  const n = kfs.length;
  const travel = c.def.travel ?? 0;
  return keySpline(c, i, u, (j) => {
    const o = rootOffset(kfs[((j % n) + n) % n]!.root, sk0, view);
    return [o[0] + Math.floor(j / n) * travel, o[1]];
  });
}

/**
 * Where the pelvis is while the body is in the air. A jump was placed keyframe by keyframe: the body left the floor at
 * full speed in a single frame (the push before it slowed to a stop at full extension) and hit the landing at a speed
 * the landing then dropped in one frame. Here the pelvis follows one smooth path (a cubic Hermite per coordinate) from
 * the last supported keyframe through the airborne ones to the first supported one, leaving with the pelvis's real
 * speed at the end of the push and arriving with its speed at the start of the landing, so take-off and touchdown are
 * seamless. Null outside a flight (or when `noFlight`).
 */
function flightPath(c: CompiledMotion, i: number, u: number, opts: EvalOptions): Vec | null {
  const kfs = c.def.keyframes;
  const n = kfs.length;
  const K = (j: number) => kfs[((j % n) + n) % n]!;
  if (opts.noFlight || !(K(i).air || K(i + 1).air)) return null;
  let a = i;
  while (K(a).air && a > i - n) a--;
  let b = i + 1;
  while (K(b).air && b < i + 1 + n) b++;
  if (K(a).air || K(b).air) return null;
  const view = c.def.view;
  const T = c.duration;
  const travel = c.def.travel ?? 0;
  // Pelvis at keyframe j, in its own pose and placement (one loop's travel further on each lap).
  const knot = (j: number): Vec => {
    const sk = forwardKinematics(K(j).pose, view);
    const o = rootOffset(K(j).root, sk, view);
    return [sk.pts.pelvis[0] + o[0] + Math.floor(j / n) * travel, sk.pts.pelvis[1] + o[1]];
  };
  // Pelvis at time t as the keyframes place it, on the same lap as t.
  const at = (t: number): Vec => {
    const p = evaluate(c, t, { ...opts, noFlight: true }).pts.pelvis;
    return [p[0] + Math.floor(t / T) * travel, p[1]];
  };
  const startOf = (j: number) => c.starts[((j % n) + n) % n]! + Math.floor(j / n) * T;
  const h = 1 / 240;
  const tOff = startOf(a) + (K(a).hold ?? 0); // leaves the take-off keyframe after its hold
  const tLand = startOf(b);
  const vOff = ((q0: Vec, q1: Vec): Vec => [(q1[0] - q0[0]) / h, (q1[1] - q0[1]) / h])(at(tOff - h), at(tOff));
  const vLand = ((q0: Vec, q1: Vec): Vec => [(q1[0] - q0[0]) / h, (q1[1] - q0[1]) / h])(at(tLand), at(tLand + h));
  const P = (j: number) => knot(j);
  const p1 = P(i);
  const p2 = P(i + 1);
  const d = Math.max(1e-6, K(i).dur);
  // Tangent (per second) at keyframe j: the measured speeds at take-off and touchdown, monotone between neighbours
  // inside the flight (level at the top of the jump).
  const tangent = (j: number, k: 0 | 1): number => {
    if (j === a) return vOff[k];
    if (j === b) return vLand[k];
    const q0 = P(j - 1)[k];
    const q1 = P(j)[k];
    const q2 = P(j + 1)[k];
    const da = Math.max(1e-6, K(j - 1).dur);
    const db = Math.max(1e-6, K(j).dur);
    const s0 = (q1 - q0) / da;
    const s1 = (q2 - q1) / db;
    if (s0 * s1 <= 0) return 0;
    return (3 * (da + db)) / ((2 * db + da) / s0 + (db + 2 * da) / s1);
  };
  const u2 = u * u;
  const u3 = u2 * u;
  const out: Vec = [0, 0];
  for (const k of [0, 1] as const)
    out[k] = (2 * u3 - 3 * u2 + 1) * p1[k] + (u3 - 2 * u2 + u) * tangent(i, k) * d + (-2 * u3 + 3 * u2) * p2[k] + (u3 - u2) * tangent(i + 1, k) * d;
  return out;
}

/** Drawing order of the prop layers, back to front. */
const LAYER_DEPTH: Record<NonNullable<PropDef["layer"]>, number> = { back: 0, far: 1, mid: 2, near: 3, front: 4 };

/** Seconds by which the head trails the torso, and (in travelling movements) the forearms trail the upper arms. */
const LAG_NECK = 0.07;
const LAG_ELBOW = 0.05;

/** Compute the frame at time `t` seconds (wrapped to the loop). */
export function evaluate(c: CompiledMotion, time: number, opts: EvalOptions = {}): Frame {
  const { def } = c;
  const kfs = def.keyframes;
  const n = kfs.length;
  const T = c.duration;
  const { t, i, u, w, ease, pose: raw } = interpolate(c, time);
  const A = kfs[i]!;
  const B = kfs[(i + 1) % n]!;
  const wrap = i === n - 1;
  const travel = def.travel ?? 0;

  let pose: Pose = { ...raw };
  // Follow-through: the head settles a moment after the torso moves; a runner's forearms swing a moment after the
  // upper arms. (Hands placed by inverse kinematics are re-solved below, so contacts are kept.)
  pose.neck = interpolate(c, time - LAG_NECK).pose.neck;
  if (travel) {
    const lag = interpolate(c, time - LAG_ELBOW).pose;
    pose.elL = lag.elL;
    pose.elR = lag.elR;
  }
  // Breathing: the chest rises and falls a little (a whole number of breaths per loop, so the loop stays seamless),
  // so a held position is never a frozen one.
  if (def.view === "side") {
    const breaths = Math.max(1, Math.round(T / 3.4));
    const b = Math.sin((2 * Math.PI * breaths * t) / T);
    pose.spine += 0.7 * b;
    pose.neck -= 0.45 * b;
  }

  // Knees never hyperextend (spline overshoot guard).
  if (pose.kneeL < 0) pose.kneeL = 0;
  if (pose.kneeR < 0) pose.kneeR = 0;
  const view = def.view;
  const sk0 = forwardKinematics(pose, view);
  const oA = rootOffset(A.root, sk0, view);
  const oB = rootOffset(B.root, sk0, view);
  if (wrap) oB[0] += travel;
  let offset = lerpV(oA, oB, w);
  if ((ease === "spline" || ease === "inOut") && (oA[0] !== oB[0] || oA[1] !== oB[1])) offset = rootSpline(c, i, u, sk0, view) ?? offset;
  const gs = (ease === "spline" || ease === "inOut") && (A.hold ?? 0) === 0 ? groundSpline(c, i, u) : null;
  if (gs) offset = [gs[0] - sk0.pts.pelvis[0], gs[1] - lowestContact(sk0, view)];
  const fl = flightPath(c, i, u, opts);
  if (fl) offset = [fl[0] - sk0.pts.pelvis[0], fl[1] - sk0.pts.pelvis[1]];
  const run = def.run && view === "side" ? def.run : null;
  const x0 = kfs[0] && "ground" in kfs[0].root ? kfs[0].root.ground : 0;
  // Running: even forward speed and the smooth up-and-down path (see runHeight).
  const runOffset = (p: Pose, at: number): Vec => {
    const s0 = forwardKinematics(p, view);
    return [x0 + (travel * at) / T - s0.pts.pelvis[0], runHeight(run!, T, at) - s0.pts.pelvis[1]];
  };
  if (run) offset = runOffset(pose, t);
  let sk = forwardKinematics(pose, view, offset);
  if (run) {
    // The support foot stays where it landed: the leg reaches it (inverse kinematics) as the body passes over it.
    // The hold fades in over the last few hundredths of a second before touchdown and out after toe-off, so the foot
    // settles onto the floor and peels off it instead of jumping between where the stride table has it and the plant.
    const Ts = T / 2;
    const stanceT = Ts * run.stance;
    const fade = 0.1;
    const hold = (side: "L" | "R", land: number, k: number, onFloor: boolean) => {
      if (k <= 0) return;
      const atLand = interpolate(c, land % T).pose;
      const heel = forwardKinematics(atLand, view, runOffset(atLand, land)).pts[`heel${side}`][0];
      const h = sk.pts[`heel${side}`];
      const b = sk.pts[`ball${side}`];
      // The foot rolls from heel to ball: whichever is lower is on the floor, at its planted spot.
      const onHeel = h[1] <= b[1];
      const contact = onHeel ? h : b;
      const plant = onHeel ? heel : heel + FOOT;
      const a = sk.pts[`ankle${side}`];
      // While fading in or out only the foot's position along the floor is eased; it meets the floor on its own at
      // touchdown (the body is at landing height then) and leaves it on its own after toe-off.
      const dy = onFloor ? -contact[1] : Math.max(0, -contact[1]);
      pose = applyLimbIK(pose, view, sk, `foot${side}`, [a[0] + k * (plant - contact[0]), a[1] + dy]);
      sk = forwardKinematics(pose, view, offset);
    };
    const side = t < Ts ? "R" : "L";
    const land = side === "R" ? 0 : Ts;
    const since = t - land;
    hold(side, land, since < stanceT ? 1 : since < stanceT + fade ? 1 - EASE.inOut((since - stanceT) / fade) : 0, since < stanceT);
    const until = land + Ts - t;
    if (until < fade) hold(side === "R" ? "L" : "R", land + Ts, EASE.inOut(1 - until / fade), false);
  }

  // Inverse kinematics for limbs pinned to targets.
  const limbs = new Set([...Object.keys(A.ik ?? {}), ...Object.keys(B.ik ?? {})]) as Set<keyof NonNullable<Keyframe["ik"]>>;
  if (limbs.size) {
    let p2 = pose;
    for (const limb of limbs) {
      const ta = A.ik?.[limb];
      const tb = B.ik?.[limb];
      if (ta && tb) {
        const smooth = (A.ease ?? "inOut") === "spline" || (A.ease ?? "inOut") === "inOut";
        const target = (smooth && ikSpline(c, i, u, limb, sk)) || lerpV(resolveAnchor(ta, sk), resolveAnchor(tb, sk, wrap ? travel : 0), w);
        p2 = applyLimbIK(p2, view, sk, limb, target);
      } else {
        const anchor = (ta ?? tb)!;
        const solved = applyLimbIK(p2, view, sk, limb, resolveAnchor(anchor, sk, tb && wrap ? travel : 0));
        const k = ta ? 1 - w : w;
        const next = { ...p2 };
        for (const key of LIMB_KEYS[limb]) next[key] = lerp(p2[key], solved[key], k);
        p2 = next;
      }
    }
    pose = p2;
    sk = forwardKinematics(pose, view, offset);
  }

  let lifted = 0;
  if (!opts.noClamp) {
    // Feet and hands slide along the floor instead of passing through it (only that limb moves). From the first
    // hundredth of a centimetre: with a 0.5 cm dead band, a hand dipping into the floor first lifted the whole body,
    // then at 0.5 cm the arm took over and the body dropped back by half a centimetre in one frame (a visible pop).
    if (view === "side") {
      const pinned = (rule: RootRule) => ("pin" in rule ? rule.pin : "");
      // A limb counts as pinned only when both keyframes pin it (mid-blend it is free to be corrected).
      const footPinned = (s: "L" | "R") => [pinned(A.root), pinned(B.root)].every((p) => /^(heel|ball|toe|sole|ankle|shin|kneeCap)/.test(p) && p.endsWith(s));
      let changed = false;
      for (const s of ["L", "R"] as const) {
        const low = Math.min(sk.pts[`heel${s}`][1], sk.pts[`ball${s}`][1], sk.pts[`toe${s}`][1]);
        const isPinned = footPinned(s);
        if (low < -0.01 && !isPinned) {
          const a = sk.pts[`ankle${s}`];
          pose = applyLimbIK(pose, view, sk, `foot${s}`, [a[0], a[1] - low]);
          changed = true;
        }
        const h = sk.pts[`hand${s}`][1] - BODY.r.hand;
        if (h < -0.01 && !(pinned(A.root) === `hand${s}` && pinned(B.root) === `hand${s}`)) {
          const hp = sk.pts[`hand${s}`];
          pose = applyLimbIK(pose, view, sk, `hand${s}`, [hp[0], hp[1] - h]);
          changed = true;
        }
      }
      if (changed) sk = forwardKinematics(pose, view, offset);
    }
    const low = lowestContact(sk, view);
    if (low < -0.01) {
      lifted = -low;
      offset = [offset[0], offset[1] - low];
      sk = forwardKinematics(pose, view, offset);
    }
  }

  const props: ResolvedProp[] = (def.props ?? []).map((pd) => {
    const a1 = A.props?.[pd.id] ?? pd.at;
    const b1 = B.props?.[pd.id] ?? pd.at;
    const pa = resolveAnchor(a1, sk);
    const pb = resolveAnchor(b1, sk, wrap && Array.isArray(b1) && b1 !== pd.at ? travel : 0);
    // Equipment moved by the keyframes (a thrown ball, a stone lifted onto a platform) follows the same smooth curve.
    const curve =
      a1 !== b1 && (ease === "spline" || ease === "inOut")
        ? keySpline(c, i, u, (j) => {
            const a = kfs[((j % n) + n) % n]!.props?.[pd.id] ?? pd.at;
            return resolveAnchor(a, sk, Array.isArray(a) && a !== pd.at ? Math.floor(j / n) * travel : 0);
          })
        : null;
    const at = a1 === b1 ? pa : (curve ?? lerpV(pa, pb, w));
    // A layer change: drawn in the deeper layer, with a copy in the nearer one fading in (coming forward) or out
    // (going back) over the middle 40% of the move.
    const la = A.layers?.[pd.id] ?? pd.layer ?? "near";
    const lb = B.layers?.[pd.id] ?? pd.layer ?? "near";
    let layer = (w < 0.5 ? A : B).layers?.[pd.id];
    let fade: ResolvedProp["fade"];
    if (la !== lb) {
      const k = Math.min(1, Math.max(0, (w - 0.3) / 0.4));
      const s = k * k * (3 - 2 * k);
      const forward = LAYER_DEPTH[lb] > LAYER_DEPTH[la];
      layer = forward ? la : lb;
      fade = { layer: forward ? lb : la, alpha: forward ? s : 1 - s };
      if (fade.alpha <= 0) fade = undefined;
      else if (fade.alpha >= 1) {
        layer = fade.layer;
        fade = undefined;
      }
    }
    return { def: pd, at, to: pd.to ? resolveAnchor(pd.to, sk) : undefined, layer, ...(fade ? { fade } : {}) };
  });

  // Perspective (opt-in, only for motions whose keyframes set `zoom`): the figure's drawing scale, on the same curve.
  let zoom: Frame["zoom"];
  if (A.zoom !== undefined || B.zoom !== undefined) {
    const zc = ease === "spline" || ease === "inOut" ? keySpline(c, i, u, (j) => [kfs[((j % n) + n) % n]!.zoom ?? 1, 0]) : null;
    zoom = { s: zc ? zc[0] : lerp(A.zoom ?? 1, B.zoom ?? 1, w), x: def.zoomAt ?? 0 };
  }

  // Facing -x (opt-in): the landmarks mirrored about the pelvis; the renderer draws the figure mirrored to match.
  let pts = sk.pts;
  let flipX: number | undefined;
  if (A.facing === -1) {
    flipX = sk.pts.pelvis[0];
    const cx = flipX;
    pts = Object.fromEntries(Object.entries(sk.pts).map(([k, v]) => [k, [2 * cx - v[0], v[1]]])) as Frame["pts"];
  }

  return {
    view,
    pose,
    pts,
    seg: sk.seg,
    props,
    alpha: lerp(A.alpha ?? 1, B.alpha ?? 1, w),
    cameraX: travel * (t / T) + (A.cam !== undefined || B.cam !== undefined ? lerp(A.cam ?? 0, B.cam ?? 0, w) : 0),
    t,
    lifted,
    ...(def.legsInFront ? { legsInFront: true } : {}),
    ...(def.armDepth ? { armDepth: true } : {}),
    ...(zoom ? { zoom } : {}),
    ...(flipX !== undefined ? { flipX } : {}),
    ...(A.turn !== undefined || B.turn !== undefined ? { turn: lerp(A.turn ?? 1, B.turn ?? 1, w) } : {}),
  };
}

/** The frame used for still images (reduced motion, thumbnails). */
export function stillFrame(c: CompiledMotion): Frame {
  return evaluate(c, (c.def.stillPhase ?? 0.5) * c.duration);
}

/** World-space bounds of the figure and its equipment over the loop (relative to the camera). */
export function motionBounds(c: CompiledMotion, samples = 48): { x0: number; x1: number; y0: number; y1: number } {
  if (c.def.frame) return { ...c.def.frame };
  let x0 = Infinity;
  let x1 = -Infinity;
  let y0 = 0;
  let y1 = -Infinity;
  for (let s = 0; s < samples; s++) {
    const f = evaluate(c, (s / samples) * c.duration);
    // A figure drawn in perspective (frame.zoom) is framed where it is drawn.
    const z = f.zoom;
    const pts: Vec[] = z ? Object.values(f.pts).map((p) => [z.x + (p[0] - z.x) * z.s, p[1] * z.s] as Vec) : Object.values(f.pts);
    for (const p of pts) {
      x0 = Math.min(x0, p[0] - f.cameraX - 12);
      x1 = Math.max(x1, p[0] - f.cameraX + 12);
      y1 = Math.max(y1, p[1] + 14);
      y0 = Math.min(y0, p[1] - 4);
    }
    for (const pr of f.props) {
      const b = propExtent(pr, f.view);
      if (!b) continue;
      x0 = Math.min(x0, b[0] - f.cameraX);
      x1 = Math.max(x1, b[2] - f.cameraX);
      y0 = Math.min(y0, b[1]);
      y1 = Math.max(y1, b[3]);
    }
  }
  return { x0, x1, y0, y1 };
}

/**
 * A side-view barbell as the athlete look draws it (props-athlete.ts barAcross): seen with the camera's yaw, its near
 * half (plates scaled 1.08) reaches about 85 cm toward the viewer, which lands 24 cm behind the lifter on screen, and the
 * far half (0.86) 19 cm ahead. Framing only the bar's centre let the near plates run off the picture's edge (a skull
 * crusher's bar behind the head was cut in half at the bottom of the rep).
 */
const BAR_END = 85;
const BAR_NEAR = 1.08;
const BAR_FAR = 0.86;

/** Rough extent of a prop for framing: [x0, y0, x1, y1] or null to ignore (very large scenery). */
function propExtent(p: ResolvedProp, view: View = "side"): [number, number, number, number] | null {
  const { def, at } = p;
  const s = def.size ?? 0;
  switch (def.kind) {
    case "wall":
    case "cableTower":
    case "rack":
    case "pullupBar":
    case "mat":
    case "floorMat":
    case "ladder":
    case "hurdleLine":
    case "courseMap":
    case "cable":
    case "band":
    case "rope":
    case "battleRope":
      return null;
    case "barbell":
    case "plate":
    case "log":
    case "stone": {
      const r = s || 22.5;
      if (def.kind === "barbell" && def.variant === "front") return [at[0] - 110, at[1] - r, at[0] + 110, at[1] + r];
      if (def.kind === "barbell" && view === "side" && (!def.variant || def.variant === "axle")) {
        const near = at[0] + yawShift(BAR_END) * BAR_NEAR;
        const far = at[0] - yawShift(BAR_END) * BAR_FAR;
        return [Math.min(near - r * BAR_NEAR, at[0] - r), at[1] - r * BAR_NEAR, Math.max(far + r * BAR_FAR, at[0] + r), at[1] + r * BAR_NEAR];
      }
      return [at[0] - r, at[1] - r, at[0] + r, at[1] + r];
    }
    default: {
      const w = def.w ?? 30;
      const h = def.h ?? 30;
      return [at[0] - w / 2, at[1] - 2, at[0] + w / 2, at[1] + h];
    }
  }
}

/**
 * How far to each side a piece of fixed equipment beside the athlete reaches: [x0, x1] in cm, as the athlete look draws
 * it (props-athlete.ts, props-athlete-gear.ts; yaw included) with 2 cm to spare. null for what is not a piece of
 * equipment standing in the picture:
 *   - a cable, band or rope: a line that leads to its anchor, in the picture or out of it;
 *   - a thin mat seen from the side and a mat floor (a floorMat with seams): the ground the athlete is on;
 *   - the floor markings of a drill, which scroll past a camera that follows the athlete.
 */
function sceneryReach(p: ResolvedProp, view: View): [number, number] | null {
  const { def, at } = p;
  const x = at[0];
  switch (def.kind) {
    case "rack":
      // Base 72 cm long; the safety pins, where fitted (def.h), 87 cm.
      return def.h ? [x - 46, x + 46] : [x - 38, x + 38];
    case "cableTower":
      return [x - 26, x + 26];
    case "pullupBar":
      // The frame stands behind the bar; the bar itself runs toward and away from the viewer.
      return view === "side" ? [x - (def.w ?? 45), x + 19] : [x - (def.w ?? 45) - 4, x + 5];
    case "wall":
      // The face of the wall and a little of the wall itself (it fades out behind that).
      return def.variant === "left" ? [x - 8, x] : [x, x + 8];
    case "floorMat": {
      if (def.size) return null;
      const a = ((def.angle ?? 0) * Math.PI) / 180;
      const half = (Math.abs((def.w ?? 200) * Math.cos(a)) + Math.abs((def.h ?? 80) * Math.sin(a))) / 2 + 2;
      return [x - half, x + half];
    }
    default:
      return null;
  }
}

const reachCache = new WeakMap<CompiledMotion, [number, number][]>();

/**
 * The sideways reach of each piece of fixed equipment beside the athlete over the loop (relative to the camera, like
 * motionBounds): a rack, a cable tower, a pull-up frame, the face of a wall, a mat seen from above. The frame is not
 * fitted to these (motionBounds leaves them out: a tower is taller than the athlete, and fitting to it would only make
 * the athlete small); render.ts stageBounds uses them so that none is cut in half by the side of a picture.
 */
export function sceneryReaches(c: CompiledMotion, samples = 24): [number, number][] {
  const kept = reachCache.get(c);
  if (kept) return kept;
  const byId = new Map<string, [number, number]>();
  for (let s = 0; s < samples; s++) {
    const f = evaluate(c, (s / samples) * c.duration);
    f.props.forEach((pr, i) => {
      const r = sceneryReach(pr, f.view);
      if (!r) return;
      const key = pr.def.id ?? String(i);
      const had = byId.get(key);
      const a = r[0] - f.cameraX;
      const b = r[1] - f.cameraX;
      byId.set(key, had ? [Math.min(had[0], a), Math.max(had[1], b)] : [a, b]);
    });
  }
  const out = [...byId.values()];
  reachCache.set(c, out);
  return out;
}

/** Utility for tests / previews: sample the loop at `n` evenly spaced times. */
export function sampleFrames(c: CompiledMotion, n: number, opts?: EvalOptions): Frame[] {
  return Array.from({ length: n }, (_, k) => evaluate(c, (k / n) * c.duration, opts));
}

