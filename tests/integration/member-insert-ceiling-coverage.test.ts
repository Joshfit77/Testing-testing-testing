import { spawnSync } from "node:child_process";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestUser, deleteTestUser, grantPlan, serviceClient, stackAvailable, type TestUser } from "./helpers";

/**
 * Every table a member can add rows to directly has a bound on how fast (or how far) one account can grow it: the
 * daily insert ceiling (migrations 125 and 129), or a reason it doesn't need one that the database itself shows (only
 * staff may write it, members have no insert right, one row per member, or a total-count limit of its own). A new
 * member-writable table fails this test until it gets the ceiling or a reason here.
 */
let available = false;
const users: TestUser[] = [];
const svc = serviceClient();

beforeAll(async () => {
  available = await stackAvailable();
});
afterAll(async () => {
  await Promise.all(users.map((u) => deleteTestUser(u)));
});

async function member(label: string): Promise<TestUser> {
  const u = await createTestUser(label);
  users.push(u);
  return u;
}

function psql(sql: string): string {
  const db = process.env.TEST_DB_URL ?? "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
  const r = spawnSync("psql", [db, "-X", "-q", "-At", "-v", "ON_ERROR_STOP=1", "-c", sql], { encoding: "utf8" });
  if (r.error || r.status !== 0) throw new Error(`psql failed: ${r.error?.message ?? r.stderr}`);
  return r.stdout.trim();
}
const rows = (sql: string): string[][] => psql(sql).split("\n").filter(Boolean).map((l) => l.split("|"));

type Reason =
  | { kind: "staff-only"; why: string }
  | { kind: "no-insert-right"; why: string }
  | { kind: "one-row-per-member"; why: string }
  | { kind: "total-limit"; trigger: string; why: string };

/** Member-insertable tables without the daily ceiling, each with a reason the test checks against the catalog. */
const NOT_COUNTED: Record<string, Reason> = {
  content_items: { kind: "staff-only", why: "only staff (is_admin) may write it" },
  exercise_alternatives: { kind: "staff-only", why: "only staff (is_admin) may write it" },
  exercise_media: { kind: "staff-only", why: "only staff (is_admin) may write it" },
  exercises: { kind: "staff-only", why: "only staff (is_admin) may write it" },
  feature_flags: { kind: "staff-only", why: "only staff (is_admin) may write it" },
  program_categories: { kind: "staff-only", why: "only staff (is_admin) may write it" },
  accountability_invites: { kind: "no-insert-right", why: "members have no INSERT right on the table; invites are made by a server function" },
  friend_invites: { kind: "no-insert-right", why: "members have no INSERT right on the table; invites are made by a server function" },
  bible_reading_state: { kind: "one-row-per-member", why: "primary key is user_id" },
  faith_reminder_prefs: { kind: "one-row-per-member", why: "primary key is user_id" },
  grocery_lists: { kind: "one-row-per-member", why: "primary key is user_id" },
  meal_plan_settings: { kind: "one-row-per-member", why: "primary key is user_id" },
  notification_prefs: { kind: "one-row-per-member", why: "primary key is user_id" },
  nutrition_goals: { kind: "one-row-per-member", why: "primary key is user_id" },
  onboarding_answers: { kind: "one-row-per-member", why: "primary key is user_id" },
  onboarding_drafts: { kind: "one-row-per-member", why: "primary key is user_id" },
  body_scans: { kind: "total-limit", trigger: "body_scans_limit", why: "at most 200 scans per member" },
  coach_memories: { kind: "total-limit", trigger: "coach_memories_limit", why: "at most 100 memories per member" },
  notification_devices: { kind: "total-limit", trigger: "notification_devices_limit", why: "keeps the 10 most recent devices" },
  sleep_sessions: { kind: "total-limit", trigger: "sleep_sessions_limit", why: "at most 4,000 sessions per member (sleep import)" },
  sleep_stages: { kind: "total-limit", trigger: "sleep_stages_limit", why: "at most 1,000 stages per session, and sessions are limited" },
};

