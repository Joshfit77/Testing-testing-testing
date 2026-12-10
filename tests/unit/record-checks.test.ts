import { describe, expect, it } from "vitest";
import { bodyweightTrend, formatAthleteContext, liftTrends, type SnapshotWorkout } from "@/lib/coach/context";
import { TOOL_GUIDANCE } from "@/lib/coach/knowledge";
import { analyzeLiftProgress, type AnalysisSession } from "@/lib/coach/lift-analysis";
import { analyzeNutrition, type FoodLogItem } from "@/lib/coach/nutrition-analysis";
import { analyzeTraining, describeReviewForCoach, type ReviewInput } from "@/lib/domain/adaptive-training";
import { addDays } from "@/lib/domain/dates";
import { measureFor } from "@/lib/domain/exercise-milestones";
import { doubtedSetIds } from "@/lib/domain/lift-checks";
import { checkWeighIns, sessionLevel, setLevel, standsApart, suspectLiftSets, SPIKE_MIN_COMPARED, SPIKE_MIN_KG, SPIKE_RATIO, WEIGH_IN_AGREE_PCT } from "@/lib/domain/record-checks";
import { toKg } from "@/lib/domain/units";
import { athleteFixture } from "./fixtures/coach-fixtures";
import { checksFor, withSetIds } from "./fixtures/lift-verdicts";

/**
 * Records that are probably typing mistakes (Phase 5, after the live pilot).
 *
 * A pound figure typed into a kilogram field, an extra digit or a slipped decimal point puts one entry far above the
 * member's others. Before this, that entry became the "best" everywhere: the lift analysis reported a record and a
 * plateau since it, the training review recommended a reset for a stall that never happened, and a mistyped weigh-in
 * halved protein per kilogram. The checks must also leave real training alone, so most of these cases are things
 * that are NOT mistakes.
 */

const TODAY = "2026-12-07";
const s = (weightKg: number, reps: number, rpe: number | null = 8) => ({ weightKg, reps, rpe });
/** One session a week, oldest first: `plan[i]` is the sets of the session `plan.length - 1 - i` weeks ago. */
const weekly = <T,>(plan: T[][], everyDays = 7, end = TODAY) => plan.map((sets, i) => ({ date: addDays(end, -(plan.length - 1 - i) * everyDays), sets }));
const doubted = (sessions: { date: string; sets: { weightKg: number | null; reps: number | null }[] }[], opts?: Parameters<typeof suspectLiftSets>[1]) =>
  suspectLiftSets(sessions, opts).map((x) => `${x.date} ${x.set.weightKg}×${x.set.reps}`);

describe("a set far above the member's other sessions", () => {
  it("a pound figure typed into a kilogram field is doubted, and nothing else in the history is", () => {
    const sessions = weekly([[s(100, 5)], [s(100, 5)], [s(102.5, 5)], [s(102.5, 5)], [s(225, 5)], [s(102.5, 5)], [s(105, 5)], [s(105, 5)]]);
    const found = suspectLiftSets(sessions);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ session: 4, date: sessions[4]!.date, levelKg: 262.5, usualBestKg: 122.5 });
    expect(found[0]!.set).toBe(sessions[4]!.sets[0]);
  });

  it("an extra digit in one set doubts that set only: the session's other sets still count", () => {
    const sessions = weekly([[s(100, 5)], [s(100, 5)], [s(100, 5)], [s(100, 5), s(100, 5), s(1000, 5)], [s(100, 5)], [s(102.5, 5)]]);
    expect(doubted(sessions)).toEqual([`${sessions[3]!.date} 1000×5`]);
  });

  it("the newest session is doubted on the earlier ones alone, once there are enough of them", () => {
    const five = weekly([[s(60, 8)], [s(60, 8)], [s(62.5, 8)], [s(62.5, 8)], [s(65, 8)], [s(650, 8)]]);
    expect(doubted(five)).toEqual([`${TODAY} 650×8`]);
    // With fewer sessions to compare with, nothing is judged: a new lift's first weeks jump about.
    const three = weekly([[s(60, 8)], [s(60, 8)], [s(62.5, 8)], [s(650, 8)]]);
    expect(three.length - 1).toBeLessThan(SPIKE_MIN_COMPARED);
    expect(doubted(three)).toEqual([]);
  });

  it("a mistyped load on a long set is caught too (reps above 12 count as 12)", () => {
    expect(setLevel({ weightKg: 60, reps: 30 })).toBe(setLevel({ weightKg: 60, reps: 12 }));
    const sessions = weekly([[s(40, 15)], [s(40, 15)], [s(42.5, 15)], [s(42.5, 15)], [s(400, 15)], [s(42.5, 15)], [s(45, 15)]]);
    expect(doubted(sessions)).toEqual([`${sessions[4]!.date} 400×15`]);
  });

  it("three weeks running of pound figures in a kilogram field hold each other up and are not noticed, a stated limit", () => {
    const run = [[s(100, 5)], [s(100, 5)], [s(102.5, 5)], [s(102.5, 5)], [s(105, 5)], [s(225, 5)], [s(227.5, 5)], [s(230, 5)]];
    // Still the newest sessions: a level that is holding is not doubted.
    expect(doubted(weekly(run))).toEqual([]);
    // Nor once the loads come back down. This used to be doubted, by a rule that asked whether the level lasted in
    // the sessions straight after it; that rule also doubted every heavy day of a member with a weekly easy day. A
    // level reached more than once is now held, wherever the sessions sit, and mistakes that repeat are the price.
    const back = weekly([...run, [s(105, 5)], [s(105, 5)], [s(107.5, 5)]]);
    expect(doubted(back)).toEqual([]);
  });

  it("two separate mistakes are both doubted", () => {
    const sessions = weekly([[s(100, 5)], [s(100, 5)], [s(225, 5)], [s(100, 5)], [s(102.5, 5)], [s(102.5, 5)], [s(102.5, 5)], [s(105, 5)], [s(105, 5)], [s(1050, 5)]]);
    expect(doubted(sessions)).toEqual([`${sessions[2]!.date} 225×5`, `${TODAY} 1050×5`]);
  });

  it("sessions may arrive in any order", () => {
    const sessions = weekly([[s(100, 5)], [s(100, 5)], [s(102.5, 5)], [s(102.5, 5)], [s(225, 5)], [s(102.5, 5)], [s(105, 5)], [s(105, 5)]]);
    const shuffled = [sessions[6]!, sessions[4]!, sessions[0]!, sessions[7]!, sessions[2]!, sessions[5]!, sessions[1]!, sessions[3]!];
    const found = suspectLiftSets(shuffled);
    expect(found).toHaveLength(1);
    expect(shuffled[found[0]!.session]).toBe(sessions[4]);
  });
});

