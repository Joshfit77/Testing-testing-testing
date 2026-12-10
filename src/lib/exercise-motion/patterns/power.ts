import { BODY, ankleForSole } from "../skeleton";
import {
  armsLocal,
  both,
  keys,
  mix,
  pose,
  stanceLegs,
  trackSteps,
  worldPts,
  type Anchor,
  type KeySpec,
  type MotionDef,
  type Pose,
  type PropDef,
  type RootRule,
  type StepFrame,
  type Vec,
} from "../build";
import { pullPose, squatPose } from "./lower";
import { handsTo, legsTo } from "./upper";


const ARM = BODY.upperArm + BODY.forearm;
/** Feet pinned at the ball so heels can rise (flat foot: ball sits 11 cm ahead of mid-foot). */
const BALL = (x = 11, y = 0): RootRule => ({ pin: "ballR", at: [x, y] });
const k = (pose: Pose, dur: number, extra: Partial<KeySpec> = {}): KeySpec => ({ pose, dur, ease: "inOut", ...extra });

function armsUp(p: Pose, a = 175): Pose {
  const T2 = p.trunk + p.spine;
  return { ...p, shL: a + T2, shR: a + T2, elL: 4, elR: 4 };
}
function armsBack(p: Pose, a = -40): Pose {
  const T2 = p.trunk + p.spine;
  return { ...p, shL: a + T2, shR: a + T2, elL: 6, elR: 6 };
}

const standP = () => armsLocal(pose({ ...stanceLegs(1, 3, 2) }), [-2, -28], [6, -56]);

/** Countermovement jumps: onto a box, forward (broad jump), with a trap bar, pogo hops. */
export function jump(id: string, label: string, kind: "box" | "broad" | "trap-bar" | "pogo" | "tuck"): MotionDef {
  if (kind === "pogo") {
    const p = pose({ ...stanceLegs(2, 6, 2), ...both({ sh: 10, el: 30 }) });
    const off = { ...p, ...both({ ankle: -30, knee: 4 }) };
    const touch = { ...p, ...both({ ankle: -18, knee: 4 }) };
    return {
      id,
      view: "side",
      label,
      // A short, springy contact: the heels sink a little and the ankles drive the body straight back up (the push
      // speeds up into take-off), a low flight, and a touchdown that the ankles absorb.
      keyframes: keys(BALL(), [
        k(touch, 0.07, { ease: "out" }),
        k(p, 0.07, { ease: "in" }),
        k(touch, 0.13, {}),
        k(off, 0.13, { root: BALL(11, 8), air: true }),
      ]),
      props: [],
      stillPhase: 0.4,
    };
  }
  const dip = armsBack(squatPose(0.42, { id, label, load: "arms-forward" }), -50);
  const drive = armsUp(pose({ ...stanceLegs(-6, 2, 4), ...both({ ankle: -30 }) }), 160);
  const tuck = armsUp(pose({ trunk: 18, ...both({ hip: 95, knee: 120, ankle: -10 }) }), 70);
  const land = armsLocal(squatPose(0.38, { id, label, load: "arms-forward" }), [12, -14], [40, -10]);
  const stand = standP();
  if (kind === "trap-bar") {
    const hold = (p: Pose) => {
      const T2 = p.trunk + p.spine;
      return { ...p, shL: T2 + 2, shR: T2 + 2, elL: 2, elR: 2 };
    };
    const d = hold(pullPose(55, { id, label }));
    const st = hold(pose({ ...stanceLegs(1, 3, 2) }));
    const up = hold({ ...st, ...both({ ankle: -32 }) });
    const touch = hold({ ...st, ...both({ ankle: -14, knee: 8, hip: 10 }) });
    return {
      id,
      view: "side",
      label,
      // Dip, a push that speeds up into take-off on the toes, one flight, a touchdown on the balls of the feet that the
      // hips and knees absorb, and a stand.
      keyframes: keys(BALL(), [
        k(st, 0.5, { hold: 0.4 }),
        k(d, 0.24, { ease: "in" }),
        k(up, 0.2),
        k(up, 0.2, { root: BALL(11, 18), air: true }),
        k(touch, 0.2, { ease: "out" }),
        k(hold(pullPose(65, { id, label })), 0.5, { hold: 0.2 }),
      ]),
      props: [{ id: "bar", kind: "trapBar", at: { lm: "hands" }, layer: "front" }],
      stillPhase: 0.45,
    };
  }
  const dist = kind === "box" ? 64 : kind === "broad" ? 170 : 0;
  const boxH = kind === "box" ? 50 : 0;
  const peak: RootRule = { pin: "soleR", at: [dist * 0.5, boxH + 26] };
  const landRoot: RootRule = { pin: "soleR", at: [dist, boxH] };
  const start: RootRule = BALL();
  // The push speeds up into take-off (full extension on the toes), the body flies on one smooth path through the
  // tuck, touches down with the legs reaching for the landing and absorbs it into the quarter squat.
  const touch = armsLocal(squatPose(0.12, { id, label, load: "arms-forward" }), [20, -10], [44, 0]);
  const specs: KeySpec[] = [
    k(stand, 0.5, { hold: 0.5, root: start }),
    k(dip, 0.3, { root: start, ease: "in" }),
    k(drive, 0.18, { root: start }),
    k(tuck, 0.22, { root: peak, air: true }),
    k(touch, 0.22, { root: landRoot, ease: "out" }),
    k(land, 0.4, { root: landRoot, hold: 0.25 }),
    k(stand, 0.4, { root: landRoot, hold: 0.4 }),
    k(stand, 0.01, { root: landRoot, alpha: 0 }),
    k(stand, 0.35, { root: start, alpha: 0 }),
  ];
  // Fade back to the start position.
  specs[6]!.dur = 0.35;
  const props: PropDef[] = kind === "box" ? [{ id: "box", kind: "box", at: [dist + 4, 0], w: 62, h: boxH, layer: "back" }] : [{ id: "line", kind: "hurdleLine", at: [-14, 0], w: 6, layer: "back" }];
  return { id, view: "side", label, keyframes: keys(start, specs), props, stillPhase: 0.32 };
}

