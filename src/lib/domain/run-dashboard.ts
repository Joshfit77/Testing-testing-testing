/**
 * The Run dashboard's figures (pure): this week and this month, the longest run, and the most recent activities.
 *
 * Rules:
 *   - A week starts on Monday and a month on the 1st, both in the member's own time zone: a run at 23:30 on Sunday
 *     belongs to the week that is ending, wherever the server is.
 *   - Deleted activities are never counted.
 *   - Distance, the number of activities and time are runs and walks together (each is also given on its own).
 *   - Average pace is running pace: walks are left out of it, and so is a run logged by time only, which has no
 *     distance to divide by. It is total moving time over total distance of those runs, not a mean of their paces,
 *     so a long run weighs more than a short one.
 *   - Time is moving time, the same figure the pace uses.
 */
import { activityDay, paceSecondsPer, type ActivityLike, type DistanceUnit } from "@/lib/domain/activities";
import { addDays, startOfWeek } from "@/lib/domain/dates";

export interface PeriodSummary {
  /** The first local day of the period, and the day after its last (ISO dates). */
  from: string;
  to: string;
  /** Runs and walks together. */
  count: number;
  runs: number;
  walks: number;
  distanceM: number;
  runDistanceM: number;
  walkDistanceM: number;
  /** Moving time of every activity (s). */
  movingS: number;
  /** Runs with a distance: what the average running pace is worked out from. */
  paceDistanceM: number;
  paceMovingS: number;
}

/** Monday to Monday around `today` (an ISO date in the member's time zone). */
export function weekRange(today: string): { from: string; to: string } {
  const from = startOfWeek(today);
  return { from, to: addDays(from, 7) };
}

/** The 1st of `today`'s month to the 1st of the next. */
export function monthRange(today: string): { from: string; to: string } {
  const [y, m] = today.split("-").map(Number) as [number, number];
  const next = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, "0")}-01`;
  return { from: `${today.slice(0, 8)}01`, to: next };
}

/** Totals for the activities that started on a local day in [from, to). */
export function periodSummary(activities: ActivityLike[], timeZone: string, range: { from: string; to: string }): PeriodSummary {
  const out: PeriodSummary = { ...range, count: 0, runs: 0, walks: 0, distanceM: 0, runDistanceM: 0, walkDistanceM: 0, movingS: 0, paceDistanceM: 0, paceMovingS: 0 };
  for (const a of activities) {
    if (a.deleted_at) continue;
    const day = activityDay(a.started_at, timeZone);
    if (day < range.from || day >= range.to) continue;
    const distance = a.distance_m ?? 0;
    out.count += 1;
    out.distanceM += distance;
    out.movingS += a.moving_s;
    if (a.kind === "run") {
      out.runs += 1;
      out.runDistanceM += distance;
      if (distance > 0 && a.moving_s > 0) {
        out.paceDistanceM += distance;
        out.paceMovingS += a.moving_s;
      }
    } else {
      out.walks += 1;
      out.walkDistanceM += distance;
    }
  }
  return out;
}

/** Average running pace of a period in seconds per `unit`, or null when no run in it has a distance. */
export function averageRunPace(p: Pick<PeriodSummary, "paceDistanceM" | "paceMovingS">, unit: DistanceUnit): number | null {
  return paceSecondsPer(p.paceDistanceM, p.paceMovingS, unit);
}

/**
 * Average running pace (seconds per `unit`) of each week starting on the given Mondays, null for a week without one.
 * Worked out like the period table's (time-only runs and walks left out), so the chart and the table agree.
 */
export function weeklyRunPace(activities: ActivityLike[], timeZone: string, weekStarts: string[], unit: DistanceUnit): (number | null)[] {
  return weekStarts.map((w) => averageRunPace(periodSummary(activities, timeZone, weekRange(w)), unit));
}

export interface RunDashboard {
  week: PeriodSummary;
  month: PeriodSummary;
}

/** This week and this month for `today` (an ISO date in `timeZone`). */
export function runDashboard(activities: ActivityLike[], timeZone: string, today: string): RunDashboard {
  return { week: periodSummary(activities, timeZone, weekRange(today)), month: periodSummary(activities, timeZone, monthRange(today)) };
}

/** The first local day the dashboard needs activities from: whichever of the week and the month starts earlier. */
export function dashboardSince(today: string): string {
  const week = weekRange(today).from;
  const month = monthRange(today).from;
  return week < month ? week : month;
}

/** The newest activities first, deleted ones left out. */
export function recentActivities<T extends ActivityLike>(activities: T[], limit = 5): T[] {
  return activities
    .filter((a) => !a.deleted_at)
    .sort((a, b) => (a.started_at < b.started_at ? 1 : a.started_at > b.started_at ? -1 : 0))
    .slice(0, Math.max(0, limit));
}

export interface LongestRun {
  activityId: string;
  distanceM: number;
  startedAt: string;
  /** Manual and treadmill distances are the member's own report; only GPS is measured by the app. */
  selfReported: boolean;
}

/** The run with the greatest distance (the earliest wins a tie, so an older record isn't displaced by an equal one). Walks never count. */
export function longestRun(activities: ActivityLike[]): LongestRun | null {
  let best: ActivityLike | null = null;
  for (const a of activities) {
    if (a.deleted_at || a.kind !== "run" || a.distance_m == null || !(a.distance_m > 0)) continue;
    if (!best || a.distance_m > best.distance_m! || (a.distance_m === best.distance_m && a.started_at < best.started_at)) best = a;
  }
  return best ? { activityId: best.id, distanceM: best.distance_m!, startedAt: best.started_at, selfReported: best.source !== "gps" } : null;
}
