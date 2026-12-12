import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createTestUser, deleteTestUser, grantPlan, serviceClient, stackAvailable, type TestUser } from "./helpers";

/**
 * Nutrition audit fixes, through the real server actions with a real Pro member's session (only the request plumbing
 * is stubbed, as in free-user-direct-actions.test.ts). Every row read or written belongs to the member made here.
 *
 * - Grocery list: when two meal plans overlap, each date takes its meals from the latest plan that covers it (as the
 *   planner and the prep page do), so nothing is counted twice.
 * - "Mark eaten" on a planned meal moves its items into that date's logged meal of the same type, so the diary card
 *   is one meal and "Save as meal" saves all of it.
 * - "Replace an ingredient" refuses when the dish changed since it was planned instead of replacing another one.
 */
let current: SupabaseClient;
vi.mock("@/lib/supabase/server", async (original) => ({ ...(await original<typeof import("@/lib/supabase/server")>()), getServerSupabase: async () => current }));
vi.mock("next/headers", () => ({ cookies: async () => ({ getAll: () => [], set: () => {} }), headers: async () => new Headers() }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`NEXT_REDIRECT:${to}`);
  },
}));

const available = await stackAvailable();

const perServing = { calories: 400, protein_g: 20, carbs_g: 50, fat_g: 10, complete: true };
const basis = { per100: { calories: 100, protein_g: 5, carbs_g: 10, fat_g: 2 } };

