import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { anonClient, createTestUser, deleteTestUser, serviceClient, stackAvailable, type TestUser } from "./helpers";
import { GET } from "@/app/api/health/ready/route";
import { checkReadiness, CRON_JOB, resetReadinessCache, SCHEMA_MARKERS } from "@/server/services/readiness";

/**
 * readiness_check (migration 116) against the real local database, and the readiness route on top of it (E-09a).
 * Feature flags are shared with other tests, so they are read here and never changed.
 */
const available = await stackAvailable();

describe.skipIf(!available)("readiness against the local database", () => {
  const svc = serviceClient();
  let member: TestUser;

  beforeAll(async () => {
    member = await createTestUser("readiness-member");
  });
  afterAll(async () => deleteTestUser(member));

  const memberAiFlagsOff = async () => {
    const { data, error } = await svc.from("feature_flags").select("key, enabled").in("key", ["ai_coach_public", "biblical_ai"]);
    expect(error).toBeNull();
    return !(data ?? []).some((f) => f.enabled === true);
  };

  it("the database, the schema markers and the scheduled job pass on an up-to-date database", async () => {
    const r = await checkReadiness({ memberAi: "any" });
    expect(r.checks.database).toBe("pass");
    expect(r.checks.schema).toBe("pass");
    expect(r.details).toMatchObject({ missingFunctions: 0, missingColumns: 0 });
    // pg_cron is installed in the local stack (migration 053 schedules the job). The job check is advisory: whatever it
    // says, ok depends only on the database, schema and AI-switch checks, and degraded says whether the job check failed.
    expect(["pass", "fail", "skipped"]).toContain(r.checks.scheduled_job);
    if (r.details.cronAvailable) {
      expect(r.details).toMatchObject({ cronPresent: true, cronActive: true });
      expect(r.details.cronServerUptimeSeconds).toBeGreaterThanOrEqual(0);
    }
    expect(r.degraded).toBe(r.checks.scheduled_job === "fail");
    expect(r.ok).toBe(true);
    expect(r.durationMs).toBeLessThan(2_500);
  });

  it("the AI switches check matches the stored member-facing flags", async () => {
    const off = await memberAiFlagsOff();
    expect((await checkReadiness({ memberAi: "off" })).checks.ai_switches).toBe(off ? "pass" : "fail");
    if (off) expect((await checkReadiness({ memberAi: "on" })).checks.ai_switches).toBe("fail");
  });

  it("reports missing markers and a missing job by count, without naming anything", async () => {
    const { data, error } = await svc.rpc("readiness_check", {
      p_functions: [...SCHEMA_MARKERS.functions, "public.readiness_marker_that_does_not_exist(integer)"],
      p_columns: [...SCHEMA_MARKERS.columns, "profiles.readiness_column_that_does_not_exist", "no_such_table.id"],
      p_cron_job: "readiness-job-that-does-not-exist",
      p_flags: ["ai_coach_public"],
    });
    expect(error).toBeNull();
    expect(Object.keys(data).sort()).toEqual(["cron", "database", "flags", "latest_recorded_migration", "missing_columns", "missing_functions"]);
    expect(data).toMatchObject({ database: true, missing_functions: 1, missing_columns: 2 });
    if (data.cron.available) expect(data.cron).toEqual({ available: true, present: false });
    expect(Object.keys(data.flags).every((k: string) => k === "ai_coach_public")).toBe(true);
  });

  it("reads the real job's state as counts and ages only", async () => {
    const { data, error } = await svc.rpc("readiness_check", { p_functions: [], p_columns: [], p_cron_job: CRON_JOB, p_flags: [] });
    expect(error).toBeNull();
    if (!data.cron.available) return;
    expect(Object.keys(data.cron).sort()).toEqual(["active", "available", "last_run_age_seconds", "last_status", "present", "server_uptime_seconds"]);
    if (data.cron.last_run_age_seconds !== null) expect(data.cron.last_run_age_seconds).toBeGreaterThanOrEqual(0);
    // The grace period for a job with no recorded run is measured from the database server's start.
    expect(Number.isInteger(data.cron.server_uptime_seconds)).toBe(true);
    expect(data.cron.server_uptime_seconds).toBeGreaterThanOrEqual(0);
  });

  it("refuses oversized marker lists", async () => {
    const many = Array.from({ length: 51 }, (_, i) => `public.f${i}()`);
    const { error } = await svc.rpc("readiness_check", { p_functions: many, p_columns: [], p_cron_job: null, p_flags: [] });
    expect(error?.code).toBe("22023");
  });

  it("members and visitors cannot call it", async () => {
    for (const client of [member.client, anonClient()]) {
      const { error } = await client.rpc("readiness_check", { p_functions: [], p_columns: [], p_cron_job: CRON_JOB, p_flags: [] });
      expect(error?.code).toBe("42501");
    }
  });

  it("the route answers 200 { ok: true, commit } with no-store against this database", async () => {
    resetReadinessCache();
    const prev = process.env.READINESS_MEMBER_AI;
    process.env.READINESS_MEMBER_AI = "any";
    try {
      const res = await GET(new Request("http://localhost/api/health/ready") as unknown as Parameters<typeof GET>[0]);
      expect(res.status).toBe(200);
      expect(res.headers.get("Cache-Control")).toBe("no-store");
      const body = await res.json();
      expect(Object.keys(body).sort()).toEqual(["commit", "ok"]);
      expect(body.ok).toBe(true);
    } finally {
      if (prev === undefined) delete process.env.READINESS_MEMBER_AI;
      else process.env.READINESS_MEMBER_AI = prev;
      resetReadinessCache();
    }
  });
});
