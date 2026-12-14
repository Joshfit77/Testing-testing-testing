import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { OnboardingInput } from "@/lib/validation/schemas";
import { createTestUser, deleteTestUser, recordSignupAcceptances, serviceClient, stackAvailable, type TestUser } from "./helpers";

/**
 * Rebuilding the starter program from Training preferences saves a whole new private program, so it shares the
 * hourly limit the schedule change already has (10 an hour, one counter for both ways in). The real server action
 * runs with the member's own session against the local database; cookies, revalidation and the redirect are stubbed.
 */
let current: SupabaseClient;
vi.mock("@/lib/supabase/server", async (original) => ({ ...(await original<typeof import("@/lib/supabase/server")>()), getServerSupabase: async () => current }));
vi.mock("next/headers", () => ({ cookies: async () => ({ getAll: () => [], set: () => {} }), headers: async () => new Headers() }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  redirect: (to: string) => {
    throw new Error(`redirect:${to}`);
  },
}));

const available = await stackAvailable();
const { saveOnboardingAction } = await import("@/server/actions/onboarding");

const preferences = (over: Partial<OnboardingInput> = {}): OnboardingInput => ({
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
  sex: "male",
  dietType: "balanced",
  ...over,
});

async function save(input: OnboardingInput & { rebuildProgram?: boolean }) {
  try {
    return await saveOnboardingAction(input);
  } catch (err) {
    if (err instanceof Error && err.message.startsWith("redirect:")) return { ok: true as const };
    throw err;
  }
}

describe.skipIf(!available)("rebuilding the starter program from Training preferences is limited per hour", () => {
  const svc = serviceClient();
  let m: TestUser;

  const programCount = async () => {
    const { count, error } = await svc.from("training_programs").select("id", { count: "exact", head: true }).eq("owner_id", m.id);
    expect(error).toBeNull();
    return count ?? 0;
  };

  beforeAll(async () => {
    m = await createTestUser("onboard-limit", { onboarded: false });
    await recordSignupAcceptances(m.id);
    current = m.client;
    // The first save completes onboarding and builds the first starter program.
    const first = await save(preferences());
    expect(first, JSON.stringify(first)).toMatchObject({ ok: true });
  });
  afterAll(async () => deleteTestUser(m));

  it("refuses a rebuild once the shared hourly allowance is used, before saving anything", async () => {
    const before = await programCount();
    expect(before).toBeGreaterThan(0);
    // Use up the allowance the schedule change and this rebuild share (10 an hour).
    for (let i = 0; i < 10; i++) {
      const { error } = await svc.rpc("rate_limit_hit", { p_key: `schedule-rebuild:${m.id}`, p_limit: 1000, p_window_seconds: 3600 });
      expect(error).toBeNull();
    }
    const result = await save({ ...preferences({ daysPerWeek: 5 }), rebuildProgram: true });
    expect(result.ok).toBe(false);
    expect((result as { message?: string }).message).toMatch(/rebuilt your program several times/);
    expect(await programCount()).toBe(before);
    // A refusal leaves the saved answers as they were.
    const { data: answers } = await svc.from("onboarding_answers").select("days_per_week").eq("user_id", m.id).single();
    expect(answers!.days_per_week).toBe(3);
  });

  it("still saves preferences that don't rebuild the program", async () => {
    const before = await programCount();
    const result = await save(preferences({ sessionMinutes: 60 }));
    expect(result.ok).toBe(true);
    expect(await programCount()).toBe(before);
  });
});
