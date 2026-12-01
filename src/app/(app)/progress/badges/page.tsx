import { BadgeMedallion, TIER_LABEL } from "@/components/achievements/badge-icon";
import { PageHeader } from "@/components/common/page-header";
import { ErrorState } from "@/components/common/states";
import { ProgressBar } from "@/components/ui/progress-bar";
import { BADGE_CATEGORIES, badgePercent, badgeRemaining, computeAchievements, type BadgeState } from "@/lib/domain/achievements";
import { isoDateInTz } from "@/lib/domain/dates";
import type { UnitSystem } from "@/lib/domain/types";
import { displayWeight, weightUnit } from "@/lib/domain/units";
import { getServerSupabase } from "@/lib/supabase/server";
import { requireOnboardedUser } from "@/server/auth";
import { logError } from "@/server/log";
import { getAchievementStats } from "@/server/services/achievements";
import { RankBoard } from "@/components/badges/rank-board";
import { BadgeArt } from "@/components/badges/badge-art";
import { AchievementCollection, type AchievementItem } from "@/components/achievements/achievement-collection";
import { ACTIVE_TRANSLATION, BSB_PASSAGES } from "@/data/scripture";
import { scriptureParts } from "@/server/bible/text";
import { hasRedLetter } from "@/lib/bible/red-letter";
import { RANKS, RANK_CATEGORIES, allRankProgress, type CategoryProgress, type RankCategory } from "@/lib/domain/ranks";

export const metadata = { title: "Badges" };

const num = (n: number) => Math.floor(n).toLocaleString("en-US");

function formatProgress(b: BadgeState, units: UnitSystem): string {
  if (b.unit === "kg") return `${num(displayWeight(b.current, units, 0))} / ${num(displayWeight(b.target, units, 0))} ${weightUnit(units)}`;
  const suffix = b.unit === "weeks" ? " weeks" : b.unit === "days" ? " days" : b.counts ? ` ${b.counts[1]}` : "";
  return `${num(b.current)} / ${num(b.target)}${suffix}`;
}

/** "3 workouts remaining", "2 more weeks in a row", "12,400 lb to go". */
function formatRemaining(b: BadgeState, units: UnitSystem): string {
  const left = badgeRemaining(b);
  if (b.unit === "kg") return `${num(Math.ceil(displayWeight(left, units, 1)))} ${weightUnit(units)} to go`;
  if (b.unit === "weeks") return `${num(left)} more ${left === 1 ? "week" : "weeks"} in a row`;
  if (b.unit === "days") return `${num(left)} more ${left === 1 ? "day" : "days"}`;
  const noun = b.counts ? (left === 1 ? b.counts[0] : b.counts[1]) : "";
  return `${num(left)}${noun ? ` ${noun}` : ""} remaining`;
}

function formatDate(iso: string): string {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric", year: "numeric" });
}

