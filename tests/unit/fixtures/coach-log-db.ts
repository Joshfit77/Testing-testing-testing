/**
 * A member's training log held in memory, answering the coach's requests the way the database would: the tables and
 * filters that the coach's snapshot, the training review and the coach tools use. It is built on the recording fake
 * in fake-supabase.ts, so a test can also count which requests were made.
 *
 * Records are worked out the way the app does when a workout is saved (a row each time a best is beaten, tied to the
 * workout that set it), so a mistyped set leaves the same trail here as it does for a real member.
 */
import { bestsFromSets, detectNewRecords, type PersonalBest } from "@/lib/domain/strength";
import { fakeSupabase, type FakeCall } from "./fake-supabase";

export interface LogSet {
  weightKg: number | null;
  reps: number | null;
  rpe?: number | null;
}

export interface LogWorkout {
  /** YYYY-MM-DD; the workout starts at 17:00 UTC that day. */
  date: string;
  name?: string;
  exercises: { slug: string; sets: LogSet[] }[];
}

/** The few catalogue facts the review and the tools read. A slug not listed here is a plain barbell lift. */
const CATALOGUE: Record<string, { name: string; primary: string[]; secondary: string[]; equipment: string[] }> = {
  "back-squat": { name: "Back Squat", primary: ["quadriceps", "glutes"], secondary: ["hamstrings"], equipment: ["barbell", "rack"] },
  "bench-press": { name: "Bench Press", primary: ["chest", "triceps"], secondary: ["front deltoids"], equipment: ["barbell", "bench"] },
  deadlift: { name: "Deadlift", primary: ["hamstrings", "glutes"], secondary: ["spinal erectors"], equipment: ["barbell"] },
  dips: { name: "Parallel Bar Dip", primary: ["chest", "triceps"], secondary: ["front deltoids"], equipment: ["dip_station"] },
};

/** The number of sessions a read of one lift's history asks for (LIFT_HISTORY_SESSIONS in src/server/coach/lift-checks.ts). */
const HISTORY_LIMIT = 500;

const titled = (slug: string) => slug.replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
export const exerciseId = (slug: string) => `ex-${slug}`;

interface SetRow {
  id: string;
  set_number: number;
  reps: number | null;
  weight_kg: number | null;
  duration_seconds: null;
  rpe: number | null;
  completed: true;
  is_warmup: false;
}

interface BlockRow {
  id: string;
  session_id: string;
  exercise_id: string;
  position: number;
  skipped: false;
  skip_reason: null;
  created_at: string;
  exercise: { id: string; slug: string; name: string; category: string; primary_muscles: string[]; secondary_muscles: string[]; equipment: string[] };
  sets: SetRow[];
}

interface SessionRow {
  id: string;
  name: string;
  status: "completed";
  started_at: string;
  ended_at: string;
  total_volume_kg: number;
  program_day_id: null;
  workout_exercises: BlockRow[];
}

const filterValue = (call: FakeCall, name: string, column: string): unknown => call.filters.find((f) => f[0] === name && f[1] === column)?.[2];
const limitOf = (call: FakeCall) => (call.filters.find((f) => f[0] === "limit")?.[1] as number | undefined) ?? Infinity;
/** Sort by the request's `order(column, { ascending })`, if it has one. */
function ordered<T>(rows: T[], call: FakeCall, read: (row: T, column: string) => string | number): T[] {
  const order = call.filters.find((f) => f[0] === "order");
  if (!order) return rows;
  const column = order[1] as string;
  const ascending = (order[2] as { ascending?: boolean } | undefined)?.ascending !== false;
  return [...rows].sort((a, b) => {
    const x = read(a, column);
    const y = read(b, column);
    return (x < y ? -1 : x > y ? 1 : 0) * (ascending ? 1 : -1);
  });
}

/**
 * The log as a database. `units` and `timezone` are the member's profile; everything else the snapshot asks for
 * (food, steps, program, check-ins) is empty.
 */
