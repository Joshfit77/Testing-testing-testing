import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createTestUser, deleteTestUser, makeAdmin, serviceClient, snapshotAiBudgets, stackAvailable, type TestUser } from "./helpers";

/**
 * Migration 114 (founder approval, 11 December 2026): failed AI requests. System failures never cost a member,
 * provider incidents never count, and abuse is bounded.
 *  - The system's failures (timeout, unreadable, invalid_output, provider_error, server_died, unknown) are always given
 *    back; many of them (10 in an hour, 30 or $1.00 in a day) for one member pause that member's new requests
 *    (ai_failures_slow_down), never counted.
 *  - Failures the member's request can cause (refused, truncated, cancelled) are given back for the first 10 in any 24
 *    hours; from the 11th each is counted as an ordinary request, never refused. A counted one lets go of its request id.
 *  - During an incident an administrator declares, those don't count either; the per-minute limit and the hourly
 *    slow-down still apply. An incident detected automatically is only reported (it changes nothing), and one member's
 *    failures count at most twice toward detecting one.
 *  - A hold left by a server that died is given back (it used to be charged at its estimate). The automatic weekly
 *    report's refusals and cut-offs are the system's. Rows from before the migration ('legacy') count nowhere.
 *
 * The metering functions are called directly, as the server calls them; no provider is involved. Integration files
 * run one at a time, so the app-wide incident check sees only what this file (and earlier files' leftovers, cleared
 * below) wrote.
 */
const available = await stackAvailable();

type Outcome = { outcome: string; period: string | null };