describe("real training is not called a mistake", () => {
  it("a jump that the next sessions hold is progress", () => {
    expect(doubted(weekly([[s(60, 5)], [s(60, 5)], [s(62.5, 5)], [s(62.5, 5)], [s(65, 5)], [s(100, 5)], [s(102.5, 5)]]))).toEqual([]);
    // Even with a light day straight after it.
    expect(doubted(weekly([[s(60, 5)], [s(60, 5)], [s(62.5, 5)], [s(62.5, 5)], [s(65, 5)], [s(100, 5)], [s(60, 5)], [s(102.5, 5)]]))).toEqual([]);
  });

  it("a beginner's first weeks, from the empty bar up", () => {
    expect(doubted(weekly([[s(20, 10)], [s(20, 10)], [s(25, 10)], [s(40, 8)], [s(50, 8)], [s(60, 5)], [s(62.5, 5)], [s(65, 5)]], 3))).toEqual([]);
  });

  it("coming back to an old level after a layoff", () => {
    const before = weekly([[s(140, 3)], [s(140, 3)], [s(142.5, 3)], [s(145, 3)], [s(145, 3)]], 7, addDays(TODAY, -200));
    const rehab = weekly([[s(60, 8)], [s(60, 8)], [s(65, 8)], [s(70, 8)], [s(70, 8)], [s(70, 8)], [s(130, 3)]]);
    expect(doubted([...before, ...rehab])).toEqual([]);
  });

  it("a best set from before a long break is not doubted because the member came back weaker", () => {
    const once = [{ date: addDays(TODAY, -240), sets: [s(150, 3)] }];
    const back = weekly([[s(90, 5)], [s(90, 5)], [s(92.5, 5)], [s(95, 5)], [s(95, 5)], [s(97.5, 5)]]);
    expect(doubted([...once, ...back])).toEqual([]);
  });

  it("a heavy single after weeks of higher reps, and a light day", () => {
    expect(doubted(weekly([[s(60, 12)], [s(60, 12)], [s(62.5, 12)], [s(62.5, 12)], [s(62.5, 12)], [s(100, 2)], [s(62.5, 12)], [s(65, 12)]]))).toEqual([]);
    expect(doubted(weekly([[s(100, 5)], [s(100, 5)], [s(102.5, 5)], [s(60, 5)], [s(102.5, 5)], [s(105, 5)], [s(105, 5)]]))).toEqual([]);
  });

  it("the next pair of small dumbbells up is never a mistake, though ten times the load is", () => {
    expect(doubted(weekly([[s(4, 12)], [s(4, 12)], [s(4, 12)], [s(4, 12)], [s(4, 12)], [s(4, 12)], [s(6, 12)]]))).toEqual([]);
    expect(doubted(weekly([[s(5, 12)], [s(5, 12)], [s(5, 12)], [s(5, 12)], [s(5, 12)], [s(5, 12)], [s(50, 12)]]))).toEqual([`${TODAY} 50×12`]);
  });

  it("sets without a load or reps are ignored", () => {
    const loose: { weightKg: number | null; reps: number | null }[][] = [[{ weightKg: null, reps: 12 }], [{ weightKg: null, reps: 15 }], [{ weightKg: 0, reps: 20 }], [{ weightKg: 20, reps: null }], [s(100, 5)], [s(100, 5)], [s(100, 5)]];
    expect(doubted(weekly(loose))).toEqual([]);
  });
});

/** Back squat for eight weeks: a heavy day (2 × 5 at 100 kg, 2.5 kg more each week, to 117.5 kg) and one or two easy days a week. */
const heavyAndEasy = (easy: () => ReturnType<typeof s>, easyDaysAWeek: 1 | 2 = 1) =>
  Array.from({ length: 8 }, (_, wk) => {
    const monday = addDays(TODAY, -(7 - wk) * 7);
    const heavy = 100 + wk * 2.5;
    return [
      ...(easyDaysAWeek === 2 ? [{ date: addDays(monday, -5), sets: [easy(), easy()] }] : []),
      { date: addDays(monday, -3), sets: [s(heavy, 5), s(heavy, 5)] },
      { date: monday, sets: [easy(), easy()] },
    ];
  }).flat();

/** Squat once a week for eleven weeks, sets of 5 at 60 / 80 / top, the top set 100 kg rising 2.5 kg a week to 125 kg. */
const RAMPED = weekly(Array.from({ length: 11 }, (_, i) => [s(60, 5), s(80, 5), s(100 + i * 2.5, 5)]));
/** The same log with the session of 26 October typed in pounds: 135 / 175 / 245 in the kilogram field. */
const RAMPED_IN_POUNDS = RAMPED.map((x, i) => (i === 4 ? { ...x, sets: [s(135, 5), s(175, 5), s(245, 5)] } : x));

describe("a level the member reaches again is held, however far apart the sessions are", () => {
  it("a heavy day and an easy day every week: no heavy session is doubted, the first and the newest included", () => {
    expect(doubted(heavyAndEasy(() => s(55, 10)))).toEqual([]);
    expect(doubted(heavyAndEasy(() => s(60, 8)))).toEqual([]);
    // One heavy day to two easy ones.
    expect(doubted(heavyAndEasy(() => s(55, 10), 2))).toEqual([]);
  });

  it("weekly speed work with a heavy single every fourth week", () => {
    const speed = Array.from({ length: 12 }, (_, wk) => ({ date: addDays(TODAY, -(11 - wk) * 7), sets: [s(100, 2), s(100, 2), s(100, 2)] }));
    const singles = [3, 7, 11].map((wk) => ({ date: addDays(TODAY, -(11 - wk) * 7 - 3), sets: [s(180, 1)] }));
    expect(doubted([...speed, ...singles])).toEqual([]);
  });

  it("a lift trained every nine weeks, at twice the level of twenty months ago", () => {
    const old = weekly([[s(50, 5)], [s(52.5, 5)], [s(55, 5)], [s(57.5, 5)], [s(60, 5)]], 7, addDays(TODAY, -600));
    const recent = weekly([[s(110, 5)], [s(110, 5)], [s(112.5, 5)], [s(115, 5)]], 63);
    expect(doubted([...old, ...recent])).toEqual([]);
  });

  it("an easy week, a deload week and the sessions after them", () => {
    expect(doubted(weekly([[s(100, 5)], [s(102.5, 5)], [s(105, 5)], [s(60, 5)], [s(105, 5)], [s(107.5, 5)], [s(110, 5)]]))).toEqual([]);
    // Several easy sessions after an illness, then straight back to the old load.
    expect(doubted(weekly([[s(100, 5)], [s(100, 5)], [s(100, 5)], [s(60, 5)], [s(60, 5)], [s(60, 5)], [s(60, 5)], [s(60, 5)], [s(100, 5)]], 2))).toEqual([]);
  });

  it("a personal best 10% up after a long plateau, and a heavy double after weeks of higher reps", () => {
    expect(doubted(weekly([[s(100, 5)], [s(100, 5)], [s(100, 5)], [s(100, 5)], [s(100, 5)], [s(100, 5)], [s(100, 5)], [s(100, 5)], [s(110, 5)]]))).toEqual([]);
    expect(doubted(weekly([[s(60, 12)], [s(60, 12)], [s(60, 12)], [s(60, 12)], [s(60, 12)], [s(60, 12)], [s(100, 2)]]))).toEqual([]);
  });

  it("a top single and a back-off block entered as two blocks in one workout", () => {
    const sessions = weekly([[s(100, 5)], [s(100, 5)], [s(102.5, 5)], [s(102.5, 5)], [s(105, 5)], [s(105, 5)]]);
    expect(doubted([...sessions, { date: TODAY, sets: [s(140, 1)] }, { date: TODAY, sets: [s(110, 5), s(110, 5)] }])).toEqual([]);
  });
});