/** Power clean (optionally followed by a press: axle / log handled in upper.ts). */
export function powerClean(id: string, label: string): MotionDef {
  const floor = pullPose(22.5, { id, label });
  const knee = pullPose(52, { id, label });
  const ext = (() => {
    const p = pose({ ...stanceLegs(-8, 4, -6), ...both({ ankle: -30 }) });
    const T2 = p.trunk;
    return { ...p, shL: T2 + 8, shR: T2 + 8, elL: 6, elR: 6, neck: -6 };
  })();
  const pull = (() => {
    const p = pose({ ...stanceLegs(-6, 4, -4), ...both({ ankle: -26 }) });
    return armsLocal(p, [-6, 2], [8, -4]);
  })();
  const hang = (() => {
    const p = pose({ ...stanceLegs(2, 6, 2) });
    return { ...p, shL: p.trunk + 6, shR: p.trunk + 6, elL: 6, elR: 6, neck: 0 };
  })();
  const chestLow = armsLocal(pose({ ...stanceLegs(2, 6, 1) }), [3, -30], [20, -12]);
  const catchP = squatPose(0.32, { id, label, load: "front" });
  const stand = squatPose(0, { id, label, load: "front" });
  return {
    id,
    view: "side",
    label,
    keyframes: keys(BALL(), [
      k(floor, 0.5, { hold: 0.5, ease: "in", props: { bar: { lm: "hands" } } }),
      k(knee, 0.22, { ease: "linear", props: { bar: { lm: "hands" } } }),
      k(ext, 0.14, { ease: "linear", props: { bar: { lm: "hands" } } }),
      // The turnover: elbows whip round under the bar, fast but accelerating from the pull (not at full speed at once).
      k(pull, 0.22, { props: { bar: { lm: "hands" } } }),
      k(catchP, 0.6, { hold: 0.25, props: { bar: { lm: "rack" } } }),
      k(stand, 0.15, { hold: 0.35, props: { bar: { lm: "rack" } } }),
      // Lowering (each key's time is to the next key): the bar rolls off the shoulders into the hands, drops down the
      // front of the chest with the elbows coming down (close to the body, not swung out on straight arms), reaches arm's
      // length while still standing tall, and only then do the hips hinge back. Leaning forward with the bar still
      // racked brought the jaw into it.
      k(stand, 0.3, { props: { bar: { lm: "hands" } } }),
      k(chestLow, 0.3, { props: { bar: { lm: "hands" } } }),
      k(hang, 0.45, { props: { bar: { lm: "hands" } } }),
      k(mix(hang, knee, 0.3), 0.6, { props: { bar: { lm: "hands" } } }),
    ]),
    props: [{ id: "bar", kind: "barbell", at: { lm: "hands" }, layer: "front" }],
    stillPhase: 0.36,
  };
}

