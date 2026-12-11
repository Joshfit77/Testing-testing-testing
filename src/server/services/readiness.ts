import "server-only";
import { createHash, timingSafeEqual } from "node:crypto";
import { getServiceSupabase } from "@/lib/supabase/server";
import { isServiceRoleConfigured } from "@/server/env";
import { logError } from "@/server/log";

/**
 * Readiness: can this deployment serve members right now? Used by GET /api/health/ready (E-09a); /api/health stays the
 * plain liveness check. One short database call (readiness_check, migration 116, service role only) answers four
 * questions, none of which touches a member row:
 *
 *   database       the database answers through the service role
 *   schema         the functions and columns the deployed code expects exist (SCHEMA_MARKERS)
 *   scheduled_job  the pg_cron job 'faith-journeys-settle' (every 15 minutes, migration 053) is present, active, its
 *                  last run did not fail and was recent (no run at all is allowed only while the database server has
 *                  been up less than CRON_MAX_AGE_SECONDS); "skipped" where pg_cron isn't installed (the migration
 *                  allows that). Advisory: it does not change `ok`, because journeys still settle on page load and
 *                  members are not blocked. A failure is logged as `readiness.degraded` (alert J1), not paged as not ready.
 *   jobs           scheduled jobs recorded in job_runs (migration 118): the database's own daily session expiry
 *                  wherever pg_cron is installed, plus any host-scheduled job named in READINESS_JOBS (for example
 *                  "weekly-report:2h,billing-reconcile:90m,ai-retention:26h"). Fails when a job's latest run failed,
 *                  or its last success is older than its limit (no run at all is allowed only while the database
 *                  server has been up less than that limit). Advisory, like scheduled_job; a second short call.
 *   ai_switches    the member-facing AI switches match READINESS_MEMBER_AI ("off", the default, while both assistants stay
 *                  off for members; "on" once the owner opens them; "any" to not check)
 *
 * The public answer is only { ok, commit }. Per-check status and counts are returned only to a caller whose
 * x-readiness-token header matches READINESS_TOKEN (compared in constant time; unset or shorter than 16 characters
 * means details are never returned). Neither answer carries an error message or stack trace: failures go to the
 * server log (scope readiness.*) for the alert rules in docs/operations/ALERT_RULES.md.
 */

export type CheckStatus = "pass" | "fail" | "timeout" | "skipped";
export type CheckName = "database" | "schema" | "scheduled_job" | "jobs" | "ai_switches";
/** Checks that make the deployment not ready (503). The rest are advisory: reported in details and logged. */
export const BLOCKING_CHECKS: readonly CheckName[] = [
  "database",
  "schema",
  "ai_switches",
];
export type MemberAiExpectation = "off" | "on" | "any";

export interface ReadinessDetails {
  serviceRoleConfigured: boolean;
  missingFunctions: number | null;
  missingColumns: number | null;
  /** The newest migration the Supabase CLI recorded (null where migrations were applied by hand). Informational. */
  latestRecordedMigration: string | null;
  /** The newest migration SCHEMA_MARKERS checks for. */
  expectedMarkerMigration: string;
  cronAvailable: boolean | null;
  cronPresent: boolean | null;
  cronActive: boolean | null;
  cronLastStatus: string | null;
  cronLastRunAgeSeconds: number | null;
  /** How long the database server has been up (the grace period for a job with no recorded run). */
  cronServerUptimeSeconds: number | null;
  /** Scheduled jobs that failed or are overdue (names only); null when the jobs check didn't run. */
  jobsStale: string[] | null;
  memberAiExpected: MemberAiExpectation;
  /** The member-facing switches as stored (absent row: null). */
  memberAiFlags: Record<string, boolean | null>;
}

export interface ReadinessResult {
  /** Every blocking check passed (or was skipped). */
  ok: boolean;
  /** Ready, but an advisory check (the scheduled job) failed. */
  degraded: boolean;
  checks: Record<CheckName, CheckStatus>;
  details: ReadinessDetails;
  durationMs: number;
  checkedAt: string;
}

/**
 * Objects the deployed code relies on, newest first. Add a marker here when code starts depending on a new migration,
 * so a deployment that is ahead of its database reports not ready. readiness_check itself (migration 116) is implied:
 * without it the call fails and schema reads "fail".
 */
