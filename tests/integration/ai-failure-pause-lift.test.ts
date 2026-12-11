import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { anonClient, createTestUser, deleteTestUser, makeAdmin, serviceClient, snapshotAiBudgets, stackAvailable, type TestUser } from "./helpers";

/**
 * Founder decision COACH-2, 11 December 2026: "count estimated provider costs from timed-out requests toward the
 * internal $1.00 daily safety limit, but do not deduct those failed requests from a legitimate member's paid
 * allowance. Ensure provider outages do not unfairly lock members out of the service."
 *
 *  1. A time-out is never deducted from the member's monthly allowance (requests or money), even after the day's 10
 *     free member-class failures are used and outside any incident; its estimated cost counts toward the $1.00-a-day
 *     slow-down bound and the app-wide spend (migration 114's behaviour, documented here).
 *  2. Migration 115: an administrator (role admin, authenticator verified: aal2) can lift one member's pause:
 *     admin_lift_ai_failure_pause sets that member's system-class failures aside for the slow-down, writes the admin
 *     audit log in the same transaction, and leaves the hourly bound in force for failures after the lift. Members,
 *     password-only admins and visitors cannot use it. Nothing automatic lifts a pause.
 *  3. Migration 115: release_ai_usage reports the automatic incident signal ('incident_signal' row) so the server can
 *     log it; the signal still changes no limit.
 *
 * The metering functions are called directly, as the server calls them; no provider is involved.
 */
const available = await stackAvailable();

type Row = { outcome: string; period: string | null };