/** Medicine-ball slam and scoop toss (side view). */
export function medBall(id: string, label: string, kind: "slam" | "scoop"): MotionDef {
  if (kind === "slam") {
    const top = armsUp(pose({ ...stanceLegs(-4, 2, -6), ...both({ ankle: -16 }) }), 178);
    const slam = (() => {
      const p = pose({ ...stanceLegs(12, 40, 55), neck: -20 });
      const T2 = p.trunk;
      return { ...p, shL: T2 + 70, shR: T2 + 70, elL: 6, elR: 6 };
    })();
    // Follow-through: the hinge deepens and the arms carry on towards the floor after the ball leaves the hands.
    const follow = (() => {
      const p = pose({ ...stanceLegs(16, 56, 66), neck: -22 });
      return { ...p, shL: p.trunk + 46, shR: p.trunk + 46, elL: 8, elR: 8 };
    })();
    const W = worldPts(slam, { pin: "soleR", at: [0, 0] });
    const floorPt: Vec = [W.handR[0] + 6, 12];
    const pick = (() => {
      let p = squatPose(0.72, { id, label, load: "arms-forward" });
      p = handsTo(p, { pin: "soleR", at: [0, 0] }, [floorPt[0], 12 + 10]);
      return p;
    })();
    return {
      id,
      view: "side",
      label,
      keyframes: keys(BALL(), [
        // The slam speeds up to the release and the body follows through after it, slowing as it sinks towards the
        // pick-up (it used to arrive at the release at full speed and stop dead there).
        k(top, 0.36, { hold: 0.2, props: { ball: { lm: "hands", dy: 4 } } }),
        k(slam, 0.22, { props: { ball: { lm: "hands", dy: -6 } } }),
        k(follow, 0.3, { props: { ball: floorPt } }),
        k(pick, 0.55, { props: { ball: [floorPt[0], 22] } }),
        k(pick, 0.6, { props: { ball: { lm: "hands", dy: -2 } } }),
      ]),
      props: [{ id: "ball", kind: "medball", at: { lm: "hands" }, layer: "front" }],
      planted: ["L", "R"],
      footGrounded: true,
      stillPhase: 0.12,
    };
  }
  const low = (() => {
    let p = squatPose(0.6, { id, label, load: "arms-forward" });
    const T2 = p.trunk;
    p = { ...p, shL: T2 + 10, shR: T2 + 10, elL: 4, elR: 4 };
    return p;
  })();
  const throwP = armsUp(pose({ ...stanceLegs(-6, 2, -10), ...both({ ankle: -28 }) }), 150);
  return {
    id,
    view: "side",
    label,
    keyframes: keys(BALL(), [
      // The scoop speeds up to the release and the body follows through onto the toes, slowing to a stop (it used to
      // reach the release at full speed and stop dead there).
      k(low, 0.3, { hold: 0.3, ease: "in", props: { ball: { lm: "hands", dy: -4 } } }),
      k(mix(low, throwP, 0.62), 0.22, { ease: "out", props: { ball: { lm: "hands", dy: 4 } } }),
      k(throwP, 0.5, { props: { ball: [150, 215] } }),
      k(standP(), 0.5, { props: { ball: [70, 225] }, ease: "in" }),
      k(standP(), 0.5, { props: { ball: { lm: "hands", dy: -2 } } }),
    ]),
    props: [{ id: "ball", kind: "medball", at: { lm: "hands" }, layer: "front" }],
    stillPhase: 0.15,
  };
}

/** Strongman / sandbag pick-ups: floor → lap → extend → load (shoulder or platform). */
export function loadObject(id: string, label: string, kind: "stone" | "sandbag-platform" | "sandbag-shoulder"): MotionDef {
  const root: RootRule = { pin: "soleR", at: [0, 0] };
  const stone = kind === "stone";
  const r = stone ? 23 : 15;
  const toPlatform = kind !== "sandbag-shoulder";
  // For a platform load the object starts between the feet (straddled), behind the platform's front edge.
  const floorObj: Vec = [toPlatform ? 4 : 22, r];
  const hinge = (() => {
    let p = pose({ ...stanceLegs(16, 80, 62), spine: 18, neck: -16 });
    p = handsTo({ ...p, ...both({ armD: 40 }) }, root, [floorObj[0] + 4, floorObj[1] - 8]);
    return p;
  })();
  const lap = (() => {
    let p = pose({ ...stanceLegs(26, 112, 30), spine: 10, neck: -6 });
    const W = worldPts(p, root);
    p = handsTo({ ...p, ...both({ armD: 40 }) }, root, [W.kneeR[0] - 2, W.kneeR[1] + 2]);
    return p;
  })();
  const lapObj: Anchor = { lm: "thighR", dx: 4, dy: r + 4 };
  // Standing tall with the object hugged high against the chest (pressed into it, not held out at arm's length).
  const extend = armsLocal(pose({ ...stanceLegs(4, 10, -8) }), [14, -24], [22, -6]);
  const chestObj: Anchor = { lm: "chest", dx: r * 0.7, dy: 0 };
  // Straddled on the floor, the near leg is in front of it.
  const floorLayer = toPlatform ? { obj: "mid" as const } : undefined;
  const specs: KeySpec[] = [k(hinge, 0.7, { hold: 0.5, props: { obj: floorObj }, layers: floorLayer }), k(lap, 0.8, { hold: 0.3, props: { obj: lapObj } })];
  // Once off the floor the object is hugged: in front of the torso and the near leg, behind the near arm wrapped round
  // it (drawn in front of everything, it hid the near arm and hand holding it).
  const held = toPlatform ? "near" : "front";
  const props: PropDef[] = [
    stone ? { id: "obj", kind: "stone", at: floorObj, size: r, layer: held } : { id: "obj", kind: "sandbag", at: floorObj, w: 44, h: 28, layer: held },
  ];
  if (kind === "sandbag-shoulder") {
    // Pop: the bag rises past the chest, then lands on the far shoulder (drawn behind the head) with both hands steadying it.
    const popObj: Anchor = { lm: "chest", dx: 10, dy: 12 };
    const shoulderObj: Anchor = { lm: "shoulder", dx: -2, dy: 9 };
    const top = armsLocal(pose({ ...stanceLegs(1, 3, 0) }), [-4, -16], [4, 14]);
    specs.push(
      k(extend, 0.35, { props: { obj: popObj } }),
      k(top, 0.8, { hold: 0.6, props: { obj: shoulderObj }, layers: { obj: "mid" } }),
      k(standP(), 0.6, { props: { obj: [26, r] } }),
      k(hinge, 0.5, { props: { obj: floorObj }, alpha: 1 }),
    );
  } else {
    // The platform stands just in front of the toes at about chest height, so the object rolls from the chest onto it.
    const We = worldPts(extend, root);
    const held: Vec = [We.chest[0] + r * 0.7, We.chest[1]];
    // Top just below the hugged object; front edge a few centimetres past the toes.
    const platH = Math.round(held[1] - r - 3);
    const edge = Math.max(We.toeR[0] + 6, floorObj[0] + r + 3);
    const topObj: Vec = [Math.max(held[0] + 8, edge + r * 0.5), platH + r];
    const platW = 44;
    // Hips driven through with a slight lean back, hands pushing on the back of the object as it lands.
    const load = handsTo({ ...pose({ ...stanceLegs(2, 6, -6) }), ...both({ armD: 30 }) }, root, [topObj[0] - r * 0.8, topObj[1] + r * 0.35]);
    specs.push(
      k(extend, 0.6, { hold: 0.2, props: { obj: chestObj } }),
      k(load, 0.5, { hold: 0.3, props: { obj: topObj } }),
      k(standP(), 0.4, { hold: 0.4, props: { obj: topObj } }),
      k(standP(), 0.3, { props: { obj: topObj }, alpha: 0 }),
      k(hinge, 0.3, { props: { obj: floorObj }, layers: floorLayer, alpha: 0 }),
    );
    props.unshift({ id: "plat", kind: "platform", at: [edge + platW / 2, 0], w: platW, h: platH, layer: "back" });
  }
  return { id, view: "side", label, keyframes: keys(root, specs), props, planted: ["L", "R"], footGrounded: true, stillPhase: 0.3 };
}

