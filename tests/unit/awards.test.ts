import { describe, expect, it } from "vitest";
import { computeAchievements, emptyStats, type AchievementStats } from "@/lib/domain/achievements";
import { awardsToRecord, AWARD_RULE_VERSION, badgeAwardId, earnedAwards, evidencedStats, PERMANENT_PER_DAY, rankAwardId, withStoredBadges, withStoredRanks, type AwardEvidence, type StoredAward } from "@/lib/domain/awards";
import { addDays } from "@/lib/domain/dates";
import { allRankProgress } from "@/lib/domain/ranks";

/**
 * Permanent awards (founder decision C, Phase 2): what is recorded, what the evidence rule keeps out, and how a
 * recorded award is shown when the history behind it is gone.
 */
const TODAY = "2026-12-02";
const START = "2026-06-01";

/** `n` workouts, one a day from START, each entered on the day it happened (a member logging as they go). */
function daily(n: number): { stats: AchievementStats; evidence: AwardEvidence } {
  const stats = emptyStats();
  const evidence: AwardEvidence = { workouts: {}, prs: [], foodDays: {}, weightDates: {}, programsCompleted: [], photoDates: [], faithDays: {} };
  for (let i = 0; i < n; i++) {
    const date = addDays(START, i);
    stats.workouts.push({ sessionId: `s${i}`, date, startHour: 18, volumeKg: 1000, startedAt: `${date}T18:00:00Z` });
    evidence.workouts[`s${i}`] = date;
  }
  return { stats, evidence };
}
const ranksOf = (s: AchievementStats) => allRankProgress({ workoutDates: s.workouts.map((w) => w.date), foodDays: s.foodDays, faithDays: s.faithDays });
const stored = (awardId: string, earnedOn: string, kind: "rank" | "achievement" = "achievement"): StoredAward => ({ awardId, kind, level: 1, milestone: "x", earnedOn });

describe("what is recorded", () => {
  it("names each award once, in a form the database also checks", () => {
    expect(badgeAwardId("workouts-10")).toBe("badge:workouts-10");
    expect(rankAwardId("faith", 9)).toBe("rank:faith:9");
    for (const id of [badgeAwardId("streak-26w"), rankAwardId("fitness", 1)]) expect(id).toMatch(/^(rank|badge):[a-z0-9:_-]{1,60}$/);
    expect(AWARD_RULE_VERSION).toBeGreaterThanOrEqual(1);
  });

  it("records what the same engine as the screens says is earned, with the date it was earned and what was reached", () => {
    const { stats } = daily(10);
    const awards = earnedAwards(stats, TODAY);
    const byId = Object.fromEntries(awards.map((a) => [a.awardId, a]));
    // Exactly the badges and ranks the screens would show as earned.
    const shown = [...computeAchievements(stats, TODAY).filter((b) => b.earned).map((b) => badgeAwardId(b.id)), ...ranksOf(stats).flatMap((p) => p.ranks.filter((r) => r.earned).map((r) => rankAwardId(r.category, r.level)))];
    expect(awards.map((a) => a.awardId).sort()).toEqual(shown.sort());
    expect(byId["badge:first-workout"]).toMatchObject({ kind: "achievement", level: 1, earnedOn: START });
    expect(byId["badge:workouts-10"]).toMatchObject({ kind: "achievement", level: 1, milestone: "Showing Up", earnedOn: addDays(START, 9) });
    expect(byId["rank:fitness:1"]).toMatchObject({ kind: "rank", level: 1, milestone: "Foundation: 1 workout", earnedOn: START });
    expect(byId["rank:fitness:2"]).toMatchObject({ kind: "rank", level: 2, milestone: "Faithful: 10 workouts", earnedOn: addDays(START, 9) });
    expect(byId["rank:fitness:3"]).toBeUndefined();
    expect(byId["badge:workouts-25"]).toBeUndefined();
  });

  it("only asks for awards that are not recorded yet, so nothing is awarded twice", () => {
    const earned = earnedAwards(daily(10).stats, TODAY);
    const already = earned.filter((a) => a.awardId !== "badge:workouts-10");
    expect(awardsToRecord(earned, already).map((a) => a.awardId)).toEqual(["badge:workouts-10"]);
    expect(awardsToRecord(earned, earned)).toEqual([]);
  });
});

