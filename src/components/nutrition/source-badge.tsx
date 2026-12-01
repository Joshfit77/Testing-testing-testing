import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

/**
 * Where a nutrition value comes from (SPEC §8 "distinguish published values from estimates"):
 * - USDA: the USDA FoodData Central database.
 * - Label: a product label — Open Food Facts (community-entered label data) or a food you entered from its label.
 * - Estimate: typical values (built-in foods) or numbers you marked as your own estimate.
 * - Calculated: a recipe or planner meal, added up from its ingredients' sources.
 * - Your entry: numbers the member typed in themselves (Quick add, manual entry), not a label or a database.
 * - Corrected: an entry whose values the member replaced with their own.
 */
export type SourceKind = "usda" | "label" | "estimate" | "calculated" | "own" | "corrected";

export function sourceKind(source: string | null | undefined, isEstimate: boolean, corrected = false): SourceKind {
  if (corrected) return "corrected";
  if (source?.startsWith("recipe:") || source?.startsWith("app:")) return isEstimate ? "estimate" : "calculated";
  if (isEstimate) return "estimate";
  if (source?.startsWith("usda:")) return "usda";
  // "custom" is what Quick add and manual entry store: the member's own numbers, which no label or database vouches for.
  if (source === "custom" || source === "manual") return "own";
  return "label";
}

const INFO: Record<SourceKind, { label: string; title: string; className: string }> = {
  usda: { label: "USDA", title: "Published values from USDA FoodData Central", className: "border-[#2f4f6b] text-[#9cc3e6]" },
  label: { label: "Label", title: "From a product label (Open Food Facts community data or your own entry). Check the package.", className: "border-[#2f5a3d] text-[#8fd3a5]" },
  estimate: { label: "Estimate", title: "Typical values or your own estimate, not a label or database value", className: "border-gold-muted/60 text-gold" },
  calculated: { label: "Calculated", title: "Added up from the ingredients' USDA and label values", className: "border-border text-muted-foreground" },
  own: { label: "Your entry", title: "Numbers you typed in yourself, not from a label or a database", className: "border-border text-muted-foreground" },
  corrected: { label: "Corrected by you", title: "You replaced the source's values with your own for this entry", className: "border-border text-muted-foreground" },
};

export function SourceBadge({ source, isEstimate, className, detail, corrected }: { source: string | null | undefined; isEstimate: boolean; className?: string; detail?: string; corrected?: boolean }) {
  const kind = sourceKind(source, isEstimate, corrected);
  const info = INFO[kind];
  const off = source?.startsWith("off:");
  return (
    <Badge variant="outline" className={cn("align-middle font-medium", info.className, className)} title={info.title} data-source-kind={kind}>
      {info.label}
      {off && kind === "label" ? " · Open Food Facts" : ""}
      {detail ? ` · ${detail}` : ""}
    </Badge>
  );
}