export const SCHEMA_MARKERS = {
  migration: "20261212000118",
  functions: [
    // Migration 118: scheduled-job run records (the routes record their runs; readiness reads them).
    "public.record_job_run(text,boolean,jsonb)",
    "public.job_freshness(text[])",
    "public.readiness_check(text[],text[],text,text[])",
    // Migration 115: lifting a member's failed-request pause from the admin page.
    "public.admin_lift_ai_failure_pause(uuid,text)",
    "public.admin_find_member_by_email(text)",
    // Migration 114: failed-request protection.
    "public.ai_failure_incident()",
    "public.admin_set_ai_failure_incident(integer,text)",
    // Migration 112: app-wide AI budget controls.
    "public.admin_set_ai_emergency_stop(boolean,text)",
  ],
  columns: [
    "ai_returned_requests.pause_lifted",
    "ai_returned_requests.failure_kind",
    "ai_budget_settings.failure_incident_until",
    "ai_budget_settings.free_failed_requests_per_day",
  ],
} as const;

export const CRON_JOB = "faith-journeys-settle";

/** A scheduled job readiness expects to have run, and how old its last success may be. */
export interface JobExpectation {
  job: string;
  maxAgeSeconds: number;
}
/** Jobs the database schedules itself where pg_cron is installed (migration 118): daily, with two hours' slack. */
export const DB_SCHEDULED_JOBS: readonly JobExpectation[] = [{ job: "expire-old-sessions", maxAgeSeconds: 26 * 3600 }];

/** READINESS_JOBS: "name:limit" pairs, comma-separated; limit in m, h or d (e.g. "weekly-report:2h"). Bad entries are ignored. */
export function parseJobExpectations(raw: string | undefined): JobExpectation[] {
  const out: JobExpectation[] = [];
  for (const part of (raw ?? "").split(",")) {
    const m = /^\s*([a-z0-9-]{1,40})\s*:\s*(\d{1,4})\s*([mhd])\s*$/.exec(part);
    if (!m) continue;
    const n = Number(m[2]);
    const seconds = n * (m[3] === "m" ? 60 : m[3] === "h" ? 3600 : 86400);
    const job = m[1]!;
    if (seconds >= 60 && !out.some((e) => e.job === job)) out.push({ job, maxAgeSeconds: seconds });
    if (out.length >= 10) break;
  }
  return out;
}

/** What job_freshness returns for one job (migration 118). */
export interface JobFreshness {
  runs?: number;
  latest_ok?: boolean | null;
  last_ok_age_seconds?: number | null;
}

/** Pure: the jobs that failed or are overdue. */
export function staleJobs(expected: readonly JobExpectation[], data: Record<string, JobFreshness> | null, serverUptimeSeconds: number | null): string[] {
  return expected
    .filter(({ job, maxAgeSeconds }) => {
      const f = data?.[job];
      if (!f || !Number(f.runs ?? 0)) return !(serverUptimeSeconds != null && serverUptimeSeconds <= maxAgeSeconds);
      if (f.latest_ok === false) return true;
      return f.last_ok_age_seconds == null || Number(f.last_ok_age_seconds) > maxAgeSeconds;
    })
    .map((e) => e.job);
}

export type JobsRpc = (jobs: string[], signal: AbortSignal) => Promise<{ data: unknown; error: { code?: string; message?: string } | null }>;
const defaultJobsRpc: JobsRpc = async (jobs, signal) => {
  const { data, error } = await getServiceSupabase().rpc("job_freshness", { p_jobs: jobs }).abortSignal(signal);
  return { data, error };
};
/** Three missed 15-minute runs. A reasoned default, not a measured one. */
export const CRON_MAX_AGE_SECONDS = 45 * 60;
/** The database call's limit; the route answers well inside a typical uptime monitor's 10-second timeout. */
export const READINESS_TIMEOUT_MS = 2_500;
/** Public answers reuse a result this young, so a flood of probes reaches the database at most once per window. */
export const PUBLIC_CACHE_MS = 10_000;
export const MIN_TOKEN_LENGTH = 16;
/** Header an operator's monitor sends to see per-check details (never a query parameter, so it stays out of access logs). */
export const READINESS_TOKEN_HEADER = "x-readiness-token";

