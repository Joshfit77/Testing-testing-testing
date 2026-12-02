import { describe, expect, it } from "vitest";
import { EXERCISES } from "@/data/exercises";
import { buildCustomProgram, CUSTOM_TYPES } from "@/lib/domain/custom-programs";
import { EQUIPMENT_PRESETS } from "@/lib/domain/equipment-presets";
import {
  dietaryPreferencesFor,
  EXPERIENCE_INFO,
  fittedSchedule,
  GOAL_DESCRIPTIONS,
  goalPairing,
  normaliseEquipment,
  ONBOARDING_STAGES,
  ONBOARDING_STEP_COUNT,
  onboardingDraftSchema,
  paceConflict,
  readOnboardingDraft,
  TRAINING_PLACE_INFO,
  TRAINING_PLACES,
  weeklyTrainingTime,
} from "@/lib/domain/onboarding";
import { expandProgram } from "@/lib/domain/program-expansion";
import { isExerciseAvailable, type CatalogExercise } from "@/lib/domain/program-generator";
import { STARTER_PROGRAM, starterProgramInput } from "@/lib/domain/starter-program";
import { EQUIPMENT, EXPERIENCE_LEVELS, PRIMARY_GOALS, SECONDARY_GOALS, type Equipment } from "@/lib/domain/types";

/**
 * The first-time questionnaire's rules (Phase 2): what each choice means, how goals, schedule and equipment are kept
 * from contradicting each other or the library, and what an unfinished set of answers may hold.
 */
const catalog: CatalogExercise[] = EXERCISES.map((e) => ({ slug: e.slug, name: e.name, equipment: e.equipment, pattern: e.pattern, category: e.category, difficulty: e.difficulty, timed: e.timed, lowImpact: e.lowImpact }));
const bySlug = new Map(EXERCISES.map((e) => [e.slug, e]));

describe("the steps", () => {
  it("are a welcome, six steps of questions, a look at Faith and a review", () => {
    expect(ONBOARDING_STAGES.map((s) => s.id)).toEqual(["welcome", "about", "goals", "experience", "equipment", "schedule", "nutrition", "faith", "review"]);
    expect(ONBOARDING_STEP_COUNT).toBe(8);
  });
});

describe("goals", () => {
  it("every goal a member can pick is described in a sentence", () => {
    for (const g of SECONDARY_GOALS) expect(GOAL_DESCRIPTIONS[g].length, g).toBeGreaterThan(20);
    // The founder's list is covered by the existing goals.
    const all = Object.values(GOAL_DESCRIPTIONS).join(" ").toLowerCase();
    for (const term of ["fat loss", "muscle growth", "stronger", "general fitness", "sport", "endurance", "running", "health", "discipline"]) expect(all, term).toContain(term);
  });

  it("says nothing when there is no second goal", () => {
    expect(goalPairing("build_strength", null)).toEqual({ kind: "none", text: "" });
    expect(goalPairing(null, "run_5k")).toEqual({ kind: "none", text: "" });
    expect(goalPairing("lose_fat", "lose_fat")).toEqual({ kind: "none", text: "" });
  });

  it("names the tension between fat loss and muscle growth, and which one the plan follows", () => {
    const a = goalPairing("lose_fat", "build_muscle");
    expect(a.kind).toBe("tension");
    expect(a.text).toContain("follow your main goal (lose body fat)");
    const b = goalPairing("build_muscle", "lose_fat");
    expect(b.kind).toBe("tension");
    expect(b.text).toContain("follow your main goal (build muscle)");
  });

  it("only promises run or conditioning days when the week has room for them, exactly as the program builder does", () => {
    for (const primary of PRIMARY_GOALS) {
      for (const secondary of ["run_5k", "improve_conditioning"] as const) {
        if (secondary === primary) continue;
        for (const days of [1, 2, 3, 4, 5, 6, 7]) {
          const pairing = goalPairing(primary, secondary, days);
          const input = starterProgramInput({ goal: primary, experience: "intermediate", daysPerWeek: days, sessionMinutes: 45, age: 34, heightCm: 175, bodyweightKg: 82, equipment: ["bodyweight"], units: "imperial", secondaryGoal: secondary });
          // "combined" is said if and only if the builder really makes a combined week.
          expect(pairing.kind === "combined", `${primary}+${secondary} @${days}`).toBe(Boolean(input.combine));
          expect(pairing.text.length).toBeGreaterThan(20);
        }
      }
    }
  });

  it("describes every other pair as supported or noted, never as two programs", () => {
    for (const primary of PRIMARY_GOALS)
      for (const secondary of SECONDARY_GOALS) {
        if (secondary === primary) continue;
        const p = goalPairing(primary, secondary, 4);
        expect(["combined", "supported", "tension", "noted"], `${primary}+${secondary}`).toContain(p.kind);
        expect(p.text.toLowerCase()).toMatch(/main goal|built around|training days/);
      }
  });

  it("flags a weekly pace that works against the main goal", () => {
    expect(paceConflict("lose_fat", 0.25)).toMatch(/gains weight/);
    expect(paceConflict("lose_fat", -0.5)).toBeNull();
    expect(paceConflict("lose_fat", 0)).toBeNull();
    expect(paceConflict("build_muscle", -1)).toMatch(/building muscle unlikely/);
    expect(paceConflict("build_muscle", 0.25)).toBeNull();
    expect(paceConflict("general_health", -1)).toBeNull();
    expect(paceConflict(null, 0.5)).toBeNull();
  });
});

