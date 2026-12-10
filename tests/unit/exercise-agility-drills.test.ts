/**
 * Regression tests for the redrawn agility and conditioning drill demonstrations: the lateral shuffle, the reactive
 * mirror drill, the 5-10-5 pro agility shuttle, the T-drill, the three-cone drill, agility-ladder footwork, the
 * lateral bound, the acceleration wall drill, the dumbbell walking lunge and the bear crawl. Each was reviewed as
 * wrong (stepping in place instead of travelling, no ladder, a piked wall drill, a reverse lunge, a crouch for a bear
 * crawl...). These check the movement itself on the frames the player draws; how a pose looks is judged on the review
 * sheets and videos (scripts/exercise-review), not here.
 */
import { EXERCISES } from "@/data/exercises";
import { getMotion } from "@/lib/exercise-motion";
import { PRO_AGILITY_LINE } from "@/lib/exercise-motion/patterns/agility";
import { BODY } from "@/lib/exercise-motion/skeleton";
import { compileMotion, evaluate } from "@/lib/exercise-motion/timeline";
import type { ExerciseMeta, Frame, MotionDef, Vec } from "@/lib/exercise-motion/types";

const metaOf = (slug: string): ExerciseMeta => {
  const e = EXERCISES.find((x) => x.slug === slug);
  if (!e) throw new Error(`unknown exercise ${slug}`);
  return { slug, name: e.name, pattern: e.pattern, category: e.category, equipment: e.equipment, timed: e.timed };
};
function played(slug: string, fps = 60): { def: MotionDef; frames: Frame[] } {
  const def = getMotion(slug, metaOf(slug));
  const c = compileMotion(def);
  const n = Math.round(c.duration * fps);
  return { def, frames: Array.from({ length: n }, (_, k) => evaluate(c, (k / n) * c.duration)) };
}
const range = (xs: number[]) => Math.max(...xs) - Math.min(...xs);
/** Where a landmark is drawn (a figure drawn in perspective is scaled about the camera's axis). */
const drawn = (f: Frame, p: Vec): Vec => (f.zoom ? [f.zoom.x + (p[0] - f.zoom.x) * f.zoom.s, p[1] * f.zoom.s] : p);
const handDown = (f: Frame, s: "L" | "R") => drawn(f, f.pts[`hand${s}`])[1] - BODY.r.hand * (f.zoom?.s ?? 1);

describe("lateral shuffle", () => {
  const { def, frames } = played("lateral-shuffle");
  it("travels sideways across the frame and back, low, without the feet crossing or clicking", () => {
    expect(def.view).toBe("front");
    expect(range(frames.map((f) => f.pts.pelvis[0]))).toBeGreaterThan(70);
    for (const f of frames) {
      expect(f.pts.soleL[0] - f.pts.soleR[0], "feet apart").toBeGreaterThan(36);
      expect(Math.min(f.pts.soleL[1], f.pts.soleR[1]), "a foot on the floor").toBeLessThan(0.6);
      expect(f.pts.pelvis[1], "hips low").toBeLessThan(80);
      expect(Math.abs(f.seg.T1) + Math.abs(f.pose.spine), "torso upright").toBeLessThan(6);
    }
  });
  it("pushes off the trail foot: each foot leaves the floor in turn, never both at once", () => {
    let lifts = 0;
    for (let i = 1; i < frames.length; i++) {
      const up = (f: Frame, s: "L" | "R") => f.pts[`sole${s}`][1] > 1;
      for (const s of ["L", "R"] as const) if (up(frames[i]!, s) && !up(frames[i - 1]!, s)) lifts++;
    }
    expect(lifts).toBeGreaterThanOrEqual(12);
  });
});

describe("reactive mirror drill", () => {
  const { frames } = played("reactive-mirror-drill");
  it("shuffles both ways, sprints toward the partner and backpedals, never crossing the feet", () => {
    const xs = frames.map((f) => drawn(f, f.pts.pelvis)[0]);
    expect(Math.max(...xs)).toBeGreaterThan(25);
    expect(Math.min(...xs)).toBeLessThan(-15);
    const z = frames.map((f) => f.zoom?.s ?? 1);
    expect(range(z), "comes closer and goes back").toBeGreaterThan(0.15);
    for (const f of frames) expect(f.pts.soleL[0] - f.pts.soleR[0]).toBeGreaterThan(14);
  });
});

