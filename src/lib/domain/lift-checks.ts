/**
 * One verdict for a logged set, wherever it is shown.
 *
 * `record-checks.ts` says which sets of a lift stand far above every other session the member has logged with it.
 * The answer depends on which sessions it is given. When each screen and each coach tool judged only the part of the
 * log it happened to show (the ten newest workouts, the last eight weeks), the same set was a top set in one place, a
 * record in another and a possible mistake in a third, and an ordinary session was doubted because the member's usual
 * level lay outside the part that was read.
 *
 * So a set is always judged against the lift's own history (the sessions the lift analysis reads), by `judgeLift`
 * here, and whatever shows the set is handed the verdict as data (`LiftChecks`): the sets to leave out, by their
 * database id, and one entry to name for each doubted session. Nothing that shows a slice of the log judges that
 * slice itself; without a verdict nothing is left out.
 *
 * Reading a lift's history is a database request, so `historyNeeded` says when it can be skipped without changing
 * any answer. Pure (no I/O); the loading is in src/server/coach/lift-checks.ts.
 */
import { standsApart, suspectLiftSets, type CheckedSet, type SuspectSet } from "./record-checks";
import { estimateOneRepMax } from "./strength";
import type { UnitSystem } from "./types";
import { displayWeight, weightUnit } from "./units";

/** A logged set as the checks read it. `id` is its database id, which is how a verdict is matched to a row on show. */
export interface CheckedLiftSet extends CheckedSet {
  id?: string | null;
  rpe?: number | null;
}

/** One session of a lift: one block of the exercise in one workout. Two blocks in one workout are two sessions. */
export interface CheckedLiftSession<S extends CheckedSet = CheckedLiftSet> {
  date: string;
  sets: readonly S[];
}

export interface JudgeOptions {
  /** Sessions dated after today are not part of the history. */
  today: string;
  /** See `SuspectLiftOptions.addedLoad` in record-checks.ts: such a lift is not judged. */
  addedLoad?: boolean;
}

/**
 * The check itself: the sets of this lift that stand far above every other session in `sessions`, which must be the
 * lift's own history and not a part of it. Everything that needs a verdict gets it from this function. `session` in
 * each result is the index in the list passed in.
 */
export function judgeLift<S extends CheckedSet>(sessions: readonly CheckedLiftSession<S>[], opts: JudgeOptions): SuspectSet<S>[] {
  const dated = sessions.map((s, index) => ({ s, index })).filter((x) => x.s.date <= opts.today);
  return suspectLiftSets(
    dated.map((x) => x.s),
    { addedLoad: opts.addedLoad },
  ).map((x) => ({ ...x, session: dated[x.session]!.index }));
}

/** A session with sets left out: what to name to the member, and which sets they are. */
export interface DoubtedSession {
  /** The lift (exercise slug). */
  slug: string;
  date: string;
  /** The session's best doubted set: the one to name. */
  weightKg: number;
  reps: number;
  rpe: number | null;
  /** How many of the session's doubted sets were logged at that load and reps, the named one included. */
  sets: number;
  /** The session's doubted sets at other loads or reps (a whole session typed in pounds has ramp-up sets too). */
  moreSets: number;
  /** What the named set works out at (kg of estimated 1-rep max). */
  levelKg: number;
  /** The best of the lift's sessions that are not doubted (kg): what the set was found to be far above. */
  usualBestKg: number;
  /** Database ids of every set of the session that is left out. */
  setIds: string[];
}

/** One entry per doubted session, oldest first, from what `judgeLift` returned. */
export function doubtedSessions<S extends CheckedLiftSet>(slug: string, suspects: readonly SuspectSet<S>[]): DoubtedSession[] {
  const bySession = new Map<number, SuspectSet<S>[]>();
  for (const x of suspects) bySession.set(x.session, [...(bySession.get(x.session) ?? []), x]);
  return [...bySession.values()].map((group) => {
    const named = group.find((x) => x.sessionBest) ?? group[0]!;
    const same = group.filter((x) => x.set.weightKg === named.set.weightKg && x.set.reps === named.set.reps).length;
    return {
      slug,
      date: named.date,
      weightKg: named.set.weightKg ?? 0,
      reps: named.set.reps ?? 0,
      rpe: named.set.rpe ?? null,
      sets: same,
      moreSets: group.length - same,
      levelKg: named.levelKg,
      usualBestKg: named.usualBestKg,
      setIds: group.map((x) => x.set.id).filter((id): id is string => typeof id === "string" && id !== ""),
    };
  });
}

