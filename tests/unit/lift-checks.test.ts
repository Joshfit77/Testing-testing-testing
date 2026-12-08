import { describe, expect, it } from "vitest";
import { addDays } from "@/lib/domain/dates";
import { doubtedSessions, doubtedSetIds, historyNeeded, judgeLift, liftVerdict, loggingErrorEntry, type CheckedLiftSession, type DoubtedSession } from "@/lib/domain/lift-checks";
import { sessionLevel } from "@/lib/domain/record-checks";
import { checksFor, seededRandom, withSetIds } from "./fixtures/lift-verdicts";

/**
 * One verdict for a logged set (src/lib/domain/lift-checks.ts).
 *
 * A set is judged against the lift's whole history. Reading that history costs a database request, so the coach skips
 * it when the sessions it is about to show settle the question between them (`historyNeeded`). The first part of this
 * file checks that the skip never changes an answer, by comparing it with the full check over thousands of generated
 * logs. The rest covers how a doubted session is described.
 */

const TODAY = "2026-12-07";
type Set = { id?: string; weightKg: number | null; reps: number | null; rpe?: number | null };
type Session = CheckedLiftSession<Set>;
const set = (weightKg: number | null, reps: number | null): Set => ({ weightKg, reps });
/** One session a week ending today, oldest first. */
const weekly = (sessions: Set[][], end = TODAY): Session[] => sessions.map((sets, i) => ({ date: addDays(end, -(sessions.length - 1 - i) * 7), sets }));

// ---------------------------------------------------------------------------------------------------- generated logs

const REPS = [1, 2, 3, 5, 5, 5, 8, 10, 12, 15, 20];
const USUAL_LOADS = [7.5, 15, 30, 60, 100, 140, 200];

/**
 * One lift's log as a member might leave it: a usual working load that drifts, easy days, heavy singles, sets with
 * more than 12 reps, and now and then the things the check exists for: a session typed in pounds (every set 2.2 times
 * too high), one set with an extra digit, the same mistake made twice, a set with no load, a session dated tomorrow.
 */
function generatedLog(rand: () => number): Session[] {
  const pick = <T>(xs: readonly T[]) => xs[Math.floor(rand() * xs.length)]!;
  const count = 1 + Math.floor(rand() * 40);
  const usual = pick(USUAL_LOADS);
  const everyDays = pick([1, 2, 3, 7, 14]);
  const mistakeRate = pick([0, 0.03, 0.08, 0.2]);
  const sessions: Session[] = [];
  for (let i = 0; i < count; i++) {
    const drift = 1 + (i / count) * 0.15;
    const easy = rand() < 0.2 ? 0.55 : 1;
    const inPounds = rand() < mistakeRate ? 2.2 : 1;
    const sets: Set[] = [];
    const setCount = 1 + Math.floor(rand() * 4);
    for (let j = 0; j < setCount; j++) {
      const reps = pick(REPS);
      // A ramp up to the working load, heavier for fewer reps.
      const ramp = setCount > 1 ? 0.6 + (0.4 * (j + 1)) / setCount : 1;
      const forReps = reps <= 2 ? 1.2 : reps >= 12 ? 0.7 : 1;
      let weightKg: number | null = Math.max(2.5, Math.round((usual * drift * easy * inPounds * ramp * forReps * (0.95 + rand() * 0.1)) / 2.5) * 2.5);
      if (rand() < mistakeRate / 4) weightKg *= 10;
      if (rand() < 0.04) weightKg = null;
      sets.push(set(weightKg, rand() < 0.03 ? null : reps));
    }
    // Most sessions are in the past; a few are dated tomorrow (a workout logged on a phone with the wrong date).
    const date = rand() < 0.03 ? addDays(TODAY, 1) : addDays(TODAY, -(count - 1 - i) * everyDays);
    sessions.push({ date, sets });
  }
  return sessions;
}

