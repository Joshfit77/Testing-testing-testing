import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestUser, deleteTestUser, serviceClient, stackAvailable, type TestUser } from "./helpers";
import { addDays } from "@/lib/domain/dates";

/**
 * PROGRESS-2: goal progress on the overview read the latest weight and the workouts-per-week from the chart range the
 * member had selected. A weigh-in 10 days ago vanished on the 7-day tab (the bodyweight goal showed no value and 0%),
 * and a member three weeks in with a 4-a-week goal read about 0.2 a week on the 1-year tab. Goal inputs now ignore the
 * range: the latest weigh-in ever, and workouts per week over the last four weeks (or since sign-up, if sooner).
 *
 * Follow-up: "since sign-up" read history recorded before the account (the demo member's seeded eight weeks, imported
 * workouts) as none: the demo showed "Train 4 days a week" at 0 while "Per week" said about 3.5. The window now starts
 * at the earlier of sign-up and the first completed workout.
 */
const available = await stackAvailable();
const TODAY = new Date().toISOString().slice(0, 10);
const noonOn = (day: string) => `${day}T12:00:00Z`;

describe.skipIf(!available)("overview goal inputs do not depend on the chart range", async () => {
  const { loadGoalInputs, frequencyWindow } = await import("@/app/(app)/progress/overview/goal-inputs");
  const svc = serviceClient();
  let newcomer: TestUser;
  let regular: TestUser;
  let imported: TestUser;

  const workouts = async (u: TestUser, days: string[]) => {
    const { error } = await svc.from("workout_sessions").insert(
      days.map((d, i) => ({ user_id: u.id, client_id: crypto.randomUUID(), name: `Session ${i + 1}`, status: "completed", started_at: noonOn(d), ended_at: `${d}T13:00:00Z`, total_volume_kg: 1000 })),
    );
    if (error) throw error;
  };

  beforeAll(async () => {
    [newcomer, regular, imported] = await Promise.all([createTestUser("goal-new"), createTestUser("goal-regular"), createTestUser("goal-imported")]);
    // Newcomer: joined 20 days ago (three weeks including today), weighed in 10 days ago, 12 workouts since joining.
    const { error } = await newcomer.client.from("weight_entries").insert({ user_id: newcomer.id, recorded_on: addDays(TODAY, -10), weight_kg: 80 });
    if (error) throw error;
    await workouts(newcomer, Array.from({ length: 12 }, (_, i) => addDays(TODAY, -i)));
    // Regular member for years: 8 workouts in the last four weeks, 20 more two to three months ago.
    const { error: wErr } = await regular.client.from("weight_entries").insert([
      { user_id: regular.id, recorded_on: addDays(TODAY, -40), weight_kg: 90 },
      { user_id: regular.id, recorded_on: addDays(TODAY, -9), weight_kg: 88.5 },
    ]);
    if (wErr) throw wErr;
    await workouts(regular, [...Array.from({ length: 8 }, (_, i) => addDays(TODAY, -3 * i)), ...Array.from({ length: 20 }, (_, i) => addDays(TODAY, -60 - 2 * i))]);
    // Account made today, with eight weeks of history from before it: every other day, 14 of them in the last four weeks.
    await workouts(imported, Array.from({ length: 28 }, (_, i) => addDays(TODAY, -1 - 2 * i)));
  });
  afterAll(async () => {
    await svc.from("workout_sessions").delete().in("user_id", [newcomer.id, regular.id, imported.id]);
    await Promise.all([deleteTestUser(newcomer), deleteTestUser(regular), deleteTestUser(imported)]);
  });

  it("the latest weigh-in counts even when it is older than the selected range", async () => {
    expect((await loadGoalInputs(newcomer.client, newcomer.id, { today: TODAY, tz: "UTC", joinedOn: addDays(TODAY, -20) })).latestWeightKg).toBe(80);
    expect((await loadGoalInputs(regular.client, regular.id, { today: TODAY, tz: "UTC", joinedOn: "2020-01-01" })).latestWeightKg).toBe(88.5);
  });

  it("workouts per week are measured over the time since sign-up, not a year the member wasn't here for", async () => {
    expect((await loadGoalInputs(newcomer.client, newcomer.id, { today: TODAY, tz: "UTC", joinedOn: addDays(TODAY, -20) })).workoutsPerWeek).toBe(4);
  });

  it("workouts recorded before the account was made count: the window starts at the first workout when that is earlier", async () => {
    expect((await loadGoalInputs(imported.client, imported.id, { today: TODAY, tz: "UTC", joinedOn: TODAY })).workoutsPerWeek).toBe(3.5);
  });

  it("for a long-time member, workouts per week are over the last four weeks", async () => {
    expect((await loadGoalInputs(regular.client, regular.id, { today: TODAY, tz: "UTC", joinedOn: "2020-01-01" })).workoutsPerWeek).toBe(2);
  });

  it("the window is four weeks, shorter for a newer member, and never less than a week", () => {
    expect(frequencyWindow("2026-12-12", "2020-01-01")).toEqual({ from: "2026-11-15", weeks: 4 });
    expect(frequencyWindow("2026-12-12", "2026-11-22")).toEqual({ from: "2026-11-22", weeks: 3 });
    expect(frequencyWindow("2026-12-12", "2026-12-10")).toEqual({ from: "2026-12-10", weeks: 1 });
    expect(frequencyWindow("2026-12-12", "not a date")).toEqual({ from: "2026-11-15", weeks: 4 });
  });
});