describe("5-10-5 pro agility shuttle", () => {
  // Reviewed as wrong: the athlete shuffled sideways facing the camera the whole way. The drill is three sprints (5, 10
  // and 5 yards) with a plant, a hand touch and a change of direction at each outer line.
  const { def, frames } = played("pro-agility-shuttle");
  const L = PRO_AGILITY_LINE;
  const lines = (def.props ?? []).filter((p) => p.kind === "hurdleLine").map((p) => (p.at as Vec)[0]);
  const visible = (f: Frame) => f.alpha > 0.999;
  it("is seen from the side, with three lines 5 yards apart (shortened) and the athlete running across the picture", () => {
    expect(def.view).toBe("side");
    expect(lines.sort((a, b) => a - b)).toEqual([-L, 0, L]);
    const xs = frames.filter(visible).map((f) => f.pts.pelvis[0]);
    expect(Math.max(...xs) - Math.min(...xs), "lateral displacement").toBeGreaterThan(2 * L - 110);
  });
  it("starts in a three-point stance straddling the middle line, a hand on the floor", () => {
    const f = frames[0]!;
    expect(Math.min(f.pts.ballL[0], f.pts.ballR[0])).toBeLessThan(0);
    expect(Math.max(f.pts.ballL[0], f.pts.ballR[0])).toBeGreaterThan(0);
    expect(handDown(f, "R"), "hand on the floor").toBeLessThan(1.5);
    expect(f.pts.pelvis[1], "hips low").toBeLessThan(66);
  });
  it("runs out, back and out again: two changes of direction, each at an outer line during a turn", () => {
    // Direction of travel while visibly moving (> 1 m/s), in order.
    const dirs: number[] = [];
    const reversalsAt: number[] = [];
    for (let i = 1; i < frames.length; i++) {
      const a = frames[i - 1]!;
      const b = frames[i]!;
      if (!visible(a) || !visible(b)) continue;
      const v = (b.pts.pelvis[0] - a.pts.pelvis[0]) * 60;
      if (Math.abs(v) < 100) continue;
      const d = Math.sign(v);
      if (dirs.length && dirs[dirs.length - 1] !== d) reversalsAt.push(b.pts.pelvis[0]);
      if (!dirs.length || dirs[dirs.length - 1] !== d) dirs.push(d);
    }
    expect(dirs).toEqual([1, -1, 1]);
    expect(reversalsAt[0]).toBeGreaterThan(L - 80);
    expect(reversalsAt[1]).toBeLessThan(-L + 80);
    // The figure turns round (drawn mirrored from then on) at the narrowest point of a turn on the spot, stays fully
    // visible through it, and faces the way it runs.
    let flips = 0;
    for (let i = 1; i < frames.length; i++) {
      const a = frames[i - 1]!;
      const b = frames[i]!;
      if ((a.flipX === undefined) !== (b.flipX === undefined)) {
        flips++;
        expect(Math.min(a.turn ?? 1, b.turn ?? 1), "the profile flips while it is narrow").toBeLessThan(0.25);
        expect(Math.min(a.alpha, b.alpha), "no fade at a turn").toBe(1);
      }
      if (visible(a) && visible(b)) {
        const v = b.pts.pelvis[0] - a.pts.pelvis[0];
        if (Math.abs(v) * 60 > 100) expect(b.flipX === undefined ? 1 : -1, "faces the way it runs").toBe(Math.sign(v));
      }
    }
    expect(flips).toBe(2);
  });
  it("plants and touches each outer line with the hand, hips low", () => {
    for (const x of [L, -L]) {
      const touch = frames.filter((f) => visible(f) && handDown(f, "R") < 2 && Math.abs(f.pts.handR[0] - x) < 8);
      expect(touch.length, `hand on the line at ${x}`).toBeGreaterThan(3);
      for (const f of touch) {
        expect(f.pts.pelvis[1], "hips low").toBeLessThan(56);
        // The outside foot planted at the line, the other a long stride back: a wide base.
        const balls = [f.pts.ballL[0], f.pts.ballR[0]].map((b) => Math.abs(b - x)).sort((a, b) => a - b);
        expect(balls[0], "a foot at the line").toBeLessThan(12);
        expect(balls[1], "the other well back").toBeGreaterThan(45);
      }
    }
  });
  it("sprints back through the middle line at speed", () => {
    const i = frames.findIndex((f, k) => k > frames.length / 2 && visible(f) && f.pts.pelvis[0] >= 0 && frames[k - 1]!.pts.pelvis[0] < 0);
    expect(i).toBeGreaterThan(0);
    expect((frames[i]!.pts.pelvis[0] - frames[i - 1]!.pts.pelvis[0]) * 60, "cm/s").toBeGreaterThan(200);
    // Leaning into the sprint, not upright.
    expect(frames[i]!.pose.trunk).toBeGreaterThan(12);
  });
  it("keeps planted feet still (outside the turns)", () => {
    for (let i = 1; i < frames.length; i++) {
      const a = frames[i - 1]!;
      const b = frames[i]!;
      if (Math.min(a.alpha, b.alpha) < 0.999 || (a.flipX === undefined) !== (b.flipX === undefined)) continue;
      // Turning on the spot, the feet pivot.
      if (Math.min(a.turn ?? 1, b.turn ?? 1) < 0.999) continue;
      for (const k of ["ballL", "ballR"] as const)
        if (a.pts[k][1] < 0.4 && b.pts[k][1] < 0.4) expect(Math.abs(b.pts[k][0] - a.pts[k][0]), `${k} at ${i}`).toBeLessThan(0.5);
    }
  });
  it("is filmed by a camera that follows the athlete, so the body is large and nothing leaves the picture", () => {
    const fr = def.frame!;
    expect(fr, "an explicit frame").toBeDefined();
    // The picture is about three metres wide: the athlete (about 1.8 m) fills more than half its height.
    expect(fr.x1 - fr.x0).toBeLessThanOrEqual(320);
    const cams = frames.map((f) => f.cameraX);
    expect(Math.max(...cams) - Math.min(...cams), "the camera travels with the athlete").toBeGreaterThan(L);
    for (let i = 1; i < frames.length; i++) expect(Math.abs(cams[i]! - cams[i - 1]!), "no camera jump").toBeLessThan(12);
    for (const f of frames.filter(visible)) {
      for (const k of ["head", "handL", "handR", "toeL", "toeR", "heelL", "heelR", "pelvis"] as const) {
        const x = f.pts[k][0] - f.cameraX;
        expect(x, `${k} inside the picture`).toBeGreaterThan(fr.x0 + 4);
        expect(x, `${k} inside the picture`).toBeLessThan(fr.x1 - 4);
      }
      expect(f.pts.head[1] + 14, "head below the plan").toBeLessThan((def.props!.find((p) => p.kind === "courseMap")!.at as Vec)[1]);
    }
    // Each outer line and its cone are in view while the hand is on it.
    for (const x of [L, -L]) {
      const touch = frames.filter((f) => visible(f) && handDown(f, "R") < 2 && Math.abs(f.pts.handR[0] - x) < 8);
      for (const f of touch) {
        expect(x - f.cameraX).toBeGreaterThan(fr.x0 + 20);
        expect(x - f.cameraX).toBeLessThan(fr.x1 - 20);
      }
    }
  });
  it("shows the course from above: three lines 5 yards apart, the 5-10-5 route and both touches", () => {
    const cones = (def.props ?? []).filter((p) => p.kind === "cone");
    expect(cones).toHaveLength(3);
    for (const c of cones) expect(c.size, "full-size cones").toBeGreaterThanOrEqual(0.9);
    const plan = def.props!.find((p) => p.kind === "courseMap")!;
    const d = plan.data!;
    expect(d.yards).toBe(5);
    expect(d.line).toBe(L);
    const legs = d.legs as number[];
    // Out 5 yards, back 10, and 5 through the middle line: from and to, in lines.
    expect([legs[2], legs[3], legs[6], legs[7], legs[10]]).toEqual([0, 1, 1, -1, -1]);
    expect(legs[11]).toBeGreaterThan(0);
    // Each leg's times are in order and inside the loop, and the route's turns are the touches.
    const T = frames.length / 60;
    for (let i = 0; i < 3; i++) {
      expect(legs[i * 4 + 1]!).toBeGreaterThan(legs[i * 4]!);
      expect(legs[i * 4 + 1]!).toBeLessThan(T);
    }
    const touches = d.touches as number[];
    expect([touches[1], touches[3]]).toEqual([1, -1]);
    expect(touches[0]!).toBeGreaterThan(legs[1]! - 0.05);
    expect(touches[0]!).toBeLessThan(legs[4]! + 0.3);
    expect(touches[2]!).toBeGreaterThan(legs[5]! - 0.05);
    // The plan's dot is driven by the frame's own time and pelvis, which every frame carries.
    for (const f of frames) expect(Number.isFinite(f.t)).toBe(true);
  });
});

