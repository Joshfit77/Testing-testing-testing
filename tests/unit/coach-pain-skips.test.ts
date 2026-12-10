import { describe, expect, it } from "vitest";
import { EXERCISES } from "@/data/exercises";
import { prescribedExercises, programRecommendationsForCoach } from "@/lib/coach/program-recommendations";
import { executeCoachTool, type ToolContext } from "@/server/coach/tools";
import type { AthleteSnapshot } from "@/lib/coach/context";
import { athleteFixture, fakeSupabase } from "./fixtures/coach-fixtures";

/**
 * Phase 5, QC-3: an exercise the athlete skipped because of pain in a recent workout is pointed out wherever the coach
 * picks exercises or programs, as the exercise details and the plan check already did. It is pointed out, not hidden or
 * refused: the athlete may have recovered, and it stays their decision.
 */

const USER = "11111111-1111-1111-1111-111111111111";
const ctx = (supabase: ToolContext["supabase"], snapshot: AthleteSnapshot = athleteFixture()): ToolContext => ({ supabase, userId: USER, timeZone: "UTC", snapshot, proposal: null });

type Workout = AthleteSnapshot["workouts"][number];
const skipped = (slug: string, name: string, skipReason: "pain" | "equipment" | "time" | "other"): Workout => ({
  date: "2026-10-18",
  name: "Pull day",
  volumeKg: 0,
  exercises: [{ slug, name, skipped: true, skipReason, sets: [] }],
});
const withSkips = (...workouts: Workout[]) => athleteFixture({ workouts });

describe("search_exercises points out a recent pain skip", () => {
  const row = (slug: string, equipment: string[]) => ({
    id: `id-${slug}`,
    slug,
    name: slug,
    equipment,
    primary_muscles: ["lats"],
    secondary_muscles: [],
    movement_pattern: "horizontal_pull",
    category: "strength",
    difficulty: "beginner",
    form_cues: [],
    common_mistakes: [],
  });
  const rows = [row("barbell-row", ["barbell"]), row("dumbbell-row", ["dumbbell", "bench"]), row("seated-cable-row", ["cable"])];
  const tables = {
    exercises: { data: rows, error: null },
    exercise_alternatives: {
      data: [
        { exercise_id: "id-dumbbell-row", alternative_id: "id-barbell-row" },
        { exercise_id: "id-dumbbell-row", alternative_id: "id-seated-cable-row" },
      ],
      error: null,
    },
  };
  type Result = { slug: string; alternatives: string[]; skipped_for_pain_recently?: true };
  const search = async (snapshot: AthleteSnapshot) => {
    const { client } = fakeSupabase(tables);
    return JSON.parse((await executeCoachTool(ctx(client, snapshot), "search_exercises", { query: "row", equipment: [], limit: 10 })).content).results as Result[];
  };

  it("flags the exercise without hiding it or moving it, and leaves it out of other exercises' alternatives", async () => {
    // The fixture athlete skipped Barbell Row because of pain on 17 October.
    const flagged = await search(athleteFixture());
    const plain = await search(withSkips());
    expect(flagged.map((r) => r.slug)).toEqual(plain.map((r) => r.slug));
    expect(flagged.find((r) => r.slug === "barbell-row")).toMatchObject({ skipped_for_pain_recently: true });
    for (const r of flagged.filter((x) => x.slug !== "barbell-row")) expect(r).not.toHaveProperty("skipped_for_pain_recently");
    // The exercise details already leave it out of the alternatives they offer; the search now does the same.
    expect(flagged.find((r) => r.slug === "dumbbell-row")!.alternatives).toEqual(["seated-cable-row"]);
    expect(plain.find((r) => r.slug === "dumbbell-row")!.alternatives).toEqual(["barbell-row", "seated-cable-row"]);
    for (const r of plain) expect(r).not.toHaveProperty("skipped_for_pain_recently");
  });

  it("only a skip for pain counts", async () => {
    for (const reason of ["equipment", "time", "other"] as const) {
      const results = await search(withSkips(skipped("barbell-row", "Barbell Row", reason)));
      for (const r of results) expect(r, reason).not.toHaveProperty("skipped_for_pain_recently");
    }
  });
});