describe("the whole history of the lift is read, not only what came before", () => {
  it("a mistake in the lift's very first session is doubted once later sessions show the level never came back", () => {
    const first = { date: addDays(TODAY, -350), sets: [s(225, 5)] };
    const later = weekly(Array.from({ length: 25 }, () => [s(100, 5)]), 14);
    expect(doubted([first, ...later])).toEqual([`${first.date} 225×5`]);
  });

  it("a mistake with only three sessions before it and a nine-week break after it", () => {
    const before = weekly([[s(100, 5)], [s(100, 5)], [s(100, 5)]], 7, addDays(TODAY, -147));
    const mistake = { date: addDays(TODAY, -140), sets: [s(1000, 5)] };
    const after = weekly([100, 100, 100, 102.5, 102.5, 102.5, 105, 105, 105, 107.5].map((kg) => [s(kg, 5)]));
    expect(doubted([...before, mistake, ...after])).toEqual([`${mistake.date} 1000×5`]);
  });

  it("a whole session typed in pounds: every set above the member's other sessions is left out, the session's best first", () => {
    const found = suspectLiftSets(RAMPED_IN_POUNDS);
    const day = RAMPED_IN_POUNDS[4]!;
    expect(day.date).toBe("2026-10-26");
    expect(found.map((x) => `${x.date} ${x.set.weightKg}×${x.set.reps}`)).toEqual([`${day.date} 245×5`, `${day.date} 175×5`, `${day.date} 135×5`]);
    // 125 kg × 5 this week is the best of the other sessions: 145.83 kg. Even the first ramp-up set (135 × 5 = 157.5) is above it.
    expect(found[0]).toMatchObject({ session: 4, levelKg: 285.83, usualBestKg: 145.83, sessionBest: true, setsLeftOut: 3 });
    expect(found[0]!.set).toBe(day.sets[2]);
    expect(found.slice(1).map((x) => [x.sessionBest, x.setsLeftOut, x.usualBestKg])).toEqual([[false, 3, 145.83], [false, 3, 145.83]]);
    // Logged correctly, nothing is doubted.
    expect(suspectLiftSets(RAMPED)).toEqual([]);
  });

  it("in a doubted session, sets no higher than the other sessions' best still count", () => {
    const sessions = weekly([[s(100, 5)], [s(100, 5)], [s(102.5, 5)], [s(60, 5), s(80, 5), s(102.5, 5), s(225, 5)], [s(102.5, 5)], [s(105, 5)], [s(105, 5)]]);
    expect(doubted(sessions)).toEqual([`${sessions[3]!.date} 225×5`]);
  });

  it("two different mistakes: the lower one is compared with the sound sessions, not with the higher mistake", () => {
    const sessions = weekly([[s(100, 5)], [s(100, 5)], [s(150, 5), s(225, 5)], [s(100, 5)], [s(102.5, 5)], [s(102.5, 5)], [s(105, 5)], [s(150, 5), s(1050, 5)]]);
    const found = suspectLiftSets(sessions);
    // 150 × 5 is 175 kg: under the 225 × 5 session's best, but above every sound session (105 × 5 = 122.5 kg).
    expect(found.map((x) => `${x.date} ${x.set.weightKg}×${x.set.reps}`)).toEqual([`${sessions[2]!.date} 225×5`, `${sessions[2]!.date} 150×5`, `${TODAY} 1050×5`, `${TODAY} 150×5`]);
    expect(found.every((x) => x.usualBestKg === 122.5)).toBe(true);
  });

  it("a mistake is only judged against at least five sessions that are not themselves doubted", () => {
    const sessions = weekly([[s(100, 5)], [s(100, 5)], [s(100, 5)], [s(100, 5)], [s(1000, 5)], [s(225, 5)]]);
    expect(doubted(sessions)).toEqual([`${sessions[4]!.date} 1000×5`]);
  });

  it("exactly one and a half times the other sessions' best counts, and the set is named", () => {
    const sessions = weekly([[s(40.1, 1)], [s(40.1, 1)], [s(40.1, 1)], [s(40.1, 1)], [s(40.1, 1)], [s(60.15, 1)]]);
    expect(doubted(sessions)).toEqual([`${TODAY} 60.15×1`]);
    expect(standsApart(60.15, 40.1)).toBe(true);
    // Under one and a half times, or under 20 kg above, is not far enough apart.
    expect(standsApart(60.1, 40.1)).toBe(false);
    expect(standsApart(SPIKE_RATIO * 10, 10)).toBe(false);
    expect(standsApart(40 + SPIKE_MIN_KG, 40)).toBe(true);
    expect(sessionLevel([s(60, 5), s(100, 5), { weightKg: null, reps: 10 }])).toBe(setLevel(s(100, 5)));
    expect(sessionLevel([{ weightKg: null, reps: 10 }])).toBeNull();
  });
});