/** Some of the log's sessions, as one screen or tool would show them: the newest few, or a scattered handful. */
function generatedSlice(rand: () => number, log: Session[]): number[] {
  const indexes = log.map((_, i) => i);
  const how = rand();
  if (how < 0.5) return indexes.slice(-(1 + Math.floor(rand() * 12)));
  if (how < 0.8) return indexes.filter(() => rand() < 0.3);
  // The highest session and a few others: the slice most likely to hold a doubted set.
  const highest = indexes.reduce((best, i) => ((sessionLevel(log[i]!.sets) ?? 0) > (sessionLevel(log[best]!.sets) ?? 0) ? i : best), 0);
  return [...new Set([highest, ...indexes.filter(() => rand() < 0.15)])];
}

/** The levels of the sessions on show that the check can read, as the server passes them to `historyNeeded`. */
function levelsOnShow(log: Session[], slice: number[]): number[] {
  return slice
    .filter((i) => log[i]!.date <= TODAY)
    .map((i) => sessionLevel(log[i]!.sets))
    .filter((level): level is number => level != null);
}

describe("skipping the read of a lift's history never changes a verdict", () => {
  it("over generated logs: when the history is not needed, the full check doubts nothing that is on show", () => {
    const rand = seededRandom(20261207);
    const wrong: string[] = [];
    const seen = { logs: 0, slices: 0, skipped: 0, skippedWhileTheLogHasDoubts: 0, readAndDoubted: 0, readAndSound: 0 };
    for (let n = 0; n < 3000; n++) {
      const log = generatedLog(rand);
      const doubted = new Set(judgeLift(log, { today: TODAY }).map((x) => x.session));
      seen.logs++;
      for (let k = 0; k < 4; k++) {
        const slice = generatedSlice(rand, log);
        const onShowDoubted = slice.filter((i) => doubted.has(i));
        seen.slices++;
        if (historyNeeded(levelsOnShow(log, slice))) {
          if (onShowDoubted.length) seen.readAndDoubted++;
          else seen.readAndSound++;
          continue;
        }
        seen.skipped++;
        if (doubted.size) seen.skippedWhileTheLogHasDoubts++;
        if (onShowDoubted.length) wrong.push(`log ${n}, slice ${k}: sessions ${onShowDoubted.join(", ")} are doubted by the full check`);
      }
    }
    expect(wrong).toEqual([]);
    // The comparison is not empty-handed: each of these happened many times.
    expect(seen.skipped).toBeGreaterThan(2000);
    expect(seen.skippedWhileTheLogHasDoubts).toBeGreaterThan(300);
    expect(seen.readAndDoubted).toBeGreaterThan(300);
    expect(seen.readAndSound).toBeGreaterThan(300);
  });

  it("over generated logs: what an earlier look settled spares a later look the read, and is still right", () => {
    const rand = seededRandom(7);
    const wrong: string[] = [];
    let spared = 0;
    let checked = 0;
    for (let n = 0; n < 3000; n++) {
      const log = generatedLog(rand);
      const doubted = new Set(judgeLift(log, { today: TODAY }).map((x) => x.session));
      const first = levelsOnShow(log, generatedSlice(rand, log));
      if (!first.length || historyNeeded(first)) continue;
      // The first look did not need the history: nothing at or below its highest session can be doubted.
      const soundUpToKg = Math.max(...first);
      for (let k = 0; k < 4; k++) {
        const slice = generatedSlice(rand, log);
        const later = levelsOnShow(log, slice);
        if (historyNeeded(later, { soundUpToKg })) continue;
        checked++;
        if (later.length && historyNeeded(later)) spared++;
        const onShowDoubted = slice.filter((i) => doubted.has(i));
        if (onShowDoubted.length) wrong.push(`log ${n}, later slice ${k}: sessions ${onShowDoubted.join(", ")} are doubted by the full check`);
      }
    }
    expect(wrong).toEqual([]);
    expect(checked).toBeGreaterThan(2000);
    expect(spared).toBeGreaterThan(100);
  });

  it("when it says the history is needed, the answer really does depend on sessions that are not on show", () => {
    // On show: one session at 225 kg × 5 (an estimated 262.5 kg) and two at 107.5 kg × 5 (125.4 kg).
    const onShow = weekly([[set(107.5, 5)], [set(107.5, 5)], [set(225, 5)]]);
    expect(historyNeeded(levelsOnShow(onShow, [0, 1, 2]))).toBe(true);
    const doubtedIn = (history: Session[]) => judgeLift(history, { today: TODAY }).map((x) => `${x.date} ${x.set.weightKg}×${x.set.reps}`);
    // Behind them, four more weeks at 105 kg: the 225 is far above everything else the member has done.
    const usualWeeks = weekly([[set(105, 5)], [set(105, 5)], [set(105, 5)], [set(105, 5)]], addDays(TODAY, -21));
    expect(doubtedIn([...usualWeeks, ...onShow])).toEqual([`${TODAY} 225×5`]);
    // Behind them, the same four weeks and one session at 220 kg a year ago: a level the member has reached before.
    expect(doubtedIn([{ date: addDays(TODAY, -365), sets: [set(220, 5)] }, ...usualWeeks, ...onShow])).toEqual([]);
  });

  it("the cases it settles without the history", () => {
    // Two sessions near the top vouch for each other: 105 kg × 5 (122.5 kg) and 100 kg × 5 (116.7 kg).
    expect(historyNeeded([122.5, 116.67, 70])).toBe(false);
    // The highest is 1.5 times the next and 20 kg above it: it stands alone among the sessions on show.
    expect(historyNeeded([262.5, 125.42, 125.42])).toBe(true);
    // One and a half times the next but not 20 kg above it (small dumbbells): never doubted.
    expect(historyNeeded([30, 15])).toBe(false);
    // A single session on show can only be cleared by the history, unless it is too light to stand apart from anything.
    expect(historyNeeded([116.67])).toBe(true);
    expect(historyNeeded([17.5])).toBe(false);
    // Nothing on show, or a lift that is not judged at all.
    expect(historyNeeded([])).toBe(false);
    expect(historyNeeded([262.5], { addedLoad: true })).toBe(false);
    // An earlier look found that sessions up to 250 kg cannot be doubted.
    expect(historyNeeded([262.5], { soundUpToKg: 250 })).toBe(false);
    expect(historyNeeded([262.5], { soundUpToKg: 125.42 })).toBe(true);
  });
});

