import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { BudgetBasisNotice } from "@/components/nutrition/budget-basis-notice";
import { calorieBudget } from "@/lib/domain/calorie-budget";
import { BIOLOGICAL_SEXES, isBiologicalSex, sexForEstimates } from "@/lib/domain/nutrition";
import { onboardingPlanSchema, onboardingSchema, profileUpdateSchema } from "@/lib/validation/schemas";

/**
 * Phase 2 (founder decisions, 2 December 2026): Narrow Gate Fitness is a Christian app for every member, and
 * biological sex is Male or Female. These tests guard both at the level of the whole source tree, so a switch cannot
 * come back by accident in some screen nobody thought to check.
 */
const SRC = path.resolve("src");
function sourceFiles(dir = SRC): string[] {
  return readdirSync(dir).flatMap((name) => {
    const file = path.join(dir, name);
    return statSync(file).isDirectory() ? sourceFiles(file) : /\.(ts|tsx)$/.test(name) ? [file] : [];
  });
}
const rel = (f: string) => path.relative(SRC, f).replace(/\\/g, "/");

describe("no setting turns the Christian identity off", () => {
  it("nothing in the app reads or writes the retired faith switch or the retired Scripture-on-Home switch", () => {
    // Allowed: the column's type (the column still exists, always true) and the API field kept, always true, for older clients.
    const allowed = new Set(["lib/types/db.ts", "app/api/v1/me/route.ts"]);
    const offenders = sourceFiles()
      .filter((f) => !allowed.has(rel(f)))
      .filter((f) => /faithEnabled|faith_enabled|homeScripture|home_scripture/.test(readFileSync(f, "utf8")))
      .map(rel);
    expect(offenders).toEqual([]);
  });

  it("no screen offers faith as optional or as something for some members only", () => {
    const phrases = /whatever you believe|optional faith (and|&) discipline|Faith-inspired coaching and reminders|faith and discipline section is there|has not turned on the optional faith|Faith tab (is always available|stays) either way/i;
    const offenders = sourceFiles()
      .filter((f) => phrases.test(readFileSync(f, "utf8")))
      .map(rel);
    expect(offenders).toEqual([]);
  });

  it("the profile and onboarding forms have no faith field to send: an old client's value is dropped, not saved", () => {
    const profile = profileUpdateSchema.safeParse({ displayName: "Jo", unitSystem: "metric", heightCm: "180", timezone: "UTC", faithEnabled: false });
    expect(profile.success).toBe(true);
    expect(profile.success && "faithEnabled" in profile.data).toBe(false);
  });

  it("the welcome page states the mission in a sentence", () => {
    const page = readFileSync(path.join(SRC, "app/page.tsx"), "utf8");
    expect(page).toMatch(/A Christian fitness app/);
    expect(page).toMatch(/Discipline/);
    expect(page).toMatch(/Stewardship/);
    expect(page).toMatch(/Scripture every day/);
  });
});

describe("biological sex is Male or Female", () => {
  const plan = {
    displayName: "Jo",
    primaryGoal: "build_strength",
    age: 34,
    unitSystem: "imperial",
    heightCm: 178,
    weightKg: 84,
    goalWeightKg: null,
    weeklyChangeKg: 0,
    activityLevel: "light",
    experience: "intermediate",
    daysPerWeek: 3,
    sessionMinutes: 45,
    equipment: ["bodyweight"],
  } as const;

  it("offers exactly two choices", () => {
    expect([...BIOLOGICAL_SEXES]).toEqual(["male", "female"]);
    expect(isBiologicalSex("male")).toBe(true);
    expect(isBiologicalSex("female")).toBe(true);
    for (const v of ["unspecified", "other", "", null, undefined, 1]) expect(isBiologicalSex(v)).toBe(false);
  });

  it("a new member must choose one: the old third answer, and no answer, are refused by the server's own validation", () => {
    expect(onboardingPlanSchema.safeParse({ ...plan, sex: "male" }).success).toBe(true);
    expect(onboardingPlanSchema.safeParse({ ...plan, sex: "female" }).success).toBe(true);
    for (const sex of ["unspecified", "prefer_not_to_say", "", null, undefined]) {
      const r = onboardingPlanSchema.safeParse({ ...plan, sex });
      expect(r.success, String(sex)).toBe(false);
    }
  });

  it("the edit form never accepts the old third answer either, but may be saved without one (an older account keeps what it has)", () => {
    const edit = { displayName: "Jo", age: 34, unitSystem: "imperial", heightCm: 178, weightKg: 84, primaryGoal: "build_strength", experience: "intermediate", daysPerWeek: 3, sessionMinutes: 45, equipment: ["bodyweight"], preferredTypes: [], dietaryPreferences: ["no_preference"] };
    expect(onboardingSchema.safeParse({ ...edit, sex: "unspecified" }).success).toBe(false);
    const without = onboardingSchema.safeParse(edit);
    expect(without.success).toBe(true);
    expect(without.success && without.data.sex).toBeUndefined();
    expect(onboardingSchema.safeParse({ ...edit, sex: "female" }).success).toBe(true);
  });

  it("is never guessed for an older account: unknown stays unknown", () => {
    expect(sexForEstimates("male")).toBe("male");
    expect(sexForEstimates("female")).toBe("female");
    for (const v of ["unspecified", null, undefined, ""]) expect(sexForEstimates(v)).toBeNull();
  });
});

describe("asking an older account for its biological sex where the calorie estimate depends on it", () => {
  const input = { age: 34, heightCm: 178, weightKg: 84, activity: "light", weeklyChangeKg: 0, goal: "general_health" } as const;

  it("shows nothing for a member who has one", () => {
    const { container } = render(<BudgetBasisNotice budget={calorieBudget({ ...input, sex: "female" })} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("shows nothing when there is no budget at all", () => {
    const { container } = render(<BudgetBasisNotice budget={null} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("says the estimate is a midpoint, gives the range, and links to where the answer is given", () => {
    const budget = calorieBudget({ ...input, sex: "unspecified" });
    render(<BudgetBasisNotice budget={budget} />);
    const notice = screen.getByTestId("budget-basis-notice");
    const [low, high] = budget.maintenanceRange!;
    expect(notice).toHaveTextContent("Your biological sex isn't on your account");
    expect(notice).toHaveTextContent(`between about ${low.toLocaleString("en-US")} and ${high.toLocaleString("en-US")} kcal a day`);
    expect(screen.getByRole("link", { name: "Add it in Training preferences" })).toHaveAttribute("href", "/profile/preferences");
  });
});
