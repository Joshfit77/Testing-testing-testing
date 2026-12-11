import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The readiness check behind GET /api/health/ready (E-09a): each check passing and failing, the database timeout, the
 * token gate, and that neither the public nor the detailed answer carries an error message, a stack or member data.
 * The database is mocked here; tests/integration/readiness.test.ts runs the real function (migration 116).
 */
const state = { configured: true, rateOk: true, rpc: vi.fn(), jobs: vi.fn() };
const logError = vi.fn();

vi.mock("@/server/env", () => ({ isServiceRoleConfigured: () => state.configured, serverEnv: {} }));
vi.mock("@/server/log", () => ({ logError: (...a: unknown[]) => logError(...a), logInfo: vi.fn() }));
vi.mock("@/server/rate-limit", () => ({
  rateLimit: vi.fn(async () => ({ ok: state.rateOk, retryAfterSeconds: 0 })),
  hashKey: (v: string) => `h-${v}`,
  clientIpFrom: () => "203.0.113.9",
}));
vi.mock("@/lib/supabase/server", () => ({
  getServiceSupabase: () => ({
    rpc: (name: string, args: unknown) => ({ abortSignal: (signal: AbortSignal) => (name === "job_freshness" ? state.jobs : state.rpc)(name, args, signal) }),
  }),
}));

import { GET } from "@/app/api/health/ready/route";
import { rateLimit } from "@/server/rate-limit";
import {
  checkReadiness,
  CRON_MAX_AGE_SECONDS,
  evaluateRow,
  getReadiness,
  memberAiExpectation,
  PUBLIC_CACHE_MS,
  READINESS_TOKEN_HEADER,
  readinessBody,
  readinessDetailsAllowed,
  resetReadinessCache,
  SCHEMA_MARKERS,
  type ReadinessRow,
} from "@/server/services/readiness";

const TOKEN = "readiness-token-for-unit-tests-0123";

const healthy = (): ReadinessRow => ({
  database: true,
  missing_functions: 0,
  missing_columns: 0,
  latest_recorded_migration: "20261212000116",
  cron: { available: true, present: true, active: true, last_status: "succeeded", last_run_age_seconds: 120 },
  flags: { ai_coach: true, ai_coach_public: false, biblical_ai: false },
});

const request = (headers: Record<string, string> = {}) => new Request("http://localhost/api/health/ready", { headers }) as unknown as Parameters<typeof GET>[0];

