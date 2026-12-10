/**
 * The app's one equipment rule (src/lib/domain/equipment-rule.ts, Phase 5, QC-3). The pinned lists below are the
 * rule's exercise-by-exercise decisions, kept here so a catalog change can't move them silently; none has been reviewed
 * by a qualified exercise professional yet.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { EXERCISES } from "@/data/exercises";
import { EQUIPMENT_PRESETS } from "@/lib/domain/equipment-presets";
import { ACCESSORIES, EQUIPMENT_NOTES, EQUIPMENT_PHRASES, equipmentGap, equipmentGapText, equipmentNeedsText, isExerciseAvailable } from "@/lib/domain/equipment-rule";
import { EQUIPMENT, type Equipment } from "@/lib/domain/types";

const bySlug = new Map(EXERCISES.map((e) => [e.slug, e]));
function ex(slug: string) {
  const e = bySlug.get(slug);
  if (!e) throw new Error(`${slug} isn't in the catalog`);
  return e;
}
function gapText(slug: string, owned: Equipment[]): string | null {
  const gap = equipmentGap(ex(slug), owned);
  return gap ? equipmentGapText(gap) : null;
}

/** The rule as it was before Phase 5, QC-3 (src/lib/domain/program-generator.ts), for comparison. */
function previousRule(ex: { equipment: Equipment[] }, owned: Equipment[]): boolean {
  const PREVIOUS_ACCESSORIES: Equipment[] = ["bench", "rack", "mat", "box"];
  const have = new Set<Equipment>([...owned, "bodyweight", "mat"]);
  const main = ex.equipment.filter((e) => !PREVIOUS_ACCESSORIES.includes(e));
  if (main.length === 0) return ex.equipment.every((e) => have.has(e) || e === "box" || e === "bench");
  return main.some((e) => have.has(e));
}

/** Exercises listing more than one implement where any one will do. */
const ALTERNATIVES = [
  "b-stance-romanian-deadlift",
  "band-external-rotation",
  "bulgarian-split-squat",
  "cable-chest-fly",
  "cable-crunch",
  "cable-woodchop",
  "chest-supported-row",
  "deficit-romanian-deadlift",
  "dumbbell-curl",
  "face-pull",
  "farmers-carry",
  "goblet-squat",
  "hip-abduction",
  "inverted-row",
  "lat-pulldown",
  "lateral-raise",
  "one-arm-dumbbell-push-press",
  "overhead-triceps-extension",
  "pallof-press",
  "rear-delt-fly",
  "reverse-grip-inverted-row",
  "reverse-lunge",
  "romanian-deadlift",
  "seated-cable-row",
  "seated-calf-raise",
  "single-leg-calf-raise",
  "single-leg-rdl",
  "standing-calf-raise",
  "step-up",
  "stiff-leg-deadlift",
  "straight-arm-pulldown",
  "suitcase-carry",
  "triceps-pushdown",
  "wide-grip-lat-pulldown",
];

/** What can't be done at all without the item, with everything else owned (machines and cables included). */
const CANT_DO_WITHOUT: Record<"rack" | "bench" | "box", string[]> = {
  rack: [
    "back-squat",
    "bench-press",
    "box-squat",
    "close-grip-bench-press",
    "decline-bench-press",
    "front-squat",
    "good-morning",
    "incline-barbell-bench-press",
    "overhead-press",
    "overhead-squat",
    "pause-squat",
    "paused-bench-press",
    "pin-press",
    "push-press",
    "seated-barbell-shoulder-press",
    "tempo-bench-press",
    "tempo-squat",
    "zercher-carry",
    "zercher-squat",
  ],
  bench: [
    "back-extension",
    "bench-press",
    "close-grip-bench-press",
    "decline-bench-press",
    "decline-dumbbell-press",
    "dumbbell-bench-press",
    "dumbbell-fly",
    "dumbbell-squeeze-press",
    "ez-bar-skull-crusher",
    "hip-thrust",
    "incline-barbell-bench-press",
    "incline-dumbbell-curl",
    "incline-dumbbell-fly",
    "incline-dumbbell-press",
    "incline-hammer-curl",
    "incline-y-raise",
    "paused-bench-press",
    "pin-press",
    "seated-barbell-shoulder-press",
    "seated-single-arm-dumbbell-shoulder-press",
    "tempo-bench-press",
  ],
  box: ["box-jump"],
};

