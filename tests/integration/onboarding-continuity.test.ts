import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { OnboardingPlanInput } from "@/lib/validation/schemas";
import { anonClient, createTestUser, deleteTestUser, recordSignupAcceptances, serviceClient, stackAvailable, type TestUser } from "./helpers";

/**
 * Phase 2: the first-time questionnaire can be interrupted and picked up again, and "Build my plan" runs once.
 *
 * The real server actions run with the member's own session against the real local database; only cookies,
 * revalidation and the redirect are stubbed. Covers: saving and reading back unfinished answers, who can see them,
 * what may be stored, completion (answers, targets, program, the draft's removal), a second submission, two
 * submissions at once, an expired session, and an existing member who is never sent through onboarding again.
 */
let current: SupabaseClient;
vi.mock("@/lib/supabase/server", async (original) => ({ ...(await original<typeof import("@/lib/supabase/server")>()), getServerSupabase: async () => current }));
vi.mock("next/headers", () => ({ cookies: async () => ({ getAll: () => [], set: () => {} }), headers: async () => new Headers() }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
class Redirected extends Error {
  constructor(public to: string) {
    super(`redirect:${to}`);
  }
}
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  redirect: (to: string) => {
    throw new Redirected(to);
  },
}));

const available = await stackAvailable();

const answers = {
  displayName: "Jordan",
  primaryGoal: "build_muscle",
  secondaryGoal: "run_5k",
  sex: "male",
  age: 34,
  unitSystem: "imperial",
  heightCm: 177.8,
  weightKg: 84,
  goalWeightKg: null,
  weeklyChangeKg: 0.25,
  activityLevel: "light",
  experience: "intermediate",
  daysPerWeek: 4,
  sessionMinutes: 45,
  equipment: ["bodyweight", "barbell", "rack", "bench", "dumbbell", "pull_up_bar", "band", "kettlebell"],
  dietType: "vegetarian",
  dietaryPreferences: ["vegetarian", "gluten_free"],
  timeZone: "America/New_York",
} satisfies OnboardingPlanInput;

/** Run an action that ends in a redirect and return where it went (or its ordinary result). */
async function settle<T>(run: () => Promise<T>): Promise<{ redirectedTo: string } | { result: T }> {
  try {
    return { result: await run() };
  } catch (err) {
    if (err instanceof Redirected) return { redirectedTo: err.to };
    throw err;
  }
}

