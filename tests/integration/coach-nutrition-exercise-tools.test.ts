import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addDays } from "@/lib/domain/dates";
import { createTestUser, deleteTestUser, grantPlan, serviceClient, stackAvailable, type TestUser } from "./helpers";

const available = await stackAvailable();

/**
 * analyze_nutrition and get_exercise_details against the real database (Phase 4, sections 8 and 11). The food log
 * analysis reads only the member's own logged meals (RLS plus the user_id filter), tells fully logged days from partly
 * logged ones, and never treats an unlogged day as not eaten. Exercise details come from the published catalog.
 */
describe.skipIf(!available)("coach nutrition and exercise tools", async () => {
  const { executeCoachTool } = await import("@/server/coach/tools");
  const { loadAthleteSnapshot } = await import("@/server/coach/snapshot");

  let member: TestUser;
  let other: TestUser;
  const today = new Date().toISOString().slice(0, 10);

  beforeAll(async () => {
    [member, other] = await Promise.all([createTestUser("nutrition-member"), createTestUser("nutrition-other")]);
    await Promise.all([grantPlan(member, "pro"), grantPlan(other, "pro")]);
    const admin = serviceClient();
    // Metric, so the expected numbers below read in kg (the default is imperial).
    expect((await admin.from("profiles").update({ unit_system: "metric" }).eq("id", member.id)).error).toBeNull();
    expect((await admin.from("nutrition_goals").upsert({ user_id: member.id, calories: 2400, protein_g: 150, carbs_g: 270, fat_g: 80, water_ml: 2500, is_estimate: false }, { onConflict: "user_id" })).error).toBeNull();

    // Three fully logged days (breakfast, lunch, dinner) eating 1,800 kcal and 90 g protein, two days with only
    // breakfast logged, one planned (not eaten) dinner, and one saved template. Nothing on the other days.
    const meals: { eaten_on: string | null; meal_type: string; status?: string; is_template?: boolean; name?: string; kcal: number; protein: number; food: string }[] = [
      ...[1, 2, 3].flatMap((d) => [
        { eaten_on: addDays(today, -d), meal_type: "breakfast", kcal: 500, protein: 25, food: "Oats with milk" },
        { eaten_on: addDays(today, -d), meal_type: "lunch", kcal: 600, protein: 30, food: "Chicken wrap" },
        { eaten_on: addDays(today, -d), meal_type: "dinner", kcal: 700, protein: 35, food: "Salmon and rice" },
      ]),
      { eaten_on: addDays(today, -4), meal_type: "breakfast", kcal: 450, protein: 20, food: "Oats with milk" },
      { eaten_on: addDays(today, -5), meal_type: "breakfast", kcal: 450, protein: 20, food: "Toast and eggs" },
      { eaten_on: addDays(today, -4), meal_type: "dinner", status: "planned", kcal: 900, protein: 50, food: "Planned steak" },
      { eaten_on: null, meal_type: "lunch", is_template: true, name: "Saved lunch", kcal: 999, protein: 99, food: "Template food" },
    ];
    for (const m of meals) {
      const { data: meal, error } = await admin
        .from("meals")
        .insert({ user_id: member.id, eaten_on: m.eaten_on, meal_type: m.meal_type, status: m.status ?? "logged", is_template: m.is_template ?? false, name: m.name ?? null })
        .select("id")
        .single();
      expect(error).toBeNull();
      const { error: iErr } = await admin.from("meal_items").insert({ meal_id: meal!.id, user_id: member.id, name: m.food, servings: 1, calories: m.kcal, protein_g: m.protein, carbs_g: 50, fat_g: 15 });
      expect(iErr).toBeNull();
    }
    const water = [1, 2, 3].map((d) => ({ user_id: member.id, recorded_on: addDays(today, -d), amount_ml: 1000 }));
    expect((await admin.from("water_entries").insert(water)).error).toBeNull();
    const weights = [21, 14, 7, 0].map((d, i) => ({ user_id: member.id, recorded_on: addDays(today, -d), weight_kg: 90 - i * 0.5 }));
    expect((await admin.from("weight_entries").insert(weights)).error).toBeNull();
  });

  afterAll(async () => {
    await Promise.all([deleteTestUser(member), deleteTestUser(other)]);
  });

  const ctxFor = async (u: TestUser, userId = u.id) => ({ supabase: u.client, userId, timeZone: "UTC", snapshot: await loadAthleteSnapshot(u.client, u.id), proposal: null });

  it("separates fully and partly logged days, leaves unlogged days unknown, and compares only full days with the targets", async () => {
    const out = await executeCoachTool(await ctxFor(member), "analyze_nutrition", { days: 7 });
    expect(out.isError).toBe(false);
    expect(out.proposal).toBeUndefined();
    const a = JSON.parse(out.content);
    expect(a.logging).toMatchObject({ days_with_entries: 5, fully_logged_days: 3, partly_logged_days: 2, days_without_entries: 2 });
    // Planned meals and saved templates are not counted as eaten.
    expect(a.intake_on_fully_logged_days).toMatchObject({ days: 3, calories: 1800, protein_g: 90 });
    expect(a.partly_logged_days).toMatchObject({ days: 2, calories_at_least: 450 });
    expect(a.versus_targets).toMatchObject({ target_source: "set by the member", days_used: 3, calories: { target: 2400, average: 1800, percent_of_target: 75 } });
    const codes = a.findings.map((f: { code: string }) => f.code);
    expect(codes).toEqual(expect.arrayContaining(["calories_below_target", "protein_below_target", "low_protein_per_kg", "water_below_target"]));
    expect(a.protein_per_kg).toMatchObject({ value: 1, bodyweight: 88.5, unit: "kg" });
    expect(a.weight_trend).toMatchObject({ entries: 4, change_per_week: -0.5 });
    expect(codes).not.toContain("fast_weight_loss");
    expect(JSON.stringify(a)).not.toMatch(/Planned steak|Template food/i);
    expect(a.note).toMatch(/Never treat an unlogged meal or day as not eaten/);
  });

  it("returns nothing of the member's food log to another member, even when asked for their id", async () => {
    for (const ctx of [await ctxFor(other), await ctxFor(other, member.id)]) {
      const a = JSON.parse((await executeCoachTool(ctx, "analyze_nutrition", { days: 14 })).content);
      expect(a.logging.days_with_entries).toBe(0);
      expect(a.hydration.days_with_water_entries).toBe(0);
      expect(a.weight_trend).toBeNull();
      expect(a.findings.map((f: { code: string }) => f.code)).toEqual(["insufficient_logging"]);
    }
  });

  it("describes an exercise from the catalog, with its page link, an honest demonstration label and ranked alternatives", async () => {
    const out = await executeCoachTool(await ctxFor(member), "get_exercise_details", { exercise: "back squat" });
    expect(out.isError).toBe(false);
    const d = JSON.parse(out.content);
    expect(d).toMatchObject({ slug: "back-squat", link: "/train/exercises/back-squat" });
    expect(d.primary_muscles.length).toBeGreaterThan(0);
    expect(d.demonstration.professionally_reviewed).toBe(false);
    expect(d.demonstration.review).toMatch(/our own engineering review/i);
    expect(d.alternatives.length).toBeGreaterThan(0);
    for (const alt of d.alternatives) expect(alt.link).toBe(`/train/exercises/${alt.slug}`);
    const missing = await executeCoachTool(await ctxFor(member), "get_exercise_details", { exercise: "underwater basket weaving" });
    expect(missing.isError).toBe(true);
  });
});
