import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { startMockMessagesApi, type MockApi } from "../../scripts/ai-eval/mock-api";
import { createTestUser, deleteTestUser, makeAdmin, serviceClient, snapshotAiBudgets, stackAvailable, type TestUser } from "./helpers";

/**
 * Migration 112: the app-wide AI budget's administrative controls, against the isolated local database.
 *  - ai_budget_settings and its audit: members cannot read or write them, an admin without a second factor (aal1) is an
 *    ordinary member, an admin at aal2 can change them only through the audited functions, and the audit is append-only;
 *  - count_ai_budget_members_by_source(): paid-only counting by source (Stripe, App Store, Google Play, legacy paid AI
 *    terms) versus admin grants, trials, sandbox purchases and testers, and Free members who used AI;
 *  - the emergency stop refuses an AI reservation in the database, and through the coach end to end;
 *  - concurrent administrator changes: no lost update, every applied change audited;
 *  - concurrent reservations never pass the budget resolveAiBudget works out from the settings;
 *  - fail-safe paths: without the deployment's hard cap a scaled row changes nothing.
 * The coach runs against a local stand-in for the AI provider (nothing reaches Anthropic). The settings row is removed
 * afterwards (the audit rows stay: they are append-only by design).
 */
const api: MockApi = await startMockMessagesApi(() => ({ blocks: [{ type: "text", text: "Rest two to three minutes between heavy sets." }] }));
process.env.ANTHROPIC_BASE_URL = api.url;
process.env.ANTHROPIC_API_KEY ||= "integration-test-key";
vi.stubEnv("AI_RATE_LIMIT_PER_MINUTE", "1000");
const available = await stackAvailable();

type Reply = { data: unknown; error: { message: string; code?: string } | null };

