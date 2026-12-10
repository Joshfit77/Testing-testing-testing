import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const logs: { error: string[]; info: string[] } = { error: [], info: [] };
// No administrator settings saved (migration 112): the settings read finds no row, so the environment's values apply.
const noSettingsRow = { from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }) }) };
vi.mock("@/lib/supabase/server", () => ({ getServiceSupabase: () => noSettingsRow }));
vi.mock("@/server/log", () => ({ logInfo: (scope: string) => logs.info.push(scope), logError: (scope: string) => logs.error.push(scope) }));

const { aiBudgetConfig, resolveAiBudget, resetAiBudgetCountCache, MEMBER_COUNT_TTL_MS } = await import("@/server/services/ai-budget");
const { scaledGlobalBudget } = await import("@/lib/domain/ai-economics");
const { FREE_MEMBER_BUDGET_MICROS } = await import("@/lib/biblical-ai/config");

/**
 * The scalable app-wide AI budget (Phase 5, founder decision 5): the monthly budget follows the number of members it has
 * to cover, between a floor and an absolute hard cap. Off unless both AI_GLOBAL_BUDGET_MODE=scaled and
 * AI_GLOBAL_HARD_CAP_USD are set; the member's own limits never change.
 */
const NOV = new Date("2026-11-19T12:00:00Z");
const counter = (aiPlanMembers: number, freeAiMembers = 0) => vi.fn(async () => ({ aiPlanMembers, freeAiMembers }));

beforeEach(() => {
  resetAiBudgetCountCache();
  logs.error.length = 0;
  logs.info.length = 0;
});
afterEach(() => vi.unstubAllEnvs());

describe("scaledGlobalBudget", () => {
  const base = { floorMicros: 100_000_000, hardCapMicros: 50_000_000_000, memberMonthlyMicros: 1_400_000, aiPlanMembers: 0, freeMemberMonthlyMicros: 300_000, freeAiMembers: 0, headroom: 1.2 };

  it("never goes below the floor", () => {
    expect(scaledGlobalBudget({ ...base, aiPlanMembers: 10 })).toEqual({ micros: 100_000_000, neededMicros: 17_000_000, capped: false });
  });
  it("grows with members: 1,000 Pro members at $1.40 with 1.2x headroom is $1,680 (the economics report's suggestion)", () => {
    expect(scaledGlobalBudget({ ...base, aiPlanMembers: 1_000 })).toEqual({ micros: 1_680_000_000, neededMicros: 1_680_000_000, capped: false });
  });
  it("counts Free members who used AI at their own smaller budget", () => {
    // 1.2 x (100 x $1.40 + 500 x $0.30) = 1.2 x $290 = $348.
    expect(scaledGlobalBudget({ ...base, aiPlanMembers: 100, freeAiMembers: 500 }).neededMicros).toBe(348_000_000);
  });
  it("rounds up to whole dollars", () => {
    expect(scaledGlobalBudget({ ...base, floorMicros: 0, aiPlanMembers: 1 }).micros).toBe(2_000_000);
  });
  it("never exceeds the hard cap, and says when the cap holds it down", () => {
    expect(scaledGlobalBudget({ ...base, aiPlanMembers: 100_000, hardCapMicros: 25_000_000_000 })).toEqual({ micros: 25_000_000_000, neededMicros: 168_000_000_000, capped: true });
  });
  it("the hard cap wins over the floor, and a cap of 0 stops AI (an emergency control)", () => {
    expect(scaledGlobalBudget({ ...base, hardCapMicros: 50_000_000 }).micros).toBe(50_000_000);
    expect(scaledGlobalBudget({ ...base, aiPlanMembers: 1_000, hardCapMicros: 0 }).micros).toBe(0);
  });
  it("odd inputs: negative or non-finite counts count as none; headroom below 1 uses the default", () => {
    expect(scaledGlobalBudget({ ...base, aiPlanMembers: -5, freeAiMembers: Number.NaN }).neededMicros).toBe(0);
    expect(scaledGlobalBudget({ ...base, aiPlanMembers: 1_000, headroom: 0.5 }).neededMicros).toBe(1_680_000_000);
    expect(scaledGlobalBudget({ ...base, aiPlanMembers: 1_000, hardCapMicros: Number.NaN }).micros).toBe(0);
  });
});

