/**
 * Runs once around the whole integration run (vitest `globalSetup`: in the main process, before the first test file
 * and after the last).
 *
 * The test database keeps the app-wide AI counters: today's and this month's spend, simulated, since these tests never
 * reach the AI provider. Every run used to add to them. At 90% of either budget the app pauses program generation for
 * everyone and gives larger-model requests the smaller model, by design (`reserve_ai_usage`, migration
 * 20261204000108), so after enough runs in one day the tests that expect a program draft or the larger model failed
 * for that reason, which has nothing to do with what they check. Each run now starts with no recorded spend for today
 * and this month and puts back what was there when it ends: runs neither depend on that spend nor add to it. The tests
 * of the limits themselves set the counters they need. (Phase 5, QC-6.)
 *
 * Uses psql like the other database-level tests (TEST_DB_URL, default: the local Supabase CLI database). If that
 * fails, nothing is changed and the suites run as before (they skip without the stack, or fail under
 * REQUIRE_TEST_STACK).
 */
import { spawnSync } from "node:child_process";

const DB_URL = process.env.TEST_DB_URL ?? "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
const TAG = "[integration setup]";

function psql(sql: string): string | null {
  const r = spawnSync("psql", [DB_URL, "-X", "-At", "-v", "ON_ERROR_STOP=1", "-c", sql], { encoding: "utf8", timeout: 20_000 });
  return r.error || r.status !== 0 ? null : r.stdout;
}

interface Counter {
  budget: string;
  spent: string;
  reserved: string;
}

// Today's and this month's rows, as reserve_ai_usage picks them (UTC), each read as it was and set to no spend in one
// statement. The self-join returns the values from before the update.
const SNAPSHOT_AND_CLEAR = `
with k as (select (now() at time zone 'utc')::date as day, date_trunc('month', now() at time zone 'utc')::date as month),
d as (
  update public.ai_budget_days n set spent_micros = 0, reserved_micros = 0
  from public.ai_budget_days o, k where n.day = o.day and n.day = k.day
  returning o.budget_micros, o.spent_micros, o.reserved_micros
),
m as (
  update public.ai_budget_months n set spent_micros = 0, reserved_micros = 0
  from public.ai_budget_months o, k where n.month = o.month and n.month = k.month
  returning o.budget_micros, o.spent_micros, o.reserved_micros
)
select 'keys', k.day::text, k.month::text, '' from k
union all select 'day', budget_micros::text, spent_micros::text, reserved_micros::text from d
union all select 'month', budget_micros::text, spent_micros::text, reserved_micros::text from m`;

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const WHOLE = /^\d+$/;

function restoreSql(table: "ai_budget_days" | "ai_budget_months", column: "day" | "month", key: string, row: Counter | undefined): string {
  if (!row) return `delete from public.${table} where ${column} = '${key}';`;
  return (
    `insert into public.${table} (${column}, budget_micros, spent_micros, reserved_micros) ` +
    `values ('${key}', ${row.budget}, ${row.spent}, ${row.reserved}) on conflict (${column}) do update set ` +
    "budget_micros = excluded.budget_micros, spent_micros = excluded.spent_micros, reserved_micros = excluded.reserved_micros;"
  );
}

export default function setup(): () => void {
  const out = psql(SNAPSHOT_AND_CLEAR);
  const rows = new Map((out ?? "").trim().split("\n").filter(Boolean).map((line) => {
    const [name, ...rest] = line.split("|");
    return [name!, rest] as const;
  }));
  const keys = rows.get("keys");
  const counter = (name: string): Counter | undefined => {
    const r = rows.get(name);
    return r && r.every((v) => WHOLE.test(v)) ? { budget: r[0]!, spent: r[1]!, reserved: r[2]! } : undefined;
  };
  if (!keys || !DATE.test(keys[0] ?? "") || !DATE.test(keys[1] ?? "")) {
    console.warn(`${TAG} Couldn't reach the test database with psql (TEST_DB_URL); the app-wide AI counters are left as they are.`);
    return () => {};
  }
  const [day, month] = [keys[0]!, keys[1]!];
  const before = { day: counter("day"), month: counter("month") };
  console.log(`${TAG} Today's and this month's app-wide AI spend on the test database start at 0 for this run and are put back afterwards.`);
  return () => {
    const done = psql(restoreSql("ai_budget_days", "day", day, before.day) + restoreSql("ai_budget_months", "month", month, before.month));
    if (done === null) console.error(`${TAG} Couldn't put back the app-wide AI counters for ${day} and ${month} on the test database.`);
  };
}
