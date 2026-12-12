import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import type { SectionTone } from "@/components/shell/nav-config";

/** A charcoal tile with an icon (gold, or a domain accent), a small label and a large value (the workout totals, the Home recovery and progress tiles). */
export function StatTile({
  icon: Icon,
  label,
  value,
  tone = "default",
  accent = "section",
  section,
  className,
  testId,
  href,
}: {
  icon?: LucideIcon;
  label: React.ReactNode;
  value: React.ReactNode;
  /** "default": white value; "good": green value (recovery ready, a rise); "gold": gold value. */
  tone?: "default" | "good" | "gold";
  /** Icon colour: the section's (default), gold, or a fixed domain accent. */
  accent?: "section" | "gold" | "steel" | "forest";
  /** Gives the tile its own section colour (icon, a rise in value, tint), e.g. sleep on Home. */
  section?: SectionTone;
  className?: string;
  testId?: string;
  href?: string;
}) {
  const body = (
    <>
      {Icon && <Icon className={cn("size-7 shrink-0", accent === "steel" ? "text-steel" : accent === "forest" ? "text-forest-foreground" : accent === "gold" ? "text-gold" : "text-tone-text")} strokeWidth={2} aria-hidden />}
      <span className="min-w-0">
        <span className="block text-sm font-medium text-muted-foreground">{label}</span>
        <span
          className={cn(
            "block truncate font-display text-[1.375rem] font-bold leading-tight tabular-nums",
            tone === "good" ? (section ? "text-tone-text" : "text-forest-foreground") : tone === "gold" ? "text-gold-highlight" : "text-foreground",
          )}
        >
          {value}
        </span>
      </span>
    </>
  );
  const cls = cn("flex min-h-[4.5rem] items-center gap-3 rounded-2xl border border-border bg-card px-4 py-3", href && "hover:border-tone/60", className);
  if (href) {
    return (
      <Link href={href} className={cls} data-testid={testId} data-tone={section}>
        {body}
      </Link>
    );
  }
  return (
    <div className={cls} data-testid={testId} data-tone={section}>
      {body}
    </div>
  );
}
