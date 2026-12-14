import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { OnboardingInput, OnboardingPlanInput } from "@/lib/validation/schemas";
import { anonKey, createTestUser, deleteTestUser, recordSignupAcceptances, serviceClient, stackAvailable, url, type TestUser } from "./helpers";

/**
 * The onboarding actions read the member's profile to decide whether this is a first-time submission. That read used
 * to ignore its error: when it failed (a 5xx, a network error, the read deadline), an account that finished onboarding
 * long ago looked new, and submitting the questionnaire replaced its name, sex, height, time zone, answers and active
 * program and reset its completion date. Now a failed read saves nothing and says "try again", and the first-time
 * write itself only matches an account that hasn't finished onboarding, so even a wrong read can't overwrite one.
 *
 * The real actions run against the real local database with the member's own session; the member's client fails (or
 * misreports) only its reads of the profile row. Only cookies, revalidation and the redirect are stubbed.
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

/**
 * How the member's reads of their own profile row go: normally, a 500, the read deadline, or "not onboarded" (stale).
 * "goals500": the profile reads normally and the read of their nutrition goals answers 500 instead.
 */
type Mode = "ok" | "500" | "deadline" | "stale" | "goals500";
let mode: Mode = "ok";
const urlOf = (input: string | URL | Request) => (typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
const faulty: typeof fetch = async (input, init) => {
  const method = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
  if (mode === "goals500") {
    if (method === "GET" && urlOf(input).includes("/rest/v1/nutrition_goals?")) return new Response(JSON.stringify({ message: "upstream failed" }), { status: 500, headers: { "content-type": "application/json" } });
    return fetch(input, init);
  }
  if (method !== "GET" || !urlOf(input).includes("/rest/v1/profiles?") || mode === "ok") return fetch(input, init);
  if (mode === "500") return new Response(JSON.stringify({ message: "upstream failed" }), { status: 500, headers: { "content-type": "application/json" } });
  if (mode === "deadline") {
    const { ServerReadDeadlineError } = await import("@/lib/supabase/internal");
    throw new ServerReadDeadlineError(8000);
  }
  // "stale": the row as it is, but read as if onboarding hadn't been finished.
  const res = await fetch(input, init);
  const body = (await res.json()) as Record<string, unknown> | Record<string, unknown>[];
  const unfinished = (r: Record<string, unknown>) => ("onboarding_completed_at" in r ? { ...r, onboarding_completed_at: null } : r);
  return new Response(JSON.stringify(Array.isArray(body) ? body.map(unfinished) : unfinished(body)), { status: res.status, headers: { "content-type": res.headers.get("content-type") ?? "application/json" } });
};

/** The member's own session, in a client whose profile reads go through `faulty`. */
async function faultyClientFor(user: TestUser): Promise<SupabaseClient> {
  const { data } = await user.client.auth.getSession();
  const client = createClient(url(), anonKey(), { global: { fetch: faulty }, auth: { persistSession: false, autoRefreshToken: false } });
  const { error } = await client.auth.setSession({ access_token: data.session!.access_token, refresh_token: data.session!.refresh_token });
  if (error) throw error;
  return client;
}

const plan = {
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
  equipment: ["bodyweight", "dumbbell"],
  dietType: "balanced",
  dietaryPreferences: ["no_preference"],
  timeZone: "America/New_York",
} satisfies OnboardingPlanInput;

const preferences: OnboardingInput = {
  displayName: "Riley",
  age: 41,
  unitSystem: "metric",
  heightCm: 178,
  weightKg: 86,
  primaryGoal: "general_health",
  experience: "beginner",
  daysPerWeek: 3,
  sessionMinutes: 45,
  equipment: ["bodyweight", "dumbbell"],
  preferredTypes: [],
  limitations: "",
  wellnessConsent: false,
  dietaryPreferences: ["no_preference"],
  sex: "female",
  dietType: "balanced",
};

async function settle<T>(run: () => Promise<T>): Promise<{ redirectedTo: string } | { result: T }> {
  try {
    return { result: await run() };
  } catch (err) {
    if (err instanceof Redirected) return { redirectedTo: err.to };
    throw err;
  }
}

describe.skipIf(!available)("onboarding when the profile read fails: an existing member's profile is never overwritten", () => {
  const svc = serviceClient();
  let existing: TestUser;
  let fresh: TestUser;
  let withGoals: TestUser;
  const COMPLETED = "2025-03-04T05:06:07+00:00";

  const profileOf = async (id: string) => (await svc.from("profiles").select("onboarding_completed_at, display_name, sex, height_cm, timezone, birth_year").eq("id", id).single()).data!;
  const answersOf = async (id: string) => (await svc.from("onboarding_answers").select("primary_goal, experience, days_per_week").eq("user_id", id).maybeSingle()).data;
  const programsOf = async (id: string) => (await svc.from("training_programs").select("id").eq("owner_id", id)).data ?? [];
  const weightsOf = async (id: string) => (await svc.from("weight_entries").select("recorded_on, weight_kg").eq("user_id", id)).data ?? [];

  beforeAll(async () => {
    [existing, fresh, withGoals] = await Promise.all([createTestUser("ob-readfail-existing", { onboarded: false }), createTestUser("ob-readfail-new", { onboarded: false }), createTestUser("ob-readfail-goals", { onboarded: false })]);
    await Promise.all([existing, fresh, withGoals].map((u) => recordSignupAcceptances(u.id)));
    // A member who finished onboarding and then set their own nutrition goals.
    const g = await svc.from("profiles").update({ onboarding_completed_at: COMPLETED, timezone: "UTC" }).eq("id", withGoals.id);
    expect(g.error).toBeNull();
    const ng = await svc.from("nutrition_goals").upsert({ user_id: withGoals.id, calories: 2345, protein_g: 171, carbs_g: 222, fat_g: 77, water_ml: 3100, is_estimate: false });
    expect(ng.error).toBeNull();
    // A member who finished onboarding long ago.
    const p = await svc.from("profiles").update({ onboarding_completed_at: COMPLETED, display_name: "Longtime", sex: "female", height_cm: 165, timezone: "UTC", birth_year: 1980 }).eq("id", existing.id);
    expect(p.error).toBeNull();
    const a = await svc.from("onboarding_answers").insert({ user_id: existing.id, primary_goal: "build_strength", experience: "advanced", days_per_week: 5, session_minutes: 60, equipment: ["barbell"], preferred_types: [], dietary_preferences: ["no_preference"], diet_type: "balanced" });
    expect(a.error).toBeNull();
  });
  afterAll(async () => Promise.all([existing, fresh, withGoals].map((u) => deleteTestUser(u))));
  beforeEach(() => {
    mode = "ok";
  });

  const untouched = async () => {
    expect(await profileOf(existing.id)).toEqual({ onboarding_completed_at: COMPLETED, display_name: "Longtime", sex: "female", height_cm: 165, timezone: "UTC", birth_year: 1980 });
    expect(await answersOf(existing.id)).toEqual({ primary_goal: "build_strength", experience: "advanced", days_per_week: 5 });
    expect(await programsOf(existing.id)).toEqual([]);
    expect(await weightsOf(existing.id)).toEqual([]);
  };

  for (const failure of ["500", "deadline"] as const) {
    it(`"Build my plan" with the profile read failing (${failure}): nothing is saved, the member is told to try again`, async () => {
      const { completeOnboardingAction } = await import("@/server/actions/onboarding");
      current = await faultyClientFor(existing);
      mode = failure;
      const out = await settle(() => completeOnboardingAction(plan));
      // Before: the profile, answers and weight were overwritten, a new program built, and the member sent to /plan?new=1.
      expect(out).toMatchObject({ result: { ok: false, message: expect.stringMatching(/couldn't load your account/i) } });
      mode = "ok";
      await untouched();
      // The one-at-a-time slot is free again, so trying again isn't blocked for two minutes.
      expect((await svc.from("onboarding_drafts").select("completing_at").eq("user_id", existing.id).maybeSingle()).data?.completing_at ?? null).toBeNull();
    });
  }

  it("a read that wrongly says onboarding isn't finished still can't overwrite: the write itself only matches an unfinished account", async () => {
    const { completeOnboardingAction } = await import("@/server/actions/onboarding");
    current = await faultyClientFor(existing);
    mode = "stale";
    const out = await settle(() => completeOnboardingAction(plan));
    expect(out).toEqual({ redirectedTo: "/plan" });
    mode = "ok";
    await untouched();
  });

  it("saving training preferences with the profile read failing: nothing saved, no program rebuilt, completion date kept", async () => {
    const { saveOnboardingAction } = await import("@/server/actions/onboarding");
    current = await faultyClientFor(existing);
    mode = "500";
    const out = await settle(() => saveOnboardingAction(preferences));
    // Before: read as a first-time save, so the program was rebuilt, the completion date reset and the member welcomed.
    expect(out).toMatchObject({ result: { ok: false, message: expect.stringMatching(/couldn't load your account/i) } });
    mode = "ok";
    await untouched();
  });

  it("a first-time save whose read was stale (finished meanwhile elsewhere): nothing saved, nothing rebuilt, sent Home", async () => {
    const { saveOnboardingAction } = await import("@/server/actions/onboarding");
    current = await faultyClientFor(existing);
    mode = "stale";
    const out = await settle(() => saveOnboardingAction(preferences));
    // Before: the profile was overwritten, a program built and the member welcomed again (/home?welcome=1).
    expect(out).toEqual({ redirectedTo: "/home" });
    mode = "ok";
    await untouched();
  });

  it("saving training preferences with the goals read failing: the member's own goals are not replaced by an estimate", async () => {
    const { saveOnboardingAction } = await import("@/server/actions/onboarding");
    current = await faultyClientFor(withGoals);
    mode = "goals500";
    const out = await settle(() => saveOnboardingAction(preferences));
    expect(out).toMatchObject({ result: { ok: false } });
    mode = "ok";
    expect((await svc.from("nutrition_goals").select("calories, protein_g, carbs_g, fat_g, water_ml, is_estimate").eq("user_id", withGoals.id).single()).data).toEqual({
      calories: 2345,
      protein_g: 171,
      carbs_g: 222,
      fat_g: 77,
      water_ml: 3100,
      is_estimate: false,
    });
  });

  it("saving unfinished answers with the profile read failing keeps nothing (the tab keeps its own copy)", async () => {
    const { saveOnboardingDraftAction } = await import("@/server/actions/onboarding");
    current = await faultyClientFor(existing);
    const before = (await svc.from("onboarding_drafts").select("answers").eq("user_id", existing.id).maybeSingle()).data;
    mode = "deadline";
    const out = await saveOnboardingDraftAction({ step: 2, name: "Someone else" });
    expect(out.ok).toBe(false);
    mode = "ok";
    expect((await svc.from("onboarding_drafts").select("answers").eq("user_id", existing.id).maybeSingle()).data).toEqual(before);
  });

  it("a new member, with every read answered, still finishes onboarding as before", async () => {
    const { completeOnboardingAction } = await import("@/server/actions/onboarding");
    current = await faultyClientFor(fresh);
    const out = await settle(() => completeOnboardingAction(plan));
    expect(out).toEqual({ redirectedTo: "/plan?new=1" });
    const p = await profileOf(fresh.id);
    expect(p.onboarding_completed_at).not.toBeNull();
    expect(p.display_name).toBe("Jordan");
    expect(p.timezone).toBe("America/New_York");
    expect((await programsOf(fresh.id)).length).toBe(1);
    expect(await answersOf(fresh.id)).toMatchObject({ primary_goal: "build_muscle", days_per_week: 4 });
  });
});