describe("propose_exercise_swap points out a replacement skipped for pain", () => {
  const programTables = {
    user_programs: {
      data: { id: "up1", current_week: 3, current_day: 2, program: { id: "p1", name: "Strength Builder", source: "starter", owner_id: USER, duration_weeks: 8, days_per_week: 3 } },
      error: null,
    },
    program_weeks: {
      data: {
        id: "w3",
        focus: "Volume",
        is_deload: false,
        program_days: [
          { id: "d2", day_number: 2, name: "Bench day", focus: "Upper", program_exercises: [{ id: "pe2", position: 0, sets: 4, reps: "5", duration_seconds: null, rest_seconds: 180, rpe: 8, intensity: null, exercise: { slug: "bench-press", name: "Bench Press" } }] },
        ],
      },
      error: null,
    },
    exercises: (calls: [string, unknown[]][]) => {
      const slugEq = calls.find(([m, a]) => m === "eq" && a[0] === "slug");
      return slugEq?.[1][1] === "dumbbell-bench-press" ? { data: { slug: "dumbbell-bench-press", name: "Dumbbell Bench Press", equipment: ["dumbbell", "bench"] }, error: null } : { data: null, error: null };
    },
  };
  const input = { from_exercise_slug: "bench-press", to_exercise_slug: "dumbbell-bench-press", scope: "rest_of_program", reason: "Easier on the shoulder." } as const;

  it("still shows the card, with a warning on it, and tells the coach to say so", async () => {
    const { client } = fakeSupabase(programTables);
    const out = await executeCoachTool(ctx(client, withSkips(skipped("dumbbell-bench-press", "Dumbbell Bench Press", "pain"))), "propose_exercise_swap", input);
    expect(out.isError).toBe(false);
    expect(out.proposal).toMatchObject({ kind: "exercise_swap", to: { slug: "dumbbell-bench-press" }, painSkipRecently: true });
    const body = JSON.parse(out.content);
    expect(body).toMatchObject({ status: "shown_to_athlete_for_confirmation", applied: false });
    expect(body.recent_pain_skip).toBe(
      "The athlete skipped Dumbbell Bench Press because of pain in a recent workout, and the card warns them. Say so in your reply: they should switch only if it no longer hurts. Only one change can be proposed per reply, so if another replacement would suit them better, name it in your reply instead.",
    );
  });

  it("says nothing when the replacement wasn't skipped for pain, including a swap away from one that was", async () => {
    const { client } = fakeSupabase(programTables);
    for (const snapshot of [withSkips(), withSkips(skipped("bench-press", "Bench Press", "pain")), withSkips(skipped("dumbbell-bench-press", "Dumbbell Bench Press", "time"))]) {
      const out = await executeCoachTool(ctx(client, snapshot), "propose_exercise_swap", input);
      expect(out.isError).toBe(false);
      expect(JSON.parse(out.content)).not.toHaveProperty("recent_pain_skip");
      expect(out.proposal).not.toHaveProperty("painSkipRecently");
    }
  });
});

describe("program suggestions point out exercises skipped for pain", () => {
  const ANSWERS = { primary_goal: "build_strength", experience: "beginner", days_per_week: 3, session_minutes: 60, equipment: ["barbell", "rack", "bench", "dumbbell"], preferred_types: ["strength"] } as const;
  const NAMES = new Map(EXERCISES.map((e) => [e.slug, e.name]));
  type Listed = { slug: string; prescribes_exercises_skipped_for_pain?: string[] };

  it("lists them on each program that prescribes them, without changing the ranking", () => {
    const base = { answers: ANSWERS as never, plan: "pro" as const, activeProgram: null, activeHabitPrograms: [] };
    const plain = programRecommendationsForCoach(base).training_programs as Listed[];
    const flagged = programRecommendationsForCoach({ ...base, painSkipped: ["back-squat", "barbell-row"] }).training_programs as Listed[];
    expect(flagged.map((p) => p.slug)).toEqual(plain.map((p) => p.slug));
    let prescribing = 0;
    for (const p of flagged) {
      const painful = prescribedExercises(p.slug).filter((e) => e.slug === "back-squat" || e.slug === "barbell-row").map((e) => NAMES.get(e.slug));
      if (painful.length) {
        prescribing++;
        expect(p.prescribes_exercises_skipped_for_pain, p.slug).toEqual(painful);
      } else expect(p, p.slug).not.toHaveProperty("prescribes_exercises_skipped_for_pain");
    }
    expect(prescribing).toBeGreaterThan(0);
    for (const p of plain) expect(p).not.toHaveProperty("prescribes_exercises_skipped_for_pain");
  });

  it("the tool reads the skips from the athlete's recent workouts", async () => {
    const { client } = fakeSupabase({ onboarding_answers: { data: ANSWERS, error: null }, user_entitlements: { data: { plan: "pro", valid_until: null }, error: null } });
    const body = JSON.parse((await executeCoachTool(ctx(client, withSkips(skipped("back-squat", "Back Squat", "pain"))), "get_program_recommendations", {})).content);
    const listed = body.training_programs as Listed[];
    const squatting = listed.filter((p) => prescribedExercises(p.slug).some((e) => e.slug === "back-squat"));
    expect(squatting.length).toBeGreaterThan(0);
    // Named as the catalog names it.
    for (const p of squatting) expect(p.prescribes_exercises_skipped_for_pain, p.slug).toEqual([NAMES.get("back-squat")]);
    const none = JSON.parse((await executeCoachTool(ctx(client, withSkips(skipped("back-squat", "Back Squat", "other"))), "get_program_recommendations", {})).content);
    for (const p of none.training_programs as Listed[]) expect(p).not.toHaveProperty("prescribes_exercises_skipped_for_pain");
  });
});
