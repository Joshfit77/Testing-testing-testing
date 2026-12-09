import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { EXPECTED_COST_MICROS, expectedCostMicros } from "@/lib/domain/ai-economics";
import { createTestUser, deleteTestUser, serviceClient, snapshotAiBudgets, stackAvailable, type TestUser } from "./helpers";

const available = await stackAvailable();

/**
 * Many AI requests reserved at the same moment cannot spend past a limit (reserve_ai_usage, migrations 066, 068, 081
 * and 108). The other suites check each limit one request at a time (ai-budget.test.ts) or the app-wide daily limit with
 * six requests at once (ai-daily-budget.test.ts). Here every request of a burst is sent in parallel (Promise.all), so
 * each check must hold under the database's locks (the member's own, then the app-wide one): the member's monthly
 * budget, the larger-model rule with the deep-study hold, the monthly allowance, the app-wide monthly budget, and the
 * requests-in-flight limits for one member and for the whole app. After each burst, what the database holds (spent plus
 * reserved) is read back and compared with the limit. The month's and the day's app-wide figures are put back afterwards.
 */
describe.skipIf(!available)("AI reservations sent at the same moment", () => {
  const svc = serviceClient();
  const month = `${new Date().toISOString().slice(0, 7)}-01`;
  const HUGE = 1_000_000_000_000;
  let members: TestUser[] = [];
  let restoreBudgets: () => Promise<void> = async () => {};

  type Reply = { data: unknown; error: { message: string } | null };
  const reserve = (user: TestUser, over: Record<string, unknown> = {}) =>
    svc.rpc("reserve_ai_usage", {
      p_user_id: user.id,
      p_kind: "chat",
      p_tier: "fast",
      p_chat_limit: 100_000,
      p_plan_limit: 100,
      p_smart_limit: 100,
      p_per_minute: 100_000,
      p_estimate_micros: 1_000,
      p_user_budget_micros: HUGE,
      p_global_budget_micros: HUGE,
      p_global_daily_budget_micros: HUGE,
      p_max_inflight_user: 100_000,
      p_max_inflight_global: 1_000_000,
      p_inflight_seconds: 180,
      ...over,
    }) as unknown as Promise<Reply>;
  const ok = (rs: Reply[]) => rs.filter((r) => !r.error);
  const refusedWith = (rs: Reply[], code: string) => rs.filter((r) => r.error?.message.includes(code));
  const tierOf = (r: Reply) => (r.data as { model_tier: string }[])[0]!.model_tier;
  const clear = async (users: TestUser[]) => {
    for (const u of users) await svc.from("ai_usage_events").delete().eq("user_id", u.id);
  };
  /** What the database counts against a member this month: real cost when finished, the hold while running. */
  const memberTotal = async (u: TestUser) => {
    const { data } = await svc.from("ai_usage_events").select("reserved_micros, cost_micros, finalized_at").eq("user_id", u.id);
    return (data ?? []).reduce((a, r) => a + Number(r.finalized_at ? r.cost_micros : r.reserved_micros), 0);
  };
  const monthRow = async () => (await svc.from("ai_budget_months").select("budget_micros, spent_micros, reserved_micros").eq("month", month).single()).data!;
  /** A member who has already spent `micros` this month (one finished request). */
  const spent = async (u: TestUser, micros: number) => {
    const { error } = await svc.from("ai_usage_events").insert({ user_id: u.id, kind: "chat", model_tier: "fast", reserved_micros: micros, cost_micros: micros, finalized_at: new Date().toISOString() });
    expect(error).toBeNull();
  };

  beforeAll(async () => {
    members = await Promise.all(Array.from({ length: 8 }, (_, i) => createTestUser(`concurrent-${i}`)));
    restoreBudgets = await snapshotAiBudgets();
  });
  afterAll(async () => {
    await clear(members);
    await restoreBudgets();
    await Promise.all(members.map((m) => deleteTestUser(m)));
  });

  it("one member near their monthly budget: 40 requests at once reserve no more than the budget has left", async () => {
    const [m] = members;
    await clear(members);
    const budget = 1_400_000;
    await spent(m!, 1_100_000);
    const hold = 30_000;
    const rs = await Promise.all(Array.from({ length: 40 }, () => reserve(m!, { p_estimate_micros: hold, p_user_budget_micros: budget })));
    // $0.30 left at $0.03 each: exactly 10 are granted, whatever order they arrive in.
    expect(ok(rs)).toHaveLength(10);
    expect(refusedWith(rs, "ai_budget_user")).toHaveLength(30);
    expect(await memberTotal(m!)).toBe(1_100_000 + 10 * hold);
    expect(await memberTotal(m!)).toBeLessThanOrEqual(budget);
  });

  it("the larger-model rule holds under a burst: deep studies at their $0.30 hold, the allowance and the budget all hold", async () => {
    const [m] = members;
    await clear(members);
    const budget = 1_400_000;
    const deepHold = expectedCostMicros("bible_study", "smart");
    const standard = EXPECTED_COST_MICROS.chat_fast;
    const chatLimit = 12;
    await spent(m!, 700_000);
    const rs = await Promise.all(
      Array.from({ length: 20 }, () =>
        reserve(m!, { p_kind: "bible_study", p_tier: "smart", p_estimate_micros: deepHold, p_fast_estimate_micros: standard, p_user_budget_micros: budget, p_chat_limit: chatLimit, p_smart_limit: 10 }),
      ),
    );
    // The same rule, applied one request at a time (the order of identical requests does not matter): a deep study runs
    // on the larger model only while spending + its hold + a standard hold for every request left fits the budget;
    // otherwise on the everyday model at the standard hold; and never past the monthly allowance or the budget.
    let total = 1;
    let held = 700_000;
    let larger = 0;
    let everyday = 0;
    for (let i = 0; i < 20 && total < chatLimit; i++) {
      const left = Math.max(0, chatLimit - total - 1);
      if (held + deepHold + left * standard <= budget) {
        larger++;
        held += deepHold;
      } else if (held + standard <= budget) {
        everyday++;
        held += standard;
      } else break;
      total++;
    }
    const granted = ok(rs);
    expect(granted.filter((r) => tierOf(r) === "smart")).toHaveLength(larger);
    expect(granted.filter((r) => tierOf(r) === "fast")).toHaveLength(everyday);
    expect(larger).toBe(2);
    expect(granted).toHaveLength(chatLimit - 1);
    expect(refusedWith(rs, "ai_quota")).toHaveLength(20 - (chatLimit - 1));
    expect(await memberTotal(m!)).toBe(held);
    expect(await memberTotal(m!)).toBeLessThanOrEqual(budget);
  });

  it("the app-wide monthly budget: 8 members sending 6 requests each at once reserve no more than the budget has left", async () => {
    await clear(members);
    const budget = 1_000_000;
    await svc.from("ai_budget_months").upsert({ month, budget_micros: budget, spent_micros: 600_000, reserved_micros: 0 });
    const hold = 25_000;
    const rs = await Promise.all(members.flatMap((m) => Array.from({ length: 6 }, () => reserve(m, { p_estimate_micros: hold, p_global_budget_micros: budget }))));
    // $0.40 left at $0.025 each: exactly 16 of the 48.
    expect(ok(rs)).toHaveLength(16);
    expect(refusedWith(rs, "ai_budget_global")).toHaveLength(32);
    const row = await monthRow();
    expect(Number(row.reserved_micros)).toBe(16 * hold);
    expect(Number(row.spent_micros) + Number(row.reserved_micros)).toBeLessThanOrEqual(budget);
    // The holds recorded against members add up to what the month holds.
    const totals = await Promise.all(members.map((m) => memberTotal(m)));
    expect(totals.reduce((a, b) => a + b, 0)).toBe(16 * hold);
  });

  it("one member's requests in flight: 20 at once with a limit of 2 start exactly 2", async () => {
    const [m] = members;
    await clear(members);
    await svc.from("ai_budget_months").upsert({ month, budget_micros: HUGE, spent_micros: 0, reserved_micros: 0 });
    const rs = await Promise.all(Array.from({ length: 20 }, () => reserve(m!, { p_max_inflight_user: 2 })));
    expect(ok(rs)).toHaveLength(2);
    expect(refusedWith(rs, "ai_in_flight")).toHaveLength(18);
  });

  it("the app's requests in flight: 8 members at once with room for 3 more start exactly 3", async () => {
    await clear(members);
    // Whatever else is running in the test database right now, allow exactly three more requests across the app.
    const since = new Date(Date.now() - 170_000).toISOString();
    const { count } = await svc.from("ai_usage_events").select("id", { count: "exact", head: true }).is("finalized_at", null).gte("created_at", since);
    const cap = (count ?? 0) + 3;
    const rs = await Promise.all(members.map((m) => reserve(m, { p_max_inflight_global: cap })));
    expect(ok(rs)).toHaveLength(3);
    expect(refusedWith(rs, "ai_busy")).toHaveLength(5);
  });
});