describe("what the lift check cannot tell apart, stated in its header", () => {
  it("a real jump in the newest session is doubted until the member lifts at that level again", () => {
    // Leg press every three days from a starting load that was far too light, then double it.
    const light = weekly([[s(40, 12)], [s(40, 12)], [s(40, 12)], [s(45, 12)], [s(45, 12)]], 3, addDays(TODAY, -3));
    const jump = { date: TODAY, sets: [s(80, 10), s(80, 10), s(80, 9)] };
    expect(doubted([...light, jump])).toEqual([`${TODAY} 80×10`, `${TODAY} 80×10`, `${TODAY} 80×9`]);
    // The next session at that level clears both.
    expect(doubted([...light, jump, { date: addDays(TODAY, 3), sets: [s(80, 10)] }])).toEqual([]);
  });

  it("two sessions typed in pounds vouch for each other and are not noticed", () => {
    const sessions = weekly([[s(100, 5)], [s(100, 5)], [s(102.5, 5)], [s(225, 5)], [s(227.5, 5)], [s(102.5, 5)], [s(105, 5)], [s(105, 5)]]);
    expect(doubted(sessions)).toEqual([]);
  });

  it("a lone best from before a long break is doubted when the member came back at under two thirds of it", () => {
    const once = { date: addDays(TODAY, -240), sets: [s(150, 3)] };
    const back = weekly([[s(80, 5)], [s(80, 5)], [s(82.5, 5)], [s(85, 5)], [s(85, 5)], [s(87.5, 5)]]);
    expect(doubted([once, ...back])).toEqual([`${once.date} 150×3`]);
    // Two sessions at the old level hold each other, whatever followed.
    expect(doubted([{ date: addDays(TODAY, -247), sets: [s(147.5, 3)] }, once, ...back])).toEqual([]);
  });

  it("a single on a lift logged as added weight is doubted unless the caller says the lift is one", () => {
    // Weighted dips: +20 kg × 10, 10, 9 weekly, one single at +50 kg, then +20 kg again. For an 80 kg member
    // 100 kg × 10 predicts a single near +53 kg, so the single is real: the plate alone is not the load.
    const dips = weekly([20, 20, 20, 20, 20, 20, 50, 20, 20, 20].map((kg) => (kg === 50 ? [s(50, 1)] : [s(kg, 10), s(kg, 10), s(kg, 9)])));
    expect(dips[6]!.date).toBe("2026-11-16");
    expect(doubted(dips)).toEqual([`2026-11-16 50×1`]);
    expect(doubted(dips, { addedLoad: true })).toEqual([]);
    // The app already tells these lifts apart for its records ("most reps at bodyweight", "heaviest added weight").
    expect(["dips", "pull-up", "chin-up", "push-up"].map(measureFor)).toEqual(["bodyweight", "bodyweight", "bodyweight", "bodyweight"]);
    expect(["bench-press", "back-squat", "leg-press", "not-in-the-catalogue"].map(measureFor)).toEqual(["load", "load", "load", "load"]);
    // A loaded lift is still checked when the option is left out or false.
    const bench = weekly([[s(100, 5)], [s(100, 5)], [s(102.5, 5)], [s(102.5, 5)], [s(225, 5)], [s(102.5, 5)], [s(105, 5)]]);
    expect(doubted(bench, { addedLoad: false })).toEqual([`${bench[4]!.date} 225×5`]);
  });
});

describe("weigh-ins that can't sit beside the ones around them", () => {
  const w = (daysAgo: number, kg: number) => ({ date: addDays(TODAY, -daysAgo), kg });

  it("a pound figure in a kilogram field, and a slipped digit", () => {
    const pounds = checkWeighIns([w(20, 81.2), w(14, 81), w(9, 80.8), w(4, 178), w(1, 80.6)]);
    expect(pounds.outliers.map((o) => o.kg)).toEqual([178]);
    expect(pounds.outliers[0]).toMatchObject({ date: addDays(TODAY, -4), usualKg: 80.9 });
    expect(pounds.kept.map((k) => k.kg)).toEqual([81.2, 81, 80.8, 80.6]);
    expect(pounds.conflict).toBeNull();
    expect(checkWeighIns([w(12, 81.4), w(8, 81.1), w(5, 18.5), w(2, 81), w(0, 80.7)]).outliers.map((o) => o.kg)).toEqual([18.5]);
  });

  it("someone else on a shared scale", () => {
    const check = checkWeighIns([w(15, 80), w(12, 80.4), w(10, 61), w(8, 80.1), w(5, 79.8), w(3, 60.6), w(1, 79.9)]);
    expect(check.outliers.map((o) => o.kg)).toEqual([61, 60.6]);
  });

  it("day-to-day swings and a steady cut are not mistakes", () => {
    expect(checkWeighIns([w(6, 81.9), w(5, 80.4), w(4, 82.1), w(3, 80.2), w(2, 81.6), w(1, 80.3), w(0, 82)]).outliers).toEqual([]);
    const cut = Array.from({ length: 13 }, (_, i) => w(84 - i * 7, Math.round((95 - i * 0.9) * 10) / 10));
    expect(checkWeighIns(cut)).toMatchObject({ outliers: [], conflict: null });
  });

  it("with too few to tell which is wrong, the last two are reported as disagreeing and both are kept", () => {
    const check = checkWeighIns([w(10, 81.5), w(0, 180)]);
    expect(check.outliers).toEqual([]);
    expect(check.kept).toHaveLength(2);
    expect(check.conflict).toMatchObject({ earlier: { kg: 81.5 }, later: { kg: 180 }, days: 10 });
    // A large change over months, or a believable one over weeks, is not a disagreement.
    expect(checkWeighIns([w(200, 120), w(0, 82)]).conflict).toBeNull();
    expect(checkWeighIns([w(39, 70), w(1, 90)]).conflict).toBeNull();
    expect(checkWeighIns([w(30, 84), w(0, 81)]).conflict).toBeNull();
  });
});

