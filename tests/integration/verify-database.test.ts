import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { stackAvailable } from "./helpers";

const available = await stackAvailable();
const DB_URL = process.env.TEST_DB_URL ?? "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
const SCRIPT = path.resolve(__dirname, "../../scripts/verify-database.sql");

/**
 * scripts/verify-database.sql (npm run db:verify): the read-only checks run after every `supabase db push`.
 *
 * It must pass on a correctly migrated database, and it must fail, naming the object, when one is missing. The failure
 * cases are proved WITHOUT altering any shared object: expectations with a deliberately wrong name (or a deliberately
 * wrong privilege) are injected through the psql variable verify_inject and go through the same checker as the real
 * ones, one per kind of check. The "pg_cron not installed" case, the pg_cron run-history cases and the "guard before
 * the first write" cases run the script's own checker block in a scratch database this test creates and drops
 * (pg_cron can only be installed in one database per cluster, so a new database never has it).
 */
function runScript(vars: Record<string, string> = {}, dbUrl = DB_URL) {
  const args = [dbUrl, "-X", "-v", "ON_ERROR_STOP=1"];
  for (const [k, v] of Object.entries(vars)) args.push("-v", `${k}=${v}`);
  args.push("-f", SCRIPT);
  return spawnSync("psql", args, { encoding: "utf8", timeout: 120_000 });
}

function psql(sql: string, dbUrl = DB_URL) {
  return spawnSync("psql", [dbUrl, "-X", "-At", "-v", "ON_ERROR_STOP=1", "-c", sql], { encoding: "utf8", timeout: 60_000 });
}

const scriptText = readFileSync(SCRIPT, "utf8");

/**
 * Whether the pg_cron job faith-journeys-settle has a recent successful run here, read the same way the script reads it
 * (last run not failed and within 45 minutes). A freshly created database (CI) has none until the first 15-minute tick,
 * and then the script correctly reports that one check as NOT VERIFIED; a long-running local stack has one. The
 * run-history rules themselves are tested in the scratch database below, independent of this.
 */
function cronRunVerified(): boolean {
  const r = psql(`select coalesce((
      select d.status <> 'failed' and coalesce(d.end_time, d.start_time) >= now() - interval '45 minutes'
      from cron.job j
      join lateral (select status, start_time, end_time from cron.job_run_details where jobid = j.jobid order by runid desc limit 1) d on true
      where j.jobname = 'faith-journeys-settle'), false)`);
  expect(r.status, r.stderr).toBe(0);
  return r.stdout.trim() === "t";
}

describe("verify-database.sql: the script itself", () => {
  it("runs everything in one read-only transaction that is rolled back", () => {
    const statements = scriptText.split("\n").filter((l) => /^[a-z]/i.test(l));
    expect(statements[0]).toBe("begin transaction isolation level repeatable read, read only;");
    expect(scriptText.trimEnd().endsWith("rollback;")).toBe(true);
    // No statement at the top level writes or changes the schema (Postgres would refuse it anyway in a read-only
    // transaction; this keeps anyone from moving one outside it).
    const writes = statements.filter((l) => /^(insert|update|delete|merge|create|alter|drop|grant|revoke|truncate|comment|copy|vacuum|analyze|reindex|cluster|lock|refresh|call)\b/i.test(l));
    expect(writes).toEqual([]);
  });

  it("has a block for each migration from 106 to the newest, and a marked place for the next ones", () => {
    const files = readdirSync(path.resolve(__dirname, "../../supabase/migrations")).filter((f) => /^\d{14}_.*\.sql$/.test(f));
    const newest = Math.max(...files.map((f) => Number(f.slice(11, 14))));
    expect(newest).toBeGreaterThanOrEqual(130);
    for (let n = 106; n <= newest; n++) {
      expect(scriptText).toMatch(new RegExp(`^-- -+ Migration ${n}:`, "m"));
      expect(scriptText).toMatch(new RegExp(`^${n} \\| migration\\s+\\| 2026\\d{4}000${n}$`, "m"));
    }
    expect(scriptText).toContain(`PLACEHOLDER: migration ${newest + 1} (and later)`);
  });

  it("the base check's minimum migration count matches the migration files in the repository and its message", () => {
    const files = readdirSync(path.resolve(__dirname, "../../supabase/migrations")).filter((f) => /^\d{14}_.*\.sql$/.test(f));
    const threshold = /schema_migrations\) >= (\d+) as passed,/.exec(scriptText);
    const message = /expected at least (\d+) \(through (\d+)\)/.exec(scriptText);
    expect(threshold).not.toBeNull();
    expect(message).not.toBeNull();
    expect(Number(threshold![1])).toBe(files.length);
    expect(Number(message![1])).toBe(files.length);
    const newest = files.map((f) => Number(f.slice(11, 14))).sort((a, b) => a - b).at(-1);
    expect(Number(message![2])).toBe(newest);
  });
});

