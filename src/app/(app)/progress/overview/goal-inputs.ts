import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { addDays, daysBetween, isoDateInTz } from "@/lib/domain/dates";
import { logError } from "@/server/log";
import { getTrainingBuckets } from "@/server/services/progress";

/** Workouts per week for a frequency goal are measured over the last four weeks. */
export const FREQUENCY_WINDOW_DAYS = 28;

/**
 * The frequency-goal window: the last four weeks, or since the member started for a newer one (counted as at least a
 * week). "Started" is the sign-up date, or the first completed workout when that is earlier (history recorded before
 * the account, such as imported or sample workouts), so those weeks count instead of reading as none.
 */
export function frequencyWindow(today: string, joinedOn: string): { from: string; weeks: number } {
  const sinceJoin = daysBetween(joinedOn, today) + 1;
  const days = Number.isFinite(sinceJoin) ? Math.max(1, Math.min(FREQUENCY_WINDOW_DAYS, sinceJoin)) : FREQUENCY_WINDOW_DAYS;
  return { from: addDays(today, -(days - 1)), weeks: Math.max(1, days / 7) };
}

/**
 * What goal progress is measured against, whatever chart range is selected: the latest weigh-in ever, and workouts
 * per week over the frequency window.
 */
export async function loadGoalInputs(
  supabase: SupabaseClient,
  userId: string,
  { today, tz, joinedOn }: { today: string; tz: string; joinedOn: string },
): Promise<{ latestWeightKg: number | null; workoutsPerWeek: number }> {
  const latestPromise = supabase.from("weight_entries").select("weight_kg").eq("user_id", userId).order("recorded_on", { ascending: false }).limit(1).maybeSingle();
  // Only a member who joined inside the window needs the first workout: it can move the window's start earlier.
  let startedOn = joinedOn;
  if (frequencyWindow(today, joinedOn).weeks < FREQUENCY_WINDOW_DAYS / 7) {
    const first = await supabase.from("workout_sessions").select("started_at").eq("user_id", userId).eq("status", "completed").order("started_at").limit(1).maybeSingle();
    if (first.error) logError("progress.goal_inputs.first_workout", first.error);
    const firstOn = first.data?.started_at ? isoDateInTz(new Date(first.data.started_at as string), tz) : null;
    if (firstOn && firstOn < joinedOn) startedOn = firstOn;
  }
  const window = frequencyWindow(today, startedOn);
  const [latest, training] = await Promise.all([latestPromise, getTrainingBuckets(supabase, userId, window.from, today, tz, false)]);
  if (latest.error) logError("progress.goal_inputs.weight", latest.error);
  return { latestWeightKg: latest.data ? Number(latest.data.weight_kg) : null, workoutsPerWeek: training.total / window.weeks };
}
