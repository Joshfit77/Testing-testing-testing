/**
 * The completed-activity page's derived figures (pure): the calorie estimate and the text a member can share.
 *
 * Sharing is private by design. The text holds the kind of activity, its distance, time, pace and date, and nothing
 * else: no route, no start or finish point, no map, no time of day (which with a known route gives away a routine),
 * no notes. There is no public link and no feed; the member copies the text or hands it to their phone's share sheet.
 */
import { ACTIVITY_KIND_LABELS, formatDistance, formatPace, paceSecondsPer, type ActivityKind, type DistanceUnit } from "@/lib/domain/activities";
import { activityCalories } from "@/lib/domain/exercise-energy";
import { formatDuration } from "@/lib/domain/units";

export interface SummaryActivity {
  kind: ActivityKind;
  distance_m: number | null;
  moving_s: number;
  started_at: string;
  /** The time zone the activity was logged in. */
  timezone: string;
}

/**
 * An estimate of the energy used, from the distance (or the moving time when there is no distance) and the member's
 * body weight: about 1 kcal per kg per km running and half that walking, the same rule the calorie budget uses
 * (exercise-energy.ts), so the two never disagree. Without a weight on record there is no estimate at all: a default
 * weight would be a guess presented as the member's number.
 */
export function estimatedCalories(a: Pick<SummaryActivity, "kind" | "distance_m" | "moving_s">, weightKg: number | null | undefined): number | null {
  if (weightKg == null || !Number.isFinite(weightKg) || weightKg <= 0) return null;
  const kcal = activityCalories({ kind: a.kind, distance_m: a.distance_m, moving_s: a.moving_s }, weightKg);
  return kcal > 0 ? kcal : null;
}

/** "Saturday, November 14, 2026" in the activity's own time zone (the date only). */
export function activityDateLabel(startedAt: string, timeZone: string): string {
  const options: Intl.DateTimeFormatOptions = { weekday: "long", month: "long", day: "numeric", year: "numeric" };
  try {
    return new Date(startedAt).toLocaleDateString("en-US", { ...options, timeZone });
  } catch {
    return new Date(startedAt).toLocaleDateString("en-US", { ...options, timeZone: "UTC" });
  }
}

/**
 * What "Share" sends: the stats and the date, on two lines. Never anything about where.
 *   Run · 3.11 mi in 27:50 (8:57 /mi)
 *   Saturday, November 14, 2026
 */
export function activityShareText(a: SummaryActivity, unit: DistanceUnit): string {
  const label = ACTIVITY_KIND_LABELS[a.kind];
  const time = formatDuration(a.moving_s);
  const pace = paceSecondsPer(a.distance_m, a.moving_s, unit);
  const stats = a.distance_m != null && a.distance_m > 0 ? `${formatDistance(a.distance_m, unit)} in ${time}${pace ? ` (${formatPace(pace, unit)})` : ""}` : time;
  return `${label} · ${stats}\n${activityDateLabel(a.started_at, a.timezone)}`;
}

/** Elevation as shown: whole metres, or whole feet for members on miles. */
export function formatElevation(metres: number, unit: DistanceUnit): string {
  return unit === "mi" ? `${Math.round(metres * 3.28084)} ft` : `${Math.round(metres)} m`;
}