const memberInsertable = () =>
  psql(`
    select string_agg(distinct c.relname, ',' order by c.relname)
    from pg_policy p join pg_class c on c.oid = p.polrelid
    where c.relnamespace = 'public'::regnamespace and p.polcmd in ('a', '*')
      and (p.polroles && array(select oid from pg_roles where rolname in ('authenticated', 'anon'))::oid[] or 0::oid = any(p.polroles))`).split(",");

const ceilingTables = () =>
  new Map(
    rows(`
      select c.relname, coalesce(nullif(encode(t.tgargs, 'escape'), ''), '-'), t.tgtype, t.tgfoid::regproc::text, (t.tgnewtable is not null)::text
      from pg_trigger t join pg_class c on c.oid = t.tgrelid
      where c.relnamespace = 'public'::regnamespace and t.tgname = 'member_daily_insert_ceiling'`).map(([table, args, type, fn, transition]) => [
      table!,
      { args: args!.replace(/\\000$/, "").replace(/\\000/g, ","), type: Number(type), fn: fn!, transition: transition === "true" },
    ]),
  );

describe("member-insertable tables are bounded", () => {
  it("every table with a member INSERT policy has the daily ceiling or a checked reason it doesn't need one", (ctx) => {
    if (!available) ctx.skip();
    const tables = memberInsertable();
    const covered = ceilingTables();
    const unbounded: string[] = [];
    for (const table of tables) {
      if (covered.has(table)) continue;
      const reason = NOT_COUNTED[table];
      if (!reason) {
        unbounded.push(table);
        continue;
      }
      if (reason.kind === "staff-only") {
        // Every policy that lets a signed-in request add rows checks is_admin() and nothing else.
        const checks = rows(`
          select coalesce(pg_get_expr(p.polwithcheck, p.polrelid), pg_get_expr(p.polqual, p.polrelid), '')
          from pg_policy p where p.polrelid = 'public.${table}'::regclass and p.polcmd in ('a', '*') and p.polpermissive`).map((r) => r[0]);
        expect(checks.length, table).toBeGreaterThan(0);
        for (const check of checks) expect(check, table).toBe("( SELECT is_admin() AS is_admin)");
      } else if (reason.kind === "no-insert-right") {
        expect(psql(`select has_table_privilege('authenticated', 'public.${table}', 'INSERT') or has_table_privilege('anon', 'public.${table}', 'INSERT')`), table).toBe("f");
      } else if (reason.kind === "one-row-per-member") {
        const pk = psql(`
          select string_agg(a.attname, ',' order by a.attnum) from pg_index i
          join pg_attribute a on a.attrelid = i.indrelid and a.attnum = any(i.indkey)
          where i.indrelid = 'public.${table}'::regclass and i.indisprimary`);
        expect(pk, table).toBe("user_id");
      } else {
        expect(psql(`select count(*) from pg_trigger where tgrelid = 'public.${table}'::regclass and tgname = '${reason.trigger}' and not tgisinternal and tgenabled <> 'D'`), table).toBe("1");
      }
    }
    expect(unbounded, "member-insertable tables with no daily ceiling and no reason in NOT_COUNTED").toEqual([]);
    // No stale reasons: everything listed is still member-insertable and still lacks the ceiling.
    for (const table of Object.keys(NOT_COUNTED)) {
      expect(tables, table).toContain(table);
      expect(covered.has(table), table).toBe(false);
    }
    // Each ceiling is an enabled statement-level AFTER INSERT trigger that sees the inserted rows.
    for (const [table, t] of covered) {
      // tgtype bits: 1 = row-level (must be off), 2 = BEFORE (off), 4 = INSERT (on).
      expect(t.type & 1, table).toBe(0);
      expect(t.type & 2, table).toBe(0);
      expect(t.type & 4, table).toBe(4);
      expect(t.transition, table).toBe(true);
    }
  });

  it("covers the tables the review listed, with ceilings far above what the app writes", (ctx) => {
    if (!available) ctx.skip();
    const covered = ceilingTables();
    const expected: Record<string, number> = {
      foods: 5000, daily_steps: 5000, faith_reminders: 5000, notification_reminders: 5000, supplement_stack: 5000,
      fitness_goals: 5000, faith_daily_goals: 5000, training_adjustments: 5000, training_recommendation_decisions: 5000,
      sleep_import_runs: 5000, bible_study_progress: 5000, workout_template_exercises: 5000, workout_templates: 5000,
      meal_plans: 5000, meal_plan_entries: 20000, training_programs: 5000, program_weeks: 5000, program_days: 10000,
      program_exercises: 50000, user_programs: 5000, planned_session_overrides: 5000, exercise_targets: 5000,
      challenge_enrollments: 5000, habit_program_enrollments: 5000, discipline_goals: 5000, running_goals: 5000,
      progress_photos: 5000, body_scan_photos: 5000,
    };
    for (const [table, ceiling] of Object.entries(expected)) {
      expect(covered.get(table)?.args, table).toBe(String(ceiling));
    }
  });

  it("a member's bulk insert of custom foods past the ceiling is refused and nothing from it is kept", async (ctx) => {
    if (!available) ctx.skip();
    const u = await member("ceiling-foods");
    const foods = (n: number, tag: string) =>
      Array.from({ length: n }, (_, i) => ({ owner_id: u.id, name: `Food ${tag} ${i}`, serving_size: 100, serving_unit: "g", calories: 100, source: "custom" }));
    const tooMany = await u.client.from("foods").insert(foods(5001, "a"));
    expect(tooMany.error?.message).toMatch(/daily_insert_limit/);
    expect((await svc.from("foods").select("id", { count: "exact", head: true }).eq("owner_id", u.id)).count).toBe(0);
    // Ordinary use is untouched, and the server's own writes are not counted.
    expect((await u.client.from("foods").insert(foods(3, "b"))).error).toBeNull();
    expect((await svc.from("foods").insert(foods(2, "c"))).error).toBeNull();
    expect((await svc.from("member_daily_insert_counts").select("inserted").eq("user_id", u.id).eq("table_name", "foods").single()).data?.inserted).toBe(3);
  });

  it("rows in tables with no owner column (program weeks, days, exercises) count against the member who adds them", async (ctx) => {
    if (!available) ctx.skip();
    const u = await member("ceiling-program");
    await grantPlan(u, "plus");
    const { data: program, error: pErr } = await u.client
      .from("training_programs")
      .insert({ owner_id: u.id, name: "Ceiling", slug: `ceiling-${u.id}`, source: "custom", is_published: false, tier: "free", difficulty: "beginner", session_minutes: 45, days_per_week: 1, duration_weeks: 1 })
      .select("id")
      .single();
    expect(pErr).toBeNull();
    const { data: week } = await u.client.from("program_weeks").insert({ program_id: program!.id, week_number: 1 }).select("id").single();
    const { data: day } = await u.client.from("program_days").insert({ week_id: week!.id, day_number: 1, name: "Day 1" }).select("id").single();
    const { data: ex } = await svc.from("exercises").select("id").order("slug").limit(1).single();
    const add = (from: number, n: number) =>
      u.client.from("program_exercises").insert(Array.from({ length: n }, (_, i) => ({ day_id: day!.id, exercise_id: ex!.id, position: from + i, sets: 3, reps: "8", rest_seconds: 90 })));
    expect((await add(0, 10)).error).toBeNull();
    const count = () => svc.from("member_daily_insert_counts").select("table_name, inserted").eq("user_id", u.id);
    expect(Object.fromEntries(((await count()).data ?? []).map((r) => [r.table_name, r.inserted]))).toMatchObject({ training_programs: 1, program_weeks: 1, program_days: 1, program_exercises: 10 });
    // As if the member had already added 49,995 program exercises today: 5 more fit, the next is refused.
    psql(`update public.member_daily_insert_counts set inserted = 49995 where user_id = '${u.id}' and table_name = 'program_exercises'`);
    expect((await add(10, 5)).error).toBeNull();
    expect((await add(15, 1)).error?.message).toMatch(/daily_insert_limit/);
    expect((await svc.from("program_exercises").select("id", { count: "exact", head: true }).eq("day_id", day!.id)).count).toBe(15);
  });

  it("the largest program the builder makes can be saved several times in a day, far under the ceilings", async (ctx) => {
    if (!available) ctx.skip();
    const { createPrivateProgram } = await import("@/server/services/programs");
    const { loadExercises, toCatalog } = await import("@/server/services/catalog");
    const { buildCustomProgram } = await import("@/lib/domain/custom-programs");
    const { EQUIPMENT } = await import("@/lib/domain/types");
    const u = await member("ceiling-big-program");
    await grantPlan(u, "plus");
    // Show prep at its longest (24 weeks, 6 days): 1,080 exercise rows, the most of any builder setting.
    const seed = buildCustomProgram(
      { type: "show_prep", goal: "first_show", experience: "advanced", daysPerWeek: 6, sessionMinutes: 120, weeks: 24, units: "metric", age: 30, heightCm: 180, bodyweightKg: 85, maxesKg: {}, cardio: null, division: "classic_physique", equipment: [...EQUIPMENT] },
      toCatalog(await loadExercises(u.client)),
    );
    for (let i = 0; i < 3; i++) await createPrivateProgram(u.client, u.id, seed, "custom");
    const counts = Object.fromEntries(((await svc.from("member_daily_insert_counts").select("table_name, inserted").eq("user_id", u.id)).data ?? []).map((r) => [r.table_name, r.inserted as number]));
    expect(counts).toMatchObject({ training_programs: 3, program_weeks: 72, program_days: 432 });
    expect(counts.program_exercises).toBeGreaterThan(3000);
    // Each ceiling leaves room for many more such programs the same day.
    expect(counts.program_exercises! * 10).toBeLessThan(50000);
    expect(counts.program_days! * 10).toBeLessThan(10000);
  }, 60_000);
});