describe("the evidence rule: only activity entered at a believable pace is made permanent", () => {
  it("counts everything for a member who logs as they go", () => {
    const { stats, evidence } = daily(30);
    expect(evidencedStats(stats, evidence).workouts).toHaveLength(30);
  });

  it("counts at most three workouts entered on one day, however they are dated", () => {
    // 600 workouts back-dated over two years, all entered this afternoon.
    const stats = emptyStats();
    const evidence: AwardEvidence = { workouts: {}, prs: [], foodDays: {}, weightDates: {}, programsCompleted: [], photoDates: [], faithDays: {} };
    for (let i = 0; i < 600; i++) {
      const date = addDays("2025-01-01", i);
      stats.workouts.push({ sessionId: `b${i}`, date, startHour: 18, volumeKg: 500, startedAt: `${date}T18:00:00Z` });
      evidence.workouts[`b${i}`] = TODAY;
    }
    // The screens still show the progress (they use the full history)...
    expect(computeAchievements(stats, TODAY).find((b) => b.id === "workouts-100")!.earned).toBe(true);
    // ...but only three of the six hundred are evidence, so nothing beyond the first workout is made permanent.
    const kept = evidencedStats(stats, evidence);
    expect(kept.workouts).toHaveLength(PERMANENT_PER_DAY);
    const permanent = earnedAwards(kept, TODAY).map((a) => a.awardId);
    expect(permanent).toContain("badge:first-workout");
    expect(permanent).not.toContain("badge:workouts-10");
    expect(permanent).not.toContain("rank:fitness:2");
  });

  it("applies the same limit to food days, weigh-ins, photos and days of faith practice", () => {
    const stats = emptyStats();
    const days = Array.from({ length: 40 }, (_, i) => addDays("2026-01-01", i));
    stats.foodDays = [...days, ...days]; // two meals a day
    stats.weightDates = days;
    stats.faithDays = days;
    stats.photoDates = days.slice(0, 5);
    const all = Object.fromEntries(days.map((d) => [d, TODAY]));
    const kept = evidencedStats(stats, { workouts: {}, prs: [], foodDays: all, weightDates: all, programsCompleted: [], photoDates: days.slice(0, 5).map(() => TODAY), faithDays: all });
    expect(kept.foodDays).toHaveLength(3);
    expect(kept.weightDates).toHaveLength(3);
    expect(kept.faithDays).toHaveLength(3);
    expect(kept.photoDates).toHaveLength(3);
    // Entered a day at a time, all forty count.
    const own = Object.fromEntries(days.map((d) => [d, d]));
    const honest = evidencedStats(stats, { workouts: {}, prs: [], foodDays: own, weightDates: own, programsCompleted: [], photoDates: days.slice(0, 5), faithDays: own });
    expect(honest.foodDays).toHaveLength(40);
    expect(honest.faithDays).toHaveLength(40);
  });

  it("a record counts when the workout it was set in counts; a history with no evidence counts for nothing", () => {
    const { stats, evidence } = daily(2);
    stats.prs = [
      { sessionId: "s0", exerciseId: "squat", recordType: "max_weight", achievedAt: `${START}T18:30:00Z`, date: START },
      { sessionId: "gone", exerciseId: "bench", recordType: "max_weight", achievedAt: `${START}T18:40:00Z`, date: START },
    ];
    evidence.prs = [START, START];
    expect(evidencedStats(stats, evidence).prs.map((p) => p.exerciseId)).toEqual(["squat"]);
    const none: AwardEvidence = { workouts: {}, prs: [], foodDays: {}, weightDates: {}, programsCompleted: [], photoDates: [], faithDays: {} };
    const blank = evidencedStats(stats, none);
    expect(blank.workouts).toEqual([]);
    expect(earnedAwards(blank, TODAY)).toEqual([]);
  });
});

describe("a recorded award stays earned when the history behind it is deleted", () => {
  it("keeps a badge unlocked with its original date, and shows today's real progress beside it", () => {
    // Ten workouts earned the badge; the member then deleted four of them.
    const now = daily(6).stats;
    const computed = computeAchievements(now, TODAY);
    expect(computed.find((b) => b.id === "workouts-10")!.earned).toBe(false);
    const shown = withStoredBadges(computed, [stored("badge:workouts-10", addDays(START, 9)), stored("badge:first-workout", START)]);
    const ten = shown.find((b) => b.id === "workouts-10")!;
    expect(ten).toMatchObject({ earned: true, earnedAt: addDays(START, 9), current: 6, target: 10 });
    // A badge that was never recorded is exactly what history says.
    expect(shown.find((b) => b.id === "workouts-25")).toEqual(computed.find((b) => b.id === "workouts-25"));
  });

  it("keeps a rank, and works out the current rank, the next one and the bar from what is still earned", () => {
    const empty = ranksOf(emptyStats());
    expect(empty.find((p) => p.category === "fitness")!.current).toBeNull();
    const shown = withStoredRanks(empty, [stored("rank:fitness:1", START, "rank"), stored("rank:fitness:2", addDays(START, 9), "rank"), stored("rank:fitness:3", addDays(START, 24), "rank")]);
    const fitness = shown.find((p) => p.category === "fitness")!;
    expect(fitness.current).toMatchObject({ level: 3, name: "Endurance", earned: true, earnedAt: addDays(START, 24) });
    expect(fitness.next).toMatchObject({ level: 4, earned: false });
    // The count is honest (nothing left in the history), so the bar toward the next rank starts again at zero.
    expect(fitness.count).toBe(0);
    expect(fitness.percentToNext).toBe(0);
    // Other ladders are untouched.
    expect(shown.find((p) => p.category === "food")).toEqual(empty.find((p) => p.category === "food"));
  });

  it("changes nothing for a member whose history still earns everything recorded, except that the recorded date is the one shown", () => {
    const { stats } = daily(10);
    const computed = computeAchievements(stats, TODAY);
    const recorded = earnedAwards(stats, TODAY);
    expect(withStoredBadges(computed, recorded)).toEqual(computed);
    expect(withStoredRanks(ranksOf(stats), recorded)).toEqual(ranksOf(stats));
  });
});
