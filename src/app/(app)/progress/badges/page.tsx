import { BadgeMedallion, TIER_LABEL } from "@/components/achievements/badge-icon";
import { PageHeader } from "@/components/common/page-header";
import { ErrorState } from "@/components/common/states";
import { ProgressBar } from "@/components/ui/progress-bar";
import { BADGE_CATEGORIES, badgePercent, computeAchievements, type BadgeState } from "@/lib/domain/achievements";
import { achievementHighlights, formatBadgeRemaining, type HighlightArt as HighlightArtSpec } from "@/lib/domain/achievement-highlights";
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
import { RANKS, allRankProgress, type CategoryProgress, type RankCategory } from "@/lib/domain/ranks";

export const metadata = { title: "Badges" };

const num = (n: number) => Math.floor(n).toLocaleString("en-US");

function formatProgress(b: BadgeState, units: UnitSystem): string {
  if (b.unit === "kg") return `${num(displayWeight(b.current, units, 0))} / ${num(displayWeight(b.target, units, 0))} ${weightUnit(units)}`;
  const suffix = b.unit === "weeks" ? " weeks" : b.unit === "days" ? " days" : b.counts ? ` ${b.counts[1]}` : "";
  return `${num(b.current)} / ${num(b.target)}${suffix}`;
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
        remainingText: formatBadgeRemaining(b, units),
      })),
  );

  // What was earned most recently, and what is closest, across ranks and achievements (shared with Home's summary).
  type Highlight = { key: string; name: string; detail: string; art: HighlightArtSpec; percent?: number };
  const highlights = achievementHighlights(badges, ranks, units);
  const recent: Highlight[] = highlights.recent.map((h) => ({ key: h.key, name: h.name, detail: formatDate(h.at), art: h.art }));
  const next: Highlight[] = highlights.next;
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