// -------------------------------------------------------------------------------------- Conditioning

/** Burpee family: squat thrust (jump or step back), sprawl. */
export function burpee(id: string, label: string, kind: "jump" | "step" | "sprawl"): MotionDef {
  const feet: RootRule = { pin: "soleR", at: [0, 0] };
  const stand = kind === "sprawl" ? armsLocal(pose({ ...stanceLegs(14, 38, 22), neck: -14 }), [16, -10], [30, 8]) : standP();
  const squat = (() => {
    const p = pose({ ...stanceLegs(30, 128, 52), neck: -20 });
    const W = worldPts(p, feet);
    return { p: handsTo(p, feet, [W.kneeR[0] + 12, BODY.r.hand]), hand: [W.kneeR[0] + 12, BODY.r.hand] as Vec };
  })();
  const hand = squat.hand;
  const handsRoot: RootRule = { pin: "handR", at: hand };
  const plank = (() => {
    // Body angle chosen so the toes reach the floor with the hands under the shoulders.
    const mk = (T: number) => {
      const p = pose({ trunk: T, spine: kind === "sprawl" ? -20 : 0, neck: kind === "sprawl" ? -26 : -6, ...both({ hip: kind === "sprawl" ? -6 : 0, knee: 0, ankle: -82 + T }) });
      const T2 = p.trunk + p.spine;
      return { ...p, shL: T2 + 2, shR: T2 + 2, elL: 2, elR: 2 };
    };
    let best = mk(70);
    let err = Infinity;
    for (let t = 50; t <= 89; t += 0.25) {
      const W = worldPts(mk(t), handsRoot);
      const e = Math.abs(Math.min(W.toeL[1], W.ballL[1]));
      if (e < err) {
        err = e;
        best = mk(t);
      }
    }
    return best;
  })();
  const specs: KeySpec[] = [k(stand, 0.4, { hold: 0.2, root: feet }), k(squat.p, 0.35, { root: feet, ik: { handL: hand, handR: hand } })];
  // Weight on the hands with the hips high: the in-between position as the feet jump / step back.
  const kick = (() => {
    const T = 80;
    const p = pose({ trunk: T, neck: -14, ...both({ hip: T - 70, knee: 10, ankle: -30 }) });
    return { ...p, shL: T + 2, shR: T + 2, elL: 2, elR: 2 };
  })();
  // Feet tucked off the floor under the hips, weight on the hands.
  const tuck = (() => {
    const T = 78;
    const p = pose({ trunk: T, neck: -16, ...both({ hip: 120, knee: 130, ankle: -10 }) });
    return { ...p, shL: T + 2, shR: T + 2, elL: 2, elR: 2 };
  })();
  if (kind === "step") {
    const half = (() => {
      const T = 86;
      const p = pose({ trunk: T, neck: -12, hipR: T + 22, kneeR: 112, ankleR: 20, hipL: T - 48, kneeL: 2, ankleL: -82 + 48 });
      return { ...p, shL: T + 2, shR: T + 2, elL: 2, elR: 2 };
    })();
    specs.push(
      k(half, 0.5, { root: handsRoot }),
      k(plank, 0.5, { root: handsRoot, hold: 0.2 }),
      k(half, 0.5, { root: handsRoot }),
      k(squat.p, 0.5, { root: feet, ik: { handL: hand, handR: hand } }),
    );
  } else {
    // The kick back and the jump in each take about a quarter of a second, passing smoothly through the tuck and
    // kick positions (no stop at each, no instant start).
    // Between the two the hips stay high while the legs open out behind them, so the knees pass well clear of the
    // floor (as they do when the feet really jump back) instead of dipping to it.
    const open = (() => {
      const T = 86;
      const p = pose({ trunk: T, neck: -15, ...both({ hip: 52, knee: 62, ankle: -22 }) });
      return { ...p, shL: T + 2, shR: T + 2, elL: 2, elR: 2 };
    })();
    // (Each duration is the time from that position to the next one.)
    specs.push(
      k(tuck, 0.11, { root: handsRoot }),
      k(open, 0.1, { root: handsRoot }),
      k(kick, 0.15, { root: handsRoot }),
      k(plank, 0.2, { root: handsRoot, hold: kind === "sprawl" ? 0.3 : 0.15 }),
      k(kick, 0.1, { root: handsRoot }),
      k(open, 0.11, { root: handsRoot }),
      k(tuck, 0.15, { root: handsRoot }),
      k(squat.p, 0.2, { root: feet, ik: { handL: hand, handR: hand } }),
    );
  }
  if (kind === "jump") {
    // From the squat the push speeds up into take-off on the toes with the arms going up, one flight, and a touchdown
    // the legs absorb before standing tall.
    const drive = armsUp(pose({ ...stanceLegs(0, 6, 2), ...both({ ankle: -30 }) }), 150);
    const air = armsUp(pose({ ...stanceLegs(0, 2, 2), ...both({ ankle: -28 }) }));
    const touch = armsUp(pose({ ...stanceLegs(8, 22, 10), ...both({ ankle: -16 }) }), 120);
    // (A little longer than the squat-in it replaces: the arms swing from the floor to overhead.)
    Object.assign(specs[specs.length - 1]!, { ease: "in", dur: 0.28 });
    specs.push(
      k(drive, 0.14, { root: { pin: "ballR", at: [worldPts(drive, feet).ballR[0], 0] } }),
      k(air, 0.18, { root: { pin: "soleR", at: [0, 24] }, air: true }),
      // Touchdown is on the balls of the feet (the ankles are still pointed), so that is what meets the floor.
      k(touch, 0.16, { root: { pin: "ballR", at: [worldPts(touch, feet).ballR[0], 0] }, ease: "out" }),
      k(standP(), 0.3, { root: feet }),
    );
  }
  return { id, view: "side", label, keyframes: keys(feet, specs), props: [], stillPhase: 0.32 };
}

