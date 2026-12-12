import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestUser, deleteTestUser, exerciseIds, serviceClient, stackAvailable, type TestUser } from "./helpers";

const available = await stackAvailable();

/**
 * One database request returns at most 1,000 rows (supabase/config.toml max_rows). The Progress overview's training
 * buckets and strength series used to read in one request, so a member with more rows than that in the range saw
 * undercounted charts without any error. These tests seed more than one page and check every row is counted, and
 * that rows after the range end are not read.
 */
describe.skipIf(!available)("progress reads are complete past one page and bounded by the range", async () => {
  const { getTrainingBuckets, getStrengthSeries } = await import("@/server/services/progress");
  const svc = serviceClient();
  let user: TestUser;
  let bench: string;
  // Two sessions a day for 600 days (1,200 rows), ending on END; plus 5 sessions after END that must be ignored.
  const END = "2026-11-30";
  const DAYS = 600;
  const startOf = (k: number) => new Date(Date.parse(`${END}T08:00:00Z`) - k * 86_400_000);

  beforeAll(async () => {
    user = await createTestUser("progress-pages");
    bench = (await exerciseIds(["bench-press"]))["bench-press"]!;
    const sessions: Record<string, unknown>[] = [];
    for (let k = 0; k < DAYS; k++) {
      for (const h of [0, 6]) {
        const s = new Date(startOf(k).getTime() + h * 3_600_000);
        sessions.push({ user_id: user.id, client_id: crypto.randomUUID(), name: "Paged", status: "completed", started_at: s.toISOString(), ended_at: new Date(s.getTime() + 3_600_000).toISOString(), total_volume_kg: 100 });
      }
    }
    for (let k = 1; k <= 5; k++) {
      const s = new Date(Date.parse(`${END}T08:00:00Z`) + (k + 3) * 86_400_000);
      sessions.push({ user_id: user.id, client_id: crypto.randomUUID(), name: "After range", status: "completed", started_at: s.toISOString(), ended_at: new Date(s.getTime() + 3_600_000).toISOString(), total_volume_kg: 100 });
    }
    // Batches of 100: each insert runs per-row triggers under the API's 8 s statement limit, and 500-row batches
    // went past it on a slower CI runner.
    for (let i = 0; i < sessions.length; i += 100) {
      const { data, error } = await svc.from("workout_sessions").insert(sessions.slice(i, i + 100)).select("id");
      if (error || !data) throw error ?? new Error("no rows");
      const wex = data.map((r) => ({ session_id: r.id, user_id: user.id, exercise_id: bench, position: 0 }));
      const { data: ex, error: exErr } = await svc.from("workout_exercises").insert(wex).select("id");
      if (exErr || !ex) throw exErr ?? new Error("no exercise rows");
      const { error: setErr } = await svc.from("workout_sets").insert(ex.map((e) => ({ workout_exercise_id: e.id, user_id: user.id, set_number: 1, reps: 5, weight_kg: 100, completed: true })));
      if (setErr) throw setErr;
    }
  }, 120_000);
  afterAll(async () => deleteTestUser(user));

  it("counts every session in a range longer than one page, and none after the range", async () => {
    const start = "2025-04-15"; // inside the seeded span: 595 days to END inclusive
    const expectedDays = (Date.parse(`${END}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86_400_000 + 1;
    const r = await getTrainingBuckets(user.client, user.id, start, END, "UTC", true);
    expect(expectedDays * 2).toBeGreaterThan(1000);
    expect(r.total).toBe(expectedDays * 2);
    expect(r.sessionDays).toBe(expectedDays);
    expect(r.buckets.reduce((n, b) => n + b.workouts, 0)).toBe(expectedDays * 2);
  });

  it("reads strength history past one page", async () => {
    const start = "2025-04-15";
    const expectedDays = (Date.parse(`${END}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86_400_000 + 1;
    const series = await getStrengthSeries(user.client, user.id, [bench], start, "UTC");
    const days = series.get(bench)!;
    // The 5 sessions after END are not bounded out here (the series has no end date), so they add 5 days.
    expect(days.size).toBe(expectedDays + 5);
    expect(days.get(start)).toBeGreaterThan(100);
  });
});
