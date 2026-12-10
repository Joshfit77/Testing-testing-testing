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
import { STARTER_PROGRAM, starterProgramInput, type StarterAnswers } from "@/lib/domain/starter-program";
import { missedSessions, planSchedule, type PendingSession } from "@/lib/domain/training-schedule";
import { EQUIPMENT, EXPERIENCE_LEVELS, PRIMARY_GOALS, SECONDARY_GOALS, type Equipment, type PrimaryGoal } from "@/lib/domain/types";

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

  it("tells a member who asks for fewer days than the program's week what their calendar will do (Phase 5, QC-3)", () => {
    const answers = (goal: PrimaryGoal, days: number, secondaryGoal: string | null): StarterAnswers =>
      ({ goal, experience: "intermediate", daysPerWeek: days, sessionMinutes: 45, age: 34, heightCm: 175, bodyweightKg: 82, equipment: ["bodyweight"], units: "imperial", secondaryGoal });
    // Week of Monday 7 December, after a workout on Sunday the 6th: the dates the calendar gives the program's sessions.
    const plannedThatWeek = (sessions: number) => {
      const pending: PendingSession[] = Array.from({ length: 2 * sessions }, (_, i) => ({ dayId: `d${i}`, week: 1 + Math.floor(i / sessions), day: 1 + (i % sessions), name: `Day ${i}`, minutes: 45 }));
      return planSchedule({ pending, overrides: {}, today: "2026-12-07", daysPerWeek: sessions, lastCompleted: "2026-12-06" }).filter((s) => s.date <= "2026-12-13").length;
    };
    let checked = 0;
    for (const goal of PRIMARY_GOALS)
      for (const secondary of [null, ...SECONDARY_GOALS]) {
        if (secondary === goal) continue;
        for (const days of [1, 2, 3, 4, 5, 6, 7]) {
          const { programDays, note } = fittedSchedule(goal, days, "intermediate", secondary);
          if (days >= programDays) continue;
          // The number in the note is the program the builder makes (its first week's days are what is saved as the
          // program's days a week), and the calendar plans that many sessions in a week, more than the member asked for.
          const built = buildCustomProgram(starterProgramInput(answers(goal, days, secondary)), catalog);
          expect(built.days.length, `${goal}+${secondary} @${days}`).toBe(programDays);
          expect(plannedThatWeek(built.days.length), `${goal}+${secondary} @${days}`).toBe(programDays);
          expect(note, `${goal}+${secondary} @${days}`).toContain(`your calendar plans them on ${programDays} days a week (so do workout reminders, if you turn them on)`);
          expect(note, `${goal}+${secondary} @${days}`).toContain(`Training ${days} ${days === 1 ? "day" : "days"} a week still works`);
          expect(note, `${goal}+${secondary} @${days}`).toContain("a session you miss waits for your next workout");
          checked++;
        }
      }
    // 103 answers: the 11 goal-and-days choices with no second goal, the same with each other second goal (less the
    // goal itself), and with a running or conditioning second goal the muscle and fat-loss programs at four days too
    // (three days and two runs, five sessions).
    expect(checked).toBe(103);
    // What the note says about a missed session, on a program built two days a week from one day asked for (Tuesday and
    // Friday): a member who trained on Tuesday 8 December and not since is shown Friday's session as missed on
    // Saturday, and it is then planned for that day, not dropped.
    const two = buildCustomProgram(starterProgramInput(answers("build_strength", 1, null)), catalog).days.length;
    expect(two).toBe(2);
    const pending: PendingSession[] = [1, 2, 3].map((day) => ({ dayId: `d${day}`, week: 1, day, name: `Day ${day}`, minutes: 45 }));
    const input = { pending, overrides: {}, today: "2026-12-12", daysPerWeek: two, lastCompleted: "2026-12-08" };
    expect(missedSessions(input).missed.map((m) => [m.dayId, m.wasDue])).toEqual([["d1", "2026-12-11"]]);
    expect(planSchedule(input)[0]).toMatchObject({ dayId: "d1", date: "2026-12-12" });
  });

  it("says how many sessions a week the program it builds has, with any second goal and at every level (Phase 5, QC-3)", () => {
    const wrong: string[] = [];
    for (const goal of PRIMARY_GOALS)
      for (const secondary of [null, ...SECONDARY_GOALS]) {
        if (secondary === goal) continue;
        for (const experience of EXPERIENCE_LEVELS)
          for (const days of [1, 2, 3, 4, 5, 6, 7]) {
            const { programDays, note } = fittedSchedule(goal, days, experience, secondary);
            const input = starterProgramInput({ goal, experience, daysPerWeek: days, sessionMinutes: 45, age: 34, heightCm: 175, bodyweightKg: 82, equipment: ["bodyweight"], units: "imperial", secondaryGoal: secondary });
            const sessions = buildCustomProgram(input, catalog).days.length;
            const at = `${goal}+${secondary} ${experience} @${days}`;
            if (programDays !== sessions) wrong.push(`${at}: told ${programDays}, built ${sessions}`);
            // "At most" only when the program really has fewer sessions than the days asked for.
            if (/at most/.test(note ?? "") !== days > sessions) wrong.push(`${at}: "at most" note ${note ? "shown" : "not shown"} with ${sessions} sessions`);
          }
      }
    expect(wrong).toEqual([]);
  });

  it("describes a combined week as the builder makes it (Phase 5, QC-3)", () => {
    const at = (goal: PrimaryGoal, secondary: "run_5k" | "improve_conditioning", days: number) => {
      const input = starterProgramInput({ goal, experience: "intermediate", daysPerWeek: days, sessionMinutes: 45, age: 34, heightCm: 175, bodyweightKg: 82, equipment: ["bodyweight"], units: "imperial", secondaryGoal: secondary });
      return { text: goalPairing(goal, secondary, days).text, main: input.daysPerWeek, sessions: buildCustomProgram(input, catalog).days.length };
    };
    // A strength program gives up two of the days asked for.
    const strength = at("build_strength", "run_5k", 4);
    expect([strength.main, strength.sessions]).toEqual([2, 4]);
    expect(strength.text).toBe("Two of your 4 training days become run days; the rest follow build strength.");
    // A muscle program keeps its three days and adds the two: five sessions, not "two of your 4 days".
    const muscle = at("build_muscle", "improve_conditioning", 4);
    expect([muscle.main, muscle.sessions]).toEqual([3, 5]);
    expect(muscle.text).toBe("With 4 training days, your program keeps its 3 days of build muscle and adds two conditioning days: 5 sessions a week.");
    expect(at("lose_fat", "run_5k", 5).text).toBe("Two of your 5 training days become run days; the rest follow lose body fat.");
    // Before the days are chosen.
    expect(goalPairing("build_muscle", "run_5k").text).toContain("With four, your program keeps its 3 days of build muscle and adds two run days: 5 sessions a week.");
    expect(goalPairing("build_strength", "run_5k").text).toContain("With four or more training days a week, two of them become run days.");
    // The week summary agrees: seven days with a strength program and a running second goal are seven sessions.
    expect(fittedSchedule("build_strength", 7, "intermediate", "run_5k")).toEqual({ programDays: 7, note: null });
    expect(at("build_strength", "run_5k", 7).sessions).toBe(7);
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
