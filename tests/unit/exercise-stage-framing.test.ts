/**
 * Framing the fixed equipment beside the athlete: a rack, a cable tower, a pull-up frame, a wall, a mat seen from above.
 *
 * A picture is fitted to the athlete and the equipment they move (motionBounds). That used to be all: where the picture
 * so fitted was too narrow for the equipment beside them, a tower was cut in half by the side of the picture, and in
 * full screen on a phone held upright a squat rack was reduced to the stub of its foot at the edge. Now a piece that
 * shows in part is brought wholly in (stageBounds), and these tests hold that for every exercise, in every camera
 * view, at every picture shape the app uses.
 *
 * The reach of each piece is the engine's own statement of what it draws (sceneryReaches); one test below checks that
 * statement against the rack's drawn size, taken from the drawing code, so the two cannot drift apart unnoticed.
 */
import { describe, expect, it } from "vitest";
import { compileMotion, evaluate, fitCamera, getMotionViews, motionBounds, sceneryReaches, stageBounds, type ExerciseMeta } from "@/lib/exercise-motion";
import { EXERCISES } from "@/data/exercises";

/** Picture shapes in the app (CSS px): name, width, height. */
const SHAPES: [string, number, number][] = [
  ["the exercise page on a phone", 359, 375],
  ["a 5:6 picture without controls", 390, 468],
  ["the exercise pop-up (4:3)", 480, 360],
  ["a square picture", 300, 300],
  ["full screen on a phone held upright", 390, 786],
  ["full screen on a small phone held upright", 320, 510],
  ["full screen on a phone held sideways", 844, 332],
  ["a thumbnail", 56, 44],
];

const metaOf = (slug: string): ExerciseMeta => {
  const e = EXERCISES.find((x) => x.slug === slug)!;
  return { slug: e.slug, name: e.name, pattern: e.pattern, category: e.category, equipment: e.equipment, timed: e.timed } as ExerciseMeta;
};

/** Every exercise in each of its camera views, compiled once. */
const ALL = EXERCISES.flatMap((e) => getMotionViews(e.slug, metaOf(e.slug)).map((v) => ({ id: `${e.slug} [${v.view}]`, slug: e.slug, def: v.def, c: compileMotion(v.def) })));

/** The part of the scene a picture shows, side to side (cm, relative to the camera). */
function seen(bounds: { x0: number; x1: number; y0: number; y1: number }, w: number, h: number) {
  const cam = fitCamera(bounds, w, h, 1);
  const cx = (bounds.x0 + bounds.x1) / 2;
  const half = w / cam.scale / 2;
  return { x0: cx - half, x1: cx + half, cam };
}

