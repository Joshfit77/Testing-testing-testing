import { spawn, spawnSync } from "node:child_process";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestUser, deleteTestUser, grantPlan, serviceClient, stackAvailable, type TestUser } from "./helpers";

/**
 * Every table a member can add rows to directly has a bound on how fast (or how far) one account can grow it: the
 * daily insert ceiling (migrations 125, 129 and 130), or a reason it doesn't need one that the database itself shows
 * (only staff may write it, members have no insert right, one row per member, or a total-count limit of its own). A new
 * member-writable table fails this test until it gets the ceiling or a reason here.
 *
 * The same holds for tables a member fills through a server function (SECURITY DEFINER, callable when signed in) that
 * inserts into them, directly or through the functions it calls (followed by name, whatever their own rights):
 * row-level security does not apply there, so the target tables are found from the function bodies and each needs the
 * ceiling, a limit trigger, or a checked reason (a cap inside the function, or a unique key that bounds the rows).
 * A member-reachable function that runs any dynamic SQL (EXECUTE), whatever it says, hides what it writes (the statement
 * can be built at run time or read from data), so it needs a listed reason. Bodies are read as written (prosrc) or, for
 * SQL-standard BEGIN ATOMIC bodies, as Postgres prints them back, and are read twice: as written, and with block
 * (/* ... *\/) and line (--) comments taken out (so "insert /* x *\/ into" is seen; reading both only adds to what is
 * found). "merge into <table>" counts as a write like "insert into <table>"; an ONLY before the table name is allowed;
 * function names are matched without regard to case.
 *
 * Rows written by triggers are followed too (triggerWrittenTables): from every table a member can change (directly, or
 * through such a server function), each enabled trigger on it (INSERT, UPDATE or DELETE; row or statement level; BEFORE
 * or AFTER) is followed into its function and the functions that calls, and the tables those insert into need the same
 * bound. The scan also starts from the triggers on auth.users and storage.objects: members change those rows through the
 * auth server (signing up, changing their email, password or details) and the storage server (uploading, moving and
 * removing photos), so a public function such a trigger runs is followed the same way; the storage server's own trigger
 * functions (in the storage schema) are listed in PLATFORM_TRIGGERS. Tables those functions change are followed in turn,
 * as are tables reached by cascading foreign keys and the partitions and inheritance children of a changed table
 * (pg_inherits). Every function a followed trigger reaches is held to the dynamic SQL rule above, and a write into a
 * table outside the public schema, by such a function or by a member-callable server function with SECURITY DEFINER on
 * the way, needs a listed reason (its triggers are not followed). No public table (nor auth.users or storage.objects) may
 * have a rewrite rule other than a view's SELECT rule: a DO ALSO or INSTEAD rule on INSERT, UPDATE or DELETE would write
 * where the scan does not look.
 * Not followed (none of these is in the database today): COPY into a table; writes into a view through an INSTEAD OF
 * trigger; functions outside the public schema, including trigger functions there (the trigger test fails on one on a
 * table a member can change, other than the listed platform triggers); foreign keys that cascade from auth.users (only
 * account deletion, which the server makes, deletes those rows); quoted table names with capital letters (names are
 * matched in lower case); and a table written without its schema by a function whose search_path puts another schema
 * before public (it is read as the public table of that name).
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
  | { kind: "capped-in-function"; fn: string; caps: string[]; why: string; alsoBounded?: string; roots?: string[]; unique?: string[]; constraint?: string; adminFirst?: boolean }
  | { kind: "unique-key"; columns: string[]; writers: string[]; roots: string[]; contains: Record<string, string[]>; notMemberCallable: string[]; why: string; alsoBounded?: string };

/**
 * Tables that member-callable server functions insert into without the daily ceiling or a limit trigger, each with a
 * reason the test checks against the function bodies or the catalog.
 */
const FUNCTION_WRITTEN: Record<string, FunctionReason> = {
  admin_audit_logs: { kind: "admin-only", why: "written only after the function has checked is_admin()" },
  ai_budget_settings: { kind: "admin-only", why: "written only after the function has checked is_admin()" },
  ai_budget_settings_audit: { kind: "admin-only", why: "written only after the function has checked is_admin()" },
  founder_ai_test_approvals: {
    kind: "admin-only",
    why: "written only after the function has checked is_admin(); each row is an audited approval quoting its amounts, and history is kept on purpose",
  },
  social_profiles: { kind: "one-row-per-member", why: "claim_username: primary key is user_id" },
  friend_requests: { kind: "capped-in-function", fn: "send_friend_request", caps: ["r.created_at > now() - interval '24 hours') >= 20", "raise exception 'request_limit'"], why: "at most 20 requests in 24 hours" },
  user_reports: { kind: "capped-in-function", fn: "report_user", caps: ["r.created_at > now() - interval '24 hours') >= 5", "raise exception 'report_limit'"], why: "at most 5 reports in 24 hours" },
  accountability_nudges: { kind: "capped-in-function", fn: "send_accountability_nudge", caps: ["n.created_at > now() - interval '24 hours') >= 3", "raise exception 'nudge_limit'"], why: "at most 3 nudges per partner in 24 hours" },
  storage_upload_reservations: { kind: "capped-in-function", fn: "reserve_storage_upload", caps: ["v_max_day bigint := 30", "v_usage.today + v_pending >= v_max_day", "return 'limit'"], why: "at most 30 uploads a day per bucket, pending reservations included" },
  accountability_partnerships: { kind: "capped-in-function", fn: "accept_accountability_invite", caps: ["raise exception 'invite_used'", "update public.accountability_invites set used_at = now()"], why: "one partnership per unused invite code, which the function marks used; invites have the daily ceiling", alsoBounded: "accountability_invites" },
  accountability_shares: { kind: "capped-in-function", fn: "accept_accountability_invite", caps: ["raise exception 'invite_used'", "update public.accountability_invites set used_at = now()"], why: "two rows per new partnership (see accountability_partnerships)", alsoBounded: "accountability_invites" },
  founder_ai_test_tickets: {
    kind: "capped-in-function",
    fn: "founder_ai_test_ticket",
    adminFirst: true,
    caps: [
      "pg_advisory_xact_lock(hashtextextended('founder_ai_test_ticket:' || v_uid::text, 0))",
      "delete from public.founder_ai_test_tickets t where t.expires_at < now() - interval '1 minute'",
      "where t.user_id = v_uid) >= 200 then",
      "raise exception 'founder_test_ticket_limit'",
    ],
    why: "administrators only (checked first); expired tickets are removed on every call and a caller holding 200 gets no more, counted under a per-caller lock",
  },
  // Written by helpers that members cannot call themselves, reached from the functions they can.
  friendships: {
    kind: "capped-in-function",
    fn: "friends_make_friends",
    roots: ["accept_friend_invite", "respond_friend_request", "send_friend_request"],
    caps: ["where p_one in (f.user_a, f.user_b)) >= 200", "where p_two in (f.user_a, f.user_b)) >= 200", "return false;"],
    unique: ["user_a", "user_b"],
    constraint: "CHECK ((user_a < user_b))",
    why: "one row per pair of accounts (primary key user_a, user_b with user_a < user_b), and no new friendship once either member has 200",
  },
  faith_journey_checkins: {
    kind: "unique-key",
    columns: ["journey_id", "check_date"],
    writers: ["faith_journey_check_in_at"],
    roots: ["faith_journey_check_in"],
    contains: {
      faith_journey_check_in: ["public.faith_journey_check_in_at((select auth.uid()), p_activity, now(), p_occurred_at)"],
      faith_journey_check_in_at: ["v_date := v_today;", "p_occurred_at > p_now", "raise exception 'faith_offline_too_late'", "on conflict (journey_id, check_date) do update"],
      faith_offline_grace: ["interval '3 hours'"],
    },
    notMemberCallable: ["faith_journey_check_in_at"],
    alsoBounded: "faith_journeys",
    why: "one row per journey per day (primary key journey_id, check_date); the day is today, or an earlier day until 3 hours after it ended, with the time taken from now() by the member-callable wrapper; journeys started have the daily ceiling",
  },
  rate_limit_counters: {
    kind: "unique-key",
    columns: ["key", "window_start"],
    writers: ["rate_limit_hit"],
    roots: ["accept_friend_invite", "search_users"],
    contains: {
      accept_friend_invite: ["v_uid uuid := auth.uid();", "public.rate_limit_hit('friends-invite-db:' || v_uid::text, 20, 600)"],
      search_users: ["v_uid uuid := auth.uid();", "public.rate_limit_hit('friends-search-db:' || v_uid::text, 60, 60)"],
      rate_limit_hit: ["v_now timestamptz := clock_timestamp();", "v_window := to_timestamp(floor(v_epoch / p_window_seconds) * p_window_seconds);", "on conflict (key, window_start)"],
    },
    notMemberCallable: ["rate_limit_hit"],
    why: "one row per key per time window (primary key key, window_start); each entry point uses one fixed key per member and a 60 s or 600 s window, so a member adds at most one row per window per entry point",
  },
};

