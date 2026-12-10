/**
 * Regression tests for the standing cable chest fly, rebuilt 2026-11-20. The old demonstration had the pulleys at the top
 * of the towers and finished with the hands dropped to the hips and the elbows folded: a crossover pushdown, not a fly.
 * These check the movement on frames sampled as the player draws them (normal and 0.5× speed). They cannot judge how it
 * looks; the review sheets are for a person, and no coach has reviewed it.
 *
 * Owner review, 2026-12-03 ("where's his hands, the chest fly looks awful"): drawn flat, the arms reaching toward the
 * camera shrank to stubs folded against the chest, the fists were small, and the handles and cables were painted behind
 * the arms. The last block checks what was changed: the arms are drawn with depth, the hands come together on handles
 * drawn in front of them, and the cables run in front of the arms.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { EXERCISES } from "@/data/exercises";
import { getMotion } from "@/lib/exercise-motion";
import { CHEST_FLY, chestFlyArm } from "@/lib/exercise-motion/patterns/upper";
import { arm } from "@/lib/exercise-motion/anatomy/limbs";
import { SKIN_NEAR } from "@/lib/exercise-motion/anatomy/paint";
import { DEPTH_CAMERA, armDepthOf, depthScale } from "@/lib/exercise-motion/skeleton";
import { fitCamera, renderFrame } from "@/lib/exercise-motion/render";
import { compileMotion, evaluate, motionBounds } from "@/lib/exercise-motion/timeline";
import type { ExerciseMeta, Frame, MotionDef, Vec } from "@/lib/exercise-motion/types";

const SLUG = "cable-chest-fly";
const e = EXERCISES.find((x) => x.slug === SLUG)!;
const meta: ExerciseMeta = { slug: SLUG, name: e.name, pattern: e.pattern, category: e.category, equipment: e.equipment, timed: e.timed };

function played(fps: number): { def: MotionDef; frames: Frame[]; duration: number } {
  const def = getMotion(SLUG, meta);
  const c = compileMotion(def);
  const n = Math.round(c.duration * fps);
  return { def, duration: c.duration, frames: Array.from({ length: n }, (_, k) => evaluate(c, (k / n) * c.duration)) };
}
const dist = (a: Vec, b: Vec) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const shoulderY = (f: Frame) => (f.pts.shoulderL[1] + f.pts.shoulderR[1]) / 2;
const gap = (f: Frame) => f.pts.handL[0] - f.pts.handR[0];

describe("cable chest fly", () => {
  const { def, frames, duration } = played(60);
  const slow = played(120).frames;
  const widest = frames.reduce((a, f) => (gap(f) > gap(a) ? f : a));
  const closest = frames.reduce((a, f) => (gap(f) < gap(a) ? f : a));

  it("is drawn from the front with both towers and a cable from each pulley to its own hand", () => {
    expect(def.view).toBe("front");
    const cables = def.props!.filter((p) => p.kind === "cable");
    expect(cables.map((c) => c.to)).toEqual([{ lm: "handL" }, { lm: "handR" }]);
    expect(def.props!.filter((p) => p.kind === "cableTower")).toHaveLength(2);
    for (const f of frames) {
      for (const p of f.props.filter((r) => r.def.kind === "cable")) {
        const hand = (p.def.to as { lm: "handL" | "handR" }).lm;
        expect(dist(p.to!, f.pts[hand]), "cable ends at the hand").toBeLessThan(0.01);
      }
    }
  });

  it("sets the pulleys at about shoulder height (as the instructions say), on the towers, and they never move", () => {
    const sy = shoulderY(frames[0]!);
    for (const c of def.props!.filter((p) => p.kind === "cable")) {
      const at = c.at as Vec;
      expect(Math.abs(at[1] - sy), "pulley height vs shoulder").toBeLessThan(6);
      expect(Math.abs(Math.abs(at[0]) - (CHEST_FLY.towerX - 14))).toBeLessThan(0.01);
    }
    expect(e.instructions[0]).toMatch(/shoulder height/);
    for (const f of frames) for (const p of f.props) if (p.def.kind === "cable") expect(p.at).toEqual(frames[0]!.props.find((q) => q.def.id === p.def.id)!.at);
  });

  it("opens wide at the stretch and closes with the handles together in front of the lower chest, never crossing", () => {
    // Stretch: hands out wide at about shoulder height.
    expect(gap(widest)).toBeGreaterThan(140);
    expect(Math.abs(widest.pts.handL[1] - shoulderY(widest))).toBeLessThan(10);
    // Squeeze: the handles together at the midline (the centres of the two grips a fist's width apart, so the knuckles
    // nearly meet and the fists never overlap), below the chest muscles and above the bottom of the ribcage.
    expect(gap(closest)).toBeGreaterThan(10);
    expect(gap(closest)).toBeLessThan(15);
    const drop = shoulderY(closest) - closest.pts.handL[1];
    expect(drop).toBeGreaterThan(18);
    expect(drop).toBeLessThan(30);
    expect(closest.pts.handL[1]).toBeGreaterThan(closest.pts.belly[1] + 1);
    for (const f of [...frames, ...slow]) expect(gap(f), "the hands never cross").toBeGreaterThan(10);
  });

  it("is a fly, not a press: the elbows stay a fixed, slight bend and the hand stays a full arm's reach from the shoulder", () => {
    expect(CHEST_FLY.elbowDeg).toBeGreaterThanOrEqual(10);
    expect(CHEST_FLY.elbowDeg).toBeLessThanOrEqual(30);
    // A press brings the hands in toward the shoulders; a fly keeps them on an arc at a nearly constant 3D distance.
    // At the stretch the arm is almost in the picture plane, so its projected reach is the real one.
    const reach = dist(widest.pts.shoulderL, widest.pts.handL);
    const full = 32 + 31;
    expect(reach).toBeGreaterThan(full * 0.9);
    // The hand sweeps round the shoulder from slightly behind the body to just past straight ahead (toward the midline).
    expect(CHEST_FLY.openDeg).toBeLessThan(0);
    expect(CHEST_FLY.closeDeg).toBeGreaterThanOrEqual(90);
    expect(CHEST_FLY.closeDeg).toBeLessThanOrEqual(105);
  });

  it("the elbows point out and down: wider than the hands at the squeeze, below the shoulder-to-hand line at the stretch", () => {
    const sq = chestFlyArm(1, 1);
    expect(sq.elbow[0], "elbow outside the hand").toBeGreaterThan(sq.hand[0] + 8);
    const st = chestFlyArm(0, 1);
    // At the stretch the elbow sits below the straight line from the shoulder to the hand, so the bend shows.
    const lineY = (st.hand[1] * st.elbow[0]) / st.hand[0];
    expect(st.elbow[1]).toBeLessThan(lineY - 3);
    // The elbow keeps the same bend in 3D all the way.
    for (const t of [0, 0.25, 0.5, 0.75, 1]) {
      const a = chestFlyArm(t, 1);
      const u = a.elbow3;
      const f = [a.hand3[0] - u[0], a.hand3[1] - u[1], a.hand3[2] - u[2]];
      const [fx, fy, fz] = f as [number, number, number];
      const cos = (u[0] * fx + u[1] * fy + u[2] * fz) / (Math.hypot(...u) * Math.hypot(fx, fy, fz));
      expect((Math.acos(cos) * 180) / Math.PI).toBeCloseTo(CHEST_FLY.elbowDeg, 0);
    }
  });

  it("keeps the hands at chest height through the whole arc (never above the shoulders, never down at the hips)", () => {
    for (const f of [...frames, ...slow]) {
      const sy = shoulderY(f);
      for (const h of [f.pts.handL, f.pts.handR]) {
        expect(h[1]).toBeLessThan(sy + 6);
        expect(h[1]).toBeGreaterThan(f.pts.belly[1]);
      }
    }
  });

  it("stands still: feet planted, pelvis steady, a slight lean toward the camera", () => {
    for (const s of ["L", "R"] as const) {
      const xs = frames.map((f) => f.pts[`ankle${s}`][0]);
      expect(Math.max(...xs) - Math.min(...xs)).toBeLessThan(0.5);
    }
    const py = frames.map((f) => f.pts.pelvis[1]);
    expect(Math.max(...py) - Math.min(...py)).toBeLessThan(0.5);
    for (const f of frames) expect(f.pose.trunkD).toBeGreaterThan(5);
  });

  describe("drawn with depth (owner review 2026-12-03)", () => {
    const depth = (f: Frame, s: "L" | "R") => armDepthOf(f.pose, s);

    it("knows which way each arm leaves the picture: a little behind the body at the stretch, toward the camera at the squeeze", () => {
      expect(def.armDepth).toBe(true);
      for (const f of frames) expect(f.armDepth).toBe(true);
      // The loop starts at the stretch. (The hands are widest a moment later, as the arms pass through the picture plane.)
      const stretch = frames[0]!;
      expect(Math.abs(depth(widest, "L").hand), "widest: the arm lies in the picture plane").toBeLessThan(6);
      for (const s of ["L", "R"] as const) {
        expect(depth(stretch, s).hand, "stretch: the hand is behind the shoulders").toBeLessThan(-8);
        expect(depth(stretch, s).hand).toBeGreaterThan(-25);
        // Squeeze: the hand is most of an arm's length in front of the shoulder, the elbow about half of that.
        expect(depth(closest, s).hand).toBeGreaterThan(45);
        expect(depth(closest, s).hand).toBeLessThan(32 + 31);
        expect(depth(closest, s).elbow).toBeGreaterThan(18);
        expect(depth(closest, s).elbow).toBeLessThan(depth(closest, s).hand - 15);
      }
      // The depth the drawing uses is the depth of the arm that was posed in 3D, at both ends of the movement.
      for (const [f, t] of [[closest, 1], [stretch, 0]] as const) {
        const a3 = chestFlyArm(t, 1);
        expect(Math.abs(depth(f, "L").hand - a3.hand3[2])).toBeLessThan(1);
        expect(Math.abs(depth(f, "L").elbow - a3.elbow3[2])).toBeLessThan(1);
      }
      // It changes smoothly: no frame-to-frame jump in either joint's depth, the loop's seam included.
      for (const fs of [frames, slow]) {
        const worst = Math.max(...fs.map((f, i) => Math.abs(depth(f, "L").hand - depth(fs[(i + 1) % fs.length]!, "L").hand)));
        expect(worst).toBeLessThan(fs === frames ? 3.5 : 1.8);
      }
    });

    it("draws what is nearer larger, by the same rule for every part, and leaves an arm in the picture plane as it was", () => {
      expect(depthScale(0)).toBe(1);
      expect(depthScale(50)).toBeCloseTo(DEPTH_CAMERA / (DEPTH_CAMERA - 50), 10);
      expect(depthScale(-20)).toBeLessThan(1);
      for (let z = -60; z < 60; z += 5) expect(depthScale(z + 5)).toBeGreaterThan(depthScale(z));
      // A fist at arm's length is drawn between a fifth and a half larger: enough to read as in front, not a caricature.
      expect(depthScale(depth(closest, "L").hand)).toBeGreaterThan(1.2);
      expect(depthScale(depth(closest, "L").hand)).toBeLessThan(1.5);
      // Beyond any reach the rule stops growing instead of running away.
      expect(depthScale(1000)).toBe(depthScale(80));
    });

    /** A stand-in for the browser's Path2D (the test environment has none) that keeps the points a path runs through. */
    let traced: Vec[] = [];
    class TracedPath {
      moveTo(x: number, y: number) { traced.push([x, y]); }
      lineTo(x: number, y: number) { traced.push([x, y]); }
      quadraticCurveTo(_cx: number, _cy: number, x: number, y: number) { traced.push([x, y]); }
      bezierCurveTo(_a: number, _b: number, _c: number, _d: number, x: number, y: number) { traced.push([x, y]); }
      closePath() {}
      rect() {}
      arc() {}
      ellipse() {}
      addPath() {}
    }
    beforeAll(() => vi.stubGlobal("Path2D", TracedPath));
    afterAll(() => vi.unstubAllGlobals());

    it("draws a wider fist at the squeeze, where it is nearest, than at the stretch or than a flat drawing would", () => {
      // The arm's silhouette as the painter builds it: how wide it is across the forearm within 8 cm of the grip.
      const fistAcross = (f: Frame, withDepth: boolean) => {
        traced = [];
        arm({} as CanvasRenderingContext2D, f.pts.shoulderL, f.pts.elbowL, f.pts.handL, SKIN_NEAR, {}, { front: true, depth: withDepth ? depth(f, "L") : undefined });
        const d: Vec = [f.pts.handL[0] - f.pts.elbowL[0], f.pts.handL[1] - f.pts.elbowL[1]];
        const L = Math.hypot(d[0], d[1]);
        const n: Vec = [-d[1] / L, d[0] / L];
        const across = traced.filter((q) => dist(q, f.pts.handL) < 8).map((q) => (q[0] - f.pts.handL[0]) * n[0] + (q[1] - f.pts.handL[1]) * n[1]);
        expect(across.length).toBeGreaterThan(8);
        return Math.max(...across) - Math.min(...across);
      };
      expect(fistAcross(closest, true)).toBeGreaterThan(fistAcross(closest, false) * 1.12);
      expect(fistAcross(closest, true)).toBeGreaterThan(fistAcross(frames[0]!, true) * 1.15);
      // Without depth the fist is the same size wherever the hand is.
      expect(fistAcross(closest, false)).toBeCloseTo(fistAcross(frames[0]!, false), 1);
    });

    it("draws each handle and its cable after the athlete, so they show in front of the arms", () => {
      for (const c of def.props!.filter((p) => p.kind === "cable")) {
        expect(c.layer).toBe("front");
        expect(c.variant).toBe("stirrup");
      }
      // The squeeze, drawn into a stand-in canvas that writes down each fill and stroke with its colour, in order.
      const calls: string[] = [];
      const state: Record<string, unknown> = { globalAlpha: 1, fillStyle: "", strokeStyle: "", lineWidth: 1, canvas: { width: 640, height: 480 } };
      const colour = (v: unknown) => (typeof v === "string" ? v : "gradient");
      const ctx = new Proxy(state, {
        get(t, k: string) {
          if (k in t) return t[k];
          if (k === "createLinearGradient" || k === "createRadialGradient") return () => ({ addColorStop() {} });
          if (k === "fill") return () => calls.push(`fill ${colour(t.fillStyle)}`);
          if (k === "stroke") return () => calls.push(`stroke ${colour(t.strokeStyle)}`);
          return () => undefined;
        },
        set(t, k: string, v: unknown) {
          t[k] = v;
          return true;
        },
      }) as unknown as CanvasRenderingContext2D;
      const c = compileMotion(def);
      renderFrame(ctx, closest, fitCamera(motionBounds(c), 640, 480, 1), { style: "athlete", floor: "none" });
      const lastSkin = calls.lastIndexOf(`fill ${SKIN_NEAR.base}`);
      const straps = calls.map((x, i) => (x === "stroke #1c1d21" ? i : -1)).filter((i) => i >= 0);
      expect(lastSkin, "the athlete's skin was painted").toBeGreaterThan(-1);
      expect(straps, "one pair of straps per handle").toHaveLength(2);
      for (const i of straps) expect(i, "the straps are stroked after the last skin is filled").toBeGreaterThan(lastSkin);
      expect(calls.lastIndexOf("stroke #c3c8ce"), "so is the cable").toBeGreaterThan(lastSkin);
    });
  });

  it("moves smoothly and loops without a jump, with a slower return than the squeeze", () => {
    const step = (fs: Frame[]) => Math.max(...fs.map((f, i) => dist(f.pts.handL, fs[(i + 1) % fs.length]!.pts.handL)));
    // At 60 fps no hand moves more than ~3.5 cm between frames, including from the last frame back to the first.
    expect(step(frames)).toBeLessThan(3.5);
    expect(step(slow)).toBeLessThan(1.8);
    // About 1.2 s in, 2 s back, with short holds: 3.5–4.5 s per rep.
    expect(duration).toBeGreaterThan(3.5);
    expect(duration).toBeLessThan(4.5);
    const tClose = frames.indexOf(closest) / frames.length;
    expect(tClose).toBeGreaterThan(0.3);
    expect(tClose).toBeLessThan(0.55);
  });
});
