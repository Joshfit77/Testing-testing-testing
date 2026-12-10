import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { formatAthleteContext } from "@/lib/coach/context";
import { addDays } from "@/lib/domain/dates";
import { doubtedSetIds, liftVerdict } from "@/lib/domain/lift-checks";
import { suspectLiftSets } from "@/lib/domain/record-checks";
import { estimateOneRepMax } from "@/lib/domain/strength";
import { displayWeight } from "@/lib/domain/units";
import { loadAthleteSnapshot } from "@/server/coach/snapshot";
import { executeCoachTool, type ToolContext } from "@/server/coach/tools";
import { loadReviewInput } from "@/server/services/adaptive-training";
import { memberLogDb, type LogSet, type LogWorkout } from "./fixtures/coach-log-db";
import { seededRandom } from "./fixtures/lift-verdicts";

/**
 * One verdict for a logged set, wherever the coach meets it.
 *
 * A set that is probably a typing mistake (225 in the kilogram field for a 102.5 kg bencher) used to be judged
 * separately by each place that showed it, each on the part of the log it happened to hold: the coach's context on
 * the 10 newest workouts, the training review on 8 weeks, the lift analysis on the whole log, and the history tools
 * and the target-load check not at all. One reply could then call the same set a top set, a record and a mistake.
 * These cases run the real loaders and the real tools against a member's log held in memory, and ask every one of
 * them about the same set.
 */

const TODAY = "2026-12-07";
const USER = "11111111-1111-1111-1111-111111111111";
const x5 = (weightKg: number, sets = 1) => Array.from({ length: sets }, () => ({ weightKg, reps: 5 }));

beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(`${TODAY}T12:00:00Z`));
});
afterAll(() => {
  vi.useRealTimers();
});

/** What the coach is given at the start of a turn, and its tools, for one member's log. */
async function coachTurn(log: LogWorkout[]) {
  const db = memberLogDb(log);
  const snapshot = await loadAthleteSnapshot(db.client, USER);
  const readsForContext = db.historyReads();
  const tool = async (name: string, input: unknown) => {
    const ctx: ToolContext = { supabase: db.client, userId: USER, timeZone: "UTC", snapshot, proposal: null };
    const out = await executeCoachTool(ctx, name, input);
    return { ...out, json: JSON.parse(out.content) };
  };
  return { db, snapshot, text: formatAthleteContext(snapshot), readsForContext, tool };
}

const line = (text: string, start: string) => text.split("\n").find((l) => l.startsWith(start)) ?? "";

// ---------------------------------------------------------------------------------------------------- the logs

/** Three workouts a week for 12 weeks (deadlift Monday, squat Wednesday, bench Friday); the newest squat is typed 225. */
function threeDaysAWeek(newestBench = 87.5): LogWorkout[] {
  const squat = [100, 100, 100, 102.5, 102.5, 102.5, 105, 105, 105, 107.5, 107.5, 225];
  const bench = [80, 80, 80, 82.5, 82.5, 82.5, 85, 85, 85, 87.5, 87.5, newestBench];
  const deadlift = [140, 140, 140, 142.5, 142.5, 142.5, 145, 145, 145, 147.5, 147.5, 147.5];
  return squat.flatMap((_, week) => {
    const monday = addDays("2026-11-30", -(11 - week) * 7);
    return [
      { date: monday, name: "Deadlift day", exercises: [{ slug: "deadlift", sets: x5(deadlift[week]!) }] },
      { date: addDays(monday, 2), name: "Squat day", exercises: [{ slug: "back-squat", sets: x5(squat[week]!) }] },
      { date: addDays(monday, 4), name: "Bench day", exercises: [{ slug: "bench-press", sets: x5(bench[week]!) }] },
    ];
  });
}

/** Squat once a week (Sundays), three sets of five, 225 typed on 2026-11-22; bench and deadlift on two other days. */
function squatOnceAWeek(): LogWorkout[] {
  const squat = [100, 102.5, 105, 107.5, 110, 225, 115, 117.5];
  const out: LogWorkout[] = squat.map((kg, i) => ({ date: addDays("2026-12-06", -(squat.length - 1 - i) * 7), name: "Squat day", exercises: [{ slug: "back-squat", sets: x5(kg, 3) }] }));
  for (let week = 0; week < 7; week++) {
    out.push({ date: addDays("2026-12-01", -week * 7), name: "Bench day", exercises: [{ slug: "bench-press", sets: x5(90 - week * 0.5, 3) }] });
    out.push({ date: addDays("2026-12-03", -week * 7), name: "Deadlift day", exercises: [{ slug: "deadlift", sets: x5(150 - week, 3) }] });
  }
  return out;
}

/** One lift, one set of five a week, the newest session today. */
const weeklyLift = (slug: string, loads: number[], end = TODAY, name = "Workout"): LogWorkout[] =>
  loads.map((kg, i) => ({ date: addDays(end, -(loads.length - 1 - i) * 7), name, exercises: [{ slug, sets: x5(kg) }] }));

// ---------------------------------------------------------------------------------------------------- the context

