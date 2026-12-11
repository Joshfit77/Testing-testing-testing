import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Migration 115 (founder decision COACH-2, 11 December 2026; docs/phase-5/FAILED-REQUEST-PROTECTION.md), the server
 * side: the administrator's "lift one member's pause" form and action on /admin/ai-budget, and the log event for the
 * automatic provider-incident signal (ai.failure_incident_signal, at most once per 15 minutes per server, changing no
 * limit). The database side is in tests/integration/ai-failure-pause-lift.test.ts.
 */
const logs: { error: { scope: string; context: Record<string, unknown> }[]; info: string[] } = { error: [], info: [] };
const MEMBER = "7f1d2c3b-4a5e-4f60-8a7b-9c0d1e2f3a4b";
// The administrator's own session: the lift sets 3 failures aside.
const rpc = vi.fn(async (_name: string, _args: Record<string, unknown>) => ({ data: 3 as unknown, error: null as { message: string } | null }));
// The server's service session: only for the email lookup (admin_find_member_by_email, migration 115), which finds MEMBER.
const serviceRpc = vi.fn(async (_name: string, _args: Record<string, unknown>) => ({ data: MEMBER as unknown, error: null as { message: string } | null }));
// The paged auth admin lookup (sandbox-testers) must not be used for the lift: it stops after a fixed number of pages.
const resolveAccount = vi.fn(async (_value: string): Promise<string | null> => MEMBER);
const requireAdmin = vi.fn(async () => ({ user: { id: "admin" } }));