/**
 * The public functions a signed-in member (or a visitor) may call, and every public function they reach by calling
 * others, followed by name through the function bodies ("public.<fn>(" or "<fn>("), whatever each one's security.
 * A function reached only through SECURITY INVOKER functions runs as the member, so row-level security applies to its
 * writes (the first test covers those tables); once a SECURITY DEFINER function is on the way, it does not.
 * Comments are read too: a name or an insert inside a comment only adds to what the test asks about. The body is read
 * as written and again with comments taken out (block comments, then line comments), joined into one text, so a comment
 * placed between two keywords ("insert /* row *\/ into", or a -- comment at the end of a line) does not hide a write; a
 * -- or /* inside a string literal can only make the second copy shorter, never the first.
 * A LANGUAGE sql function written with BEGIN ATOMIC keeps no source text (prosrc is empty), so its body is read from
 * pg_get_functiondef. That prints names relative to the session's search_path, so the scan runs with only pg_catalog on
 * the path: every public table and function is then printed as "public.<name>".
 */
const REACHED = `
  set search_path = pg_catalog;
  with recursive bodies as (
    select p.oid, coalesce(nullif(p.prosrc, ''), pg_get_functiondef(p.oid)) as body
    from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prokind in ('f', 'p')
  ),
  fns as (
    select p.oid, p.proname::text as proname, p.prosecdef,
           b.body || chr(10) || regexp_replace(regexp_replace(b.body, '/\\*.*?\\*/', ' ', 'g'), '--[^\\n]*', ' ', 'g') as src,
           coalesce((select c from unnest(p.proconfig) c where c like 'search_path=%'), 'search_path=public') as search_path,
           has_function_privilege('authenticated', p.oid, 'EXECUTE') or has_function_privilege('anon', p.oid, 'EXECUTE') as member_exec
    from pg_proc p join bodies b on b.oid = p.oid
  ),
  calls as (
    select distinct f.oid as caller, lower(m[1]) as name
    from fns f cross join lateral regexp_matches(f.src, '([A-Za-z_][A-Za-z_0-9$]*)"?\\s*\\(', 'g') as m
  ),
  edges as (select c.caller, b.oid as callee from calls c join fns b on lower(b.proname) = c.name and b.oid <> c.caller),
  reach as (
    select f.oid as root, f.oid as fn, f.prosecdef as definer, array[f.oid] as path from fns f where f.member_exec
    union
    select r.root, e.callee, r.definer or b.prosecdef, r.path || b.oid
    from reach r join edges e on e.caller = r.fn join fns b on b.oid = e.callee
    where not b.oid = any(r.path)
  ),
  reached as (
    select distinct r.root, r.fn, r.definer, rf.proname as root_name, f.proname as fn_name, f.src, f.search_path
    from reach r join fns f on f.oid = r.fn join fns rf on rf.oid = r.root
  )`;

/**
 * Public tables written by a function a member can call, directly or through the functions it calls, with a SECURITY
 * DEFINER function on the way: "insert into public.<table>" or "merge into public.<table>" (spaces around the dot
 * allowed), or the same without "public." when the inserting function's search_path includes public. Returns table -> the functions whose bodies hold the
 * insert (writers) and the member-callable functions that reach them (entry points).
 */
const functionWrittenTables = () => {
  const out = new Map<string, { writers: string[]; roots: string[] }>();
  for (const [table, writers, roots] of rows(`${REACHED},
    writes as (
      select r.root_name, r.fn_name, coalesce(m[1], '') as schema_name, lower(m[2]) as table_name, r.search_path
      from reached r
      cross join lateral regexp_matches(r.src, '(?:insert|merge)\\s+into\\s+(?:only\\s+)?(?:"?([A-Za-z_][A-Za-z_0-9]*)"?\\s*\\.\\s*)?"?([A-Za-z_][A-Za-z_0-9]*)"?', 'gi') as m
      where r.definer
    )
    select w.table_name, string_agg(distinct w.fn_name, ',' order by w.fn_name), string_agg(distinct w.root_name, ',' order by w.root_name)
    from writes w join pg_class c on c.relname = w.table_name and c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')
    where lower(w.schema_name) = 'public' or (w.schema_name = '' and w.search_path ~ '(=|[ ,])public([ ,]|$)')
    group by w.table_name`)) {
    out.set(table!, { writers: writers!.split(","), roots: roots!.split(",") });
  }
  return out;
};

/**
 * A body that runs dynamic SQL ("execute", as a whole word, anywhere in the body): the statement it runs can be built at
 * run time or read from data, so the table it writes (or changes, firing that table's triggers) cannot be read from the
 * text, whatever verbs the body mentions.
 */