describe("the coach's context judges a set by the lift's own history, not by the 10 workouts it shows", () => {
  it("three workouts a week: the mistyped squat is named and is not the top set, the trend or the best", async () => {
    const { text, snapshot } = await coachTurn(threeDaysAWeek());
    // Only three of the ten workouts shown are squat sessions: too few for the check when it read the ten alone.
    expect(snapshot.workouts.filter((w) => w.exercises.some((e) => e.slug === "back-squat"))).toHaveLength(3);
    expect(text).toContain("- 2026-12-02 Squat day: Back Squat 1s (see possible logging mistakes)");
    expect(text).not.toContain("top 225 kg×5");
    expect(line(text, "Possible logging mistakes")).toContain("Back Squat 2026-12-02 225 kg×5 @8 [262.5 kg, against a best of 125.4 kg in their other sessions]");
    // 107.5 kg × 5 two weeks running is an estimated 125.4 kg both times.
    expect(line(text, "e1RM trends:")).toContain("Back Squat 125.4 kg→125.4 kg (+0% over 2 sessions)");
    expect(line(text, "Best e1RMs:")).not.toContain("262.5");
    expect(line(text, "Best e1RMs:")).toContain("Back Squat 125.4 kg (2026-11-18");
  });

  it("a lift trained once a week inside a three-day week", async () => {
    const { text, snapshot } = await coachTurn(squatOnceAWeek());
    expect(snapshot.workouts).toHaveLength(10);
    expect(snapshot.workouts.filter((w) => w.exercises.some((e) => e.slug === "back-squat"))).toHaveLength(4);
    expect(text).toContain("- 2026-11-22 Squat day: Back Squat 3s (see possible logging mistakes)");
    expect(text).not.toContain("top 225 kg×5");
    expect(line(text, "Possible logging mistakes")).toContain("Back Squat 2026-11-22 225 kg×5 @8 [262.5 kg, against a best of 137.1 kg in their other sessions]");
    // 110 kg × 5 (128.3 kg) to 117.5 kg × 5 (137.1 kg) over the three sessions that count; the newest is the best.
    expect(line(text, "e1RM trends:")).toContain("Back Squat 128.3 kg→137.1 kg (+6.8% over 3 sessions)");
    expect(line(text, "e1RM trends:")).not.toContain("Back Squat 128.3 kg→137.1 kg (+6.8% over 3 sessions, no new best");
  });

  it("the records line never gives the doubted set as the lift's best", async () => {
    // 100 to 112.5 kg × 5 over six sessions, with 225 kg × 5 on 2026-11-18: the stored record is the 262.5 kg estimate.
    const { text } = await coachTurn(weeklyLift("back-squat", [100, 102.5, 105, 107.5, 225, 110, 112.5], "2026-12-02", "Squat day"));
    expect(line(text, "Possible logging mistakes")).toContain("Back Squat 2026-11-18 225 kg×5 @8 [262.5 kg, against a best of 131.3 kg in their other sessions]");
    const records = line(text, "Best e1RMs:");
    expect(records).toContain("Back Squat 131.3 kg (2026-12-02");
    expect(records).not.toContain("Back Squat 262.5 kg");
    // One best for the lift, not a row for every time the record moved.
    expect(records.match(/Back Squat \d/g)).toHaveLength(1);
  });

  it("back at the usual load after two easy weeks: nothing is doubted, and no history had to be read", async () => {
    // 24 sessions at 100 kg × 5 every second day, seven easy sessions at 60 kg × 5, then 100 kg × 5 today.
    const heavy = Array.from({ length: 24 }, (_, i) => ({ date: addDays("2026-11-19", -(23 - i) * 2), name: "Squat day", exercises: [{ slug: "back-squat", sets: x5(100) }] }));
    const easy = ["2026-11-21", "2026-11-23", "2026-11-26", "2026-11-28", "2026-12-01", "2026-12-03", "2026-12-05"].map((date) => ({ date, name: "Easy squats", exercises: [{ slug: "back-squat", sets: x5(60) }] }));
    const { text, readsForContext } = await coachTurn([...heavy, ...easy, { date: TODAY, name: "Squat day", exercises: [{ slug: "back-squat", sets: x5(100) }] }]);
    expect(text).not.toContain("Possible logging mistakes");
    expect(text).toContain("- 2026-12-07 Squat day: Back Squat 1s top 100 kg×5 @8 [116.7 kg]");
    expect(text).toContain("- 2026-11-19 Squat day: Back Squat 1s top 100 kg×5 @8 [116.7 kg]");
    expect(line(text, "e1RM trends:")).toContain("Back Squat 116.7 kg→116.7 kg (+0% over 10 sessions");
    // Two of the ten sessions shown are at the same level, so no other session can make either a mistake.
    expect(readsForContext).toBe(0);
  });

  describe("back at the usual load after nine easy sessions: the ten workouts shown cannot clear it by themselves", () => {
    // 24 sessions at 100 kg × 5 until 2026-10-10, nine easy sessions at 60 kg × 5, then 100 kg × 5 today.
    const heavy = Array.from({ length: 24 }, (_, i) => ({ date: addDays("2026-10-10", -(23 - i) * 2), name: "Squat day", exercises: [{ slug: "back-squat", sets: x5(100) }] }));
    const easy = Array.from({ length: 9 }, (_, i) => ({ date: addDays("2026-12-05", -i * 2), name: "Easy squats", exercises: [{ slug: "back-squat", sets: x5(60) }] }));
    const squats = [...heavy, ...easy, { date: TODAY, name: "Squat day", exercises: [{ slug: "back-squat", sets: x5(100) }] }];
    /** Judged by themselves, the ten sessions shown call today's set a mistake: 116.7 kg against nine at 70 kg. */
    const judgedAlone = (snapshot: Awaited<ReturnType<typeof coachTurn>>["snapshot"]) =>
      suspectLiftSets(snapshot.workouts.map((w) => ({ date: w.date, sets: w.exercises[0]!.sets }))).map((x) => `${x.date} ${x.set.weightKg}×${x.set.reps}`);

    it("the workout that set the lift's record is looked at too, and it is at the same load: nothing is doubted", async () => {
      const { text, snapshot, readsForContext } = await coachTurn(squats);
      expect(judgedAlone(snapshot)).toEqual([`${TODAY} 100×5`]);
      expect(text).not.toContain("Possible logging mistakes");
      expect(text).toContain("- 2026-12-07 Squat day: Back Squat 1s top 100 kg×5 @8 [116.7 kg]");
      expect(line(text, "e1RM trends:")).toContain("Back Squat 70 kg→116.7 kg (+66.7% over 10 sessions)");
      expect(line(text, "Best e1RMs:")).toBe("Best e1RMs: Back Squat 116.7 kg (2026-08-25).");
      // The record's workout (the first 100 kg × 5, in August) and today's vouch for each other: no history is read.
      expect(readsForContext).toBe(0);
    });

    it("when the lift's record is not among the records listed, its history is read, and holds 24 sessions at that load", async () => {
      // Nine deadlift sessions from 150 to 170 kg × 5 in the summer hold all eight records the context lists.
      const deadlifts = weeklyLift("deadlift", [150, 152.5, 155, 157.5, 160, 162.5, 165, 167.5, 170], "2026-10-09", "Deadlift day");
      const { db, text, snapshot, readsForContext } = await coachTurn([...deadlifts, ...squats]);
      expect(snapshot.prs.map((r) => r.slug)).toEqual(Array.from({ length: 8 }, () => "deadlift"));
      expect(judgedAlone(snapshot)).toEqual([`${TODAY} 100×5`]);
      expect(readsForContext).toBe(1);
      expect(db.historyReads("back-squat")).toBe(1);
      expect(text).not.toContain("Possible logging mistakes");
      expect(text).toContain("- 2026-12-07 Squat day: Back Squat 1s top 100 kg×5 @8 [116.7 kg]");
      expect(line(text, "e1RM trends:")).toContain("Back Squat 70 kg→116.7 kg (+66.7% over 10 sessions)");
    });
  });

  it("a whole session typed in pounds is named once, with its ramp-up sets counted", async () => {
    // Eight weekly sessions ramping 60, 80, 110 kg × 5; on 2026-11-16 all three sets were typed in pounds.
    const ramp = (kgs: number[]): LogSet[] => kgs.map((weightKg) => ({ weightKg, reps: 5 }));
    const log = Array.from({ length: 8 }, (_, i) => ({ date: addDays(TODAY, -(7 - i) * 7), name: "Squat day", exercises: [{ slug: "back-squat", sets: ramp(i === 4 ? [135, 175, 245] : [60, 80, 110]) }] }));
    const { text, tool } = await coachTurn(log);
    // 245 kg × 5 is an estimated 285.8 kg; the real best is 110 kg × 5, 128.3 kg, so the 175 and 135 kg sets are above it too.
    expect(line(text, "Possible logging mistakes")).toContain("Back Squat 2026-11-16 245 kg×5 @8 and 2 more sets that day [285.8 kg, against a best of 128.3 kg in their other sessions]");
    expect(text).toContain("- 2026-11-16 Squat day: Back Squat 3s (see possible logging mistakes)");
    expect(line(text, "Best e1RMs:")).toBe("Best e1RMs: Back Squat 128.3 kg (2026-10-19, not counting the possible logging mistake named above).");
    const entry = { date: "2026-11-16", logged: "245 kg × 5", sets: 1, more_sets_left_out: 2, estimated_1rm: 285.8, best_of_other_sessions: 128.3 };
    const history = (await tool("get_exercise_history", { exercise: "back-squat", sessions: 8 })).json;
    expect(history.sessions.find((s: { date: string }) => s.date === "2026-11-16")).toMatchObject({ sets: ["135 kg×5 @8", "175 kg×5 @8", "245 kg×5 @8"], top_set: null, e1rm: null, possible_logging_error: entry });
    expect(history.possible_logging_errors).toEqual([entry]);
    expect((await tool("analyze_lift_progress", { exercise: "back-squat", weeks: 12 })).json.possible_logging_errors).toEqual([entry]);
    expect((await tool("get_training_review", {})).json.data_gaps.filter((g: string) => g.includes("mistyped"))).toEqual([
      "Back Squat on 2026-11-16 has 245 kg × 5 logged, and 2 more sets that day above your other sessions, an estimated 1-rep max of 285.8 kg against a best of 128.3 kg in your other sessions. In case they were mistyped they are left out of this review: open that workout to check them.",
    ]);
  });
});