/** Mountain climbers (hands fixed) and bear crawl. */
export function mountainClimber(id: string, label: string): MotionDef {
  const hand: Vec = [0, BODY.r.hand];
  const root: RootRule = { pin: "handR", at: hand };
  const mk = (T: number) => {
    const p = pose({ trunk: T, neck: -6, ...both({ hip: 0, knee: 0, ankle: -82 + T }) });
    return { ...p, shL: T + 2, shR: T + 2, elL: 2, elR: 2 };
  };
  let T = 74;
  let err = Infinity;
  for (let t = 60; t <= 89; t += 0.25) {
    const e = Math.abs(worldPts(mk(t), root).toeL[1]);
    if (e < err) {
      err = e;
      T = t;
    }
  }
  const base = mk(T);
  const a = { ...base, hipR: 112, kneeR: 132, ankleR: -30 };
  const b = { ...base, hipL: 112, kneeL: 132, ankleL: -30 };
  return {
    id,
    view: "side",
    label,
    keyframes: keys(root, [k(a, 0.28), k(b, 0.28)]),
    props: [],
    stillPhase: 0,
  };
}

export function bearCrawl(id: string, label: string): MotionDef {
  // Hands under the shoulders, knees bent ~90° and hovering, on the balls of the feet.
  const T = 80;
  const frames: StepFrame[] = [];
  const N = 6;
  for (let i = 0; i < N; i++) {
    const ph = (i / N) * Math.PI * 2;
    const sR = Math.sin(ph);
    const sL = Math.sin(ph + Math.PI);
    const thR = 28 + 12 * sR;
    const thL = 28 + 12 * sL;
    const liftR = Math.max(0, Math.cos(ph)) * 14;
    const liftL = Math.max(0, -Math.cos(ph)) * 14;
    const p = pose({
      trunk: T,
      neck: -22,
      hipR: thR + T,
      hipL: thL + T,
      kneeR: 92 + liftR,
      kneeL: 92 + liftL,
      ankleR: 38,
      ankleL: 38,
      shR: T + 10 * sL,
      shL: T + 10 * sR,
      elR: 4 + liftL * 0.8,
      elL: 4 + liftR * 0.8,
    });
    frames.push({ pose: p, stance: Math.cos(ph) >= 0 ? "L" : "R", dur: 0.24 });
  }
  const { keyframes, travel } = trackSteps(frames);
  return { id, view: "side", label, keyframes, travel, props: [], stillPhase: 0 };
}

