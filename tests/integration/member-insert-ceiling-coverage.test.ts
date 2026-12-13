import { spawnSync } from "node:child_process";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestUser, deleteTestUser, grantPlan, serviceClient, stackAvailable, type TestUser } from "./helpers";

/**
 * Every table a member can add rows to directly has a bound on how fast (or how far) one account can grow it: the
 * daily insert ceiling (migrations 125, 129 and 130), or a reason it doesn't need one that the database itself shows
 * (only staff may write it, members have no insert right, one row per member, or a total-count limit of its own). A new
 * member-writable table fails this test until it gets the ceiling or a reason here.
 *
 * The same holds for tables a member fills through a server function (SECURITY DEFINER, callable when signed in) that
 * inserts into them: row-level security does not apply inside such a function, so its target tables are found from
 * the functions' bodies and each needs the ceiling, a limit trigger, or a checked reason (a cap inside the function).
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

type FunctionReason =
  | { kind: "admin-only"; why: string }
  | { kind: "one-row-per-member"; why: string }
  | { kind: "capped-in-function"; fn: string; caps: string[]; why: string; alsoBounded?: string };

/**
 * Tables that member-callable server functions insert into without the daily ceiling or a limit trigger, each with a
 * reason the test checks against the function bodies or the catalog.
 */
const FUNCTION_WRITTEN: Record<string, FunctionReason> = {
  admin_audit_logs: { kind: "admin-only", why: "written only after the function has checked is_admin()" },
  ai_budget_settings: { kind: "admin-only", why: "written only after the function has checked is_admin()" },
  ai_budget_settings_audit: { kind: "admin-only", why: "written only after the function has checked is_admin()" },
  social_profiles: { kind: "one-row-per-member", why: "claim_username: primary key is user_id" },
  friend_requests: { kind: "capped-in-function", fn: "send_friend_request", caps: ["r.created_at > now() - interval '24 hours') >= 20", "raise exception 'request_limit'"], why: "at most 20 requests in 24 hours" },
  user_reports: { kind: "capped-in-function", fn: "report_user", caps: ["r.created_at > now() - interval '24 hours') >= 5", "raise exception 'report_limit'"], why: "at most 5 reports in 24 hours" },
  accountability_nudges: { kind: "capped-in-function", fn: "send_accountability_nudge", caps: ["n.created_at > now() - interval '24 hours') >= 3", "raise exception 'nudge_limit'"], why: "at most 3 nudges per partner in 24 hours" },
  storage_upload_reservations: { kind: "capped-in-function", fn: "reserve_storage_upload", caps: ["v_max_day bigint := 30", "v_usage.today + v_pending >= v_max_day", "return 'limit'"], why: "at most 30 uploads a day per bucket, pending reservations included" },
  accountability_partnerships: { kind: "capped-in-function", fn: "accept_accountability_invite", caps: ["raise exception 'invite_used'", "update public.accountability_invites set used_at = now()"], why: "one partnership per unused invite code, which the function marks used; invites have the daily ceiling", alsoBounded: "accountability_invites" },
  accountability_shares: { kind: "capped-in-function", fn: "accept_accountability_invite", caps: ["raise exception 'invite_used'", "update public.accountability_invites set used_at = now()"], why: "two rows per new partnership (see accountability_partnerships)", alsoBounded: "accountability_invites" },
};

/**
 * Public tables that SECURITY DEFINER functions a signed-in member (or a visitor) may call insert into, read from each
 * function's body: "insert into public.<table>", or "insert into <table>" when the function's search_path includes
 * public. Returns table -> the functions that write it.
 */