describe.skipIf(!available)("app-wide AI budget: administrative controls (migration 112)", () => {
  const svc = serviceClient();
  const month = `${new Date().toISOString().slice(0, 7)}-01`;
  const day = new Date().toISOString().slice(0, 10);
  const HUGE = 1_000_000_000_000;
  const future = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();
  let admin: TestUser;
  let adminNoMfa: TestUser;
  let member: TestUser;
  const people: Record<string, TestUser> = {};
  let restoreBudgets: () => Promise<void> = async () => {};
  let savedSettings: Record<string, unknown> | null = null;
  let savedCounts: Record<string, unknown> | null = null;

  const reserve = (userId: string, over: Record<string, unknown> = {}) =>
    svc.rpc("reserve_ai_usage", {
      p_user_id: userId,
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
  const usageIdOf = (r: Reply) => String((r.data as { usage_id: string }[])[0]!.usage_id);
  const settingsRow = async () => (await svc.from("ai_budget_settings").select("*").eq("id", true).maybeSingle()).data as Record<string, unknown> | null;
  const auditCount = async () => (await svc.from("ai_budget_settings_audit").select("id", { count: "exact", head: true })).count ?? 0;
  const version = async () => Number((await settingsRow())?.version ?? 0);
  const setSettings = (who: TestUser, s: { mode?: string; cap?: number | string | null; u?: number | string | null; granted?: number | null; free?: number | null; reason?: string; expected: number | null }) =>
    who.client.rpc("admin_set_ai_budget_settings", {
      p_mode: s.mode ?? "fixed",
      p_hard_cap_usd: s.cap ?? null,
      p_utilisation: s.u ?? null,
      p_granted_cap: s.granted ?? null,
      p_free_cap: s.free ?? null,
      p_reason: s.reason ?? "Integration test change",
      p_expected_version: s.expected,
    }) as unknown as Promise<Reply>;
  const stop = (who: TestUser, on: boolean, reason = "Integration test emergency stop") => who.client.rpc("admin_set_ai_emergency_stop", { p_stop: on, p_reason: reason }) as unknown as Promise<Reply>;
  const count = async () => {
    const r = await svc.rpc("count_ai_budget_members_by_source");
    expect(r.error).toBeNull();
    const row = (r.data as { paid_members: number; granted_members: number; free_ai_members: number; month: string }[])[0]!;
    return { paid: Number(row.paid_members), granted: Number(row.granted_members), free: Number(row.free_ai_members), month: row.month };
  };
  const resetPeak = () => svc.from("ai_budget_member_counts_by_source").delete().eq("month", month);
  const removeSettings = () => svc.from("ai_budget_settings").delete().eq("id", true);

  beforeAll(async () => {
    restoreBudgets = await snapshotAiBudgets();
    savedSettings = await settingsRow();
    savedCounts = (await svc.from("ai_budget_member_counts_by_source").select("*").eq("month", month).maybeSingle()).data;
    await removeSettings();
    [admin, adminNoMfa, member] = await Promise.all([createTestUser("budget-admin"), createTestUser("budget-admin-aal1"), createTestUser("budget-member")]);
    await makeAdmin(admin);
    expect((await svc.from("profiles").update({ role: "admin" }).eq("id", adminNoMfa.id)).error).toBeNull();
    const labels = ["stripe", "appstore", "playstore", "legacy", "grant", "stripetrial", "storetrial", "sandbox", "legacytrial", "tester", "free"];
    const users = await Promise.all(labels.map((l) => createTestUser(`budget-${l}`)));
    labels.forEach((l, i) => (people[l] = users[i]!));
  });
  afterAll(async () => {
    await removeSettings();
    if (savedSettings) await svc.from("ai_budget_settings").insert(savedSettings);
    for (const u of [member, ...Object.values(people)]) if (u) await svc.from("ai_usage_events").delete().eq("user_id", u.id);
    await resetPeak();
    if (savedCounts) await svc.from("ai_budget_member_counts_by_source").insert(savedCounts);
    await restoreBudgets();
    await Promise.all([admin, adminNoMfa, member, ...Object.values(people)].map((u) => deleteTestUser(u)));
    await api.close();
  });

  it("members, and admins without a second factor, can neither read nor change the settings or the audit", async () => {
    // Give the row something to hide first.
    expect((await setSettings(admin, { expected: 0, reason: "Seed for the access test" })).error).toBeNull();
    for (const who of [member, adminNoMfa]) {
      expect((await who.client.from("ai_budget_settings").select("*")).data ?? []).toEqual([]);
      expect((await who.client.from("ai_budget_settings_audit").select("*")).data ?? []).toEqual([]);
      expect((await who.client.from("ai_budget_settings").update({ emergency_stop: true }).eq("id", true).select()).data ?? []).toEqual([]);
      expect((await who.client.from("ai_budget_settings").insert({ id: true, mode: "scaled" })).error).not.toBeNull();
      expect((await who.client.from("ai_budget_settings_audit").insert({ changed_by: who.id, action: "settings", new_values: {}, reason: "forged entry" })).error).not.toBeNull();
      const set = await setSettings(who, { mode: "scaled", cap: 1_000_000, expected: await version() });
      expect(set.error?.message).toContain("ai_budget_not_admin");
      const s = await stop(who, true);
      expect(s.error?.message).toContain("ai_budget_not_admin");
      // The counts are the server's alone.
      expect((await who.client.rpc("count_ai_budget_members_by_source")).error).not.toBeNull();
      expect((await who.client.from("ai_budget_member_counts_by_source").select("*")).data ?? []).toEqual([]);
    }
    expect((await settingsRow())?.emergency_stop).toBe(false);
    expect((await settingsRow())?.mode).toBe("fixed");
  });

  it("an admin at aal2 can, through the audited function: who, when, old and new values and the reason are recorded", async () => {
    const before = await settingsRow();
    const v = Number(before!.version);
    const r = await setSettings(admin, { mode: "fixed", cap: 2280, u: 1.2, granted: 25, free: 300, reason: "  Founder decision 4: preset, still fixed  ", expected: v });
    expect(r.error).toBeNull();
    expect(Number(r.data)).toBe(v + 1);
    const { data: seen } = await admin.client.from("ai_budget_settings").select("mode, hard_cap_usd, utilisation, granted_cap, free_cap, emergency_stop, version");
    expect(seen).toEqual([{ mode: "fixed", hard_cap_usd: 2280, utilisation: 1.2, granted_cap: 25, free_cap: 300, emergency_stop: false, version: v + 1 }]);
    const { data: audit } = await admin.client.from("ai_budget_settings_audit").select("*").eq("changed_by", admin.id).order("id", { ascending: false }).limit(1);
    const a = audit![0]!;
    expect(a).toMatchObject({ action: "settings", reason: "Founder decision 4: preset, still fixed" });
    expect(Date.now() - Date.parse(a.changed_at as string)).toBeLessThan(60_000);
    expect(a.old_values).toMatchObject({ mode: "fixed", hard_cap_usd: null, version: v });
    expect(a.new_values).toMatchObject({ mode: "fixed", hard_cap_usd: 2280, utilisation: 1.2, granted_cap: 25, free_cap: 300, version: v + 1, updated_by: admin.id });
  });

  it("the database refuses values outside the bounds, a missing reason or an unknown mode (nothing changes, nothing is audited)", async () => {
    const v = await version();
    const audits = await auditCount();
    for (const bad of [
      { cap: -1 },
      { cap: 2_000_000 },
      { cap: "NaN" },
      { u: 0.5 },
      { u: 11 },
      { u: "NaN" },
      { granted: -1 },
      { free: -1 },
      { reason: "no" },
      { mode: "unlimited" },
    ]) {
      const r = await setSettings(admin, { expected: v, ...bad });
      expect(r.error, JSON.stringify(bad)).not.toBeNull();
    }
    expect((await stop(admin, true, "")).error).not.toBeNull();
    expect(await version()).toBe(v);
    expect(await auditCount()).toBe(audits);
  });

  it("the audit is append-only, for the server too", async () => {
    const { data } = await svc.from("ai_budget_settings_audit").select("id").limit(1);
    const id = data![0]!.id;
    expect((await svc.from("ai_budget_settings_audit").update({ reason: "rewritten history" }).eq("id", id)).error).not.toBeNull();
    expect((await svc.from("ai_budget_settings_audit").delete().eq("id", id)).error).not.toBeNull();
    expect((await svc.from("ai_budget_settings_audit").select("id").eq("id", id)).data).toHaveLength(1);
  });

  it("concurrent admin changes: one change per version, no lost update, every applied change audited", async () => {
    const v = await version();
    const audits = await auditCount();
    const rs = await Promise.all([1.1, 1.2, 1.3, 1.4, 1.5].map((u) => setSettings(admin, { u, expected: v, reason: `Concurrent change u=${u}` })));
    const applied = rs.filter((r) => !r.error);
    expect(applied).toHaveLength(1);
    expect(rs.filter((r) => r.error?.message.includes("ai_budget_settings_stale"))).toHaveLength(4);
    expect(await version()).toBe(v + 1);
    expect(await auditCount()).toBe(audits + 1);
    // The row holds exactly what the one applied change wrote.
    const { data: last } = await svc.from("ai_budget_settings_audit").select("new_values, reason").order("id", { ascending: false }).limit(1);
    expect(Number((await settingsRow())!.utilisation)).toBe(Number((last![0]!.new_values as { utilisation: number }).utilisation));

    // The emergency stop needs no version: it applies alongside a settings change, and both are audited.
    const v2 = await version();
    const [a, b] = await Promise.all([setSettings(admin, { u: 1.2, expected: v2, reason: "Concurrent with a stop" }), stop(admin, true, "Concurrent stop")]);
    expect(b.error).toBeNull();
    expect(await auditCount()).toBe(audits + 2 + (a.error ? 0 : 1));
    expect(await version()).toBe(v2 + 1 + (a.error ? 0 : 1));
    expect((await settingsRow())!.emergency_stop).toBe(true);
    expect((await stop(admin, false, "Resume after the concurrency check")).error).toBeNull();
  });

  it("counts paying members only by source; grants, trials, sandbox purchases and testers separately; Free members who used AI", async () => {
    await resetPeak();
    const before = await count();
    expect(before.month).toBe(month);
    const p = people;
    const ent = (u: TestUser, source: string) => svc.from("user_entitlements").upsert({ user_id: u.id, plan: "pro", source, valid_until: future(30) }, { onConflict: "user_id" });
    const sub = (u: TestUser, plan: string, status: string) =>
      svc.from("subscriptions").insert({ user_id: u.id, stripe_subscription_id: `sub_budget_${u.id.slice(0, 8)}`, plan, status, current_period_end: future(20) });
    const store = (u: TestUser, s: string, over: Record<string, unknown> = {}) =>
      svc.from("store_subscriptions").insert({ user_id: u.id, store: s, product_id: "pro_monthly", plan: "pro", period_type: "normal", purchased_at: new Date().toISOString(), expires_at: future(30), ...over });
    const results = await Promise.all([
      // Paying (P): Stripe, App Store, Google Play, legacy paid AI terms.
      ent(p.stripe!, "stripe"),
      sub(p.stripe!, "pro", "active"),
      ent(p.appstore!, "app_store"),
      store(p.appstore!, "app_store"),
      ent(p.playstore!, "play_store"),
      store(p.playstore!, "play_store"),
      // Given AI without a payment (T): an admin grant, a Stripe trial, a store free trial, a sandbox purchase.
      ent(p.grant!, "admin"),
      ent(p.stripetrial!, "stripe"),
      sub(p.stripetrial!, "pro", "trialing"),
      ent(p.storetrial!, "app_store"),
      store(p.storetrial!, "app_store", { period_type: "trial" }),
      ent(p.sandbox!, "app_store"),
      store(p.sandbox!, "app_store", { is_sandbox: true }),
      // A live AI tester on the Free plan (T).
      svc.from("ai_live_testers").insert({ user_id: p.tester!.id, note: "Integration test tester" }),
    ]);
    for (const r of results) expect(r.error).toBeNull();
    for (const [u, status] of [
      [p.legacy!, "active"],
      [p.legacytrial!, "trialing"],
    ] as const) {
      const subId = `sub_budget_${u.id.slice(0, 8)}`;
      expect((await svc.from("subscriptions").insert({ user_id: u.id, stripe_subscription_id: subId, plan: "plus", status, current_period_end: future(20) })).error).toBeNull();
      expect((await svc.from("legacy_plan_terms").insert({ stripe_subscription_id: subId, user_id: u.id, plan: "plus", ai_monthly_limit: 60, ai_plan_monthly_limit: 0, ai_smart_monthly_limit: 6 })).error).toBeNull();
      expect((await svc.from("user_entitlements").upsert({ user_id: u.id, plan: "plus", source: "stripe" }, { onConflict: "user_id" })).error).toBeNull();
    }

    const after = await count();
    expect(after.paid - before.paid).toBe(4); // stripe, app store, play store, legacy
    expect(after.granted - before.granted).toBe(6); // admin grant, stripe trial, store trial, sandbox, legacy trial, tester
    expect(after.free - before.free).toBe(0);

    // A Free member who uses AI counts in N_free; a granted member using AI does not count twice.
    const holds = [await reserve(p.free!.id), await reserve(p.grant!.id)];
    for (const h of holds) expect(h.error).toBeNull();
    const used = await count();
    expect(used.free - before.free).toBe(1);
    expect(used.granted).toBe(after.granted);
    for (const h of holds) await svc.rpc("release_ai_usage", { p_usage_id: usageIdOf(h), p_charge_micros: 0 });

    // A refunded store purchase is not a payment; the stored peak keeps the month's highest count meanwhile.
    expect((await svc.from("store_subscriptions").update({ refunded_at: new Date().toISOString() }).eq("user_id", p.appstore!.id)).error).toBeNull();
    expect((await count()).paid).toBe(after.paid);
    await resetPeak();
    const live = await count();
    expect(live.paid).toBe(after.paid - 1);
    expect(live.granted).toBe(after.granted + 1); // still Pro, now without a payment behind it
  });

  it("the emergency stop refuses every new AI reservation in the database, and through the coach end to end", async () => {
    await svc.from("profiles").update({ ai_data_consent_at: new Date().toISOString() }).eq("id", member.id);
    await svc.from("user_entitlements").upsert({ user_id: member.id, plan: "pro", source: "admin" }, { onConflict: "user_id" });
    const audits = await auditCount();
    expect((await stop(admin, true, "Unexpected cost spike (integration test)")).error).toBeNull();
    try {
      // Whatever budget the server passes, even an unlimited one.
      const refused = await reserve(member.id);
      expect(refused.error?.message).toContain("ai_emergency_stop");
      expect((await svc.from("ai_usage_events").select("id").eq("user_id", member.id)).data).toEqual([]);

      const { coachTurn } = await import("@/server/services/ai-coach");
      const { data: convo } = await svc.from("ai_conversations").insert({ user_id: member.id, title: "Emergency stop" }).select("id").single();
      await expect(coachTurn({ supabase: member.client, userId: member.id, plan: "pro", conversationId: String(convo!.id), message: "How long should I rest?", mode: "chat" })).rejects.toMatchObject({
        code: "disabled",
        message: expect.stringContaining("paused for everyone"),
      });
      expect(api.requests.length).toBe(0);
    } finally {
      expect((await stop(admin, false, "Spike explained (integration test)")).error).toBeNull();
    }
    const { data: entries } = await svc.from("ai_budget_settings_audit").select("action, new_values, old_values, changed_by").order("id", { ascending: false }).limit(2);
    expect(entries!.map((e) => [e.action, (e.new_values as { emergency_stop: boolean }).emergency_stop, e.changed_by])).toEqual([
      ["emergency_stop", false, admin.id],
      ["emergency_stop", true, admin.id],
    ]);
    expect(await auditCount()).toBe(audits + 2);
    // Lifted: reservations work again.
    const again = await reserve(member.id);
    expect(again.error).toBeNull();
    await svc.rpc("release_ai_usage", { p_usage_id: usageIdOf(again), p_charge_micros: 0 });
  });

  it("concurrent reservations never pass the budget resolved from the settings (C from the database, below the deployment cap)", async () => {
    vi.stubEnv("AI_GLOBAL_HARD_CAP_USD", "100000");
    vi.stubEnv("AI_GLOBAL_MONTHLY_BUDGET_USD", "0.01");
    vi.stubEnv("AI_GLOBAL_DAILY_BUDGET_USD", "1");
    try {
      const { resolveAiBudget, resetAiBudgetCountCache } = await import("@/server/services/ai-budget");
      expect((await setSettings(admin, { mode: "scaled", cap: 0.05, u: 1.2, expected: await version(), reason: "Small C for the concurrency check" })).error).toBeNull();
      resetAiBudgetCountCache();
      const budget = await resolveAiBudget();
      // At least four paying members need well over $0.05, so C binds: $0.05 a month, and the daily figure is below it.
      expect(budget).toMatchObject({ mode: "scaled", globalMonthlyMicros: 50_000, globalDailyMicros: 50_000 });
      expect(budget.scaling).toMatchObject({ capped: true, hardCapMicros: 50_000, settings: "database" });
      await svc.from("ai_budget_months").update({ spent_micros: 0, reserved_micros: 0 }).eq("month", month);
      await svc.from("ai_budget_days").update({ spent_micros: 0, reserved_micros: 0 }).eq("day", day);
      const hold = 3_400;
      const users = [member, people.stripe!, people.free!];
      const rs = await Promise.all(
        Array.from({ length: 30 }, (_, i) => reserve(users[i % users.length]!.id, { p_estimate_micros: hold, p_global_budget_micros: budget.globalMonthlyMicros, p_global_daily_budget_micros: budget.globalDailyMicros })),
      );
      const granted = rs.filter((r) => !r.error);
      // $0.05 at $0.0034 a request: exactly 14, whatever the order.
      expect(granted).toHaveLength(14);
      expect(rs.filter((r) => r.error?.message.includes("ai_budget_global"))).toHaveLength(16);
      const m = (await svc.from("ai_budget_months").select("budget_micros, spent_micros, reserved_micros").eq("month", month).single()).data!;
      expect(Number(m.budget_micros)).toBe(50_000);
      expect(Number(m.spent_micros) + Number(m.reserved_micros)).toBeLessThanOrEqual(50_000);
      for (const r of granted) await svc.rpc("release_ai_usage", { p_usage_id: usageIdOf(r), p_charge_micros: 0 });
    } finally {
      vi.unstubAllEnvs();
      vi.stubEnv("AI_RATE_LIMIT_PER_MINUTE", "1000");
      const { resetAiBudgetCountCache } = await import("@/server/services/ai-budget");
      resetAiBudgetCountCache();
    }
  });

  it("fail-safe: without the deployment's hard cap a scaled row changes nothing; with it, the real settings and counts are used", async () => {
    const { resolveAiBudget, resetAiBudgetCountCache, aiBudgetConfig } = await import("@/server/services/ai-budget");
    expect((await settingsRow())!.mode).toBe("scaled");
    resetAiBudgetCountCache();
    // No AI_GLOBAL_HARD_CAP_USD: exactly the fixed budget, whatever the row says.
    expect(await resolveAiBudget()).toEqual({ ...aiBudgetConfig(), mode: "fixed" });
    vi.stubEnv("AI_GLOBAL_HARD_CAP_USD", "100000");
    try {
      resetAiBudgetCountCache();
      // A count that can't be read, and none this month on this server: the fixed budget.
      const failing = async () => {
        throw new Error("count unavailable");
      };
      expect(await resolveAiBudget(new Date(), failing)).toMatchObject({ mode: "fixed", fallback: "count_unavailable", globalMonthlyMicros: aiBudgetConfig().globalMonthlyMicros });
      // Settings that can't be read: the fixed budget.
      resetAiBudgetCountCache();
      const unreadable = async () => {
        const { error } = await svc.from("ai_budget_settings_does_not_exist").select("*");
        throw error ?? new Error("unreadable");
      };
      expect(await resolveAiBudget(new Date(), undefined, unreadable)).toMatchObject({ mode: "fixed", fallback: "settings_unavailable" });
    } finally {
      vi.unstubAllEnvs();
      vi.stubEnv("AI_RATE_LIMIT_PER_MINUTE", "1000");
      resetAiBudgetCountCache();
    }
  });
});