describe("a weight the member weighs in at again is not a typing mistake", () => {
  const on = (date: string, kg: number) => ({ date, kg });
  const w = (daysAgo: number, kg: number) => on(addDays(TODAY, -daysAgo), kg);
  const FALL = [on("2026-11-16", 70), on("2026-11-18", 70.2), on("2026-11-20", 69.8), on("2026-12-07", 62.8)];

  it("a fast loss that may be real: the newest weigh-in is doubted, and what it would mean is worked out", () => {
    const check = checkWeighIns(FALL);
    expect(check.outliers.map((o) => o.kg)).toEqual([62.8]);
    expect(check.kept).toEqual(FALL.slice(0, 3));
    // 69.8 kg on 20 November to 62.8 kg on 7 December: 7 kg in 17 days is 2.88 kg a week, 4.1% of 69.8 kg.
    expect(check.newestDoubted).toEqual({ weighIn: check.outliers[0], lastKept: FALL[2], days: 17, changeKg: -7, changePct: -10, perWeekKg: -2.88, perWeekPct: -4.1 });
    expect(check.newestDoubted!.weighIn).toBe(check.outliers[0]);
    expect(check.newestDoubted!.lastKept).toBe(FALL[2]);
    expect(check.conflict).toBeNull();
  });

  it("the second weigh-in at the new weight settles it: nothing is doubted, before or after", () => {
    const two = checkWeighIns([...FALL, on("2026-12-08", 62.5)]);
    expect(two.outliers).toEqual([]);
    expect(two.kept.map((k) => k.kg)).toEqual([70, 70.2, 69.8, 62.8, 62.5]);
    expect(two.newestDoubted).toBeNull();
    // With a third, the earlier weigh-ins are not the "mistakes" instead.
    const three = checkWeighIns([...FALL, on("2026-12-08", 62.5), on("2026-12-09", 62.6)]);
    expect(three).toMatchObject({ outliers: [], conflict: null, newestDoubted: null });
    expect(three.kept).toHaveLength(6);
    expect(WEIGH_IN_AGREE_PCT).toBe(5);
  });

  it("a doubted weigh-in that is not the newest raises no such note", () => {
    const check = checkWeighIns([w(20, 81.2), w(14, 81), w(9, 80.8), w(4, 178), w(1, 80.6)]);
    expect(check.outliers.map((o) => o.kg)).toEqual([178]);
    expect(check.newestDoubted).toBeNull();
    // A gain is worked out the same way: 80.7 kg a week ago, 178 kg today, is 97.3 kg a week, 120.6% of 80.7 kg.
    const up = checkWeighIns([w(20, 81.2), w(14, 81), w(9, 80.8), w(7, 80.7), w(0, 178)]);
    expect(up.newestDoubted).toMatchObject({ weighIn: { kg: 178 }, lastKept: { kg: 80.7 }, days: 7, changeKg: 97.3, changePct: 120.6, perWeekKg: 97.3, perWeekPct: 120.6 });
  });

  it("two runs that can't both be right are reported as disagreeing: all are kept, none is called a mistake", () => {
    // Three days of pounds in the kilogram field, then three in kilograms.
    const runs = [on("2026-11-27", 180), on("2026-11-29", 181), on("2026-12-01", 180.5), on("2026-12-03", 82), on("2026-12-05", 81.8), on("2026-12-07", 81.9)];
    const check = checkWeighIns(runs);
    expect(check.outliers).toEqual([]);
    expect(check.kept).toEqual(runs);
    expect(check.conflict).toEqual({ earlier: runs[2], later: runs[3], diffPct: 120.1, days: 2, lastTwo: false });
    expect(check.newestDoubted).toBeNull();
  });

  it("with only two weigh-ins the disagreement is between the last two", () => {
    expect(checkWeighIns([w(10, 81.5), w(0, 180)]).conflict).toEqual({ earlier: w(10, 81.5), later: w(0, 180), diffPct: 120.9, days: 10, lastTwo: true });
    // The same figure twice on one day, one of them in the wrong unit.
    expect(checkWeighIns([w(0, 81.5), w(0, 180)]).conflict).toMatchObject({ days: 0, lastTwo: true });
  });

  it("a disagreement more than 90 days before the newest weigh-in is no longer reported", () => {
    const old = [w(120, 180), w(119, 181)];
    const now = [w(21, 82), w(14, 81.8), w(7, 81.9), w(0, 81.7)];
    expect(checkWeighIns([...old, ...now])).toMatchObject({ outliers: [], conflict: null });
    expect(checkWeighIns([w(80, 180), w(79, 181), ...now]).conflict).toMatchObject({ earlier: { kg: 181 }, later: { kg: 82 }, lastTwo: false });
  });

  it("someone else on the scale two days running is reported as a disagreement, never used silently", () => {
    const check = checkWeighIns([w(15, 80), w(12, 80.4), w(10, 61), w(9, 60.6), w(8, 80.1), w(5, 79.8)]);
    expect(check.outliers).toEqual([]);
    expect(check.conflict).toMatchObject({ earlier: { kg: 60.6 }, later: { kg: 80.1 } });
  });

  it("when no weigh-in agrees with any other, none is singled out and none is thrown away", () => {
    const check = checkWeighIns([w(21, 60), w(14, 70), w(7, 80), w(0, 90)]);
    expect(check.outliers).toEqual([]);
    expect(check.kept.map((k) => k.kg)).toEqual([60, 70, 80, 90]);
    // With figures that far apart the last two are also reported as disagreeing.
    expect(checkWeighIns([w(21, 81), w(14, 178), w(7, 18), w(0, 60)])).toMatchObject({ outliers: [], conflict: { earlier: { kg: 18 }, later: { kg: 60 } } });
  });

  it("real weigh-ins are left alone", () => {
    // 2% a week for ten weeks.
    const fast = Array.from({ length: 10 }, (_, i) => w(63 - i * 7, Math.round(100 * 0.98 ** i * 10) / 10));
    expect(checkWeighIns(fast)).toMatchObject({ outliers: [], conflict: null, newestDoubted: null });
    expect(checkWeighIns(fast).kept).toEqual(fast);
    // Morning and evening, 2% apart, every day for a week.
    const twiceADay = Array.from({ length: 7 }, (_, i) => [w(6 - i, 80), w(6 - i, 81.6)]).flat();
    expect(checkWeighIns(twiceADay)).toMatchObject({ outliers: [], conflict: null, newestDoubted: null });
    // A drop of 8 kg overnight (a birth), held the next day.
    expect(checkWeighIns([w(12, 78.5), w(9, 78.6), w(6, 78.4), w(3, 78.7), w(1, 70.5), w(0, 70.2)])).toMatchObject({ outliers: [], conflict: null, newestDoubted: null });
    // Every ten days, one of them in pounds: the same weigh-in is left out whatever else is in the list.
    const tenDays = [w(47, 81.2), w(37, 81), w(27, 178), w(17, 81), w(7, 80.8)];
    expect(checkWeighIns(tenDays).outliers.map((o) => o.kg)).toEqual([178]);
    // A pound member who typed kilograms: 81.6 read as pounds is stored as 37 kg.
    expect(checkWeighIns([w(12, 81.4), w(8, 81.1), w(5, 37), w(2, 81), w(0, 80.7)]).outliers.map((o) => o.kg)).toEqual([37]);
  });

  it("empty, single, unusable and out-of-order entries", () => {
    expect(checkWeighIns([])).toEqual({ outliers: [], kept: [], conflict: null, newestDoubted: null });
    expect(checkWeighIns([w(0, 81)])).toEqual({ outliers: [], kept: [w(0, 81)], conflict: null, newestDoubted: null });
    expect(checkWeighIns([w(3, 0), w(2, Number.NaN), w(1, -80), w(0, 81)]).kept).toEqual([w(0, 81)]);
    const mixed = [w(1, 80.6), w(14, 81), w(4, 178), w(20, 81.2), w(9, 80.8)];
    expect(checkWeighIns(mixed).kept.map((k) => k.kg)).toEqual([81.2, 81, 80.8, 80.6]);
  });
});

