import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { isoDateInTz } from "@/lib/domain/dates";
import { getDashboardData } from "@/server/services/dashboard";
import { getNutritionDaily } from "@/server/services/progress";
import { createTestUser, deleteTestUser, serviceClient, stackAvailable, type TestUser } from "./helpers";

const available = await stackAvailable();

/**
 * The API returns at most 1,000 rows for a list of foods embedded in a meal, as for any list. A meal of 1,200 foods
 * (possible within the daily insert limit) counted only 1,000 of them in today's totals and the daily nutrition
 * figures. Read through the member's session and through the service role (the weekly report job).
 */
describe.skipIf(!available)("a meal of more than 1,000 foods is counted in full", () => {
  let member: TestUser;
  const TZ = "UTC";
  const today = isoDateInTz(new Date(), TZ);

  beforeAll(async () => {
    member = await createTestUser("meal-foods-limit");
    const svc = serviceClient();
    const big = await svc.from("meals").insert({ user_id: member.id, meal_type: "lunch", eaten_on: today, status: "logged", is_template: false }).select("id").single();
    if (big.error) throw big.error;
    const small = await svc.from("meals").insert({ user_id: member.id, meal_type: "dinner", eaten_on: today, status: "logged", is_template: false }).select("id").single();
    if (small.error) throw small.error;
    const rows = [
      ...Array.from({ length: 1200 }, (_, n) => ({ meal_id: big.data.id, user_id: member.id, name: `Food ${n}`, servings: 1, calories: 1.5, protein_g: 0.1, carbs_g: 0, fat_g: 0 })),
      ...Array.from({ length: 3 }, (_, n) => ({ meal_id: small.data.id, user_id: member.id, name: `Side ${n}`, servings: 1, calories: 100, protein_g: 10, carbs_g: 0, fat_g: 0 })),
    ];
    for (let i = 0; i < rows.length; i += 600) {
      const { error } = await svc.from("meal_items").insert(rows.slice(i, i + 600));
      if (error) throw error;
    }
  }, 120_000);

  afterAll(async () => {
    await deleteTestUser(member);
  });

  for (const via of ["member", "service"] as const) {
    it(`daily nutrition and today's totals count all 1,203 foods (${via})`, async () => {
      const client = via === "member" ? member.client : serviceClient();
      const [day] = await getNutritionDaily(client, member.id, today, today);
      expect(day).toMatchObject({ date: today, items: 1203, calories: 2100, protein: 150 });
      const data = await getDashboardData(client, member.id, TZ);
      expect(data.nutrition.calories).toBe(2100);
      expect(data.nutrition.protein_g).toBe(150);
    });
  }
});