const DYNAMIC_SQL = `src ~* '\\mexecute\\M'`;

/**
 * Functions a member can reach (any security on the way) that run dynamic SQL: each needs a written reason here. None
 * today.
 */
const DYNAMIC_SQL_ALLOWED: Record<string, string> = {};
const dynamicSqlWriters = () =>
  psql(`${REACHED}
    select coalesce(string_agg(distinct fn_name, ',' order by fn_name), '') from reached
    where ${DYNAMIC_SQL}`)
    .split(",")
    .filter(Boolean);

/**
 * Tables a member can change directly: INSERT or UPDATE on any column, or DELETE, for a signed-in member or a visitor,
 * with row-level security off or a permissive policy for that command (a table with security on and no such policy
 * refuses every row).
 */
const memberChangeable = () =>
  psql(`
    select coalesce(string_agg(distinct c.relname, ',' order by c.relname), '')
    from pg_class c cross join (values ('INSERT', 'a'), ('UPDATE', 'w'), ('DELETE', 'd')) v(priv, cmd)
    where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')
      and case when v.priv = 'DELETE' then has_table_privilege('authenticated', c.oid, 'DELETE') or has_table_privilege('anon', c.oid, 'DELETE')
               else has_any_column_privilege('authenticated', c.oid, v.priv) or has_any_column_privilege('anon', c.oid, v.priv) end
      and (not c.relrowsecurity or exists (
        select 1 from pg_policy p where p.polrelid = c.oid and p.polcmd in (v.cmd, '*') and p.polpermissive
          and (p.polroles && array(select oid from pg_roles where rolname in ('authenticated', 'anon'))::oid[] or 0::oid = any(p.polroles))))`)
    .split(",")
    .filter(Boolean);

/**
 * Every public function (keyed by its signature, as printed with only pg_catalog on the search_path, so the keys match
 * across queries), what it calls by name (the same edges as REACHED) and the public tables its body changes:
 * "insert into" or "merge into" (an insert), "update" or "delete from" (a change, which fires that table's own
 * triggers), each with an optional ONLY, with the same table-name rules as functionWrittenTables. Also, per function, the
 * tables it writes with any of those verbs that it names in a schema other than public (outside), and whether it runs
 * dynamic SQL (DYNAMIC_SQL).
 */
const functionGraph = () => {
  const fns = new Map(rows(`${REACHED} select oid::regprocedure::text, proname, prosecdef::text, member_exec::text, (${DYNAMIC_SQL})::text from fns`).map(([oid, name, definer, exec, dynamic]) => [oid!, { name: name!, definer: definer === "true", memberExec: exec === "true", dynamic: dynamic === "true" }]));
  const callees = new Map<string, string[]>();
  for (const [caller, callee] of rows(`${REACHED} select caller::regprocedure::text, callee::regprocedure::text from edges`)) callees.set(caller!, [...(callees.get(caller!) ?? []), callee!]);
  const changes = `${REACHED},
    changes as (
      select f.oid, lower(m[1]) as verb, coalesce(m[2], '') as schema_name, lower(m[3]) as table_name, f.search_path
      from fns f
      cross join lateral regexp_matches(f.src, '\\m(insert\\s+into|merge\\s+into|update|delete\\s+from)\\s+(?:only\\s+)?(?:"?([A-Za-z_][A-Za-z_0-9]*)"?\\s*\\.\\s*)?"?([A-Za-z_][A-Za-z_0-9]*)"?', 'gi') as m
    )`;
  const writes = new Map<string, { insert: boolean; table: string }[]>();
  for (const [oid, verb, table] of rows(`${changes}
    select distinct w.oid::regprocedure::text, case when w.verb ~ '^(insert|merge)' then 'insert' else 'change' end, w.table_name
    from changes w join pg_class c on c.relname = w.table_name and c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')
    where lower(w.schema_name) = 'public' or (w.schema_name = '' and w.search_path ~ '(=|[ ,])public([ ,]|$)')`)) {
    writes.set(oid!, [...(writes.get(oid!) ?? []), { insert: verb === "insert", table: table! }]);
  }
  // Any schema other than public, whether or not the name is a table there: the scan does not look past it.
  const outside = new Map<string, string[]>();
  for (const [oid, target] of rows(`${changes}
    select distinct w.oid::regprocedure::text, lower(w.schema_name) || '.' || w.table_name from changes w
    where w.schema_name <> '' and lower(w.schema_name) <> 'public'`)) {
    outside.set(oid!, [...(outside.get(oid!) ?? []), target!]);
  }
  /** Every function reached from `start` by calls (any security), `start` included. */
  const reachFrom = (start: string) => {
    const seen = new Set([start]);
    for (const queue = [start]; queue.length; ) {
      for (const next of callees.get(queue.shift()!) ?? []) {
        if (seen.has(next)) continue;
        seen.add(next);
        queue.push(next);
      }
    }
    return [...seen];
  };
  return { fns, callees, writes, outside, reachFrom };
};

/**
 * Tables outside the public schema whose rows a member changes through a Supabase server rather than through the
 * database API: auth.users (signing up, changing email, password or details; the auth server also writes sign-in times
 * there) and storage.objects (uploading, moving and removing files). Their triggers start the trigger scan.
 */
const AUTH_STORAGE_TABLES = ["auth.users", "storage.objects"];

/**
 * Triggers on AUTH_STORAGE_TABLES whose function is the storage server's own (not in the public schema, so not followed),
 * as "table.trigger -> function", each with a reason. A new one fails the trigger test until it is read and listed.
 */
const PLATFORM_TRIGGERS: Record<string, string> = {
  "storage.objects.protect_objects_delete -> storage.protect_delete()":
    "the storage server's guard against deleting objects with SQL: it raises unless storage.allow_delete_query is set, and writes nothing",
  "storage.objects.update_objects_updated_at -> storage.update_updated_at_column()":
    "the storage server's BEFORE UPDATE trigger that sets new.updated_at = now() on the row being updated, and writes no other table",
};

/**
 * Tables that get new rows from a trigger when a member writes. Starting from what a member can change (the tables they
 * may write directly, the tables changed by a member-callable function with a SECURITY DEFINER function on the way, and
 * AUTH_STORAGE_TABLES), every enabled trigger on a changed table (row or statement level; BEFORE or AFTER; INSERT,
 * UPDATE or DELETE) is followed into its function and every function that calls, and the tables those change are
 * changed too, so their triggers are followed in turn. A foreign key that cascades a delete or update (or sets null or
 * the default) from a changed public table changes the table that refers to it, and a partition or inheritance child of
 * a changed table (a write to the parent reaches its rows) is changed too. Returns table -> the routes (table.trigger ->
 * writing function) that insert into it. Listed separately: triggers whose function sits outside the public schema (not
 * followed; on AUTH_STORAGE_TABLES they are listed as platform triggers, elsewhere as notFollowed); routes to a function
 * a followed trigger reaches that runs dynamic SQL (dynamic); writes, by such a function or by a member-callable
 * function with SECURITY DEFINER on the way, into a table named in another schema (outside); and children of a changed
 * table that sit outside the public schema.
 */
