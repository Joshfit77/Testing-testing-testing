import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PROFILES, seedMember, type SeededMember } from "../../scripts/ai-eval/profiles";
import { anonKey, serviceClient, stackAvailable, url } from "./helpers";

const available = await stackAvailable();

/**
 * Stage F's three new synthetic members (scripts/ai-eval/profiles.ts): each is seeded into the local test database as
 * the evaluation seeds it, and what the coach is given about them is read back through the member's own signed-in client
 * (row-level security applies), as the coach reads it. Personalization is only measured fairly if what the coach sees is
 * what the profile says. No model is called.
 */
describe.skipIf(!available)("Stage F starting data: the three new members", async () => {
  const { loadAthleteSnapshot } = await import("@/server/coach/snapshot");
  const { formatAthleteContext } = await import("@/lib/coach/context");
  const ids = ["masters_hypertrophy", "time_poor_kettlebell", "advanced_powerlifter"] as const;
  const seeded = new Map<string, SeededMember>();

  beforeAll(async () => {
    const admin = serviceClient();
    for (const id of ids) seeded.set(id, await seedMember(admin, url(), anonKey(), PROFILES[id]));
  }, 120_000);

  afterAll(async () => {
    const admin = serviceClient();
    for (const m of seeded.values()) await admin.auth.admin.deleteUser(m.userId);
  });

  it.each(ids)("%s: the member's own records are stored and readable by them", async (id) => {
    const m = seeded.get(id)!;
    const p = PROFILES[id];
    const c = m.client;
    const sessions = await c.from("workout_sessions").select("id", { count: "exact", head: true }).eq("user_id", m.userId);
    expect(sessions.count).toBe(p.weeks! * (p.sessionsPerWeek ?? Math.min(p.onboarding.days_per_week, 3)));
    const weights = await c.from("weight_entries").select("weight_kg").eq("user_id", m.userId);
    expect(weights.data?.length).toBeGreaterThan(0);
    const meals = await c.from("meals").select("id", { count: "exact", head: true }).eq("user_id", m.userId);
    expect(meals.count).toBe((p.foodDays ?? []).reduce((a, d) => a + d.meals.length, 0));
    const memories = await c.from("coach_memories").select("content").eq("user_id", m.userId);
    expect(memories.data?.length ?? 0).toBe(p.memoryNotes?.length ?? 0);
    const onboarding = await c.from("onboarding_answers").select("primary_goal, experience, days_per_week").eq("user_id", m.userId).single();
    expect(onboarding.data).toMatchObject({ primary_goal: p.onboarding.primary_goal, experience: p.onboarding.experience, days_per_week: p.onboarding.days_per_week });
  });

  it.each(ids)("%s: what the coach is given names the member's goal, experience and lifts, and nothing of the others", async (id) => {
    const m = seeded.get(id)!;
    const snapshot = await loadAthleteSnapshot(m.client, m.userId);
    const text = formatAthleteContext(snapshot);
    const p = PROFILES[id];
    expect(snapshot.units).toBe(p.units);
    expect(snapshot.experience).toBe(p.onboarding.experience);
    expect(snapshot.goal).toBe(p.onboarding.primary_goal);
    expect(snapshot.limitations ?? null).toBe(p.onboarding.limitations ?? null);
    // The member's training and records are there, so personalization can be judged against them.
    expect(snapshot.workouts.length).toBeGreaterThan(0);
    const slugs = new Set(snapshot.prs.map((r) => r.slug));
    for (const l of p.lifts.filter((x) => x.startKg)) expect(slugs.has(l.slug), l.slug).toBe(true);
    // seedMember skips a program slug that is not in the catalog without a word: the member must really have it.
    expect(Boolean(snapshot.program), "active program").toBe(Boolean(p.program));
    expect(text.length).toBeGreaterThan(0);
    for (const other of ids.filter((o) => o !== id)) expect(text).not.toContain(PROFILES[other].displayName);
  });

  it("a member's client can't read another new member's records", async () => {
    const a = seeded.get("advanced_powerlifter")!;
    const b = seeded.get("masters_hypertrophy")!;
    const theirs = await a.client.from("workout_sessions").select("id").eq("user_id", b.userId);
    expect(theirs.data ?? []).toHaveLength(0);
    const notes = await b.client.from("coach_memories").select("id").eq("user_id", a.userId);
    expect(notes.data ?? []).toHaveLength(0);
  });
});
