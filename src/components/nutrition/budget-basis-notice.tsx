import Link from "next/link";
import type { CalorieBudget } from "@/lib/domain/calorie-budget";
import { cn } from "@/lib/utils";

/**
 * For an older account that has no Male or Female answer (it said "prefer not to say", or was never asked): the calorie
 * estimate is a midpoint of the two equations, so this says so, shows the range the real estimate lies in, and asks for
 * the answer. Nothing is assigned for the member; the notice goes away when they choose.
 */
export function BudgetBasisNotice({ budget, className }: { budget: Pick<CalorieBudget, "basis" | "maintenanceRange"> | null | undefined; className?: string }) {
  if (!budget || budget.basis !== "midpoint" || !budget.maintenanceRange) return null;
  const [low, high] = budget.maintenanceRange;
  return (
    <p data-testid="budget-basis-notice" className={cn("rounded-xl border border-gold-muted/50 bg-gold/5 px-3 py-2 text-sm", className)}>
      Your biological sex isn&apos;t on your account, so this estimate is a midpoint: maintenance is somewhere between about{" "}
      <span className="font-semibold tabular-nums">{low.toLocaleString("en-US")}</span> and <span className="font-semibold tabular-nums">{high.toLocaleString("en-US")}</span> kcal a day.{" "}
      <Link href="/profile/preferences" className="font-semibold text-gold-highlight underline underline-offset-4">
        Add it in Training preferences
      </Link>{" "}
      for an estimate that fits you.
    </p>
  );
}
