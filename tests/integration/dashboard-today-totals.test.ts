import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addDays, isoDateInTz } from "@/lib/domain/dates";
import { getDashboardData } from "@/server/services/dashboard";
import { getNutritionDaily } from "@/server/services/progress";
import { createTestUser, deleteTestUser, serviceClient, stackAvailable, type TestUser } from "./helpers";

const available = await stackAvailable();

/**
 * Today's food totals (Home, Profile, the Progress hub) and the daily nutrition figures count only the member's own
 * foods in meals they logged that day: not planned meals, not saved meals (templates), not other days, and not another
 * member's meals. Read through the member's session and, as the weekly report job does, through the service role.
 */
describe.skipIf(!available)("today's food totals and daily nutrition count only the member's logged meals", () => {
  let member: TestUser;
  let other: TestUser;
  const TZ = "UTC";
  const today = isoDateInTz(new Date(), TZ);

  async function meal(user: TestUser, fields: Record<string, unknown>, foods: { calories: number; protein_g: number }[]) {
    const { data, error } = await user.client.from("meals").insert({ user_id: user.id, meal_type: "lunch", ...fields }).select("id").single();
    if (error) throw error;
    if (foods.length) {
      const { error: iErr } = await user.client
        .from("meal_items")
        .insert(foods.map((f, n) => ({ meal_id: data!.id as string, user_id: user.id, name: `Food ${n + 1}`, servings: 1, carbs_g: 1, fat_g: 1, ...f })));
      if (iErr) throw iErr;
    }
  }

  beforeAll(async () => {
    member = await createTestUser("today-totals");
    other = await createTestUser("today-totals-other");
    // Counted: two logged meals today (412.5 kcal, 31.5 g protein in all).
    await meal(member, { eaten_on: today }, [{ calories: 300, protein_g: 20 }, { calories: 100.5, protein_g: 10 }]);
    await meal(member, { eaten_on: today, meal_type: "dinner" }, [{ calories: 12, protein_g: 1.5 }]);
    await meal(member, { eaten_on: today, meal_type: "snack" }, []);
    // Not counted: planned for today, a saved meal, yesterday, tomorrow, and another member's meal today.
    await meal(member, { eaten_on: today, status: "planned" }, [{ calories: 1000, protein_g: 100 }]);
    await meal(member, { is_template: true, name: "Saved lunch", eaten_on: null }, [{ calories: 2000, protein_g: 200 }]);
    await meal(member, { is_template: true, name: "Saved lunch dated today", eaten_on: today }, [{ calories: 2500, protein_g: 250 }]);
    await meal(member, { eaten_on: addDays(today, -1) }, [{ calories: 3000, protein_g: 300 }]);
    await meal(member, { eaten_on: addDays(today, 1) }, [{ calories: 4000, protein_g: 400 }]);
    await meal(other, { eaten_on: today }, [{ calories: 5000, protein_g: 500 }]);
  }, 60_000);

  afterAll(async () => {
    await deleteTestUser(member);
    await deleteTestUser(other);
  });

  it("Home's totals for today, through the member's session", async () => {
    const data = await getDashboardData(member.client, member.id, TZ);
    expect(data.nutrition.calories).toBe(412.5);
    expect(data.nutrition.protein_g).toBe(31.5);
  });

  it("the same through the service role (no row-level security)", async () => {
    const data = await getDashboardData(serviceClient(), member.id, TZ);
    expect(data.nutrition.calories).toBe(412.5);
    expect(data.nutrition.protein_g).toBe(31.5);
  });

  it("the daily figures around today, through either client", async () => {
    for (const client of [member.client, serviceClient()]) {
      const days = await getNutritionDaily(client, member.id, addDays(today, -1), addDays(today, 1));
      expect(days.map((d) => [d.date, d.calories, d.protein, d.items])).toEqual([
        [addDays(today, -1), 3000, 300, 1],
        [today, 413, 32, 3],
        [addDays(today, 1), 4000, 400, 1],
      ]);
    }
  });
});
