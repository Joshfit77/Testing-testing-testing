import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createTestUser, deleteTestUser, serviceClient, stackAvailable, type TestUser } from "./helpers";

/**
 * ENTITLEMENTS-1. docs/MEMBERSHIPS.md: "Nothing a member made or recorded is removed when they move to Free ... recipes,
 * plans ... stay theirs to view ... and delete; only new paid-feature writes are refused." A member whose Pro has ended
 * (rows written by the service role, as they would be left from when they were Pro) must see their own recipes, meal
 * plan and grocery list read-only, with working delete, and an upgrade notice; nothing that creates, edits or generates
 * is offered or accepted. A Free member who never had any still sees the normal Pro lock.
 */
let current: SupabaseClient;
vi.mock("@/lib/supabase/server", async (original) => ({ ...(await original<typeof import("@/lib/supabase/server")>()), getServerSupabase: async () => current }));
vi.mock("next/headers", () => ({ cookies: async () => ({ getAll: () => [], set: () => {}, delete: () => {} }), headers: async () => new Headers() }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`NEXT_REDIRECT:${to}`);
  },
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
  unstable_rethrow: () => {},
  useRouter: () => ({ refresh: () => {}, push: () => {}, replace: () => {} }),
  usePathname: () => "/nutrition",
  useSearchParams: () => new URLSearchParams(),
}));
process.env.ANTHROPIC_BASE_URL = "http://127.0.0.1:9";
delete process.env.DEMO_MODE;

const available = await stackAvailable();
const LOCK = "Included with Pro All Access";

