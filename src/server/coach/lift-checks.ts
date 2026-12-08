import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { isoDateInTz } from "@/lib/domain/dates";
import { measureFor } from "@/lib/domain/exercise-milestones";
import { historyNeeded, liftVerdict, type LiftChecks, type LiftVerdict } from "@/lib/domain/lift-checks";
import { sessionLevel, type CheckedSet } from "@/lib/domain/record-checks";
import { logError } from "@/server/log";

/**
 * Which logged sets are probably typing mistakes, worked out from each lift's own history.
 *
 * The coach's context, the training review and the coach tools each show a different part of a member's log. They
 * all get their verdicts here, so one set has one verdict wherever it appears (src/lib/domain/lift-checks.ts has the
 * rules). Every query runs on the member's own session (RLS) with an explicit user_id filter, and only reads.
 */

/**
 * True when the load logged for this lift is only what was added to the member's own bodyweight (weighted dips,
 * pull-ups). The exercise catalogue has no field of its own for that; this is the test the app already uses to keep
 * these lifts' records apart. Such a lift is not judged: the plate alone says little about how strong a set was.
 */
export const isAddedLoadLift = (slug: string): boolean => measureFor(slug) === "bodyweight";

/** A lift's history for the checks and the lift analysis: its newest logged sessions, at most this many. */
export const LIFT_HISTORY_SESSIONS = 500;

const LIFT_HISTORY_SELECT =
  "id, skipped, session:workout_sessions!inner(started_at, status), sets:workout_sets(id, reps, weight_kg, duration_seconds, rpe, completed, is_warmup)";

export interface LiftHistorySet {
  id: string;
  reps: number | null;
  weightKg: number | null;
  rpe: number | null;
  seconds: number | null;
}

export interface LiftHistorySession {
  date: string;
  sets: LiftHistorySet[];
}

interface RawHistoryRow {
  session: { started_at: string };
  sets: { id: string; reps: number | null; weight_kg: number | string | null; duration_seconds: number | null; rpe: number | string | null; completed: boolean; is_warmup: boolean }[] | null;
}

/**
 * Every session in which the member did this lift, newest first: completed workouts, not skipped, completed sets
 * that are not warm-ups. This is the history a set is judged against, and the one analyze_lift_progress reports on.
 * Throws when the read fails.
 */
export async function loadLiftHistory(supabase: SupabaseClient, userId: string, exerciseId: string, timeZone: string): Promise<LiftHistorySession[]> {
  const { data, error } = await supabase
    .from("workout_exercises")
    .select(LIFT_HISTORY_SELECT)
    .eq("user_id", userId)
    .eq("exercise_id", exerciseId)
    .eq("skipped", false)
    .eq("session.status", "completed")
    .order("created_at", { ascending: false })
    .limit(LIFT_HISTORY_SESSIONS);
  if (error) throw error;
  return ((data ?? []) as unknown as RawHistoryRow[])
    .map((r) => ({
      date: isoDateInTz(new Date(r.session.started_at), timeZone),
      sets: (r.sets ?? [])
        .filter((s) => s.completed && !s.is_warmup)
        .map((s) => ({ id: s.id, reps: s.reps, weightKg: s.weight_kg == null ? null : Number(s.weight_kg), rpe: s.rpe == null ? null : Number(s.rpe), seconds: s.duration_seconds })),
    }))
    .filter((s) => s.sets.length);
}

export interface LiftCheckContext {
  supabase: SupabaseClient;
  userId: string;
  timeZone: string;
  today: string;
}

/** One session of a lift that is about to be shown: one logged block of the exercise in one workout. */
export interface SeenLiftSession {
  slug: string;
  exerciseId: string;
  /** The block's database id. A session met twice (among the newest workouts and as a record's workout) counts once. */
  blockId?: string | null;
  date: string;
  /** Its completed sets that are not warm-ups. */
  sets: readonly CheckedSet[];
}

/**
 * The verdicts for the sessions about to be shown.
 *
 * A lift's history is read only when the sessions on show cannot settle it between them (`historyNeeded`); all the
 * reads go out together. `known` is what an earlier look in the same turn found (the coach's context is loaded before
 * its tools run): a lift whose history was read then is not read again.
 *
 * A history that fails to load leaves that lift unjudged, and nothing of it is left out: the caller's own figures
 * still stand, as they did before these checks existed, and the failure is logged.
 */
export async function loadLiftChecks(ctx: LiftCheckContext, seen: readonly SeenLiftSession[], known?: LiftChecks | null): Promise<LiftChecks> {
  const out: LiftChecks = { doubted: [...(known?.doubted ?? [])], lifts: { ...(known?.lifts ?? {}) } };
  const onShow = new Map<string, { exerciseId: string; levels: number[]; blocks: Set<string> }>();
  for (const s of seen) {
    if (!s.exerciseId || s.date > ctx.today) continue;
    const level = sessionLevel(s.sets);
    if (level == null) continue;
    const lift = onShow.get(s.slug) ?? { exerciseId: s.exerciseId, levels: [], blocks: new Set<string>() };
    onShow.set(s.slug, lift);
    if (s.blockId) {
      if (lift.blocks.has(s.blockId)) continue;
      lift.blocks.add(s.blockId);
    }
    lift.levels.push(level);
  }

  const toRead: { slug: string; exerciseId: string }[] = [];
  for (const [slug, lift] of onShow) {
    const before = out.lifts[slug];
    if (before?.read || isAddedLoadLift(slug)) continue;
    const soundUpToKg = before?.soundUpToKg ?? 0;
    if (historyNeeded(lift.levels, { soundUpToKg })) toRead.push({ slug, exerciseId: lift.exerciseId });
    else out.lifts[slug] = { read: false, soundUpToKg: Math.max(soundUpToKg, ...lift.levels) };
  }

  const verdicts = await Promise.all(
    toRead.map(async (lift) => {
      try {
        return liftVerdict(lift.slug, await loadLiftHistory(ctx.supabase, ctx.userId, lift.exerciseId, ctx.timeZone), { today: ctx.today });
      } catch (err) {
        logError("coach.lift_checks", err);
        return null;
      }
    }),
  );
  verdicts.forEach((verdict, i) => {
    if (!verdict) return;
    out.doubted.push(...verdict.doubted);
    out.lifts[toRead[i]!.slug] = { read: true, bestE1rmKg: verdict.bestE1rmKg, bestDate: verdict.bestDate };
  });
  return out;
}

/**
 * The verdict for one lift, for a tool that reports on that lift alone: from `known` when its history was already
 * read this turn, otherwise from the history. Throws when the read fails.
 */
export async function loadLiftVerdict(ctx: LiftCheckContext, exercise: { id: string; slug: string }, known?: LiftChecks | null): Promise<LiftVerdict> {
  const before = known?.lifts[exercise.slug];
  if (before?.read) return { doubted: (known?.doubted ?? []).filter((d) => d.slug === exercise.slug), bestE1rmKg: before.bestE1rmKg, bestDate: before.bestDate };
  return liftVerdict(exercise.slug, await loadLiftHistory(ctx.supabase, ctx.userId, exercise.id, ctx.timeZone), { today: ctx.today, addedLoad: isAddedLoadLift(exercise.slug) });
}