describe.skipIf(!available)("onboarding: saved progress, completion once, and continuity for existing members", () => {
  const svc = serviceClient();
  let m: TestUser;
  let other: TestUser;
  let racer: TestUser;
  let existing: TestUser;

  const draftRow = async (id: string) => (await svc.from("onboarding_drafts").select("answers, completing_at").eq("user_id", id).maybeSingle()).data;
  const profileOf = async (id: string) => (await svc.from("profiles").select("onboarding_completed_at, sex, display_name, timezone, unit_system, birth_year").eq("id", id).single()).data!;
  const programsOf = async (id: string) => (await svc.from("training_programs").select("id, source").eq("owner_id", id)).data ?? [];
  const activeOf = async (id: string) => (await svc.from("user_programs").select("id, status").eq("user_id", id).eq("status", "active")).data ?? [];

  beforeAll(async () => {
    [m, other, racer, existing] = await Promise.all([createTestUser("ob-member", { onboarded: false }), createTestUser("ob-other", { onboarded: false }), createTestUser("ob-racer", { onboarded: false }), createTestUser("ob-existing", { onboarded: false })]);
    // What a sign-up through the app records; the database requires it to finish onboarding (migration 121).
    await Promise.all([m, other, racer, existing].map((u) => recordSignupAcceptances(u.id)));
    current = m.client;
  });
  afterAll(async () => Promise.all([m, other, racer, existing].map((u) => deleteTestUser(u))));

  it("keeps unfinished answers on the account and reads them back as they were left", async () => {
    const { saveOnboardingDraftAction } = await import("@/server/actions/onboarding");
    const draft = { step: 3, name: "Jordan", sex: "male", age: "34", units: "imperial", feet: "5", inches: "10", weight: "185", goal: "build_muscle", secondGoal: "run_5k" };
    expect((await saveOnboardingDraftAction(draft)).ok).toBe(true);
    expect((await draftRow(m.id))?.answers).toEqual(draft);
    // A later save replaces it (one row per member).
    expect((await saveOnboardingDraftAction({ ...draft, step: 4, experience: "intermediate" })).ok).toBe(true);
    const row = await draftRow(m.id);
    expect(row?.answers).toMatchObject({ step: 4, experience: "intermediate", goal: "build_muscle" });
    expect((await svc.from("onboarding_drafts").select("user_id", { count: "exact", head: true }).eq("user_id", m.id)).count).toBe(1);
    // The member reads their own copy with their own session (this is what the onboarding page does on any device).
    const mine = await m.client.from("onboarding_drafts").select("answers").eq("user_id", m.id).single();
    expect(mine.data?.answers).toMatchObject({ step: 4, name: "Jordan" });
    // Saving progress never marks onboarding complete.
    expect((await profileOf(m.id)).onboarding_completed_at).toBeNull();
  });

  it("refuses anything that is not part of the questionnaire, and stores nothing from it", async () => {
    const { saveOnboardingDraftAction } = await import("@/server/actions/onboarding");
    const before = await draftRow(m.id);
    for (const bad of [{ step: 2, role: "admin" }, { step: 2, sex: "unspecified" }, { step: 2, name: "x".repeat(200) }, { step: 2, age: "34'; drop table profiles;--" }, { step: 2, equipment: ["jetpack"] }, "not an object", null]) {
      const res = await saveOnboardingDraftAction(bad);
      expect(res.ok, JSON.stringify(bad)).toBe(false);
    }
    expect(await draftRow(m.id)).toEqual(before);
  });

  it("is private: another member, and a signed-out visitor, can neither read nor change it", async () => {
    expect((await other.client.from("onboarding_drafts").select("*").eq("user_id", m.id)).data).toEqual([]);
    expect((await other.client.from("onboarding_drafts").update({ answers: { step: 0 } }).eq("user_id", m.id).select("user_id")).data).toEqual([]);
    expect((await other.client.from("onboarding_drafts").delete().eq("user_id", m.id).select("user_id")).data).toEqual([]);
    const planted = await other.client.from("onboarding_drafts").insert({ user_id: m.id, answers: { step: 1 } });
    expect(planted.error).not.toBeNull();
    const anon = await anonClient().from("onboarding_drafts").select("*");
    expect(anon.data ?? []).toEqual([]);
    expect((await draftRow(m.id))?.answers).toMatchObject({ step: 4 });
  });

  it("cannot be used to store something large or something that is not an object", async () => {
    const big = await m.client.from("onboarding_drafts").update({ answers: { note: "x".repeat(6000) } }).eq("user_id", m.id).select("user_id");
    expect(big.error?.code).toBe("23514");
    const list = await m.client.from("onboarding_drafts").update({ answers: [1, 2, 3] }).eq("user_id", m.id).select("user_id");
    expect(list.error?.code).toBe("23514");
  });

  it("an expired session saves nothing and builds nothing: the member is sent to sign in, and their saved answers wait for them", async () => {
    const { saveOnboardingDraftAction, completeOnboardingAction } = await import("@/server/actions/onboarding");
    const before = await draftRow(m.id);
    current = anonClient();
    const saved = await settle(() => saveOnboardingDraftAction({ step: 6 }));
    expect(saved).toMatchObject({ redirectedTo: expect.stringMatching(/^\/login/) });
    const built = await settle(() => completeOnboardingAction(answers));
    expect(built).toMatchObject({ redirectedTo: expect.stringMatching(/^\/login/) });
    current = m.client;
    expect(await draftRow(m.id)).toEqual(before);
    expect((await profileOf(m.id)).onboarding_completed_at).toBeNull();
    expect(await programsOf(m.id)).toEqual([]);
  });

  it("invalid or incomplete answers build nothing and say what to fix", async () => {
    const { completeOnboardingAction } = await import("@/server/actions/onboarding");
    for (const bad of [{ ...answers, sex: "unspecified" }, { ...answers, age: 15 }, { ...answers, weightKg: 4 }, { ...answers, equipment: [] }, { ...answers, primaryGoal: "win" }, { ...answers, secondaryGoal: "build_muscle" }]) {
      const res = await settle(() => completeOnboardingAction(bad as never));
      expect("result" in res && res.result.ok, JSON.stringify(bad).slice(0, 80)).toBe(false);
      expect("result" in res && res.result.message).toBeTruthy();
    }
    expect((await profileOf(m.id)).onboarding_completed_at).toBeNull();
    expect(await programsOf(m.id)).toEqual([]);
    // A refused submission leaves the saved answers, and no lock, behind.
    expect((await draftRow(m.id))?.completing_at ?? null).toBeNull();
  });

  it("builds the plan once: answers, a first bodyweight, estimated targets, one active starter program; the draft is gone", async () => {
    const { completeOnboardingAction } = await import("@/server/actions/onboarding");
    const done = await settle(() => completeOnboardingAction(answers));
    expect(done).toEqual({ redirectedTo: "/plan?new=1" });

    const p = await profileOf(m.id);
    expect(p.onboarding_completed_at).not.toBeNull();
    expect(p).toMatchObject({ sex: "male", display_name: "Jordan", timezone: "America/New_York", unit_system: "imperial", birth_year: new Date().getUTCFullYear() - 34 });
    const a = (await svc.from("onboarding_answers").select("primary_goal, secondary_goal, experience, days_per_week, session_minutes, equipment, diet_type, dietary_preferences, activity_level, weekly_change_kg").eq("user_id", m.id).single()).data!;
    expect(a).toMatchObject({ primary_goal: "build_muscle", secondary_goal: "run_5k", experience: "intermediate", days_per_week: 4, session_minutes: 45, diet_type: "vegetarian", activity_level: "light" });
    expect(a.dietary_preferences).toEqual(["vegetarian", "gluten_free"]);
    expect(a.equipment).toEqual(answers.equipment);
    const goals = (await svc.from("nutrition_goals").select("calories, protein_g, carbs_g, fat_g, is_estimate").eq("user_id", m.id).single()).data!;
    expect(goals.is_estimate).toBe(true);
    expect(goals.calories).toBeGreaterThanOrEqual(1500);
    expect(goals.calories).toBeLessThan(4500);
    expect((await svc.from("weight_entries").select("weight_kg").eq("user_id", m.id)).data).toHaveLength(1);
    expect((await programsOf(m.id)).filter((x) => x.source === "starter")).toHaveLength(1);
    expect(await activeOf(m.id)).toHaveLength(1);
    expect(await draftRow(m.id)).toBeNull();
  });

  it("a second submission (a double tap, a stale tab) changes nothing and goes to the plan", async () => {
    const { completeOnboardingAction, saveOnboardingDraftAction } = await import("@/server/actions/onboarding");
    const again = await settle(() => completeOnboardingAction({ ...answers, primaryGoal: "lose_fat", displayName: "Someone else" }));
    expect(again).toEqual({ redirectedTo: "/plan" });
    expect((await profileOf(m.id)).display_name).toBe("Jordan");
    expect((await programsOf(m.id)).filter((x) => x.source === "starter")).toHaveLength(1);
    expect(await activeOf(m.id)).toHaveLength(1);
    // A late "save progress" from an old tab does not bring a draft back.
    expect((await saveOnboardingDraftAction({ step: 2, name: "Old tab" })).ok).toBe(true);
    expect(await draftRow(m.id)).toBeNull();
  });

  it("two submissions at the same moment build one program, not two", async () => {
    const { completeOnboardingAction } = await import("@/server/actions/onboarding");
    current = racer.client;
    const [x, y] = await Promise.all([settle(() => completeOnboardingAction(answers)), settle(() => completeOnboardingAction(answers))]);
    current = m.client;
    const outcomes = [x, y].map((r) => ("redirectedTo" in r ? r.redirectedTo : r.result.ok ? "ok" : `refused: ${r.result.message}`)).sort();
    // One built the plan. The other was told it was already under way, or arrived after and went to the plan.
    expect(outcomes.filter((o) => o === "/plan?new=1")).toHaveLength(1);
    expect(outcomes.some((o) => o === "/plan" || /already being set up/.test(o))).toBe(true);
    expect((await programsOf(racer.id)).filter((p) => p.source === "starter")).toHaveLength(1);
    expect(await activeOf(racer.id)).toHaveLength(1);
    expect((await svc.from("weight_entries").select("id").eq("user_id", racer.id)).data).toHaveLength(1);
    expect(await draftRow(racer.id)).toBeNull();
  });

  it("a lock left behind by a request that died is taken over after two minutes, not kept forever", async () => {
    const { completeOnboardingAction } = await import("@/server/actions/onboarding");
    await svc.from("onboarding_drafts").upsert({ user_id: other.id, answers: { step: 8 }, completing_at: new Date().toISOString() });
    current = other.client;
    const blocked = await settle(() => completeOnboardingAction(answers));
    expect("result" in blocked && blocked.result).toMatchObject({ ok: false, message: expect.stringMatching(/already being set up/) });
    expect(await programsOf(other.id)).toEqual([]);
    await svc.from("onboarding_drafts").update({ completing_at: new Date(Date.now() - 3 * 60_000).toISOString() }).eq("user_id", other.id);
    const taken = await settle(() => completeOnboardingAction(answers));
    current = m.client;
    expect(taken).toEqual({ redirectedTo: "/plan?new=1" });
    expect((await programsOf(other.id)).filter((p) => p.source === "starter")).toHaveLength(1);
  });

  it("an existing member keeps everything and is not asked again: their history, records and settings are untouched by the new tables", async () => {
    // A member from before Phase 2: onboarded, with history, and an older "prefer not to say" answer.
    const now = new Date().toISOString();
    await svc.from("profiles").update({ onboarding_completed_at: now, display_name: "Longtime", timezone: "UTC" }).eq("id", existing.id);
    await svc.from("weight_entries").insert({ user_id: existing.id, recorded_on: "2026-06-01", weight_kg: 80 });
    await svc.from("faith_journal_entries").insert({ user_id: existing.id, entry_date: "2026-06-01", kind: "daily", body: "A prayer from June" });
    const inserted = await svc.from("workout_sessions").insert({ user_id: existing.id, client_id: crypto.randomUUID(), status: "completed", started_at: "2026-06-01T10:00:00Z", ended_at: "2026-06-01T11:00:00Z", name: "June session" }).select("id").single();
    if (inserted.error) throw inserted.error;
    const session = inserted.data;
    const { saveOnboardingDraftAction, completeOnboardingAction } = await import("@/server/actions/onboarding");
    current = existing.client;
    // Neither action does anything for a member who has already finished onboarding.
    expect((await saveOnboardingDraftAction({ step: 1, name: "Changed" })).ok).toBe(true);
    const done = await settle(() => completeOnboardingAction(answers));
    current = m.client;
    expect(done).toEqual({ redirectedTo: "/plan" });
    expect(await draftRow(existing.id)).toBeNull();
    expect((await profileOf(existing.id)).display_name).toBe("Longtime");
    expect((await profileOf(existing.id)).onboarding_completed_at).not.toBeNull();
    expect(await programsOf(existing.id)).toEqual([]);
    expect((await svc.from("weight_entries").select("weight_kg").eq("user_id", existing.id)).data).toEqual([{ weight_kg: 80 }]);
    expect((await svc.from("faith_journal_entries").select("body").eq("user_id", existing.id)).data).toEqual([{ body: "A prayer from June" }]);
    expect((await svc.from("workout_sessions").select("id").eq("user_id", existing.id)).data).toEqual([{ id: session.id }]);
  });

  it("is deleted with the account", async () => {
    const temp = await createTestUser("ob-temp", { onboarded: false });
    await temp.client.from("onboarding_drafts").insert({ user_id: temp.id, answers: { step: 2, name: "Temp" } });
    expect(await draftRow(temp.id)).not.toBeNull();
    await deleteTestUser(temp);
    expect(await draftRow(temp.id)).toBeNull();
  });
});