/** Rowing machine stroke. */
export function rowing(id: string, label: string): MotionDef {
  const seatY = 40;
  const foot = ankleForSole(0, 14, 50);
  const REACH = ARM - 6;
  let handleAt: number | null = null;
  const P = (x: number, T: number, hand: Vec | null) => {
    const root: RootRule = { pin: "butt", at: [x, seatY] };
    let p = pose({ trunk: T, neck: -4, ...both({ armD: 10 }) });
    p = legsTo(p, root, foot, ["L", "R"], 50);
    const W = worldPts(p, root);
    // Default: the arms out straight (a touch short of locked) to the handle, at the chain's height.
    const h: Vec = hand ?? [W.shoulder[0] + Math.sqrt(Math.max(1, REACH * REACH - (W.shoulder[1] - (handleAt ?? W.shoulder[1] - 22)) ** 2)), handleAt ?? W.shoulder[1] - 22];
    p = handsTo(p, root, h);
    return { p, root, h };
  };
  const c = P(-68, 26, null);
  const handleY = c.h[1];
  handleAt = handleY;
  // The leg drive: the arms stay straight and the handle level; the body carries it back.
  const d = P(-88, 10, null);
  const f = P(-112, -22, null);
  const Wf = worldPts(f.p, f.root);
  const fin = P(-112, -22, [Wf.belly[0] + 4, Wf.belly[1] + 6]);
  const rec = P(-100, -10, [fin.h[0] + 36, handleY]);
  const ik = (h: Vec) => ({ handL: h, handR: h, footL: foot, footR: foot });
  return {
    id,
    view: "side",
    label,
    keyframes: [
      { pose: c.p, root: c.root, dur: 0.35, ease: "in", ik: ik(c.h) },
      { pose: d.p, root: d.root, dur: 0.35, ease: "out", ik: ik(d.h) },
      { pose: fin.p, root: fin.root, dur: 0.5, hold: 0.1, ease: "inOut", ik: ik(fin.h) },
      { pose: rec.p, root: rec.root, dur: 0.8, ease: "inOut", ik: ik(rec.h) },
    ],
    props: [{ id: "rower", kind: "rower", at: [16, 0], to: { lm: "butt" }, layer: "back" }],
    stillPhase: 0.2,
  };
}

/**
 * Stationary / air bike pedalling. The seat is set the way the instructions ask: the knee keeps a slight bend (about
 * 30°) with the pedal at the bottom of the stroke, and bends to about 110° at the top. The crank sits ahead of the hip
 * as on a real bike. Upright bike: the hands rest on a fixed handlebar. Air bike: the hands push and pull the moving
 * handles, each handle travelling back as the pedal on its side comes forward (as the linkage does).
 */
