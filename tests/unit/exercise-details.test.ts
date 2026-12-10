import { describe, expect, it } from "vitest";
import { EXERCISES } from "@/data/exercises";
import { describeExercise, rankAlternatives, type ExerciseRecord } from "@/lib/coach/exercise-details";
import type { Equipment } from "@/lib/domain/types";
import { renderToStaticMarkup } from "react-dom/server";
import { Markdown } from "@/components/coach/markdown";

/** get_exercise_details (Phase 4, section 11): the catalog record, honest demonstration status and ranked alternatives. */
const CATALOG: ExerciseRecord[] = EXERCISES.map((e) => ({
  slug: e.slug,
  name: e.name,
  equipment: e.equipment,
  primary_muscles: e.primary,
  secondary_muscles: e.secondary,
  movement_pattern: e.pattern,
  category: e.category,
  difficulty: e.difficulty,
  form_cues: e.cues,
  common_mistakes: e.mistakes,
}));
const get = (slug: string) => CATALOG.find((e) => e.slug === slug)!;

describe("get_exercise_details", () => {
  it("returns the catalog record with its page link, and never calls an unreviewed demonstration professionally validated", () => {
    const d = describeExercise(get("back-squat"), CATALOG, { listed: [], equipment: null, painSkipped: [] });
    expect(d.link).toBe("/train/exercises/back-squat");
    expect(d.primary_muscles).toEqual(get("back-squat").primary_muscles);
    expect(d.form_cues.length).toBeGreaterThan(0);
    expect(d.demonstration.professionally_reviewed).toBe(false);
    expect(d.demonstration.review).toMatch(/our own engineering review/i);
    expect(d.note).toContain("[Barbell Back Squat](/train/exercises/back-squat)");
    expect(d.for_this_athlete.equipment_allows).toBeNull();
  });

  it("ranks alternatives: same movement and shared muscles first, each with a link and a reason", () => {
    const alts = rankAlternatives(get("back-squat"), CATALOG, { listed: [], equipment: null, painSkipped: [] });
    expect(alts.length).toBeGreaterThan(0);
    expect(alts.length).toBeLessThanOrEqual(5);
    for (const a of alts) {
      expect(a.slug).not.toBe("back-squat");
      expect(a.link).toBe(`/train/exercises/${a.slug}`);
      expect(a.why).toMatch(/same movement|also trains|listed/);
    }
    expect(alts[0]!.why).toContain("same movement (squat)");
  });

  it("a listed alternative ranks above an unlisted one with the same score otherwise", () => {
    const unlisted = rankAlternatives(get("back-squat"), CATALOG, { listed: [], equipment: null, painSkipped: [] });
    const last = unlisted.at(-1)!.slug;
    const listed = rankAlternatives(get("back-squat"), CATALOG, { listed: [last], equipment: null, painSkipped: [] });
    expect(listed[0]!.slug).toBe(last);
    expect(listed[0]!.why).toContain("listed as an alternative in the app");
  });

  it("leaves out what the member's equipment doesn't allow and anything they recently skipped for pain", () => {
    const opts = { listed: [], equipment: ["dumbbell" as const], painSkipped: ["goblet-squat"] };
    const d = describeExercise(get("back-squat"), CATALOG, opts);
    expect(d.for_this_athlete.equipment_allows).toBe(false);
    for (const a of d.alternatives) {
      expect(a.slug).not.toBe("goblet-squat");
      const eq = get(a.slug).equipment;
      expect(eq.some((q) => ["dumbbell", "bodyweight", "mat", "bench", "box"].includes(q))).toBe(true);
    }
    expect(describeExercise(get("bench-press"), CATALOG, { listed: [], equipment: null, painSkipped: ["bench-press"] }).for_this_athlete.skipped_for_pain_recently).toBe(true);
  });

  it("says what the member's equipment is missing (Phase 5, QC-3): a barbell without a rack doesn't do a back squat", () => {
    const d = describeExercise(get("back-squat"), CATALOG, { listed: [], equipment: ["barbell"], painSkipped: [] });
    expect(d.for_this_athlete).toMatchObject({ equipment_allows: false, equipment_missing: "a squat rack" });
    const ok = describeExercise(get("back-squat"), CATALOG, { listed: [], equipment: ["barbell", "rack"], painSkipped: [] });
    expect(ok.for_this_athlete.equipment_allows).toBe(true);
    expect(ok.for_this_athlete).not.toHaveProperty("equipment_missing");
    // Alternatives follow the same rule (a front squat needs the rack too) and say in words what each needs.
    const listed = EXERCISES.find((e) => e.slug === "back-squat")!.alternatives;
    expect(listed).toEqual(expect.arrayContaining(["front-squat", "goblet-squat", "bulgarian-split-squat"]));
    const barbellOnly = describeExercise(get("back-squat"), CATALOG, { listed, equipment: ["barbell"], painSkipped: [] });
    expect(barbellOnly.alternatives.map((a) => a.slug)).not.toContain("front-squat");
    const any = describeExercise(get("back-squat"), CATALOG, { listed, equipment: null, painSkipped: [] });
    const why = (slug: string) => any.alternatives.find((a) => a.slug === slug)?.why;
    expect(why("front-squat")).toMatch(/; needs a barbell and a squat rack$/);
    expect(why("goblet-squat")).toMatch(/; needs dumbbells or a kettlebell$/);
    expect(why("bulgarian-split-squat")).toMatch(/; needs no equipment beyond a bench \(or anything as sturdy\)$/);
  });

  it("reads each exercise's own exceptions, for the exercise and its alternatives (Phase 5, QC-3)", () => {
    const forAthlete = (slug: string, equipment: Equipment[]) => describeExercise(get(slug), CATALOG, { listed: [], equipment, painSkipped: [] }).for_this_athlete;
    // Listed with a bench, but a sturdy chair or box will do (its own text).
    expect(forAthlete("one-arm-dumbbell-row", ["dumbbell"])).toMatchObject({ equipment_allows: true });
    // The band and the bar are needed together.
    expect(forAthlete("band-assisted-pull-up", ["pull_up_bar"])).toMatchObject({ equipment_allows: false, equipment_missing: "a resistance band" });
    expect(forAthlete("band-assisted-pull-up", ["pull_up_bar", "band"])).toMatchObject({ equipment_allows: true });
    const alternatives = (equipment: Equipment[]) =>
      describeExercise(get("barbell-row"), CATALOG, { listed: ["one-arm-dumbbell-row"], equipment, painSkipped: [] }).alternatives.map((a) => a.slug);
    expect(alternatives(["dumbbell"])).toContain("one-arm-dumbbell-row");
    expect(alternatives(["kettlebell"])).not.toContain("one-arm-dumbbell-row");
  });
});

describe("coach replies: links", () => {
  it("renders an exercise page link in the app, and still refuses any other relative or unsafe link", () => {
    const html = renderToStaticMarkup(Markdown({ text: "Try [Goblet Squat](/train/exercises/goblet-squat) or [x](/admin) or [y](javascript:alert(1)) or [z](http://example.com)." }));
    expect(html).toContain('href="/train/exercises/goblet-squat"');
    expect(html).not.toContain('href="/admin"');
    // The others stay as plain text: no link is made from them.
    expect(html).not.toMatch(/href="javascript/i);
    expect(html).not.toContain('href="http://example.com"');
    expect(html.match(/<a /g)).toHaveLength(1);
  });
});
