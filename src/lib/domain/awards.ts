import { computeAchievements, type AchievementStats, type BadgeState } from "@/lib/domain/achievements";
import { allRankProgress, RANK_CATEGORIES, type CategoryProgress, type RankCategory, type RankState } from "@/lib/domain/ranks";

/**
 * Permanent awards (founder decision, Phase 2).
 *
 * Until now every badge and rank was worked out from a member's history each time it was shown, so deleting the
 * workout that completed "10 workouts" took the badge away again. An award that was legitimately earned is now also
 * recorded once (public.member_awards) and stays unlocked whatever happens to the history afterwards.
 *
 * What is shown is "recorded OR currently earned from history". Progress, streaks and counts are still worked out
 * from history every time; only the fact of having earned an award, and the date, is permanent.
 *
 * Safeguards:
 * - Members cannot write the table. The server records an award only when its own calculation, from the member's own
 *   history, says it is earned.
 * - One row per member and award (primary key), so a retry, a second device or a double tap cannot award twice. The
 *   first recorded date is kept.
 * - The evidence rule below: back-dated or bulk-entered history shows progress as before, but only activity entered
 *   at a believable pace is recorded as permanent.
 * - Each row carries the version of the rules that awarded it, so a mistake found later can be reviewed by version.
 */
export const AWARD_RULE_VERSION = 1;

/**
 * The evidence rule: at most this many events entered on one day count toward a permanent award, per kind of event.
 * "Entered on" is the day the server created the record (not the date the member gave it), so logging a year of
 * workouts or food days in an afternoon locks in three of them, not three hundred. Someone logging as they go is
 * never near the limit.
 */
export const PERMANENT_PER_DAY = 3;

export type AwardKind = "rank" | "achievement";

export interface StoredAward {
  awardId: string;
  kind: AwardKind;
  /** Rank level 1 to 9, or an achievement's tier (1 bronze, 2 silver, 3 gold). */
  level: number | null;
  /** What was reached, in words ("25 workouts"). */
  milestone: string;
  /** The member's local date it was earned (YYYY-MM-DD). */
  earnedOn: string;
}

export const rankAwardId = (category: RankCategory, level: number) => `rank:${category}:${level}`;
export const badgeAwardId = (id: string) => `badge:${id}`;
const TIER_LEVEL = { bronze: 1, silver: 2, gold: 3 } as const;

/** When the server recorded each event behind the stats (UTC day), used only for the evidence rule. */
export interface AwardEvidence {
  /** Workout session id → the day its row was created. */
  workouts: Record<string, string>;
  /** Aligned with stats.prs. */
  prs: string[];
  /** Food day (eaten_on) → the earliest day a meal for it was created. */
  foodDays: Record<string, string>;
  /** Weigh-in date → the day its row was created. */
  weightDates: Record<string, string>;
  /** Aligned with stats.programsCompleted and stats.photoDates. */
  programsCompleted: string[];
  photoDates: string[];
  /** Faith day → the earliest day a devotional check, practice or journal entry for it was created. */
  faithDays: Record<string, string>;
}

/** Keep, in order, at most `limit` items per recorded day. Items without a recorded day are not evidence. */
function capPerDay<T>(items: T[], recordedOn: (item: T, index: number) => string | undefined, limit = PERMANENT_PER_DAY): T[] {
  const seen = new Map<string, number>();
  return items.filter((item, i) => {
    const day = recordedOn(item, i);
    if (!day) return false;
    const n = seen.get(day) ?? 0;
    if (n >= limit) return false;
    seen.set(day, n + 1);
    return true;
  });
}

/**
 * The part of a member's history that counts toward permanent awards (the evidence rule). Display uses the full
 * stats; this smaller set only decides what is recorded.
 */