const triggerWrittenTables = () => {
  const { fns, callees, writes, outside, reachFrom } = functionGraph();
  // The auth server and the storage server change these rows for a member (AUTH_STORAGE_TABLES); their triggers start
  // the scan as a member-changeable public table's do.
  const changed = new Set([...memberChangeable(), ...AUTH_STORAGE_TABLES]);
  const outsideWrites = new Set<string>();
  const noteOutside = (oid: string, route: string) => {
    for (const target of outside.get(oid) ?? []) outsideWrites.add(`${target} (${route} -> ${fns.get(oid)!.name})`);
  };
  // Tables changed by member-callable functions with a SECURITY DEFINER function on the way (as in REACHED).
  const seen = new Set<string>();
  const queue: [string, boolean][] = [...fns].filter(([, f]) => f.memberExec).map(([oid, f]) => [oid, f.definer]);
  while (queue.length) {
    const [oid, definer] = queue.shift()!;
    const key = `${oid}|${definer}`;
    if (seen.has(key)) continue;
    seen.add(key);
    if (definer) {
      for (const w of writes.get(oid) ?? []) changed.add(w.table);
      noteOutside(oid, "member-callable");
    }
    for (const next of callees.get(oid) ?? []) queue.push([next, definer || fns.get(next)!.definer]);
  }
  // Public tables by name; auth.users and storage.objects by schema and name.
  const triggers = new Map<string, { name: string; fn: string; publicFn: boolean }[]>();
  for (const [table, name, fn, publicFn] of rows(`
    set search_path = pg_catalog;
    select case when c.relnamespace = 'public'::regnamespace then c.relname::text else c.relnamespace::regnamespace::text || '.' || c.relname end,
           t.tgname, t.tgfoid::regprocedure::text, (p.pronamespace = 'public'::regnamespace)::text
    from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_proc p on p.oid = t.tgfoid
    where (c.relnamespace = 'public'::regnamespace or c.oid in (${AUTH_STORAGE_TABLES.map((t) => `'${t}'::regclass`).join(", ")}))
      and not t.tgisinternal and t.tgenabled <> 'D'`)) {
    triggers.set(table!, [...(triggers.get(table!) ?? []), { name: name!, fn: fn!, publicFn: publicFn === "true" }]);
  }
  const cascades = new Map<string, string[]>();
  for (const [parent, child] of rows(`
    select p.relname, c.relname from pg_constraint k join pg_class p on p.oid = k.confrelid join pg_class c on c.oid = k.conrelid
    where k.contype = 'f' and c.relnamespace = 'public'::regnamespace and (k.confdeltype in ('c', 'n', 'd') or k.confupdtype in ('c', 'n', 'd'))`)) {
    cascades.set(parent!, [...(cascades.get(parent!) ?? []), child!]);
  }
  // Partitions and inheritance children, at every level (each child is followed in turn when it is changed).
  const children = new Map<string, string[]>();
  const childrenOutside = new Map<string, string[]>();
  for (const [parent, child, publicChild] of rows(`
    select p.relname, c.relnamespace::regnamespace::text || '.' || c.relname, (c.relnamespace = 'public'::regnamespace)::text
    from pg_inherits i join pg_class p on p.oid = i.inhparent join pg_class c on c.oid = i.inhrelid
    where p.relnamespace = 'public'::regnamespace`)) {
    if (publicChild === "true") children.set(parent!, [...(children.get(parent!) ?? []), child!.replace(/^public\./, "")]);
    else childrenOutside.set(parent!, [...(childrenOutside.get(parent!) ?? []), child!]);
  }
  const outsideChildren: string[] = [];
  const inserted = new Map<string, string[]>();
  const notFollowed: string[] = [];
  const platform: string[] = [];
  const dynamic = new Set<string>();
  const tables = [...changed];
  for (let i = 0; i < tables.length; i++) {
    const table = tables[i]!;
    const add = (t: string) => {
      if (changed.has(t)) return;
      changed.add(t);
      tables.push(t);
    };
    for (const child of cascades.get(table) ?? []) add(child);
    for (const child of children.get(table) ?? []) add(child);
    for (const child of childrenOutside.get(table) ?? []) outsideChildren.push(`${child} (child of ${table})`);
    for (const trigger of triggers.get(table) ?? []) {
      if (!trigger.publicFn) {
        if (AUTH_STORAGE_TABLES.includes(table)) platform.push(`${table}.${trigger.name} -> ${trigger.fn}`);
        else notFollowed.push(`${table}.${trigger.name}`);
        continue;
      }
      const route = `${table}.${trigger.name}`;
      for (const fn of reachFrom(trigger.fn)) {
        if (fns.get(fn)!.dynamic) dynamic.add(`${fns.get(fn)!.name} (${route})`);
        noteOutside(fn, route);
        for (const w of writes.get(fn) ?? []) {
          if (w.insert) inserted.set(w.table, [...new Set([...(inserted.get(w.table) ?? []), `${route} -> ${fns.get(fn)!.name}`])]);
          add(w.table);
        }
      }
    }
  }
  return { inserted, notFollowed, platform: platform.sort(), dynamic: [...dynamic].sort(), outsideWrites: [...outsideWrites].sort(), outsideChildren };
};

type TriggerReason =
  | { kind: "unique-key"; columns: string[]; writers: string[]; contains: string[]; why: string }
  | { kind: "one-row-per-account"; column: string; why: string }
  | { kind: "capped-in-function"; writers: string[]; contains: string[]; insertOnly?: string; why: string };

/** Tables triggers insert into without the daily ceiling or a limit trigger, each with a reason checked against the catalog. */
const TRIGGER_WRITTEN: Record<string, TriggerReason> = {
  member_daily_insert_counts: {
    kind: "unique-key",
    columns: ["user_id", "table_name"],
    writers: ["member_daily_insert_ceiling", "member_daily_insert_ceiling_by_requester"],
    contains: ["tg_table_name, v_day", "on conflict (user_id, table_name) do update"],
    why: "the ceiling's own counts: one row per member and table (primary key user_id, table_name), the table being the one the trigger is on",
  },
  // Written when an account is created (the auth server inserts into auth.users once per account).
  profiles: { kind: "one-row-per-account", column: "id", why: "one row per account: primary key id, a foreign key to auth.users(id)" },
  user_entitlements: { kind: "one-row-per-account", column: "user_id", why: "one row per account: primary key user_id, a foreign key to auth.users(id)" },
  legal_acceptances: {
    kind: "capped-in-function",
    writers: ["record_signup_acceptances"],
    contains: ["jsonb_array_elements(new.raw_user_meta_data -> 'legal_acceptances') limit 10"],
    insertOnly: "auth.users.on_auth_user_created_legal",
    why: "written only by the sign-up trigger, which fires once per new account (on INSERT into auth.users, not on later changes to the account's details) and reads at most 10 acceptances",
  },
  // Migration 132: one row per password change, up to 20 a day per account; later changes that day update the newest row.
  password_change_events: {
    kind: "capped-in-function",
    writers: ["record_password_change"],
    contains: ["if v_today < 20 then", "insert into public.password_change_events (user_id) values (new.id)", "later_changes = e.later_changes + 1", "where e.id = v_latest"],
    why: "at most 20 rows a day per account (UTC days); a later change that day updates the account's newest row (its time, and the reset-link mark cleared) and counts it in later_changes",
  },
};