describe.skipIf(!available)("meal planning data after Pro ends: read-only, deletable", () => {
  const svc = serviceClient();
  let former: TestUser; // was Pro, now Free, with their own rows
  let never: TestUser; // Free, never had any
  let other: TestUser; // another member, whose rows must be untouched
  let recipeId: string;
  let otherRecipeId: string;
  let planId: string;
  const today = new Date().toISOString().slice(0, 10);
  const html = async (el: Promise<ReactElement> | ReactElement) => renderToStaticMarkup(await el);

  async function seed(u: TestUser, tag: string) {
    const recipe = (await svc.from("recipes").insert({ user_id: u.id, name: `${tag} Lentil Stew`, servings: 2 }).select("id").single()).data!.id as string;
    const basis = { per100: { calories: 116, protein_g: 9, carbs_g: 20, fat_g: 0.4 } };
    const ing = await svc.from("recipe_ingredients").insert({ recipe_id: recipe, user_id: u.id, name: "Lentils", source: "usda:172421", quantity: 1, unit_label: "1 cup", grams: 198, basis });
    if (ing.error) throw ing.error;
    const plan = (
      await svc
        .from("meal_plans")
        .insert({ user_id: u.id, start_date: today, days: 7, targets: { calories: 2000, protein_g: 150, carbs_g: 200, fat_g: 60 }, settings: { mealsPerDay: 3, diet: "balanced", budget: "medium", allergies: [], dislikes: [] } })
        .select("id")
        .single()
    ).data!.id as string;
    const perServing = { calories: 500, protein_g: 30, carbs_g: 50, fat_g: 15, complete: true };
    const entry = await svc.from("meal_plan_entries").insert({ plan_id: plan, user_id: u.id, plan_date: today, slot: 0, meal_type: "breakfast", label: "Breakfast", source_key: `recipe:${recipe}`, name: `${tag} Planned Oats`, portion: 1, per_serving: perServing });
    if (entry.error) throw entry.error;
    const groc = await svc.from("grocery_items").insert([
      { user_id: u.id, name: `${tag} Rolled oats`, origin: "plan", checked: false },
      { user_id: u.id, name: `${tag} Bananas`, origin: "manual", checked: true },
    ]);
    if (groc.error) throw groc.error;
    return { recipe, plan };
  }

  beforeAll(async () => {
    [former, never, other] = await Promise.all([createTestUser("mp-former"), createTestUser("mp-never"), createTestUser("mp-other")]);
    const now = new Date().toISOString();
    await svc.from("profiles").update({ onboarding_completed_at: now, timezone: "UTC" }).in("id", [former.id, never.id, other.id]);
    ({ recipe: recipeId, plan: planId } = await seed(former, "Former"));
    ({ recipe: otherRecipeId } = await seed(other, "Other"));
  });
  afterAll(async () => {
    await Promise.all([deleteTestUser(former), deleteTestUser(never), deleteTestUser(other)]);
  });

  it("a Free member who never had any still sees the Pro lock on every planning screen", async () => {
    current = never.client;
    const { default: Recipes } = await import("@/app/(app)/nutrition/recipes/page");
    const { default: Planner } = await import("@/app/(app)/nutrition/planner/page");
    const { default: Grocery } = await import("@/app/(app)/nutrition/grocery/page");
    const { default: Recipe } = await import("@/app/(app)/nutrition/recipes/[id]/page");
    for (const page of [await html(Recipes()), await html(Planner()), await html(Grocery()), await html(Recipe({ params: Promise.resolve({ id: recipeId }), searchParams: Promise.resolve({}) }))]) {
      expect(page).toContain(LOCK);
    }
  });

  it("recipes: the member's own recipes are listed and open read-only, with Delete and no create, edit or log", async () => {
    current = former.client;
    const { default: Recipes } = await import("@/app/(app)/nutrition/recipes/page");
    const list = await html(Recipes());
    expect(list).toContain("Former Lentil Stew");
    expect(list).not.toContain("Other Lentil Stew");
    expect(list).not.toContain("/nutrition/recipes/new");
    expect(list).toContain("/profile/billing");
    expect(list).toContain(`/nutrition/recipes/${recipeId}`);

    const { default: Recipe } = await import("@/app/(app)/nutrition/recipes/[id]/page");
    const detail = await html(Recipe({ params: Promise.resolve({ id: recipeId }), searchParams: Promise.resolve({}) }));
    expect(detail).toContain("Former Lentil Stew");
    expect(detail).toContain("Lentils");
    expect(detail).toContain("Delete");
    expect(detail).not.toContain(`/nutrition/recipes/${recipeId}/edit`);
    expect(detail).not.toContain("Log a serving");
    expect(detail).toContain("/profile/billing");
    // Someone else's recipe stays invisible: the lock, as for a recipe that doesn't exist.
    expect(await html(Recipe({ params: Promise.resolve({ id: otherRecipeId }), searchParams: Promise.resolve({}) }))).toContain(LOCK);
    // Editing stays locked.
    const { default: Edit } = await import("@/app/(app)/nutrition/recipes/[id]/edit/page");
    expect(await html(Edit({ params: Promise.resolve({ id: recipeId }) }))).toContain(LOCK);
  });

  it("meal planner and grocery list: shown read-only with delete, without generate, swap, settings or add", async () => {
    current = former.client;
    const { default: Planner } = await import("@/app/(app)/nutrition/planner/page");
    const planner = await html(Planner());
    expect(planner).toContain("Former Planned Oats");
    expect(planner).toContain("Delete plan");
    expect(planner).not.toContain("Plan another week");
    expect(planner).not.toContain("Planner settings");
    expect(planner).not.toContain("Swap");
    expect(planner).toContain("/profile/billing");

    const { default: Grocery } = await import("@/app/(app)/nutrition/grocery/page");
    const grocery = await html(Grocery());
    expect(grocery).toContain("Former Rolled oats");
    expect(grocery).toContain("Former Bananas");
    expect(grocery).toContain("Clear list");
    expect(grocery).toContain("Remove Former Rolled oats");
    expect(grocery).not.toContain("Build from your plan");
    expect(grocery).not.toContain('type="checkbox"');
    expect(grocery).toContain("/profile/billing");
  });

  it("delete works for the member's own rows without Pro; another member's rows and new writes stay refused", async () => {
    current = former.client;
    const recipes = await import("@/server/actions/recipes");
    const mealPlan = await import("@/server/actions/meal-plan");
    const grocery = await import("@/server/actions/grocery");
    const fd = (o: Record<string, string>) => {
      const f = new FormData();
      for (const [k, v] of Object.entries(o)) f.set(k, v);
      return f;
    };
    // Editing an existing recipe is still a paid write.
    const edit = await recipes.saveRecipeAction({ id: recipeId, name: "Renamed", servings: 2, ingredients: [{ pick: { source: "manual", name: "x" } }] });
    expect(edit).toMatchObject({ ok: false, message: "Recipes are included with Pro All Access." });
    expect((await svc.from("recipes").select("name").eq("id", recipeId).single()).data!.name).toBe("Former Lentil Stew");
    // Another member's recipe: not deleted.
    await recipes.deleteRecipeAction(fd({ id: otherRecipeId }));
    expect((await svc.from("recipes").select("id").eq("id", otherRecipeId)).data).toHaveLength(1);

    const [oats] = (await svc.from("grocery_items").select("id").eq("user_id", former.id).eq("name", "Former Rolled oats")).data!;
    await grocery.removeGroceryItemAction(fd({ id: oats!.id as string }));
    expect((await svc.from("grocery_items").select("id").eq("id", oats!.id)).data).toEqual([]);
    await grocery.clearGroceryAction(fd({ scope: "all" }));
    expect((await svc.from("grocery_items").select("id").eq("user_id", former.id)).data).toEqual([]);

    await mealPlan.deletePlanAction(fd({ id: planId }));
    expect((await svc.from("meal_plans").select("id").eq("id", planId)).data).toEqual([]);
    await recipes.deleteRecipeAction(fd({ id: recipeId }));
    expect((await svc.from("recipes").select("id").eq("id", recipeId)).data).toEqual([]);

    expect((await svc.from("grocery_items").select("id").eq("user_id", other.id)).data).toHaveLength(2);
    expect((await svc.from("meal_plans").select("id").eq("user_id", other.id)).data).toHaveLength(1);

    // With nothing left, the screens go back to the normal Pro lock.
    const { default: Recipes } = await import("@/app/(app)/nutrition/recipes/page");
    expect(await html(Recipes())).toContain(LOCK);
    const { default: Planner } = await import("@/app/(app)/nutrition/planner/page");
    expect(await html(Planner())).toContain(LOCK);
    const { default: Grocery } = await import("@/app/(app)/nutrition/grocery/page");
    expect(await html(Grocery())).toContain(LOCK);
  });
});