describe("T-drill", () => {
  const { def, frames } = played("t-drill");
  it("sprints toward the viewer and backpedals away (drawn growing, then shrinking)", () => {
    const z = frames.map((f) => f.zoom?.s ?? 1);
    expect(Math.min(...z)).toBeLessThan(0.6);
    expect(Math.max(...z)).toBeGreaterThan(0.9);
  });
  it("touches the middle, left and right cones", () => {
    const cones = (def.props ?? []).filter((p) => p.kind === "cone" && p.layer === "front").map((p) => (p.at as Vec)[0]);
    expect(cones.sort((a, b) => a - b)).toEqual([-120, 0, 120]);
    for (const x of cones) {
      const near = frames.some((f) => (["L", "R"] as const).some((s) => handDown(f, s) < 3 && Math.abs(drawn(f, f.pts[`hand${s}`])[0] - x) < 16));
      expect(near, `cone at ${x}`).toBe(true);
    }
    for (const f of frames) expect(f.pts.soleL[0] - f.pts.soleR[0], "feet never cross").toBeGreaterThan(14);
  });
  it("shows the T from above: four cones, a 10-yard stem, 5 yards each way along the top, and all three touches", () => {
    const plan = (def.props ?? []).find((p) => p.kind === "courseMap" && p.variant === "route");
    expect(plan, "a plan of the course").toBeTruthy();
    const data = plan!.data as Record<string, number[]>;
    expect(data.cones!.length / 2).toBe(4);
    expect(data.touches!.length / 3).toBe(3);
    // dist = [xa, za, xb, zb, yards, …]
    const yards = data.dist!.filter((_, i) => i % 5 === 4).sort((a, b) => a - b);
    expect(yards).toEqual([5, 5, 10]);
    // The stem is drawn twice as long as each half of the top, as the distances say.
    const [xl, zl, xm, zm, , , xs, zs] = data.cones!;
    expect(Math.hypot(xs! - xm!, zs! - zm!) / Math.hypot(xm! - xl!, zm! - zl!)).toBeCloseTo(2, 5);
  });
});