describe("the equipment rule (Phase 5, QC-3)", () => {
  it("every exception names a catalog exercise, adjusts only what the catalog lists, and quotes the app's own words", () => {
    expect(Object.keys(EQUIPMENT_NOTES).length).toBeGreaterThan(0);
    for (const [slug, note] of Object.entries(EQUIPMENT_NOTES)) {
      const e = ex(slug);
      for (const o of note.optional ?? []) expect(e.equipment, `${slug}: optional ${o}`).toContain(o);
      for (const k of Object.keys(note.standIns ?? {})) expect(e.equipment, `${slug}: stands in for ${k}`).toContain(k);
      for (const a of note.freeWeightNeeds ?? []) {
        expect(["bench", "rack", "box"], `${slug}: ${a}`).toContain(a);
        expect(e.equipment, `${slug}: ${a} is in the text, not the list`).not.toContain(a);
      }
      if (note.together) expect(e.equipment.filter((q) => !ACCESSORIES.includes(q)).length, slug).toBeGreaterThan(1);
      const m = /^([\w./-]+\.ts): "(.+)"$/.exec(note.source);
      expect(m, `${slug}: source is file: "words"`).not.toBeNull();
      expect(readFileSync(path.join(process.cwd(), m![1]!), "utf8"), `${slug}: ${m![1]} says "${m![2]}"`).toContain(m![2]!);
    }
  });

  it("any one listed implement will do, except for the band-assisted pull-up and chin-up (pinned: a new one must be classified)", () => {
    const multi = EXERCISES.filter((e) => e.equipment.filter((q) => !ACCESSORIES.includes(q) && !EQUIPMENT_NOTES[e.slug]?.optional?.includes(q)).length > 1);
    expect(multi.filter((e) => EQUIPMENT_NOTES[e.slug]?.together).map((e) => e.slug).sort()).toEqual(["band-assisted-chin-up", "band-assisted-pull-up"]);
    expect(multi.filter((e) => !EQUIPMENT_NOTES[e.slug]?.together).map((e) => e.slug).sort()).toEqual(ALTERNATIVES);
  });

  it("what can't be done without a squat rack, a bench or a box (pinned for the exercise-science review)", () => {
    for (const item of ["rack", "bench", "box"] as const) {
      const kit = EQUIPMENT.filter((e) => e !== item);
      expect(EXERCISES.filter((e) => !isExerciseAvailable(e, kit)).map((e) => e.slug).sort(), item).toEqual(CANT_DO_WITHOUT[item]);
    }
    // With free weights and no machines or cables, the dumbbell forms of the cable fly and the chest-supported row need
    // the bench too.
    const freeWeights: Equipment[] = ["barbell", "dumbbell", "kettlebell", "pull_up_bar", "band", "landmine", "trap_bar", "medicine_ball", "rack", "box"];
    const extra = EXERCISES.filter((e) => !isExerciseAvailable(e, freeWeights) && isExerciseAvailable(e, [...freeWeights, "bench"])).map((e) => e.slug);
    expect(extra.filter((s) => !CANT_DO_WITHOUT.bench.includes(s)).sort()).toEqual(["cable-chest-fly", "chest-supported-row"]);
  });

  it("never allows an exercise the previous rule didn't, and changes the presets only where intended", () => {
    const LOST: Record<string, string[]> = {
      "Full gym": [],
      "Home gym": ["box-jump"],
      "Dumbbells only": ["band-assisted-chin-up", "band-assisted-pull-up", "box-jump"],
      "Bodyweight only": ["back-extension", "box-jump"],
    };
    expect(EQUIPMENT_PRESETS.map((p) => p.label).sort()).toEqual(Object.keys(LOST).sort());
    for (const p of EQUIPMENT_PRESETS) {
      const lost = EXERCISES.filter((e) => previousRule(e, p.items) && !isExerciseAvailable(e, p.items)).map((e) => e.slug).sort();
      expect(lost, p.label).toEqual(LOST[p.label]);
    }
    // Stricter, never looser: no list of equipment allows anything the previous rule refused, except the three exercises
    // whose own text names a stand-in for their only listed implement (independent review, Phase 5, QC-3).
    let seed = 20261206;
    const random = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
    const kits: Equipment[][] = [[], ...EQUIPMENT.map((e) => [e]), [...EQUIPMENT], ...Array.from({ length: 2000 }, () => EQUIPMENT.filter(() => random() < 0.35))];
    const looser = kits.flatMap((kit) => EXERCISES.filter((e) => isExerciseAvailable(e, kit) && !previousRule(e, kit)).map((e) => `${e.slug} [${kit.join(",")}]`));
    const TEXT_STAND_INS = ["band-pass-through", "incline-y-raise", "supine-hamstring-stretch"];
    expect(looser.filter((x) => !TEXT_STAND_INS.includes(x.split(" ")[0]!))).toEqual([]);
    expect([...new Set(looser.map((x) => x.split(" ")[0]))].sort()).toEqual(TEXT_STAND_INS);
  });

  it("reads the member's list the way the app's exercise text does, and says exactly what is missing", () => {
    // A barbell alone doesn't do a back squat or a bench press: they're done from a rack (and on a bench).
    expect(gapText("back-squat", ["barbell"])).toBe("a squat rack");
    expect(gapText("back-squat", [])).toBe("a barbell and a squat rack");
    expect(gapText("back-squat", ["barbell", "rack"])).toBeNull();
    expect(gapText("bench-press", ["barbell", "rack"])).toBe("a bench");
    expect(gapText("bench-press", [])).toBe("a barbell, a bench and a squat rack");
    // Dumbbells and no bench: no dumbbell bench press; a one-arm row (a chair or box), a seated press (a sturdy chair) and a
    // lying triceps extension (the floor) are fine.
    expect(gapText("dumbbell-bench-press", ["dumbbell"])).toBe("a bench");
    expect(gapText("one-arm-dumbbell-row", ["dumbbell"])).toBeNull();
    expect(gapText("seated-dumbbell-shoulder-press", ["dumbbell"])).toBeNull();
    expect(gapText("dumbbell-lying-triceps-extension", ["dumbbell"])).toBeNull();
    // Any one implement will do.
    expect(gapText("goblet-squat", ["kettlebell"])).toBeNull();
    expect(gapText("goblet-squat", [])).toBe("dumbbells or a kettlebell");
    expect(gapText("romanian-deadlift", ["dumbbell"])).toBeNull();
    expect(gapText("farmers-carry", [])).toBe("dumbbells, a kettlebell or a trap bar");
    // A bodyweight form needs no bench, box or rack (a chair, a step, a sturdy table).
    for (const slug of ["reverse-lunge", "bulgarian-split-squat", "step-up", "inverted-row", "push-up"]) expect(gapText(slug, []), slug).toBeNull();
    // The bar and the band together.
    expect(gapText("band-assisted-pull-up", ["band"])).toBe("a pull-up bar");
    expect(gapText("band-assisted-pull-up", ["pull_up_bar"])).toBe("a resistance band");
    expect(gapText("band-assisted-pull-up", [])).toBe("a pull-up bar and a resistance band");
    expect(gapText("band-assisted-pull-up", ["pull_up_bar", "band"])).toBeNull();
    // A corner holds the bar's end for a landmine press; blocks or bumper plates stand in for the rack in a block pull.
    expect(gapText("landmine-press", ["barbell"])).toBeNull();
    expect(gapText("landmine-press", ["landmine"])).toBe("a barbell");
    expect(gapText("block-pull", ["barbell"])).toBeNull();
    // A towel or strap for the band, a broomstick for the band, no weight (or plates or a band) for the dumbbells: the
    // exercises' own text says so. The incline Y-raise still needs its incline bench.
    expect(gapText("supine-hamstring-stretch", [])).toBeNull();
    expect(gapText("band-pass-through", [])).toBeNull();
    expect(gapText("incline-y-raise", ["bench"])).toBeNull();
    expect(gapText("incline-y-raise", [])).toBe("a bench");
    // A bench stands in for the box of a box squat; the rack is still needed.
    expect(gapText("box-squat", ["barbell", "rack", "bench"])).toBeNull();
    expect(gapText("box-squat", ["barbell"])).toBe("a squat rack and a plyo box or step (or a bench)");
    // Machine and cable forms are their own support; the dumbbell forms need the bench.
    expect(gapText("chest-supported-row", ["machine"])).toBeNull();
    expect(gapText("chest-supported-row", ["dumbbell"])).toBe("a bench (or a weight machine)");
    expect(gapText("chest-supported-row", [])).toBe("dumbbells and a bench, or a weight machine");
    expect(gapText("cable-chest-fly", ["cable"])).toBeNull();
    expect(gapText("cable-chest-fly", ["dumbbell"])).toBe("a bench (or a cable machine)");
    expect(gapText("cable-chest-fly", ["dumbbell", "bench"])).toBeNull();
    expect(gapText("cable-chest-fly", [])).toBe("a cable machine, or dumbbells and a bench");
    // Listed with only a bench or a box: needed. A mat never is.
    expect(gapText("back-extension", [])).toBe("a bench");
    expect(gapText("box-jump", [])).toBe("a plyo box or step");
    expect(gapText("cat-cow", [])).toBeNull();
    // Unknown exercises and empty lists aren't judged.
    expect(equipmentGap({ slug: "not-in-the-catalog", equipment: [] }, [])).toBeNull();
  });

  it("says what an exercise needs from a member with nothing, and has a phrase for every item", () => {
    expect(equipmentNeedsText(ex("reverse-lunge"))).toBe("no equipment");
    // A bodyweight form done on a bench or box, or under a bar, says what it is done on.
    expect(equipmentNeedsText(ex("bulgarian-split-squat"))).toBe("no equipment beyond a bench (or anything as sturdy)");
    expect(equipmentNeedsText(ex("step-up"))).toBe("no equipment beyond a box (or anything as sturdy)");
    expect(equipmentNeedsText(ex("incline-push-up"))).toBe("no equipment beyond a bench or a box (or anything as sturdy)");
    expect(equipmentNeedsText(ex("inverted-row"))).toBe("no equipment beyond a bar set in a rack (or anything as sturdy)");
    expect(equipmentNeedsText(ex("one-arm-dumbbell-row"))).toBe("dumbbells");
    expect(equipmentNeedsText(ex("back-squat"))).toBe("a barbell and a squat rack");
    expect(equipmentNeedsText(ex("goblet-squat"))).toBe("dumbbells or a kettlebell");
    expect(equipmentNeedsText(ex("chest-supported-row"))).toBe("dumbbells and a bench, or a weight machine");
    for (const e of EQUIPMENT) expect(EQUIPMENT_PHRASES[e], e).toMatch(/^(a|an|no) |^dumbbells$|^strongman implements$/);
    for (const e of EXERCISES) expect(equipmentNeedsText(e), e.slug).not.toBe("");
  });
});
