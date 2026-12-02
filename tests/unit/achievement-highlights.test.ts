import { describe, expect, it } from "vitest";
import { achievementHighlights, formatBadgeRemaining, visibleBadges } from "@/lib/domain/achievement-highlights";
import { computeAchievements, type AchievementStats } from "@/lib/domain/achievements";
import { allRankProgress } from "@/lib/domain/ranks";

const day = (n: number) => new Date(Date.UTC(2026, 8, 1) + n * 86400000).toISOString().slice(0, 10);

function stats(workouts: number, foodDays: number, faithDays: number): AchievementStats {
  return {
    workouts: Array.from({ length: workouts }, (_, i) => ({ sessionId: `s${i}`, startedAt: `${day(i * 2)}T12:00:00Z`, date: day(i * 2), startHour: 12, volumeKg: 1000 })),
    prs: [],
    foodDays: Array.from({ length: foodDays }, (_, i) => day(i)),
    weightDates: [],
    programsCompleted: [],
    photoDates: [],
    faithDays: Array.from({ length: faithDays }, (_, i) => day(i)),
  };
}

function build(workouts: number, foodDays: number, faithDays: number) {
  const s = stats(workouts, foodDays, faithDays);
  const today = day(120);
  const badges = computeAchievements(s, today);
  const ranks = allRankProgress({ workoutDates: s.workouts.map((w) => w.date), foodDays: s.foodDays, faithDays: s.faithDays });
  return { badges, ranks, h: achievementHighlights(badges, ranks, "imperial") };
}

describe("achievement highlights (Badges screen and Home share them)", () => {
  it("a new member has nothing recent, and the next awards are the first of each kind", () => {
    const { h, ranks, badges } = build(0, 0, 0);
    expect(h.recent).toEqual([]);
    expect(h.earned).toBe(0);
    expect(h.total).toBe(ranks.flatMap((p) => p.ranks).length + visibleBadges(badges).length);
    expect(h.next).toHaveLength(3);
    for (const n of h.next) {
      expect(n.percent).toBeGreaterThanOrEqual(0);
      expect(n.percent).toBeLessThan(100);
      expect(n.detail).toMatch(/to go|remaining|more/);
    }
  });

  it("lists what was earned newest first and counts ranks and achievements together", () => {
    const { h, ranks, badges } = build(12, 9, 5);
    const earnedRanks = ranks.flatMap((p) => p.ranks).filter((r) => r.earned).length;
    const earnedBadges = visibleBadges(badges).filter((b) => b.earned).length;
    expect(earnedRanks).toBeGreaterThan(0);
    expect(h.earned).toBe(earnedRanks + earnedBadges);
    expect(h.recent.length).toBeGreaterThan(0);
    expect(h.recent.length).toBeLessThanOrEqual(3);
    const dates = h.recent.map((r) => r.at);
    expect([...dates].sort().reverse()).toEqual(dates);
  });

  it("orders what is next by how close it is, and never offers something already earned", () => {
    const { h, ranks, badges } = build(12, 9, 5);
    const percents = h.next.map((n) => n.percent);
    expect([...percents].sort((a, b) => b - a)).toEqual(percents);
    const earnedKeys = new Set([
      ...ranks.flatMap((p) => p.ranks.filter((r) => r.earned).map((r) => `rank-${r.category}-${r.level}`)),
      ...badges.filter((b) => b.earned).map((b) => b.id),
    ]);
    for (const n of h.next) expect(earnedKeys.has(n.key), n.key).toBe(false);
  });

  it("the next rank's distance agrees with the rank ladder (one figure, wherever it is shown)", () => {
    const { h, ranks } = build(12, 9, 5);
    const fitness = ranks.find((p) => p.category === "fitness")!;
    const shown = h.next.find((n) => n.key === `rank-fitness-${fitness.next!.level}`);
    if (shown) {
      expect(shown.percent).toBe(fitness.percentToNext);
      expect(shown.detail).toBe(`${fitness.next!.threshold - fitness.count} ${fitness.next!.threshold - fitness.count === 1 ? "workout" : "workouts"} to go`);
    }
    // Asking for more items brings every category's next rank in.
    const all = achievementHighlights(build(12, 9, 5).badges, ranks, "imperial", 50);
    expect(all.next.some((n) => n.key === `rank-fitness-${fitness.next!.level}`)).toBe(true);
  });

  it("words what is left in the member's units", () => {
    const { badges } = build(3, 0, 0);
    const volume = badges.find((b) => b.unit === "kg" && !b.earned);
    if (volume) {
      expect(formatBadgeRemaining(volume, "imperial")).toMatch(/lb to go$/);
      expect(formatBadgeRemaining(volume, "metric")).toMatch(/kg to go$/);
    }
    const counted = badges.find((b) => b.counts && !b.earned)!;
    expect(formatBadgeRemaining(counted, "imperial")).toMatch(/remaining$/);
  });
});