// ---------------------------------------------------------------------------------------------------- the review

describe("the training review judges a set by the lift's own history, not by its eight weeks", () => {
  it("a return to the usual load after weeks away and an easy spell is not doubted", async () => {
    // The 24 sessions at 100 kg × 5 ended more than eight weeks ago, so the review's own window holds only easy ones.
    const heavy = Array.from({ length: 24 }, (_, i) => ({ date: addDays("2026-10-10", -(23 - i) * 2), exercises: [{ slug: "back-squat", sets: x5(100) }] }));
    const easy = ["2026-11-21", "2026-11-23", "2026-11-26", "2026-11-28", "2026-12-01", "2026-12-03", "2026-12-05"].map((date) => ({ date, exercises: [{ slug: "back-squat", sets: x5(60) }] }));
    const { tool } = await coachTurn([...heavy, ...easy, { date: TODAY, exercises: [{ slug: "back-squat", sets: x5(100) }] }]);
    const review = (await tool("get_training_review", {})).json;
    expect(review.data_gaps.filter((g: string) => g.includes("mistyped"))).toEqual([]);
    expect(review.lifts.find((l: { slug: string }) => l.slug === "back-squat")).toMatchObject({ e1rm_last: "116.7 kg", e1rm_best: "116.7 kg", sessions: 8 });
    const lift = (await tool("analyze_lift_progress", { exercise: "back-squat", weeks: 12 })).json;
    expect(lift.possible_logging_errors).toEqual([]);
  });

  it("a heavy triple at a load the member lifted a year ago is their newest session, not a possible typo", async () => {
    const lastYear = weeklyLift("back-squat", [160, 160, 160, 160, 160, 160], "2025-12-06");
    const { tool } = await coachTurn([...lastYear, ...weeklyLift("back-squat", [100, 100, 100, 100, 100, 100, 100], "2026-11-29"), { date: "2026-12-06", exercises: [{ slug: "back-squat", sets: [{ weightKg: 160, reps: 3 }] }] }]);
    const review = (await tool("get_training_review", {})).json;
    expect(review.data_gaps.filter((g: string) => g.includes("mistyped"))).toEqual([]);
    // 160 kg × 3 is an estimated 176 kg.
    expect(review.lifts.find((l: { slug: string }) => l.slug === "back-squat")).toMatchObject({ e1rm_last: "176 kg", e1rm_best: "176 kg", plateau: false });
    const lift = (await tool("analyze_lift_progress", { exercise: "back-squat", weeks: 12 })).json;
    expect(lift.possible_logging_errors).toEqual([]);
    expect(lift.e1rm.last_4_weeks_best).toBe(176);
  });
});