export function memberLogDb(workouts: LogWorkout[], profile: { units?: "metric" | "imperial"; timezone?: string } = {}) {
  const sessions: SessionRow[] = [...workouts]
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((w, n) => {
      const id = `w${n + 1}`;
      const started = `${w.date}T17:00:00.000Z`;
      const blocks: BlockRow[] = w.exercises.map((e, k) => {
        const facts = CATALOGUE[e.slug] ?? { name: titled(e.slug), primary: ["chest"], secondary: [], equipment: ["barbell"] };
        const blockId = `${id}-e${k + 1}`;
        return {
          id: blockId,
          session_id: id,
          exercise_id: exerciseId(e.slug),
          position: k,
          skipped: false,
          skip_reason: null,
          created_at: `${w.date}T17:${String(k).padStart(2, "0")}:00.000Z`,
          exercise: { id: exerciseId(e.slug), slug: e.slug, name: facts.name, category: "strength", primary_muscles: facts.primary, secondary_muscles: facts.secondary, equipment: facts.equipment },
          sets: e.sets.map((s, j) => ({ id: `${blockId}-s${j + 1}`, set_number: j + 1, reps: s.reps, weight_kg: s.weightKg, duration_seconds: null, rpe: s.rpe === undefined ? 8 : s.rpe, completed: true, is_warmup: false })),
        };
      });
      return {
        id,
        name: w.name ?? "Workout",
        status: "completed",
        started_at: started,
        ended_at: `${w.date}T18:00:00.000Z`,
        total_volume_kg: blocks.reduce((sum, b) => sum + b.sets.reduce((v, s) => v + (s.reps ?? 0) * (s.weight_kg ?? 0), 0), 0),
        program_day_id: null,
        workout_exercises: blocks,
      };
    });
  const blocks = sessions.flatMap((s) => s.workout_exercises.map((b) => ({ ...b, session: { id: s.id, started_at: s.started_at, status: s.status, name: s.name } })));

  // A record row each time a workout beats the lift's best so far, as the app writes them when a workout is saved.
  const records: Record<string, unknown>[] = [];
  const bests = new Map<string, PersonalBest[]>();
  for (const s of sessions) {
    for (const exId of new Set(s.workout_exercises.map((b) => b.exercise_id))) {
      const mine = s.workout_exercises.filter((b) => b.exercise_id === exId);
      const sets = mine.flatMap((b) => b.sets.map((x) => ({ reps: x.reps, weightKg: x.weight_kg, completed: true, isWarmup: false })));
      const before = bests.get(exId) ?? [];
      const fresh = detectNewRecords(before, bestsFromSets(sets));
      for (const r of fresh) {
        records.push({
          id: `pr${records.length + 1}`,
          exercise_id: exId,
          record_type: r.recordType,
          value: r.value,
          weight_kg: r.weightKg ?? null,
          reps: r.reps ?? null,
          session_id: s.id,
          achieved_at: s.ended_at,
          exercise: { id: exId, name: mine[0]!.exercise.name, slug: mine[0]!.exercise.slug },
          session: { id: s.id, started_at: s.started_at, status: s.status, workout_exercises: s.workout_exercises },
        });
      }
      bests.set(exId, [...before.filter((b) => !fresh.some((f) => f.recordType === b.recordType)), ...fresh]);
    }
  }

  const answer = (call: FakeCall) => {
    if (call.table === "profiles") return { data: { unit_system: profile.units ?? "metric", timezone: profile.timezone ?? "UTC", wellness_consent_at: null, ai_data_consent_at: "2026-01-01T00:00:00Z" } };
    if (call.table === "exercises") {
      const slug = filterValue(call, "eq", "slug") as string | undefined;
      const known = slug ? blocks.find((b) => b.exercise.slug === slug)?.exercise : undefined;
      return { data: known ? { ...known, is_published: true } : null };
    }
    if (call.table === "workout_sessions") {
      const since = filterValue(call, "gte", "started_at") as string | undefined;
      const rows = ordered(sessions.filter((s) => !since || s.started_at >= since), call, (s, c) => String(s[c as keyof SessionRow]));
      return { data: rows.slice(0, limitOf(call)) };
    }
    if (call.table === "workout_exercises") {
      const exId = filterValue(call, "eq", "exercise_id") as string | undefined;
      const rows = ordered(blocks.filter((b) => !exId || b.exercise_id === exId), call, (b, c) => String(b[c as keyof BlockRow]));
      return { data: rows.slice(0, limitOf(call)) };
    }
    if (call.table === "personal_records") {
      const type = filterValue(call, "eq", "record_type");
      const exId = filterValue(call, "eq", "exercise_id");
      const rows = ordered(records.filter((r) => (!type || r.record_type === type) && (!exId || r.exercise_id === exId)), call, (r, c) => r[c] as string | number);
      return { data: rows.slice(0, limitOf(call)) };
    }
    return { data: null };
  };

  const db = fakeSupabase(answer);

  // A read of one lift's history takes a moment here, as it does over a network, so that a test can tell whether
  // several of them were sent together (all waiting at once) or one after another.
  let waiting = 0;
  let mostAtOnce = 0;
  const from = (table: string) => {
    const builder = db.client.from(table) as Record<string, (...args: unknown[]) => unknown>;
    if (table !== "workout_exercises") return builder;
    let history = false;
    const limit = builder.limit!;
    builder.limit = (n: unknown) => {
      history = n === HISTORY_LIMIT;
      return limit(n);
    };
    const then = builder.then!;
    builder.then = (resolve: unknown, reject: unknown) => {
      if (!history) return then(resolve, reject);
      waiting += 1;
      mostAtOnce = Math.max(mostAtOnce, waiting);
      return new Promise((done) => setTimeout(done, 0)).then(() => {
        waiting -= 1;
        return then(resolve, reject);
      });
    };
    return builder;
  };

  return {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    client: { from } as any,
    calls: db.calls,
    /** How many times one lift's own history was read (the request the lift analysis makes: its newest 500 sessions). */
    historyReads: (slug?: string) =>
      db.calls.filter((c) => c.table === "workout_exercises" && limitOf(c) === HISTORY_LIMIT && (!slug || filterValue(c, "eq", "exercise_id") === exerciseId(slug))).length,
    /** The most history reads that were waiting for an answer at the same moment. */
    historyReadsAtOnce: () => mostAtOnce,
    /** Every logged session of one lift, oldest first, with the database ids of its sets: the whole history, for comparing. */
    liftSessions: (slug: string) =>
      [...blocks]
        .filter((b) => b.exercise.slug === slug)
        .sort((a, b) => a.session.started_at.localeCompare(b.session.started_at) || a.position - b.position)
        .map((b) => ({ date: b.session.started_at.slice(0, 10), sets: b.sets.map((x) => ({ id: x.id, reps: x.reps, weightKg: x.weight_kg, rpe: x.rpe })) })),
    slugs: () => [...new Set(blocks.map((b) => b.exercise.slug))],
  };
}
