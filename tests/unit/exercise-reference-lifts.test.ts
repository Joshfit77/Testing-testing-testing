/**
 * The Phase 3 reference demonstrations, checked against what a coach looks for in each lift (measured on the frames
 * the player draws: cm of the ~176 cm athlete, degrees). They set the standard the rest of the library is held to.
 * Passing them shows the drawing is internally consistent with these checkpoints. It is not a professional validation:
 * that needs a qualified coach's review (docs/animation/PHASE3_EXERCISE_INVENTORY.md).
 */
import { describe, expect, it } from "vitest";
import { EXERCISES } from "@/data/exercises";
import { getMotion } from "@/lib/exercise-motion";
import { compileMotion, sampleFrames } from "@/lib/exercise-motion/timeline";
import type { ExerciseMeta, Frame, Vec } from "@/lib/exercise-motion/types";

const frames = (slug: string): Frame[] => {
  const e = EXERCISES.find((x) => x.slug === slug)!;
  const meta: ExerciseMeta = { slug, name: e.name, pattern: e.pattern, category: e.category, equipment: e.equipment, timed: e.timed };
  const c = compileMotion(getMotion(slug, meta));
  return sampleFrames(c, Math.max(2, Math.round(c.duration * 60)));
};
const prop = (f: Frame, kind: string): Vec => f.props.find((p) => p.def.kind === kind)!.at;
const span = (xs: number[]) => Math.max(...xs) - Math.min(...xs);
const lowest = (fr: Frame[], y: (f: Frame) => number) => [...fr].sort((a, b) => y(a) - y(b))[0]!;
const highest = (fr: Frame[], y: (f: Frame) => number) => [...fr].sort((a, b) => y(b) - y(a))[0]!;
/** The middle of the foot along the floor (between heel and toe). */
const midFoot = (f: Frame) => (f.pts.heelR[0] + f.pts.toeR[0]) / 2;
/** A segment's lean from vertical, degrees. */
const lean = (a: Vec, b: Vec) => (Math.atan2(Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1])) * 180) / Math.PI;

describe("barbell back squat", () => {
  const fr = frames("back-squat");
  const bottom = lowest(fr, (f) => f.pts.pelvis[1]);

  it("bar placement: on the upper back, just behind and above the shoulder joint, all the way down and up", () => {
    for (const f of fr) {
      const b = prop(f, "barbell");
      expect(b[0], "behind the shoulder joint").toBeLessThan(f.pts.shoulder[0]);
      expect(f.pts.shoulder[0] - b[0]).toBeLessThan(10);
      expect(Math.abs(b[1] - f.pts.shoulder[1]), "at shoulder height").toBeLessThan(7);
    }
  });
  it("bar path: stays over the middle of the foot (within 3 cm) and travels in a near-vertical line", () => {
    for (const f of fr) expect(Math.abs(prop(f, "barbell")[0] - midFoot(f))).toBeLessThan(3);
    expect(span(fr.map((f) => prop(f, "barbell")[0])), "sideways drift of the bar").toBeLessThan(2);
  });
  it("bracing: the spine keeps one shape (no rounding or over-arching) while the torso leans", () => {
    expect(span(fr.map((f) => f.pose.spine))).toBeLessThan(2);
    expect(bottom.pose.trunk, "forward lean at the bottom").toBeGreaterThan(20);
    expect(bottom.pose.trunk).toBeLessThan(45);
  });
  it("hips and knees bend together and reach their deepest point at the same moment", () => {
    const iHip = fr.indexOf(highest(fr, (f) => f.pose.hipR));
    const iKnee = fr.indexOf(highest(fr, (f) => f.pose.kneeR));
    expect(Math.abs(iHip - iKnee)).toBeLessThan(6);
    expect(bottom.pose.kneeR).toBeGreaterThan(110);
    expect(bottom.pose.hipR).toBeGreaterThan(100);
  });
  it("depth: the hip joint drops below the top of the knee", () => {
    expect(bottom.pts.pelvis[1]).toBeLessThan(bottom.pts.kneeR[1]);
  });
  it("ankles: heels stay on the floor, feet do not slide, and the shin's lean stays within what an ankle allows", () => {
    for (const f of fr) expect(Math.abs(f.pts.heelR[1])).toBeLessThan(0.5);
    expect(span(fr.map((f) => f.pts.heelR[0]))).toBeLessThan(0.5);
    const shin = lean(bottom.pts.ankleR, bottom.pts.kneeR);
    expect(shin).toBeGreaterThan(20);
    expect(shin).toBeLessThan(42);
  });
  it("finishes standing tall: hips and knees straight again", () => {
    const top = highest(fr, (f) => f.pts.pelvis[1]);
    expect(top.pose.kneeR).toBeLessThan(8);
    expect(top.pose.trunk).toBeLessThan(12);
  });
});

describe("box squat", () => {
  const fr = frames("box-squat");
  const seat = lowest(fr, (f) => f.pts.pelvis[1]);
  it("sits back to the box with the shins close to vertical and the chest up (it folded almost flat)", () => {
    expect(lean(seat.pts.ankleR, seat.pts.kneeR), "shin").toBeLessThan(22);
    expect(seat.pose.trunk, "torso lean when seated").toBeLessThan(48);
    expect(seat.pose.trunk).toBeGreaterThan(25);
  });
  it("the bar never leaves the foot: balanced all the way down, not falling onto the box", () => {
    for (const f of fr) {
      const x = prop(f, "barbell")[0];
      expect(x, "in front of the heel").toBeGreaterThan(f.pts.heelR[0] + 3);
      expect(x, "behind the ball of the foot").toBeLessThan(f.pts.ballR[0]);
    }
  });
  it("the hips reach the top of the box and the heels stay down", () => {
    const box = seat.props.find((p) => p.def.kind === "box")!;
    const top = box.at[1] + (box.def.h ?? 0);
    // The seat of the body touches the top of the box: neither hovering above it nor sunk into it.
    expect(Math.abs(seat.pts.butt[1] - top)).toBeLessThan(1);
    // And it is over the box, not in front of it.
    expect(Math.abs(seat.pts.butt[0] - box.at[0])).toBeLessThan((box.def.w ?? 40) / 2);
    for (const f of fr) expect(Math.abs(f.pts.heelR[1])).toBeLessThan(0.5);
  });
});

