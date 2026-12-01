"use client";

import { useState } from "react";
import { CheckCircle2, Lock } from "lucide-react";
import { BadgeMedallion } from "@/components/achievements/badge-icon";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { ProgressBar } from "@/components/ui/progress-bar";
import type { BadgeIconName, BadgeTier } from "@/lib/domain/achievements";
import { cn } from "@/lib/utils";

/** One achievement, with its text already worded on the server (units and dates in the member's own settings). */
export interface AchievementItem {
  id: string;
  name: string;
  /** What earns it. */
  requirement: string;
  icon: BadgeIconName;
  tier: BadgeTier;
  tierLabel: string;
  category: string;
  earned: boolean;
  /** "Nov 12, 2026" when earned. */
  earnedOn: string | null;
  /** 0–100 toward it when locked. */
  percent: number;
  /** "31 / 50 workouts". */
  progressText: string;
  /** "19 workouts remaining". */
  remainingText: string;
}

/**
 * The achievement collection: every badge as a medallion in a compact grid, grouped by category, earned ones lit.
 * Selecting one opens its detail: what earns it, how far along it is, or the day it was earned.
 */
export function AchievementCollection({ items, categories }: { items: AchievementItem[]; categories: { id: string; label: string }[] }) {
  const [open, setOpen] = useState<AchievementItem | null>(null);
  return (
    <div className="space-y-5" data-testid="achievement-collection">
      {categories.map((cat) => {
        const list = items.filter((b) => b.category === cat.id);
        if (!list.length) return null;
        const earned = list.filter((b) => b.earned).length;
        return (
          <section key={cat.id} aria-labelledby={`cat-${cat.id}`}>
            <div className="mb-2 flex items-baseline justify-between gap-2">
              <h3 id={`cat-${cat.id}`} className="font-display text-lg font-bold">
                {cat.label}
              </h3>
              <p className="text-xs tabular-nums text-muted-foreground">
                {earned} of {list.length}
              </p>
            </div>
            <ul className="grid grid-cols-4 gap-2 sm:grid-cols-5 md:grid-cols-6" aria-label={`${cat.label} achievements`}>
              {list.map((b) => (
                <li key={b.id}>
                  <button
                    type="button"
                    onClick={() => setOpen(b)}
                    aria-label={`${b.name}, ${b.tierLabel}, ${b.earned ? `earned${b.earnedOn ? ` ${b.earnedOn}` : ""}` : `locked, ${Math.floor(b.percent)}% there`}`}
                    className="flex h-full w-full flex-col items-center gap-1.5 rounded-xl p-1.5 text-center hover:bg-elevated/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-highlight"
                    data-testid={b.earned ? "badge-unlocked" : "badge-progress"}
                  >
                    <BadgeMedallion icon={b.icon} tier={b.tier} earned={b.earned} className="size-12" />
                    <span className={cn("text-[0.6875rem] font-semibold leading-tight", b.earned ? "text-foreground" : "text-muted-foreground")}>{b.name}</span>
                    {!b.earned && (
                      <span className="block h-1 w-full max-w-12 overflow-hidden rounded-full bg-elevated" aria-hidden>
                        <span className="block h-full rounded-full bg-gold-gradient" style={{ width: `${b.percent}%` }} />
                      </span>
                    )}
                  </button>
                </li>
              ))}
            </ul>
          </section>
        );
      })}

      <Dialog open={open !== null} onOpenChange={(o) => !o && setOpen(null)}>
        {open ? (
          <DialogContent className="max-h-[90dvh] overflow-y-auto">
            <div className="space-y-4">
              <div className="flex flex-col items-center gap-2 text-center">
                <BadgeMedallion icon={open.icon} tier={open.tier} earned={open.earned} className="size-20 [&_svg]:size-9" />
                <p className="text-xs font-semibold uppercase tracking-[0.18em] text-muted-foreground">{open.tierLabel}</p>
                <DialogTitle className="font-display text-2xl font-bold">{open.name}</DialogTitle>
                <DialogDescription className="text-sm text-muted-foreground">{open.requirement}</DialogDescription>
              </div>
              <div className="space-y-2 rounded-xl border border-border bg-card p-3">
                {open.earned ? (
                  <p className="flex items-center gap-1.5 text-sm font-semibold text-gold-highlight">
                    <CheckCircle2 className="size-4" aria-hidden /> Earned{open.earnedOn ? ` ${open.earnedOn}` : ""}
                  </p>
                ) : (
                  <>
                    <p className="flex items-center justify-between gap-2 text-sm tabular-nums">
                      <span className="flex items-center gap-1.5 text-muted-foreground">
                        <Lock className="size-3.5" aria-hidden /> {open.progressText}
                      </span>
                      <span className="font-semibold text-gold-highlight">{Math.floor(open.percent)}%</span>
                    </p>
                    <ProgressBar value={open.percent} label={`${open.name} progress`} />
                    <p className="text-sm font-medium">{open.remainingText}</p>
                  </>
                )}
              </div>
            </div>
          </DialogContent>
        ) : null}
      </Dialog>
    </div>
  );
}