const functionWrittenTables = () => {
  const out = new Map<string, string[]>();
  for (const [table, fns] of rows(`
    with writers as (
      select p.proname, coalesce(m[1], '') as schema_name, lower(m[2]) as table_name,
             coalesce((select c from unnest(p.proconfig) c where c like 'search_path=%'), 'search_path=public') as search_path
      from pg_proc p
      cross join lateral regexp_matches(p.prosrc, 'insert\\s+into\\s+(?:"?([A-Za-z_]+)"?\\.)?"?([A-Za-z_]+)"?', 'gi') as m
      where p.pronamespace = 'public'::regnamespace and p.prosecdef
        and (has_function_privilege('authenticated', p.oid, 'EXECUTE') or has_function_privilege('anon', p.oid, 'EXECUTE'))
    )
    select w.table_name, string_agg(distinct w.proname, ',' order by w.proname)
    from writers w join pg_class c on c.relname = w.table_name and c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')
    where lower(w.schema_name) = 'public' or (w.schema_name = '' and w.search_path ~ '(=|[ ,])public([ ,]|$)')
    group by w.table_name`)) {
    out.set(table!, fns!.split(","));
  }
  return out;
};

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
        // Column-level grants count too: INSERT on any one column lets a member add rows.
        expect(psql(`select has_any_column_privilege('authenticated', 'public.${table}', 'INSERT') or has_any_column_privilege('anon', 'public.${table}', 'INSERT')`), table).toBe("f");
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

  it("every table a member-callable server function inserts into has the ceiling, a limit trigger or a checked reason", (ctx) => {
    if (!available) ctx.skip();
    const written = functionWrittenTables();
    const covered = ceilingTables();
    // The scan finds the writers it should (a sanity check that the body pattern still matches).
    expect([...(written.get("faith_journeys") ?? [])]).toContain("faith_journey_enroll");
    expect([...(written.get("friend_requests") ?? [])]).toContain("send_friend_request");
    const ownLimit = (table: string) => NOT_COUNTED[table]?.kind === "total-limit";
    const unbounded = [...written]
      .filter(([table]) => !covered.has(table) && !ownLimit(table) && !FUNCTION_WRITTEN[table])
      .map(([table, fns]) => `${table} (written by ${fns.join(", ")})`);
    expect(unbounded, "tables written by member-callable server functions with no ceiling, limit trigger or reason").toEqual([]);
    for (const [table, fns] of written) {
      if (covered.has(table)) continue;
      const own = NOT_COUNTED[table];
      if (own?.kind === "total-limit") {
        expect(psql(`select count(*) from pg_trigger where tgrelid = 'public.${table}'::regclass and tgname = '${own.trigger}' and not tgisinternal and tgenabled <> 'D'`), table).toBe("1");
        continue;
      }
      const reason = FUNCTION_WRITTEN[table]!;
      if (reason.kind === "admin-only") {
        for (const fn of fns) {
          const src = psql(`select prosrc from pg_proc where proname = '${fn}' and pronamespace = 'public'::regnamespace`).toLowerCase();
          const guard = src.indexOf("not public.is_admin()");
          expect(guard, `${table}: ${fn} checks is_admin()`).toBeGreaterThan(-1);
          expect(guard, `${table}: ${fn} checks is_admin() before its first insert`).toBeLessThan(src.indexOf("insert into"));
        }
      } else if (reason.kind === "one-row-per-member") {
        const pk = psql(`
          select string_agg(a.attname, ',' order by a.attnum) from pg_index i
          join pg_attribute a on a.attrelid = i.indrelid and a.attnum = any(i.indkey)
          where i.indrelid = 'public.${table}'::regclass and i.indisprimary`);
        expect(pk, table).toBe("user_id");
      } else {
        // The only member-callable writer is the function named, and its body still holds the cap.
        expect(fns, table).toEqual([reason.fn]);
        const src = psql(`select prosrc from pg_proc where proname = '${reason.fn}' and pronamespace = 'public'::regnamespace`);
        for (const cap of reason.caps) expect(src, `${table}: ${reason.fn}`).toContain(cap);
        if (reason.alsoBounded) expect(covered.has(reason.alsoBounded), `${table}: ${reason.alsoBounded} has the ceiling`).toBe(true);
      }
    }
    // No stale reasons: everything listed is still written by such a function and still lacks the ceiling.
    for (const table of Object.keys(FUNCTION_WRITTEN)) {
      expect(written.has(table), table).toBe(true);
      expect(covered.has(table), table).toBe(false);
    }
  });

  it("open invites stay at 5 even when one statement adds many (as a member, flag on, rolled back)", async (ctx) => {
    if (!available) ctx.skip();
    const u = await member("invite-bulk");
    // One bulk INSERT ... SELECT was evaluated against a single snapshot by the row-level security check, so it could
    // add any number of open invites. Each table is tried in a transaction that is rolled back (the flag is switched on
    // only inside it).
    const code = (n: string) => `translate(upper(substr(md5('${u.id}' || ${n}), 1, 10)), '01IO', 'ABCD')`;
    const attempt = (table: string, flag: string, extra = "") =>
      spawnSync("psql", [process.env.TEST_DB_URL ?? "postgresql://postgres:postgres@127.0.0.1:54322/postgres", "-X", "-q", "-At", "-v", "ON_ERROR_STOP=1", "-c", `
        begin;
        update public.feature_flags set enabled = true where key = '${flag}';
        ${extra}
        select set_config('request.jwt.claims', json_build_object('sub', '${u.id}', 'role', 'authenticated')::text, true);
        set local role authenticated;
        insert into public.${table} (inviter_id, code) select auth.uid(), ${code("g::text")} from generate_series(1, 200) g;
        select 'kept ' || count(*) from public.${table} where inviter_id = auth.uid();
        rollback;`], { encoding: "utf8" });
    const acc = attempt("accountability_invites", "accountability_partners");
    expect(acc.stdout, acc.stderr).not.toMatch(/kept/);
    expect(acc.stderr).toMatch(/invite_limit/);
    const fr = attempt("friend_invites", "friends_challenges", `insert into public.social_profiles (user_id, username) values ('${u.id}', 'inv_${u.id.slice(0, 8)}');`);
    expect(fr.stdout, fr.stderr).not.toMatch(/kept/);
    expect(fr.stderr).toMatch(/invite_limit/);
    // Five open invites in one statement are fine; a sixth, alone, is refused.
    const five = spawnSync("psql", [process.env.TEST_DB_URL ?? "postgresql://postgres:postgres@127.0.0.1:54322/postgres", "-X", "-q", "-At", "-v", "ON_ERROR_STOP=1", "-c", `
        begin;
        update public.feature_flags set enabled = true where key = 'accountability_partners';
        select set_config('request.jwt.claims', json_build_object('sub', '${u.id}', 'role', 'authenticated')::text, true);
        set local role authenticated;
        insert into public.accountability_invites (inviter_id, code) select auth.uid(), ${code("g::text")} from generate_series(1, 5) g;
        select 'kept ' || count(*) from public.accountability_invites where inviter_id = auth.uid();
        insert into public.accountability_invites (inviter_id, code) values (auth.uid(), ${code("'x'")});
        rollback;`], { encoding: "utf8" });
    expect(five.stdout).toContain("kept 5");
    expect(five.stderr).toMatch(/invite_limit|row-level security/);
    expect((await svc.from("accountability_invites").select("id", { count: "exact", head: true }).eq("inviter_id", u.id)).count).toBe(0);
  });

  it("starting reading journeys counts against the member's daily ceiling", async (ctx) => {
    if (!available) ctx.skip();
    const u = await member("journey-ceiling");
    const start = psql(`select ((now() at time zone 'utc')::date + 1)::text`);
    const enroll = () => u.client.rpc("faith_journey_enroll", { p_kind: "gospels", p_param: "", p_duration: 30, p_start_on: start });
    expect((await enroll()).error).toBeNull();
    const counts = Object.fromEntries(((await svc.from("member_daily_insert_counts").select("table_name, inserted").eq("user_id", u.id)).data ?? []).map((r) => [r.table_name, r.inserted]));
    expect(counts).toMatchObject({ faith_journeys: 1, faith_journey_attempts: 1 });
    // As if the member had already started 500 journeys today: the next one is refused and nothing from it is kept.
    psql(`update public.member_daily_insert_counts set inserted = 500 where user_id = '${u.id}' and table_name = 'faith_journeys'`);
    expect((await enroll()).error?.message).toMatch(/daily_insert_limit/);
    expect((await svc.from("faith_journeys").select("id, status").eq("user_id", u.id)).data).toEqual([expect.objectContaining({ status: "active" })]);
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
      // Migration 130: invites (also limited to 5 open at a time), journeys started and their attempts, blocks.
      accountability_invites: 500, friend_invites: 500, faith_journeys: 500, faith_journey_attempts: 5000, user_blocks: 1000,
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
