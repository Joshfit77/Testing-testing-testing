/**
 * "Recently earned" and "next up" across the two kinds of award (rank badges and achievements), for the Badges screen
 * and Home's summary. One place, so the two screens can never disagree about what is next or how far it is.
 */
import { BADGE_CATEGORIES, badgePercent, badgeRemaining, type BadgeState } from "./achievements";
import { RANK_CATEGORIES, type CategoryProgress, type RankCategory } from "./ranks";
import type { UnitSystem } from "./types";
import { displayWeight, weightUnit } from "./units";

const num = (n: number) => Math.floor(n).toLocaleString("en-US");

/** "3 workouts remaining", "2 more weeks in a row", "12,400 lb to go". */
export function formatBadgeRemaining(b: BadgeState, units: UnitSystem): string {
  const left = badgeRemaining(b);
  if (b.unit === "kg") return `${num(Math.ceil(displayWeight(left, units, 1)))} ${weightUnit(units)} to go`;
  if (b.unit === "weeks") return `${num(left)} more ${left === 1 ? "week" : "weeks"} in a row`;
  if (b.unit === "days") return `${num(left)} more ${left === 1 ? "day" : "days"}`;
  const noun = b.counts ? (left === 1 ? b.counts[0] : b.counts[1]) : "";
  return `${num(left)}${noun ? ` ${noun}` : ""} remaining`;
}

/** What to draw beside a highlight: a rank's artwork, or an achievement's medallion. */
export type HighlightArt = { rank: [RankCategory, number] } | { icon: BadgeState["icon"]; tier: BadgeState["tier"] };

export interface EarnedHighlight {
  key: string;
  name: string;
  /** Local date it was earned (YYYY-MM-DD). */
  at: string;
  art: HighlightArt;
}

export interface NextHighlight {
  key: string;
  name: string;
  /** What is left, in words ("4 workouts to go"). */
  detail: string;
  /** 0 to 100, from the award before it (ranks) or from nothing (achievements). */
  percent: number;
  art: HighlightArt;
}

export interface AchievementHighlights {
  /** Rank badges and achievements earned, of all there are. */
  earned: number;
  total: number;
  /** Newest first. */
  recent: EarnedHighlight[];
  /** Closest to being earned first. */
  next: NextHighlight[];
}

/** Achievements shown to members (those in a listed category). */
export function visibleBadges(badges: BadgeState[]): BadgeState[] {
  return badges.filter((b) => BADGE_CATEGORIES.some((c) => c.id === b.category));
}

export function achievementHighlights(badges: BadgeState[], ranks: CategoryProgress[], units: UnitSystem, limit = 3): AchievementHighlights {
  const visible = visibleBadges(badges);
  const allRanks = ranks.flatMap((p) => p.ranks);
  const recent: EarnedHighlight[] = [
    ...allRanks.filter((r) => r.earned && r.earnedAt).map((r) => ({ key: `rank-${r.category}-${r.level}`, name: r.name, at: r.earnedAt!, art: { rank: [r.category, r.level] as [RankCategory, number] } })),
    ...visible.filter((b) => b.earned && b.earnedAt).map((b) => ({ key: b.id, name: b.name, at: b.earnedAt!, art: { icon: b.icon, tier: b.tier } })),
  ]
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, limit);
  const next: NextHighlight[] = [
    ...ranks
      .filter((p) => p.next)
      .map((p) => {
        const info = RANK_CATEGORIES.find((c) => c.id === p.category)!;
        const left = Math.max(0, p.next!.threshold - p.count);
        return {
          key: `rank-${p.category}-${p.next!.level}`,
          name: p.next!.name,
          detail: `${left.toLocaleString("en-US")} ${left === 1 ? info.unit[0] : info.unit[1]} to go`,
          percent: p.percentToNext,
          art: { rank: [p.category, p.next!.level] as [RankCategory, number] },
        };
      }),
    ...visible.filter((b) => !b.earned).map((b) => ({ key: b.id, name: b.name, detail: formatBadgeRemaining(b, units), percent: badgePercent(b), art: { icon: b.icon, tier: b.tier } })),
  ]
    .sort((a, b) => b.percent - a.percent)
    .slice(0, limit);
  return {
    earned: allRanks.filter((r) => r.earned).length + visible.filter((b) => b.earned).length,
    total: allRanks.length + visible.length,
    recent,
    next,
  };
}