describe("resolveAiBudget", () => {
  it("is exactly the fixed configuration by default, and never reads the member count", async () => {
    const count = counter(5_000);
    const r = await resolveAiBudget(NOV, count);
    expect(r).toEqual({ ...aiBudgetConfig(NOV), mode: "fixed" });
    expect(r.globalMonthlyMicros).toBe(100_000_000);
    expect(r.globalDailyMicros).toBe(6_666_667);
    expect(r.maxInflightGlobal).toBe(20);
    expect(count).not.toHaveBeenCalled();
  });

  it("scaled mode without a hard cap stays fixed (an unbounded budget is never the result of a missing setting)", async () => {
    vi.stubEnv("AI_GLOBAL_BUDGET_MODE", "scaled");
    for (const cap of [undefined, "", "lots", "-1"]) {
      if (cap === undefined) vi.stubEnv("AI_GLOBAL_HARD_CAP_USD", undefined as unknown as string);
      else vi.stubEnv("AI_GLOBAL_HARD_CAP_USD", cap);
      const r = await resolveAiBudget(NOV, counter(5_000));
      expect(r).toMatchObject({ mode: "fixed", fallback: "no_hard_cap", globalMonthlyMicros: 100_000_000 });
    }
    // Said once, not on every request.
    expect(logs.error.filter((s) => s === "ai.budget_scaled_config")).toHaveLength(1);
  });

  it("scaled mode follows the member count, with the daily budget following the monthly one", async () => {
    vi.stubEnv("AI_GLOBAL_BUDGET_MODE", "scaled");
    vi.stubEnv("AI_GLOBAL_HARD_CAP_USD", "5000");
    const r = await resolveAiBudget(NOV, counter(1_000, 200));
    // 1.2 x 1,000 x $1.90 + 200 x $0.30 = $2,340 (the member budget is $1.90 since 9 December 2026). Since migration 112
    // the factor u (1.2) applies to paying members only, as in the founder-approved formula; Free members who used AI
    // are budgeted at their own $0.30, up to N_free_cap (default 1,000). Before, 1.2 x ($1,900 + $60) = $2,352.
    expect(FREE_MEMBER_BUDGET_MICROS).toBe(300_000);
    expect(r.mode).toBe("scaled");
    expect(r.globalMonthlyMicros).toBe(2_340_000_000);
    expect(r.globalDailyMicros).toBe(Math.ceil((2_340_000_000 * 2) / 30));
    expect(r.scaling).toMatchObject({ aiPlanMembers: 1_000, freeAiMembers: 200, floorMicros: 100_000_000, hardCapMicros: 5_000_000_000, headroom: 1.2, capped: false, stale: false });
    // The member's own limits do not change.
    expect(r.memberMonthlyMicros).toBe(aiBudgetConfig(NOV).memberMonthlyMicros);
    expect(r.maxInflightPerMember).toBe(2);
  });

  it("is held at the hard cap, and tells the operators", async () => {
    vi.stubEnv("AI_GLOBAL_BUDGET_MODE", "scaled");
    vi.stubEnv("AI_GLOBAL_HARD_CAP_USD", "1000");
    const r = await resolveAiBudget(NOV, counter(10_000));
    expect(r.globalMonthlyMicros).toBe(1_000_000_000);
    expect(r.scaling).toMatchObject({ capped: true, neededMicros: 22_800_000_000 });
    expect(logs.info).toContain("ai.budget_scaled_capped");
  });

  it("an owner's explicit daily figure and headroom are used as given", async () => {
    vi.stubEnv("AI_GLOBAL_BUDGET_MODE", "scaled");
    vi.stubEnv("AI_GLOBAL_HARD_CAP_USD", "5000");
    vi.stubEnv("AI_GLOBAL_DAILY_BUDGET_USD", "40");
    vi.stubEnv("AI_GLOBAL_BUDGET_HEADROOM", "1.5");
    const r = await resolveAiBudget(NOV, counter(1_000));
    expect(r.globalMonthlyMicros).toBe(2_850_000_000);
    expect(r.globalDailyMicros).toBe(40_000_000);
  });

  it("the daily multiplier applies in both modes and is bounded", async () => {
    vi.stubEnv("AI_GLOBAL_DAILY_MULTIPLIER", "3");
    expect((await resolveAiBudget(NOV, counter(0))).globalDailyMicros).toBe(10_000_000);
    vi.stubEnv("AI_GLOBAL_DAILY_MULTIPLIER", "0.5");
    expect((await resolveAiBudget(NOV, counter(0))).globalDailyMicros).toBe(6_666_667);
  });

  it("concurrency grows with members only when AI_MAX_CONCURRENT_CAP is set, and never past it", async () => {
    vi.stubEnv("AI_GLOBAL_BUDGET_MODE", "scaled");
    vi.stubEnv("AI_GLOBAL_HARD_CAP_USD", "100000");
    expect((await resolveAiBudget(NOV, counter(20_000))).maxInflightGlobal).toBe(20);
    resetAiBudgetCountCache();
    vi.stubEnv("AI_MAX_CONCURRENT_CAP", "50");
    expect((await resolveAiBudget(NOV, counter(10_000))).maxInflightGlobal).toBe(30);
    resetAiBudgetCountCache();
    expect((await resolveAiBudget(NOV, counter(40_000))).maxInflightGlobal).toBe(50);
    resetAiBudgetCountCache();
    expect((await resolveAiBudget(NOV, counter(100))).maxInflightGlobal).toBe(20);
  });

  it("reads the count once per five minutes, and once for requests arriving together", async () => {
    vi.stubEnv("AI_GLOBAL_BUDGET_MODE", "scaled");
    vi.stubEnv("AI_GLOBAL_HARD_CAP_USD", "5000");
    const count = counter(1_000);
    await Promise.all([resolveAiBudget(NOV, count), resolveAiBudget(NOV, count), resolveAiBudget(NOV, count)]);
    await resolveAiBudget(new Date(NOV.getTime() + MEMBER_COUNT_TTL_MS - 1), count);
    expect(count).toHaveBeenCalledTimes(1);
    await resolveAiBudget(new Date(NOV.getTime() + MEMBER_COUNT_TTL_MS), count);
    expect(count).toHaveBeenCalledTimes(2);
  });

  it("if the count can't be read: the last count this month, else the fixed budget", async () => {
    vi.stubEnv("AI_GLOBAL_BUDGET_MODE", "scaled");
    vi.stubEnv("AI_GLOBAL_HARD_CAP_USD", "5000");
    const failing = vi.fn(async () => {
      throw new Error("database unavailable");
    });
    expect(await resolveAiBudget(NOV, failing)).toMatchObject({ mode: "fixed", fallback: "count_unavailable", globalMonthlyMicros: 100_000_000 });
    await resolveAiBudget(NOV, counter(1_000));
    const later = new Date(NOV.getTime() + MEMBER_COUNT_TTL_MS + 1);
    const r = await resolveAiBudget(later, failing);
    expect(r).toMatchObject({ mode: "scaled", globalMonthlyMicros: 2_280_000_000 });
    expect(r.scaling?.stale).toBe(true);
    // A new month never uses last month's count.
    expect(await resolveAiBudget(new Date("2026-12-01T00:00:00Z"), failing)).toMatchObject({ mode: "fixed", fallback: "count_unavailable" });
    expect(logs.error).toContain("ai.budget_member_count");
  });

  it("only the exact word 'scaled' turns it on", async () => {
    vi.stubEnv("AI_GLOBAL_HARD_CAP_USD", "5000");
    for (const mode of ["", "fixed", "scale", "on"]) {
      vi.stubEnv("AI_GLOBAL_BUDGET_MODE", mode);
      expect((await resolveAiBudget(NOV, counter(1_000))).mode).toBe("fixed");
    }
    vi.stubEnv("AI_GLOBAL_BUDGET_MODE", " Scaled ");
    expect((await resolveAiBudget(NOV, counter(1_000))).mode).toBe("scaled");
  });
});
