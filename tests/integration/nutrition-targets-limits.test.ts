import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MACRO_TARGET_MAX } from "@/lib/domain/diets";
import { caloriesFromMacros } from "@/lib/domain/nutrition";
import { createTestUser, deleteTestUser, serviceClient, stackAvailable, type TestUser } from "./helpers";

/**
 * Phase 5, QC-3 (6 December 2026): the targets the app computes can be saved as computed. The database held fat to
 * 400 g, so on keto, carnivore and low-carb the app cut fat to fit and the saved targets added up to less than their
 * calories. Migration 111 holds fat to 900 g, enough for fat to carry the largest calorie target (8,000 kcal ÷ 9).
 */
const available = await stackAvailable();

describe.skipIf(!available)("nutrition targets: what the app computes is what is saved (QC-3)", () => {
  const svc = serviceClient();
  let member: TestUser;

  beforeAll(async () => {
    member = await createTestUser("qc3-targets");
  });
  afterAll(async () => {
    await deleteTestUser(member);
  });

  it("the database takes the largest fat target and refuses a gram more", async () => {
    const row = { user_id: member.id, calories: 8000, protein_g: 0, carbs_g: 0, fat_g: MACRO_TARGET_MAX.fat_g, water_ml: 2500, is_estimate: false };
    expect((await svc.from("nutrition_goals").upsert(row, { onConflict: "user_id" })).error).toBeNull();
    const over = await svc.from("nutrition_goals").upsert({ ...row, fat_g: MACRO_TARGET_MAX.fat_g + 1 }, { onConflict: "user_id" });
    expect(over.error?.code).toBe("23514");
    expect((await svc.from("nutrition_goals").select("fat_g").eq("user_id", member.id).single()).data?.fat_g).toBe(MACRO_TARGET_MAX.fat_g);
  });

  it("a 150 kg member gaining on keto: re-estimating saves targets that add up to the calories", async () => {
    const { estimateAndSaveTargets } = await import("@/server/services/nutrition-targets");
    // Aged 25 whatever the year the test runs in (the budget reads the age from the birth year).
    const birthYear = new Date().getUTCFullYear() - 25;
    expect((await svc.from("profiles").update({ sex: "male", birth_year: birthYear, height_cm: 190 }).eq("id", member.id)).error).toBeNull();
    expect(
      (
        await svc.from("onboarding_answers").upsert({
          user_id: member.id,
          primary_goal: "build_muscle",
          experience: "advanced",
          days_per_week: 5,
          session_minutes: 75,
          diet_type: "keto",
          activity_level: "very_active",
          weekly_change_kg: 0.5,
        })
      ).error,
    ).toBeNull();
    expect((await svc.from("weight_entries").insert({ user_id: member.id, recorded_on: "2026-12-01", weight_kg: 150 })).error).toBeNull();

    expect(await estimateAndSaveTargets(member.client, member.id)).toBe(true);
    const { data } = await svc.from("nutrition_goals").select("calories, protein_g, carbs_g, fat_g, is_estimate").eq("user_id", member.id).single();
    // The same member as the unit test: 4,980 kcal as 240 g protein, 25 g carbs and 436 g fat. Before: fat was cut to
    // 400 g and the saved targets added up to 4,660 kcal.
    expect(data).toMatchObject({ calories: 4980, protein_g: 240, carbs_g: 25, fat_g: 436, is_estimate: true });
    expect(caloriesFromMacros(data!)).toBe(4984);
  });
});
