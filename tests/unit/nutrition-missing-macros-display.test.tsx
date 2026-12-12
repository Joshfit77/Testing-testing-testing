import "@testing-library/jest-dom/vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { FoodBasis } from "@/lib/domain/food-basis";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }), usePathname: () => "/nutrition/recipes/new", useSearchParams: () => new URLSearchParams() }));
vi.mock("@/server/actions/recipes", () => ({ saveRecipeAction: vi.fn() }));
vi.mock("@/server/actions/nutrition-days", () => ({ setDayMarkAction: vi.fn() }));

const { RecipeEditor } = await import("@/components/nutrition/recipe-editor");
const { DayMarkControls } = await import("@/components/nutrition/day-mark");
const { historyRowText, incompleteByDate, mealHeaderText } = await import("@/components/nutrition/macro-text");

/**
 * "Missing is never zero" on the diary's summaries and in the recipe editor: a macro a food's source didn't list is
 * stored as 0 with basis.missing marking it, so a total that includes it reads "≥ …" (as the day's totals do) and a
 * single ingredient's value reads "—", never a plain number.
 */
const noProtein: FoodBasis = { per100: { calories: 250, protein_g: 0, carbs_g: 30, fat_g: 12 }, missing: ["protein_g"] };
const complete: FoodBasis = { per100: { calories: 100, protein_g: 5, carbs_g: 10, fat_g: 2 } };

describe("missing macros in the diary summaries", () => {
  it("a meal card header marks protein as a minimum when an item doesn't list it", () => {
    expect(mealHeaderText([{ calories: 250, protein_g: 0, basis: noProtein }])).toBe("250 kcal · ≥ 0g protein");
    expect(mealHeaderText([{ calories: "250", protein_g: "0", basis: noProtein }, { calories: 100, protein_g: 5, basis: complete }])).toBe("350 kcal · ≥ 5g protein");
    expect(mealHeaderText([{ calories: 100, protein_g: 5.4, basis: complete }])).toBe("100 kcal · 5g protein");
  });

  it("a Daily history row marks each incomplete macro, per day", () => {
    const byDate = incompleteByDate([
      { basis: noProtein, meal: { eaten_on: "2026-12-10" } },
      { basis: { ...complete, missing: ["fat_g"] }, meal: { eaten_on: "2026-12-10" } },
      { basis: complete, meal: { eaten_on: "2026-12-11" } },
    ]);
    expect(historyRowText({ calories: 1850, protein: 80, carbs: 200, fat: 60 }, byDate.get("2026-12-10") ?? [])).toBe("1850 kcal · P ≥ 80 · C 200 · F ≥ 60");
    expect(historyRowText({ calories: 1500, protein: 70, carbs: 150, fat: 50 }, byDate.get("2026-12-11") ?? [])).toBe("1500 kcal · P 70 · C 150 · F 50");
  });

  it("the diary page uses them instead of plain totals", () => {
    const src = readFileSync(path.resolve(import.meta.dirname, "../../src/app/(app)/nutrition/page.tsx"), "utf8");
    expect(src).not.toContain("P ${d.protein} · C ${d.carbs} · F ${d.fat}");
    expect(src).not.toContain("${Math.round(mt.protein_g)}g protein");
    expect(src).toContain("historyRowText(d, historyIncomplete.get(d.date) ?? [])");
    expect(src).toContain("mealHeaderText(items)");
  });
});

describe("recipe editor ingredient line", () => {
  const draft = (basis: FoodBasis) => ({
    name: "Bars",
    servings: "1",
    notes: "",
    ingredients: [{ uid: "a", food: { key: "off:3017620422003", kind: "off" as const, ref: "3017620422003", name: "Snack bar", basis }, quantity: 100, unitId: "g" }],
  });

  it("shows P — for an ingredient whose source lists no protein", () => {
    render(createElement(RecipeEditor, { recipeId: "r-missing", initial: draft(noProtein), myFoods: [] }));
    const line = screen.getByTestId("recipe-ingredients");
    expect(line).toHaveTextContent("250 kcal · P —");
    expect(line).not.toHaveTextContent("P 0 g");
  });

  it("shows the protein when the source lists it", () => {
    render(createElement(RecipeEditor, { recipeId: "r-complete", initial: draft(complete), myFoods: [] }));
    expect(screen.getAllByTestId("recipe-ingredients").at(-1)).toHaveTextContent("100 kcal · P 5 g");
  });
});

describe("Nutrition shortcuts", () => {
  it("the Recipes chip carries the Pro tag like the other meal-planning tools", () => {
    const src = readFileSync(path.resolve(import.meta.dirname, "../../src/app/(app)/nutrition/page.tsx"), "utf8");
    const nav = src.slice(src.indexOf('aria-label="Nutrition shortcuts"'));
    expect(nav).toContain('["/nutrition/recipes", "Recipes", ChefHat, !planningIncluded]');
    expect(nav).toContain('["/nutrition/planner", "Meal planner", CalendarDays, !planningIncluded]');
  });
});

describe("day mark", () => {
  it("a fasted day that now has food logged doesn't say it counts as 0", () => {
    render(createElement(DayMarkControls, { date: "2026-12-10", mark: "fasted", hasFood: true }));
    const mark = screen.getByTestId("day-mark");
    expect(mark).not.toHaveTextContent("counts as 0");
    expect(mark).toHaveTextContent("Marked as a day you ate nothing, but food is logged now. Insights count the food.");
    expect(screen.getByRole("button", { name: "Undo" })).toBeInTheDocument();
  });

  it("a fasted day with no food keeps its message", () => {
    render(createElement(DayMarkControls, { date: "2026-12-09", mark: "fasted", hasFood: false }));
    expect(screen.getAllByTestId("day-mark").at(-1)).toHaveTextContent("Logged as a day you ate nothing (counts as 0 in insights).");
  });
});