vi.mock("@/lib/supabase/server", () => ({
  getServiceSupabase: () => ({ rpc: serviceRpc }),
  getServerSupabase: async () => ({ rpc }),
}));
vi.mock("@/server/log", () => ({
  logInfo: (scope: string) => logs.info.push(scope),
  logError: (scope: string, _err: unknown, context: Record<string, unknown> = {}) => logs.error.push({ scope, context }),
}));
vi.mock("@/server/auth", () => ({ requireAdmin }));
vi.mock("@/server/env", () => ({ isServiceRoleConfigured: () => true }));
vi.mock("@/server/services/sandbox-testers", () => ({ resolveAccount }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const { parseFailurePauseLiftInput } = await import("@/lib/domain/ai-budget-settings");
const { noteFailureIncidentSignal, resetFailureIncidentSignal, FAILURE_INCIDENT_SIGNAL_WINDOW_MS } = await import("@/server/services/ai-budget");
const { liftAiFailurePauseAction } = await import("@/server/actions/admin-ai-budget");
const { initialActionState } = await import("@/lib/action-state");

const form = (fields: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return f;
};

beforeEach(() => {
  logs.error.length = 0;
  logs.info.length = 0;
  rpc.mockClear();
  serviceRpc.mockClear();
  resolveAccount.mockClear();
  requireAdmin.mockClear();
  resetFailureIncidentSignal();
});

describe("lift one member's pause: input checks", () => {
  it("needs the member (email or user id), a reason of 5 to 500 characters and a ticked confirmation", () => {
    expect(parseFailurePauseLiftInput({ account: " member@example.com ", reason: " Provider outage this morning ", confirm: "yes" })).toEqual({
      ok: true,
      value: { account: "member@example.com", reason: "Provider outage this morning" },
    });
    expect(parseFailurePauseLiftInput({ account: "7f1d2c3b-4a5e-4f60-8a7b-9c0d1e2f3a4b", reason: "App defect in plan checks", confirm: "yes" }).ok).toBe(true);

    const noReason = parseFailurePauseLiftInput({ account: "member@example.com", reason: "  ok  ", confirm: "yes" });
    expect(noReason.ok).toBe(false);
    if (!noReason.ok) expect(Object.keys(noReason.errors)).toEqual(["reason"]);
    expect(parseFailurePauseLiftInput({ account: "member@example.com", reason: "x".repeat(501), confirm: "yes" }).ok).toBe(false);

    const unticked = parseFailurePauseLiftInput({ account: "member@example.com", reason: "Provider outage", confirm: "" });
    expect(unticked.ok).toBe(false);
    if (!unticked.ok) expect(Object.keys(unticked.errors)).toEqual(["confirm"]);
    expect(parseFailurePauseLiftInput({ account: "member@example.com", reason: "Provider outage" }).ok).toBe(false);

    for (const account of ["", "ab", "two words@example.com", "x".repeat(321), undefined]) {
      expect(parseFailurePauseLiftInput({ account, reason: "Provider outage", confirm: "yes" }).ok).toBe(false);
    }
  });
});

describe("lift one member's pause: the server action", () => {
  it("refuses incomplete input without looking anyone up or changing anything", async () => {
    const res = await liftAiFailurePauseAction(initialActionState, form({ account: "member@example.com", reason: "Provider outage" }));
    expect(res.ok).toBe(false);
    expect(res.fieldErrors?.confirm).toBeTruthy();
    expect(requireAdmin).toHaveBeenCalledTimes(1);
    expect(resolveAccount).not.toHaveBeenCalled();
    expect(serviceRpc).not.toHaveBeenCalled();
    expect(rpc).not.toHaveBeenCalled();
  });

  it("an unknown email address: nothing changed", async () => {
    serviceRpc.mockResolvedValueOnce({ data: null, error: null });
    const res = await liftAiFailurePauseAction(initialActionState, form({ account: "nobody@example.com", reason: "Provider outage", confirm: "yes" }));
    expect(res.ok).toBe(false);
    expect(res.message).toContain("No account");
    expect(serviceRpc).toHaveBeenCalledWith("admin_find_member_by_email", { p_email: "nobody@example.com" });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("an unknown user id: the database refuses it and the form says so", async () => {
    rpc.mockResolvedValueOnce({ data: null, error: { message: "ai_budget_unknown_member" } });
    const res = await liftAiFailurePauseAction(initialActionState, form({ account: "00000000-0000-4000-8000-000000000000", reason: "Provider outage", confirm: "yes" }));
    expect(res.ok).toBe(false);
    expect(res.message).toContain("No account with that email address or user id");
  });

  it("finds an email address in the database, then lifts with the administrator's own session, the id and the reason", async () => {
    const res = await liftAiFailurePauseAction(initialActionState, form({ account: "member@example.com", reason: "  Provider outage this morning ", confirm: "yes" }));
    expect(serviceRpc.mock.calls).toEqual([["admin_find_member_by_email", { p_email: "member@example.com" }]]);
    // The change itself only through the administrator's session (checked again by is_admin() in the database).
    expect(rpc.mock.calls).toEqual([["admin_lift_ai_failure_pause", { p_user: MEMBER, p_reason: "Provider outage this morning" }]]);
    // Not the paged auth admin lookup, which stops after a fixed number of pages (review finding R2C2-2).
    expect(resolveAccount).not.toHaveBeenCalled();
    expect(res.ok).toBe(true);
    expect(res.message).toContain("3 earlier failed requests no longer count");
  });

  it("a user id goes straight to the lift, with no lookup", async () => {
    const res = await liftAiFailurePauseAction(initialActionState, form({ account: MEMBER, reason: "Provider outage", confirm: "yes" }));
    expect(serviceRpc).not.toHaveBeenCalled();
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith("admin_lift_ai_failure_pause", { p_user: MEMBER, p_reason: "Provider outage" });
    expect(res.ok).toBe(true);
  });

  it("a failed lookup changes nothing", async () => {
    serviceRpc.mockResolvedValueOnce({ data: null, error: { message: "connection reset" } });
    const res = await liftAiFailurePauseAction(initialActionState, form({ account: "member@example.com", reason: "Provider outage", confirm: "yes" }));
    expect(res.ok).toBe(false);
    expect(res.message).toBe("The account could not be looked up. Nothing was changed.");
    expect(rpc).not.toHaveBeenCalled();
    expect(logs.error.map((e) => e.scope)).toContain("admin.ai_failure_pause_lookup");
  });

  it("a non-administrator is stopped before any lookup", async () => {
    requireAdmin.mockRejectedValueOnce(new Error("NEXT_REDIRECT"));
    await expect(liftAiFailurePauseAction(initialActionState, form({ account: "member@example.com", reason: "Provider outage", confirm: "yes" }))).rejects.toThrow("NEXT_REDIRECT");
    expect(serviceRpc).not.toHaveBeenCalled();
    expect(rpc).not.toHaveBeenCalled();
  });

  it("says plainly when the database refuses (not an administrator with an authenticator)", async () => {
    rpc.mockResolvedValueOnce({ data: null, error: { message: "ai_budget_not_admin" } });
    const res = await liftAiFailurePauseAction(initialActionState, form({ account: MEMBER, reason: "Provider outage", confirm: "yes" }));
    expect(res.ok).toBe(false);
    expect(res.message).toContain("Only an administrator signed in with their authenticator");
    expect(logs.error.map((e) => e.scope)).toContain("admin.ai_failure_pause_lift");
  });
});

describe("the automatic incident signal is logged for operators, at most once per window", () => {
  it("logs ai.failure_incident_signal once, then not again until 15 minutes have passed", () => {
    const t0 = Date.UTC(2026, 11, 11, 12, 0, 0);
    expect(noteFailureIncidentSignal(t0)).toBe(true);
    expect(noteFailureIncidentSignal(t0 + 1_000)).toBe(false);
    expect(noteFailureIncidentSignal(t0 + FAILURE_INCIDENT_SIGNAL_WINDOW_MS - 1)).toBe(false);
    expect(noteFailureIncidentSignal(t0 + FAILURE_INCIDENT_SIGNAL_WINDOW_MS)).toBe(true);
    const events = logs.error.filter((e) => e.scope === "ai.failure_incident_signal");
    expect(events).toHaveLength(2);
    // Totals only, and it says it changes no limit.
    expect(events[0]!.context).toEqual({ window_minutes: 15, changes_limits: false });
    expect(FAILURE_INCIDENT_SIGNAL_WINDOW_MS).toBe(15 * 60_000);
  });

  it("the coach's give-back path logs it when release_ai_usage reports the signal, and nothing else depends on it", () => {
    const src = readFileSync("src/server/services/ai-coach.ts", "utf8");
    const release = src.slice(src.indexOf("async function releaseUsage("), src.indexOf("const CLAIM_STALE_SECONDS"));
    expect(release).toMatch(/r\.outcome === "incident_signal"\)\) noteFailureIncidentSignal\(\)/);
    // The outcome is still read only from 'given_back' / 'counted' rows.
    expect(release).toContain('r.outcome === "given_back" || r.outcome === "counted"');
  });

  it("the coach's claim path logs it too when giving a dead earlier attempt back reports the signal (review finding R2C2-1)", () => {
    const src = readFileSync("src/server/services/ai-coach.ts", "utf8");
    const claim = src.slice(src.indexOf("async function claimRequestId("), src.indexOf("export async function forgetRequestId("));
    expect(claim).toMatch(/r\.outcome === "incident_signal"\)\) noteFailureIncidentSignal\(\)/);
    // The claim's own outcome is still read only from the 'in_progress' row.
    expect(claim).toContain('rows.some((r) => r.outcome === "in_progress") ? "in_progress" : "claimed"');
  });
});

describe("the admin page's lift form", () => {
  it("sits next to the incident section and requires a reason and a ticked confirmation, like the incident form", () => {
    const page = readFileSync("src/app/(app)/admin/ai-budget/page.tsx", "utf8");
    const incident = page.indexOf('data-testid="ai-failure-incident"');
    const lift = page.indexOf('data-testid="ai-failure-pause-lift"');
    const next = page.indexOf('data-testid="ai-budget-now"');
    expect(incident).toBeGreaterThan(0);
    expect(lift).toBeGreaterThan(incident);
    expect(next).toBeGreaterThan(lift);
    const section = page.slice(lift, next);
    expect(section).toContain("action={liftAiFailurePauseAction}");
    expect(section).toMatch(/name="reason" required minLength=\{5\} maxLength=\{500\}/);
    expect(section).toMatch(/type="checkbox" name="confirm" value="yes" required/);
    expect(section).toMatch(/name="account" required/);
  });
});
