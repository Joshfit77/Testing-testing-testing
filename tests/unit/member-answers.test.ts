import { describe, expect, it } from "vitest";
import { builderInitialFromAnswers, prefersLowImpact, previewAnswersFromSaved, type SavedAnswers, type SavedProfile } from "@/lib/domain/member-answers";

/**
 * What the Pro program builder page and the Training preferences schedule preview start from (Phase 5, QC-3 review,
 * MUT-2 and MUT-3): low impact among the training styles must reach both, and nothing else may change.
 */
const profile: SavedProfile = { birth_year: 1990, height_cm: "180", unit_system: "metric" };
const saved: SavedAnswers = {
  primary_goal: "combat_sports",
  experience: "intermediate",
  days_per_week: 4,
  session_minutes: 60,
  equipment: ["dumbbell", "bench"],
  secondary_goal: null,
  preferred_types: ["strength", "low_impact"],
};

describe("prefersLowImpact", () => {
  it("is true only when low impact is among the saved training styles", () => {
    expect(prefersLowImpact(["low_impact"])).toBe(true);
    expect(prefersLowImpact(["strength", "low_impact"])).toBe(true);
    expect(prefersLowImpact(["strength"])).toBe(false);
    expect(prefersLowImpact([])).toBe(false);
    expect(prefersLowImpact(null)).toBe(false);
    expect(prefersLowImpact(undefined)).toBe(false);
    expect(prefersLowImpact("low_impact")).toBe(false); // not a list
  });
});

describe("the Pro program builder's starting answers (MUT-2)", () => {
  it("prefills low impact from the training styles, with every other answer as before", () => {
    expect(builderInitialFromAnswers(profile, saved, "82.5", 2026)).toEqual({
      units: "metric",
      age: 36,
      heightCm: 180,
      weightKg: 82.5,
      experience: "intermediate",
      daysPerWeek: 4,
      sessionMinutes: 60,
      equipment: ["dumbbell", "bench"],
      lowImpact: true,
    });
    expect(builderInitialFromAnswers(profile, { ...saved, preferred_types: ["strength"] }, 82, 2026).lowImpact).toBe(false);
    expect(builderInitialFromAnswers(profile, { ...saved, preferred_types: null }, 82, 2026).lowImpact).toBe(false);
  });

  it("works for a member with no saved answers or weight yet", () => {
    expect(builderInitialFromAnswers({ birth_year: null, height_cm: null, unit_system: "imperial" }, null, null, 2026)).toEqual({
      units: "imperial",
      age: undefined,
      heightCm: undefined,
      weightKg: undefined,
      experience: undefined,
      daysPerWeek: undefined,
      sessionMinutes: undefined,
      equipment: ["bodyweight", "mat"],
      lowImpact: false,
    });
  });
});

describe("the Training preferences schedule preview's answers (MUT-3)", () => {
  it("include low impact from the training styles, so the preview is the plan a rebuild would make", () => {
    expect(previewAnswersFromSaved(profile, saved, 82, 2026)).toEqual({
      goal: "combat_sports",
      experience: "intermediate",
      daysPerWeek: 4,
      sessionMinutes: 60,
      age: 36,
      heightCm: 180,
      bodyweightKg: 82,
      equipment: ["dumbbell", "bench"],
      units: "metric",
      secondaryGoal: null,
      lowImpact: true,
    });
    expect(previewAnswersFromSaved(profile, { ...saved, preferred_types: ["strength"] }, 82, 2026)?.lowImpact).toBe(false);
  });

  it("is null until the goal, age, height and weight are saved (no preview, as before)", () => {
    expect(previewAnswersFromSaved(profile, null, 82, 2026)).toBeNull();
    expect(previewAnswersFromSaved(profile, { ...saved, primary_goal: null }, 82, 2026)).toBeNull();
    expect(previewAnswersFromSaved({ ...profile, birth_year: null }, saved, 82, 2026)).toBeNull();
    expect(previewAnswersFromSaved({ ...profile, height_cm: null }, saved, 82, 2026)).toBeNull();
    expect(previewAnswersFromSaved(profile, saved, null, 2026)).toBeNull();
  });
});