// --------------------------------------------------------------------------- where the app and the coach use them

/**
 * Ten weekly bench sessions creeping from 100 to 105 kg × 5, with 225 × 5 logged six weeks ago (the member reads
 * kilograms and typed their old pound figure). The sets carry database ids, as sets read from the log do: the review
 * and the coach's context are told which sets are doubted by id.
 */
const BENCH: AnalysisSession[] = withSetIds(weekly([[s(100, 5)], [s(100, 5)], [s(102.5, 5)], [s(102.5, 5)], [s(225, 5), s(225, 5)], [s(102.5, 5)], [s(102.5, 5)], [s(105, 5)], [s(105, 5)], [s(105, 5)]]), "bench");
const MISTAKE = BENCH[4]!.date;
const CLEAN: AnalysisSession[] = BENCH.map((x, i) => (i === 4 ? { ...x, sets: [s(102.5, 5), s(102.5, 5)] } : x));
const bench = { slug: "bench-press", name: "Bench Press", primaryMuscles: ["chest"], secondaryMuscles: ["triceps"], category: "strength", equipment: ["barbell"] };

describe("analyze_lift_progress leaves a doubted set out and says so", () => {
  const run = (sessions: AnalysisSession[], units: "metric" | "imperial" = "metric") =>
    analyzeLiftProgress({ exercise: { slug: "bench-press", name: "Bench Press" }, today: TODAY, weeks: 12, units, sessions, program: null, sleep: null, checkins: [] });

  it("the mistyped set is not the record, and no plateau is measured from it", () => {
    const a = run(BENCH);
    expect(a.records).toMatchObject({ best_e1rm: 122.5, best_e1rm_date: BENCH[7]!.date, heaviest_set: 105 });
    expect(a.findings.map((f) => f.id)).toContain("possible_logging_error");
    expect(a.findings.map((f) => f.id)).not.toContain("plateau");
    expect(a.findings.find((f) => f.id === "possible_logging_error")!.evidence).toBe(
      `${MISTAKE}: 225 kg × 5 is logged (2 sets), an estimated 1-rep max of 262.5 kg against a best of 122.5 kg in the other sessions. It is left out of every load, estimate and record here in case it was mistyped.`,
    );
    expect(a.possible_logging_errors).toEqual([{ date: MISTAKE, logged: "225 kg × 5", sets: 2, estimated_1rm: 262.5, best_of_other_sessions: 122.5 }]);
    expect(a.weekly.every((wk) => wk.best_e1rm == null || wk.best_e1rm <= 122.5)).toBe(true);
    expect(a.rules).toContain("possible_logging_error");
  });

  it("the sets were still done: they count as sets and for effort", () => {
    const a = run(BENCH);
    const week = a.weekly.find((wk) => wk.week_start <= MISTAKE && addDays(wk.week_start, 6) >= MISTAKE)!;
    expect(week).toMatchObject({ sessions: 1, hard_sets: 2, avg_rpe: 8, best_e1rm: null });
    expect(a.sessions_in_window).toBe(10);
  });

  it("everything else reads exactly as it would had the set been logged correctly", () => {
    const a = run(BENCH);
    const b = run(CLEAN);
    expect(b.possible_logging_errors).toEqual([]);
    expect(b.findings.map((f) => f.id)).not.toContain("possible_logging_error");
    expect(a.records).toEqual(b.records);
    expect(a.e1rm).toEqual(b.e1rm);
    expect(a.findings.filter((f) => f.id !== "possible_logging_error")).toEqual(b.findings);
  });

  it("a pound member is told in pounds", () => {
    const lb = (n: number) => toKg(n, "imperial");
    const sessions = weekly([[s(lb(220), 5)], [s(lb(220), 5)], [s(lb(225), 5)], [s(lb(225), 5)], [s(lb(2250), 5)], [s(lb(225), 5)], [s(lb(230), 5)]]);
    const a = run(sessions, "imperial");
    expect(a.possible_logging_errors).toEqual([{ date: sessions[4]!.date, logged: "2250 lb × 5", sets: 1, estimated_1rm: 2625, best_of_other_sessions: 268.3 }]);
    expect(a.records.best_e1rm).toBe(268.3);
  });
});

describe("the training review does not recommend a reset for a stall that never happened", () => {
  const input = (sessions: AnalysisSession[]): ReviewInput => ({
    today: TODAY,
    units: "metric",
    goal: "build_strength",
    goalChangedAfterProgramStart: false,
    // The review reads the last eight weeks.
    workouts: sessions.slice(2).map((x) => ({ date: x.date, exercises: [{ ...bench, sets: x.sets }] })),
    // Which sets are doubted is judged from the lift's whole history and handed to the review with its input.
    liftChecks: checksFor("bench-press", sessions, TODAY),
    program: null,
    checkins: [],
    targets: {},
    decided: new Set(),
  });

  it("no plateau, no reset, and the entry is named for the member to check", () => {
    const r = analyzeTraining(input(BENCH));
    const lift = r.lifts.find((l) => l.slug === "bench-press")!;
    expect(lift).toMatchObject({ plateau: false, bestE1rmKg: 122.5, lastE1rmKg: 122.5, sessions: 7 });
    expect(r.recommendations.filter((x) => x.kind === "plateau")).toEqual([]);
    expect(r.dataGaps).toContain(
      `Bench Press on ${MISTAKE} has 225 kg × 5 logged, an estimated 1-rep max of 262.5 kg against a best of 122.5 kg in your other sessions. In case it was mistyped it is left out of this review: open that workout to check it.`,
    );
    // The coach is given the same review, gap included.
    const forCoach = describeReviewForCoach(r, "metric");
    expect(forCoach.data_gaps.some((g) => g.includes("225 kg × 5"))).toBe(true);
    expect(forCoach.lifts.find((l) => l.slug === "bench-press")).toMatchObject({ e1rm_best: "122.5 kg" });
  });

  it("a correctly logged history has no such note", () => {
    expect(analyzeTraining(input(CLEAN)).dataGaps.some((g) => g.includes("mistyped"))).toBe(false);
  });

  it("the review does not judge its own eight weeks: without a verdict it leaves nothing out", () => {
    const r = analyzeTraining({ ...input(BENCH), liftChecks: null });
    expect(r.dataGaps.some((g) => g.includes("mistyped"))).toBe(false);
    expect(r.lifts.find((l) => l.slug === "bench-press")).toMatchObject({ bestE1rmKg: 262.5 });
  });
});