const MEMBER_AI_FLAGS = ["ai_coach_public", "biblical_ai"] as const;
const MASTER_AI_FLAG = "ai_coach";

export function memberAiExpectation(
  raw: string | undefined
): MemberAiExpectation {
  const v = (raw ?? "").trim().toLowerCase();
  return v === "on" || v === "any" ? v : "off";
}

/** True when READINESS_TOKEN is long enough for details to ever be returned. */
export function readinessTokenConfigured(token: string | undefined): boolean {
  return (token ?? "").length >= MIN_TOKEN_LENGTH;
}

/** Constant-time check of the x-readiness-token header. False whenever READINESS_TOKEN is unset or too short. */
export function readinessDetailsAllowed(
  header: string | null | undefined,
  token: string | undefined
): boolean {
  if (!token || !readinessTokenConfigured(token) || !header) return false;
  const a = createHash("sha256").update(header).digest();
  const b = createHash("sha256").update(token).digest();
  return timingSafeEqual(a, b);
}

/** What readiness_check returns (migration 116). */
export interface ReadinessRow {
  database?: boolean;
  missing_functions?: number;
  missing_columns?: number;
  latest_recorded_migration?: string | null;
  cron?: {
    available?: boolean;
    present?: boolean;
    active?: boolean;
    last_status?: string | null;
    last_run_age_seconds?: number | null;
    server_uptime_seconds?: number | null;
  };
  flags?: Record<string, boolean>;
}

export type ReadinessRpc = (
  args: {
    p_functions: string[];
    p_columns: string[];
    p_cron_job: string;
    p_flags: string[];
  },
  signal: AbortSignal
) => Promise<{
  data: unknown;
  error: { code?: string; message?: string } | null;
}>;

const defaultRpc: ReadinessRpc = async (args, signal) => {
  const { data, error } = await getServiceSupabase()
    .rpc("readiness_check", args)
    .abortSignal(signal);
  return { data, error };
};

/** PostgREST's "function not found" (the schema is behind the code), as opposed to the database not answering. */
const FUNCTION_MISSING = new Set(["PGRST202", "42883"]);

function emptyDetails(expected: MemberAiExpectation): ReadinessDetails {
  return {
    serviceRoleConfigured: true,
    missingFunctions: null,
    missingColumns: null,
    latestRecordedMigration: null,
    expectedMarkerMigration: SCHEMA_MARKERS.migration,
    cronAvailable: null,
    cronPresent: null,
    cronActive: null,
    cronLastStatus: null,
    cronLastRunAgeSeconds: null,
    cronServerUptimeSeconds: null,
    jobsStale: null,
    memberAiExpected: expected,
    memberAiFlags: {},
  };
}