export function evidencedStats(stats: AchievementStats, evidence: AwardEvidence): AchievementStats {
  const workouts = capPerDay(
    [...stats.workouts].sort((a, b) => a.startedAt.localeCompare(b.startedAt)),
    (w) => evidence.workouts[w.sessionId],
  );
  const kept = new Set(workouts.map((w) => w.sessionId));
  const distinct = (days: string[]) => [...new Set(days)].sort();
  // A record set in a workout counts when that workout does; one logged on its own is capped like everything else.
  const loose = new Set(
    capPerDay(
      stats.prs.map((p, i) => ({ p, i })).filter((x) => x.p.sessionId === null),
      (x) => evidence.prs[x.i],
    ).map((x) => x.i),
  );
  return {
    workouts,
    prs: stats.prs.filter((p, i) => (p.sessionId ? kept.has(p.sessionId) : loose.has(i))),
    foodDays: capPerDay(distinct(stats.foodDays), (d) => evidence.foodDays[d]),
    weightDates: capPerDay(distinct(stats.weightDates), (d) => evidence.weightDates[d]),
    programsCompleted: capPerDay(stats.programsCompleted, (_d, i) => evidence.programsCompleted[i], 1),
    photoDates: capPerDay(stats.photoDates, (_d, i) => evidence.photoDates[i]),
    faithDays: capPerDay(distinct(stats.faithDays), (d) => evidence.faithDays[d]),
  };
}

const plural = (n: number, [one, many]: readonly [string, string]) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;

/** Every award the given stats have earned, as rows to record. The same engine as the screens, on evidenced stats. */
export function earnedAwards(stats: AchievementStats, today: string): StoredAward[] {
  const out: StoredAward[] = [];
  for (const b of computeAchievements(stats, today)) {
    if (!b.earned || !b.earnedAt) continue;
    out.push({ awardId: badgeAwardId(b.id), kind: "achievement", level: TIER_LEVEL[b.tier], milestone: b.name, earnedOn: b.earnedAt });
  }
  for (const p of allRankProgress({ workoutDates: stats.workouts.map((w) => w.date), foodDays: stats.foodDays, faithDays: stats.faithDays })) {
    const unit = RANK_CATEGORIES.find((c) => c.id === p.category)!.unit;
    for (const r of p.ranks) {
      if (!r.earned || !r.earnedAt) continue;
      out.push({ awardId: rankAwardId(r.category, r.level), kind: "rank", level: r.level, milestone: `${r.name}: ${plural(r.threshold, unit)}`, earnedOn: r.earnedAt });
    }
  }
  return out;
}

/** Awards in `earned` that are not recorded yet. */
export function awardsToRecord(earned: StoredAward[], stored: StoredAward[]): StoredAward[] {
  const have = new Set(stored.map((s) => s.awardId));
  return earned.filter((e) => !have.has(e.awardId));
}

/** Badges as shown: earned when history says so now, or when the award was recorded earlier. The recorded date wins. */
export function withStoredBadges(badges: BadgeState[], stored: StoredAward[]): BadgeState[] {
  const byId = new Map(stored.map((s) => [s.awardId, s]));
  return badges.map((b) => {
    const s = byId.get(badgeAwardId(b.id));
    if (!s) return b;
    // Progress stays what history says today (it can be below the target after history was deleted).
    return { ...b, earned: true, earnedAt: s.earnedOn };
  });
}

/** Ranks as shown: a recorded rank stays earned; current, next and the progress bar follow from that. */
export function withStoredRanks(ranks: CategoryProgress[], stored: StoredAward[]): CategoryProgress[] {
  const byId = new Map(stored.map((s) => [s.awardId, s]));
  return ranks.map((p) => {
    const merged: RankState[] = p.ranks.map((r) => {
      const s = byId.get(rankAwardId(r.category, r.level));
      return s ? { ...r, earned: true, earnedAt: s.earnedOn } : r;
    });
    const earned = merged.filter((r) => r.earned);
    const current = earned.length ? earned.reduce((a, b) => (b.level > a.level ? b : a)) : null;
    const next = merged.find((r) => !r.earned && (!current || r.level > current.level)) ?? null;
    const from = current?.threshold ?? 0;
    const percentToNext = next ? Math.max(0, Math.min(100, Math.round(((p.count - from) / (next.threshold - from)) * 100))) : 100;
    return { ...p, ranks: merged, current, next, percentToNext };
  });
}
