"use client";

import { Check, Dumbbell, Flame, Lock, Sprout } from "lucide-react";
import { BADGE_IMAGE_OVERRIDES } from "@/components/badges/badge-art";
import { badgeSrcSet, getBadgeArtwork } from "@/components/badges/badge-artwork";
import { RANK_CATEGORIES, type CategoryProgress, type RankCategory, type RankState } from "@/lib/domain/ranks";
import { cn } from "@/lib/utils";

const CREST: Record<RankCategory, typeof Dumbbell> = { fitness: Dumbbell, food: Flame, faith: Sprout };

/** The owner's artwork for a row. */
export function rowArt(category: RankCategory, level: number): string | undefined {
  return BADGE_IMAGE_OVERRIDES[`${category}-${level}`];
}

/** "12 Nov 2026" from an ISO date. */
function shortDate(iso: string): string {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric", year: "numeric" });
}

/**
 * The nine ranks of one category as a collection: a compact grid of the painted badges inside the category's frame.
 * An earned badge is in full colour with the date it was earned; the next one shows how far there is to go; the rest
 * are dimmed with a lock. Selecting any badge opens its detail (artwork, verse, what unlocks it, progress).
 */
export function RankGrid({ progress, onOpen }: { progress: CategoryProgress; onOpen: (r: RankState) => void }) {
  const info = RANK_CATEGORIES.find((c) => c.id === progress.category)!;
  const Crest = CREST[progress.category];
  const unit = (n: number) => (n === 1 ? info.unit[0] : info.unit[1]);
  return (
    <section className="rank-frame" aria-label={`${info.label} badges`}>
      <span className="rank-corner rank-corner-tl" aria-hidden />
      <span className="rank-corner rank-corner-tr" aria-hidden />
      <span className="rank-corner rank-corner-bl" aria-hidden />
      <span className="rank-corner rank-corner-br" aria-hidden />
      <header className="rank-head">
        <p className="rank-title">
          <Crest className={cn("rank-crest", `rank-crest-${progress.category}`)} aria-hidden />
          {info.label}
        </p>
        <p className="rank-subtitle">{info.subtitle}</p>
      </header>
      <ol className="grid grid-cols-3 gap-2 sm:gap-3" aria-label={`${info.label} ranks`} data-testid="rank-grid">
        {progress.ranks.map((r) => {
          const current = progress.current?.level === r.level;
          const next = progress.next?.level === r.level;
          const art = rowArt(r.category, r.level);
          const meta = getBadgeArtwork(r.category, r.level);
          const left = Math.max(0, r.threshold - progress.count);
          return (
            <li key={r.level}>
              <button
                type="button"
                onClick={() => onOpen(r)}
                className={cn(
                  "group flex h-full w-full flex-col items-center gap-1 rounded-xl border p-2 text-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-highlight",
                  current ? "border-tone-text/80 bg-tone/10 shadow-[0_0_24px_-10px_rgba(201,165,76,0.9)]" : r.earned ? "border-tone/40 bg-card" : "border-border bg-card/60",
                )}
              >
                <span className="relative block w-full overflow-hidden rounded-lg">
                  {art ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={art}
                      srcSet={badgeSrcSet(meta)}
                      sizes="(min-width: 640px) 160px, 30vw"
                      alt=""
                      width={meta?.width}
                      height={meta?.height}
                      draggable={false}
                      decoding="async"
                      loading="lazy"
                      className={cn("h-auto w-full", !r.earned && "opacity-45 saturate-50")}
                    />
                  ) : null}
                  {r.earned ? (
                    <span className="absolute right-1 top-1 flex size-5 items-center justify-center rounded-full bg-tone-text text-black">
                      <Check className="size-3.5" aria-hidden />
                    </span>
                  ) : (
                    <span className="absolute right-1 top-1 flex size-5 items-center justify-center rounded-full bg-black/70 text-muted-foreground">
                      <Lock className="size-3" aria-hidden />
                    </span>
                  )}
                </span>
                <span className={cn("text-xs font-semibold leading-tight", r.earned ? "text-foreground" : "text-muted-foreground")}>{r.name}</span>
                {/* The spoken name is the button's own text plus this, so it always contains what is on screen. */}
                <span className="sr-only">
                  , {r.reference}, rank {r.level} of 9, {r.earned ? "earned" : "locked"}.{" "}
                </span>
                <span className="text-[0.6875rem] leading-tight text-muted-foreground tabular-nums">
                  {r.earned ? (r.earnedAt ? shortDate(r.earnedAt) : "Earned") : next ? `${left.toLocaleString("en-US")} ${unit(left)} to go` : `${r.threshold.toLocaleString("en-US")} ${unit(r.threshold)}`}
                </span>
                {next && (
                  <span className="mt-0.5 block h-1 w-full overflow-hidden rounded-full bg-elevated" aria-hidden>
                    <span className="block h-full rounded-full bg-tone-gradient" style={{ width: `${progress.percentToNext}%` }} />
                  </span>
                )}
              </button>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