describe.skipIf(!available)("verify-database.sql against the local database", () => {
  it("passes on the migrated database and prints a short summary", () => {
    const r = runScript();
    expect(r.stderr).not.toMatch(/ERROR/);
    expect(r.status, r.stderr).toBe(0);
    // A summary row for every migration block from 106 to the newest migration file (as the static test reads them).
    const newest = Math.max(...readdirSync(path.resolve(__dirname, "../../supabase/migrations")).filter((f) => /^\d{14}_.*\.sql$/.test(f)).map((f) => Number(f.slice(11, 14))));
    expect(newest).toBeGreaterThanOrEqual(130);
    const blocks = ["base (001-105)", ...Array.from({ length: newest - 106 + 1 }, (_, i) => String(106 + i)), "member AI"];
    if (cronRunVerified()) {
      // Nothing unverified, so the PASS line carries no "NOT verified" count.
      expect(r.stdout).toMatch(/PASS: \d+ checks ok\. Read only: nothing was changed\./);
      expect(r.stdout).not.toMatch(/NOT verified|NOT VERIFIED/);
      blocks.push("pg_cron");
    } else {
      // The job exists but has not run yet (a new database): exactly that one check is a warning, and nothing else.
      expect(r.stdout).toMatch(/PASS: \d+ checks ok, 1 check\(s\) NOT verified \(see the WARNING notes above; -v strict=1 fails them\)\. Read only: nothing was changed\./);
      expect(r.stdout).toMatch(/^ pg_cron\s+\|\s+2 \| NOT VERIFIED \(1\)$/m);
      expect(r.stdout).toMatch(/pg_cron\s+\|\s+WARNING\s+\|\s+cron_job faith-journeys-settle .*\|\s+(no run recorded yet|last run)/);
    }
    for (const block of blocks) {
      expect(r.stdout).toMatch(new RegExp(`^ ${block.replace(/[()]/g, "\\$&")}\\s+\\|\\s+\\d+ \\| ok`, "m"));
    }
    // The local stack has pg_cron, so the job is verified, not skipped.
    expect(r.stdout).not.toMatch(/pg_cron is not installed/);
  });

  it("fails, naming each one, when expected objects are missing or rights are wrong (one probe per kind of check)", () => {
    // Every probe names an object that does not exist, or states a fact about a real object that is false.
    const probes: Array<[line: string, reason: string]> = [
      ["probe | table | public.verify_no_such_table", "table public.verify_no_such_table: table missing"],
      ["probe | rls | public.verify_no_such_table", "rls public.verify_no_such_table: table missing"],
      ["probe | column | public.ai_live_testers.verify_no_such_column | text", "column missing"],
      ["probe | column | public.ai_live_testers.note | integer", "type is text"],
      ["probe | column | public.ai_live_testers.expires_at | timestamp with time zone not null", "accepts null"],
      ["probe | default | public.ai_returned_requests.failure_kind | 'legacy'", "default is 'unknown'::text"],
      ["probe | constraint | public.nutrition_goals.verify_no_such_check", "constraint missing"],
      ["probe | constraint | public.nutrition_goals.nutrition_goals_fat_g_check | fat_g <= 400", "definition lacks fat_g <= 400"],
      ["probe | index | public.verify_no_such_idx", "index missing"],
      ["probe | function | public.claim_ai_request(uuid,uuid,uuid)", "function missing (or its argument types differ)"],
      ["probe | function | public.ai_failure_incident() | volatile", "not volatile"],
      ["probe | function_absent | public.claim_ai_request(uuid,uuid,uuid,integer)", "still exists"],
      ["probe | returns | public.ai_failure_incident() | boolean", "returns text"],
      ["probe | body | public.admin_set_ai_emergency_stop(boolean,text) | insert into public.ai_budget_settings_audit && not public.is_admin()", "body lacks (in this order): not public.is_admin()"],
      // The real body says "if v_open >= 5 then": a pattern for 50 must not match it as a substring check would.
      ["probe | body_match | public.member_open_invite_limit() | v_open >= 50\\M", "body does not match (in this order): v_open >= 50\\M"],
      // The real function writes (insert into public.ai_budget_settings (id)) before its audit insert.
      ["probe | guard_first | public.admin_set_ai_emergency_stop(boolean,text) | not public.is_admin() && insert into public.ai_budget_settings_audit", "a write comes before insert into public.ai_budget_settings_audit: insert into public.ai_budget_settings (id)"],
      ["probe | guard_first | public.admin_set_ai_emergency_stop(boolean,text) | verify_no_such_guard()", "guard missing (in this order): verify_no_such_guard()"],
      ["probe | no_execute | public.admin_set_ai_emergency_stop(boolean,text) | authenticated", "authenticated can execute it"],
      ["probe | execute | public.claim_ai_request(uuid,uuid,uuid,integer) | anon", "anon cannot execute it"],
      ["probe | grant | public.ai_live_testers | authenticated: SELECT", "authenticated lacks SELECT"],
      ["probe | no_grant | public.ai_budget_settings | authenticated: SELECT", "authenticated holds SELECT"],
      ["probe | policy | public.ai_budget_settings.verify_no_such_policy | SELECT to authenticated", "policy missing"],
      ["probe | policy | public.ai_budget_settings.ai_budget_settings_admin_read | ALL to authenticated", "policy is for SELECT"],
      ["probe | policy_count | public.ai_live_testers | 1", "0 policies; expected 1"],
      ["probe | no_write_policy | public.exercise_media", "policies allow writes"],
      ["probe | trigger | public.ai_usage_events.verify_no_such_trigger | public.ai_emergency_stop_guard()", "trigger missing"],
      ["probe | trigger | public.ai_usage_events.ai_usage_events_emergency_stop | public.set_updated_at()", "calls ai_emergency_stop_guard()"],
      ["probe | flag_present | verify_no_such_flag", "feature flag row missing"],
      ["probe | cron_job | verify-no-such-job | * * * * * && select 1", "job missing"],
      ["probe | cron_job | faith-journeys-settle | 0 * * * * && select public.faith_journeys_settle_due()", "schedule is */15 * * * *"],
      ["probe | verify_no_such_kind | x", 'unknown check kind "verify_no_such_kind"'],
    ];
    const r = runScript({ verify_inject: probes.map(([line]) => line).join(";") });
    expect(r.status).not.toBe(0);
    expect(r.stdout).not.toMatch(/PASS:/);
    expect(r.stderr).toMatch(new RegExp(`ERROR:  db:verify FAILED: ${probes.length} of \\d+ checks failed`));
    const failures = r.stderr.split("\n").filter((l) => l.startsWith("  [probe] "));
    expect(failures).toHaveLength(probes.length);
    probes.forEach(([line, reason], i) => {
      const target = (line.split("|")[2] ?? "").trim();
      expect(target, line).not.toBe("");
      expect(failures[i], line).toContain(target);
      expect(failures[i], line).toContain(reason);
    });
    // The real blocks still passed: only the probes failed.
    expect(r.stdout).toMatch(/^ 114\s+\|\s+\d+ \| ok/m);
  });

  it("a check that cannot be verified is a warning: the block reads NOT VERIFIED and the PASS line counts it", () => {
    // Labelled as the pg_cron block (with its two jobs, migrations 053 and 118), so that block's summary row is read back.
    // Plus the job's own run check when it has not run yet on this database (see cronRunVerified).
    const unverified = cronRunVerified() ? 1 : 2;
    const r = runScript({ verify_inject: "pg_cron | migration | 29991231000999" });
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toMatch(/pg_cron\s+\|\s+WARNING\s+\|\s+migration 29991231000999\s+\|\s+not recorded in the migration history/);
    expect(r.stdout).toMatch(new RegExp(`^ pg_cron\\s+\\|\\s+3 \\| NOT VERIFIED \\(${unverified}\\)$`, "m"));
    expect(r.stdout).not.toMatch(/^ pg_cron\s+\|\s+\d+ \| ok/m);
    expect(r.stdout).toMatch(new RegExp(`PASS: \\d+ checks ok, ${unverified} check\\(s\\) NOT verified \\(see the WARNING notes above; -v strict=1 fails them\\)\\. Read only: nothing was changed\\.`));

    // -v strict=1: the same unverified check fails the run.
    const strict = runScript({ verify_inject: "pg_cron | migration | 29991231000999", strict: "1" });
    expect(strict.status).not.toBe(0);
    expect(strict.stdout).not.toMatch(/PASS:/);
    expect(strict.stderr).toMatch(new RegExp(`ERROR:  db:verify FAILED \\(strict\\): ${unverified} of \\d+ checks could NOT be verified`));
    expect(strict.stderr).toContain("[pg_cron] migration 29991231000999: NOT VERIFIED: not recorded in the migration history");

    // strict=1 with nothing unverified still passes (only checkable once the job has run here).
    if (unverified === 1) {
      const clean = runScript({ strict: "1" });
      expect(clean.status, clean.stderr).toBe(0);
      expect(clean.stdout).toMatch(/PASS: \d+ checks ok\. Read only/);
    }
  });

  it("checks the member-facing AI switches against member_ai, reading them only", () => {
    const flags = psql("select key || '=' || enabled from public.feature_flags where key in ('ai_coach_public', 'biblical_ai') order by 1");
    expect(flags.status, flags.stderr).toBe(0);
    const on = Object.fromEntries(flags.stdout.trim().split("\n").filter(Boolean).map((l) => l.split("=")).map(([k, v]) => [k, v === "t"]));

    // member_ai=on: every switch that is not on is a failure (the local stack keeps both off).
    const r = runScript({ member_ai: "on" });
    const notOn = ["ai_coach_public", "biblical_ai"].filter((k) => on[k] !== true);
    if (notOn.length) {
      expect(r.status).not.toBe(0);
      for (const k of notOn) expect(r.stderr).toMatch(new RegExp(`\\[member AI\\] flag ${k} \\(member_ai=on\\): is (false|missing)`));
    }

    // An unknown expectation is refused rather than ignored.
    const bad = runScript({ member_ai: "maybe" });
    expect(bad.status).not.toBe(0);
    expect(bad.stderr).toContain("member_ai must be off, on or any; got maybe");

    // member_ai=any skips the check, and says so as a warning, never as a pass.
    const any = runScript({ member_ai: "any" });
    expect(any.status, any.stderr).toBe(0);
    expect(any.stdout).toMatch(/flag ai_coach_public \(member_ai=any\)\s+\|\s+not checked/);

    // The switches are as they were: the script only reads them.
    expect(psql("select key || '=' || enabled from public.feature_flags where key in ('ai_coach_public', 'biblical_ai') order by 1").stdout).toBe(flags.stdout);
  });

});

