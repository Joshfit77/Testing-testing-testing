import { incompleteMacros, type FoodBasis, type MacroKey } from "@/lib/domain/food-basis";

/**
 * Macro text for diary summaries. A macro some entries' sources didn't list is stored as 0 on those entries, so a
 * total that includes them is a minimum: it gets the same "≥ " as the day's totals, never shown as a complete value.
 */
export const atLeast = (value: number, incomplete: boolean) => `${incomplete ? "≥ " : ""}${Math.round(value)}`;

/** A meal card's header: "520 kcal · ≥ 12g protein". */
export function mealHeaderText(items: { calories: number | string; protein_g: number | string; basis?: unknown }[]): string {
  const calories = items.reduce((s, i) => s + Number(i.calories), 0);
  const protein = items.reduce((s, i) => s + Number(i.protein_g), 0);
  return `${Math.round(calories)} kcal · ${atLeast(protein, incompleteMacros(items).includes("protein_g"))}g protein`;
}

/** A Daily history row: "1850 kcal · P ≥ 80 · C 200 · F 60". */
export function historyRowText(d: { calories: number; protein: number; carbs: number; fat: number }, incomplete: readonly MacroKey[]): string {
  return `${d.calories} kcal · P ${atLeast(d.protein, incomplete.includes("protein_g"))} · C ${atLeast(d.carbs, incomplete.includes("carbs_g"))} · F ${atLeast(d.fat, incomplete.includes("fat_g"))}`;
}

/** Incomplete macros per date, from logged items with their meal's date. */
export function incompleteByDate(rows: { basis?: unknown; meal: { eaten_on: string } }[]): Map<string, MacroKey[]> {
  const byDate = new Map<string, { basis?: unknown }[]>();
  for (const r of rows) byDate.set(r.meal.eaten_on, [...(byDate.get(r.meal.eaten_on) ?? []), r]);
  return new Map([...byDate].map(([date, items]) => [date, incompleteMacros(items)]));
}

/** A recipe ingredient line's protein: "—" when the food's source doesn't list protein. */
export function proteinText(protein: number, basis: Pick<FoodBasis, "missing">): string {
  return basis.missing?.includes("protein_g") ? "P —" : `P ${protein} g`;
}
