import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { addDays, daysBetween } from "@/lib/domain/dates";
import { logError } from "@/server/log";
import { getTrainingBuckets } from "@/server/services/progress";

/** Workouts per week for a frequency goal are measured over the last four weeks. */
export const FREQUENCY_WINDOW_DAYS = 28;

/** The frequency-goal window: the last four weeks, or since sign-up for a newer member (counted as at least a week). */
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
  const window = frequencyWindow(today, joinedOn);
  const [latest, training] = await Promise.all([
    supabase.from("weight_entries").select("weight_kg").eq("user_id", userId).order("recorded_on", { ascending: false }).limit(1).maybeSingle(),
    getTrainingBuckets(supabase, userId, window.from, today, tz, false),
  ]);
  if (latest.error) logError("progress.goal_inputs.weight", latest.error);
  return { latestWeightKg: latest.data ? Number(latest.data.weight_kg) : null, workoutsPerWeek: training.total / window.weeks };
}