describe("three-cone drill", () => {
  // Reviewed in the Phase 3 audit as hard to read: a small figure, three cones that looked as if they stood in one
  // line, and turns hidden by a fade. It now turns on the spot in full view, the camera follows the athlete, and a plan
  // seen from above shows the L.
  const { def, frames } = played("three-cone-drill");
  it("runs both ways along the line, turns on the spot in full view three times, and loops round the far cone", () => {
    expect(def.view).toBe("side");
    let turns = 0;
    let resets = 0;
    for (let i = 1; i < frames.length; i++) {
      const a = frames[i - 1]!;
      const b = frames[i]!;
      if ((a.flipX === undefined) === (b.flipX === undefined)) continue;
      if (Math.min(a.alpha, b.alpha) < 0.05) {
        // The jump back to the start line for the next repetition is the only thing a fade hides.
        resets++;
      } else {
        turns++;
        expect(Math.min(a.turn ?? 1, b.turn ?? 1), "the profile flips while it is narrow").toBeLessThan(0.25);
        expect(Math.min(a.alpha, b.alpha), "no fade at a turn").toBe(1);
      }
    }
    // Two line touches and the far cone.
    expect(turns).toBe(3);
    expect(resets).toBe(1);
    expect(Math.min(...frames.map((f) => f.zoom?.s ?? 1)), "goes away to the third cone").toBeLessThan(0.7);
  });
  it("touches the second line and the start line with the hand, low", () => {
    for (const x of [95, -95]) {
      const touch = frames.filter((f) => handDown(f, "R") < 3 && Math.abs(f.pts.handR[0] - x) < 10);
      expect(touch.length, `line at ${x}`).toBeGreaterThan(0);
    }
  });
  it("keeps planted feet still (outside the turns)", () => {
    for (let i = 1; i < frames.length; i++) {
      const a = frames[i - 1]!;
      const b = frames[i]!;
      if (Math.min(a.alpha, b.alpha) < 0.999 || (a.flipX === undefined) !== (b.flipX === undefined)) continue;
      // Turning on the spot, the feet pivot.
      if (Math.min(a.turn ?? 1, b.turn ?? 1) < 0.999) continue;
      for (const k of ["heelL", "heelR", "ballL", "ballR"] as const)
        if (a.pts[k][1] < 0.4 && b.pts[k][1] < 0.4) expect(Math.abs(b.pts[k][0] - a.pts[k][0]), `${k} at ${i}`).toBeLessThan(0.5);
    }
  });
  it("the camera follows the athlete, who stays inside the picture at a readable size", () => {
    const frame = def.frame!;
    expect(frame, "a fixed picture frame").toBeTruthy();
    for (const f of frames) {
      if (f.alpha < 0.999) continue;
      const x = drawn(f, f.pts.pelvis)[0] - f.cameraX;
      expect(x, "pelvis inside the picture").toBeGreaterThan(frame.x0 + 20);
      expect(x).toBeLessThan(frame.x1 - 20);
      expect(drawn(f, f.pts.head)[1], "head inside the picture").toBeLessThan(frame.y1 - 8);
    }
    // A standing athlete (176 cm) takes more than half the picture's height.
    expect(176 / (frame.y1 - frame.y0)).toBeGreaterThan(0.55);
  });
  it("shows the L-shaped course from above: three cones, both 5-yard legs, and both hand touches", () => {
    const plan = (def.props ?? []).find((p) => p.kind === "courseMap" && p.variant === "route");
    expect(plan, "a plan of the course").toBeTruthy();
    const data = plan!.data as Record<string, number[]>;
    expect(data.cones!.length / 2).toBe(3);
    expect(data.touches!.length / 3).toBe(2);
    // dist = [xa, za, xb, zb, yards, …]: one leg along the start line, one out to the third cone, 5 yards each.
    expect(data.dist!.length / 5).toBe(2);
    expect([data.dist![4], data.dist![9]]).toEqual([5, 5]);
    // The two legs are drawn the same length and at a right angle.
    const [x1, z1, x2, z2, x3, z3] = data.cones!;
    expect(Math.abs(Math.hypot(x2! - x1!, z2! - z1!) - Math.hypot(x3! - x2!, z3! - z2!))).toBeLessThan(0.5);
    expect(Math.abs((x2! - x1!) * (x3! - x2!) + (z2! - z1!) * (z3! - z2!))).toBeLessThan(0.5);
  });
});

