/**
 * Verdicts on logged sets for tests of the pure formatters, worked out the way the server works them out: from the
 * lift's whole history, by the one check everything uses (src/lib/domain/lift-checks.ts).
 */
import { liftVerdict, type CheckedLiftSession, type CheckedLiftSet, type LiftChecks } from "@/lib/domain/lift-checks";

/** Give every set a database id, as a set read from the log has. */
type SetOf<T extends { sets: readonly object[] }> = T["sets"] extends readonly (infer S)[] ? S : never;
export function withSetIds<T extends { date: string; sets: readonly object[] }>(sessions: readonly T[], prefix = "set"): (Omit<T, "sets"> & { sets: (SetOf<T> & { id: string })[] })[] {
  return sessions.map((session, i) => ({ ...session, sets: session.sets.map((set, j) => ({ ...set, id: `${prefix}-${i + 1}-${j + 1}` }) as SetOf<T> & { id: string }) }));
}

/** The verdicts for one lift from its whole history, in the shape the context, the review and the tools are handed. */
export function checksFor(slug: string, history: readonly CheckedLiftSession<CheckedLiftSet>[], today: string, opts: { addedLoad?: boolean } = {}): LiftChecks {
  const verdict = liftVerdict(slug, history, { today, addedLoad: opts.addedLoad });
  return { doubted: verdict.doubted, lifts: { [slug]: { read: true, bestE1rmKg: verdict.bestE1rmKg, bestDate: verdict.bestDate } } };
}

/** A small repeatable random number generator (0 up to 1), so a log generated for a test can be generated again from its seed. */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