// ---------------------------------------------------------------------------------------------------- the tools

describe("the history tools mark a doubted session and say what they left out", () => {
  const ENTRY = { date: "2026-11-22", logged: "225 kg × 5", sets: 3, estimated_1rm: 262.5, best_of_other_sessions: 137.1 };

  it("get_exercise_history: the session is marked, and it is not the top set, the trend's best or an unmarked record", async () => {
    const { tool } = await coachTurn(squatOnceAWeek());
    const h = (await tool("get_exercise_history", { exercise: "back-squat", sessions: 8 })).json;
    const session = h.sessions.find((s: { date: string }) => s.date === "2026-11-22");
    // What was logged is still shown as logged.
    expect(session.sets).toEqual(["225 kg×5 @8", "225 kg×5 @8", "225 kg×5 @8"]);
    expect(session).toMatchObject({ top_set: null, e1rm: null, possible_logging_error: ENTRY });
    expect(h.sessions.filter((s: { possible_logging_error?: unknown }) => s.possible_logging_error)).toHaveLength(1);
    expect(h.trend).toMatchObject({ first_e1rm: 116.7, last_e1rm: 137.1, best_e1rm: 137.1 });
    expect(h.possible_logging_errors).toEqual([ENTRY]);
    // Every record the doubted sets hold is marked; the records the member set before it are not.
    const records = h.records as { type: string; value: number; possible_logging_error?: boolean }[];
    expect(records.filter((r) => r.type === "estimated_1rm" && r.value === 262.5)).toEqual([expect.objectContaining({ possible_logging_error: true })]);
    expect(records.filter((r) => r.type === "max_weight" && r.value === 225)).toEqual([expect.objectContaining({ possible_logging_error: true })]);
    expect(records.filter((r) => r.type === "estimated_1rm" && r.value === 128.3)).toEqual([expect.not.objectContaining({ possible_logging_error: true })]);
    expect(h.best_e1rm).toEqual({ value: 137.1, date: "2026-12-06" });
  });

  it("get_exercise_history names an entry it leaves out of the trend (bench, one set a week)", async () => {
    const { tool } = await coachTurn(weeklyLift("bench-press", [100, 100, 102.5, 102.5, 225, 102.5, 105, 105]));
    const h = (await tool("get_exercise_history", { exercise: "bench-press", sessions: 10 })).json;
    expect(h.trend).toMatchObject({ best_e1rm: 122.5, change_pct: 5 });
    expect(h.possible_logging_errors).toEqual([{ date: "2026-11-16", logged: "225 kg × 5", sets: 1, estimated_1rm: 262.5, best_of_other_sessions: 122.5 }]);
    expect(h.sessions.find((s: { date: string }) => s.date === "2026-11-16")).toMatchObject({ e1rm: null, possible_logging_error: { logged: "225 kg × 5" } });
    expect(h.best_e1rm).toEqual({ value: 122.5, date: "2026-11-30" });
  });

  it("get_recent_workouts: the exercise is marked and has no e1RM from the doubted sets", async () => {
    const { tool } = await coachTurn(squatOnceAWeek());
    const r = (await tool("get_recent_workouts", { days: 30, limit: 12 })).json;
    const squats = r.workouts.flatMap((w: { date: string; exercises: { slug: string }[] }) => w.exercises.filter((e) => e.slug === "back-squat").map((e) => ({ date: w.date, ...e })));
    expect(squats.find((e: { date: string }) => e.date === "2026-11-22")).toMatchObject({ sets: ["225 kg×5 @8", "225 kg×5 @8", "225 kg×5 @8"], e1rm: null, possible_logging_error: ENTRY });
    expect(squats.find((e: { date: string }) => e.date === "2026-12-06")).toEqual({ date: "2026-12-06", exercise: "Back Squat", slug: "back-squat", sets: ["117.5 kg×5 @8", "117.5 kg×5 @8", "117.5 kg×5 @8"], e1rm: 137.1 });
  });
});

