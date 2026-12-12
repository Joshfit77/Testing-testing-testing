import { describe, expect, it } from "vitest";
import { programRecommendationsForCoach } from "@/lib/coach/program-recommendations";
import { canUseHabitPrograms } from "@/lib/domain/habit-programs";
import { hasFeature } from "@/lib/domain/plans";

/**
 * ENTITLEMENTS-2: habit programs are Pro only, as the database enforces (has_plan('pro'), migration 064). A legacy
 * Plus plan keeps `full_program_library` but must not be offered them.
 */
describe("habit program access", () => {
  it("is Pro only, whatever full_program_library says", () => {
    expect(hasFeature("plus", "full_program_library")).toBe(true);
    expect(canUseHabitPrograms("free")).toBe(false);
    expect(canUseHabitPrograms("plus")).toBe(false);
    expect(canUseHabitPrograms("pro")).toBe(true);
  });

  it("the coach's list marks habit programs as not included for Plus, and not for Pro", () => {
    const ctx = { answers: null, activeProgram: null, activeHabitPrograms: [] };
    const plus = programRecommendationsForCoach({ ...ctx, plan: "plus" });
    expect(plus.habit_programs.length).toBeGreaterThan(0);
    for (const h of plus.habit_programs) expect(h).toMatchObject({ not_included_in_their_plan: true });
    for (const h of programRecommendationsForCoach({ ...ctx, plan: "pro" }).habit_programs) expect(h).not.toHaveProperty("not_included_in_their_plan");
  });
});
