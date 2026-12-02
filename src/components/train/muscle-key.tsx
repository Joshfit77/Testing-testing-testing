import { PRIMARY_RGB, SECONDARY_RGB } from "@/lib/exercise-motion/muscle-colors";
import { muscleLabels, muscleRowLabels, trainingFocus } from "@/lib/exercise-muscles";
import { cn, titleCase } from "@/lib/utils";

/**
 * The exercise's muscles, keyed to the colours they glow on the animated athlete: primary movers in gold, secondary
 * (assisting and stabilising) muscles in steel blue. Says plainly that the highlight teaches where an exercise mainly
 * works; it is not a measurement of muscle activity.
 *
 * Only muscles are listed. What the exercise is for (cardiovascular endurance, power, mobility…) is shown on its own
 * line as the training focus when the category is known, so the heart and lungs are never presented as a muscle.
 */
export function MuscleKey({
  primary,
  secondary,
  category,
  showColours = true,
  className,
}: {
  primary: readonly string[];
  secondary: readonly string[];
  /** The exercise's catalog category; adds the training-focus line and words a stretch as a stretch. */
  category?: string | null;
  /** Colour dots matching the athlete's glow (off when no animated athlete is shown). */
  showColours?: boolean;
  className?: string;
}) {
  const main = muscleLabels(primary);
  const assisting = muscleLabels(secondary);
  const labels = muscleRowLabels(category);
  const focus = trainingFocus({ category });
  const stretch = category === "mobility";
  const row = (label: string, names: readonly string[], rgb: string, testId: string) =>
    names.length > 0 && (
      <div className="flex gap-3" data-testid={testId}>
        {showColours && (
          <span
            className="mt-1.5 size-3 shrink-0 rounded-full"
            style={{ background: `rgb(${rgb})`, boxShadow: `0 0 10px rgba(${rgb},0.65)` }}
            aria-hidden
          />
        )}
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">{label}</p>
          <p className="text-sm text-foreground">{names.map(titleCase).join(", ")}</p>
        </div>
      </div>
    );
  return (
    <div className={cn("space-y-3", className)} data-testid="muscle-key">
      {row(labels.primary, main, PRIMARY_RGB, "muscle-key-primary")}
      {row(labels.secondary, assisting, SECONDARY_RGB, "muscle-key-secondary")}
      {focus && (
        <div className={cn("min-w-0", showColours && "pl-6")} data-testid="muscle-key-focus">
          <p className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">Training focus</p>
          <p className="text-sm text-foreground">{focus.label}</p>
          <p className="text-xs text-muted-foreground">{focus.detail}</p>
        </div>
      )}
      {showColours && (
        <p className="text-xs text-muted-foreground">
          {stretch
            ? assisting.length > 0
              ? "Gold marks the muscles mainly stretched or moved, blue the others involved. "
              : "Gold marks the muscles mainly stretched or moved. "
            : assisting.length > 0
              ? "Gold marks the main muscles worked, blue the muscles that assist. "
              : "Gold marks the main muscles worked. "}
          The highlight shows where the exercise mainly works; it is an illustration, not a measurement of muscle activity.
        </p>
      )}
    </div>
  );
}