export function bike(id: string, label: string, air: boolean): MotionDef {
  const R = 17;
  const base = pose({ trunk: air ? 16 : 24, neck: air ? -6 : -12, ...both({ armD: 20 }) });
  // Hip joint relative to the buttock pinned on the seat.
  const hip0 = worldPts(base, { pin: "butt", at: [0, 0] }).pelvis;
  // Crank 18 cm ahead of the hip, its centre 33 cm up; the hip high enough that the ankle (about 6 cm behind and 8.5 cm
  // above the pedal) is 87 cm from it at the bottom of the stroke (thigh 45 + shin 44 with the knee bent 27°; the foot
  // angling on the pedal leaves the knee at about 30°).
  const reach = Math.sqrt(BODY.thigh ** 2 + BODY.shin ** 2 + 2 * BODY.thigh * BODY.shin * Math.cos((27 * Math.PI) / 180));
  const crank: Vec = [hip0[0] + 18, 33];
  const ankleC: Vec = [crank[0] - 6, crank[1] + 8.5];
  const hipY = ankleC[1] + Math.sqrt((reach - R) ** 2 - (crank[0] - 6 - hip0[0]) ** 2);
  const root: RootRule = { pin: "butt", at: [0, hipY - hip0[1]] };
  const seat: Vec = [0, hipY - hip0[1] - 2];
  const W0 = worldPts(base, root);
  // Upright bike: a fixed handlebar ahead of and below the shoulders (elbows softly bent). Air bike: each handle swings
  // ±10° about its pivot, the grips passing below shoulder height (elbows from about 40° to 100°).
  const bar: Vec = [W0.shoulder[0] + 48, W0.shoulder[1] - 36];
  const pivot: Vec = [crank[0] + 30, crank[1] + 24];
  const gripMid: Vec = [W0.shoulder[0] + 40, W0.shoulder[1] - 28];
  const armLen = Math.hypot(gripMid[0] - pivot[0], gripMid[1] - pivot[1]);
  const phi0 = Math.atan2(gripMid[0] - pivot[0], gripMid[1] - pivot[1]);
  const grip = (phi: number): Vec => [pivot[0] + Math.sin(phi) * armLen, pivot[1] + Math.cos(phi) * armLen];
  const SWING = (10 * Math.PI) / 180;
  const N = 12;
  const specs: KeySpec[] = [];
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2;
    const pedal = (ang: number): Vec => [crank[0] + Math.cos(ang) * R, crank[1] + Math.sin(ang) * R];
    // Pedalling forward: the near (right) pedal starts at the front and goes down, back and over the top.
    const fr = pedal(-a);
    const fl = pedal(-a + Math.PI);
    // Foot angle on the pedal adapts so the ankle stays within its range.
    const onPedal = (p0: Pose, s: "L" | "R", pt: Vec): { p: Pose; ank: Vec } => {
      let rot = -8;
      let p = p0;
      let ank = ankleForSole(pt[0], pt[1] + 1, rot);
      for (let it = 0; it < 4; it++) {
        p = legsTo(p0, root, ank, [s], rot);
        const a = p[`ankle${s}`];
        const clamped = Math.max(-35, Math.min(35, a));
        if (clamped === a) break;
        rot += clamped - a;
        ank = ankleForSole(pt[0], pt[1] + 1, rot);
      }
      return { p, ank };
    };
    const r1 = onPedal(base, "R", fr);
    const l1 = onPedal(r1.p, "L", fl);
    let p = l1.p;
    const ankR = r1.ank;
    const ankL = l1.ank;
    // Right pedal forward (a = 0) → right handle pulled back, the left one pushed forward.
    const hR: Vec = air ? grip(phi0 - SWING * Math.cos(a)) : bar;
    const hL: Vec = air ? grip(phi0 + SWING * Math.cos(a)) : bar;
    p = handsTo(handsTo(p, root, hR, ["R"]), root, hL, ["L"]);
    // Catmull-Rom through twelve points of the circle: the pedals and grips travel on smooth round paths.
    specs.push({ pose: p, dur: (air ? 0.62 : 0.8) / N, ease: "spline", ik: { footR: ankR, footL: ankL, handR: hR, handL: hL } });
  }
  return {
    id,
    view: "side",
    label,
    keyframes: keys(root, specs),
    // `to` = the crank centre, `size` = the crank length. The air bike's handle arms swing about their pivot: the far
    // one behind the far leg, the near one outside the near leg.
    props: [
      { id: "bike", kind: "bike", at: seat, to: crank, size: R, layer: "far", variant: air ? "air" : "upright" },
      ...(air
        ? ([
            { id: "handleL", kind: "bike", variant: "handle", at: pivot, to: { lm: "handL" }, layer: "back" },
            { id: "handleR", kind: "bike", variant: "handle", at: pivot, to: { lm: "handR" }, layer: "near" },
          ] satisfies PropDef[])
        : []),
    ],
    stillPhase: 0,
  };
}

/** Shadowboxing / heavy-bag rounds: jab–cross with a bounce. */
export function boxing(id: string, label: string, bag: boolean): MotionDef {
  const stanceP = pose({ trunk: 8, neck: -6, hipR: 18, kneeR: 22, ankleR: 6, hipL: -6, kneeL: 18, ankleL: -14 });
  const guard = armsLocal(stanceP, [6, -22], [14, 6]);
  const jab = armsLocal(armsLocal({ ...stanceP, trunk: 12 }, [6, -22], [14, 6], ["L"]), [24, -2], [56, 4], ["R"]);
  const cross = armsLocal(armsLocal({ ...stanceP, trunk: 16 }, [6, -22], [14, 6], ["R"]), [24, -2], [58, 4], ["L"]);
  const W = worldPts(guard, { ground: 0 });
  const props: PropDef[] = bag ? [{ id: "bag", kind: "heavyBag", at: [W.shoulder[0] + 72, 168], layer: "front" }] : [];
  return {
    id,
    view: "side",
    label,
    keyframes: keys({ ground: 0 }, [
      k(guard, 0.3, { hold: 0.15, root: { ground: 0, lift: 0 } }),
      k(jab, 0.18, { hold: 0.05, root: { ground: 0, lift: 1 }, ease: "out" }),
      k(guard, 0.2, { root: { ground: 0, lift: 0 } }),
      k(cross, 0.2, { hold: 0.05, root: { ground: 0, lift: 0 }, ease: "out" }),
      k(guard, 0.3, { root: { ground: 0, lift: 2 } }),
    ]),
    props,
    stillPhase: 0.3,
  };
}