describe("the coach's own context", () => {
  const workouts: SnapshotWorkout[] = BENCH.map((x) => ({
    date: x.date,
    name: "Upper",
    volumeKg: 0,
    exercises: [{ slug: "bench-press", name: "Bench Press", skipped: false, skipReason: null, sets: x.sets.map((y) => ({ ...y, seconds: null })) }],
  })).reverse();

  // Judged from the lift's whole history when the snapshot is loaded, and handed to the formatting as data.
  const liftChecks = checksFor("bench-press", BENCH, TODAY);

  it("the trend leaves the doubted sets out", () => {
    const left = doubtedSetIds(liftChecks);
    const doubted = workouts.flatMap((wo) => wo.exercises.flatMap((e) => e.sets.filter((x) => left.has(x.id!)).map((x) => `${e.name} ${wo.date} ${x.weightKg}×${x.reps}`)));
    expect(doubted).toEqual([`Bench Press ${MISTAKE} 225×5`, `Bench Press ${MISTAKE} 225×5`]);
    // 105 kg × 5 was first reached three sessions back and matched since: the best is that first session, not the 225.
    expect(liftTrends(workouts, left)[0]).toMatchObject({ slug: "bench-press", sessions: 9, bestE1rmKg: 122.5, lastE1rmKg: 122.5, sessionsSinceBest: 2 });
  });

  it("the workouts shown are not judged by themselves: without a verdict nothing is left out", () => {
    expect(liftTrends(workouts)[0]).toMatchObject({ sessions: 10, bestE1rmKg: 262.5 });
    expect(formatAthleteContext({ ...athleteFixture(), workouts })).not.toContain("Possible logging mistakes");
  });

  it("the entry is named, not shown as a top set, and the coach is told how to handle it", () => {
    const text = formatAthleteContext({ ...athleteFixture(), workouts, liftChecks });
    expect(text).toContain(`Possible logging mistakes, left out of the top sets and trends here: Bench Press ${MISTAKE} 225 kg×5 @8 [262.5 kg, against a best of 122.5 kg in their other sessions].`);
    expect(text).toContain(`- ${MISTAKE} Upper: Bench Press 2s (see possible logging mistakes)`);
    expect(text).not.toContain("top 225 kg×5");
    expect(TOOL_GUIDANCE).toContain("Records that look wrong");
    expect(TOOL_GUIDANCE).toContain("don't say it is certainly wrong");
  });

  it("a mistyped weigh-in is not the bodyweight trend", () => {
    const wi = (daysAgo: number, kg: number) => ({ date: addDays(TODAY, -daysAgo), kg });
    const weights = [wi(20, 81.2), wi(14, 81), wi(9, 80.8), wi(4, 80.7), wi(0, 178)];
    expect(bodyweightTrend(weights, TODAY)).toMatchObject({ latestKg: 80.7, changeKg: -0.5 });
    const text = formatAthleteContext({ ...athleteFixture(), today: TODAY, weights });
    expect(text).toContain(`Possible weigh-in mistakes, left out of the trend (ask the member to check them; they may be real): 178 kg on ${TODAY} against about 80.9 kg around it.`);
    const two = formatAthleteContext({ ...athleteFixture(), today: TODAY, weights: [wi(10, 81.5), wi(0, 180)] });
    expect(two).toContain(`Bodyweight: the last two weigh-ins can't both be right (81.5 kg on ${addDays(TODAY, -10)}, 180 kg on ${TODAY})`);
    expect(two).not.toContain("Bodyweight trend:");
  });
});

describe("analyze_nutrition and a mistyped weigh-in", () => {
  const food = (daysAgo: number, mealType: FoodLogItem["mealType"]): FoodLogItem => ({ date: addDays(TODAY, -daysAgo), mealType, name: "Chicken and rice", calories: 800, protein: 50, carbs: 80, fat: 20 });
  const items = [0, 1, 2, 3].flatMap((d) => [food(d, "breakfast"), food(d, "lunch"), food(d, "dinner")]);
  const wi = (daysAgo: number, kg: number) => ({ date: addDays(TODAY, -daysAgo), kg });
  const run = (weights: { date: string; kg: number }[]) =>
    analyzeNutrition({ today: TODAY, days: 14, units: "metric", items, targets: { calories: 2400, protein_g: 150, water_ml: 2500, isEstimate: false }, water: [], weights });

  it("protein per kilogram uses the bodyweight, not the mistake", () => {
    const a = run([wi(20, 81.2), wi(14, 81), wi(9, 80.8), wi(4, 80.6), wi(0, 178)]);
    // 150 g at 80.6 kg is 1.9 g/kg; at the mistyped 178 kg it read 0.8 g/kg and was reported as low protein.
    expect(a.protein_per_kg).toMatchObject({ value: 1.9, bodyweight: 80.6, weighed_on: addDays(TODAY, -4) });
    expect(a.findings.map((f) => f.code)).toContain("possible_weigh_in_error");
    expect(a.findings.map((f) => f.code)).not.toContain("low_protein_per_kg");
    expect(a.findings.map((f) => f.code)).not.toContain("fast_weight_gain");
    expect(a.weigh_ins_left_out).toEqual([{ date: TODAY, weight: 178, usual_around_it: 80.9, unit: "kg" }]);
    expect(a.weight_trend).toMatchObject({ entries: 4, last: { weight: 80.6 } });
  });

  it("when the last two weigh-ins disagree and nothing says which is wrong, no figure is built on either", () => {
    const a = run([wi(10, 81.5), wi(0, 180)]);
    expect(a.protein_per_kg).toBeNull();
    expect(a.weight_trend).toMatchObject({ change_per_week: null, source: "recorded weigh-ins; no trend while the last two disagree" });
    expect(a.findings.find((f) => f.code === "weigh_ins_disagree")!.evidence).toBe(`81.5 kg on ${addDays(TODAY, -10)} and 180 kg on ${TODAY}, 10 days apart.`);
    expect(a.missing).toContain("a bodyweight to rely on (the last two weigh-ins disagree)");
  });

  it("ordinary weigh-ins are untouched", () => {
    const a = run([wi(20, 81.2), wi(14, 81), wi(9, 80.8), wi(4, 80.6), wi(0, 80.4)]);
    expect(a.weigh_ins_left_out).toEqual([]);
    expect(a.findings.map((f) => f.code).filter((c) => c.includes("weigh_in"))).toEqual([]);
    expect(a.protein_per_kg).toMatchObject({ value: 1.9, bodyweight: 80.4 });
  });
});