// ---------------------------------------------------------------------------------------------------- the verdict

/** Eight weekly bench sessions at 100 to 105 kg × 5, with 225 kg × 5 typed for two sets in the fifth. */
const BENCH = withSetIds(weekly([[set(100, 5)], [set(100, 5)], [set(102.5, 5)], [set(102.5, 5)], [set(225, 5), set(225, 5)], [set(102.5, 5)], [set(105, 5)], [set(105, 5)]]), "bench");
/** Eight weekly squat sessions ramping 60, 80, 110 kg × 5; the fifth has all three sets typed in pounds. */
const SQUAT_RAMP = withSetIds(
  weekly([0, 1, 2, 3, 4, 5, 6, 7].map((week) => (week === 4 ? [set(135, 5), set(175, 5), set(245, 5)] : [set(60, 5), set(80, 5), set(110, 5)]))),
  "squat",
);

describe("judging a lift from its history", () => {
  it("a session dated after today is not part of the history, and cannot vouch for a mistake", () => {
    const tomorrow = { date: addDays(TODAY, 1), sets: [{ id: "future", ...set(225, 5) }] };
    const found = judgeLift([tomorrow, ...BENCH], { today: TODAY });
    // The position is the one in the list that was passed in: the bench session is now the sixth.
    expect(found.map((x) => [x.session, x.date, x.set.id])).toEqual([
      [5, addDays(TODAY, -21), "bench-5-1"],
      [5, addDays(TODAY, -21), "bench-5-2"],
    ]);
    // Had that session been logged today, the member would have reached the level twice and neither is doubted.
    expect(judgeLift([{ ...tomorrow, date: TODAY }, ...BENCH], { today: TODAY })).toEqual([]);
  });

  it("a lift whose load is only what was added to bodyweight is not judged", () => {
    expect(judgeLift(BENCH, { today: TODAY, addedLoad: true })).toEqual([]);
    expect(liftVerdict("dips", BENCH, { today: TODAY, addedLoad: true })).toEqual({ doubted: [], bestE1rmKg: 262.5, bestDate: addDays(TODAY, -21) });
  });

  it("one entry for a doubted session: its best set, how many sets were logged like it, and the ids to leave out", () => {
    const verdict = liftVerdict("bench-press", BENCH, { today: TODAY });
    // 225 kg × 5 is an estimated 262.5 kg; the best of the other sessions is 105 kg × 5, 122.5 kg.
    expect(verdict.doubted).toEqual<DoubtedSession[]>([
      { slug: "bench-press", date: addDays(TODAY, -21), weightKg: 225, reps: 5, rpe: null, sets: 2, moreSets: 0, levelKg: 262.5, usualBestKg: 122.5, setIds: ["bench-5-1", "bench-5-2"] },
    ]);
    // The lift's best without them, on the first day it was reached (105 kg × 5 a week ago, matched today).
    expect(verdict).toMatchObject({ bestE1rmKg: 122.5, bestDate: addDays(TODAY, -7) });
  });

  it("a whole session typed in pounds is one entry: the top set is named and the ramp-up sets are counted", () => {
    const found = doubtedSessions("back-squat", judgeLift(SQUAT_RAMP, { today: TODAY }));
    // 245 kg × 5 is an estimated 285.83 kg. The real best is 110 kg × 5, 128.33 kg, so 175 × 5 (204.17) and 135 × 5 (157.5) are above it too.
    expect(found).toEqual<DoubtedSession[]>([
      { slug: "back-squat", date: addDays(TODAY, -21), weightKg: 245, reps: 5, rpe: null, sets: 1, moreSets: 2, levelKg: 285.83, usualBestKg: 128.33, setIds: ["squat-5-3", "squat-5-2", "squat-5-1"] },
    ]);
  });

  it("a sound log has no entries and its best is its best set", () => {
    const sound = BENCH.filter((_, i) => i !== 4);
    expect(liftVerdict("bench-press", sound, { today: TODAY })).toEqual({ doubted: [], bestE1rmKg: 122.5, bestDate: addDays(TODAY, -7) });
    expect(liftVerdict("bench-press", [], { today: TODAY })).toEqual({ doubted: [], bestE1rmKg: null, bestDate: null });
  });
});