describe("step days stay within a sane range", () => {
  const iso = (offsetDays: number) => new Date(Date.now() + offsetDays * 86_400_000).toISOString().slice(0, 10);

  it("accepts today, yesterday and a year back; refuses more than two years back or more than two days ahead", async (ctx) => {
    if (!available) ctx.skip();
    const u = await member("steps-range");
    const put = (day: string, client = u.client) => client.from("daily_steps").insert({ user_id: u.id, day, steps: 5000, source: "manual" });
    for (const day of [iso(0), iso(-1), iso(-365), iso(1)]) expect((await put(day)).error, day).toBeNull();
    for (const day of [iso(-800), "1900-01-01", iso(4), "2999-12-31"]) expect((await put(day)).error?.message, day).toMatch(/daily_steps_day_range/);
    // The server is held to the same range.
    expect((await put(iso(-800), svc)).error?.message).toMatch(/daily_steps_day_range/);
    // Moving a day out of range is refused too.
    const moved = await u.client.from("daily_steps").update({ day: "1999-01-01" }).eq("user_id", u.id).eq("day", iso(-1)).select("day");
    expect(moved.error?.message).toMatch(/daily_steps_day_range/);
  });

  it("leaves an existing row outside the range alone: its steps can still be changed and it is never rewritten", async (ctx) => {
    if (!available) ctx.skip();
    const u = await member("steps-old");
    // A row written before the range existed (inserted here with triggers off, as the database holds it).
    psql(`set session_replication_role = replica; insert into public.daily_steps (user_id, day, steps, source) values ('${u.id}', '2020-01-01', 100, 'manual')`);
    const upd = await u.client.from("daily_steps").update({ steps: 200 }).eq("user_id", u.id).eq("day", "2020-01-01").select("steps");
    expect(upd.error).toBeNull();
    expect(upd.data).toEqual([{ steps: 200 }]);
  });
});
