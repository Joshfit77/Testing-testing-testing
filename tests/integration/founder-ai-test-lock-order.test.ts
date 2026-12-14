import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { spawn } from "node:child_process";
import { createTestUser, deleteTestUser, makeAdmin, serviceClient, snapshotAiBudgets, stackAvailable, type TestUser } from "./helpers";
import { approve, DB_URL, founderTestState, sql } from "./founder-ai-test-helpers";

/**
 * Founder live AI testing (migration 134): settling a request must never deadlock with the clean-up of stale holds that
 * every reservation runs, even for a request still open more than twice the in-flight time after it was reserved (here
 * 400 s with the server's 180 s, so the clean-up closes it).
 *
 * Each case lines the sessions up the way a deadlock needs them, waiting until each one is blocked before starting the
 * next, then lets go of the lock that holds them all back:
 * - a founder reservation, holding the founder testing lock and waiting for the founder's own account lock, against the
 *   settlement of the stale request through the function the server uses (finalize over its hold; release at no charge;
 *   release over its hold);
 * - a member's reservation, whose clean-up holds the app-wide budget lock, against a founder settlement held up between
 *   the usage row and that lock.
 * Before the founder settlement functions took the founder lock, the account lock and the app-wide lock before the usage
 * row, one of the two sessions was ended with "deadlock detected" in each case. A request that is still open when the
 * clean-up reaches it is closed there at its hold; its over-run is then never seen (FOUNDER-LIVE-TESTING.md, Settlement).
 *
 * The clean-up closes every stale hold in the database, so each case first checks that no one else's hold is stale and
 * stops if one is (it never closes another suite's holds).
 */
const available = await stackAvailable();

const FAST = 30_000;
const OVER = 50_000;

type Done = { code: number | null; out: string };