export function battleRopes(id: string, label: string): MotionDef {
  const base = pose({ ...stanceLegs(18, 50, 26), neck: -14 });
  const W = worldPts(base, { pin: "soleR", at: [0, 0] });
  const up = (p: Pose, s: "L" | "R", hi: boolean) => {
    const T2 = p.trunk;
    return { ...p, [`sh${s}`]: T2 + (hi ? 70 : 30), [`el${s}`]: hi ? 40 : 25 } as Pose;
  };
  const a = up(up(base, "R", true), "L", false);
  const b = up(up(base, "R", false), "L", true);
  return {
    id,
    view: "side",
    label,
    keyframes: keys({ pin: "soleR", at: [0, 0] }, [k(a, 0.22), k(b, 0.22)]),
    props: [{ id: "rope", kind: "battleRope", at: [W.shoulder[0] + 260, 10], h: W.handR[1], layer: "near" }],
    planted: ["L", "R"],
    footGrounded: true,
    stillPhase: 0,
  };
}

/** Acceleration wall drill: leaning into a wall, alternating knee drives. */
export function wallDrill(id: string, label: string): MotionDef {
  const lean = 45;
  const mk = (driveR: boolean) => {
    const p = pose({ trunk: lean, neck: -lean * 0.5, ...both({ hip: lean, knee: 4, ankle: -lean - 12 }) });
    const s = driveR ? "R" : "L";
    return { ...p, [`hip${s}`]: lean + 70, [`knee${s}`]: 90, [`ankle${s}`]: 5 } as Pose;
  };
  const stanceRoot = (s: "L" | "R"): RootRule => ({ pin: s === "R" ? "ballR" : "ballL", at: [0, 0] });
  const a = mk(false);
  const b = mk(true);
  const W = worldPts(a, stanceRoot("R"));
  const handPt: Vec = [W.shoulder[0] + ARM * 0.7, W.shoulder[1] + 20];
  const ik = { handL: handPt, handR: handPt };
  // The body is placed by its hands on the wall, which never move (each pose's arms were solved to reach them from its
  // stance), so the support foot stays put while the legs switch. Pinning the support foot instead hands the pin from
  // one foot to the other mid-switch and dragged the body through the floor (the other knee jerked 45° and back).
  const wallRoot: RootRule = { pin: "handR", at: handPt };
  return {
    id,
    view: "side",
    label,
    keyframes: [
      { pose: handsTo(a, stanceRoot("R"), handPt), root: wallRoot, dur: 0.35, hold: 0.25, ease: "inOut", ik },
      // The switch is sharp (about a tenth of a second), not instantaneous: the legs pass each other.
      { pose: handsTo({ ...a, hipL: lean, kneeL: 4, ankleL: -lean - 12 }, stanceRoot("R"), handPt), root: wallRoot, dur: 0.12, ease: "inOut", ik },
      { pose: handsTo({ ...b, hipL: lean, kneeL: 4, ankleL: -lean - 12 }, stanceRoot("L"), handPt), root: wallRoot, dur: 0.35, hold: 0.25, ease: "inOut", ik },
      { pose: handsTo({ ...b, hipR: lean, kneeR: 4, ankleR: -lean - 12 }, stanceRoot("L"), handPt), root: wallRoot, dur: 0.12, ease: "inOut", ik },
    ],
    props: [{ id: "wall", kind: "wall", at: [handPt[0] + BODY.r.hand, 0], layer: "back" }],
    footGrounded: true,
    stillPhase: 0.2,
    allowLimits: ["ankleL", "ankleR"],
  };
}

/** Lateral bound (skater jump), front view. */
export function lateralBound(id: string, label: string): MotionDef {
  const landL = pose({ trunk: -10, hipL: 18, kneeL: 45, ankleL: -10, hipR: -8, kneeR: 70, ankleR: 20, ...both({ sh: 30, el: 40 }) });
  const landR = pose({ trunk: 10, hipR: 18, kneeR: 45, ankleR: -10, hipL: -8, kneeL: 70, ankleL: 20, ...both({ sh: 30, el: 40 }) });
  const air = pose({ ...both({ hip: 14, knee: 30, ankle: 0, sh: 60, el: 30 }) });
  return {
    id,
    view: "front",
    label,
    keyframes: keys({ ground: 0 }, [
      k(landL, 0.3, { hold: 0.35, root: { ground: 60 }, ease: "out" }),
      k(air, 0.3, { root: { ground: 0, lift: 26 }, air: true }),
      k(landR, 0.3, { hold: 0.35, root: { ground: -60 }, ease: "out" }),
      k(air, 0.3, { root: { ground: 0, lift: 26 }, air: true }),
    ]),
    props: [],
    stillPhase: 0,
  };
}

export { mix, legsTo, armsLocal };