describe.skipIf(!available)("failed AI requests: system failures, provider incidents and abuse (migration 114)", () => {
  const svc = serviceClient();
  let member: TestUser;
  let admin: TestUser;
  const others: TestUser[] = [];
  let restoreBudgets: () => Promise<void>;
  let settingsBefore: Record<string, unknown> | null = null;

  const reserve = (userId: string, kind = "food_explain", perMinute = 1_000) =>
    svc.rpc("reserve_ai_usage", {
      p_user_id: userId,
      p_kind: kind,
      p_tier: "fast",
      p_chat_limit: 150,
      p_plan_limit: 4,
      p_smart_limit: 10,
      p_per_minute: perMinute,
      p_estimate_micros: 2_000,
      p_user_budget_micros: 1_400_000,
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
  const release = async (id: string, charge: number, kind: string | null) => {
    const r = await svc.rpc("release_ai_usage", { p_usage_id: id, p_charge_micros: charge, p_failure_kind: kind });
    expect(r.error).toBeNull();
    return ((r.data as Outcome[] | null) ?? []).find((o) => o.outcome === "given_back" || o.outcome === "counted")?.outcome ?? "none";
  };
  /** Reserve and fail one request; returns the outcome. */
  const fail = async (kind: string, charge = 1_000, feature = "food_explain", userId = member.id) => release(usageId(await reserve(userId, feature)), charge, kind);
  const usageRows = async () => (await svc.from("ai_usage_events").select("id, cost_micros, finalized_at, failure_kind, kind").eq("user_id", member.id)).data ?? [];
  const returned = async () => (await svc.from("ai_returned_requests").select("kind, failure_kind, failure_class, during_incident, charge_micros").eq("user_id", member.id)).data ?? [];
  const clear = async (userId = member.id) => {
    await svc.from("ai_usage_events").delete().eq("user_id", userId);
    await svc.from("ai_returned_requests").delete().eq("user_id", userId);
  };
  const setIncidentUntil = async (until: string | null) => {
    await svc.from("ai_budget_settings").upsert({ id: true, failure_incident_until: until });
  };
  const incident = async () => (await svc.rpc("ai_failure_incident")).data as string | null;

  beforeAll(async () => {
    restoreBudgets = await snapshotAiBudgets();
    settingsBefore = ((await svc.from("ai_budget_settings").select("*").maybeSingle()).data as Record<string, unknown> | null) ?? null;
    member = await createTestUser("failed-requests");
    admin = await createTestUser("failed-requests-admin");
    await makeAdmin(admin);
    for (let i = 0; i < 10; i++) others.push(await createTestUser(`failed-requests-other-${i}`));
    // Earlier files' failures from the last 15 minutes would feed the app-wide incident check.
    await svc.from("ai_returned_requests").delete().gte("created_at", new Date(Date.now() - 20 * 60_000).toISOString());
  });
  beforeEach(async () => {
    await clear();
    for (const o of others) await clear(o.id);
    await setIncidentUntil(null);
  });
  afterAll(async () => {
    await clear();
    for (const o of others) {
      await clear(o.id);
      await deleteTestUser(o);
    }
    if (settingsBefore) await svc.from("ai_budget_settings").update({ failure_incident_until: settingsBefore.failure_incident_until ?? null, free_failed_requests_per_day: settingsBefore.free_failed_requests_per_day ?? 10 }).eq("id", true);
    else await svc.from("ai_budget_settings").delete().eq("id", true);
    await deleteTestUser(member);
    await deleteTestUser(admin);
    await restoreBudgets();
  });

  it("the system's failures are always given back, recorded with their kind, and never counted", async () => {
    expect(await incident()).toBeNull();
    const kinds = ["timeout", "unreadable", "invalid_output", "provider_error", "server_died", "unknown", null];
    for (const k of kinds) expect(await fail(k as string, 1_500)).toBe("given_back");
    expect(await usageRows()).toEqual([]);
    const rows = await returned();
    expect(rows).toHaveLength(kinds.length);
    expect(rows.every((r) => r.failure_class === "system" && !r.during_incident && r.charge_micros === 1_500)).toBe(true);
    expect(rows.map((r) => r.failure_kind).sort()).toEqual(["invalid_output", "provider_error", "server_died", "timeout", "unknown", "unknown", "unreadable"]);
  });

  it("failures the member's request can cause: the first 10 in a day are free, then each one counts (never refused)", async () => {
    const outcomes: string[] = [];
    for (let i = 0; i < 12; i++) outcomes.push(await fail(i % 3 === 0 ? "refused" : i % 3 === 1 ? "truncated" : "cancelled", 2_000));
    expect(outcomes.slice(0, 10).every((o) => o === "given_back")).toBe(true);
    expect(outcomes.slice(10)).toEqual(["counted", "counted"]);
    // Counted as ordinary requests: closed at what the provider billed, with their kind; the next request still goes ahead.
    const counted = await usageRows();
    expect(counted).toHaveLength(2);
    expect(counted.every((u) => u.cost_micros === 2_000 && u.finalized_at !== null && ["refused", "truncated", "cancelled"].includes(String(u.failure_kind)))).toBe(true);
    expect((await reserve(member.id)).error).toBeNull();
  });

  it("system failures in between don't use up the member's 10 free ones, and unbilled failures are never counted", async () => {
    for (let i = 0; i < 9; i++) expect(await fail("refused", 1_000)).toBe("given_back");
    for (let i = 0; i < 5; i++) expect(await fail("timeout", 1_000)).toBe("given_back");
    // Billed nothing: not recorded, not counted, however many.
    for (let i = 0; i < 15; i++) expect(await fail("refused", 0)).toBe("given_back");
    expect(await fail("refused", 1_000)).toBe("given_back"); // the 10th billed one
    expect(await fail("refused", 1_000)).toBe("counted");
  });

  it("many system failures for one member pause their new requests (10 in an hour), without counting any", async () => {
    for (let i = 0; i < 10; i++) expect(await fail("invalid_output", 800)).toBe("given_back");
    const next = await reserve(member.id);
    expect(next.error?.message).toContain("ai_failures_slow_down");
    expect(await usageRows()).toEqual([]);
    // Another member is unaffected.
    const other = await reserve(others[0]!.id);
    expect(other.error).toBeNull();
    await release(usageId(other), 0, null);
  });

  it("a photo the system failed on doesn't use one of the 20 a day; one the member's request caused does", async () => {
    for (let i = 0; i < 9; i++) expect(await fail("timeout", 170, "food_photo")).toBe("given_back");
    expect(await fail("refused", 170, "food_photo")).toBe("given_back");
    // 9 system photo failures + 1 refused: still allowed.
    const ok = await reserve(member.id, "food_photo");
    expect(ok.error).toBeNull();
    await release(usageId(ok), 0, null);
    await clear();
    for (let i = 0; i < 20; i++) await fail("refused", 170, "food_photo");
    expect((await reserve(member.id, "food_photo")).error?.message).toContain("ai_quota_photo");
  });

  it("during an incident an administrator declares, members' failures don't count; afterwards its records are left out", async () => {
    // Members and admins without a second factor cannot declare one.
    const asMember = await member.client.rpc("admin_set_ai_failure_incident", { p_hours: 2, p_reason: "provider outage" });
    expect(asMember.error?.message).toContain("ai_budget_not_admin");
    const declared = await admin.client.rpc("admin_set_ai_failure_incident", { p_hours: 2, p_reason: "Provider status page: elevated errors" });
    expect(declared.error).toBeNull();
    expect(await incident()).toBe("manual");
    const audit = (await svc.from("ai_budget_settings_audit").select("action, reason, changed_by").eq("changed_by", admin.id)).data ?? [];
    expect(audit.some((a) => a.action === "failure_incident" && a.reason === "Provider status page: elevated errors")).toBe(true);

    for (let i = 0; i < 12; i++) expect(await fail("refused", 1_000)).toBe("given_back");
    for (let i = 0; i < 5; i++) expect(await fail("timeout", 1_000)).toBe("given_back");
    expect((await reserve(member.id)).error).toBeNull();
    await svc.from("ai_usage_events").delete().eq("user_id", member.id);
    expect((await returned()).every((r) => r.during_incident)).toBe(true);

    const ended = await admin.client.rpc("admin_set_ai_failure_incident", { p_hours: 0, p_reason: "Provider recovered" });
    expect(ended.error).toBeNull();
    expect(await incident()).toBeNull();
    // The 17 incident failures are left out: the member starts the day with all 10 free.
    await svc.from("ai_usage_events").delete().eq("user_id", member.id);
    for (let i = 0; i < 10; i++) expect(await fail("refused", 1_000)).toBe("given_back");
    expect(await fail("refused", 1_000)).toBe("counted");
  });

  it("during a declared incident the per-member bounds stay on: the per-minute limit and the hourly slow-down", async () => {
    await setIncidentUntil(new Date(Date.now() + 3_600_000).toISOString());
    expect(await incident()).toBe("manual");
    for (let i = 0; i < 3; i++) expect(await fail("refused", 1_000)).toBe("given_back");
    // Three given back in the last minute, incident or not: a limit of 3 a minute is reached.
    expect((await reserve(member.id, "food_explain", 3)).error?.message).toContain("ai_rate_limited");
    await clear();
    for (let i = 0; i < 10; i++) expect(await fail("timeout", 1_000)).toBe("given_back");
    expect((await reserve(member.id)).error?.message).toContain("ai_failures_slow_down");
  });

  it("an incident detected automatically is only reported: members' failures still count past the free ones", async () => {
    // Enough of the system's failures, from 10 members (at most 2 each count), to be at least 20% of the last 15 minutes' requests.
    const since = new Date(Date.now() - 15 * 60_000).toISOString();
    const requests = (await svc.from("ai_usage_events").select("id", { count: "exact", head: true }).gte("created_at", since)).count ?? 0;
    expect(requests).toBeLessThan(80);
    // Five members with many failures each are not enough: one member counts at most twice.
    const few = Array.from({ length: 40 }, (_, i) => ({ user_id: others[i % 5]!.id, kind: "chat", charge_micros: 3_000, failure_kind: "timeout" }));
    expect((await svc.from("ai_returned_requests").insert(few)).error).toBeNull();
    expect(await incident()).toBeNull();
    const more = Array.from({ length: 10 }, (_, i) => ({ user_id: others[5 + (i % 5)]!.id, kind: "chat", charge_micros: 3_000, failure_kind: "timeout" }));
    expect((await svc.from("ai_returned_requests").insert(more)).error).toBeNull();
    expect(await incident()).toBe("automatic");
    // Nothing changes until an administrator declares one.
    for (let i = 0; i < 10; i++) expect(await fail("refused", 1_000)).toBe("given_back");
    expect(await fail("refused", 1_000)).toBe("counted");
    expect((await returned()).some((r) => r.during_incident)).toBe(false);
    for (const o of others) await clear(o.id);
    expect(await incident()).toBeNull();
  });

  it("a costly run of the system's failures pauses the member ($1.00 in a day), before the count does", async () => {
    expect(await fail("invalid_output", 400_000, "plan")).toBe("given_back");
    expect(await fail("invalid_output", 400_000, "plan")).toBe("given_back");
    expect((await reserve(member.id)).error).toBeNull();
    await svc.from("ai_usage_events").delete().eq("user_id", member.id);
    expect(await fail("invalid_output", 200_000, "plan")).toBe("given_back");
    expect((await reserve(member.id)).error?.message).toContain("ai_failures_slow_down");
  });

  it("an overloaded, rate-limited or unreachable provider (provider_busy) never counts and never pauses the member", async () => {
    // The coach's small safety check was billed before the answer model was busy: recorded for the spend, nothing more.
    for (let i = 0; i < 12; i++) expect(await fail("provider_busy", 300, "chat")).toBe("given_back");
    expect((await returned()).every((r) => r.failure_kind === "provider_busy" && r.failure_class === "none")).toBe(true);
    const next = await reserve(member.id);
    expect(next.error).toBeNull();
    await release(usageId(next), 0, null);
    // Nor do they use up any of the member's 10 free failures.
    for (let i = 0; i < 10; i++) expect(await fail("refused", 1_000)).toBe("given_back");
    expect(await fail("refused", 1_000)).toBe("counted");
  });

  it("the slow-down never stops the automatic weekly report", async () => {
    for (let i = 0; i < 10; i++) expect(await fail("timeout", 1_000)).toBe("given_back");
    expect((await reserve(member.id)).error?.message).toContain("ai_failures_slow_down");
    const report = await reserve(member.id, "weekly_report");
    expect(report.error).toBeNull();
    await release(usageId(report), 0, null);
  });

  it("declaring an incident lifts a daily pause already in force; the hourly bound stays", async () => {
    // 30 of the system's failures earlier today (none in the last hour): paused by the daily count.
    const earlier = new Date(Date.now() - 2 * 3_600_000).toISOString();
    const rows = Array.from({ length: 30 }, () => ({ user_id: member.id, kind: "chat", charge_micros: 1_000, failure_kind: "timeout", created_at: earlier }));
    expect((await svc.from("ai_returned_requests").insert(rows)).error).toBeNull();
    expect((await reserve(member.id)).error?.message).toContain("ai_failures_slow_down");
    await setIncidentUntil(new Date(Date.now() + 3_600_000).toISOString());
    const during = await reserve(member.id);
    expect(during.error).toBeNull();
    await release(usageId(during), 0, null);
    // The hourly bound still applies during the incident.
    for (let i = 0; i < 10; i++) expect(await fail("timeout", 1_000)).toBe("given_back");
    expect((await reserve(member.id)).error?.message).toContain("ai_failures_slow_down");
    await setIncidentUntil(null);
  });

  it("the automatic weekly report's refusals and cut-offs are the system's, never one of the member's free failures", async () => {
    expect(await fail("truncated", 1_000, "weekly_report")).toBe("given_back");
    expect(await fail("refused", 1_000, "weekly_report")).toBe("given_back");
    expect((await returned()).map((r) => [r.kind, r.failure_kind, r.failure_class])).toEqual([
      ["weekly_report", "invalid_output", "system"],
      ["weekly_report", "invalid_output", "system"],
    ]);
    for (let i = 0; i < 10; i++) expect(await fail("refused", 1_000)).toBe("given_back");
    expect(await fail("refused", 1_000)).toBe("counted");
  });

  it("rows given back before the migration ('legacy') count toward none of the new limits", async () => {
    const rows = Array.from({ length: 35 }, () => ({ user_id: member.id, kind: "food_photo", charge_micros: 50_000, failure_kind: "legacy" }));
    expect((await svc.from("ai_returned_requests").insert(rows)).error).toBeNull();
    expect((await returned()).every((r) => r.failure_class === "none")).toBe(true);
    // No slow-down, no photo limit, and all 10 free failures left.
    const photo = await reserve(member.id, "food_photo");
    expect(photo.error).toBeNull();
    await release(usageId(photo), 0, null);
    for (let i = 0; i < 10; i++) expect(await fail("refused", 1_000)).toBe("given_back");
    expect(await fail("refused", 1_000)).toBe("counted");
    // The server never sends it.
    const id = usageId(await reserve(member.id));
    expect((await svc.rpc("release_ai_usage", { p_usage_id: id, p_charge_micros: 100, p_failure_kind: "legacy" })).error?.message).toContain("unknown failure kind");
    await release(id, 0, null);
  });

  it("a counted failure lets go of its request id: a retry can't give it back as a server that died", async () => {
    for (let i = 0; i < 10; i++) await fail("cancelled", 1_000);
    const requestId = crypto.randomUUID();
    const first = usageId(await reserve(member.id));
    const claim = await svc.rpc("claim_ai_request", { p_usage_id: first, p_user_id: member.id, p_request_id: requestId, p_stale_seconds: 210 });
    expect((claim.data as Outcome[])[0]?.outcome).toBe("claimed");
    expect(await release(first, 1_000, "cancelled")).toBe("counted");
    const row = (await svc.from("ai_usage_events").select("request_id, cost_micros, failure_kind").eq("id", first).single()).data;
    expect(row).toEqual({ request_id: null, cost_micros: 1_000, failure_kind: "cancelled" });
    // A retry at once is answered, not told it is "already being answered".
    const retry = usageId(await reserve(member.id));
    const again = await svc.rpc("claim_ai_request", { p_usage_id: retry, p_user_id: member.id, p_request_id: requestId, p_stale_seconds: 210 });
    expect((again.data as Outcome[])[0]?.outcome).toBe("claimed");
    await release(retry, 0, null);
    // Even a counted row that still held an old claim stays counted when the id comes back later.
    await svc.from("ai_usage_events").update({ request_id: requestId, created_at: new Date(Date.now() - 5 * 60_000).toISOString() }).eq("id", first);
    const late = usageId(await reserve(member.id));
    const third = await svc.rpc("claim_ai_request", { p_usage_id: late, p_user_id: member.id, p_request_id: requestId, p_stale_seconds: 210 });
    expect((third.data as Outcome[]).map((o) => o.outcome)).toEqual(["claimed"]);
    expect((await svc.from("ai_usage_events").select("request_id, cost_micros, failure_kind").eq("id", first).single()).data).toEqual({ request_id: null, cost_micros: 1_000, failure_kind: "cancelled" });
    expect((await returned()).some((r) => r.failure_kind === "server_died")).toBe(false);
    await release(late, 0, null);
  });

  it("a hold left by a server that died is given back (recorded as server_died), not charged to the member", async () => {
    const stale = await svc.from("ai_usage_events").insert({ user_id: member.id, kind: "chat", model_tier: "fast", reserved_micros: 12_000, created_at: new Date(Date.now() - 13 * 60_000).toISOString() }).select("id").single();
    expect(stale.error).toBeNull();
    const r = await reserve(member.id);
    await release(usageId(r), 0, null);
    expect(await usageRows()).toEqual([]);
    expect(await returned()).toEqual([{ kind: "chat", failure_kind: "server_died", failure_class: "system", during_incident: false, charge_micros: 12_000 }]);
  });

  it("two failures finishing together at the limit: exactly one is free", async () => {
    for (let i = 0; i < 9; i++) await fail("refused", 1_000);
    const a = usageId(await reserve(member.id));
    const b = usageId(await reserve(member.id));
    const outcomes = await Promise.all([release(a, 1_000, "refused"), release(b, 1_000, "refused")]);
    expect(outcomes.sort()).toEqual(["counted", "given_back"]);
  });

  it("a safety reroute is not a failure; an unknown kind is refused; members can't call the functions", async () => {
    for (let i = 0; i < 12; i++) expect(await fail("rerouted", 500)).toBe("given_back");
    expect((await returned()).every((r) => r.failure_class === "none")).toBe(true);
    expect((await reserve(member.id)).error).toBeNull();
    await clear();
    const id = usageId(await reserve(member.id));
    const bad = await svc.rpc("release_ai_usage", { p_usage_id: id, p_charge_micros: 100, p_failure_kind: "member_said_so" });
    expect(bad.error?.message).toContain("unknown failure kind");
    await release(id, 0, null);
    expect((await member.client.rpc("release_ai_usage", { p_usage_id: id, p_charge_micros: 0, p_failure_kind: null })).error).not.toBeNull();
    expect((await member.client.rpc("ai_failure_incident")).error).not.toBeNull();
  });
});