describe("the target-load check measures from the sets that are not doubted", () => {
  it("bench at 107.5 kg with one session typed 225: the next step is accepted, a load near the mistake is refused", async () => {
    const log = weeklyLift("bench-press", [100, 100, 102.5, 102.5, 225, 105, 105, 107.5]);
    const propose = async (weight: number) => (await coachTurn(log)).tool("propose_target_load", { exercise_slug: "bench-press", weight, unit: "kg", reps: 5, reason: "All sets hit at 107.5 kg." });
    const next = await propose(110);
    expect(next.isError).toBe(false);
    expect(next.json).toMatchObject({ status: "shown_to_athlete_for_approval", based_on_recent_top_set: 107.5 });
    expect(next.proposal).toMatchObject({ kind: "training_change", summary: "Target for Bench Press: 110 kg × 5" });
    const wild = await propose(200);
    expect(wild.isError).toBe(true);
    expect(wild.json.error).toContain("far from their recent top set of 107.5 kg");
    expect(wild.content).not.toContain("225");
  });

  it("squat at 117.5 kg with one session typed 225: a sensible load is not refused, and the basis is the real top set", async () => {
    const propose = async (weight: number) => (await coachTurn(squatOnceAWeek())).tool("propose_target_load", { exercise_slug: "back-squat", weight, unit: "kg", reps: 5, reason: "Next step." });
    expect((await propose(105)).json).toMatchObject({ status: "shown_to_athlete_for_approval", based_on_recent_top_set: 117.5 });
    expect((await propose(120)).json).toMatchObject({ status: "shown_to_athlete_for_approval", based_on_recent_top_set: 117.5 });
  });

  it("an accepted target says which entry its basis leaves out", async () => {
    const { tool } = await coachTurn(squatOnceAWeek());
    const out = (await tool("propose_target_load", { exercise_slug: "back-squat", weight: 120, unit: "kg", reps: 5, reason: "Next step." })).json;
    expect(out.possible_logging_errors).toEqual([{ date: "2026-11-22", logged: "225 kg × 5", sets: 3, estimated_1rm: 262.5, best_of_other_sessions: 137.1 }]);
    expect(out.possible_logging_errors_note).toBe("Left out of the recent top set above in case they were mistyped.");
  });

  it("when the only recent session of the lift is the doubted one, there is no top set to measure from", async () => {
    // Bench at 100 kg × 5 weekly until 2026-09-27, nothing for nine weeks, then one session typed 225 on 2026-12-01.
    const log = [...weeklyLift("bench-press", [100, 100, 100, 100, 100, 100, 100, 100], "2026-09-27"), { date: "2026-12-01", exercises: [{ slug: "bench-press", sets: x5(225) }] }];
    const { tool } = await coachTurn(log);
    const out = await tool("propose_target_load", { exercise_slug: "bench-press", weight: 102.5, unit: "kg", reps: 5, reason: "Back to it." });
    expect(out.isError).toBe(true);
    expect(out.proposal).toBeUndefined();
    expect(out.json).toEqual({
      error: "Their only recent sets of this lift may be mistyped, so there is no recent top set to measure a target from. Ask them to check that entry first, or explain instead.",
      possible_logging_errors: [{ date: "2026-12-01", logged: "225 kg × 5", sets: 1, estimated_1rm: 262.5, best_of_other_sessions: 116.7 }],
    });
  });
});

// ---------------------------------------------------------------------------------------------------- one verdict

describe("the context, the review, the lift analysis, the history tool and the target-load check agree", () => {
  it.each([
    { name: "squat once a week, 225 typed on one day", log: squatOnceAWeek(), slug: "back-squat", lift: "Back Squat", date: "2026-11-22", sets: 3, usual: 137.1, bestOn: "2026-12-06", top: 117.5 },
    { name: "bench weekly, 225 typed on one day", log: weeklyLift("bench-press", [100, 100, 102.5, 102.5, 225, 105, 105, 107.5]), slug: "bench-press", lift: "Bench Press", date: "2026-11-16", sets: 1, usual: 125.4, bestOn: "2026-12-07", top: 107.5 },
  ])("$name: one doubted entry and one best e1RM everywhere", async ({ log, slug, lift, date, sets, usual, bestOn, top }) => {
    const { text, tool } = await coachTurn(log);
    const entry = { date, logged: "225 kg × 5", sets, estimated_1rm: 262.5, best_of_other_sessions: usual };

    // The context.
    expect(line(text, "Possible logging mistakes")).toContain(`${lift} ${date} 225 kg×5 @8 [262.5 kg, against a best of ${usual} kg in their other sessions]`);
    expect(line(text, "Best e1RMs:")).toContain(`${lift} ${usual} kg (${bestOn}`);
    // The training review.
    const review = (await tool("get_training_review", {})).json;
    expect(review.data_gaps.filter((g: string) => g.includes("mistyped"))).toEqual([
      `${lift} on ${date} has 225 kg × 5 logged, an estimated 1-rep max of 262.5 kg against a best of ${usual} kg in your other sessions. In case it was mistyped it is left out of this review: open that workout to check it.`,
    ]);
    expect(review.lifts.find((l: { slug: string }) => l.slug === slug)).toMatchObject({ e1rm_best: `${usual} kg`, plateau: false });
    // The lift analysis.
    const analysis = (await tool("analyze_lift_progress", { exercise: slug, weeks: 12 })).json;
    expect(analysis.possible_logging_errors).toEqual([entry]);
    expect(analysis.records).toMatchObject({ best_e1rm: usual, best_e1rm_date: bestOn });
    // The history tool.
    const history = (await tool("get_exercise_history", { exercise: slug, sessions: 12 })).json;
    expect(history.possible_logging_errors).toEqual([entry]);
    expect(history.trend.best_e1rm).toBe(usual);
    expect(history.best_e1rm).toEqual({ value: usual, date: bestOn });
    // The target-load check.
    const proposed = (await tool("propose_target_load", { exercise_slug: slug, weight: top + 2.5, unit: "kg", reps: 5, reason: "Next step." })).json;
    expect(proposed).toMatchObject({ status: "shown_to_athlete_for_approval", based_on_recent_top_set: top });
  });
});