describe("framing the fixed equipment beside the athlete", () => {
  it("covers the library: every exercise and view compiles, and a good number have such equipment", () => {
    expect(ALL.length).toBeGreaterThanOrEqual(EXERCISES.length);
    const withPieces = ALL.filter((m) => sceneryReaches(m.c).length > 0);
    expect(withPieces.length).toBeGreaterThan(30);
    // The drills' floor markings, cables, bands and thin mats are not pieces standing in the picture.
    expect(sceneryReaches(ALL.find((m) => m.slug === "pro-agility-shuttle")!.c)).toEqual([]);
    expect(sceneryReaches(ALL.find((m) => m.slug === "dumbbell-curl")!.c)).toEqual([]);
  });

  it("no piece is cut by the side of the picture: it is wholly in, or wholly out", () => {
    const cut: string[] = [];
    for (const m of ALL) {
      const pieces = sceneryReaches(m.c);
      if (!pieces.length) continue;
      for (const [name, w, h] of SHAPES) {
        const v = seen(stageBounds(m.c, w, h), w, h);
        for (const [a, b] of pieces) {
          const whollyIn = a >= v.x0 - 0.01 && b <= v.x1 + 0.01;
          // Out, or showing at most the 2 cm its reach has to spare plus 2 cm of itself.
          const out = b <= v.x0 + 4 || a >= v.x1 - 4;
          if (!whollyIn && !out) cut.push(`${m.id} in ${name}: a piece from ${a.toFixed(0)} to ${b.toFixed(0)} cm, picture from ${v.x0.toFixed(0)} to ${v.x1.toFixed(0)} cm`);
        }
      }
    }
    expect(cut).toEqual([]);
  });

  it("never does it at the athlete's expense: the athlete and the measured equipment stay in the picture, and the floor stays where it was", () => {
    const bad: string[] = [];
    for (const m of ALL) {
      const figure = motionBounds(m.c);
      for (const [name, w, h] of SHAPES) {
        const b = stageBounds(m.c, w, h, figure);
        if (b === figure) continue;
        const v = seen(b, w, h);
        const before = fitCamera(figure, w, h, 1);
        if (figure.x0 < v.x0 - 0.01 || figure.x1 > v.x1 + 0.01) bad.push(`${m.id} in ${name}: the athlete leaves the picture`);
        if (b.y0 !== figure.y0 || b.y1 !== figure.y1) bad.push(`${m.id} in ${name}: the height changed`);
        // Widening only ever makes the picture show more: the scale goes down, never up, and never by more than half.
        if (v.cam.scale > before.scale + 1e-9) bad.push(`${m.id} in ${name}: magnified`);
        if (v.cam.scale < before.scale * 0.5) bad.push(`${m.id} in ${name}: the athlete is less than half the size (${(v.cam.scale / before.scale).toFixed(2)})`);
      }
    }
    expect(bad).toEqual([]);
  });

  it("leaves a picture alone when the equipment is already whole in it (the back squat on its page)", () => {
    const m = ALL.find((x) => x.slug === "back-squat")!;
    const figure = motionBounds(m.c);
    expect(stageBounds(m.c, 359, 375, figure)).toBe(figure);
    // And a movement with no fixed equipment is never touched, whatever the shape.
    const curl = ALL.find((x) => x.slug === "dumbbell-curl")!;
    const curlFigure = motionBounds(curl.c);
    for (const [, w, h] of SHAPES) expect(stageBounds(curl.c, w, h, curlFigure)).toBe(curlFigure);
  });

  it("brings the squat rack wholly into full screen on a phone held upright, where it used to be cut to the stub of its foot", () => {
    const m = ALL.find((x) => x.slug === "back-squat")!;
    const rack = evaluate(m.c, 0).props.find((p) => p.def.kind === "rack")!;
    // As drawn (props-athlete.ts rack): a base tube from 34 cm behind the uprights to 34 cm in front, 4 cm thick.
    const foot: [number, number] = [rack.at[0] - 36, rack.at[0] + 36];
    const [reach] = sceneryReaches(m.c);
    expect(reach![0]).toBeLessThanOrEqual(foot[0]);
    expect(reach![1]).toBeGreaterThanOrEqual(foot[1]);
    const before = seen(motionBounds(m.c), 390, 786);
    expect(foot[0]).toBeLessThan(before.x0);
    expect(foot[1]).toBeGreaterThan(before.x0);
    const after = seen(stageBounds(m.c, 390, 786), 390, 786);
    expect(foot[0]).toBeGreaterThanOrEqual(after.x0);
    expect(foot[1]).toBeLessThanOrEqual(after.x1);
    // The athlete is still larger than on the page.
    expect(after.cam.scale).toBeGreaterThan(seen(stageBounds(m.c, 359, 375), 359, 375).cam.scale);
  });

  it("brings a cable tower that the page's picture cut in half wholly into it (the standing cable row)", () => {
    const m = ALL.find((x) => x.slug === "standing-cable-row")!;
    const tower = evaluate(m.c, 0).props.find((p) => p.def.kind === "cableTower")!;
    // As drawn (props-athlete.ts cableTower): a base from 22 cm either side of its centre, 3.5 cm thick.
    const base: [number, number] = [tower.at[0] - 24, tower.at[0] + 24];
    const before = seen(motionBounds(m.c), 359, 375);
    expect(base[0]).toBeLessThan(before.x1);
    expect(base[1]).toBeGreaterThan(before.x1);
    const after = seen(stageBounds(m.c, 359, 375), 359, 375);
    expect(base[1]).toBeLessThanOrEqual(after.x1);
    expect(base[0]).toBeGreaterThanOrEqual(after.x0);
  });

  it("leaves equipment that is wholly outside the picture outside it: the cable leads out, and the athlete is not shrunk to reach it", () => {
    // The Pallof press is seen from the front with the tower well off to the side.
    const m = ALL.find((x) => x.slug === "pallof-press")!;
    const figure = motionBounds(m.c);
    expect(sceneryReaches(m.c).length).toBeGreaterThan(0);
    expect(stageBounds(m.c, 359, 375, figure)).toBe(figure);
  });

  it("keeps a motion's own frame, and copes with a stage that has no size yet", () => {
    const framed = ALL.filter((m) => m.def.frame);
    for (const m of framed) expect(stageBounds(m.c, 390, 786)).toEqual(m.def.frame);
    const m = ALL.find((x) => x.slug === "back-squat")!;
    const figure = motionBounds(m.c);
    expect(stageBounds(m.c, 0, 0, figure)).toBe(figure);
    expect(stageBounds(m.c, 390, 0, figure)).toBe(figure);
  });
});