/**
 * The checker block of the script, run on its own in a scratch database this test creates (and drops afterwards), so
 * objects that must NOT exist in the shared database (a function that writes before its admin guard, pg_cron jobs with
 * a given run history) can be set up without touching any shared object.
 */
describe.skipIf(!available)("verify-database.sql checker in a scratch database", () => {
  const name = `verify_scratch_${randomBytes(6).toString("hex")}`;
  const scratchUrl = DB_URL.replace(/\/[^/?]+(\?|$)/, `/${name}$1`);
  const checker = scriptText.slice(scriptText.indexOf("do $verify$"), scriptText.indexOf("$verify$;") + "$verify$;".length);

  beforeAll(() => {
    expect(scratchUrl).not.toBe(DB_URL);
    const created = psql(`create database ${name}`);
    expect(created.status, created.stderr).toBe(0);
  });

  afterAll(() => {
    const dropped = psql(`drop database if exists ${name}`);
    expect(dropped.status, dropped.stderr).toBe(0);
  });

  /** Runs the checker on the given expectation lines; returns "block\tcheck\tstatus\treason" lines. */
  function runChecker(spec: string, checkerText = checker) {
    const sql = [
      "begin transaction read only;",
      "select set_config('verify.results', '', false), set_config('verify.inject', '', false);",
      `select set_config('verify.spec', $s$${spec}$s$, false);`,
      checkerText,
      "select current_setting('verify.results');",
      "rollback;",
    ].join("\n");
    const r = spawnSync("psql", [scratchUrl, "-X", "-At", "-v", "ON_ERROR_STOP=1"], { input: sql, encoding: "utf8", timeout: 60_000 });
    expect(r.status, r.stderr).toBe(0);
    return r.stdout.split("\n").filter((l) => l.includes("\t"));
  }

  it("reports pg_cron missing as a warning that the job is NOT verified", () => {
    const cronSpec = scriptText.match(/^pg_cron \| cron_job \| .*$/m)?.[0];
    expect(cronSpec).toBeDefined();
    const lines = runChecker(cronSpec!);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/^pg_cron\tcron_job faith-journeys-settle \[\*\/15 \* \* \* \*.*\]\tWARNING\tpg_cron is not installed in this database: job NOT verified/);
  });

  it("guard_first fails when a write comes before the admin guard, which an in-order body check does not catch", () => {
    const setup = psql(
      [
        "create table public.verify_t (id int);",
        // Guard first: passes. A commented-out write above the guard does not count.
        "create function public.verify_guard_ok() returns void language plpgsql as $f$ begin /* insert into public.verify_t values (0); */ if not public.is_admin() then raise exception 'not_admin'; end if; insert into public.verify_t values (1); end $f$;",
        // The reviewer's case: an insert moved above the guard, every marker still present in order after it.
        "create function public.verify_guard_late() returns void language plpgsql as $f$ begin insert into public.verify_t values (1); if not public.is_admin() then raise exception 'not_admin'; end if; update public.verify_t set id = 2; end $f$;",
        // A guard that is only in a comment is no guard.
        "create function public.verify_guard_commented() returns void language plpgsql as $f$ begin\n -- if not public.is_admin() then raise exception 'not_admin'; end if;\n delete from public.verify_t; end $f$;",
      ].join("\n"),
      scratchUrl,
    );
    expect(setup.status, setup.stderr).toBe(0);
    const guard = "not public.is_admin() && raise exception 'not_admin'";
    const lines = runChecker(
      [
        `g | body | public.verify_guard_late() | ${guard} && update public.verify_t`,
        `g | guard_first | public.verify_guard_late() | ${guard}`,
        `g | guard_first | public.verify_guard_ok() | ${guard}`,
        `g | guard_first | public.verify_guard_commented() | ${guard}`,
      ].join("\n"),
    );
    expect(lines).toHaveLength(4);
    // The in-order body check alone passes the late guard: that is why guard_first exists.
    expect(lines[0]).toMatch(/\tbody public\.verify_guard_late\(\) .*\tok\t$/);
    expect(lines[1]).toMatch(/\tguard_first public\.verify_guard_late\(\) .*\tFAILED\ta write comes before not public\.is_admin\(\): insert into public\.verify_t values \(1\)/);
    expect(lines[2]).toMatch(/\tguard_first public\.verify_guard_ok\(\) .*\tok\t$/);
    expect(lines[3]).toMatch(/\tguard_first public\.verify_guard_commented\(\) .*\tFAILED\tguard missing \(in this order\): not public\.is_admin\(\)/);
  });

  it("body_match pins a number or a name that a substring body check lets widen, and ignores comments", () => {
    const setup = psql(
      [
        "create function public.verify_limit_5() returns void language plpgsql as $f$ declare v_open int := 0; begin perform pg_catalog.pg_advisory_xact_lock(1); if v_open >= 5 then raise exception 'limit'; end if; end $f$;",
        // Widened: a limit of 50 and a shared lock. Every substring the body check looks for is still there.
        "create function public.verify_limit_50() returns void language plpgsql as $f$ declare v_open int := 0; begin perform pg_catalog.pg_advisory_xact_lock_shared(1); if v_open >= 50 then raise exception 'limit'; end if; end $f$;",
        // The right text only inside a comment.
        "create function public.verify_limit_comment() returns void language plpgsql as $f$ declare v_open int := 0; begin /* perform pg_catalog.pg_advisory_xact_lock(1); if v_open >= 5 then */ null; end $f$;",
      ].join("\n"),
      scratchUrl,
    );
    expect(setup.status, setup.stderr).toBe(0);
    const patterns = "\\mpg_catalog\\.pg_advisory_xact_lock\\(1\\); && \\mif v_open >= 5 then";
    const lines = runChecker(
      [
        "b | body | public.verify_limit_50() | pg_advisory_xact_lock && v_open >= 5",
        `b | body_match | public.verify_limit_5() | ${patterns}`,
        `b | body_match | public.verify_limit_50() | ${patterns}`,
        `b | body_match | public.verify_limit_comment() | ${patterns}`,
        "b | body_match | public.verify_limit_5() | \\mif v_open >= 5 then && pg_advisory_xact_lock",
        "b | body_match | public.verify_limit_5() |",
      ].join("\n"),
    );
    expect(lines).toHaveLength(6);
    // The substring check passes the widened function: that is why body_match exists.
    expect(lines[0]).toMatch(/\tbody public\.verify_limit_50\(\) .*\tok\t$/);
    expect(lines[1]).toMatch(/\tbody_match public\.verify_limit_5\(\) .*\tok\t$/);
    expect(lines[2]).toMatch(/\tbody_match public\.verify_limit_50\(\) .*\tFAILED\tbody does not match \(in this order\): \\mpg_catalog\\\.pg_advisory_xact_lock\\\(1\\\);$/);
    expect(lines[3]).toMatch(/\tbody_match public\.verify_limit_comment\(\) .*\tFAILED\tbody does not match/);
    // In order: the lock comes before the limit in the body, so asking for it after the limit fails.
    expect(lines[4]).toMatch(/\tFAILED\tbody does not match \(in this order\): pg_advisory_xact_lock$/);
    expect(lines[5]).toMatch(/\tFAILED\texpectation must name a pattern$/);
  });

  it("a pg_cron job that has never run, last failed or ran too long ago is a warning, not ok (stand-in job tables)", () => {
    // A stand-in for pg_cron's job tables in the scratch database (pg_cron itself cannot be installed there). The
    // checker's "is pg_cron installed" test is pointed at an extension the scratch database has; nothing else changes.
    const marker = "extname = 'pg_cron'";
    expect(checker.split(marker)).toHaveLength(2);
    const standIn = checker.replace(marker, "extname = 'plpgsql'");
    const setup = psql(
      [
        "create schema cron;",
        "create table cron.job (jobid bigint, jobname text, schedule text, command text, active boolean, database text);",
        "create table cron.job_run_details (runid bigint, jobid bigint, status text, start_time timestamptz, end_time timestamptz);",
        "create function public.verify_job() returns void language sql as 'select';",
        "insert into cron.job values (1, 'never-ran', '*/15 * * * *', 'select public.verify_job()', true, current_database()),",
        "  (2, 'ran-recently', '*/15 * * * *', 'select public.verify_job()', true, current_database()),",
        "  (3, 'last-failed', '*/15 * * * *', 'select public.verify_job()', true, current_database()),",
        "  (4, 'stale', '*/15 * * * *', 'select public.verify_job()', true, current_database());",
        "insert into cron.job_run_details values (1, 2, 'succeeded', now() - interval '5 minutes', now() - interval '5 minutes'),",
        "  (2, 3, 'failed', now() - interval '5 minutes', now() - interval '5 minutes'),",
        "  (3, 4, 'succeeded', now() - interval '3 hours', now() - interval '3 hours');",
      ].join("\n"),
      scratchUrl,
    );
    expect(setup.status, setup.stderr).toBe(0);
    const expectation = "*/15 * * * * && select public.verify_job() && public.verify_job() && 45 minutes";
    const lines = runChecker(
      ["never-ran", "ran-recently", "last-failed", "stale"].map((job) => `c | cron_job | ${job} | ${expectation}`).join("\n"),
      standIn,
    );
    expect(lines).toHaveLength(4);
    expect(lines[0]).toMatch(/\tcron_job never-ran .*\tWARNING\tno run recorded yet: the job exists, but it is NOT shown to run$/);
    expect(lines[1]).toMatch(/\tcron_job ran-recently .*\tok\t$/);
    expect(lines[2]).toMatch(/\tcron_job last-failed .*\tWARNING\tlast run failed/);
    expect(lines[3]).toMatch(/\tcron_job stale .*\tWARNING\tlast run was 0?3:00:\d\d ago$/);
  });
});