// ---------------------------------------------------------------------------------------------------- the reads

describe("a lift's history is read only when the sessions on show cannot settle it", () => {
  it("only the lift with a set that stands alone is read", async () => {
    const { db, readsForContext } = await coachTurn(threeDaysAWeek());
    expect(readsForContext).toBe(1);
    expect(db.historyReads("back-squat")).toBe(1);
    expect(db.historyReads("bench-press")).toBe(0);
    expect(db.historyReads("deadlift")).toBe(0);
  });

  it("two lifts in need are read together, in one round", async () => {
    // The newest bench session is typed 190 as well: two lifts each have a session far above the rest on show.
    const { db, text, readsForContext } = await coachTurn(threeDaysAWeek(190));
    expect(readsForContext).toBe(2);
    expect(db.historyReads("back-squat")).toBe(1);
    expect(db.historyReads("bench-press")).toBe(1);
    expect(db.historyReads("deadlift")).toBe(0);
    // Both requests were waiting for their answers at the same moment: neither waited for the other.
    expect(db.historyReadsAtOnce()).toBe(2);
    // 190 kg × 5 is an estimated 221.7 kg; the best of the other bench sessions is 87.5 kg × 5, 102.1 kg.
    expect(line(text, "Possible logging mistakes")).toContain("Back Squat 2026-12-02 225 kg×5 @8 [262.5 kg, against a best of 125.4 kg in their other sessions]; Bench Press 2026-12-04 190 kg×5 @8 [221.7 kg, against a best of 102.1 kg in their other sessions]");
  });

  it("the tools use what the turn already found out, and read a history only when they report on one", async () => {
    const { db, readsForContext, tool } = await coachTurn(squatOnceAWeek());
    expect(readsForContext).toBe(1);
    await tool("get_recent_workouts", { days: 30, limit: 12 });
    await tool("get_training_review", {});
    await tool("propose_target_load", { exercise_slug: "back-squat", weight: 120, unit: "kg", reps: 5, reason: "Next step." });
    await tool("get_exercise_history", { exercise: "back-squat", sessions: 8 });
    expect(db.historyReads()).toBe(1);
    // The lift analysis reports on the whole history, so it reads it, as it did before these checks.
    await tool("analyze_lift_progress", { exercise: "back-squat", weeks: 12 });
    expect(db.historyReads("back-squat")).toBe(2);
    // The context did not need the bench history; the history tool reads it once to judge the sessions it lists.
    await tool("get_exercise_history", { exercise: "bench-press", sessions: 8 });
    expect(db.historyReads("bench-press")).toBe(1);
    expect(db.historyReads()).toBe(3);
  });
});

// ---------------------------------------------------------------------------------------------------- added load

describe("a lift whose logged load is only what was added to bodyweight is not judged anywhere", () => {
  // Seven weeks of dips with 20 kg added for 10 reps, then a single with 50 kg added today.
  const heavySingle = (slug: string): LogWorkout[] => [
    ...Array.from({ length: 7 }, (_, i) => ({ date: addDays(TODAY, -(7 - i) * 7), exercises: [{ slug, sets: [{ weightKg: 20, reps: 10 }] }] })),
    { date: TODAY, exercises: [{ slug, sets: [{ weightKg: 50, reps: 1 }] }] },
  ];

  it("a heavy single on weighted dips is the member's top set, and nothing is read to find that out", async () => {
    const { db, text, readsForContext, tool } = await coachTurn(heavySingle("dips"));
    expect(readsForContext).toBe(0);
    expect(text).not.toContain("Possible logging mistakes");
    expect(text).toContain("- 2026-12-07 Workout: Parallel Bar Dip 1s top 50 kg×1 @8 [50 kg]");
    const history = (await tool("get_exercise_history", { exercise: "dips", sessions: 8 })).json;
    expect(history.sessions[0]).toMatchObject({ date: TODAY, top_set: "50 kg×1 @8", e1rm: 50 });
    expect(history.possible_logging_errors).toBeUndefined();
    expect((await tool("analyze_lift_progress", { exercise: "dips", weeks: 12 })).json.possible_logging_errors).toEqual([]);
    expect((await tool("get_training_review", {})).json.data_gaps.filter((g: string) => g.includes("mistyped"))).toEqual([]);
    const recent = (await tool("get_recent_workouts", { days: 30, limit: 12 })).json;
    expect(recent.workouts[0].exercises[0]).toEqual({ exercise: "Parallel Bar Dip", slug: "dips", sets: ["50 kg×1 @8"], e1rm: 50 });
    expect(recent.note).toBeUndefined();
    const proposed = (await tool("propose_target_load", { exercise_slug: "dips", weight: 52.5, unit: "kg", reps: 1, reason: "Next step." })).json;
    expect(proposed).toMatchObject({ status: "shown_to_athlete_for_approval", based_on_recent_top_set: 50 });
    expect(proposed.possible_logging_errors).toBeUndefined();
    // The context's own check never asked for the history; only the tools that report on the lift's history read it.
    expect(db.historyReads("dips")).toBe(2);
  });

  it("the same sets on a barbell lift are doubted, so the case above is not passing by accident", async () => {
    const { text } = await coachTurn(heavySingle("bench-press"));
    // 20 kg × 10 is an estimated 26.7 kg.
    expect(line(text, "Possible logging mistakes")).toContain("Bench Press 2026-12-07 50 kg×1 @8 [50 kg, against a best of 26.7 kg in their other sessions]");
  });
});

