import { describe, expect, it } from "vitest";
import { anonClient, createTestUser, deleteTestUser, serviceClient, stackAvailable } from "./helpers";

/**
 * E-06 (migration 118): the database runs the session-expiry job itself and records every run; the run records and the
 * functions behind them are service-role only. tests/unit/readiness-jobs.test.ts covers how readiness reads them.
 */
const available = await stackAvailable();

describe.skipIf(!available)("scheduled jobs (migration 118)", () => {
  const svc = serviceClient();

  it("the session job runs through the service role and records its run, which job_freshness then reports", async () => {
    const { data: ended, error } = await svc.rpc("run_expire_old_sessions", { p_max_age_days: 30 });
    expect(error).toBeNull();
    expect(typeof ended).toBe("number");
    const { data: fresh } = await svc.rpc("job_freshness", { p_jobs: ["expire-old-sessions", "never-ran"] });
    expect(fresh["expire-old-sessions"]).toMatchObject({ latest_ok: true });
    expect(Number(fresh["expire-old-sessions"].runs)).toBeGreaterThan(0);
    expect(Number(fresh["expire-old-sessions"].last_ok_age_seconds)).toBeLessThan(60);
    expect(fresh["never-ran"]).toMatchObject({ runs: 0, latest_ok: null, last_ok_age_seconds: null });
  });

  it("a failed run is recorded as failed (here: an out-of-range age the job refuses)", async () => {
    const { data } = await svc.rpc("run_expire_old_sessions", { p_max_age_days: 0 });
    expect(data).toBeNull();
    const { data: fresh } = await svc.rpc("job_freshness", { p_jobs: ["expire-old-sessions"] });
    expect(fresh["expire-old-sessions"].latest_ok).toBe(false);
    // Put a good run back so later readiness checks on this database see the job healthy.
    await svc.rpc("run_expire_old_sessions", { p_max_age_days: 30 });
  });

  it("record_job_run refuses a malformed job name", async () => {
    const { error } = await svc.rpc("record_job_run", { p_job: "Bad Name; drop", p_ok: true, p_detail: {} });
    expect(error?.code).toBe("23514");
  });

  it("members and visitors can neither read the run records nor call the job functions", async () => {
    const member = await createTestUser("jobs-member");
    try {
      for (const db of [anonClient(), member.client]) {
        expect((await db.from("job_runs").select("id").limit(1)).error?.code).toBe("42501");
        expect((await db.rpc("run_expire_old_sessions", { p_max_age_days: 1 })).error?.code).toBe("42501");
        expect((await db.rpc("record_job_run", { p_job: "weekly-report", p_ok: true, p_detail: {} })).error?.code).toBe("42501");
        expect((await db.rpc("job_freshness", { p_jobs: ["expire-old-sessions"] })).error?.code).toBe("42501");
      }
    } finally {
      await deleteTestUser(member);
    }
  });
});
