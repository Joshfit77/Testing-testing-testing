import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestUser, deleteTestUser, grantPlan, serviceClient, stackAvailable, type TestUser } from "./helpers";

const available = await stackAvailable();

/**
 * A member with nothing on file (Phase 5, QC-3): everything the coach is given must say so plainly, never fill a gap
 * with a figure, and keep "none" apart from "not shared". Two fresh members, both with AI consent; one also shares
 * optional wellness data. Every read tool that returns the member's own data is called as the coach calls it.
 */
describe.skipIf(!available)("coach with nothing on file", async () => {
  const { executeCoachTool } = await import("@/server/coach/tools");
  const { loadAthleteSnapshot } = await import("@/server/coach/snapshot");
  const { formatAthleteContext } = await import("@/lib/coach/context");
  const { WELLNESS_CONTEXT_OFF_LINE, WELLNESS_SHARING_OFF_NOTE } = await import("@/lib/domain/health-ai-sharing");

  let shared: TestUser;
  let unshared: TestUser;

  beforeAll(async () => {
    [shared, unshared] = await Promise.all([createTestUser("nothing-shared", { onboarded: false }), createTestUser("nothing-unshared", { onboarded: false })]);
    await Promise.all([grantPlan(shared, "pro"), grantPlan(unshared, "pro")]);
    const now = new Date().toISOString();
    const admin = serviceClient();
    const results = await Promise.all([
      admin.from("profiles").update({ ai_data_consent_at: now, wellness_consent_at: now }).eq("id", shared.id),
      admin.from("profiles").update({ ai_data_consent_at: now, wellness_consent_at: null }).eq("id", unshared.id),
    ]);
    for (const r of results) expect(r.error).toBeNull();
  });

  afterAll(async () => {
    await Promise.all([deleteTestUser(shared), deleteTestUser(unshared)]);
  });

  const snapshotOf = (u: TestUser) => loadAthleteSnapshot(u.client, u.id);
  const call = async (u: TestUser, name: string, input: Record<string, unknown>) => {
    const out = await executeCoachTool({ supabase: u.client, userId: u.id, timeZone: "UTC", snapshot: await snapshotOf(u), proposal: null }, name, input);
    return { isError: out.isError, out: JSON.parse(out.content) };
  };
  const both = () => [
    { u: shared, wellness: true },
    { u: unshared, wellness: false },
  ];

  it("the athlete context names each missing piece and gives no figures", async () => {
    for (const { u, wellness } of both()) {
      const text = formatAthleteContext(await snapshotOf(u));
      for (const line of [
        "Profile: not on file: age, sex, height; no bodyweight logged in the last 90 days.",
        "Goal: not set, experience not set.",
        "Equipment: not answered (ask; until they say, suggest only bodyweight exercises).",
        "Today's food: nothing logged yet.",
        "Active program: none.",
        "Consistency: 0 sessions in the last 28 days; 0-week streak, 0-day streak; last session never.",
        "Workouts: none logged yet.",
        "Supplement stack: none.",
      ]) {
        expect(text.split("\n")).toContain(line);
      }
      // Limitation notes are wellness data: "none noted" only when they're shared; otherwise the off line names them.
      if (wellness) {
        expect(text.split("\n")).toContain("Self-reported limitations: none noted.");
        expect(text).not.toContain(WELLNESS_CONTEXT_OFF_LINE);
      } else {
        expect(text).not.toContain("Self-reported limitations");
        expect(text.split("\n")).toContain(WELLNESS_CONTEXT_OFF_LINE);
        expect(WELLNESS_CONTEXT_OFF_LINE).toMatch(/notes on injuries or physical limitations aren't included\. Don't guess them;/);
      }
      for (const label of ["Best e1RMs:", "Bodyweight trend:", "Bodyweight:", "Calorie budget (app estimate):", "Last 7 days food:", "Latest readiness check-in:", "Steps:", "Schedule:", "Challenge:"]) {
        expect(text).not.toContain(label);
      }
      // The only numbers are the windows and the zero counts: no figure stands in for missing data.
      const numbers = text.replace(/^Today: \d{4}-\d\d-\d\d\./m, "").match(/\d+(\.\d+)?/g) ?? [];
      expect(new Set(numbers)).toEqual(new Set(["0", "28", "90"]));
    }
  });

  it("the workout, lift and program tools report none, with no numbers made up", async () => {
    for (const { u, wellness } of both()) {
      const recent = await call(u, "get_recent_workouts", { days: 30, limit: 10 });
      expect(recent.isError).toBe(false);
      expect(recent.out).toMatchObject({ count: 0, workouts: [] });

      const history = await call(u, "get_exercise_history", { exercise: "bench-press", sessions: 10 });
      expect(history.out).toMatchObject({ slug: "bench-press", sessions_found: 0, sessions: [], trend: null, records: [] });

      const lift = await call(u, "analyze_lift_progress", { exercise: "bench-press", weeks: null });
      expect(lift.out).toMatchObject({ sessions_in_window: 0, sessions_total: 0, weekly: [], e1rm: null, gap_weeks: [] });
      expect(lift.out.records).toEqual({ best_e1rm: null, best_e1rm_date: null, sessions_since_e1rm_pr: null, days_since_e1rm_pr: null, heaviest_set: null, heaviest_set_date: null, sessions_since_weight_pr: null });
      expect(lift.out.findings).toEqual([{ id: "insufficient_data", evidence: "0 sessions with Barbell Bench Press in the last 12 weeks; at least 4 are needed before judging a trend." }]);
      expect(lift.out.missing).toContain("fewer than 4 Barbell Bench Press sessions in the last 12 weeks");
      expect(lift.out.missing).toContain(wellness ? "no sleep logged in this window" : "no sleep data (sleep logging isn't switched on)");
      expect(lift.out.wellness_data).toBe(wellness ? undefined : WELLNESS_SHARING_OFF_NOTE);

      const week = await call(u, "get_program_week", { week: null });
      expect(week.out).toEqual({ active_program: null, note: "The athlete has no active program." });

      const recs = await call(u, "get_program_recommendations", {});
      expect(recs.out).toMatchObject({ active_training_program: null, active_habit_programs: [], training_programs: [] });
      expect(recs.out.note).toBe("No onboarding answers on file, so training programs are not ranked. Ask about goal, experience, days per week and equipment before recommending one.");

      // The review: no per-muscle verdicts from no data, and sleep "not shared" kept apart from "none logged".
      const review = await call(u, "get_training_review", {});
      expect(review.out.consistency).toMatchObject({ sessionsLast28: 0, lastSession: null, sessionsInWindow: 0 });
      expect(review.out).toMatchObject({ weekly_sets_by_region: [], lifts: [], app_recommendations: [], weeks_since_lighter_week: null });
      expect(review.out.data_gaps).toContain("No workouts logged in the last 8 weeks, so there is no recent training to review.");
      expect(review.out.data_gaps.join(" ")).not.toMatch(/Only 0/);
      expect(review.out.data_gaps).toContain(
        wellness ? "No sleep logged in the last two weeks, so sleep isn't part of this review." : "Sleep isn't part of this review: sleep logging (optional wellness data) isn't switched on.",
      );
      expect(review.out.wellness_data).toBe(wellness ? undefined : WELLNESS_SHARING_OFF_NOTE);
    }
  });

  it("the food, running, sleep and recovery tools treat what isn't logged as unknown", async () => {
    for (const { u, wellness } of both()) {
      const food = await call(u, "get_nutrition_summary", { days: 7 });
      expect(food.out).toMatchObject({ per_day: [], today_items: [], targets: null, calorie_budget: null, diet_type: null });
      expect(food.out.range.days_logged).toBe(0);
      expect(food.out.averages.fully_logged_days).toEqual({ days: 0, calories: null, protein_g: null });
      expect(food.out.averages.rule).toContain("days without entries are unknown, not zero");

      const nutrition = await call(u, "analyze_nutrition", { days: null });
      expect(nutrition.out).toMatchObject({ intake_on_fully_logged_days: null, partly_logged_days: null, versus_targets: null, protein_per_kg: null, weight_trend: null });
      expect(nutrition.out.logging).toMatchObject({ days_with_entries: 0, fully_logged_days: 0, partly_logged_days: 0, days_without_entries: 14, per_day: [] });
      expect(nutrition.out.findings.map((f: { code: string }) => f.code)).toEqual(["insufficient_logging"]);
      expect(nutrition.out.missing).toEqual(["food log (no entries in the window)", "nutrition targets (none saved)", "bodyweight (no weigh-ins)", "water (no entries in the window)"]);

      const budget = await call(u, "calculate", { operation: "calorie_budget", weight: null, reps: null, percent: null, unit: null, bar_weight: null, weekly_change_kg: null, activity: null });
      expect(budget.isError).toBe(false);
      expect(budget.out).toEqual({ note: "Missing age, height, bodyweight or activity level in the profile; the budget can't be calculated." });

      const runs = await call(u, "get_running_summary", { weeks: null });
      expect(runs.out).toMatchObject({ runs_in_window: 0, average_pace: null, longest_run: null, pace_trend: null, perceived_effort: null, days_since_last_run: null, recent_runs: [] });
      expect(runs.out.flags.map((f: { id: string }) => f.id)).toEqual(["insufficient_data"]);
      expect(runs.out.missing).toEqual(["no runs recorded in the last 8 weeks"]);

      const sleep = await call(u, "get_sleep_summary", { days: 14 });
      if (wellness) {
        expect(sleep.out).toEqual({ available: true, nights_logged: 0, goal: "8h", note: "No nights logged in the last 14 days. Say so plainly and suggest the sleep timer or entering a night by hand; don't estimate their sleep." });
      } else {
        expect(sleep.out.available).toBe(false);
        expect(sleep.out.note).toMatch(/^The athlete hasn't allowed sleep logging \(optional wellness information\), so there is no sleep data\. Don't guess;/);
      }

      const recovery = await call(u, "get_recovery_summary", { days: null });
      expect(recovery.out).toMatchObject({ not_a_diagnosis: true, checkins: null, observations: [] });
      expect(recovery.out.training_load).toMatchObject({ sessions: 0, acute_chronic: null });
      expect(recovery.out.missing).toContain("no workouts logged in the last 14 days");
      expect(recovery.out.missing).toContain(wellness ? "no sleep logged in the last 14 days" : "no sleep data (sleep logging isn't switched on)");
      if (wellness) expect(recovery.out.sleep).toMatchObject({ available: true, nights: 0, avg_asleep_hours: null });
      else expect(recovery.out.sleep).toEqual({ available: false, note: "Sleep logging isn't switched on (optional wellness data)." });
      expect(recovery.out.wellness_data).toBe(wellness ? undefined : WELLNESS_SHARING_OFF_NOTE);

      // Coaching memory is off for a new member: an error that says so, not an empty "nothing was said".
      const memory = await call(u, "recall_conversations", { query: null });
      expect(memory.isError).toBe(true);
      expect(memory.out.error).toMatch(/^Coaching memory is off, so earlier conversations aren't available\./);
    }
  });
});