// ---------------------------------------------------------------------------------------------------- generated logs

const LIFT_NAMES: Record<string, string> = { "Back Squat": "back-squat", "Bench Press": "bench-press", Deadlift: "deadlift", "Parallel Bar Dip": "dips" };
const USUAL_KG: Record<string, number> = { "back-squat": 100, "bench-press": 70, deadlift: 140, dips: 20 };

/**
 * A member's log over one to five months: up to four lifts, one workout a day at most, loads that creep up, easy
 * days, and at some rate a session typed in pounds (every set 2.2 times too high), sometimes two of them.
 */
function generatedMemberLog(rand: () => number): LogWorkout[] {
  const pick = <T>(xs: readonly T[]) => xs[Math.floor(rand() * xs.length)]!;
  const lifts = Object.keys(USUAL_KG).filter(() => rand() < 0.8);
  const strength = 0.5 + rand();
  const days = 20 + Math.floor(rand() * 130);
  const everyDays = pick([1, 2, 3]);
  const mistakeRate = pick([0, 0.05, 0.15]);
  const log: LogWorkout[] = [];
  for (let ago = days; ago >= 0; ago -= everyDays) {
    const todays = lifts.filter(() => rand() < 0.45);
    if (!todays.length) continue;
    log.push({
      date: addDays(TODAY, -ago),
      exercises: todays.map((slug) => {
        const factor = strength * (1 + ((days - ago) / days) * 0.15) * (rand() < 0.2 ? 0.6 : 1) * (rand() < mistakeRate ? 2.2 : 1);
        const reps = pick([1, 3, 5, 5, 8, 10, 15]);
        const forReps = reps <= 1 ? 1.25 : reps >= 10 ? 0.75 : 1;
        const top = Math.max(2.5, Math.round((USUAL_KG[slug]! * factor * forReps) / 2.5) * 2.5);
        const count = 1 + Math.floor(rand() * 3);
        // A ramp: each earlier set a step lighter than the next.
        return { slug, sets: Array.from({ length: count }, (_, j) => ({ weightKg: Math.max(2.5, Math.round((top * (1 - 0.15 * (count - 1 - j))) / 2.5) * 2.5), reps })) };
      }),
    });
  }
  return log;
}