describe.skipIf(!available)("founder live AI testing: settlement never deadlocks with the stale-hold clean-up", async () => {
  const { settlementRpc } = await import("@/server/services/ai-coach");
  const svc = serviceClient();
  const users: TestUser[] = [];
  const restores: (() => Promise<void>)[] = [];
  let founder: TestUser;
  let member: TestUser;
  let state: ReturnType<typeof founderTestState>;
  // The app-wide budgets as they are, passed unchanged (a reservation writes the budget it is given).
  let monthBudget = "";
  let dayBudget = "";
  let seq = 0;

  const ticket = async () => {
    const t = await founder.client.rpc("founder_ai_test_ticket");
    expect(t.error).toBeNull();
    return t.data as string;
  };
  const reserveSql = (t: string) =>
    `select usage_id from public.reserve_founder_ai_test(p_ticket => '${t}', p_user => '${founder.id}', p_assistant => 'coach', p_kind => 'chat', p_tier => 'fast', ` +
    `p_per_minute => 100000, p_global_budget_micros => ${monthBudget}, p_max_inflight_user => 100000, p_max_inflight_global => 1000000, p_inflight_seconds => 180, ` +
    `p_global_daily_budget_micros => ${dayBudget}, p_route_reason => 'feature', p_deployment_ceiling_micros => 25000000)`;
  const memberReserveSql = () =>
    `select usage_id from public.reserve_ai_usage(p_user_id => '${member.id}', p_kind => 'chat', p_tier => 'fast', p_chat_limit => 100000, p_plan_limit => 100000, ` +
    `p_smart_limit => 100000, p_per_minute => 100000, p_estimate_micros => 1000, p_user_budget_micros => 1000000000, p_global_budget_micros => ${monthBudget}, ` +
    `p_max_inflight_user => 100, p_max_inflight_global => 1000000, p_inflight_seconds => 180, p_fast_estimate_micros => 1000, ` +
    `p_global_daily_budget_micros => ${dayBudget}, p_route_reason => 'feature')`;
  const finalizeSql = (u: string, cost: number) =>
    `select count(*) from public.${settlementRpc("finalize", true)}(p_usage_id => '${u}', p_model => 'test-model', p_input_tokens => 10, p_output_tokens => 10, ` +
    `p_cost_micros => ${cost}, p_cache_read_tokens => 0, p_cache_write_tokens => 0, p_no_cache_cost_micros => ${cost})`;
  const releaseSql = (u: string, charge: number) =>
    `select count(*) from public.${settlementRpc("release", true)}(p_usage_id => '${u}', p_charge_micros => ${charge}, p_failure_kind => 'provider_error')`;

  /** A psql session of its own (its own transaction), named so its waits can be seen in pg_stat_activity. */
  const session = (app: string, query: string): Promise<Done> =>
    new Promise((resolve) => {
      const p = spawn("psql", [DB_URL, "-X", "-q", "-At", "-v", "ON_ERROR_STOP=1", "-c", `set statement_timeout = '25s'; ${query}`], { env: { ...process.env, PGAPPNAME: app } });
      let out = "";
      p.stdout.on("data", (d) => (out += String(d)));
      p.stderr.on("data", (d) => (out += String(d)));
      p.on("close", (code) => resolve({ code, out }));
    });
  /** Waits until the session is sleeping (holding its locks) or blocked on a lock. */
  const waitFor = async (app: string, what: "sleeping" | "blocked") => {
    const t0 = Date.now();
    for (;;) {
      const [r] = sql(`select coalesce(wait_event_type, ''), coalesce(wait_event, '') from pg_stat_activity where application_name = '${app}' and state = 'active'`);
      if (r && (what === "sleeping" ? r[1] === "PgSleep" : r[0] === "Lock")) return;
      if (Date.now() - t0 > 10_000) throw new Error(`${app} never got ${what}`);
      await new Promise((res) => setTimeout(res, 20));
    }
  };
  /** Ends a holder: its transaction is rolled back and its locks let go. */
  const letGo = (app: string) => sql(`select pg_cancel_backend(pid) from pg_stat_activity where application_name = '${app}'`);
  const holdFor = (app: string, lock: string) => session(app, `begin; ${lock}; select pg_sleep(20); commit;`);

  /** A founder request reserved now, then made to look 400 s old: stale for the clean-up (twice 180 s). */
  const staleHolds = (except = "00000000-0000-0000-0000-000000000000") =>
    Number(sql(`select count(*) from public.ai_usage_events where finalized_at is null and created_at < now() - interval '355 seconds' and id <> '${except}'`)[0]![0]);
  const noOtherStaleHolds = (except?: string) => {
    const others = staleHolds(except);
    if (others > 0) throw new Error(`${others} other open hold(s) older than the clean-up's limit: not running, so they aren't closed here`);
  };
  const staleRequest = async () => {
    noOtherStaleHolds();
    const out = sql(reserveSql(await ticket()));
    const usage = out[0]![0]!;
    sql(`update public.ai_usage_events set created_at = now() - interval '400 seconds' where id = '${usage}'`);
    noOtherStaleHolds(usage);
    return usage;
  };
  const request = (usage: string) => sql(`select status, settled_micros, failure_kind from public.founder_ai_test_requests where usage_id = '${usage}'`)[0];
  const inForce = () => sql(`select id from public.founder_ai_test_approvals where revoked_at is null and superseded_at is null`).map((r) => r[0]!);
  const autoStops = (approval: string) => Number(sql(`select count(*) from public.admin_audit_logs where action = 'founder_ai_test.auto_stop' and details ->> 'reserved_under' = '${approval}'`)[0]![0]);
  const noDeadlock = (...done: Done[]) => {
    for (const d of done) {
      expect(d.out).not.toContain("deadlock detected");
      expect(d.code, d.out).toBe(0);
    }
  };
  /** Closes the holds a case left open (within their hold, so nothing is stopped). */
  const closeOpen = (userId: string) => {
    for (const [u] of sql(`select id from public.ai_usage_events where user_id = '${userId}' and finalized_at is null`)) sql(`select count(*) from public.finalize_ai_usage('${u}', 'test-model', 1, 1, 1000)`);
  };

  beforeAll(async () => {
    state = founderTestState(() => users.map((u) => u.id));
    restores.push(await snapshotAiBudgets());
    // The 400-second-old request settles in its own day and month, which may be the previous ones just after midnight.
    const earlier = new Date(Date.now() - 600_000);
    if (earlier.toISOString().slice(0, 10) !== new Date().toISOString().slice(0, 10)) restores.push(await snapshotAiBudgets(earlier));
    [founder, member] = (await Promise.all(["fat-lock-founder", "fat-lock-member"].map((l) => createTestUser(l)))) as [TestUser, TestUser];
    users.push(founder, member);
    await makeAdmin(founder);
    expect((await svc.from("ai_live_testers").insert({ user_id: founder.id, note: "Integration: founder lock-order account" })).error).toBeNull();
    sql(`insert into public.ai_budget_months (month, budget_micros) values (date_trunc('month', now() at time zone 'utc')::date, 100000000) on conflict (month) do nothing`);
    [[monthBudget]] = sql(`select budget_micros from public.ai_budget_months where month = date_trunc('month', now() at time zone 'utc')::date`) as [[string]];
    dayBudget = sql(`select budget_micros from public.ai_budget_days where day = (now() at time zone 'utc')::date`)[0]?.[0] ?? "null";
  });

  afterAll(async () => {
    if (founder) closeOpen(founder.id);
    if (member) closeOpen(member.id);
    state?.restore(users.map((u) => u.id));
    for (const r of restores.reverse()) await r();
    await Promise.all(users.map((u) => deleteTestUser(u)));
  });

  // A founder reservation holds the founder testing lock and waits for the founder's account lock (held by another
  // session, as the founder's own member request would); the settlement of the stale request starts meanwhile.
  const againstReservation = async (settle: (usage: string) => string) => {
    expect((await approve(founder.client, 2, 2)).error).toBeNull();
    const [approval] = inForce();
    const usage = await staleRequest();
    const tag = `${process.pid}-${++seq}`;
    const holder = holdFor(`fat-lock-hold-${tag}`, `select pg_advisory_xact_lock(hashtextextended('ai_usage:${founder.id}', 0))`);
    await waitFor(`fat-lock-hold-${tag}`, "sleeping");
    const reservation = session(`fat-lock-reserve-${tag}`, reserveSql(await ticket()));
    await waitFor(`fat-lock-reserve-${tag}`, "blocked");
    const settlement = session(`fat-lock-settle-${tag}`, settle(usage));
    await waitFor(`fat-lock-settle-${tag}`, "blocked");
    letGo(`fat-lock-hold-${tag}`);
    const [r, s] = await Promise.all([reservation, settlement]);
    await holder;
    noDeadlock(r, s);
    // The reservation went first: its clean-up closed the stale request at its hold; the settlement then found it closed.
    expect(r.out.trim()).toMatch(/^[0-9a-f-]{36}$/);
    expect(s.out.trim()).toBe("0");
    expect(request(usage)).toEqual(["settled", String(FAST), "released"]);
    expect(sql(`select count(*) from public.ai_usage_events where id = '${usage}'`)).toEqual([["0"]]);
    expect(inForce()).toEqual([approval]);
    expect(autoStops(approval!)).toBe(0);
    closeOpen(founder.id);
    state.wipeRequests();
  };

  it("finalize over its hold, against a founder reservation's clean-up", async () => {
    await againstReservation((u) => finalizeSql(u, OVER));
  });

  it("release at no charge, against a founder reservation's clean-up", async () => {
    await againstReservation((u) => releaseSql(u, 0));
  });

  it("release over its hold, against a founder reservation's clean-up", async () => {
    await againstReservation((u) => releaseSql(u, OVER));
  });

  // A member's reservation: its clean-up holds the app-wide budget lock while it closes stale holds. The founder
  // settlement is held up by another session holding the founder request row (as a slow statement would), after the
  // point where it would hold the usage row if it took that before the app-wide lock.
  const againstMemberReservation = async (settle: (usage: string) => string) => {
    expect((await approve(founder.client, 2, 2)).error).toBeNull();
    const [approval] = inForce();
    const usage = await staleRequest();
    const tag = `${process.pid}-${++seq}`;
    const holder = holdFor(`fat-lock-hold-${tag}`, `select 1 from public.founder_ai_test_requests where usage_id = '${usage}' for update`);
    await waitFor(`fat-lock-hold-${tag}`, "sleeping");
    const settlement = session(`fat-lock-settle-${tag}`, settle(usage));
    await waitFor(`fat-lock-settle-${tag}`, "blocked");
    const reservation = session(`fat-lock-member-${tag}`, memberReserveSql());
    await waitFor(`fat-lock-member-${tag}`, "blocked");
    letGo(`fat-lock-hold-${tag}`);
    const [s, r] = await Promise.all([settlement, reservation]);
    await holder;
    noDeadlock(r, s);
    // The settlement went first and closed the request itself; the member's reservation then had nothing stale to close.
    expect(r.out.trim()).toMatch(/^[0-9a-f-]{36}$/);
    expect(sql(`select count(*) from public.ai_usage_events where id = '${usage}' and finalized_at is null`)).toEqual([["0"]]);
    closeOpen(member.id);
    return { usage, approval: approval! };
  };

  it("finalize over its hold, against a member reservation's clean-up: recorded in full and the approval stopped", async () => {
    const { usage, approval } = await againstMemberReservation((u) => finalizeSql(u, OVER));
    expect(request(usage)).toEqual(["settled", String(OVER), ""]);
    expect(inForce()).toEqual([]);
    expect(autoStops(approval)).toBe(1);
    state.wipeRequests();
  });

  it("release at no charge, against a member reservation's clean-up", async () => {
    const { usage, approval } = await againstMemberReservation((u) => releaseSql(u, 0));
    expect(request(usage)).toEqual(["settled", "0", "provider_error"]);
    expect(inForce()).toEqual([approval]);
    state.wipeRequests();
  });
});