describe("the verdicts as they are handed on", () => {
  it("the sets to leave out are looked up by id; with no verdicts nothing is left out", () => {
    const checks = { doubted: [...checksFor("bench-press", BENCH, TODAY).doubted, ...checksFor("back-squat", SQUAT_RAMP, TODAY).doubted], lifts: {} };
    expect([...doubtedSetIds(checks)].sort()).toEqual(["bench-5-1", "bench-5-2", "squat-5-1", "squat-5-2", "squat-5-3"]);
    expect([...doubtedSetIds(checks, "back-squat")].sort()).toEqual(["squat-5-1", "squat-5-2", "squat-5-3"]);
    expect(doubtedSetIds(null).size).toBe(0);
    expect(doubtedSetIds(undefined, "bench-press").size).toBe(0);
  });

  it("a doubted session reads the same in every tool, in the member's unit", () => {
    const [bench] = checksFor("bench-press", BENCH, TODAY).doubted;
    expect(loggingErrorEntry(bench!, "metric")).toEqual({ date: addDays(TODAY, -21), logged: "225 kg × 5", sets: 2, estimated_1rm: 262.5, best_of_other_sessions: 122.5 });
    const [squat] = checksFor("back-squat", SQUAT_RAMP, TODAY).doubted;
    expect(loggingErrorEntry(squat!, "metric")).toEqual({ date: addDays(TODAY, -21), logged: "245 kg × 5", sets: 1, more_sets_left_out: 2, estimated_1rm: 285.8, best_of_other_sessions: 128.3 });
    // In pounds: 204.12 kg is 450 lb, an estimated 238.14 kg (525 lb), against 119.07 kg (262.5 lb).
    const inPounds: DoubtedSession = { slug: "bench-press", date: "2026-11-16", weightKg: 204.12, reps: 5, rpe: 8, sets: 1, moreSets: 0, levelKg: 238.14, usualBestKg: 119.07, setIds: ["a"] };
    expect(loggingErrorEntry(inPounds, "imperial")).toEqual({ date: "2026-11-16", logged: "450 lb × 5", sets: 1, estimated_1rm: 525, best_of_other_sessions: 262.5 });
  });
});