/** Pure: the per-check verdicts from the database's answer. */
export function evaluateRow(
  row: ReadinessRow,
  expected: MemberAiExpectation
): {
  checks: Omit<Record<CheckName, CheckStatus>, "database" | "jobs">;
  details: Partial<ReadinessDetails>;
} {
  const missingFunctions = Number(row.missing_functions ?? NaN);
  const missingColumns = Number(row.missing_columns ?? NaN);
  const schema: CheckStatus =
    missingFunctions === 0 && missingColumns === 0 ? "pass" : "fail";

  const cron = row.cron ?? {};
  let scheduled_job: CheckStatus;
  if (!cron.available) scheduled_job = "skipped";
  else if (!cron.present || !cron.active || cron.last_status === "failed")
    scheduled_job = "fail";
  else if (cron.last_run_age_seconds != null)
    scheduled_job =
      Number(cron.last_run_age_seconds) > CRON_MAX_AGE_SECONDS
        ? "fail"
        : "pass";
  // No run recorded: allowed only while the database server has been up less than the staleness limit (a fresh start).
  // Past that, or with the uptime unknown, the job is not running (wrong cron database, run logging off, scheduler down).
  else
    scheduled_job =
      cron.server_uptime_seconds != null &&
      Number(cron.server_uptime_seconds) <= CRON_MAX_AGE_SECONDS
        ? "pass"
        : "fail";

  const flags = row.flags ?? {};
  const memberAiFlags: Record<string, boolean | null> = {};
  for (const key of [...MEMBER_AI_FLAGS, MASTER_AI_FLAG])
    memberAiFlags[key] = typeof flags[key] === "boolean" ? flags[key] : null;
  let ai_switches: CheckStatus;
  if (expected === "any") ai_switches = "skipped";
  // Member-facing switches are strict (isFlagOn): a missing row is off. The master switch fails closed only when unreadable; a missing row is on.
  else if (expected === "off")
    ai_switches = MEMBER_AI_FLAGS.every((k) => memberAiFlags[k] !== true)
      ? "pass"
      : "fail";
  else
    ai_switches =
      MEMBER_AI_FLAGS.every((k) => memberAiFlags[k] === true) &&
      memberAiFlags[MASTER_AI_FLAG] !== false
        ? "pass"
        : "fail";

  return {
    checks: { schema, scheduled_job, ai_switches },
    details: {
      missingFunctions: Number.isFinite(missingFunctions)
        ? missingFunctions
        : null,
      missingColumns: Number.isFinite(missingColumns) ? missingColumns : null,
      latestRecordedMigration:
        typeof row.latest_recorded_migration === "string"
          ? row.latest_recorded_migration
          : null,
      cronAvailable:
        typeof cron.available === "boolean" ? cron.available : null,
      cronPresent: typeof cron.present === "boolean" ? cron.present : null,
      cronActive: typeof cron.active === "boolean" ? cron.active : null,
      cronLastStatus:
        typeof cron.last_status === "string"
          ? cron.last_status.slice(0, 20)
          : null,
      cronLastRunAgeSeconds:
        cron.last_run_age_seconds == null
          ? null
          : Number(cron.last_run_age_seconds),
      cronServerUptimeSeconds:
        cron.server_uptime_seconds == null
          ? null
          : Number(cron.server_uptime_seconds),
      memberAiFlags,
    },
  };
}

export interface CheckOptions {
  rpc?: ReadinessRpc;
  /** The job_freshness call. Defaults to the real one only when `rpc` is also the real one (tests pass both or neither). */
  jobsRpc?: JobsRpc;
  /** READINESS_JOBS. */
  jobs?: string;
  serviceRoleConfigured?: boolean;
  memberAi?: string;
  timeoutMs?: number;
  now?: () => number;
}

/** Runs every check once. Never throws; never puts an error message in the result. */
export async function checkReadiness(
  opts: CheckOptions = {}
): Promise<ReadinessResult> {
  const now = opts.now ?? Date.now;
  const started = now();
  const expected = memberAiExpectation(
    opts.memberAi ?? process.env.READINESS_MEMBER_AI
  );
  const details = emptyDetails(expected);
  const checks: Record<CheckName, CheckStatus> = {
    database: "skipped",
    schema: "skipped",
    scheduled_job: "skipped",
    jobs: "skipped",
    ai_switches: "skipped",
  };
  const finish = (): ReadinessResult => {
    const passing = (name: CheckName) =>
      checks[name] === "pass" || checks[name] === "skipped";
    const ok = BLOCKING_CHECKS.every(passing) && checks.database === "pass";
    const degraded = ok && !(Object.keys(checks) as CheckName[]).every(passing);
    return {
      ok,
      degraded,
      checks,
      details,
      durationMs: Math.max(0, now() - started),
      checkedAt: new Date(started).toISOString(),
    };
  };

  const configured = opts.serviceRoleConfigured ?? isServiceRoleConfigured();
  if (!configured) {
    details.serviceRoleConfigured = false;
    checks.database = "fail";
    return finish();
  }

  const rpc = opts.rpc ?? defaultRpc;
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timedOut = new Promise<"timeout">((resolve) => {
    timer = setTimeout(() => {
      controller.abort();
      resolve("timeout");
    }, opts.timeoutMs ?? READINESS_TIMEOUT_MS);
  });
  try {
    const outcome = await Promise.race([
      rpc(
        {
          p_functions: [...SCHEMA_MARKERS.functions],
          p_columns: [...SCHEMA_MARKERS.columns],
          p_cron_job: CRON_JOB,
          p_flags: [...MEMBER_AI_FLAGS, MASTER_AI_FLAG],
        },
        controller.signal
      ),
      timedOut,
    ]);
    if (outcome === "timeout") {
      checks.database = "timeout";
      return finish();
    }
    if (outcome.error) {
      if (FUNCTION_MISSING.has(String(outcome.error.code ?? ""))) {
        // The database answered; the readiness function itself is missing, so the schema is behind the code.
        checks.database = "pass";
        checks.schema = "fail";
      } else {
        checks.database = "fail";
        logError("readiness.check", {
          name: "ReadinessCheckError",
          code: outcome.error.code,
          message: outcome.error.message,
        });
      }
      return finish();
    }
    const row = (
      Array.isArray(outcome.data) ? outcome.data[0] : outcome.data
    ) as ReadinessRow | null;
    if (!row || row.database !== true) {
      checks.database = "fail";
      return finish();
    }
    checks.database = "pass";
    const evaluated = evaluateRow(row, expected);
    Object.assign(checks, evaluated.checks);
    Object.assign(details, evaluated.details);

    const jobsRpc = opts.jobsRpc ?? (opts.rpc ? null : defaultJobsRpc);
    const expectations = [...(row.cron?.available ? DB_SCHEDULED_JOBS : []), ...parseJobExpectations(opts.jobs ?? process.env.READINESS_JOBS)];
    if (jobsRpc && expectations.length) {
      const jobs = await Promise.race([jobsRpc(expectations.map((e) => e.job), controller.signal), timedOut]);
      if (jobs === "timeout") checks.jobs = "timeout";
      else if (jobs.error) {
        checks.jobs = "fail";
        logError("readiness.jobs", { name: "JobFreshnessError", code: jobs.error.code, message: jobs.error.message });
      } else {
        const stale = staleJobs(expectations, (jobs.data ?? null) as Record<string, JobFreshness> | null, details.cronServerUptimeSeconds);
        details.jobsStale = stale;
        checks.jobs = stale.length ? "fail" : "pass";
      }
    }
    return finish();
  } catch (err) {
    checks.database = controller.signal.aborted ? "timeout" : "fail";
    if (!controller.signal.aborted) logError("readiness.check", err);
    return finish();
  } finally {
    if (timer) clearTimeout(timer);
  }
}