describe("agility ladder", () => {
  const { def, frames } = played("agility-ladder-drills");
  it("draws a ladder and lands every foot between its rungs, on the balls of the feet", () => {
    const ladder = (def.props ?? []).find((p) => p.kind === "ladder");
    expect(ladder).toBeTruthy();
    const spacing = ladder!.h ?? 45;
    for (const f of frames) {
      for (const s of ["L", "R"] as const) {
        expect(f.pts[`heel${s}`][1], "heel up").toBeGreaterThan(1);
        if (f.pts[`ball${s}`][1] < 0.5) {
          const inBox = (((f.pts[`ball${s}`][0] % spacing) + spacing) % spacing) / spacing;
          expect(inBox, "between the rungs").toBeGreaterThan(0.15);
          expect(inBox).toBeLessThan(0.85);
        }
      }
    }
    expect(def.travel).toBe(2 * spacing);
  });
  it("is quick: at least five foot contacts per second", () => {
    const dur = compileMotion(def).duration;
    let contacts = 0;
    for (let i = 1; i < frames.length; i++) for (const s of ["L", "R"] as const) if (frames[i]!.pts[`ball${s}`][1] < 0.5 && frames[i - 1]!.pts[`ball${s}`][1] >= 0.5) contacts++;
    expect(contacts / dur).toBeGreaterThanOrEqual(4.99);
  });
});