describe.skipIf(!available)("failed AI requests: time-outs, lifting a member's pause, the incident signal (COACH-2, migration 115)", () => {
  const svc = serviceClient();
  let member: TestUser;
  let bystander: TestUser;
  let admin: TestUser;
  let passwordOnlyAdmin: TestUser;
  const others: TestUser[] = [];
  let restoreBudgets: () => Promise<void>;
  let settingsBefore: Record<string, unknown> | null = null;

  const reserve = (userId: string, opts: { kind?: string; chatLimit?: number; memberBudget?: number } = {}) =>
    svc.rpc("reserve_ai_usage", {
      p_user_id: userId,
      p_kind: opts.kind ?? "food_explain",
      p_tier: "fast",
      p_chat_limit: opts.chatLimit ?? 150,
      p_plan_limit: 4,
      p_smart_limit: 10,
      p_per_minute: 1_000,
      p_estimate_micros: 2_000,
      p_user_budget_micros: opts.memberBudget ?? 1_400_000,
      p_global_budget_micros: 1_000_000_000,
      p_max_inflight_user: 2,
      p_max_inflight_global: 1_000,
      p_inflight_seconds: 360,
      p_fast_estimate_micros: 3_400,
      p_global_daily_budget_micros: 1_000_000_000,
      p_route_reason: "feature",
    });
  const usageId = (r: { data: unknown; error: unknown }) => {
    expect(r.error).toBeNull();
    return String((r.data as { usage_id: string }[] | null)?.[0]?.usage_id);
  };
  const releaseRows = async (id: string, charge: number, kind: string | null) => {
    const r = await svc.rpc("release_ai_usage", { p_usage_id: id, p_charge_micros: charge, p_failure_kind: kind });
    expect(r.error).toBeNull();
    return (r.data as Row[] | null) ?? [];
  };
  const outcomeOf = (rows: Row[]) => rows.find((o) => o.outcome === "given_back" || o.outcome === "counted")?.outcome ?? "none";
  const fail = async (kind: string, charge = 1_000, userId = member.id, feature = "food_explain") => outcomeOf(await releaseRows(usageId(await reserve(userId, { kind: feature })), charge, kind));
  const usageRows = async (userId = member.id) => (await svc.from("ai_usage_events").select("id, cost_micros, finalized_at, failure_kind").eq("user_id", userId)).data ?? [];
  const returned = async (userId = member.id) => (await svc.from("ai_returned_requests").select("failure_kind, failure_class, charge_micros, pause_lifted").eq("user_id", userId)).data ?? [];
  const clear = async (userId = member.id) => {
    await svc.from("ai_usage_events").delete().eq("user_id", userId);
    await svc.from("ai_returned_requests").delete().eq("user_id", userId);
  };
  const setIncidentUntil = async (until: string | null) => {
    await svc.from("ai_budget_settings").upsert({ id: true, failure_incident_until: until });
  };
  const incident = async () => (await svc.rpc("ai_failure_incident")).data as string | null;
  const lift = (client: TestUser["client"], userId: string, reason = "Provider outage this morning, checked") => client.rpc("admin_lift_ai_failure_pause", { p_user: userId, p_reason: reason });
  const today = () => new Date().toISOString().slice(0, 10);
  const month = () => `${new Date().toISOString().slice(0, 7)}-01`;
  const appSpend = async () => {
    const [d, m] = await Promise.all([
      svc.from("ai_budget_days").select("spent_micros").eq("day", today()).maybeSingle(),
      svc.from("ai_budget_months").select("spent_micros").eq("month", month()).maybeSingle(),
    ]);
    return { day: Number(d.data?.spent_micros ?? 0), month: Number(m.data?.spent_micros ?? 0) };
  };

  beforeAll(async () => {
    restoreBudgets = await snapshotAiBudgets();
    settingsBefore = ((await svc.from("ai_budget_settings").select("*").maybeSingle()).data as Record<string, unknown> | null) ?? null;
    member = await createTestUser("pause-lift");
    bystander = await createTestUser("pause-lift-bystander");
    admin = await createTestUser("pause-lift-admin");
    await makeAdmin(admin);
    passwordOnlyAdmin = await createTestUser("pause-lift-admin-aal1");
    expect((await svc.from("profiles").update({ role: "admin" }).eq("id", passwordOnlyAdmin.id)).error).toBeNull();
    for (let i = 0; i < 12; i++) others.push(await createTestUser(`pause-lift-other-${i}`));
  });
  beforeEach(async () => {
    for (const u of [member, bystander, ...others]) await clear(u.id);
    await setIncidentUntil(null);
  });
  afterAll(async () => {
    for (const u of [member, bystander, ...others]) await clear(u.id);
    if (settingsBefore) await svc.from("ai_budget_settings").update({ failure_incident_until: settingsBefore.failure_incident_until ?? null }).eq("id", true);
    else await svc.from("ai_budget_settings").delete().eq("id", true);
    await svc.from("admin_audit_logs").delete().eq("action", "ai_failure_pause.lift").in("actor_id", [admin.id, passwordOnlyAdmin.id]);
    for (const u of [member, bystander, admin, passwordOnlyAdmin, ...others]) await deleteTestUser(u);
    await restoreBudgets();
  });

  // ---------------------------------------------------------------------------------------------- 1. time-outs

  it("a time-out is never deducted from the member's monthly allowance, even past the 10 free failures and outside an incident", async () => {
    expect(await incident()).not.toBe("manual");
    // The day's 10 free member-class failures used, and an 11th counted: this member is past the free ones.
    for (let i = 0; i < 10; i++) expect(await fail("refused", 1_000)).toBe("given_back");
    expect(await fail("refused", 1_000)).toBe("counted");
    expect(await usageRows()).toHaveLength(1);

    // Nine time-outs (under the hourly bound of 10) at $0.10 each: every one given back, none on the allowance.
    for (let i = 0; i < 9; i++) expect(await fail("timeout", 100_000)).toBe("given_back");
    const rows = await usageRows();
    expect(rows).toHaveLength(1);
    expect(rows[0]!.failure_kind).toBe("refused");
    const recorded = (await returned()).filter((r) => r.failure_kind === "timeout");
    expect(recorded).toHaveLength(9);
    expect(recorded.every((r) => r.failure_class === "system" && r.charge_micros === 100_000)).toBe(true);

    // Requests: with 2 a month allowed, one is used (the counted refusal), so one more goes ahead. The time-outs used none.
    const next = await reserve(member.id, { chatLimit: 2, memberBudget: 10_000 });
    expect(next.error).toBeNull();
    // Money: the member has spent the counted refusal's $0.001 plus this hold, not the $0.90 of time-outs (a $0.01
    // budget would be gone otherwise).
    expect((next.data as { user_spent_micros: number }[])[0]!.user_spent_micros).toBe(1_000 + 2_000);
    await releaseRows(usageId(next), 0, null);
    // The counted refusal does use the allowance (sanity check of the limit itself).
    expect((await reserve(member.id, { chatLimit: 1 })).error?.message).toContain("ai_quota");
  });

  it("a time-out's estimated cost counts toward the app-wide spend and the $1.00-a-day bound", async () => {
    const before = await appSpend();
    expect(await fail("timeout", 400_000)).toBe("given_back");
    const after = await appSpend();
    // Other suites may spend at the same time; this one added at least the time-out's estimate, today and this month.
    expect(after.day - before.day).toBeGreaterThanOrEqual(400_000);
    expect(after.month - before.month).toBeGreaterThanOrEqual(400_000);

    expect(await fail("timeout", 400_000)).toBe("given_back");
    // $0.80 in two failures: not yet paused.
    const ok = await reserve(member.id);
    expect(ok.error).toBeNull();
    await releaseRows(usageId(ok), 0, null);
    // A third: $1.20 in three failures (far under the counts of 10 and 30) pauses new requests. Nothing was counted.
    expect(await fail("timeout", 400_000)).toBe("given_back");
    expect((await reserve(member.id)).error?.message).toContain("ai_failures_slow_down");
    expect(await usageRows()).toEqual([]);
  });

  // ------------------------------------------------------------------------------------------------ 2. the lift

  it("only an administrator with an authenticator can lift a pause; members, password-only admins and visitors can't", async () => {
    for (let i = 0; i < 10; i++) await fail("timeout", 1_000);
    expect((await reserve(member.id)).error?.message).toContain("ai_failures_slow_down");

    expect((await lift(member.client, member.id)).error?.message).toContain("ai_budget_not_admin");
    expect((await lift(passwordOnlyAdmin.client, member.id)).error?.message).toContain("ai_budget_not_admin");
    const visitor = await anonClient().rpc("admin_lift_ai_failure_pause", { p_user: member.id, p_reason: "Provider outage this morning" });
    expect(visitor.error).not.toBeNull();
    expect((await svc.rpc("admin_lift_ai_failure_pause", { p_user: member.id, p_reason: "Provider outage this morning" })).error?.message).toContain("ai_budget_not_admin");
    // Input checks in the database too.
    expect((await lift(admin.client, member.id, "  ok ")).error?.message).toContain("ai_budget_reason_required");
    expect((await lift(admin.client, crypto.randomUUID())).error?.message).toContain("ai_budget_unknown_member");

    // Nothing was set aside by any refused call: still paused.
    expect((await returned()).some((r) => r.pause_lifted)).toBe(false);
    expect((await reserve(member.id)).error?.message).toContain("ai_failures_slow_down");
  });

  it("lifting sets the member's failures aside, audited in the same call; the hourly bound applies again to new failures", async () => {
    for (let i = 0; i < 10; i++) expect(await fail("timeout", 1_000)).toBe("given_back");
    for (let i = 0; i < 10; i++) expect(await fail("timeout", 1_000, bystander.id)).toBe("given_back");
    expect((await reserve(member.id)).error?.message).toContain("ai_failures_slow_down");
    const spendBefore = await appSpend();

    const lifted = await lift(admin.client, member.id, "Provider outage this morning, checked");
    expect(lifted.error).toBeNull();
    expect(lifted.data).toBe(10);
    const audit = (await svc.from("admin_audit_logs").select("actor_id, action, entity_type, entity_id, details").eq("action", "ai_failure_pause.lift").eq("entity_id", member.id)).data ?? [];
    expect(audit).toEqual([{ actor_id: admin.id, action: "ai_failure_pause.lift", entity_type: "ai_failure_pause", entity_id: member.id, details: { reason: "Provider outage this morning, checked", failures_set_aside: 10 } }]);

    // The member can use AI again at once; the failures are still recorded (and still in the app's spend, which the
    // lift doesn't touch), only set aside for the slow-down.
    const again = await reserve(member.id);
    expect(again.error).toBeNull();
    await releaseRows(usageId(again), 0, null);
    expect((await returned()).every((r) => r.pause_lifted && r.failure_class === "system")).toBe(true);
    expect((await appSpend()).day).toBeGreaterThanOrEqual(spendBefore.day);
    // Only that member: the bystander stays paused.
    expect((await returned(bystander.id)).some((r) => r.pause_lifted)).toBe(false);
    expect((await reserve(bystander.id)).error?.message).toContain("ai_failures_slow_down");

    // Ten new failures after the lift: paused again by the hourly bound.
    for (let i = 0; i < 9; i++) expect(await fail("timeout", 1_000)).toBe("given_back");
    const ninth = await reserve(member.id);
    expect(ninth.error).toBeNull();
    await releaseRows(usageId(ninth), 0, null);
    expect(await fail("timeout", 1_000)).toBe("given_back");
    expect((await reserve(member.id)).error?.message).toContain("ai_failures_slow_down");
  });

  it("lifting releases a daily pause ($1.00 or 30 in a day) and leaves the member's own failures counted as before", async () => {
    // Ten member-class failures today (the free ones): a lift doesn't touch them.
    for (let i = 0; i < 10; i++) expect(await fail("cancelled", 1_000)).toBe("given_back");
    // Thirty of the system's failures earlier today (none in the last hour), $1.50 in all: paused by both daily bounds.
    const earlier = new Date(Date.now() - 2 * 3_600_000).toISOString();
    const rows = Array.from({ length: 30 }, () => ({ user_id: member.id, kind: "chat", charge_micros: 50_000, failure_kind: "timeout", created_at: earlier }));
    expect((await svc.from("ai_returned_requests").insert(rows)).error).toBeNull();
    expect((await reserve(member.id)).error?.message).toContain("ai_failures_slow_down");

    const lifted = await lift(admin.client, member.id);
    expect(lifted.data).toBe(30);
    const ok = await reserve(member.id);
    expect(ok.error).toBeNull();
    await releaseRows(usageId(ok), 0, null);
    expect((await returned()).filter((r) => r.failure_class === "member").every((r) => !r.pause_lifted)).toBe(true);
    expect(await fail("cancelled", 1_000)).toBe("counted");

    // A lift with nothing to set aside is still audited, and returns 0.
    const empty = await lift(admin.client, bystander.id, "Member asked; checked, nothing pausing them");
    expect(empty.error).toBeNull();
    expect(empty.data).toBe(0);
    expect((await svc.from("admin_audit_logs").select("details").eq("action", "ai_failure_pause.lift").eq("entity_id", bystander.id)).data).toEqual([
      { details: { reason: "Member asked; checked, nothing pausing them", failures_set_aside: 0 } },
    ]);
  });

  it("a declared incident plus a lift: the hourly bound still applies to failures after the lift", async () => {
    await setIncidentUntil(new Date(Date.now() + 3_600_000).toISOString());
    for (let i = 0; i < 10; i++) expect(await fail("timeout", 1_000)).toBe("given_back");
    expect((await reserve(member.id)).error?.message).toContain("ai_failures_slow_down");
    expect((await lift(admin.client, member.id)).data).toBe(10);
    const ok = await reserve(member.id);
    expect(ok.error).toBeNull();
    await releaseRows(usageId(ok), 0, null);
    for (let i = 0; i < 10; i++) expect(await fail("timeout", 1_000)).toBe("given_back");
    expect((await reserve(member.id)).error?.message).toContain("ai_failures_slow_down");
  });

  it("the lift form's email lookup finds any account in the database, from the server only (review finding R2C2-2)", async () => {
    const find = (client: TestUser["client"], email: string) => client.rpc("admin_find_member_by_email", { p_email: email });
    // Exact, and in another letter case with spaces around it.
    expect((await find(svc, member.email)).data).toBe(member.id);
    expect((await find(svc, `  ${member.email.toUpperCase()} `)).data).toBe(member.id);
    expect((await find(svc, `nobody-${crypto.randomUUID()}@example.com`)).data).toBeNull();
    expect((await find(svc, "")).data).toBeNull();
    // Members, administrators' own sessions and visitors can't call it (the server action checks the administrator, then
    // looks up with the service role), so it adds nothing members can reach.
    for (const client of [member.client, admin.client, passwordOnlyAdmin.client, anonClient()]) {
      const r = await find(client, member.email);
      expect(r.error).not.toBeNull();
      expect(r.data ?? null).toBeNull();
    }
  });

  // --------------------------------------------------------------------------------------- 3. the incident signal

  it("the automatic incident signal is reported by the give-back that completes it, and changes no limit", async () => {
    const since = new Date(Date.now() - 15 * 60_000).toISOString();
    const requests = (await svc.from("ai_usage_events").select("id", { count: "exact", head: true }).gte("created_at", since)).count ?? 0;
    expect(requests).toBeLessThan(150);
    expect(await incident()).toBeNull();
    // 12 other members with 2 of the system's failures each (24, at most 2 each counted), plus this member's first.
    const rows = others.flatMap((o) => [0, 1].map(() => ({ user_id: o.id, kind: "chat", charge_micros: 3_000, failure_kind: "timeout" })));
    expect((await svc.from("ai_returned_requests").insert(rows)).error).toBeNull();
    expect(await incident()).toBe("automatic");

    // A member-class failure doesn't report it (it can't add to the signal), and is counted as usual past the free ones.
    for (let i = 0; i < 10; i++) expect(await fail("refused", 1_000)).toBe("given_back");
    const refused = await releaseRows(usageId(await reserve(member.id)), 1_000, "refused");
    expect(outcomeOf(refused)).toBe("counted");
    expect(refused.some((r) => r.outcome === "incident_signal")).toBe(false);

    // A billed time-out reports it, and is still simply given back.
    const timedOut = await releaseRows(usageId(await reserve(member.id)), 2_000, "timeout");
    expect(timedOut.filter((r) => r.outcome === "incident_signal")).toEqual([{ outcome: "incident_signal", period: "automatic", threshold: null, spent_micros: null, budget_micros: null }]);
    expect(outcomeOf(timedOut)).toBe("given_back");
    // Unbilled: nothing recorded, nothing reported.
    const unbilled = await releaseRows(usageId(await reserve(member.id)), 0, "timeout");
    expect(unbilled.some((r) => r.outcome === "incident_signal")).toBe(false);
    // Nothing lifted: the member's next refusal is counted; no row is marked as an incident's.
    expect(await fail("refused", 1_000)).toBe("counted");
    expect((await svc.from("ai_returned_requests").select("during_incident").eq("user_id", member.id)).data?.some((r) => r.during_incident)).toBe(false);

    // While an administrator's declaration is in force, nothing is reported (the incident is already declared).
    await setIncidentUntil(new Date(Date.now() + 3_600_000).toISOString());
    const declared = await releaseRows(usageId(await reserve(member.id)), 2_000, "timeout");
    expect(declared.some((r) => r.outcome === "incident_signal")).toBe(false);
    expect(outcomeOf(declared)).toBe("given_back");
  });

  it("the signal counts the failure being given back: the one that reaches the threshold reports it", async () => {
    expect(await incident()).toBeNull();
    // 9 other members with 2 each (18) and this member with 1 (19), across 10 members: one short.
    const rows = [
      ...others.slice(0, 9).flatMap((o) => [0, 1].map(() => ({ user_id: o.id, kind: "chat", charge_micros: 3_000, failure_kind: "timeout" }))),
      { user_id: member.id, kind: "chat", charge_micros: 3_000, failure_kind: "timeout" },
    ];
    expect((await svc.from("ai_returned_requests").insert(rows)).error).toBeNull();
    expect(await incident()).toBeNull();
    const twentieth = await releaseRows(usageId(await reserve(member.id)), 2_000, "unreadable");
    expect(twentieth.some((r) => r.outcome === "incident_signal")).toBe(true);
    expect(await incident()).toBe("automatic");
  });

  it("a retried request whose earlier attempt's server died reports the signal through claim_ai_request too (review finding R2C2-1)", async () => {
    expect(await incident()).toBeNull();
    // 19 of the system's failures across 10 members, as above: one short of the signal.
    const rows = [
      ...others.slice(0, 9).flatMap((o) => [0, 1].map(() => ({ user_id: o.id, kind: "chat", charge_micros: 3_000, failure_kind: "timeout" }))),
      { user_id: member.id, kind: "chat", charge_micros: 3_000, failure_kind: "timeout" },
    ];
    expect((await svc.from("ai_returned_requests").insert(rows)).error).toBeNull();
    // An earlier attempt with the device's request id, still open 5 minutes later: its server died.
    const requestId = crypto.randomUUID();
    const dead = usageId(await reserve(member.id));
    expect((await svc.from("ai_usage_events").update({ request_id: requestId, created_at: new Date(Date.now() - 300_000).toISOString() }).eq("id", dead)).error).toBeNull();
    // The retry's own hold claims the id: the dead attempt is given back as 'server_died', which completes the signal.
    const retry = usageId(await reserve(member.id));
    const claim = await svc.rpc("claim_ai_request", { p_usage_id: retry, p_user_id: member.id, p_request_id: requestId, p_stale_seconds: 210 });
    expect(claim.error).toBeNull();
    const claimRows = (claim.data as Row[] | null) ?? [];
    expect(claimRows.filter((r) => r.outcome === "incident_signal")).toEqual([{ outcome: "incident_signal", period: "automatic", threshold: null, spent_micros: null, budget_micros: null }]);
    expect(claimRows.some((r) => r.outcome === "claimed")).toBe(true);
    expect((await returned()).filter((r) => r.failure_kind === "server_died")).toHaveLength(1);
    expect(await incident()).toBe("automatic");
    // Nothing counted against the member: only the retry's own hold is on the allowance.
    expect((await usageRows()).map((r) => r.id)).toEqual([retry]);
    await releaseRows(retry, 0, null);
  });
});
