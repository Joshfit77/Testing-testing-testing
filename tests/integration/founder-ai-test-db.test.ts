import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { anonClient, createTestUser, deleteTestUser, grantPlan, makeAdmin, serviceClient, snapshotAiBudgets, stackAvailable, type TestUser } from "./helpers";
import { spawn } from "node:child_process";
import { approvalStatement, approve, committed, DB_URL, dayFromNow, founderTestState, sql, sqlNoTriggers } from "./founder-ai-test-helpers";

/**
 * Founder-only live AI testing in the database (migration 134): who can get a ticket, the approval and its bounds,
 * the caps (total and daily, enforced before each request with the hold decided in the database), automatic
 * settlement, the emergency stop, and requests sent at the same moment never passing a cap. No AI provider is involved:
 * these are the database functions alone, called the way the server calls them.
 */
const available = await stackAvailable();

const SMART = 650_000;
const FAST = 30_000;
const PLAN = 300_000;
const HUGE = 1_000_000_000_000;

describe.skipIf(!available)("founder live AI testing: the database", () => {
  const svc = serviceClient();
  const users: TestUser[] = [];
  let founder: TestUser;
  let freeMember: TestUser;
  let proMember: TestUser;
  let tester: TestUser;
  let adminAal1: TestUser;
  let adminNotListed: TestUser;
  let adminExpired: TestUser;
  let adminDemo: TestUser;
  let sampleMember: TestUser;
  let otherAdmin: TestUser;
  let state: ReturnType<typeof founderTestState>;
  const restores: (() => Promise<void>)[] = [];

  type Reply = { data: unknown; error: { message: string; code?: string } | null };
  const ticket = async (client: SupabaseClient = founder.client) => (await client.rpc("founder_ai_test_ticket")) as unknown as Reply;
  const reserveWith = (t: string, over: Record<string, unknown> = {}) =>
    svc.rpc("reserve_founder_ai_test", {
      p_ticket: t,
      p_user: founder.id,
      p_assistant: "coach",
      p_kind: "chat",
      p_tier: "smart",
      p_per_minute: 100_000,
      p_global_budget_micros: HUGE,
      p_max_inflight_user: 100_000,
      p_max_inflight_global: 1_000_000,
      p_inflight_seconds: 180,
      p_global_daily_budget_micros: HUGE,
      p_route_reason: "feature",
      p_deployment_ceiling_micros: 25_000_000,
      ...over,
    }) as unknown as Promise<Reply>;
  const reserve = async (over: Record<string, unknown> = {}) => {
    const t = await ticket();
    expect(t.error).toBeNull();
    return reserveWith(t.data as string, over);
  };
  const row = (r: Reply) => (r.data as { usage_id: string; model_tier: string; request_id: string; held_micros: number }[])[0]!;
  const ticketCount = () => Number(sql(`select count(*) from public.founder_ai_test_tickets`)[0]![0]);
  const requestCount = () => Number(sql(`select count(*) from public.founder_ai_test_requests`)[0]![0]);

  beforeAll(async () => {
    state = founderTestState(() => users.map((u) => u.id));
    restores.push(await snapshotAiBudgets());
    const created = await Promise.all(
      ["fat-founder", "fat-free", "fat-pro", "fat-tester", "fat-aal1", "fat-unlisted", "fat-expired", "fat-demo-admin", "fat-sample", "fat-other-admin"].map((l) => createTestUser(l)),
    );
    [founder, freeMember, proMember, tester, adminAal1, adminNotListed, adminExpired, adminDemo, sampleMember, otherAdmin] = created as [TestUser, TestUser, TestUser, TestUser, TestUser, TestUser, TestUser, TestUser, TestUser, TestUser];
    users.push(founder, freeMember, proMember, tester, adminAal1, adminNotListed, adminExpired, adminDemo, sampleMember, otherAdmin);
    await Promise.all([grantPlan(proMember, "pro"), grantPlan(founder, "pro")]);
    await Promise.all([makeAdmin(founder), makeAdmin(adminNotListed), makeAdmin(adminExpired), makeAdmin(adminDemo), makeAdmin(otherAdmin)]);
    // An administrator by role whose session never passed a second factor (aal1).
    expect((await svc.from("profiles").update({ role: "admin" }).eq("id", adminAal1.id)).error).toBeNull();
    const past = new Date(Date.now() - 60_000).toISOString();
    expect(
      (
        await svc.from("ai_live_testers").insert([
          { user_id: founder.id, note: "Integration: founder test account" },
          { user_id: tester.id, note: "Integration: tester who is not an admin" },
          { user_id: adminAal1.id, note: "Integration: admin without a second factor" },
          { user_id: adminExpired.id, note: "Integration: expired entry", expires_at: past },
          { user_id: adminDemo.id, note: "Integration: demo-flagged admin" },
          { user_id: sampleMember.id, note: "Integration: demo sample member" },
          { user_id: otherAdmin.id, note: "Integration: a second administrator on the list" },
        ])
      ).error,
    ).toBeNull();
    // Demo accounts are flagged in their app metadata, as the demo's sign-up does (src/server/actions/demo.ts).
    for (const u of [adminDemo, sampleMember]) expect((await svc.auth.admin.updateUserById(u.id, { app_metadata: { demo: true } })).error).toBeNull();
  });

  afterAll(async () => {
    state?.restore(users.map((u) => u.id));
    for (const r of restores.reverse()) await r();
    await Promise.all(users.map((u) => deleteTestUser(u)));
  });

  it("ships inert: no approval is in force, so the founder gets no ticket and nothing is written", async () => {
    expect(state.before).toEqual([]);
    const before = ticketCount();
    const t = await ticket();
    expect(t.error?.message).toContain("founder_test_not_approved");
    expect(ticketCount()).toBe(before);
    const status = await founder.client.rpc("founder_ai_test_status");
    expect((status.data as { eligible: boolean; reason: string }[])[0]).toMatchObject({ eligible: true, reason: "not_approved" });
  });

  it("only an administrator with a second factor can approve, within the bounds, quoting both amounts", async () => {
    for (const c of [proMember.client, tester.client, adminAal1.client]) {
      const r = await approve(c, 2, 2);
      expect(r.error?.code).toBe("42501");
    }
    expect((await approve(anonClient(), 2, 2)).error?.code).toBe("42501");
    // Out of bounds, each refused and nothing written.
    const count = () => Number(sql(`select count(*) from public.founder_ai_test_approvals`)[0]![0]);
    const n = count();
    expect((await approve(founder.client, 26, 5)).error).not.toBeNull();
    expect((await approve(founder.client, 20, 11)).error).not.toBeNull();
    expect((await approve(founder.client, 2, 3)).error).not.toBeNull();
    expect((await approve(founder.client, 2, 0.5)).error).not.toBeNull();
    expect((await approve(founder.client, 2, 2, dayFromNow(91))).error).not.toBeNull();
    expect((await approve(founder.client, 2, 2, dayFromNow(-1))).error).not.toBeNull();
    expect((await approve(founder.client, 2, 2, dayFromNow(30), "I approve founder live AI testing, whatever it costs")).error?.message).toContain("founder_test_statement");
    expect((await approve(founder.client, 2, 1, dayFromNow(30), approvalStatement(3, 1))).error?.message).toContain("founder_test_statement");
    // Whole cents only: the sentence quotes cents, so an amount between two cents is refused rather than stored.
    expect((await approve(founder.client, 2.004, 0.654)).error?.message).toContain("founder_test_amount");
    expect((await approve(founder.client, 2, 0.655)).error?.message).toContain("founder_test_amount");
    expect(count()).toBe(n);
    const ok = await approve(founder.client, 2, 2);
    expect(ok.error).toBeNull();
    const audit = sql(`select action, actor_id from public.admin_audit_logs where entity_id = '${ok.data as string}'`);
    expect(audit).toEqual([["founder_ai_test.approve", founder.id]]);
  });

  it("only the founder gets a ticket: every other actor is refused and nothing is written", async () => {
    const before = ticketCount();
    expect((await ticket(anonClient())).error?.code).toBe("42501");
    const expectReason = async (u: TestUser, reason: string) => {
      const r = await ticket(u.client);
      expect(r.error?.code, u.email).toBe("42501");
      expect(r.error?.message).toContain(reason);
    };
    await expectReason(freeMember, "not_admin");
    await expectReason(proMember, "not_admin");
    await expectReason(tester, "not_admin");
    await expectReason(adminAal1, "not_admin");
    await expectReason(adminNotListed, "not_tester");
    await expectReason(adminExpired, "not_tester");
    await expectReason(adminDemo, "demo_account");
    await expectReason(sampleMember, "not_admin");
    expect(ticketCount()).toBe(before);
    // Status says no, with nothing about the approval or the money.
    const s = (await proMember.client.rpc("founder_ai_test_status")).data as Record<string, unknown>[];
    expect(s[0]).toMatchObject({ eligible: false, reason: "not_admin", total_cap_micros: null, total_micros: null });
    const t = await ticket();
    expect(t.error).toBeNull();
    expect(ticketCount()).toBe(before + 1);
  });

  it("members and administrators can't call the reservation, the release, the totals or the hold, and can't read or write the tables", async () => {
    const t = (await ticket()).data as string;
    for (const c of [proMember.client, founder.client]) {
      expect((await c.rpc("reserve_founder_ai_test", { p_ticket: t, p_user: founder.id, p_assistant: "coach", p_kind: "chat", p_tier: "smart", p_per_minute: 1, p_global_budget_micros: 1, p_max_inflight_user: 1, p_max_inflight_global: 1, p_inflight_seconds: 1, p_global_daily_budget_micros: 1, p_route_reason: "feature", p_deployment_ceiling_micros: 1 })).error?.code).toBe("42501");
      expect((await c.rpc("release_founder_ai_test", { p_usage_id: crypto.randomUUID(), p_charge_micros: 0, p_failure_kind: "timeout" })).error?.code).toBe("42501");
      expect((await c.rpc("founder_ai_test_totals")).error?.code).toBe("42501");
      expect((await c.rpc("founder_ai_test_hold", { p_kind: "chat", p_tier: "smart" })).error?.code).toBe("42501");
    }
    expect((await proMember.client.rpc("admin_revoke_founder_ai_test", { p_reason: "Members cannot stop this" })).error?.code).toBe("42501");
    expect((await proMember.client.from("founder_ai_test_approvals").select("id")).data ?? []).toEqual([]);
    expect((await proMember.client.from("founder_ai_test_requests").select("id")).data ?? []).toEqual([]);
    expect((await founder.client.from("founder_ai_test_approvals").select("id")).data?.length).toBeGreaterThan(0);
    expect((await founder.client.from("founder_ai_test_approvals").insert({ total_cap_micros: 25_000_000, daily_cap_micros: 10_000_000, expires_at: new Date(Date.now() + 86_400_000).toISOString(), statement: "x".repeat(30) })).error).not.toBeNull();
    expect((await founder.client.from("founder_ai_test_requests").insert({ approval_id: crypto.randomUUID(), assistant: "coach", kind: "chat", tier: "fast", held_micros: 0 })).error).not.toBeNull();
    expect((await founder.client.from("founder_ai_test_tickets").select("id")).data ?? []).toEqual([]);
  });

  it("tickets: single use, for their own account, short-lived", async () => {
    const t1 = (await ticket()).data as string;
    const first = await reserveWith(t1, { p_tier: "fast" });
    expect(first.error).toBeNull();
    expect((await reserveWith(t1, { p_tier: "fast" })).error?.message).toContain("founder_test_ticket");
    const t2 = (await ticket()).data as string;
    expect((await reserveWith(t2, { p_user: proMember.id })).error?.message).toContain("founder_test_ticket");
    const t3 = (await ticket()).data as string;
    sql(`update public.founder_ai_test_tickets set expires_at = now() - interval '1 second' where id = '${t3}'`);
    expect((await reserveWith(t3)).error?.message).toContain("founder_test_ticket");
    expect((await reserveWith(crypto.randomUUID())).error?.message).toContain("founder_test_ticket");
    state.wipeRequests();
  });

  it("tickets stay bounded: expired ones are removed, and a founder holding 200 gets no more until some are used", async () => {
    const mine = () => Number(sql(`select count(*) from public.founder_ai_test_tickets where user_id = '${founder.id}'`)[0]![0]);
    const seed = (n: number, expires: string) => sql(`insert into public.founder_ai_test_tickets (user_id, expires_at) select '${founder.id}', ${expires} from generate_series(1, ${n})`);
    sql(`delete from public.founder_ai_test_tickets where user_id = '${founder.id}'`);
    // Expired more than a minute ago: removed by the next call, so they don't count.
    seed(5, "now() - interval '2 minutes'");
    seed(199, "now() + interval '60 seconds'");
    const last = await ticket();
    expect(last.error).toBeNull();
    expect(mine()).toBe(200);
    const over = await ticket();
    expect(over.error?.message).toContain("founder_test_ticket_limit");
    expect(mine()).toBe(200);
    // Using one makes room for exactly one more.
    expect((await reserveWith(last.data as string, { p_tier: "fast" })).error).toBeNull();
    expect((await ticket()).error).toBeNull();
    expect((await ticket()).error?.message).toContain("founder_test_ticket_limit");
    // Asked for at the same moment, the bound still holds.
    sql(`delete from public.founder_ai_test_tickets where user_id = '${founder.id}'`);
    seed(190, "now() + interval '60 seconds'");
    const burst = await Promise.all(Array.from({ length: 30 }, () => ticket()));
    expect(burst.filter((r) => !r.error)).toHaveLength(10);
    expect(burst.filter((r) => r.error?.message.includes("founder_test_ticket_limit"))).toHaveLength(20);
    expect(mine()).toBe(200);
    sql(`delete from public.founder_ai_test_tickets where user_id = '${founder.id}'`);
    state.wipeRequests();
  });

  it("inert without the deployment's ceiling; only the two assistants and their kinds", async () => {
    const before = requestCount();
    expect((await reserve({ p_deployment_ceiling_micros: 0 })).error?.message).toContain("founder_test_inert");
    expect((await reserve({ p_deployment_ceiling_micros: null })).error?.message).toContain("founder_test_inert");
    for (const bad of [{ p_assistant: "bible_helper", p_kind: "bible_study" }, { p_assistant: "other", p_kind: "food_photo" }, { p_assistant: "coach", p_kind: "weekly_report" }, { p_assistant: "biblical", p_kind: "chat" }, { p_assistant: "coach", p_kind: "meal_plan" }]) {
      expect((await reserve(bad)).error?.message).toContain("founder_test_assistant");
    }
    expect(requestCount()).toBe(before);
  });

  it("the hold is decided in the database for each route", async () => {
    const cases: [Record<string, unknown>, number][] = [
      [{ p_assistant: "coach", p_kind: "chat", p_tier: "fast" }, FAST],
      [{ p_assistant: "coach", p_kind: "chat", p_tier: "smart" }, SMART],
      [{ p_assistant: "coach", p_kind: "plan", p_tier: "smart" }, PLAN],
      [{ p_assistant: "biblical", p_kind: "bible_study", p_tier: "fast" }, FAST],
    ];
    for (const [over, hold] of cases) {
      const r = await reserve(over);
      expect(r.error, JSON.stringify(over)).toBeNull();
      expect(Number(row(r).held_micros)).toBe(hold);
      const { data } = await svc.from("ai_usage_events").select("reserved_micros, founder_test").eq("id", row(r).usage_id).single();
      expect(data).toMatchObject({ reserved_micros: hold, founder_test: true });
      state.wipeRequests();
    }
  });

  it("the total cap: refused before the request once committed plus the hold would pass it", async () => {
    // $2.00 in all: three larger-model holds ($1.95), then only everyday ones while room is left.
    for (let i = 0; i < 3; i++) expect((await reserve()).error).toBeNull();
    expect((await reserve()).error?.message).toContain("founder_test_total_cap");
    expect((await reserve({ p_tier: "fast" })).error).toBeNull();
    expect((await reserve({ p_tier: "fast" })).error?.message).toContain("founder_test_total_cap");
    expect(committed().total).toBe(3 * SMART + FAST);
    // The deployment's ceiling is lower than the approval: the lower one applies.
    expect((await reserve({ p_tier: "fast", p_deployment_ceiling_micros: 1_000_000 })).error?.message).toMatch(/founder_test_(total|daily)_cap/);
    state.wipeRequests();
  });

  it("settlement: finalize at actual, release at the charge (at least the hold when the cost can't be known), a deleted hold at the hold, more than the hold in full", async () => {
    const a = row(await reserve());
    const fin = await svc.rpc("finalize_ai_usage", { p_usage_id: a.usage_id, p_model: "test-model", p_input_tokens: 10, p_output_tokens: 10, p_cost_micros: 12_345, p_cache_read_tokens: 0, p_cache_write_tokens: 0, p_no_cache_cost_micros: 12_345 });
    expect(fin.error).toBeNull();
    expect(sql(`select status, settled_micros, model from public.founder_ai_test_requests where id = '${a.request_id}'`)).toEqual([["settled", "12345", "test-model"]]);

    // Cut off by a time-out: the provider may have billed the whole request, so it is settled at its hold.
    const b = row(await reserve());
    expect((await svc.rpc("release_founder_ai_test", { p_usage_id: b.usage_id, p_charge_micros: 4_321, p_failure_kind: "timeout" })).error).toBeNull();
    expect(sql(`select status, settled_micros, failure_kind from public.founder_ai_test_requests where id = '${b.request_id}'`)).toEqual([["settled", String(SMART), "timeout"]]);
    // A failure whose cost is known (an answer that failed the checks) is settled at that cost.
    const b2 = row(await reserve());
    expect((await svc.rpc("release_founder_ai_test", { p_usage_id: b2.usage_id, p_charge_micros: 4_321, p_failure_kind: "invalid_output" })).error).toBeNull();
    expect(sql(`select status, settled_micros, failure_kind from public.founder_ai_test_requests where id = '${b2.request_id}'`)).toEqual([["settled", "4321", "invalid_output"]]);

    const c = row(await reserve());
    expect((await svc.from("ai_usage_events").delete().eq("id", c.usage_id)).error).toBeNull();
    expect(sql(`select status, settled_micros from public.founder_ai_test_requests where id = '${c.request_id}'`)).toEqual([["settled", String(SMART)]]);

    // A plain release (not the wrapper) of a founder hold also settles at the hold.
    const d = row(await reserve({ p_tier: "fast" }));
    expect((await svc.rpc("release_ai_usage", { p_usage_id: d.usage_id, p_charge_micros: 0, p_failure_kind: "timeout" })).error).toBeNull();
    expect(sql(`select settled_micros from public.founder_ai_test_requests where id = '${d.request_id}'`)).toEqual([[String(FAST)]]);

    // A cost above the hold is recorded in full (what was billed), and it stops the approval at once: nothing more can
    // start until a new approval, which the audit log records.
    const approvalId = sql(`select id from public.founder_ai_test_approvals where revoked_at is null and superseded_at is null`)[0]![0]!;
    const e = row(await reserve());
    expect((await svc.rpc("finalize_ai_usage", { p_usage_id: e.usage_id, p_model: "test-model", p_input_tokens: 1, p_output_tokens: 1, p_cost_micros: 900_000, p_cache_read_tokens: 0, p_cache_write_tokens: 0, p_no_cache_cost_micros: 900_000 })).error).toBeNull();
    expect(committed().total).toBe(12_345 + SMART + 4_321 + SMART + FAST + 900_000);
    expect(sql(`select revoked_at is not null, revoke_reason from public.founder_ai_test_approvals where id = '${approvalId}'`)).toEqual([["t", "Stopped automatically: a request cost more than it held"]]);
    expect(sql(`select action, details ->> 'settled_micros' from public.admin_audit_logs where entity_id = '${approvalId}' and action = 'founder_ai_test.auto_stop'`)).toEqual([["founder_ai_test.auto_stop", "900000"]]);
    expect((await ticket()).error?.message).toContain("founder_test_not_approved");

    // Settled rows can't be changed or removed, even by the service role.
    expect((await svc.from("founder_ai_test_requests").update({ settled_micros: 0 }).eq("id", e.request_id)).error).not.toBeNull();
    expect((await svc.from("founder_ai_test_requests").delete().eq("id", e.request_id)).error).not.toBeNull();
    expect(sql(`select settled_micros from public.founder_ai_test_requests where id = '${e.request_id}'`)).toEqual([["900000"]]);
    state.wipeRequests();

    // The same when a failure is released at a charge above its hold.
    expect((await approve(founder.client, 2, 2)).error).toBeNull();
    const f = row(await reserve({ p_tier: "fast" }));
    expect((await svc.rpc("release_founder_ai_test", { p_usage_id: f.usage_id, p_charge_micros: 50_000, p_failure_kind: "invalid_output" })).error).toBeNull();
    expect(sql(`select settled_micros from public.founder_ai_test_requests where id = '${f.request_id}'`)).toEqual([["50000"]]);
    expect((await ticket()).error?.message).toContain("founder_test_not_approved");
    state.wipeRequests();
    expect((await approve(founder.client, 2, 2)).error).toBeNull();
  });

  it("founder spend counts inside the app-wide budgets, and the app-wide daily limit still refuses", async () => {
    const day = new Date().toISOString().slice(0, 10);
    const dayRow = async () => (await svc.from("ai_budget_days").select("reserved_micros").eq("day", day).maybeSingle()).data;
    const before = Number((await dayRow())?.reserved_micros ?? 0);
    const r = await reserve();
    expect(r.error).toBeNull();
    expect(Number((await dayRow())!.reserved_micros)).toBe(before + SMART);
    const n = requestCount();
    expect((await reserve({ p_global_daily_budget_micros: 1 })).error?.message).toContain("ai_budget_global_daily");
    expect((await reserve({ p_global_budget_micros: 1 })).error?.message).toContain("ai_budget_global");
    expect(requestCount()).toBe(n);
    state.wipeRequests();
  });

  it("the emergency stop refuses a founder request in the same transaction: no founder row, no hold left", async () => {
    // Switched on directly in the test database (the administrators' own control is tested in ai-budget-admin-controls).
    const hadRow = sql(`select count(*) from public.ai_budget_settings`)[0]![0] === "1";
    sql(`insert into public.ai_budget_settings (id, emergency_stop) values (true, true) on conflict (id) do update set emergency_stop = true`);
    try {
      const n = requestCount();
      const usage = (await svc.from("ai_usage_events").select("id", { count: "exact", head: true }).eq("user_id", founder.id)).count;
      expect((await reserve()).error?.message).toContain("ai_emergency_stop");
      expect(requestCount()).toBe(n);
      expect((await svc.from("ai_usage_events").select("id", { count: "exact", head: true }).eq("user_id", founder.id)).count).toBe(usage);
    } finally {
      sql(hadRow ? `update public.ai_budget_settings set emergency_stop = false where id` : `delete from public.ai_budget_settings where id`);
    }
  });

  it("the daily cap counts only today's requests; the total still counts every one", async () => {
    expect((await approve(founder.client, 3, 1)).error).toBeNull();
    expect((await reserve()).error).toBeNull();
    expect((await reserve()).error?.message).toContain("founder_test_daily_cap");
    // Yesterday's request no longer counts toward today, but still toward the total.
    sqlNoTriggers(`update public.founder_ai_test_requests set created_at = now() - interval '1 day' where user_id = '${founder.id}'`);
    expect((await reserve()).error).toBeNull();
    expect(committed()).toMatchObject({ total: 2 * SMART, day: SMART });
    expect((await reserve()).error?.message).toContain("founder_test_daily_cap");
    state.wipeRequests();
  });

  it("revoking stops the next reservation; a new approval supersedes; expiry ends it", async () => {
    expect((await approve(founder.client, 2, 2)).error).toBeNull();
    const t = (await ticket()).data as string;
    expect((await founder.client.rpc("admin_revoke_founder_ai_test", { p_reason: "Integration: stop now" })).error).toBeNull();
    expect((await reserveWith(t)).error?.message).toContain("founder_test_not_approved");
    expect((await ticket()).error?.message).toContain("founder_test_not_approved");
    expect(sql(`select count(*) from public.admin_audit_logs where action = 'founder_ai_test.revoke' and actor_id = '${founder.id}'`)).toEqual([["1"]]);
    // Approval rows can't be edited or removed (only revocation or supersession, once).
    expect(() => sql(`update public.founder_ai_test_approvals set total_cap_micros = 25000000 where approved_by = '${founder.id}'`)).toThrow(/append-only/);
    expect(() => sql(`delete from public.founder_ai_test_approvals where approved_by = '${founder.id}'`)).toThrow(/append-only/);
    expect(() => sql(`update public.founder_ai_test_approvals set revoked_at = null where approved_by = '${founder.id}' and revoked_at is not null`)).toThrow(/append-only/);
    // An approval that has ended no longer counts.
    expect((await approve(founder.client, 2, 2)).error).toBeNull();
    expect((await ticket()).error).toBeNull();
    sqlNoTriggers(`update public.founder_ai_test_approvals set approved_at = now() - interval '2 days', expires_at = now() - interval '1 second' where revoked_at is null and superseded_at is null and approved_by = '${founder.id}'`);
    expect((await ticket()).error?.message).toContain("founder_test_not_approved");
  });

  it("approvals made at the same moment leave exactly one in force", async () => {
    const results = await Promise.all(Array.from({ length: 8 }, () => approve(founder.client, 2, 2)));
    for (const r of results) expect(r.error).toBeNull();
    expect(sql(`select count(*) from public.founder_ai_test_approvals where approved_by = '${founder.id}' and revoked_at is null and superseded_at is null and expires_at > now()`)).toEqual([["1"]]);
  });

  it("requests at the same moment never pass the total cap: 30 at once with $2.00 approved gives exactly 3", async () => {
    expect((await approve(founder.client, 2, 2)).error).toBeNull();
    state.wipeRequests();
    const tickets = await Promise.all(Array.from({ length: 30 }, async () => (await ticket()).data as string));
    const results = await Promise.all(tickets.map((t) => reserveWith(t)));
    expect(results.filter((r) => !r.error)).toHaveLength(3);
    expect(results.filter((r) => r.error?.message.includes("founder_test_total_cap"))).toHaveLength(27);
    expect(committed().total).toBe(3 * SMART);
    expect(committed().total).toBeLessThanOrEqual(2_000_000);
    state.wipeRequests();
  });

  it("a mixed burst over both assistants and both tiers stays within the total cap", async () => {
    const routes = [
      { p_assistant: "coach", p_kind: "chat", p_tier: "smart" },
      { p_assistant: "coach", p_kind: "chat", p_tier: "fast" },
      { p_assistant: "coach", p_kind: "plan", p_tier: "smart" },
      { p_assistant: "biblical", p_kind: "bible_study", p_tier: "smart" },
      { p_assistant: "biblical", p_kind: "bible_study", p_tier: "fast" },
    ];
    const tickets = await Promise.all(Array.from({ length: 40 }, async () => (await ticket()).data as string));
    const results = await Promise.all(tickets.map((t, i) => reserveWith(t, routes[i % routes.length])));
    expect(results.filter((r) => !r.error).length).toBeGreaterThan(0);
    for (const r of results.filter((x) => x.error)) expect(r.error!.message).toMatch(/founder_test_(total|daily)_cap/);
    expect(committed().total).toBeLessThanOrEqual(2_000_000);
    expect(Number(sql(`select coalesce(sum(held_micros), 0) from public.founder_ai_test_requests`)[0]![0])).toBe(committed().total);
    state.wipeRequests();
  });

  it("a burst against the daily cap stays within it", async () => {
    expect((await approve(founder.client, 10, 1)).error).toBeNull();
    const tickets = await Promise.all(Array.from({ length: 30 }, async () => (await ticket()).data as string));
    const results = await Promise.all(tickets.map((t, i) => reserveWith(t, { p_tier: i % 2 ? "fast" : "smart" })));
    expect(results.filter((r) => !r.error).length).toBeGreaterThan(0);
    for (const r of results.filter((x) => x.error)) expect(r.error!.message).toContain("founder_test_daily_cap");
    expect(committed().day).toBeLessThanOrEqual(1_000_000);
    state.wipeRequests();
  });

  it("a Pro member's own reservations are untouched: not marked, no founder row", async () => {
    const r = (await svc.rpc("reserve_ai_usage", { p_user_id: proMember.id, p_kind: "chat", p_tier: "fast", p_chat_limit: 150, p_plan_limit: 4, p_smart_limit: 10, p_per_minute: 6, p_estimate_micros: 3_400, p_user_budget_micros: 1_900_000, p_global_budget_micros: HUGE, p_max_inflight_user: 2, p_max_inflight_global: 1_000, p_inflight_seconds: 180, p_fast_estimate_micros: 3_400, p_global_daily_budget_micros: HUGE, p_route_reason: "feature" })) as unknown as Reply;
    expect(r.error).toBeNull();
    const id = (r.data as { usage_id: string }[])[0]!.usage_id;
    const { data } = await svc.from("ai_usage_events").select("founder_test, reserved_micros").eq("id", id).single();
    expect(data).toEqual({ founder_test: false, reserved_micros: 3_400 });
    expect(sql(`select count(*) from public.founder_ai_test_requests where usage_id = '${id}'`)).toEqual([["0"]]);
    await svc.rpc("release_ai_usage", { p_usage_id: id, p_charge_micros: 0, p_failure_kind: "timeout" });
  });

  it("an approval covers only the administrator who made it", async () => {
    expect((await approve(founder.client, 2, 2)).error).toBeNull();
    state.wipeRequests();
    // A second administrator on the tester list, with two-step sign-in, can't spend under the founder's approval.
    const before = ticketCount();
    expect((await ticket(otherAdmin.client)).error?.message).toContain("founder_test_not_approved");
    expect(ticketCount()).toBe(before);
    const st = (await otherAdmin.client.rpc("founder_ai_test_status")).data as Record<string, unknown>[];
    expect(st[0]).toMatchObject({ eligible: true, reason: "not_approved", total_micros: null });
    // A ticket the founder holds is refused once someone else's approval has replaced the founder's.
    const t = (await ticket()).data as string;
    expect((await approve(otherAdmin.client, 2, 2)).error).toBeNull();
    expect((await reserveWith(t)).error?.message).toContain("founder_test_not_approved");
    expect((await ticket()).error?.message).toContain("founder_test_not_approved");
    expect(requestCount()).toBe(0);
    // The founder's own new approval is theirs again.
    expect((await approve(founder.client, 2, 2)).error).toBeNull();
    expect((await reserve({ p_tier: "fast" })).error).toBeNull();
    state.wipeRequests();
  });

  const STOPPED = "Stopped automatically: a request cost more than it held";
  const finalizeAt = (usageId: string, cost: number) =>
    svc.rpc("finalize_ai_usage", { p_usage_id: usageId, p_model: "test-model", p_input_tokens: 1, p_output_tokens: 1, p_cost_micros: cost, p_cache_read_tokens: 0, p_cache_write_tokens: 0, p_no_cache_cost_micros: cost });
  const inForce = () => sql(`select id from public.founder_ai_test_approvals where revoked_at is null and superseded_at is null`).map((r) => r[0]!);
  const autoStops = (reservedUnder: string) => sql(`select coalesce(entity_id, ''), details ->> 'stopped', details ->> 'settled_micros' from public.admin_audit_logs where action = 'founder_ai_test.auto_stop' and details ->> 'reserved_under' = '${reservedUnder}'`);

  it("a request that costs more than it held stops the approval in force, even one made while it ran (finalize path)", async () => {
    expect((await approve(founder.client, 2, 2)).error).toBeNull();
    const [x] = inForce();
    const a = row(await reserve({ p_tier: "fast" }));
    // The founder approves new caps while the request is still running: the request's own approval is superseded.
    expect((await approve(founder.client, 2, 1)).error).toBeNull();
    const [y] = inForce();
    expect(y).not.toBe(x);
    expect((await finalizeAt(a.usage_id, 500_000)).error).toBeNull();
    expect(sql(`select settled_micros from public.founder_ai_test_requests where id = '${a.request_id}'`)).toEqual([["500000"]]);
    expect(sql(`select revoke_reason from public.founder_ai_test_approvals where id = '${y}'`)).toEqual([[STOPPED]]);
    expect(inForce()).toEqual([]);
    expect(autoStops(x!)).toEqual([[y, "1", "500000"]]);
    expect((await ticket()).error?.message).toContain("founder_test_not_approved");
    state.wipeRequests();
  });

  it("the same on the failure path (release_founder_ai_test), and after a Stop now followed by a new approval", async () => {
    expect((await approve(founder.client, 2, 2)).error).toBeNull();
    const [x] = inForce();
    const b = row(await reserve({ p_tier: "fast" }));
    expect((await approve(founder.client, 2, 1)).error).toBeNull();
    const [y] = inForce();
    expect((await svc.rpc("release_founder_ai_test", { p_usage_id: b.usage_id, p_charge_micros: 400_000, p_failure_kind: "rerouted" })).error).toBeNull();
    expect(sql(`select settled_micros from public.founder_ai_test_requests where id = '${b.request_id}'`)).toEqual([["400000"]]);
    expect(sql(`select revoke_reason from public.founder_ai_test_approvals where id = '${y}'`)).toEqual([[STOPPED]]);
    expect(autoStops(x!)).toEqual([[y, "1", "400000"]]);
    expect((await ticket()).error?.message).toContain("founder_test_not_approved");
    state.wipeRequests();

    // Stopped by hand while it ran, then approved again: the new approval is the one stopped.
    expect((await approve(founder.client, 2, 2)).error).toBeNull();
    const [x2] = inForce();
    const c = row(await reserve({ p_tier: "fast" }));
    expect((await founder.client.rpc("admin_revoke_founder_ai_test", { p_reason: "Integration: stop while running" })).error).toBeNull();
    expect((await approve(founder.client, 2, 2)).error).toBeNull();
    const [y2] = inForce();
    expect((await finalizeAt(c.usage_id, 45_000)).error).toBeNull();
    expect(sql(`select revoke_reason from public.founder_ai_test_approvals where id = '${y2}'`)).toEqual([[STOPPED]]);
    expect(autoStops(x2!)).toEqual([[y2, "1", "45000"]]);
    state.wipeRequests();
  });

  it("an over-run with no approval in force is still audited, saying nothing was stopped", async () => {
    expect((await approve(founder.client, 2, 2)).error).toBeNull();
    const [x] = inForce();
    const d = row(await reserve({ p_tier: "fast" }));
    expect((await founder.client.rpc("admin_revoke_founder_ai_test", { p_reason: "Integration: stop before it settles" })).error).toBeNull();
    expect(inForce()).toEqual([]);
    expect((await finalizeAt(d.usage_id, 100_000)).error).toBeNull();
    expect(autoStops(x!)).toEqual([["", "0", "100000"]]);
    // The approval stopped by hand keeps the reason it was stopped with.
    expect(sql(`select revoke_reason from public.founder_ai_test_approvals where id = '${x}'`)).toEqual([["Integration: stop before it settles"]]);
    // A request settled within its hold stops nothing and writes no audit row.
    expect((await approve(founder.client, 2, 2)).error).toBeNull();
    const [y] = inForce();
    const e = row(await reserve({ p_tier: "fast" }));
    expect((await finalizeAt(e.usage_id, 29_000)).error).toBeNull();
    expect(inForce()).toEqual([y]);
    expect(autoStops(y!)).toEqual([]);
    state.wipeRequests();
  });

  it("the automatic stop waits for the founder testing lock that approving, revoking and reserving take", async () => {
    expect((await approve(founder.client, 2, 2)).error).toBeNull();
    const [x] = inForce();
    const a = row(await reserve({ p_tier: "fast" }));
    // Another session holds the lock for two seconds (as an approval or a reservation in progress would).
    const name = `founder-lock-${a.request_id}`;
    const holder = spawn("psql", [DB_URL, "-X", "-q", "-v", "ON_ERROR_STOP=1", "-c", "begin; select pg_advisory_xact_lock(hashtextextended('founder_ai_test', 0)); select pg_sleep(2); commit;"], { env: { ...process.env, PGAPPNAME: name }, stdio: "ignore" });
    const done = new Promise<number | null>((resolve) => holder.on("exit", resolve));
    const t0 = Date.now();
    while (sql(`select count(*) from pg_stat_activity where application_name = '${name}' and query like '%pg_sleep%' and state = 'active'`)[0]![0] !== "1") {
      expect(Date.now() - t0).toBeLessThan(10_000);
      await new Promise((r) => setTimeout(r, 20));
    }
    const started = Date.now();
    expect((await finalizeAt(a.usage_id, 100_000)).error).toBeNull();
    const waited = Date.now() - started;
    expect(await done).toBe(0);
    // It ran only once the lock was let go, and then stopped the approval in force.
    expect(waited).toBeGreaterThanOrEqual(1_000);
    expect(autoStops(x!)).toEqual([[x, "1", "100000"]]);
    state.wipeRequests();
  });

  it("a failure released with no kind given is settled at no less than its hold", async () => {
    expect((await approve(founder.client, 2, 2)).error).toBeNull();
    const a = row(await reserve({ p_tier: "fast" }));
    expect((await svc.rpc("release_founder_ai_test", { p_usage_id: a.usage_id, p_charge_micros: 0, p_failure_kind: null })).error).toBeNull();
    expect(sql(`select status, settled_micros, failure_kind from public.founder_ai_test_requests where id = '${a.request_id}'`)).toEqual([["settled", String(FAST), "unknown"]]);
    const b = row(await reserve({ p_tier: "fast" }));
    expect((await svc.rpc("release_founder_ai_test", { p_usage_id: b.usage_id, p_charge_micros: 1_000 })).error).toBeNull();
    expect(sql(`select status, settled_micros, failure_kind from public.founder_ai_test_requests where id = '${b.request_id}'`)).toEqual([["settled", String(FAST), "unknown"]]);
    // Within its hold, nothing is stopped.
    expect(inForce()).toHaveLength(1);
    state.wipeRequests();
  });

  it("removal from the tester list takes effect at the reservation: a ticket taken before it is refused", async () => {
    expect((await approve(founder.client, 2, 2)).error).toBeNull();
    const before = requestCount();
    const t = (await ticket()).data as string;
    const t2 = (await ticket()).data as string;
    expect(t).toBeTruthy();
    expect(t2).toBeTruthy();
    expect((await svc.from("ai_live_testers").delete().eq("user_id", founder.id)).error).toBeNull();
    try {
      const r = await reserveWith(t, { p_tier: "fast" });
      expect(r.error?.message).toContain("founder_test_not_eligible: not_tester");
      expect(requestCount()).toBe(before);
      // An entry that has ended counts as removed.
      expect((await svc.from("ai_live_testers").insert({ user_id: founder.id, note: "Integration: founder test account", expires_at: new Date(Date.now() + 60_000).toISOString() })).error).toBeNull();
      sql(`update public.ai_live_testers set expires_at = now() - interval '1 second' where user_id = '${founder.id}'`);
      expect((await reserveWith(t2, { p_tier: "fast" })).error?.message).toContain("founder_test_not_eligible: not_tester");
      expect(requestCount()).toBe(before);
    } finally {
      await svc.from("ai_live_testers").delete().eq("user_id", founder.id);
      expect((await svc.from("ai_live_testers").insert({ user_id: founder.id, note: "Integration: founder test account" })).error).toBeNull();
    }
    // Back on the list: a new ticket reserves again.
    expect((await reserve({ p_tier: "fast" })).error).toBeNull();
    state.wipeRequests();
  });

  it("the request table holds money and routing only: no text columns", () => {
    const cols = sql(`select column_name from information_schema.columns where table_schema = 'public' and table_name = 'founder_ai_test_requests' order by ordinal_position`).map((r) => r[0]);
    expect(cols).toEqual(["id", "approval_id", "user_id", "usage_id", "assistant", "kind", "tier", "model", "held_micros", "settled_micros", "status", "failure_kind", "latency_ms", "answer_source", "created_at", "settled_at"]);
  });
});
