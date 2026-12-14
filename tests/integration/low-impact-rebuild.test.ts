import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { OnboardingInput } from "@/lib/validation/schemas";
import { suitsLowImpact } from "@/lib/domain/program-generator";
import { LOW_IMPACT_LEFT_OUT_NOTE, RUN_SLUGS, weeksRange } from "@/lib/domain/custom-programs";
import { createTestUser, deleteTestUser, grantPlan, recordSignupAcceptances, serviceClient, stackAvailable, type TestUser } from "./helpers";

/**
 * Phase 5, QC-3: low impact among the training styles reaches the starter program that Training preferences rebuilds
 * ("Rebuild my starter program") and that a schedule change rebuilds. Before, neither read training styles. The real
 * server actions run with the member's own session against the local database; cookies, revalidation and the redirect
 * are stubbed.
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
const { applyScheduleChangeAction } = await import("@/server/actions/plan-schedule");
const { buildCustomProgramAction } = await import("@/server/actions/custom-programs");

const preferences = (over: Partial<OnboardingInput> = {}): OnboardingInput => ({
  displayName: "Riley",
  age: 41,
  unitSystem: "imperial",
  heightCm: 178,
  weightKg: 86,
  primaryGoal: "combat_sports",
  experience: "intermediate",
  daysPerWeek: 4,
  sessionMinutes: 60,
  equipment: ["bodyweight", "barbell", "rack", "bench", "dumbbell", "kettlebell", "medicine_ball", "box", "trap_bar", "landmine", "pull_up_bar", "band", "cable", "bike", "rower"],
  preferredTypes: [],
  limitations: "",
  wellnessConsent: false,
  dietaryPreferences: ["no_preference"],
  sex: "male",
  dietType: "balanced",
  ...over,
});

/** Save the Training preferences form (the first save completes onboarding and ends in a redirect). */
async function save(input: OnboardingInput & { rebuildProgram?: boolean }) {
  try {
    return await saveOnboardingAction(input);
  } catch (err) {
    if (err instanceof Error && err.message.startsWith("redirect:")) return { ok: true };
    throw err;
  }
}

