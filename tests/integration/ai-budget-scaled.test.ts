import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { startMockMessagesApi, type MockApi } from "../../scripts/ai-eval/mock-api";
import { createTestUser, deleteTestUser, grantPlan, serviceClient, snapshotAiBudgets, stackAvailable, type TestUser } from "./helpers";

/**
 * Migration 110 and the scaled app-wide budget (Phase 5, founder decision 5). count_ai_budget_members() counts the
 * members the app-wide budget has to cover (by has_ai_coach()'s rule, plus other members who used AI this month), keeps
 * the month's highest count, and is the server's alone. With AI_GLOBAL_BUDGET_MODE=scaled the coach passes the scaled
 * figure to reserve_ai_usage. The coach runs against a local stand-in for the AI provider (nothing reaches Anthropic).
 */
const api: MockApi = await startMockMessagesApi(() => ({ blocks: [{ type: "text", text: "Rest two to three minutes between heavy sets." }] }));
process.env.ANTHROPIC_BASE_URL = api.url;
process.env.ANTHROPIC_API_KEY ||= "integration-test-key";
vi.stubEnv("AI_RATE_LIMIT_PER_MINUTE", "1000");
const available = await stackAvailable();

describe.skipIf(!available)("scaled app-wide AI budget (count_ai_budget_members)", async () => {
  const svc = serviceClient();
  const month = `${new Date().toISOString().slice(0, 7)}-01`;
  let pro: TestUser;
  let legacy: TestUser;
  let plusOnly: TestUser;
  let expiredPro: TestUser;
  let freeUser: TestUser;
  let restoreBudgets: () => Promise<void>;
  let savedCounts: Record<string, unknown> | null = null;
  let freeHold: string | null = null;

  const count = async () => {
    const r = await svc.rpc("count_ai_budget_members");
    expect(r.error).toBeNull();
    const row = (r.data as { ai_plan_members: number; free_ai_members: number; month: string }[])[0]!;
    return { paid: Number(row.ai_plan_members), free: Number(row.free_ai_members), month: row.month };
  };
  // The month's stored peak, cleared so each check starts from what the database holds now.
  const resetPeak = () => svc.from("ai_budget_member_counts").delete().eq("month", month);

  beforeAll(async () => {
    restoreBudgets = await snapshotAiBudgets();
    savedCounts = (await svc.from("ai_budget_member_counts").select("*").eq("month", month).maybeSingle()).data;
    [pro, legacy, plusOnly, expiredPro, freeUser] = await Promise.all([
      createTestUser("scaled-pro"),
      createTestUser("scaled-legacy"),
      createTestUser("scaled-plus"),
      createTestUser("scaled-expired"),
      createTestUser("scaled-free"),
    ]);
    await svc.from("profiles").update({ ai_data_consent_at: new Date().toISOString() }).eq("id", pro.id);
  });
  afterAll(async () => {
    if (freeHold) await svc.rpc("release_ai_usage", { p_usage_id: freeHold, p_charge_micros: 0 });
    for (const u of [pro, freeUser]) if (u) await svc.from("ai_usage_events").delete().eq("user_id", u.id);
    await Promise.all([pro, legacy, plusOnly, expiredPro, freeUser].map((u) => deleteTestUser(u)));
    await resetPeak();
    if (savedCounts) await svc.from("ai_budget_member_counts").insert(savedCounts);
    await restoreBudgets();
    await api.close();
  });

  it("counts Pro and kept legacy AI terms, not Plus without AI or an expired Pro; Free members only once they use AI", async () => {
    await resetPeak();
    const before = await count();
    expect(before.month).toBe(month);

    await grantPlan(pro, "pro");
    await grantPlan(plusOnly, "plus");
    await svc.from("user_entitlements").upsert({ user_id: expiredPro.id, plan: "pro", source: "admin", valid_until: new Date(Date.now() - 86_400_000).toISOString() }, { onConflict: "user_id" });
    const subId = `sub_scaled_${legacy.id.slice(0, 8)}`;
    expect((await svc.from("subscriptions").insert({ user_id: legacy.id, stripe_subscription_id: subId, plan: "plus", status: "active", current_period_end: new Date(Date.now() + 20 * 86_400_000).toISOString() })).error).toBeNull();
    expect((await svc.from("legacy_plan_terms").insert({ stripe_subscription_id: subId, user_id: legacy.id, plan: "plus", ai_monthly_limit: 60, ai_plan_monthly_limit: 0, ai_smart_monthly_limit: 6 })).error).toBeNull();
    await grantPlan(legacy, "plus");

    const after = await count();
    expect(after.paid - before.paid).toBe(2);
    expect(after.free - before.free).toBe(0);

    // A Free member who uses AI this month is counted (at the Free budget); an open hold is enough.
    const r = await svc.rpc("reserve_ai_usage", {
      p_user_id: freeUser.id,
      p_kind: "bible_study",
      p_tier: "fast",
      p_chat_limit: 60,
      p_plan_limit: 0,
      p_smart_limit: 0,
      p_per_minute: 1000,
      p_estimate_micros: 2_000,
      p_user_budget_micros: 300_000,
      p_global_budget_micros: 1_000_000_000,
      p_max_inflight_user: 2,
      p_max_inflight_global: 1_000,
      p_inflight_seconds: 180,
      p_fast_estimate_micros: 3_400,
      p_global_daily_budget_micros: 1_000_000_000,
      p_route_reason: "feature",
    });
    expect(r.error).toBeNull();
    freeHold = String((r.data as { usage_id: string }[])[0]!.usage_id);
    expect((await count()).free - before.free).toBe(1);
  });

  it("keeps the month's highest count: members leaving mid-month don't shrink the budget", async () => {
    const peak = await count();
    // The legacy subscription ends and the Pro member is downgraded.
    await svc.from("subscriptions").update({ status: "canceled", current_period_end: new Date(Date.now() - 1000).toISOString() }).eq("user_id", legacy.id);
    await svc.from("user_entitlements").update({ plan: "free" }).eq("user_id", pro.id);
    expect((await count()).paid).toBe(peak.paid);
    // Without the stored peak, the live count is two lower: the legacy terms no longer apply once the subscription ends.
    await resetPeak();
    expect((await count()).paid).toBe(peak.paid - 2);
    await grantPlan(pro, "pro");
  });

  it("is the server's alone: members can neither call it nor read the counts", async () => {
    const asMember = await pro.client.rpc("count_ai_budget_members");
    expect(asMember.error).not.toBeNull();
    const read = await pro.client.from("ai_budget_member_counts").select("*");
    expect(read.data ?? []).toEqual([]);
    const write = await pro.client.from("ai_budget_member_counts").upsert({ month, ai_plan_members: 1_000_000, free_ai_members: 0 });
    expect(write.error).not.toBeNull();
  });

  it("in scaled mode the coach passes the scaled monthly and daily budget to the database", async () => {
    vi.stubEnv("AI_GLOBAL_BUDGET_MODE", "scaled");
    vi.stubEnv("AI_GLOBAL_HARD_CAP_USD", "100000");
    vi.stubEnv("AI_GLOBAL_MONTHLY_BUDGET_USD", "0.01");
    try {
      const { coachTurn } = await import("@/server/services/ai-coach");
      const { resetAiBudgetCountCache, aiBudgetConfig, defaultDailyBudgetMicros } = await import("@/server/services/ai-budget");
      const { appWideMonthlyBudget } = await import("@/lib/domain/ai-economics");
      const { AI_BUDGET_SETTING_DEFAULTS } = await import("@/lib/domain/ai-budget-settings");
      const { FREE_MEMBER_BUDGET_MICROS } = await import("@/lib/biblical-ai/config");
      resetAiBudgetCountCache();
      // Since migration 112 scaled mode counts paying members only (an admin grant is budgeted only up to T_cap, 0 by
      // default), so this member pays through Stripe.
      expect((await svc.from("subscriptions").insert({ user_id: pro.id, stripe_subscription_id: `sub_scaled_pro_${pro.id.slice(0, 8)}`, plan: "pro", status: "active", current_period_end: new Date(Date.now() + 20 * 86_400_000).toISOString() })).error).toBeNull();
      expect((await svc.from("user_entitlements").upsert({ user_id: pro.id, plan: "pro", source: "stripe" }, { onConflict: "user_id" })).error).toBeNull();
      // Start from no spend this month and today (earlier suites' spend is put back by snapshotAiBudgets afterwards), so
      // the small scaled figure isn't already used up.
      const today = new Date().toISOString().slice(0, 10);
      await svc.from("ai_budget_months").update({ spent_micros: 0, reserved_micros: 0 }).eq("month", month);
      await svc.from("ai_budget_days").update({ spent_micros: 0, reserved_micros: 0 }).eq("day", today);
      const { data: convo } = await svc.from("ai_conversations").insert({ user_id: pro.id, title: "Scaled budget" }).select("id").single();
      const result = await coachTurn({ supabase: pro.client, userId: pro.id, plan: "pro", conversationId: String(convo!.id), message: "How long should I rest?", mode: "chat" });
      expect(result).toBeTruthy();
      // The paid-only counts (migration 112) and the founder-approved formula, with the default u and caps (no settings row).
      const r = await svc.rpc("count_ai_budget_members_by_source");
      expect(r.error).toBeNull();
      const c = (r.data as { paid_members: number; granted_members: number; free_ai_members: number }[])[0]!;
      expect(Number(c.paid_members)).toBeGreaterThanOrEqual(1);
      const expected = appWideMonthlyBudget({
        floorMicros: 10_000,
        hardCapMicros: 100_000_000_000,
        memberMonthlyMicros: aiBudgetConfig().memberMonthlyMicros,
        paidMembers: Number(c.paid_members),
        utilisation: 1.2,
        freeMemberMonthlyMicros: FREE_MEMBER_BUDGET_MICROS,
        freeAiMembers: Number(c.free_ai_members),
        freeCap: AI_BUDGET_SETTING_DEFAULTS.freeCap,
        grantedMembers: Number(c.granted_members),
        grantedCap: AI_BUDGET_SETTING_DEFAULTS.grantedCap,
      }).micros;
      expect(expected).toBeGreaterThan(10_000);
      const m = await svc.from("ai_budget_months").select("budget_micros").eq("month", month).single();
      expect(Number(m.data!.budget_micros)).toBe(expected);
      const d = await svc.from("ai_budget_days").select("budget_micros").eq("day", today).single();
      expect(Number(d.data!.budget_micros)).toBe(Math.min(expected, defaultDailyBudgetMicros(expected)));
    } finally {
      vi.unstubAllEnvs();
      vi.stubEnv("AI_RATE_LIMIT_PER_MINUTE", "1000");
    }
  });
});
