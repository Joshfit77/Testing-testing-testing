import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { stackAvailable } from "./helpers";

/**
 * Finishing workouts reads only those workouts' own sets (migration 133).
 *
 * When a workout becomes completed, the activation trigger (migration 051) checks whether it has a completed set. That
 * check used to be one query over the member's sets, and with stale row estimates the planner read far more of them
 * than the workout has: finishing 100 workouts with no completed set read every one of the member's 1,200 sets each time
 * (120,000 rows), and in timed runs each finish got slower as the member's history grew (an integration run's history import passed the 8-second statement limit). The
 * check now looks up each of the workout's exercises by its own index and stops at the first completed set.
 *
 * Counting rows read (pg_stat_xact_user_tables, this transaction only) does not depend on the machine's speed, so the
 * test is exact where a timing test would be flaky. Everything runs as the server's role inside one transaction that is
 * rolled back, with a synthetic account, so no row is kept.
 */
let available = false;

beforeAll(async () => {
  available = await stackAvailable();
});

type Result = { setRowsRead: number; events: Record<string, number> };

function finishMany(opts: { history: number; finish: number; completedSets: boolean }): Result {
  const db = process.env.TEST_DB_URL ?? "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
  const uid = randomUUID();
  const { history, finish, completedSets } = opts;
  if (!Number.isInteger(history) || !Number.isInteger(finish) || finish > history) throw new Error("bad test input");
  const sql = `
begin;
insert into auth.users (id, instance_id, aud, role, email)
  values ('${uid}', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'finish-reads-${uid}@example.invalid');
set local role service_role;
insert into public.workout_sessions (user_id, client_id, name, status, started_at, total_volume_kg)
  select '${uid}', gen_random_uuid(), 'History', 'in_progress', timestamptz '2025-01-01' + (g * 12 || ' hours')::interval, 100
  from generate_series(1, ${history}) g;
insert into public.workout_exercises (session_id, user_id, exercise_id, position)
  select w.id, w.user_id, (select id from public.exercises where slug = 'bench-press'), 0
  from public.workout_sessions w where w.user_id = '${uid}';
insert into public.workout_sets (workout_exercise_id, user_id, set_number, reps, weight_kg, completed)
  select e.id, e.user_id, n, 5, 100, ${completedSets ? "true" : "false"}
  from public.workout_exercises e, generate_series(1, 3) n where e.user_id = '${uid}';
create temp table reads_before on commit drop as
  select coalesce(seq_tup_read, 0) + coalesce(idx_tup_fetch, 0) as n
  from pg_stat_xact_user_tables where relid = 'public.workout_sets'::regclass;
update public.workout_sessions set status = 'completed', ended_at = started_at + interval '1 hour'
  where id in (select id from public.workout_sessions where user_id = '${uid}' order by started_at desc limit ${finish});
select 'reads=' || ((select coalesce(seq_tup_read, 0) + coalesce(idx_tup_fetch, 0)
  from pg_stat_xact_user_tables where relid = 'public.workout_sets'::regclass) - (select n from reads_before));
select 'event=' || event || '=' || count(*) from public.activation_events where user_id = '${uid}' group by event;
rollback;`;
  const r = spawnSync("psql", [db, "-X", "-q", "-At", "-v", "ON_ERROR_STOP=1"], { input: sql, encoding: "utf8" });
  if (r.error || r.status !== 0) throw new Error(`psql failed (is psql installed and TEST_DB_URL right?): ${r.error?.message ?? r.stderr}`);
  const lines = r.stdout.split("\n");
  const reads = lines.find((l) => l.startsWith("reads="));
  if (!reads) throw new Error(`no read count in psql output: ${r.stdout}`);
  const events: Record<string, number> = {};
  for (const l of lines) {
    const m = /^event=([a-z_]+)=(\d+)$/.exec(l);
    if (m?.[1] && m[2]) events[m[1]] = Number(m[2]);
  }
  return { setRowsRead: Number(reads.slice("reads=".length)), events };
}

describe("finishing workouts reads only their own sets", () => {
  it("100 finishes in one statement read at most each workout's three sets, and still record every event", () => {
    if (!available) return;
    const r = finishMany({ history: 400, finish: 100, completedSets: true });
    // The lookup stops at a workout's first completed set: one row each. Before migration 133 this read 14,950.
    expect(r.setRowsRead).toBeLessThanOrEqual(100 * 3);
    expect(r.events).toEqual({ workout_started: 400, set_completed: 100, workout_completed: 100 });
  });

  it("a workout with no completed set reads its own sets only and records no set_completed", () => {
    if (!available) return;
    const r = finishMany({ history: 400, finish: 100, completedSets: false });
    // Before migration 133 every finish read all of the member's sets here: 120,000 rows.
    expect(r.setRowsRead).toBeLessThanOrEqual(100 * 3);
    expect(r.events).toEqual({ workout_started: 400, workout_completed: 100 });
  });

  it("the rows read do not grow with the member's history", () => {
    if (!available) return;
    // Workouts without a completed set are the worst case: the lookup has to look at each of their sets.
    const small = finishMany({ history: 100, finish: 100, completedSets: false });
    const large = finishMany({ history: 1000, finish: 100, completedSets: false });
    expect(large.setRowsRead).toBeLessThanOrEqual(small.setRowsRead);
  });
});