describe("the longer view of a lift comes from the whole log", () => {
  const run = (sessions: AnalysisSession[], weeks = 12) =>
    analyzeLiftProgress({ exercise: { slug: "back-squat", name: "Back Squat" }, today: TODAY, weeks, units: "metric", sessions, program: null, sleep: null, checkins: [] });
  /** A session every week for 60 weeks: 100 kg × 5 rising 2.5 kg every fourth week. */
  const year = Array.from({ length: 60 }, (_, i) => ({ date: addDays(TODAY, -(59 - i) * 7), sets: [s(100 + Math.floor(i / 4) * 2.5, 5)] }));

  it("best e1RM by 13-week block, oldest first, and the change between the first and last", () => {
    const a = run(year);
    expect(a.long_term.first_session).toBe(year[0]!.date);
    expect(a.long_term.blocks.map((b) => b.sessions)).toEqual([8, 13, 13, 13, 13]);
    // 100 → 135 kg × 5 over the 60 weeks. By hand: the blocks end at sessions 8, 21, 34, 47 and 60, at 102.5, 112.5,
    // 120, 127.5 and 135 kg × 5, and an e1RM is the load × (1 + 5/30).
    expect(a.long_term.blocks.map((b) => b.best_e1rm)).toEqual([119.6, 131.3, 140, 148.8, 157.5]);
    expect(a.long_term.blocks.at(-1)).toMatchObject({ to: TODAY, from: addDays(TODAY, -90) });
    expect(a.long_term.change_pct).toBe(31.7);
    // The window asked for is still 12 weeks; the longer view does not change it.
    expect(a.window.weeks).toBe(12);
    expect(a.sessions_in_window).toBe(12);
  });

  it("a lift started seven weeks ago has one block and no long-term change", () => {
    const a = run(year.slice(-7));
    expect(a.long_term.blocks).toHaveLength(1);
    expect(a.long_term.change_pct).toBeNull();
  });

  it("a lift never logged has no blocks, and a doubted set is not a block's best", () => {
    expect(run([]).long_term).toMatchObject({ first_session: null, blocks: [], change_pct: null });
    const a = analyzeLiftProgress({ exercise: { slug: "bench-press", name: "Bench Press" }, today: TODAY, weeks: 12, units: "metric", sessions: BENCH, program: null, sleep: null, checkins: [] });
    expect(a.long_term.blocks.map((b) => b.best_e1rm)).toEqual([122.5]);
  });
});

describe("a heavy day beside an easy day, and a session typed in pounds, as the member sees them", () => {
  const squat = { slug: "back-squat", name: "Back Squat", primaryMuscles: ["quadriceps"], secondaryMuscles: ["glutes"], category: "strength", equipment: ["barbell", "rack"] };
  const progress = (sessions: AnalysisSession[]) =>
    analyzeLiftProgress({ exercise: { slug: "back-squat", name: "Back Squat" }, today: TODAY, weeks: 12, units: "metric", sessions, program: null, sleep: null, checkins: [] });
  const review = (sessions: AnalysisSession[]) => {
    const logged = withSetIds(sessions, "squat");
    return analyzeTraining({
      today: TODAY,
      units: "metric",
      goal: "build_strength",
      goalChangedAfterProgramStart: false,
      // The review reads the last eight weeks.
      workouts: logged.filter((x) => x.date >= addDays(TODAY, -56)).map((x) => ({ date: x.date, exercises: [{ ...squat, sets: x.sets }] })),
      // Which sets are doubted is judged from the lift's whole history and handed to the review with its input.
      liftChecks: checksFor("back-squat", logged, TODAY),
      program: null,
      checkins: [],
      targets: {},
      decided: new Set(),
    });
  };

  it("the heavy days are the record: no plateau and no reset", () => {
    const sessions = heavyAndEasy(() => s(55, 10));
    const a = progress(sessions);
    // 117.5 kg × 5 last Friday is an estimated 137.1 kg.
    expect(a.records).toMatchObject({ best_e1rm: 137.1, best_e1rm_date: addDays(TODAY, -3), heaviest_set: 117.5 });
    expect(a.possible_logging_errors).toEqual([]);
    expect(a.findings.map((f) => f.id)).not.toContain("plateau");
    const r = review(sessions);
    expect(r.lifts.find((l) => l.slug === "back-squat")).toMatchObject({ plateau: false, bestE1rmKg: 137.08 });
    expect(r.recommendations.filter((x) => x.kind === "plateau")).toEqual([]);
    expect(r.dataGaps.some((g) => g.includes("mistyped"))).toBe(false);
  });

  it("no set of the session typed in pounds is the member's best", () => {
    const a = progress(RAMPED_IN_POUNDS);
    // The best is this week's 125 kg × 5 (145.8 kg), not the 175 × 5 ramp-up set of the doubted session (204.2 kg).
    expect(a.records).toMatchObject({ best_e1rm: 145.8, best_e1rm_date: TODAY, heaviest_set: 125 });
    expect(a.records).toEqual(progress(RAMPED).records);
    expect(a.findings.map((f) => f.id)).not.toContain("plateau");
    expect(a.possible_logging_errors[0]).toMatchObject({ date: "2026-10-26", logged: "245 kg × 5" });
    const r = review(RAMPED_IN_POUNDS);
    expect(r.lifts.find((l) => l.slug === "back-squat")).toMatchObject({ plateau: false, bestE1rmKg: 145.83 });
    expect(r.recommendations.filter((x) => x.kind === "plateau")).toEqual([]);
  });

  it("the session typed in pounds is one entry, naming its best set and counting the others", () => {
    const a = progress(RAMPED_IN_POUNDS);
    // 245 kg × 5 is an estimated 285.8 kg; the 175 and 135 kg sets (204.2 and 157.5 kg) are above the real best too.
    expect(a.possible_logging_errors).toEqual([{ date: "2026-10-26", logged: "245 kg × 5", sets: 1, more_sets_left_out: 2, estimated_1rm: 285.8, best_of_other_sessions: 145.8 }]);
    expect(a.findings.filter((f) => f.id === "possible_logging_error").map((f) => f.evidence)).toEqual([
      "2026-10-26: 245 kg × 5 is logged, an estimated 1-rep max of 285.8 kg against a best of 145.8 kg in the other sessions; 2 more sets that day are above that best too. They are left out of every load, estimate and record here in case they were mistyped.",
    ]);
    expect(review(RAMPED_IN_POUNDS).dataGaps.filter((g) => g.includes("mistyped"))).toEqual([
      "Back Squat on 2026-10-26 has 245 kg × 5 logged, and 2 more sets that day above your other sessions, an estimated 1-rep max of 285.8 kg against a best of 145.8 kg in your other sessions. In case they were mistyped they are left out of this review: open that workout to check them.",
    ]);
  });
});
