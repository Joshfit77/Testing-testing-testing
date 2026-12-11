import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * E-06: the readiness check's advisory "jobs" check (migration 118, job_freshness). The database-scheduled session job
 * is expected wherever pg_cron is installed; host-scheduled jobs only when READINESS_JOBS names them. A failing or
 * overdue job makes the answer degraded (logged, alert J4), never not-ready.
 */
const logError = vi.fn();
vi.mock("@/server/env", () => ({ isServiceRoleConfigured: () => true, serverEnv: {} }));
vi.mock("@/server/log", () => ({ logError: (...a: unknown[]) => logError(...a), logInfo: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ getServiceSupabase: () => ({}) }));

import { checkReadiness, DB_SCHEDULED_JOBS, parseJobExpectations, staleJobs, type JobsRpc, type ReadinessRow } from "@/server/services/readiness";

const row = (cronAvailable: boolean, uptime = 7 * 86400): ReadinessRow => ({
  database: true,
  missing_functions: 0,
  missing_columns: 0,
  cron: cronAvailable ? { available: true, present: true, active: true, last_status: "succeeded", last_run_age_seconds: 60, server_uptime_seconds: uptime } : { available: false },
  flags: { ai_coach: true, ai_coach_public: false, biblical_ai: false },
});
const rpc = (r: ReadinessRow) => vi.fn(async () => ({ data: r, error: null }));
const jobsRpc = (data: unknown, error: { code?: string; message?: string } | null = null) => vi.fn<JobsRpc>(async () => ({ data, error }));
const fresh = { runs: 5, latest_ok: true, last_ok_age_seconds: 3600 };

beforeEach(() => logError.mockClear());

describe("READINESS_JOBS", () => {
  it("reads name:limit pairs in minutes, hours or days and ignores bad entries", () => {
    expect(parseJobExpectations("weekly-report:2h, billing-reconcile:90m,ai-retention:1d")).toEqual([
      { job: "weekly-report", maxAgeSeconds: 7200 },
      { job: "billing-reconcile", maxAgeSeconds: 5400 },
      { job: "ai-retention", maxAgeSeconds: 86400 },
    ]);
    for (const bad of [undefined, "", "weekly-report", "Weekly:2h", "x:0m", "x:2w", "a;b:1h"]) expect(parseJobExpectations(bad), String(bad)).toEqual([]);
    expect(parseJobExpectations("a:1h,a:2h")).toEqual([{ job: "a", maxAgeSeconds: 3600 }]);
  });
});

describe("staleJobs", () => {
  const exp = [{ job: "j", maxAgeSeconds: 3600 }];
  it("fresh and successful passes; a failed latest run, an old success or no success fails", () => {
    expect(staleJobs(exp, { j: { runs: 2, latest_ok: true, last_ok_age_seconds: 100 } }, null)).toEqual([]);
    expect(staleJobs(exp, { j: { runs: 2, latest_ok: false, last_ok_age_seconds: 100 } }, null)).toEqual(["j"]);
    expect(staleJobs(exp, { j: { runs: 2, latest_ok: true, last_ok_age_seconds: 3601 } }, null)).toEqual(["j"]);
    expect(staleJobs(exp, { j: { runs: 2, latest_ok: false, last_ok_age_seconds: null } }, null)).toEqual(["j"]);
  });
  it("no run at all is allowed only while the database server is younger than the limit", () => {
    expect(staleJobs(exp, { j: { runs: 0 } }, 600)).toEqual([]);
    expect(staleJobs(exp, {}, 600)).toEqual([]);
    expect(staleJobs(exp, { j: { runs: 0 } }, 7200)).toEqual(["j"]);
    expect(staleJobs(exp, null, null)).toEqual(["j"]);
  });
});

describe("the jobs check", () => {
  it("expects the database's session job where pg_cron is installed, and passes when it ran", async () => {
    const jobs = jobsRpc({ "expire-old-sessions": fresh });
    const r = await checkReadiness({ rpc: rpc(row(true)), jobsRpc: jobs, jobs: "" });
    expect(jobs.mock.calls[0]![0]).toEqual(DB_SCHEDULED_JOBS.map((j) => j.job));
    expect(r.checks.jobs).toBe("pass");
    expect(r.details.jobsStale).toEqual([]);
    expect(r).toMatchObject({ ok: true, degraded: false });
  });
  it("adds host-scheduled jobs from READINESS_JOBS; an overdue one is degraded, not not-ready", async () => {
    const jobs = jobsRpc({ "expire-old-sessions": fresh, "weekly-report": { runs: 9, latest_ok: true, last_ok_age_seconds: 3 * 3600 } });
    const r = await checkReadiness({ rpc: rpc(row(true)), jobsRpc: jobs, jobs: "weekly-report:2h" });
    expect(jobs.mock.calls[0]![0]).toEqual(["expire-old-sessions", "weekly-report"]);
    expect(r.checks.jobs).toBe("fail");
    expect(r.details.jobsStale).toEqual(["weekly-report"]);
    expect(r).toMatchObject({ ok: true, degraded: true });
  });
  it("without pg_cron and with READINESS_JOBS unset there is nothing to check", async () => {
    const jobs = jobsRpc({});
    const r = await checkReadiness({ rpc: rpc(row(false)), jobsRpc: jobs, jobs: "" });
    expect(jobs).not.toHaveBeenCalled();
    expect(r.checks.jobs).toBe("skipped");
  });
  it("a failing job_freshness call fails the advisory check and is logged without member data", async () => {
    const r = await checkReadiness({ rpc: rpc(row(true)), jobsRpc: jobsRpc(null, { code: "42883", message: "function missing" }), jobs: "" });
    expect(r.checks.jobs).toBe("fail");
    expect(r.ok).toBe(true);
    expect(logError).toHaveBeenCalledWith("readiness.jobs", expect.objectContaining({ code: "42883" }));
  });
});