beforeEach(() => {
  state.configured = true;
  state.rateOk = true;
  state.rpc = vi.fn(async () => ({ data: healthy(), error: null }));
  state.jobs = vi.fn(async () => ({ data: { "expire-old-sessions": { runs: 3, latest_ok: true, last_ok_age_seconds: 3600 } }, error: null }));
  logError.mockReset();
  vi.mocked(rateLimit).mockClear();
  resetReadinessCache();
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe("readiness checks", () => {
  it("passes every check on a healthy database, asking only for markers, the job and the AI switches", async () => {
    const r = await checkReadiness();
    expect(r.ok).toBe(true);
    expect(r.checks).toEqual({ database: "pass", schema: "pass", scheduled_job: "pass", jobs: "pass", ai_switches: "pass" });
    const [name, args] = state.rpc.mock.calls[0]!;
    expect(name).toBe("readiness_check");
    expect(args).toEqual({
      p_functions: [...SCHEMA_MARKERS.functions],
      p_columns: [...SCHEMA_MARKERS.columns],
      p_cron_job: "faith-journeys-settle",
      p_flags: ["ai_coach_public", "biblical_ai", "ai_coach"],
    });
  });

  it("the database not answering fails, and logs without putting the message in the result", async () => {
    state.rpc = vi.fn(async () => ({ data: null, error: { code: "08006", message: "connection to 10.0.0.5 failed for user postgres" } }));
    const r = await checkReadiness();
    expect(r.ok).toBe(false);
    expect(r.checks.database).toBe("fail");
    expect(r.checks.schema).toBe("skipped");
    expect(JSON.stringify(r)).not.toMatch(/10\.0\.0\.5|connection|postgres/);
    expect(logError).toHaveBeenCalledWith("readiness.check", expect.anything());
  });

  it("an exception from the client fails the database check", async () => {
    state.rpc = vi.fn(async () => {
      throw new Error("fetch failed: secret-host.internal");
    });
    const r = await checkReadiness();
    expect(r.checks.database).toBe("fail");
    expect(JSON.stringify(r)).not.toContain("secret-host");
  });

  it("without the service-role key the database check fails without calling anything", async () => {
    state.configured = false;
    const r = await checkReadiness();
    expect(r.ok).toBe(false);
    expect(r.checks.database).toBe("fail");
    expect(r.details.serviceRoleConfigured).toBe(false);
    expect(state.rpc).not.toHaveBeenCalled();
  });

  it("a slow database times out within the limit and the request is aborted", async () => {
    let aborted = false;
    state.rpc = vi.fn(
      (_n: string, _a: unknown, signal: AbortSignal) =>
        new Promise(() => {
          signal.addEventListener("abort", () => (aborted = true));
        }),
    );
    const started = Date.now();
    const r = await checkReadiness({ timeoutMs: 50 });
    expect(Date.now() - started).toBeLessThan(2_000);
    expect(r.ok).toBe(false);
    expect(r.checks.database).toBe("timeout");
    expect(aborted).toBe(true);
  });

  it("a missing readiness function means the schema is behind the code (the database itself answered)", async () => {
    state.rpc = vi.fn(async () => ({ data: null, error: { code: "PGRST202", message: "Could not find the function public.readiness_check" } }));
    const r = await checkReadiness();
    expect(r.checks).toMatchObject({ database: "pass", schema: "fail" });
    expect(r.ok).toBe(false);
  });

  it("missing schema markers fail the schema check", () => {
    expect(evaluateRow({ ...healthy(), missing_functions: 1 }, "off").checks.schema).toBe("fail");
    expect(evaluateRow({ ...healthy(), missing_columns: 2 }, "off").checks.schema).toBe("fail");
    expect(evaluateRow({ ...healthy(), missing_columns: undefined }, "off").checks.schema).toBe("fail");
  });

  it("the scheduled job: absent, inactive, failed or stale fails; no pg_cron is skipped; no run yet passes only after a fresh start", () => {
    const cron = (c: ReadinessRow["cron"]) => evaluateRow({ ...healthy(), cron: c }, "off").checks.scheduled_job;
    expect(cron({ available: true, present: false })).toBe("fail");
    expect(cron({ available: true, present: true, active: false, last_status: "succeeded", last_run_age_seconds: 60 })).toBe("fail");
    expect(cron({ available: true, present: true, active: true, last_status: "failed", last_run_age_seconds: 60 })).toBe("fail");
    expect(cron({ available: true, present: true, active: true, last_status: "succeeded", last_run_age_seconds: CRON_MAX_AGE_SECONDS + 1 })).toBe("fail");
    expect(cron({ available: true, present: true, active: true, last_status: "succeeded", last_run_age_seconds: CRON_MAX_AGE_SECONDS })).toBe("pass");
    const neverRan = { available: true, present: true, active: true, last_status: null, last_run_age_seconds: null };
    expect(cron({ ...neverRan, server_uptime_seconds: 600 })).toBe("pass");
    expect(cron({ ...neverRan, server_uptime_seconds: CRON_MAX_AGE_SECONDS })).toBe("pass");
    // A job pg_cron never runs (scheduled from another database, run logging off) must not stay green forever.
    expect(cron({ ...neverRan, server_uptime_seconds: CRON_MAX_AGE_SECONDS + 1 })).toBe("fail");
    expect(cron({ ...neverRan, server_uptime_seconds: 86_400 })).toBe("fail");
    expect(cron(neverRan)).toBe("fail");
    expect(evaluateRow({ ...healthy(), cron: { ...neverRan, server_uptime_seconds: 86_400 } }, "off").details.cronServerUptimeSeconds).toBe(86_400);
    expect(cron({ available: false })).toBe("skipped");
  });

  it("a failing scheduled job is advisory: still ready, marked degraded and logged as readiness.degraded, not not_ready", async () => {
    for (const c of [
      { available: true, present: true, active: true, last_status: "failed", last_run_age_seconds: 60 },
      { available: true, present: true, active: true, last_status: "succeeded", last_run_age_seconds: CRON_MAX_AGE_SECONDS + 60 },
      { available: true, present: false },
    ]) {
      resetReadinessCache();
      logError.mockReset();
      state.rpc = vi.fn(async () => ({ data: { ...healthy(), cron: c }, error: null }));
      const r = await getReadiness();
      expect(r.checks.scheduled_job).toBe("fail");
      expect(r.ok).toBe(true);
      expect(r.degraded).toBe(true);
      expect(logError).toHaveBeenCalledWith("readiness.degraded", expect.anything(), expect.objectContaining({ scheduled_job: "fail" }));
      expect(logError).not.toHaveBeenCalledWith("readiness.not_ready", expect.anything(), expect.anything());
    }
    resetReadinessCache();
    const res = await GET(request());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(Object.keys(body).sort()).toEqual(["commit", "ok"]);
    expect(body.ok).toBe(true);
  });

  it("a healthy result is neither degraded nor logged; a blocking failure is not ready and not degraded", async () => {
    const r = await getReadiness();
    expect(r).toMatchObject({ ok: true, degraded: false });
    expect(logError).not.toHaveBeenCalled();
    resetReadinessCache();
    state.rpc = vi.fn(async () => ({ data: { ...healthy(), missing_functions: 1, cron: { available: true, present: false } }, error: null }));
    const bad = await getReadiness();
    expect(bad).toMatchObject({ ok: false, degraded: false });
    expect(logError).toHaveBeenCalledWith("readiness.not_ready", expect.anything(), expect.objectContaining({ schema: "fail", scheduled_job: "fail" }));
  });

  it("a skipped job check does not make the deployment unready", async () => {
    state.rpc = vi.fn(async () => ({ data: { ...healthy(), cron: { available: false } }, error: null }));
    const r = await checkReadiness();
    expect(r.checks.scheduled_job).toBe("skipped");
    expect(r.ok).toBe(true);
  });

  it("AI switches: off by default (member-facing switches off or absent); on and any when the deployment says so", async () => {
    const ai = (flags: Record<string, boolean>, expected: "off" | "on" | "any") => evaluateRow({ ...healthy(), flags }, expected).checks.ai_switches;
    expect(ai({}, "off")).toBe("pass");
    expect(ai({ ai_coach_public: true }, "off")).toBe("fail");
    expect(ai({ biblical_ai: true }, "off")).toBe("fail");
    expect(ai({ ai_coach_public: true, biblical_ai: true }, "on")).toBe("pass");
    expect(ai({ ai_coach_public: true, biblical_ai: true, ai_coach: false }, "on")).toBe("fail");
    expect(ai({ ai_coach_public: true }, "on")).toBe("fail");
    expect(ai({ ai_coach_public: true }, "any")).toBe("skipped");

    expect(memberAiExpectation(undefined)).toBe("off");
    expect(memberAiExpectation(" ON ")).toBe("on");
    expect(memberAiExpectation("any")).toBe("any");
    expect(memberAiExpectation("yes please")).toBe("off");

    state.rpc = vi.fn(async () => ({ data: { ...healthy(), flags: { ai_coach_public: true } }, error: null }));
    expect((await checkReadiness()).checks.ai_switches).toBe("fail");
    vi.stubEnv("READINESS_MEMBER_AI", "any");
    expect((await checkReadiness()).ok).toBe(true);
  });
});

describe("token gate", () => {
  it("allows details only for the exact token, and never when the token is unset or short", () => {
    expect(readinessDetailsAllowed(TOKEN, TOKEN)).toBe(true);
    expect(readinessDetailsAllowed(`${TOKEN}x`, TOKEN)).toBe(false);
    expect(readinessDetailsAllowed(TOKEN.slice(0, -1), TOKEN)).toBe(false);
    expect(readinessDetailsAllowed(null, TOKEN)).toBe(false);
    expect(readinessDetailsAllowed("", "")).toBe(false);
    expect(readinessDetailsAllowed(undefined, undefined)).toBe(false);
    expect(readinessDetailsAllowed("short", "short")).toBe(false);
  });

  it("the public body is { ok, commit } and nothing else", async () => {
    const r = await checkReadiness();
    expect(readinessBody(r, false, "abc")).toEqual({ ok: true, commit: "abc" });
  });
});

describe("GET /api/health/ready", () => {
  it("answers 200 { ok: true, commit } with no-store, and nothing more without a token", async () => {
    vi.stubEnv("VERCEL_GIT_COMMIT_SHA", "abc1234");
    const res = await GET(request());
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(await res.json()).toEqual({ ok: true, commit: "abc1234" });
  });

  it("answers 503 { ok: false } when not ready, with no reason given", async () => {
    vi.stubEnv("VERCEL_GIT_COMMIT_SHA", "");
    vi.stubEnv("NGF_BUILD_SHA", "");
    state.rpc = vi.fn(async () => ({ data: null, error: { code: "57P01", message: "terminating connection due to administrator command" } }));
    const res = await GET(request());
    expect(res.status).toBe(503);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    const text = await res.text();
    expect(JSON.parse(text)).toEqual({ ok: false, commit: "" });
    expect(text).not.toMatch(/terminating|administrator|database|schema|stack/i);
    expect(logError).toHaveBeenCalledWith("readiness.not_ready", expect.anything(), expect.objectContaining({ database: "fail" }));
  });

  it("returns per-check details only for the right token", async () => {
    vi.stubEnv("READINESS_TOKEN", TOKEN);
    const right = await (await GET(request({ [READINESS_TOKEN_HEADER]: TOKEN }))).json();
    expect(right.checks).toEqual({ database: "pass", schema: "pass", scheduled_job: "pass", jobs: "pass", ai_switches: "pass" });
    expect(right.details).toMatchObject({ missingFunctions: 0, missingColumns: 0, cronLastRunAgeSeconds: 120, memberAiExpected: "off" });

    const wrong = await (await GET(request({ [READINESS_TOKEN_HEADER]: `${TOKEN}-wrong` }))).json();
    expect(Object.keys(wrong).sort()).toEqual(["commit", "ok"]);
  });

  it("never returns details when READINESS_TOKEN is unset, even for an empty or guessed header", async () => {
    vi.stubEnv("READINESS_TOKEN", "");
    for (const h of ["", "undefined", "null", TOKEN]) {
      const body = await (await GET(request(h ? { [READINESS_TOKEN_HEADER]: h } : {}))).json();
      expect(Object.keys(body).sort()).toEqual(["commit", "ok"]);
    }
  });

  it("with no token configured, a token header causes no limiter write and no fresh check", async () => {
    for (const configured of ["", "too-short"]) {
      vi.stubEnv("READINESS_TOKEN", configured);
      resetReadinessCache();
      state.rpc.mockClear();
      for (let i = 0; i < 3; i += 1) await GET(request({ [READINESS_TOKEN_HEADER]: `guess-${i}-0123456789abcdef` }));
      expect(rateLimit).not.toHaveBeenCalled();
      expect(state.rpc).toHaveBeenCalledTimes(1);
    }
    vi.stubEnv("READINESS_TOKEN", TOKEN);
    await GET(request({ [READINESS_TOKEN_HEADER]: "a-wrong-token-0123456789" }));
    expect(rateLimit).toHaveBeenCalledTimes(1);
  });

  it("a rate-limited token request gets the public answer", async () => {
    vi.stubEnv("READINESS_TOKEN", TOKEN);
    state.rateOk = false;
    const body = await (await GET(request({ [READINESS_TOKEN_HEADER]: TOKEN }))).json();
    expect(Object.keys(body).sort()).toEqual(["commit", "ok"]);
  });

  it("the detailed answer holds statuses and counts only: no error text, no member data", async () => {
    vi.stubEnv("READINESS_TOKEN", TOKEN);
    state.rpc = vi.fn(async () => ({ data: null, error: { code: "XX000", message: "relation profiles: user 5f0c… email a@b.example" } }));
    const text = await (await GET(request({ [READINESS_TOKEN_HEADER]: TOKEN }))).text();
    expect(text).not.toMatch(/relation|profiles|email|@|5f0c/);
    expect(JSON.parse(text).checks.database).toBe("fail");
  });

  it("public answers reuse a result for up to 10 seconds; token requests check afresh", async () => {
    vi.stubEnv("READINESS_TOKEN", TOKEN);
    await GET(request());
    await GET(request());
    await GET(request());
    expect(state.rpc).toHaveBeenCalledTimes(1);
    await GET(request({ [READINESS_TOKEN_HEADER]: TOKEN }));
    expect(state.rpc).toHaveBeenCalledTimes(2);

    let t = 1_000_000;
    resetReadinessCache();
    await getReadiness({ now: () => t });
    t += 9_999;
    await getReadiness({ now: () => t });
    expect(state.rpc).toHaveBeenCalledTimes(3);
    t += 2;
    await getReadiness({ now: () => t });
    expect(state.rpc).toHaveBeenCalledTimes(4);
  });

  it("public requests that arrive while a check is running share it; a later one after expiry runs a new check", async () => {
    let release!: () => void;
    state.rpc = vi.fn(
      () =>
        new Promise((resolve) => {
          release = () => resolve({ data: healthy(), error: null });
        }),
    );
    const t = 1_000_000;
    const burst = Array.from({ length: 5 }, () => getReadiness({ now: () => t }));
    await Promise.resolve();
    expect(state.rpc).toHaveBeenCalledTimes(1);
    release();
    const results = await Promise.all(burst);
    expect(results.every((r) => r === results[0] && r.ok)).toBe(true);
    expect(state.rpc).toHaveBeenCalledTimes(1);

    state.rpc = vi.fn(async () => ({ data: healthy(), error: null }));
    await getReadiness({ now: () => t + PUBLIC_CACHE_MS });
    expect(state.rpc).toHaveBeenCalledTimes(1);
  });

  it("a fresh (token) check does not join a public check in progress", async () => {
    let release!: () => void;
    state.rpc = vi.fn(
      () =>
        new Promise((resolve) => {
          release = () => resolve({ data: healthy(), error: null });
        }),
    );
    const publicCheck = getReadiness();
    await Promise.resolve();
    const firstRelease = release;
    const fresh = getReadiness({ fresh: true });
    await Promise.resolve();
    expect(state.rpc).toHaveBeenCalledTimes(2);
    firstRelease();
    release();
    await Promise.all([publicCheck, fresh]);
  });
});

describe("/api/health stays the liveness check", () => {
  it("is unchanged by the readiness route", async () => {
    const { GET: health } = await import("@/app/api/health/route");
    vi.stubEnv("VERCEL_GIT_COMMIT_SHA", "abc1234");
    expect(await health().json()).toEqual({ data: { app: "narrow-gate-fitness", commit: "abc1234" } });
    expect(state.rpc).not.toHaveBeenCalled();
  });
});