export interface LiftVerdict {
  /** The lift's doubted sessions, oldest first. Empty when nothing is doubted. */
  doubted: DoubtedSession[];
  /** The best estimated 1-rep max among the sets that are not doubted, and the first day it was reached. */
  bestE1rmKg: number | null;
  bestDate: string | null;
}

/** The verdict for one lift from its own history: what is doubted, and the lift's best once that is left out. */
export function liftVerdict<S extends CheckedLiftSet>(slug: string, sessions: readonly CheckedLiftSession<S>[], opts: JudgeOptions): LiftVerdict {
  const suspects = judgeLift(sessions, opts);
  const left = new Set<S>(suspects.map((x) => x.set));
  let bestE1rmKg: number | null = null;
  let bestDate: string | null = null;
  for (const s of sessions.filter((x) => x.date <= opts.today).sort((a, b) => a.date.localeCompare(b.date))) {
    for (const set of s.sets) {
      if (left.has(set) || !set.weightKg || !set.reps) continue;
      const e = estimateOneRepMax(set.weightKg, set.reps);
      if (e != null && e > (bestE1rmKg ?? 0) + 1e-9) {
        bestE1rmKg = e;
        bestDate = s.date;
      }
    }
  }
  return { doubted: doubtedSessions(slug, suspects), bestE1rmKg, bestDate };
}

/**
 * What is known about one lift after a check.
 *   - `read: true`: its history was read. `LiftChecks.doubted` holds every doubted session of the lift, so any set of
 *     the lift can be looked up by id; `bestE1rmKg` and `bestDate` are the lift's best with those left out.
 *   - `read: false`: its history did not have to be read, because no session at or below `soundUpToKg` (kg of
 *     estimated 1-rep max) can be doubted, and nothing that was looked at is above it.
 */
export type LiftKnowledge = { read: true; bestE1rmKg: number | null; bestDate: string | null } | { read: false; soundUpToKg: number };

/** The verdicts for the lifts on show, as plain data: what the coach's context, the review and the tools are handed. */
export interface LiftChecks {
  /** Every doubted session of the lifts whose history was read. */
  doubted: DoubtedSession[];
  /** By exercise slug. A lift not listed has not been looked at. */
  lifts: Record<string, LiftKnowledge>;
}

/** The database ids of the sets to leave out. With no verdicts, none. */
export function doubtedSetIds(checks: LiftChecks | null | undefined, slug?: string): Set<string> {
  return new Set((checks?.doubted ?? []).filter((d) => !slug || d.slug === slug).flatMap((d) => d.setIds));
}

/**
 * Must a lift's history be read to judge the sessions on show? `levels` are those sessions' levels (`sessionLevel`),
 * one per session, each session once.
 *
 * It need not be read when the highest of them has company: another session on show whose level it does not stand
 * apart from (`standsApart`, the only comparison the check makes). Two such sessions vouch for each other in any
 * history that contains them, and every session below a session that is not doubted is not doubted either, so the
 * check cannot return a set of any session on show. The same holds when an earlier look at the lift already found a
 * session of that kind (`soundUpToKg`), when the highest level is too low to stand apart from anything, and when the
 * lift is not judged at all (`addedLoad`). In every other case the answer depends on sessions that are not on show,
 * and the history has to be read. tests/unit/lift-checks.test.ts compares this with the full check over generated logs.
 */
export function historyNeeded(levels: readonly number[], opts: { addedLoad?: boolean; soundUpToKg?: number } = {}): boolean {
  if (opts.addedLoad || !levels.length) return false;
  const [highest, next] = [...levels].sort((a, b) => b - a);
  return standsApart(highest!, Math.max(next ?? 0, opts.soundUpToKg ?? 0));
}

/**
 * A doubted session as the coach's tools report it, in the member's unit. One shape everywhere, so the same entry
 * reads the same in the lift analysis, the history tools and the target-load check.
 */
export function loggingErrorEntry(d: DoubtedSession, units: UnitSystem) {
  const w = (kg: number) => displayWeight(kg, units);
  return {
    date: d.date,
    logged: `${w(d.weightKg)} ${weightUnit(units)} × ${d.reps}`,
    sets: d.sets,
    ...(d.moreSets ? { more_sets_left_out: d.moreSets } : {}),
    estimated_1rm: w(d.levelKg),
    best_of_other_sessions: w(d.usualBestKg),
  };
}