describe.skipIf(!available)("nutrition planner, grocery and diary fixes", () => {
  let member: TestUser;
  const svc = serviceClient();

  beforeAll(async () => {
    member = await createTestUser("nutri-fixes");
    await grantPlan(member, "pro");
    await svc.from("profiles").update({ unit_system: "metric", timezone: "UTC" }).eq("id", member.id);
    current = member.client;
  });
  afterAll(async () => {
    await deleteTestUser(member);
  });

  async function insertPlan(startDate: string, days: number, dish: { name: string; ingredient: string; grams: number }, dates: string[]) {
    const c = member.client;
    const { data: plan, error } = await c.from("meal_plans").insert({ user_id: member.id, start_date: startDate, days, targets: { calories: 2000 }, settings: { mealsPerDay: 3 } }).select("id").single();
    if (error) throw error;
    const rows = dates.map((d) => ({
      plan_id: plan.id,
      user_id: member.id,
      plan_date: d,
      slot: 1,
      meal_type: "lunch",
      label: "Lunch",
      source_key: "app:lentil-rice-bowl",
      name: dish.name,
      portion: 1,
      per_serving: perServing,
      ingredients: [{ key: `name:${dish.ingredient.toLowerCase()}`, name: dish.ingredient, quantity: dish.grams, unitLabel: "g", gramsPerUnit: null }],
    }));
    const { error: eErr } = await c.from("meal_plan_entries").insert(rows);
    if (eErr) throw eErr;
    return plan.id as string;
  }

  it("grocery list: overlapping plans count each date once, from the latest plan covering it", async () => {
    const { generateGroceryAction } = await import("@/server/actions/grocery");
    // Plan A: Mon Nov 2 – Sun Nov 8, oats every day. Plan B ("Plan another week" on Tuesday): Tue Nov 3 – Mon Nov 9, rice.
    const week = ["2026-11-02", "2026-11-03", "2026-11-04", "2026-11-05", "2026-11-06", "2026-11-07", "2026-11-08"];
    await insertPlan("2026-11-02", 7, { name: "Oat bowl", ingredient: "Oats", grams: 50 }, week);
    await insertPlan("2026-11-03", 7, { name: "Rice bowl", ingredient: "Rice", grams: 100 }, [...week.slice(1), "2026-11-09"]);

    const res = await generateGroceryAction({ from: "2026-11-02", to: "2026-11-08" });
    expect(res.ok, res.message).toBe(true);
    // Nov 2 from plan A; Nov 3–8 from plan B: 7 planned meals, not 13.
    expect(res.message).toMatch(/from 7 planned meals/);
    const { data: items } = await member.client.from("grocery_items").select("name, quantity, unit").eq("origin", "plan").order("name");
    expect(items).toEqual([
      { name: "Oats", quantity: 50, unit: "g" },
      { name: "Rice", quantity: 600, unit: "g" },
    ]);
  });

  it("grocery list: a range longer than 62 days is refused; a 62-day range still builds (uses the two plans above)", async () => {
    const { generateGroceryAction } = await import("@/server/actions/grocery");
    const before = await member.client.from("grocery_lists").select("from_date, to_date").eq("user_id", member.id).single();

    // Oct 1 – Dec 2 is 63 days counting both ends; a span of thousands of years used to be walked a day at a time.
    for (const to of ["2026-12-02", "9999-12-31"]) {
      const res = await generateGroceryAction({ from: "2026-10-01", to });
      expect(res.ok).toBe(false);
      expect(res.message).toBe("Choose a range of up to 62 days.");
    }
    // Dates with the right shape that don't exist (they would roll over into the next month) are refused before
    // anything is written, so the list's items and dates stay as they were.
    const itemsBefore = await member.client.from("grocery_items").select("name, quantity, unit").eq("origin", "plan").order("name");
    for (const range of [{ from: "2026-02-30", to: "2026-03-05" }, { from: "2026-04-01", to: "2026-04-31" }, { from: "2026-13-01", to: "2026-13-05" }]) {
      const res = await generateGroceryAction(range);
      expect(res.ok, JSON.stringify(range)).toBe(false);
      expect(res.message).toBe("Choose a date range.");
    }
    const itemsAfter = await member.client.from("grocery_items").select("name, quantity, unit").eq("origin", "plan").order("name");
    expect(itemsAfter.data).toEqual(itemsBefore.data);
    const after = await member.client.from("grocery_lists").select("from_date, to_date").eq("user_id", member.id).single();
    expect(after.data).toEqual(before.data);

    // Oct 1 – Dec 1 is 62 days: Nov 2 from plan A, Nov 3–9 from plan B.
    const ok = await generateGroceryAction({ from: "2026-10-01", to: "2026-12-01" });
    expect(ok.ok, ok.message).toBe(true);
    expect(ok.message).toMatch(/from 8 planned meals/);
    const { data: items } = await member.client.from("grocery_items").select("name, quantity, unit").eq("origin", "plan").order("name");
    expect(items).toEqual([
      { name: "Oats", quantity: 50, unit: "g" },
      { name: "Rice", quantity: 700, unit: "g" },
    ]);
  });

  it("'Mark eaten' moves a planned meal into the day's logged meal of that type", async () => {
    const { markPlannedEatenAction, saveMealTemplateAction } = await import("@/server/actions/nutrition");
    const c = member.client;
    const date = "2026-11-12";
    const { data: logged } = await c.from("meals").insert({ user_id: member.id, eaten_on: date, meal_type: "lunch", status: "logged" }).select("id").single();
    await c.from("meal_items").insert({ meal_id: logged!.id, user_id: member.id, name: "Apple", servings: 1, calories: 95 });
    const { data: planned } = await c.from("meals").insert({ user_id: member.id, eaten_on: date, meal_type: "lunch", status: "planned" }).select("id").single();
    await c.from("meal_items").insert([
      { meal_id: planned!.id, user_id: member.id, name: "Chicken wrap", servings: 1, calories: 450 },
      { meal_id: planned!.id, user_id: member.id, name: "Yogurt", servings: 1, calories: 120 },
    ]);

    const fd = new FormData();
    fd.set("mealId", planned!.id as string);
    expect(await markPlannedEatenAction(fd)).toEqual({ ok: true });

    const { data: meals } = await c.from("meals").select("id, status, meal_items(name)").eq("eaten_on", date).eq("meal_type", "lunch").eq("is_template", false);
    expect(meals).toHaveLength(1);
    expect(meals![0]!.id).toBe(logged!.id);
    expect(meals![0]!.status).toBe("logged");
    expect((meals![0]!.meal_items as { name: string }[]).map((i) => i.name).sort()).toEqual(["Apple", "Chicken wrap", "Yogurt"]);

    // "Save as meal" on that card (it passes the first logged meal of the type) now saves the whole card.
    const save = new FormData();
    save.set("mealId", logged!.id as string);
    save.set("name", "Lunch combo");
    save.set("yieldServings", "1");
    const saved = await saveMealTemplateAction({ ok: false }, save);
    expect(saved.ok, saved.message).toBe(true);
    const { data: tpl } = await c.from("meals").select("meal_items(name)").eq("is_template", true).eq("name", "Lunch combo").single();
    expect((tpl!.meal_items as { name: string }[]).map((i) => i.name).sort()).toEqual(["Apple", "Chicken wrap", "Yogurt"]);
  });

  it("'Save as meal' saves every logged meal on the card (days that already hold two of a type)", async () => {
    const { saveMealTemplateAction } = await import("@/server/actions/nutrition");
    const c = member.client;
    const date = "2026-11-14";
    const ids: string[] = [];
    for (const name of ["Toast", "Eggs"]) {
      const { data: meal } = await c.from("meals").insert({ user_id: member.id, eaten_on: date, meal_type: "breakfast", status: "logged" }).select("id").single();
      await c.from("meal_items").insert({ meal_id: meal!.id, user_id: member.id, name, servings: 1, calories: 150 });
      ids.push(meal!.id as string);
    }
    const save = new FormData();
    for (const id of ids) save.append("mealId", id);
    save.set("name", "Breakfast pair");
    save.set("yieldServings", "1");
    const saved = await saveMealTemplateAction({ ok: false }, save);
    expect(saved.ok, saved.message).toBe(true);
    const { data: tpl } = await c.from("meals").select("meal_items(name)").eq("is_template", true).eq("name", "Breakfast pair").single();
    expect((tpl!.meal_items as { name: string }[]).map((i) => i.name).sort()).toEqual(["Eggs", "Toast"]);
  });

  it("'Mark eaten' with no logged meal of that type makes the planned meal logged", async () => {
    const { markPlannedEatenAction } = await import("@/server/actions/nutrition");
    const c = member.client;
    const date = "2026-11-13";
    const { data: planned } = await c.from("meals").insert({ user_id: member.id, eaten_on: date, meal_type: "dinner", status: "planned" }).select("id").single();
    await c.from("meal_items").insert({ meal_id: planned!.id, user_id: member.id, name: "Soup", servings: 1, calories: 300 });
    const fd = new FormData();
    fd.set("mealId", planned!.id as string);
    expect(await markPlannedEatenAction(fd)).toEqual({ ok: true });
    const { data: meals } = await c.from("meals").select("id, status, meal_items(name)").eq("eaten_on", date).eq("is_template", false);
    expect(meals).toEqual([{ id: planned!.id, status: "logged", meal_items: [{ name: "Soup" }] }]);
    // A second tap finds nothing planned and changes nothing.
    expect((await markPlannedEatenAction(fd)).ok).toBe(true);
    const { count } = await c.from("meal_items").select("id", { count: "exact", head: true }).eq("meal_id", planned!.id);
    expect(count).toBe(1);
  });

  it("the diary's history query finds the days with a macro missing (the filter src/app/(app)/nutrition/page.tsx uses)", async () => {
    const { incompleteByDate } = await import("@/components/nutrition/macro-text");
    const c = member.client;
    const { data: meal } = await c.from("meals").insert({ user_id: member.id, eaten_on: "2026-11-20", meal_type: "snack", status: "logged" }).select("id").single();
    await c.from("meal_items").insert([
      { meal_id: meal!.id, user_id: member.id, name: "Bar", servings: 1, calories: 250, basis: { per100: { calories: 250, protein_g: 0, carbs_g: 30, fat_g: 12 }, missing: ["protein_g"] } },
      { meal_id: meal!.id, user_id: member.id, name: "Rice", servings: 1, calories: 130, basis },
    ]);
    const { data, error } = await c
      .from("meal_items")
      .select("basis, meal:meals!inner(eaten_on, status, is_template)")
      .eq("user_id", member.id)
      .eq("meal.is_template", false)
      .eq("meal.status", "logged")
      .gte("meal.eaten_on", "2026-11-07")
      .lte("meal.eaten_on", "2026-11-20")
      .not("basis->missing", "is", null)
      .limit(1000);
    expect(error).toBeNull();
    expect(data).toHaveLength(1);
    expect(incompleteByDate(data as unknown as { basis: unknown; meal: { eaten_on: string } }[]).get("2026-11-20")).toEqual(["protein_g"]);
  });

  it("'Replace an ingredient' refuses when the recipe changed since it was planned", async () => {
    const { replacePlanIngredientAction } = await import("@/server/actions/meal-plan");
    const c = member.client;
    const { data: recipe, error: rErr } = await c.from("recipes").insert({ user_id: member.id, name: "Chili", servings: 2 }).select("id").single();
    if (rErr) throw rErr;
    const ing = (name: string, position: number, fdc: string) => ({ recipe_id: recipe.id, user_id: member.id, position, name, source: `usda:${fdc}`, quantity: 100, unit_label: "g", grams: 100, basis });
    const { data: ings, error: iErr } = await c.from("recipe_ingredients").insert([ing("Beef", 0, "1001"), ing("Beans", 1, "1002"), ing("Tomato", 2, "1003")]).select("id, name");
    if (iErr) throw iErr;
    const { data: plan } = await c.from("meal_plans").insert({ user_id: member.id, start_date: "2026-11-16", days: 1, targets: { calories: 2000 }, settings: { mealsPerDay: 3 } }).select("id").single();
    const { data: entry, error: eErr } = await c
      .from("meal_plan_entries")
      .insert({
        plan_id: plan!.id,
        user_id: member.id,
        plan_date: "2026-11-16",
        slot: 2,
        meal_type: "dinner",
        label: "Dinner",
        source_key: `recipe:${recipe.id}`,
        name: "Chili",
        portion: 1,
        per_serving: perServing,
        // The snapshot the planner shows: the recipe as it was when planned.
        ingredients: ["Beef", "Beans", "Tomato"].map((n) => ({ key: `name:${n.toLowerCase()}`, name: n, quantity: 50, unitLabel: "g", gramsPerUnit: 1 })),
      })
      .select("id")
      .single();
    if (eErr) throw eErr;
    const { data: food, error: fErr } = await c
      .from("foods")
      .insert({ owner_id: member.id, name: "Lentils", serving_size: 100, serving_unit: "g", calories: 116, protein_g: 9, carbs_g: 20, fat_g: 0.4, source: "custom" })
      .select("id")
      .single();
    if (fErr) throw fErr;
    const pick = { source: "food", foodId: food.id, quantity: 100, unitId: "g" };

    // The member removes beef from the recipe after planning it; the planner still lists Beef, Beans, Tomato.
    await c.from("recipe_ingredients").delete().eq("id", ings!.find((i) => i.name === "Beef")!.id);
    const recipesBefore = (await c.from("recipes").select("id", { count: "exact", head: true })).count;

    // They pick "Beans" (position 1 in what they see); position 1 of the recipe now is Tomato.
    const stale = await replacePlanIngredientAction({ entryId: entry.id, ingredientIndex: 1, ingredientName: "Beans", pick });
    expect(stale.ok).toBe(false);
    expect(stale.message).toMatch(/changed since you planned it/);
    expect((await c.from("recipes").select("id", { count: "exact", head: true })).count).toBe(recipesBefore);
    const { data: unchanged } = await c.from("meal_plan_entries").select("source_key").eq("id", entry.id).single();
    expect(unchanged!.source_key).toBe(`recipe:${recipe.id}`);

    // When the name matches, the ingredient is replaced as before.
    const ok = await replacePlanIngredientAction({ entryId: entry.id, ingredientIndex: 0, ingredientName: "Beans", pick });
    expect(ok.ok, ok.message).toBe(true);
    expect(ok.message).toMatch(/^Replaced Beans with Lentils\./);
  });
});
