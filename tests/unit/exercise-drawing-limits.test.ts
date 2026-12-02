import { describe, expect, it } from "vitest";
import { EXERCISE_DRAWING_LIMITS } from "@/data/exercise-drawing-limits";
import { EXERCISE_REVIEW_NOTES } from "@/data/exercise-review-notes";
import { EXERCISES } from "@/data/exercises";
import { compileMotion, evaluate, getMotion } from "@/lib/exercise-motion";
import type { ExerciseMeta } from "@/lib/exercise-motion/types";

/**
 * Honest drawings: when two exercises are animated identically (same joints, same equipment, frame for frame), the
 * drawing cannot be showing what makes them different. At most one of them may stand without a note; every other one
 * must say, under its animation, what the drawing cannot show.
 */

const metaOf = (e: (typeof EXERCISES)[number]): ExerciseMeta => ({ slug: e.slug, name: e.name, pattern: e.pattern, category: e.category, equipment: e.equipment, timed: e.timed });

/** The movement as drawn: every joint angle and every piece of equipment, sampled through one loop. */
function movement(e: (typeof EXERCISES)[number]): string {
  const c = compileMotion(getMotion(e.slug, metaOf(e)));
  const out: unknown[] = [];
  for (let k = 0; k < 48; k++) {
    const f = evaluate(c, (k / 48) * c.duration);
    out.push([
      Object.entries(f.pose).map(([key, v]) => [key, Math.round((v as number) * 100) / 100]),
      f.props.map((p) => [p.def.kind, p.def.orient ?? "", p.def.variant ?? "", p.def.size ?? "", Math.round(p.at[0] * 10) / 10, Math.round(p.at[1] * 10) / 10]),
    ]);
  }
  return JSON.stringify(out);
}

describe("what a drawing cannot show is stated", () => {
  const slugs = new Set(EXERCISES.map((e) => e.slug));

  it("every note belongs to an exercise in the library and is a full sentence", () => {
    for (const [slug, note] of Object.entries(EXERCISE_DRAWING_LIMITS)) {
      expect(slugs.has(slug), slug).toBe(true);
      expect(note.length, slug).toBeGreaterThan(40);
      expect(note.trim().endsWith("."), slug).toBe(true);
    }
  });

  it("exercises animated identically say what the drawing leaves out (all but one of each group)", () => {
    const groups = new Map<string, string[]>();
    for (const e of EXERCISES) {
      const key = movement(e);
      groups.set(key, [...(groups.get(key) ?? []), e.slug]);
    }
    const shared = [...groups.values()].filter((g) => g.length > 1);
    // The audit found these groups (docs/animation/PHASE3_EXERCISE_INVENTORY.md); if none are found the check is broken.
    expect(shared.length).toBeGreaterThan(0);
    const unexplained = shared.map((g) => g.filter((s) => !EXERCISE_DRAWING_LIMITS[s] && !EXERCISE_REVIEW_NOTES[s])).filter((g) => g.length > 1);
    expect(unexplained).toEqual([]);
  });

  it("never claims a number or a validation it does not have", () => {
    for (const note of Object.values(EXERCISE_DRAWING_LIMITS)) {
      expect(note).not.toMatch(/\d+\s?%/);
      expect(note.toLowerCase()).not.toMatch(/validated|certified|clinically|proven/);
    }
  });
});