describe("over generated member logs, every place gives the verdict the lift's whole history gives", () => {
  it("the context, its records line, get_recent_workouts and the review's input", async () => {
    const rand = seededRandom(1207);
    const wrong: string[] = [];
    const seen = { logs: 0, doubtedOnShow: 0, soundOnShow: 0, bestsReplaced: 0, liftsOnShow: 0, historiesRead: 0, marked: 0 };
    const kg = (x: number) => displayWeight(x, "metric");
    for (let n = 0; n < 150; n++) {
      const { db, snapshot, text, readsForContext, tool } = await coachTurn(generatedMemberLog(rand));
      seen.logs++;
      // The verdict for each lift from everything the member ever logged with it.
      const verdicts = new Map(db.slugs().map((slug) => [slug, liftVerdict(slug, db.liftSessions(slug), { today: TODAY, addedLoad: slug === "dips" })]));
      const doubted = new Set([...verdicts.values()].flatMap((v) => v.doubted.flatMap((d) => d.setIds)));
      const soundE1rm = (sets: { id: string; weightKg: number | null; reps: number | null }[]) => {
        const all = sets.filter((x) => !doubted.has(x.id)).map((x) => estimateOneRepMax(x.weightKg ?? 0, x.reps ?? 0) ?? 0);
        return Math.max(0, ...all) || null;
      };

      // 1. The context: each set of the workouts it shows is left out exactly when the whole history doubts it.
      const left = doubtedSetIds(snapshot.liftChecks);
      for (const wo of snapshot.workouts) {
        for (const e of wo.exercises) {
          for (const x of e.sets) {
            if (doubted.has(x.id!)) seen.doubtedOnShow++;
            else seen.soundOnShow++;
            if (left.has(x.id!) !== doubted.has(x.id!)) wrong.push(`log ${n}: context, ${e.slug} ${wo.date} ${x.weightKg}×${x.reps} is ${left.has(x.id!) ? "left out" : "kept"}`);
          }
        }
      }
      // Each lift is read at most once, all in one round, and never a lift that is not judged.
      const onShow = new Set(snapshot.workouts.flatMap((wo) => wo.exercises.map((e) => e.slug)));
      seen.liftsOnShow += onShow.size;
      seen.historiesRead += readsForContext;
      for (const slug of db.slugs()) if (db.historyReads(slug) > (slug === "dips" ? 0 : 1)) wrong.push(`log ${n}: ${slug} was read ${db.historyReads(slug)} times for the context`);
      if (db.historyReadsAtOnce() !== readsForContext) wrong.push(`log ${n}: ${readsForContext} reads, ${db.historyReadsAtOnce()} at once`);

      // 2. "Best e1RMs": no doubted set is given as a lift's best.
      const listed = [...line(text, "Best e1RMs:").matchAll(/(?:: |; )([A-Za-z ]+?) ([\d.]+) kg \((\d{4}-\d{2}-\d{2})(, not counting[^)]*)?\)/g)].map((m) => ({ slug: LIFT_NAMES[m[1]!]!, value: Number(m[2]), date: m[3]!, note: Boolean(m[4]) }));
      for (const slug of new Set(snapshot.prs.map((r) => r.slug))) {
        const verdict = verdicts.get(slug)!;
        const storedTop = Math.max(...snapshot.prs.filter((r) => r.slug === slug).map((r) => r.e1rmKg));
        const entries = listed.filter((x) => x.slug === slug);
        if (storedTop > (verdict.bestE1rmKg ?? 0) + 0.005) {
          // The stored record was made by a doubted set: one entry, the lift's best without it, saying so.
          seen.bestsReplaced++;
          const expected = verdict.bestE1rmKg == null ? [] : [{ slug, value: kg(verdict.bestE1rmKg), date: verdict.bestDate, note: true }];
          if (JSON.stringify(entries) !== JSON.stringify(expected)) wrong.push(`log ${n}: best of ${slug} is ${JSON.stringify(entries)}, not ${JSON.stringify(expected)}`);
          for (const d of verdict.doubted) if (!line(text, "Possible logging mistakes").includes(` ${d.date} ${kg(d.weightKg)} kg×${d.reps}`)) wrong.push(`log ${n}: ${slug} ${d.date} is not named`);
        } else if (entries.some((x) => x.value > kg(verdict.bestE1rmKg ?? 0)) || entries[0]?.value !== kg(storedTop)) {
          wrong.push(`log ${n}: best of ${slug} is ${JSON.stringify(entries)}, stored ${storedTop}, sound best ${verdict.bestE1rmKg}`);
        }
      }

      // 3. get_recent_workouts over a wider window: a session is marked exactly when it holds a doubted set, and its
      //    e1RM is the best of its other sets.
      const sessionSets = new Map(db.slugs().flatMap((slug) => db.liftSessions(slug).map((s) => [`${s.date} ${slug}`, s.sets] as const)));
      const recent = (await tool("get_recent_workouts", { days: 120, limit: 30 })).json as { workouts: { date: string; exercises: { slug: string; e1rm: number | null; possible_logging_error?: unknown }[] }[] };
      for (const wo of recent.workouts) {
        for (const e of wo.exercises) {
          const sets = sessionSets.get(`${wo.date} ${e.slug}`)!;
          const expectMark = sets.some((x) => doubted.has(x.id));
          if (expectMark) seen.marked++;
          const best = soundE1rm(sets);
          if (Boolean(e.possible_logging_error) !== expectMark || e.e1rm !== (best == null ? null : kg(best))) wrong.push(`log ${n}: get_recent_workouts, ${e.slug} ${wo.date}: marked ${Boolean(e.possible_logging_error)}, e1rm ${e.e1rm}; expected ${expectMark}, ${best}`);
        }
      }

      // 4. The review's input: for every lift it reports on (two or more sessions in its eight weeks), the same sets.
      const { input } = await loadReviewInput(db.client, USER, { knownLiftChecks: snapshot.liftChecks });
      const reviewLeft = doubtedSetIds(input.liftChecks);
      const timesLogged = new Map<string, number>();
      for (const wo of input.workouts) for (const e of wo.exercises) timesLogged.set(e.slug, (timesLogged.get(e.slug) ?? 0) + 1);
      for (const wo of input.workouts) {
        for (const e of wo.exercises.filter((x) => timesLogged.get(x.slug)! >= 2)) {
          for (const x of e.sets) if (reviewLeft.has(x.id!) !== doubted.has(x.id!)) wrong.push(`log ${n}: review, ${e.slug} ${wo.date} ${x.weightKg}×${x.reps} is ${reviewLeft.has(x.id!) ? "left out" : "kept"}`);
        }
      }
    }
    console.log(JSON.stringify(seen));
    expect(wrong).toEqual([]);
    // The comparison had something to compare: doubted sets on show, records set aside, and histories left unread.
    expect(seen.doubtedOnShow).toBeGreaterThan(20);
    expect(seen.soundOnShow).toBeGreaterThan(1000);
    expect(seen.bestsReplaced).toBeGreaterThan(10);
    expect(seen.marked).toBeGreaterThan(40);
    expect(seen.historiesRead).toBeGreaterThan(20);
    expect(seen.historiesRead).toBeLessThan(seen.liftsOnShow);
  }, 60_000);
});