describe.skipIf(!available)("low impact reaches the rebuilt starter program", () => {
  const svc = serviceClient();
  let m: TestUser;

  /** The active program's description and every exercise in every week, as stored. */
  async function activePlan(userId: string) {
    const { data: up } = await svc.from("user_programs").select("program_id").eq("user_id", userId).eq("status", "active").single();
    const programId = up!.program_id as string;
    const { data: program } = await svc.from("training_programs").select("description, low_impact").eq("id", programId).single();
    const { data: weeks } = await svc.from("program_weeks").select("id").eq("program_id", programId);
    const { data: days } = await svc.from("program_days").select("id").in("week_id", (weeks ?? []).map((w) => w.id));
    const { data: rows, error } = await svc.from("program_exercises").select("exercise_id").in("day_id", (days ?? []).map((d) => d.id));
    expect(error).toBeNull();
    const { data: catalog } = await svc.from("exercises").select("id, slug, category, movement_pattern, low_impact").in("id", [...new Set((rows ?? []).map((r) => r.exercise_id as string))]);
    const byId = new Map((catalog ?? []).map((e) => [e.id as string, e as { slug: string; category: string; movement_pattern: string; low_impact: boolean }]));
    const exercises = (rows ?? []).map((r) => byId.get(r.exercise_id as string)!);
    const explosive = exercises.filter((e) => !suitsLowImpact({ slug: e.slug, category: e.category as never, pattern: e.movement_pattern as never, lowImpact: e.low_impact })).map((e) => e.slug);
    return { programId, description: program!.description as string, lowImpactMark: program!.low_impact as boolean, exercises, explosive, days: (days ?? []).length };
  }

  beforeAll(async () => {
    m = await createTestUser("low-impact", { onboarded: false });
    // What a sign-up through the app records; the database requires it to finish onboarding (migration 121).
    await recordSignupAcceptances(m.id);
    current = m.client;
  });
  afterAll(async () => deleteTestUser(m));

  it("without low impact, the combat sports starter program has jumps and throws (the control)", async () => {
    expect((await save(preferences())).ok).toBe(true);
    const plan = await activePlan(m.id);
    expect(plan.exercises.length).toBeGreaterThan(0);
    expect(plan.explosive.length).toBeGreaterThan(0);
    expect(plan.description).not.toContain("Low impact, as you asked");
  });

  it("choosing low impact and rebuilding from Training preferences leaves every explosive exercise out, and the plan says so", async () => {
    const before = await activePlan(m.id);
    expect((await save({ ...preferences({ preferredTypes: ["low_impact"] }), rebuildProgram: true })).ok).toBe(true);
    const plan = await activePlan(m.id);
    expect(plan.programId).not.toBe(before.programId);
    expect(plan.exercises.length).toBeGreaterThan(0);
    expect(plan.explosive).toEqual([]);
    expect(plan.description).toContain(LOW_IMPACT_LEFT_OUT_NOTE);
    expect(plan.lowImpactMark).toBe(false);
  });

  it("changing the schedule rebuilds it low impact too, from the saved answers", async () => {
    const before = await activePlan(m.id);
    expect((await applyScheduleChangeAction({ daysPerWeek: 3, sessionMinutes: 45 })).ok).toBe(true);
    const plan = await activePlan(m.id);
    expect(plan.programId).not.toBe(before.programId);
    expect(plan.explosive).toEqual([]);
    expect(plan.description).toContain("Low impact, as you asked");
  });

  it("athletic performance keeps its sprints and jumps with low impact chosen, and the plan says why", async () => {
    expect((await save({ ...preferences({ primaryGoal: "athletic_performance", preferredTypes: ["low_impact"] }), rebuildProgram: true })).ok).toBe(true);
    const plan = await activePlan(m.id);
    expect(plan.explosive.length).toBeGreaterThan(0);
    expect(plan.description).toContain("You asked for low impact, but speed training is built around sprints and jumps, so this plan keeps them.");
  });

  // Phase 5, QC-3 review (LI-4): the Pro builder never passed low impact. Its choice now reaches the stored plan.
  it("the Pro program builder builds low impact when the member keeps that choice, and as written when they turn it off", async () => {
    await grantPlan(m, "pro");
    const input = {
      type: "mma" as const, goal: "fight_shape", experience: "intermediate" as const, daysPerWeek: 3, sessionMinutes: 60,
      weeks: weeksRange("mma", "fight_shape").default, age: 41, heightCm: 178, weightKg: 86, lifts: {}, goalLifts: {},
      equipment: preferences().equipment,
    };
    const build = async (lowImpact: boolean) => {
      try {
        return await buildCustomProgramAction({ ...input, ...(lowImpact ? { lowImpact: true } : {}) }, true);
      } catch (err) {
        if (err instanceof Error && err.message.startsWith("redirect:")) return { ok: true };
        throw err;
      }
    };
    const before = await activePlan(m.id);
    expect((await build(true)).ok).toBe(true);
    const low = await activePlan(m.id);
    expect(low.programId).not.toBe(before.programId);
    expect(low.exercises.length).toBeGreaterThan(0);
    expect(low.explosive).toEqual([]);
    expect(low.exercises.map((e) => e.slug).filter((s) => RUN_SLUGS.has(s))).toEqual([]);
    expect(low.description).toContain(LOW_IMPACT_LEFT_OUT_NOTE);

    expect((await build(false)).ok).toBe(true);
    const plain = await activePlan(m.id);
    expect(plain.programId).not.toBe(low.programId);
    expect(plain.explosive.length).toBeGreaterThan(0);
    expect(plain.description).not.toContain("Low impact, as you asked");
  });
});