export default async function BadgesPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const sp = await searchParams;
  const initialTab: RankCategory = sp.tab === "food" || sp.tab === "faith" ? sp.tab : "fitness";
  const { user, profile } = await requireOnboardedUser();
  const supabase = await getServerSupabase();
  const tz = profile.timezone;
  const units = profile.unit_system;

  let badges: BadgeState[] | null = null;
  let ranks: CategoryProgress[] = [];
  const today = isoDateInTz(new Date(), tz);
  try {
    const stats = await getAchievementStats(supabase, user.id, tz);
    badges = computeAchievements(stats, today);
    // Every Fitness, Food and Faith rank is earnable on every plan.
    ranks = allRankProgress({ workoutDates: stats.workouts.map((w) => w.date), foodDays: stats.foodDays, faithDays: stats.faithDays });
  } catch (err) {
    logError("badges.load", err);
  }

  if (!badges) {
    return (
      <div className="space-y-6">
        <PageHeader back={{ href: "/progress", label: "My Progress" }} eyebrow="Progress" title="Badges" />
        <ErrorState description="We couldn't load your badges right now. Please try again in a moment." />
      </div>
    );
  }

  const categories = BADGE_CATEGORIES;
  const visible = badges.filter((b) => categories.some((c) => c.id === b.category));
  const earned = visible.filter((b) => b.earned).length;
  // Each category's badges: earned first (newest first), then the locked ones closest to being earned.
  const items: AchievementItem[] = categories.flatMap((cat) =>
    visible
      .filter((b) => b.category === cat.id)
      .sort((a, b) => Number(b.earned) - Number(a.earned) || (a.earned && b.earned ? (b.earnedAt ?? "").localeCompare(a.earnedAt ?? "") : badgePercent(b) - badgePercent(a)))
      .map((b) => ({
        id: b.id,
        name: b.name,
        requirement: b.description,
        icon: b.icon,
        tier: b.tier,
        tierLabel: TIER_LABEL[b.tier],
        category: b.category,
        earned: b.earned,
        earnedOn: b.earnedAt ? formatDate(b.earnedAt) : null,
        percent: badgePercent(b),
        progressText: formatProgress(b, units),
        remainingText: formatRemaining(b, units),
      })),
  );

  // What was earned most recently, and what is closest, across ranks and achievements.
  type Highlight = { key: string; name: string; detail: string; art: { rank: [RankCategory, number] } | { icon: BadgeState["icon"]; tier: BadgeState["tier"] }; percent?: number };
  const earnedRanks = ranks.flatMap((p) => p.ranks.filter((r) => r.earned && r.earnedAt));
  const recent: (Highlight & { at: string })[] = [
    ...earnedRanks.map((r) => ({ key: `rank-${r.category}-${r.level}`, name: r.name, detail: formatDate(r.earnedAt!), at: r.earnedAt!, art: { rank: [r.category, r.level] as [RankCategory, number] } })),
    ...visible.filter((b) => b.earned && b.earnedAt).map((b) => ({ key: b.id, name: b.name, detail: formatDate(b.earnedAt!), at: b.earnedAt!, art: { icon: b.icon, tier: b.tier } })),
  ]
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, 3);
  const next: Highlight[] = [
    ...ranks
      .filter((p) => p.next)
      .map((p) => {
        const info = RANK_CATEGORIES.find((c) => c.id === p.category)!;
        const left = p.next!.threshold - p.count;
        return { key: `rank-${p.category}-${p.next!.level}`, name: p.next!.name, detail: `${left.toLocaleString("en-US")} ${left === 1 ? info.unit[0] : info.unit[1]} to go`, art: { rank: [p.category, p.next!.level] as [RankCategory, number] }, percent: p.percentToNext };
      }),
    ...visible.filter((b) => !b.earned).map((b) => ({ key: b.id, name: b.name, detail: formatRemaining(b, units), art: { icon: b.icon, tier: b.tier }, percent: badgePercent(b) })),
  ]
    .sort((a, b) => (b.percent ?? 0) - (a.percent ?? 0))
    .slice(0, 3);
  const HighlightArt = ({ h, lit }: { h: Highlight; lit: boolean }) =>
    "rank" in h.art ? <BadgeArt category={h.art.rank[0]} level={h.art.rank[1]} size={44} locked={!lit} /> : <BadgeMedallion icon={h.art.icon} tier={h.art.tier} earned={lit} className="size-11 [&_svg]:size-5" />;

  return (
    <div className="space-y-6">
      <PageHeader
        back={{ href: "/progress", label: "My Progress" }}
        eyebrow="Progress"
        title="Badges"
        description="Earned from the training, eating and faithful habits you already log. Faithful in the small things."
      />

      {(recent.length > 0 || next.length > 0) && (
        <section aria-label="Recently earned and next milestones" className="grid gap-3 md:grid-cols-2" data-testid="badge-highlights">
          {(
            [
              ["Recently earned", recent, true, "badges-recent"],
              ["Next up", next, false, "badges-next"],
            ] as const
          ).map(([title, list, lit, testId]) =>
            list.length ? (
              <div key={title} className="rounded-2xl border border-border bg-card p-3" data-testid={testId}>
                <h2 className="mb-2 text-sm font-semibold text-muted-foreground">{title}</h2>
                <ul className="space-y-2">
                  {list.map((h) => (
                    <li key={h.key} className="flex items-center gap-3">
                      <HighlightArt h={h} lit={lit} />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold">{h.name}</p>
                        <p className="truncate text-xs text-muted-foreground tabular-nums">{h.detail}</p>
                        {!lit && h.percent != null && <ProgressBar className="mt-1" value={h.percent} label={`${h.name} progress`} />}
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null,
          )}
        </section>
      )}

      <RankBoard
        progress={ranks}
        verses={Object.fromEntries(RANKS.map((r) => [r.reference, BSB_PASSAGES[r.reference] ?? ""]))}
        verseParts={Object.fromEntries(
          RANKS.map((r) => [r.reference, scriptureParts(r.reference, BSB_PASSAGES[r.reference] ?? "")] as const).filter(([, parts]) => hasRedLetter(parts)),
        )}
        translation={ACTIVE_TRANSLATION.code}
        initial={initialTab}
        today={today}
      />

      <section aria-labelledby="more-achievements" className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <h2 id="more-achievements" className="font-display text-xl font-bold">
            More achievements
          </h2>
          <p className="text-sm tabular-nums text-muted-foreground" aria-label="Achievement summary">
            <span className="font-display text-xl font-bold text-foreground">{earned}</span> of {visible.length} earned
          </p>
        </div>
        <ProgressBar value={(earned / Math.max(1, visible.length)) * 100} label="Badges earned" />
        <AchievementCollection items={items} categories={categories.map((c) => ({ id: c.id, label: c.label }))} />
      </section>
    </div>
  );
}