let cached: { at: number; result: ReadinessResult } | null = null;
/** The public check in progress, shared by every public request that arrives before it settles. */
let pending: Promise<ReadinessResult> | null = null;

async function runAndRecord(opts: CheckOptions): Promise<ReadinessResult> {
  const now = opts.now ?? Date.now;
  const result = await checkReadiness(opts);
  cached = { at: now(), result };
  if (!result.ok)
    logError(
      "readiness.not_ready",
      { name: "NotReady", message: "Readiness check failed" },
      { ...result.checks }
    );
  else if (result.degraded)
    logError(
      "readiness.degraded",
      { name: "Degraded", message: "Advisory readiness check failed" },
      { ...result.checks }
    );
  return result;
}

/**
 * The result for a request: a fresh check when details were asked for (an operator wants the current state), otherwise
 * one at most PUBLIC_CACHE_MS old. Public requests that arrive while a check is running share it, so a burst of probes
 * reaches the database once. Every check that runs and is not ready is logged as `readiness.not_ready`, and one that is
 * ready but has an advisory failure as `readiness.degraded` (check names and statuses only), for the alert rules.
 */
export async function getReadiness(
  opts: CheckOptions & { fresh?: boolean } = {}
): Promise<ReadinessResult> {
  const now = opts.now ?? Date.now;
  if (opts.fresh) return runAndRecord(opts);
  if (cached && now() - cached.at >= 0 && now() - cached.at < PUBLIC_CACHE_MS)
    return cached.result;
  if (pending) return pending;
  const run = runAndRecord(opts).finally(() => {
    if (pending === run) pending = null;
  });
  pending = run;
  return run;
}

/** Tests only: forget the cached result and any check in progress. */
export function resetReadinessCache(): void {
  cached = null;
  pending = null;
}

/** The response body. Public: { ok, commit } and nothing else. With details: the per-check statuses and counts too. */
export function readinessBody(
  result: ReadinessResult,
  withDetails: boolean,
  commit: string | null
) {
  if (!withDetails) return { ok: result.ok, commit };
  return {
    ok: result.ok,
    commit,
    degraded: result.degraded,
    checks: result.checks,
    details: result.details,
    durationMs: result.durationMs,
    checkedAt: result.checkedAt,
  };
}