describe("lateral bound", () => {
  const { frames } = played("lateral-bound");
  const onFloor = (f: Frame, s: "L" | "R") => f.pts[`sole${s}`][1] < 1;
  it("lands and sticks on one leg (the other foot off the floor) and is airborne between", () => {
    expect(frames.some((f) => !onFloor(f, "L") && !onFloor(f, "R") && Math.min(f.pts.soleL[1], f.pts.soleR[1]) > 4), "flight").toBe(true);
    for (const s of ["L", "R"] as const) {
      const o = s === "L" ? "R" : "L";
      expect(frames.filter((f) => onFloor(f, s) && f.pts[`sole${o}`][1] > 10).length, `single-leg stick on ${s}`).toBeGreaterThan(20);
    }
    for (const f of frames) expect(onFloor(f, "L") && onFloor(f, "R"), "never both feet down").toBe(false);
  });
  it("swings the arms across the body, not out in a T", () => {
    for (const f of frames) expect(Math.max(f.pose.shL, f.pose.shR)).toBeLessThan(75);
  });
});

describe("acceleration wall drill", () => {
  const { frames } = played("wall-drill");
  it("holds a straight line from head to heel at about 45°, no pike at the hips", () => {
    for (const f of frames) {
      expect(Math.abs(f.seg.T1 - 45)).toBeLessThan(1);
      // The support leg (the lower knee) continues the trunk's line.
      const s = f.pts.kneeL[1] < f.pts.kneeR[1] ? "L" : "R";
      if (f.pts[`ball${s}`][1] < 0.5) expect(Math.abs(f.pose[`hip${s}`]), "support hip straight").toBeLessThan(4);
    }
  });
  it("drives the other knee up with the toes pulled up, hands fixed on the wall", () => {
    const top = frames.reduce((a, b) => (Math.max(b.seg.thighL, b.seg.thighR) > Math.max(a.seg.thighL, a.seg.thighR) ? b : a));
    expect(Math.max(top.seg.thighL, top.seg.thighR), "thigh near level").toBeGreaterThan(65);
    const h0 = frames[0]!.pts.handR;
    for (const f of frames) expect(Math.hypot(f.pts.handR[0] - h0[0], f.pts.handR[1] - h0[1])).toBeLessThan(0.5);
  });
});

describe("dumbbell walking lunge", () => {
  const { def, frames } = played("walking-lunge");
  it("steps forward into each lunge (it travels), back knee just off the floor at the bottom, torso tall", () => {
    expect(def.travel ?? 0).toBeGreaterThan(150);
    const lowest = Math.min(...frames.map((f) => Math.min(f.pts.kneeCapL[1], f.pts.kneeCapR[1])));
    expect(lowest).toBeGreaterThan(1);
    expect(lowest).toBeLessThan(7);
    for (const f of frames) expect(f.seg.T1).toBeLessThan(12);
  });
  it("keeps planted feet still", () => {
    for (let i = 1; i < frames.length; i++)
      for (const k of ["heelL", "heelR", "ballL", "ballR"] as const) {
        const a = frames[i - 1]!.pts[k];
        const b = frames[i]!.pts[k];
        if (a[1] < 0.3 && b[1] < 0.3) expect(Math.abs(b[0] - a[0]), k).toBeLessThan(0.4);
      }
  });
});

describe("bear crawl", () => {
  const { frames } = played("bear-crawl");
  it("crawls on hands and the balls of the feet with the knees hovering an inch or two off the floor", () => {
    for (const f of frames) {
      const knee = Math.min(f.pts.kneeCapL[1], f.pts.kneeCapR[1]);
      expect(knee).toBeGreaterThan(2);
      expect(knee).toBeLessThan(9);
      // Back flat, hips not up in the air: the hips stay below the shoulders.
      expect(f.pts.pelvis[1]).toBeLessThan(f.pts.shoulder[1]);
      expect(Math.min(f.pts.handL[1], f.pts.handR[1]) - BODY.r.hand, "a hand on the floor").toBeLessThan(0.5);
    }
  });
});