describe("barbell bench press", () => {
  const fr = frames("bench-press");
  const top = highest(fr, (f) => prop(f, "barbell")[1]);
  const bottom = lowest(fr, (f) => prop(f, "barbell")[1]);
  it("locks out with the bar over the shoulder joint and straight arms", () => {
    expect(Math.abs(prop(top, "barbell")[0] - top.pts.shoulder[0])).toBeLessThan(2.5);
    expect(top.pose.elR).toBeLessThan(10);
  });
  it("lowers to the lower chest: the bar touches down toward the feet from the shoulders, not over the neck", () => {
    const toward = (prop(bottom, "barbell")[0] - bottom.pts.shoulder[0]) * Math.sign(bottom.pts.pelvis[0] - bottom.pts.shoulder[0]);
    expect(toward).toBeGreaterThan(8);
    expect(toward).toBeLessThan(22);
  });
  it("the forearms stay close to vertical under the bar at the bottom", () => {
    expect(lean(bottom.pts.elbowR, bottom.pts.handR)).toBeLessThan(15);
  });
  it("the hands hold the bar throughout, the hips stay on the bench and the feet stay flat", () => {
    for (const f of fr) {
      const b = prop(f, "barbell");
      expect(Math.hypot(f.pts.handR[0] - b[0], f.pts.handR[1] - b[1])).toBeLessThan(1);
      expect(Math.abs(f.pts.heelR[1])).toBeLessThan(0.5);
    }
    expect(span(fr.map((f) => f.pts.pelvis[1]))).toBeLessThan(1);
  });
});

describe("conventional deadlift", () => {
  const fr = frames("conventional-deadlift");
  const start = lowest(fr, (f) => prop(f, "barbell")[1]);
  const lockout = highest(fr, (f) => prop(f, "barbell")[1]);
  it("starts from the floor: plates down, bar over mid-foot close to the shins, shoulders just ahead of the bar", () => {
    const b = prop(start, "barbell");
    expect(Math.abs(b[0] - midFoot(start))).toBeLessThan(3);
    const ahead = start.pts.shoulder[0] - b[0];
    expect(ahead).toBeGreaterThanOrEqual(0);
    expect(ahead).toBeLessThan(9);
    // Hips above the knees and below the shoulders: a hinge, not a squat.
    expect(start.pts.pelvis[1]).toBeGreaterThan(start.pts.kneeR[1]);
    expect(start.pts.pelvis[1]).toBeLessThan(start.pts.shoulder[1]);
  });
  it("bar path: a near-vertical line over the foot, hands on the bar, arms long", () => {
    expect(span(fr.map((f) => prop(f, "barbell")[0]))).toBeLessThan(4);
    for (const f of fr) {
      const b = prop(f, "barbell");
      expect(Math.hypot(f.pts.handR[0] - b[0], f.pts.handR[1] - b[1])).toBeLessThan(1);
      expect(f.pose.elR, "arms stay straight").toBeLessThan(8);
    }
  });
  it("the back keeps one shape from floor to lockout and the heels stay down", () => {
    expect(span(fr.map((f) => f.pose.spine))).toBeLessThan(2);
    for (const f of fr) expect(Math.abs(f.pts.heelR[1])).toBeLessThan(0.5);
  });
  it("locks out standing tall, without leaning back", () => {
    expect(lockout.pose.kneeR).toBeLessThan(8);
    expect(lockout.pose.trunk).toBeLessThan(8);
    expect(lockout.pose.trunk).toBeGreaterThan(-4);
  });
});

describe("dumbbell biceps curl", () => {
  const fr = frames("dumbbell-curl");
  it("the upper arms stay by the sides and the body does not swing", () => {
    expect(span(fr.map((f) => f.pts.elbowR[0]))).toBeLessThan(6);
    expect(span(fr.map((f) => f.pts.elbowR[1]))).toBeLessThan(6);
    expect(span(fr.map((f) => f.pose.trunk))).toBeLessThan(3);
  });
  it("curls through the elbow's full range: from nearly straight to the hands near the shoulders", () => {
    expect(Math.min(...fr.map((f) => f.pose.elR))).toBeLessThan(12);
    expect(Math.max(...fr.map((f) => f.pose.elR))).toBeGreaterThan(125);
    const top = highest(fr, (f) => f.pts.handR[1]);
    expect(top.pts.shoulder[1] - top.pts.handR[1]).toBeLessThan(16);
  });
  it("each dumbbell stays in its hand, and lowering takes at least as long as lifting", () => {
    for (const f of fr) {
      const d = f.props.find((p) => p.def.id === "dbR")!.at;
      expect(Math.hypot(f.pts.handR[0] - d[0], f.pts.handR[1] - d[1])).toBeLessThan(1);
    }
    const y = fr.map((f) => f.pts.handR[1]);
    let up = 0;
    let down = 0;
    for (let i = 1; i < y.length; i++) {
      if (y[i]! - y[i - 1]! > 0.05) up++;
      else if (y[i - 1]! - y[i]! > 0.05) down++;
    }
    expect(down).toBeGreaterThanOrEqual(up);
  });
});