describe("experience", () => {
  it("describes each level by what the member has done, not by a label alone", () => {
    for (const level of EXPERIENCE_LEVELS) {
      const info = EXPERIENCE_INFO[level];
      expect(info.title.length).toBeGreaterThan(3);
      expect(info.description, level).toMatch(/training|program/);
      expect(info.description.split(" ").length, level).toBeGreaterThanOrEqual(12);
    }
    expect(Object.values(EXPERIENCE_INFO).map((i) => i.title)).toEqual(["New to training", "Beginner", "Intermediate", "Advanced"]);
  });
});

describe("where you train", () => {
  it("offers a commercial gym, a home gym, limited equipment and bodyweight only", () => {
    expect([...TRAINING_PLACES]).toEqual(["gym", "home", "limited", "bodyweight"]);
    expect(TRAINING_PLACES.map((p) => TRAINING_PLACE_INFO[p].title)).toEqual(["Commercial gym", "Home gym", "Limited equipment", "Bodyweight only"]);
  });

  it("starts each place with the same equipment as the program builder's presets, so the two never drift apart", () => {
    const preset = (label: string) => EQUIPMENT_PRESETS.find((p) => p.label === label)!.items;
    expect(TRAINING_PLACE_INFO.gym.equipment).toEqual(preset("Full gym"));
    expect(TRAINING_PLACE_INFO.home.equipment).toEqual(preset("Home gym"));
    expect(TRAINING_PLACE_INFO.limited.equipment).toEqual(preset("Dumbbells only"));
    expect(TRAINING_PLACE_INFO.bodyweight.equipment).toEqual(preset("Bodyweight only"));
  });

  it("only offers equipment the exercise library actually uses", () => {
    const used = new Set(EXERCISES.flatMap((e) => e.equipment));
    for (const item of EQUIPMENT) expect(used.has(item), item).toBe(true);
  });

  it("always includes bodyweight and keeps the library's order, whatever is ticked", () => {
    expect(normaliseEquipment([])).toEqual(["bodyweight"]);
    expect(normaliseEquipment(["band", "dumbbell", "band", "not-real"])).toEqual(["bodyweight", "dumbbell", "band"]);
  });

  for (const place of TRAINING_PLACES)
    for (const goal of PRIMARY_GOALS)
      it(`${place} / ${goal}: the starter program uses only exercises the library can do with that place's equipment`, () => {
        const have = new Set<Equipment>(normaliseEquipment(TRAINING_PLACE_INFO[place].equipment));
        const input = starterProgramInput({ goal, experience: "beginner", daysPerWeek: 3, sessionMinutes: 45, age: 34, heightCm: 175, bodyweightKg: 82, equipment: [...have], units: "imperial" });
        const weeks = expandProgram(buildCustomProgram(input, catalog));
        expect(weeks[0]!.days.length).toBeGreaterThan(0);
        const missing: string[] = [];
        for (const week of weeks)
          for (const day of week.days) {
            expect(day.exercises.length).toBeGreaterThan(0);
            for (const ex of day.exercises) {
              const known = bySlug.get(ex.ex);
              // Every exercise in a built program is one the library has (otherwise this check would check nothing).
              expect(known, ex.ex).toBeDefined();
              // The library's own rule (isExerciseAvailable): an exercise lists the implements it can be done with, and
              // the member needs one of them; a bench, rack, mat or box is a support, not the implement.
              if (known && !isExerciseAvailable(known, [...have])) missing.push(`${ex.ex} needs one of ${known.equipment.join(", ")}`);
            }
          }
        expect([...new Set(missing)]).toEqual([]);
      });
});

