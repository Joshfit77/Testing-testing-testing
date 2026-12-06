import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestUser, deleteTestUser, grantPlan, serviceClient, stackAvailable, type TestUser } from "./helpers";

const available = await stackAvailable();

/**
 * The app's one equipment rule (src/lib/domain/equipment-rule.ts) in the coach's exercise tools, against the real
 * database (Phase 5, QC-3). A member who saved a barbell and dumbbells, with no squat rack or bench, isn't offered a
 * back squat or a bench press, is told exactly what those need, and can't be proposed a swap their equipment doesn't
 * allow. A member who hasn't said what they have isn't judged at all.
 */
describe.skipIf(!available)("coach exercise tools follow the equipment rule", async () => {
  const { executeCoachTool } = await import("@/server/coach/tools");
  const { loadAthleteSnapshot } = await import("@/server/coach/snapshot");
  const { activateProgram } = await import("@/server/services/programs");

  let member: TestUser;
  let newcomer: TestUser;

  beforeAll(async () => {
    [member, newcomer] = await Promise.all([createTestUser("equipment-member"), createTestUser("equipment-newcomer")]);
    await Promise.all([grantPlan(member, "pro"), grantPlan(newcomer, "pro")]);
    const admin = serviceClient();
    const answers = { user_id: member.id, primary_goal: "build_strength", experience: "intermediate", days_per_week: 3, session_minutes: 45, equipment: ["barbell", "dumbbell"] };
    expect((await admin.from("onboarding_answers").upsert(answers)).error).toBeNull();
    // The novice barbell program: its first week has the back squat and the bench press.
    const { data: prog, error } = await admin.from("training_programs").select("id").eq("slug", "barbell-strength-foundations").single();
    expect(error).toBeNull();
    for (const u of [member, newcomer]) await activateProgram(u.client, u.id, prog!.id as string);
  });

  afterAll(async () => {
    await Promise.all([deleteTestUser(member), deleteTestUser(newcomer)]);
  });

  const run = async (u: TestUser, tool: string, input: unknown) =>
    executeCoachTool({ supabase: u.client, userId: u.id, timeZone: "UTC", snapshot: await loadAthleteSnapshot(u.client, u.id), proposal: null }, tool, input);

  it("search_exercises offers only what the equipment allows", async () => {
    const slugs = async (query: string, equipment: string[]) => {
      const out = await run(member, "search_exercises", { query, equipment, limit: 15 });
      expect(out.isError, out.content).toBe(false);
      return (JSON.parse(out.content).results as { slug: string }[]).map((r) => r.slug);
    };
    // A barbell without a rack: no back or front squat; a goblet squat with the dumbbells.
    expect(await slugs("back squat", ["barbell", "dumbbell"])).not.toContain("back-squat");
    expect(await slugs("front squat", ["barbell", "dumbbell"])).not.toContain("front-squat");
    expect(await slugs("goblet squat", ["barbell", "dumbbell"])).toContain("goblet-squat");
    expect(await slugs("back squat", ["barbell", "dumbbell", "rack"])).toContain("back-squat");
    // Dumbbells without a bench: no dumbbell bench press; with the bench, yes.
    expect(await slugs("dumbbell bench press", ["barbell", "dumbbell"])).not.toContain("dumbbell-bench-press");
    expect(await slugs("dumbbell bench press", ["barbell", "dumbbell", "bench"])).toContain("dumbbell-bench-press");
    // An empty list is no filter.
    expect(await slugs("back squat", [])).toContain("back-squat");
  });

  it("get_exercise_details says what the member's equipment is missing and ranks only alternatives it allows", async () => {
    const details = async (u: TestUser, exercise: string) => {
      const out = await run(u, "get_exercise_details", { exercise });
      expect(out.isError, out.content).toBe(false);
      return JSON.parse(out.content) as { for_this_athlete: Record<string, unknown>; alternatives: { slug: string; why: string }[] };
    };
    const squat = await details(member, "back-squat");
    expect(squat.for_this_athlete).toMatchObject({ equipment_allows: false, equipment_missing: "a squat rack" });
    const alternatives = squat.alternatives.map((a) => a.slug);
    expect(alternatives).toContain("goblet-squat");
    expect(alternatives).not.toContain("front-squat");
    expect(squat.alternatives.find((a) => a.slug === "goblet-squat")!.why).toMatch(/; needs dumbbells or a kettlebell$/);
    expect((await details(member, "bench-press")).for_this_athlete).toMatchObject({ equipment_allows: false, equipment_missing: "a bench and a squat rack" });
    const goblet = await details(member, "goblet-squat");
    expect(goblet.for_this_athlete.equipment_allows).toBe(true);
    expect(goblet.for_this_athlete).not.toHaveProperty("equipment_missing");
    // Equipment never saved: nothing judged, every listed alternative considered.
    const unknown = await details(newcomer, "back-squat");
    expect(unknown.for_this_athlete.equipment_allows).toBeNull();
    expect(unknown.for_this_athlete).not.toHaveProperty("equipment_missing");
    expect(unknown.alternatives.map((a) => a.slug)).toContain("front-squat");
  });

  it("propose_exercise_swap refuses a replacement the saved equipment doesn't allow, and says what's missing", async () => {
    const swap = (u: TestUser, from: string, to: string) =>
      run(u, "propose_exercise_swap", { from_exercise_slug: from, to_exercise_slug: to, scope: "next_workout", reason: "Fits the equipment you have." });
    const bench = await swap(member, "bench-press", "dumbbell-bench-press");
    expect(bench.isError).toBe(true);
    expect(bench.proposal).toBeUndefined();
    // Tool errors reach the model as {"error": "..."}.
    const error = (out: { content: string }) => (JSON.parse(out.content) as { error: string }).error;
    expect(error(bench)).toMatch(/^Dumbbell Bench Press needs a bench, which the athlete's saved equipment doesn't include\. /);
    const front = await swap(member, "back-squat", "front-squat");
    expect(front.isError).toBe(true);
    expect(error(front)).toMatch(/^Barbell Front Squat needs a squat rack, which/);
    const goblet = await swap(member, "back-squat", "goblet-squat");
    expect(goblet.isError, goblet.content).toBe(false);
    expect(goblet.proposal).toMatchObject({ kind: "exercise_swap", from: { slug: "back-squat" }, to: { slug: "goblet-squat" } });
    // Equipment never saved: the swap is offered (the member confirms it on the card).
    const open = await swap(newcomer, "bench-press", "dumbbell-bench-press");
    expect(open.isError, open.content).toBe(false);
    expect(open.proposal).toMatchObject({ kind: "exercise_swap", to: { slug: "dumbbell-bench-press" } });
  });
});