/** Functions reached from a followed trigger that run dynamic SQL, by name, each with a reason. None today. */
const TRIGGER_DYNAMIC_SQL_ALLOWED: Record<string, string> = {};

/**
 * Public functions that run dynamic SQL but that no member reaches (no member may call them, no function a member can
 * call reaches them, and no trigger the scan follows runs them), each with a written reason. The test checks that each
 * stays out of reach and that every EXECUTE in it runs a fixed SELECT written in the body.
 */
const DYNAMIC_SQL_UNREACHED: Record<string, string> = {
  readiness_check:
    "the readiness check (GET /api/health/ready) calls it with the service key only. Its three EXECUTE statements are fixed SELECTs (the newest recorded migration, the pg_cron job and that job's newest run), run dynamically only because those tables may not exist on every database; it writes nothing",
};

/** Tables outside the public schema ("schema.table") that the trigger scan reaches a write into, each with a reason. None today. */
const OUTSIDE_WRITES_ALLOWED: Record<string, string> = {};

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
    // The scan finds the writers it should (a sanity check that the body pattern still matches), including writes made
    // by a helper the member cannot call directly.
    expect(written.get("faith_journeys")?.roots ?? []).toContain("faith_journey_enroll");
    expect(written.get("friend_requests")?.roots ?? []).toContain("send_friend_request");
    expect(written.get("friendships")?.writers ?? []).toContain("friends_make_friends");
    expect(written.get("faith_journey_attempts")?.roots ?? []).toContain("faith_journey_settle_mine");
    // Dynamic SQL hides the table it writes from the scan: each such function needs a reason.
    const dynamic = dynamicSqlWriters();
    expect(dynamic.filter((fn) => !DYNAMIC_SQL_ALLOWED[fn]), "member-reachable functions running dynamic SQL").toEqual([]);
    for (const fn of Object.keys(DYNAMIC_SQL_ALLOWED)) expect(dynamic, fn).toContain(fn);
    const ownLimit = (table: string) => NOT_COUNTED[table]?.kind === "total-limit";
    const unbounded = [...written]
      .filter(([table]) => !covered.has(table) && !ownLimit(table) && !FUNCTION_WRITTEN[table])
      .map(([table, w]) => `${table} (written by ${w.writers.join(", ")}; reached from ${w.roots.join(", ")})`);
    expect(unbounded, "tables written by member-callable server functions with no ceiling, limit trigger or reason").toEqual([]);
    const src = (fn: string) => psql(`select prosrc from pg_proc where proname = '${fn}' and pronamespace = 'public'::regnamespace`);
    // The text is present as a whole token: a cap of ">= 200" is not met by ">= 2000", nor "30" by "300".
    const holds = (body: string, text: string) =>
      new RegExp(`${/^\w/.test(text) ? "(?<!\\w)" : ""}${text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}${/\w$/.test(text) ? "(?!\\w)" : ""}`).test(body);
    const uniqueKeys = (table: string) =>
      psql(`
        select string_agg(cols, ';') from (
          select (select string_agg(a.attname, ',' order by k.n) from unnest(i.indkey) with ordinality k(attnum, n)
                  join pg_attribute a on a.attrelid = i.indrelid and a.attnum = k.attnum) as cols
          from pg_index i where i.indrelid = 'public.${table}'::regclass and i.indisunique and i.indisvalid
            and i.indpred is null and i.indexprs is null) u`).split(";");
    for (const [table, { writers: fns, roots }] of written) {
      if (covered.has(table)) continue;
      const own = NOT_COUNTED[table];
      if (own?.kind === "total-limit") {
        expect(psql(`select count(*) from pg_trigger where tgrelid = 'public.${table}'::regclass and tgname = '${own.trigger}' and not tgisinternal and tgenabled <> 'D'`), table).toBe("1");
        continue;
      }
      const reason = FUNCTION_WRITTEN[table]!;
      // The guard sits in the function that writes, so it runs however that function is reached.
      const adminFirst = (fn: string) => {
        const body = psql(`select prosrc from pg_proc where proname = '${fn}' and pronamespace = 'public'::regnamespace`).toLowerCase();
        const guard = body.indexOf("not public.is_admin()");
        expect(guard, `${table}: ${fn} checks is_admin()`).toBeGreaterThan(-1);
        expect(guard, `${table}: ${fn} checks is_admin() before its first insert`).toBeLessThan(body.indexOf("insert into"));
      };
      if (reason.kind === "admin-only") {
        for (const fn of fns) adminFirst(fn);
      } else if (reason.kind === "one-row-per-member") {
        const pk = psql(`
          select string_agg(a.attname, ',' order by a.attnum) from pg_index i
          join pg_attribute a on a.attrelid = i.indrelid and a.attnum = any(i.indkey)
          where i.indrelid = 'public.${table}'::regclass and i.indisprimary`);
        expect(pk, table).toBe("user_id");
      } else if (reason.kind === "capped-in-function") {
        // The only function that writes it is the one named, reached only from the entry points listed, and its body
        // still holds the cap.
        expect(fns, table).toEqual([reason.fn]);
        expect(roots, `${table}: entry points`).toEqual(reason.roots ?? [reason.fn]);
        const body = src(reason.fn);
        for (const cap of reason.caps) expect(holds(body, cap), `${table}: ${reason.fn} holds ${cap}`).toBe(true);
        if (reason.alsoBounded) expect(covered.has(reason.alsoBounded), `${table}: ${reason.alsoBounded} has the ceiling`).toBe(true);
        if (reason.unique) expect(uniqueKeys(table), `${table}: unique key`).toContain(reason.unique.join(","));
        if (reason.constraint) expect(psql(`select count(*) from pg_constraint where conrelid = 'public.${table}'::regclass and pg_get_constraintdef(oid) = '${reason.constraint}' and convalidated`), `${table}: ${reason.constraint}`).toBe("1");
        if (reason.adminFirst) adminFirst(reason.fn);
      } else {
        // unique-key: a unique index (not partial, plain columns) on exactly the columns named, written only by the
        // functions named, reached only from the entry points listed; each named body still says what the reason relies
        // on, and the helpers named stay out of members' reach (so a member cannot choose their arguments).
        expect(fns, table).toEqual(reason.writers);
        expect(roots, `${table}: entry points`).toEqual(reason.roots);
        expect(uniqueKeys(table), `${table}: unique key`).toContain(reason.columns.join(","));
        const count = (hay: string, needle: string) => hay.split(needle).length - 1;
        for (const [fn, texts] of Object.entries(reason.contains)) {
          const body = src(fn);
          for (const text of texts) expect(holds(body, text), `${table}: ${fn} holds ${text}`).toBe(true);
          // In an entry point, every call to a writer is one of the calls listed (no second call with other arguments).
          if (reason.roots.includes(fn)) {
            for (const writer of reason.writers) {
              const listed = texts.filter((t) => t.includes(`${writer}(`)).reduce((n, t) => n + count(body, t), 0);
              expect(count(body, `${writer}(`), `${table}: calls to ${writer} in ${fn}`).toBe(listed);
            }
          }
        }
        for (const root of reason.roots) expect(Object.keys(reason.contains), `${table}: ${root} says how it calls the writer`).toContain(root);
        for (const fn of reason.notMemberCallable) {
          expect(psql(`select bool_or(has_function_privilege('authenticated', oid, 'EXECUTE') or has_function_privilege('anon', oid, 'EXECUTE')) from pg_proc where proname = '${fn}' and pronamespace = 'public'::regnamespace`), `${table}: ${fn} is not member-callable`).toBe("f");
        }
        if (reason.alsoBounded) expect(covered.has(reason.alsoBounded), `${table}: ${reason.alsoBounded} has the ceiling`).toBe(true);
      }
    }
    // No stale reasons: everything listed is still written by such a function and still lacks the ceiling.
    for (const table of Object.keys(FUNCTION_WRITTEN)) {
      expect(written.has(table), table).toBe(true);
      expect(covered.has(table), table).toBe(false);
    }
  });

  it("every table a trigger inserts into when a member writes has the ceiling, a limit trigger or a checked reason", (ctx) => {
    if (!available) ctx.skip();
    const { inserted, notFollowed, platform, dynamic, outsideWrites, outsideChildren } = triggerWrittenTables();
    const covered = ceilingTables();
    // The scan follows what it should: the workout trigger into the activation record, the ceiling into its counts, and
    // the auth server's changes (a new account, a changed password) into the public tables their triggers write.
    expect(inserted.get("activation_events") ?? []).toContain("workout_sessions.workout_sessions_activation_write -> activation_record");
    expect(inserted.get("member_daily_insert_counts") ?? []).toContain("workout_sessions.member_daily_insert_ceiling -> member_daily_insert_ceiling");
    expect(inserted.get("password_change_events") ?? []).toContain("auth.users.on_auth_user_password_changed -> record_password_change");
    expect(inserted.get("profiles") ?? []).toContain("auth.users.on_auth_user_created -> handle_new_user");
    // Every trigger on a table a member can change runs a public function (others would not be followed), apart from the
    // storage server's own triggers on storage.objects, each read and listed.
    expect(notFollowed, "triggers on member-changed tables whose function is outside the public schema").toEqual([]);
    expect(platform.filter((t) => !PLATFORM_TRIGGERS[t]), "triggers on auth.users or storage.objects whose function is outside the public schema").toEqual([]);
    for (const t of Object.keys(PLATFORM_TRIGGERS)) expect(platform, t).toContain(t);
    // Dynamic SQL in a function a followed trigger reaches hides the table it writes: each such function needs a reason.
    const head = (entry: string) => entry.slice(0, entry.indexOf(" ("));
    expect(dynamic.filter((d) => !TRIGGER_DYNAMIC_SQL_ALLOWED[head(d)]), "functions reached from triggers on member-changed tables running dynamic SQL").toEqual([]);
    for (const fn of Object.keys(TRIGGER_DYNAMIC_SQL_ALLOWED)) expect(dynamic.map(head), fn).toContain(fn);
    // A write into another schema leaves the scan (that table's own triggers and bound are not checked): each needs a reason.
    expect(outsideWrites.filter((w) => !OUTSIDE_WRITES_ALLOWED[head(w)]), "writes outside the public schema reached from member writes").toEqual([]);
    for (const target of Object.keys(OUTSIDE_WRITES_ALLOWED)) expect(outsideWrites.map(head), target).toContain(target);
    // A partition or inheritance child in another schema, of a table a member changes, would not be followed.
    expect(outsideChildren, "children of public tables outside the public schema").toEqual([]);
    const ownLimit = (table: string) => NOT_COUNTED[table]?.kind === "total-limit";
    const unbounded = [...inserted]
      .filter(([table]) => !covered.has(table) && !ownLimit(table) && !TRIGGER_WRITTEN[table])
      .map(([table, routes]) => `${table} (${routes.join("; ")})`);
    expect(unbounded, "tables triggers insert into when a member writes, with no ceiling, limit trigger or reason").toEqual([]);
    const { fns, writes } = functionGraph();
    const src = (fn: string) => psql(`select prosrc from pg_proc where proname = '${fn}' and pronamespace = 'public'::regnamespace`);
    for (const [table, reason] of Object.entries(TRIGGER_WRITTEN)) {
      // Still inserted by a trigger and still without the ceiling.
      expect(inserted.has(table), table).toBe(true);
      expect(covered.has(table), table).toBe(false);
      if (reason.kind === "one-row-per-account") {
        // The primary key is exactly the named column, and that column refers to auth.users(id).
        const pk = psql(`
          select string_agg(a.attname, ',' order by a.attnum) from pg_index i
          join pg_attribute a on a.attrelid = i.indrelid and a.attnum = any(i.indkey)
          where i.indrelid = 'public.${table}'::regclass and i.indisprimary`);
        expect(pk, `${table}: primary key`).toBe(reason.column);
        const fk = psql(`
          select count(*) from pg_constraint k
          where k.conrelid = 'public.${table}'::regclass and k.contype = 'f' and k.confrelid = 'auth.users'::regclass and k.convalidated
            and k.conkey = array[(select attnum from pg_attribute where attrelid = k.conrelid and attname = '${reason.column}')]::int2[]
            and k.confkey = array[(select attnum from pg_attribute where attrelid = 'auth.users'::regclass and attname = 'id')]::int2[]`);
        expect(fk, `${table}: ${reason.column} refers to auth.users(id)`).toBe("1");
        continue;
      }
      // Written only by the functions named (by any function in the database, not only those reached), and each body
      // still holds what the reason relies on.
      const writers = [...writes].filter(([, ws]) => ws.some((w) => w.insert && w.table === table)).map(([oid]) => fns.get(oid)!.name).sort();
      expect(writers, `${table}: writers`).toEqual([...reason.writers].sort());
      for (const fn of reason.writers) for (const text of reason.contains) expect(src(fn), `${table}: ${fn} holds ${text}`).toContain(text);
      if (reason.kind === "capped-in-function") {
        if (reason.insertOnly) {
          // The named trigger is the only one that runs the writer, and it fires on INSERT alone (tgtype bits: 4 =
          // INSERT, 8 = DELETE, 16 = UPDATE, 32 = TRUNCATE).
          const [rel, name] = [reason.insertOnly.slice(0, reason.insertOnly.lastIndexOf(".")), reason.insertOnly.slice(reason.insertOnly.lastIndexOf(".") + 1)];
          expect(
            psql(`
              set search_path = pg_catalog;
              select string_agg(t.tgrelid::regclass::text || '.' || t.tgname || ':' || (t.tgtype & 60)::text, ',')
              from pg_trigger t where not t.tgisinternal and t.tgfoid in (select oid from pg_proc where proname = any(array['${reason.writers.join("','")}']) and pronamespace = 'public'::regnamespace)`),
            `${table}: triggers running ${reason.writers.join(", ")}`,
          ).toBe(`${rel}.${name}:4`);
        }
        continue;
      }
      const unique = psql(`
        select string_agg(cols, ';') from (
          select (select string_agg(a.attname, ',' order by k.n) from unnest(i.indkey) with ordinality k(attnum, n)
                  join pg_attribute a on a.attrelid = i.indrelid and a.attnum = k.attnum) as cols
          from pg_index i where i.indrelid = 'public.${table}'::regclass and i.indisunique and i.indisvalid
            and i.indpred is null and i.indexprs is null) u`).split(";");
      expect(unique, `${table}: unique key`).toContain(reason.columns.join(","));
    }
  });

  it("every public function that runs dynamic SQL is reached by a member with a listed reason, or is listed as out of reach", (ctx) => {
    if (!available) ctx.skip();
    const reached = new Set([...dynamicSqlWriters(), ...triggerWrittenTables().dynamic.map((d) => d.slice(0, d.indexOf(" (")))]);
    const all = psql(`${REACHED} select coalesce(string_agg(distinct proname, ',' order by proname), '') from fns where ${DYNAMIC_SQL}`).split(",").filter(Boolean);
    expect(all.filter((fn) => !reached.has(fn) && !DYNAMIC_SQL_UNREACHED[fn]), "public functions running dynamic SQL with no listed reason").toEqual([]);
    for (const [fn, why] of Object.entries(DYNAMIC_SQL_UNREACHED)) {
      expect(all, fn).toContain(fn);
      expect(reached.has(fn), `${fn} is out of members' reach (${why})`).toBe(false);
      expect(psql(`select bool_or(has_function_privilege('authenticated', oid, 'EXECUTE') or has_function_privilege('anon', oid, 'EXECUTE')) from pg_proc where proname = '${fn}' and pronamespace = 'public'::regnamespace`), `${fn} is not member-callable`).toBe("f");
      // With comments taken out, every EXECUTE is followed by one string literal that starts with SELECT and holds no
      // semicolon (a second statement), no quote (a built string) and no public. (a call into a public function).
      const counts = psql(`
        select (select count(*) from regexp_matches(b, '\\mexecute\\M', 'gi')) || ',' || (select count(*) from regexp_matches(b, '\\mexecute\\s+''select\\s[^;'']*''\\s*(;|into\\M|using\\M)', 'gi')) || ',' || (select count(*) from regexp_matches(b, '\\mexecute\\s+''[^'']*\\mpublic\\s*\\.', 'gi'))
        from (select regexp_replace(regexp_replace(prosrc, '/\\*.*?\\*/', ' ', 'g'), '--[^\\n]*', ' ', 'g') as b from pg_proc where proname = '${fn}' and pronamespace = 'public'::regnamespace) f`);
      const [executes, selects, publicCalls] = counts.split(",").map(Number);
      expect(executes, `${fn}: EXECUTE statements`).toBeGreaterThan(0);
      expect(selects, `${fn}: EXECUTE statements that run one fixed SELECT`).toBe(executes);
      expect(publicCalls, `${fn}: EXECUTE statements naming a public function or table`).toBe(0);
    }
  });

  it("no auth or storage table other than auth.users and storage.objects has a trigger that runs a public function", (ctx) => {
    if (!available) ctx.skip();
    // The trigger scan starts from AUTH_STORAGE_TABLES only. A trigger on another auth or storage table (sessions,
    // refresh tokens, buckets) that ran a public function could write a row on every sign-in or token refresh unseen.
    const others = psql(`
      set search_path = pg_catalog;
      select coalesce(string_agg(c.oid::regclass::text || '.' || t.tgname || ' -> ' || p.proname, ', ' order by 1), '')
      from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_proc p on p.oid = t.tgfoid
      where not t.tgisinternal and c.relnamespace in ('auth'::regnamespace, 'storage'::regnamespace)
        and p.pronamespace = 'public'::regnamespace
        and c.oid not in (${AUTH_STORAGE_TABLES.map((t) => `'${t}'::regclass`).join(", ")})`);
    expect(others, "add the table to AUTH_STORAGE_TABLES so the scan follows it").toBe("");
  });

  it("no public table, nor auth.users or storage.objects, has a rewrite rule other than a view's SELECT rule", (ctx) => {
    if (!available) ctx.skip();
    // A DO ALSO or INSTEAD rule on INSERT, UPDATE or DELETE (pg_rewrite.ev_type '2', '3' or '4') runs its own statements
    // whenever the table is written, and none of the scans above reads rules.
    const nonSelect = psql(`
      set search_path = pg_catalog;
      select coalesce(string_agg(r.ev_class::regclass::text || '.' || r.rulename || ' (' || r.ev_type::text || ')', ', ' order by 1), '')
      from pg_rewrite r join pg_class c on c.oid = r.ev_class
      where (c.relnamespace = 'public'::regnamespace or c.oid in (${AUTH_STORAGE_TABLES.map((t) => `'${t}'::regclass`).join(", ")}))
        and r.ev_type <> '1'`);
    expect(nonSelect, "rewrite rules on INSERT, UPDATE or DELETE").toBe("");
  });

  // The open-invite limit (migration 130's member_open_invite_limit trigger). Each case runs in one transaction that is
  // rolled back; for the member's own requests the feature flag is switched on only inside it.
  const DB = process.env.TEST_DB_URL ?? "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
  const INVITE_TABLES = [
    { table: "accountability_invites", flag: "accountability_partners", setup: (_u: TestUser) => "" },
    { table: "friend_invites", flag: "friends_challenges", setup: (u: TestUser) => `insert into public.social_profiles (user_id, username) values ('${u.id}', 'inv_${u.id.slice(0, 8)}');` },
  ];
  const code = (u: TestUser, n: string) => `translate(upper(substr(md5('${u.id}' || ${n}), 1, 10)), '01IO', 'ABCD')`;
  /** Runs `body` as the signed-in member after `setup` (run as the database owner), all rolled back. */
  const asMember = (u: TestUser, flag: string, setup: string, body: string) =>
    spawnSync("psql", [DB, "-X", "-q", "-At", "-v", "ON_ERROR_STOP=1", "-c", `
      begin;
      update public.feature_flags set enabled = true where key = '${flag}';
      ${setup}
      select set_config('request.jwt.claims', json_build_object('sub', '${u.id}', 'role', 'authenticated')::text, true);
      set local role authenticated;
      ${body}
      rollback;`], { encoding: "utf8" });
  const INVITE_LIMIT = /ERROR: {2}invite_limit: at most 5 open invites/;

  it("open invites stay at 5 even when one statement adds many (as a member, flag on, rolled back)", async (ctx) => {
    if (!available) ctx.skip();
    const u = await member("invite-bulk");
    // One bulk INSERT ... SELECT was evaluated against a single snapshot by the row-level security check, so it could
    // add any number of open invites. The trigger counts again for every row, rows of the same statement included.
    for (const { table, flag, setup } of INVITE_TABLES) {
      const bulk = (n: number, then = "") =>
        asMember(u, flag, setup(u), `
          insert into public.${table} (inviter_id, code) select auth.uid(), ${code(u, "g::text")} from generate_series(1, ${n}) g;
          select 'kept ' || count(*) from public.${table} where inviter_id = auth.uid();
          ${then}`);
      // 200, and exactly 6, in one statement from none open: refused whole, by the trigger.
      for (const n of [200, 6]) {
        const r = bulk(n);
        expect(r.stdout, `${table} ${n}: ${r.stderr}`).not.toMatch(/kept/);
        expect(r.stderr, `${table} ${n}`).toMatch(INVITE_LIMIT);
      }
      // Five in one statement are fine. A sixth, alone, is refused by the trigger: a BEFORE INSERT trigger runs before
      // the row-level security check (which would refuse it too, with a different error).
      const five = bulk(5, `insert into public.${table} (inviter_id, code) values (auth.uid(), ${code(u, "'x'")});`);
      expect(five.stdout, `${table}: ${five.stderr}`).toContain("kept 5");
      expect(five.stderr, table).toMatch(INVITE_LIMIT);
      expect(five.stderr, table).not.toMatch(/row-level security/);
    }
    expect((await svc.from("accountability_invites").select("id", { count: "exact", head: true }).eq("inviter_id", u.id)).count).toBe(0);
    expect((await svc.from("friend_invites").select("id", { count: "exact", head: true }).eq("inviter_id", u.id)).count).toBe(0);
  });

  it("only the member's own open invites count: used, expired and other members' invites do not (rolled back)", async (ctx) => {
    if (!available) ctx.skip();
    const u = await member("invite-own");
    const other = await member("invite-other");
    for (const { table, flag, setup } of INVITE_TABLES) {
      // Five open invites of another member, five used and five expired of this member (written as the database owner).
      const seed = `${setup(u)}
        insert into public.${table} (inviter_id, code) select '${other.id}', ${code(other, "g::text")} from generate_series(1, 5) g;
        insert into public.${table} (inviter_id, code, used_at) select '${u.id}', ${code(u, "'used' || g")}, now() from generate_series(1, 5) g;
        insert into public.${table} (inviter_id, code, created_at, expires_at) select '${u.id}', ${code(u, "'old' || g")}, now() - interval '8 days', now() - interval '1 day' from generate_series(1, 5) g;`;
      const r = asMember(u, flag, seed, `
        insert into public.${table} (inviter_id, code) select auth.uid(), ${code(u, "g::text")} from generate_series(1, 5) g;
        select 'open ' || count(*) from public.${table} where inviter_id = auth.uid() and used_at is null and expires_at > now();`);
      expect(r.stderr, table).toBe("");
      expect(r.stdout, table).toContain("open 5");
    }
  });

  it("a new open invite takes an exclusive per-member lock, so a second request for the same member waits (rolled back)", async (ctx) => {
    if (!available) ctx.skip();
    const u = await member("invite-lock");
    // In one session: after an insert, the transaction holds the advisory lock in exclusive mode (a shared lock would
    // let two requests count at the same time), on the key for this member and table, the key the trigger computes from
    // the inviter (a key per row would let each request lock only itself). pg_locks shows a bigint advisory key as its
    // high half (classid) and low half (objid), with objsubid 1.
    const one = asMember(u, "accountability_partners", "", `
      insert into public.accountability_invites (inviter_id, code) values (auth.uid(), ${code(u, "'one'")});
      select 'locks ' || string_agg(mode, ',') || ' member key ' || bool_and(l.objsubid = 1 and ((l.classid::bigint << 32) | l.objid::bigint)
               = pg_catalog.hashtextextended('open_invites:accountability_invites:' || auth.uid()::text, 0))
        from pg_locks l where l.pid = pg_backend_pid() and l.locktype = 'advisory' and l.granted;`);
    expect(one.stderr).toBe("");
    expect(one.stdout).toContain("locks ExclusiveLock member key true");
    // Two sessions (as the database owner: the trigger applies to every writer). A holds an uncommitted invite; B's insert
    // for the same member waits on the lock until its lock_timeout. Both are rolled back.
    const app = `invite-lock-${u.id.slice(0, 8)}`;
    const a = spawn("psql", [DB, "-X", "-q", "-At", "-v", "ON_ERROR_STOP=1", "-c", `
      begin;
      insert into public.accountability_invites (inviter_id, code) values ('${u.id}', ${code(u, "'a'")});
      select pg_sleep(4);
      rollback;`], { env: { ...process.env, PGAPPNAME: app }, stdio: "ignore" });
    const aDone = new Promise((resolve) => a.on("exit", resolve));
    try {
      const held = () => psql(`select count(*) from pg_locks l join pg_stat_activity s on s.pid = l.pid where s.application_name = '${app}' and l.locktype = 'advisory' and l.granted`);
      for (let i = 0; i < 60 && held() !== "1"; i++) await new Promise((r) => setTimeout(r, 50));
      expect(held()).toBe("1");
      const b = spawnSync("psql", [DB, "-X", "-q", "-At", "-v", "ON_ERROR_STOP=1", "-c", `
        begin;
        set local lock_timeout = '1s';
        insert into public.accountability_invites (inviter_id, code) values ('${u.id}', ${code(u, "'b'")});
        select 'not blocked';
        rollback;`], { encoding: "utf8" });
      expect(b.stdout).not.toContain("not blocked");
      expect(b.stderr).toMatch(/lock timeout/);
      expect(b.stderr).toContain("pg_advisory_xact_lock");
    } finally {
      await aDone;
    }
    expect((await svc.from("accountability_invites").select("id", { count: "exact", head: true }).eq("inviter_id", u.id)).count).toBe(0);
  }, 20_000);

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
      // Migration 131: first-workout activation records (at most four per workout; workouts have their own ceiling).
      activation_events: 20000,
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