describe("your week", () => {
  it("fits the days asked for to what the program supports, and says so", () => {
    for (const goal of PRIMARY_GOALS) {
      const cfg = CUSTOM_TYPES[STARTER_PROGRAM[goal].type];
      for (const days of [1, 2, 3, 4, 5, 6, 7]) {
        const fitted = fittedSchedule(goal, days, "intermediate");
        const built = starterProgramInput({ goal, experience: "intermediate", daysPerWeek: days, sessionMinutes: 45, age: 34, heightCm: 175, bodyweightKg: 82, equipment: ["bodyweight"], units: "imperial" });
        // What the member is told is what the builder will make.
        expect(fitted.programDays, `${goal} @${days}`).toBe(built.daysPerWeek);
        if (days < cfg.days.min) expect(fitted.note).toMatch(/takes longer/);
        else if (days > cfg.days.max) expect(fitted.note).toMatch(/at most/);
        else expect(fitted.note).toBeNull();
      }
    }
  });

  it("suggests fewer days to someone starting out who asks for five or more", () => {
    expect(fittedSchedule("build_muscle", 5, "new").note).toMatch(/Three or four/);
    expect(fittedSchedule("build_muscle", 5, "beginner").note).toMatch(/Three or four/);
    expect(fittedSchedule("build_muscle", 5, "advanced").note).toBeNull();
    expect(fittedSchedule("build_muscle", 3, "new").note).toBeNull();
  });

  it("adds up the week in plain words", () => {
    expect(weeklyTrainingTime(3, 45)).toBe("2 h 15 min");
    expect(weeklyTrainingTime(4, 60)).toBe("4 h");
    expect(weeklyTrainingTime(1, 30)).toBe("30 min");
  });
});

describe("nutrition preferences", () => {
  it("records a diet style that is also a preference once, with anything avoided, and never a contradiction", () => {
    expect(dietaryPreferencesFor("balanced", [])).toEqual(["no_preference"]);
    expect(dietaryPreferencesFor("vegan", [])).toEqual(["vegan"]);
    expect(dietaryPreferencesFor("vegetarian", ["gluten_free", "dairy_free"])).toEqual(["vegetarian", "dairy_free", "gluten_free"]);
    expect(dietaryPreferencesFor("keto", ["halal"])).toEqual(["halal"]);
    // Something that is not a restriction the app knows is dropped, not stored.
    expect(dietaryPreferencesFor("balanced", ["vegan", "made_up"])).toEqual(["no_preference"]);
  });
});

describe("an unfinished questionnaire kept on the account", () => {
  const full = {
    step: 4,
    name: "Jordan",
    sex: "male",
    age: "34",
    units: "imperial",
    feet: "5",
    inches: "10",
    cm: "",
    weight: "185.5",
    goal: "build_muscle",
    secondGoal: "run_5k",
    experience: "intermediate",
    place: "home",
    equipment: ["barbell", "rack"],
    days: 4,
    minutes: 45,
    activity: "light",
    showGoalWeight: true,
    goalWeight: "190",
    pace: 0.25,
    dietType: "balanced",
    avoid: ["gluten_free"],
    textSize: "default",
    reduceMotion: false,
  } as const;

  it("holds exactly what the form holds, and any part of it", () => {
    expect(onboardingDraftSchema.safeParse(full).success).toBe(true);
    expect(onboardingDraftSchema.safeParse({}).success).toBe(true);
    expect(onboardingDraftSchema.safeParse({ step: 1, name: "J" }).success).toBe(true);
  });

  it("refuses anything else: unknown fields, the retired third sex, oversized or malformed values", () => {
    expect(onboardingDraftSchema.safeParse({ ...full, admin: true }).success).toBe(false);
    expect(onboardingDraftSchema.safeParse({ ...full, faithEnabled: false }).success).toBe(false);
    expect(onboardingDraftSchema.safeParse({ ...full, sex: "unspecified" }).success).toBe(false);
    expect(onboardingDraftSchema.safeParse({ ...full, name: "x".repeat(61) }).success).toBe(false);
    expect(onboardingDraftSchema.safeParse({ ...full, age: "34<script>" }).success).toBe(false);
    expect(onboardingDraftSchema.safeParse({ ...full, weight: "1".repeat(40) }).success).toBe(false);
    expect(onboardingDraftSchema.safeParse({ ...full, step: 99 }).success).toBe(false);
    expect(onboardingDraftSchema.safeParse({ ...full, equipment: ["jetpack"] }).success).toBe(false);
    expect(onboardingDraftSchema.safeParse({ ...full, pace: -5 }).success).toBe(false);
    expect(onboardingDraftSchema.safeParse({ ...full, minutes: 44 }).success).toBe(false);
  });

  it("is read back field by field: a bad or unknown field is dropped and the rest is kept", () => {
    const read = readOnboardingDraft({ ...full, sex: "unspecified", step: 99, extra: "x", name: 42 });
    expect(read.sex).toBeUndefined();
    expect(read.step).toBeUndefined();
    expect("extra" in read).toBe(false);
    expect(read.name).toBeUndefined();
    expect(read.goal).toBe("build_muscle");
    expect(read.equipment).toEqual(["barbell", "rack"]);
    expect(readOnboardingDraft(null)).toEqual({});
    expect(readOnboardingDraft("nonsense")).toEqual({});
    expect(readOnboardingDraft([1, 2])).toEqual({});
  });
});
