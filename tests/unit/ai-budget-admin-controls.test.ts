import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const logs: { error: string[]; info: string[] } = { error: [], info: [] };
vi.mock("@/lib/supabase/server", () => ({
  getServiceSupabase: () => {
    throw new Error("the database is not used in these tests: readers are injected");
  },
}));
vi.mock("@/server/log", () => ({ logInfo: (scope: string) => logs.info.push(scope), logError: (scope: string) => logs.error.push(scope) }));

const { aiBudgetConfig, resolveAiBudget, resetAiBudgetCountCache, SETTINGS_TTL_MS } = await import("@/server/services/ai-budget");
const { appWideMonthlyBudget } = await import("@/lib/domain/ai-economics");
const { deploymentCeilings, effectiveBudgetSettings, parseBudgetSettingsInput, parseEmergencyStopInput, parseFailureIncidentInput, settingsRowFrom, AI_BUDGET_SETTING_DEFAULTS } = await import("@/lib/domain/ai-budget-settings");
type Row = import("@/lib/domain/ai-budget-settings").AiBudgetSettingsRow;

/**
 * The app-wide AI budget's administrative controls and hard limits (migration 112, docs/phase-5/APP-WIDE-AI-BUDGET.md):
 * the formula min(C, max(F, ⌈u × A × P + A_free × min(N_free, N_free_cap) + A × min(T, T_cap)⌉)), the two keys (a database
 * value is used only up to the deployment's ceiling), input validation, and the fail-safe paths. Hand-computed figures.
 */
const NOV = new Date("2026-11-19T12:00:00Z");
const A = 1_900_000; // $1.90, the Pro member budget since 9 December 2026
const base = { floorMicros: 100_000_000, hardCapMicros: 5_000_000_000, memberMonthlyMicros: A, paidMembers: 0, utilisation: 1.2, freeMemberMonthlyMicros: 300_000, freeAiMembers: 0, freeCap: 1_000, grantedMembers: 0, grantedCap: 0 };
const row = (r: Partial<Row> = {}): Row => ({ mode: "scaled", hardCapUsd: null, utilisation: null, grantedCap: null, freeCap: null, emergencyStop: false, version: 1, updatedAt: null, updatedBy: null, ...r });
const counter = (paid: number, free = 0, granted = 0) => vi.fn(async () => ({ aiPlanMembers: paid, freeAiMembers: free, grantedMembers: granted }));
const settings = (r: Row | null) => vi.fn(async () => r);

beforeEach(() => {
  resetAiBudgetCountCache();
  logs.error.length = 0;
  logs.info.length = 0;
});
afterEach(() => vi.unstubAllEnvs());

describe("appWideMonthlyBudget (the formula)", () => {
  it("1,000 paying members at $1.90 with u = 1.2: 1.2 × $1.90 × 1,000 = $2,280 ($2.28 a paying member)", () => {
    expect(appWideMonthlyBudget({ ...base, paidMembers: 1_000 })).toMatchObject({ micros: 2_280_000_000, neededMicros: 2_280_000_000, capped: false, paidMicros: 2_280_000_000 });
  });
  it("adds Free members and members given AI without paying, each up to its cap, at their own allowance (u is not applied)", () => {
    // 1.2 × $1.90 × 1,000 + $0.30 × min(500, 300) + $1.90 × min(40, 25) = 2,280 + 90 + 47.50 = $2,417.50 → $2,418.
    const b = appWideMonthlyBudget({ ...base, paidMembers: 1_000, freeAiMembers: 500, freeCap: 300, grantedMembers: 40, grantedCap: 25 });
    expect(b).toMatchObject({ freeCounted: 300, grantedCounted: 25, freeMicros: 90_000_000, grantedMicros: 47_500_000, neededMicros: 2_418_000_000, micros: 2_418_000_000 });
    // Under the caps, every one counts: 2,280 + 0.30 × 200 + 1.90 × 10 = $2,359.
    expect(appWideMonthlyBudget({ ...base, paidMembers: 1_000, freeAiMembers: 200, freeCap: 300, grantedMembers: 10, grantedCap: 25 }).micros).toBe(2_359_000_000);
  });
  it("zero members: the floor F; with no floor, nothing", () => {
    expect(appWideMonthlyBudget(base)).toMatchObject({ micros: 100_000_000, neededMicros: 0, capped: false });
    expect(appWideMonthlyBudget({ ...base, floorMicros: 0 }).micros).toBe(0);
  });
  it("C = 0 stops AI for everyone, whatever the counts and the floor", () => {
    expect(appWideMonthlyBudget({ ...base, hardCapMicros: 0, paidMembers: 1_000 })).toMatchObject({ micros: 0, capped: true });
  });
  it("u at its bounds: 1 is each paying member's allowance exactly, 2 is twice; below 1 or not a number is the default 1.2", () => {
    expect(appWideMonthlyBudget({ ...base, paidMembers: 1_000, utilisation: 1 }).neededMicros).toBe(1_900_000_000);
    expect(appWideMonthlyBudget({ ...base, paidMembers: 1_000, utilisation: 2 }).neededMicros).toBe(3_800_000_000);
    expect(appWideMonthlyBudget({ ...base, paidMembers: 1_000, utilisation: 0.5 }).neededMicros).toBe(2_280_000_000);
    expect(appWideMonthlyBudget({ ...base, paidMembers: 1_000, utilisation: Number.NaN }).neededMicros).toBe(2_280_000_000);
  });
  it("caps of 0 leave out every Free member and every member given AI without paying", () => {
    expect(appWideMonthlyBudget({ ...base, floorMicros: 0, freeAiMembers: 10_000, freeCap: 0, grantedMembers: 500, grantedCap: 0 }).micros).toBe(0);
  });
  it("a sudden jump in any count can never take the budget above C", () => {
    for (const jump of [{ paidMembers: 10_000_000 }, { freeAiMembers: 10_000_000, freeCap: 10_000_000 }, { grantedMembers: 10_000_000, grantedCap: 10_000_000 }]) {
      const b = appWideMonthlyBudget({ ...base, ...jump });
      expect(b.micros).toBe(5_000_000_000);
      expect(b.capped).toBe(true);
    }
  });
  it("rounds up to whole dollars, after removing floating-point noise", () => {
    expect(appWideMonthlyBudget({ ...base, floorMicros: 0, paidMembers: 1 }).micros).toBe(3_000_000); // 1.2 × $1.90 = $2.28 → $3
    expect(appWideMonthlyBudget({ ...base, paidMembers: 100_000, hardCapMicros: 1e12 }).micros).toBe(228_000_000_000);
  });
  it("negative, fractional or non-finite counts and caps count as none (or their whole part)", () => {
    expect(appWideMonthlyBudget({ ...base, floorMicros: 0, paidMembers: -5, freeAiMembers: Number.NaN, grantedMembers: Number.POSITIVE_INFINITY, grantedCap: 10 }).neededMicros).toBe(0);
    expect(appWideMonthlyBudget({ ...base, floorMicros: 0, paidMembers: 10.9 }).neededMicros).toBe(23_000_000); // 10 members: $22.80 → $23
    expect(appWideMonthlyBudget({ ...base, paidMembers: 1_000, hardCapMicros: Number.NaN }).micros).toBe(0);
  });
});

describe("deployment ceilings and what is enforced (two keys)", () => {
  const ceil = (env: Record<string, string>) => deploymentCeilings(env);

  it("defaults: no hard cap (scaled mode cannot turn on), u at most 2, T_cap at most 100, N_free_cap at most 2,000", () => {
    expect(ceil({})).toEqual({ hardCapMicros: null, maxUtilisation: 2, maxGrantedCap: 100, maxFreeCap: 2_000, envMode: "fixed", envUtilisation: null });
  });
  it("invalid ceilings fall back to the defaults, never to 'no limit'", () => {
    const c = ceil({ AI_GLOBAL_HARD_CAP_USD: "-1", AI_GLOBAL_BUDGET_MAX_UTILISATION: "50", AI_GLOBAL_BUDGET_MAX_GRANTED_CAP: "NaN", AI_GLOBAL_BUDGET_MAX_FREE_CAP: "-3" });
    expect(c).toMatchObject({ hardCapMicros: null, maxUtilisation: 2, maxGrantedCap: 100, maxFreeCap: 2_000 });
    expect(ceil({ AI_GLOBAL_HARD_CAP_USD: "lots" }).hardCapMicros).toBeNull();
    expect(ceil({ AI_GLOBAL_HARD_CAP_USD: "5000000" }).hardCapMicros).toBe(1_000_000_000_000); // the absolute bound, $1,000,000
    expect(ceil({ AI_GLOBAL_HARD_CAP_USD: "0" }).hardCapMicros).toBe(0);
  });
  it("no row and no environment: fixed, nothing stopped, every value from its default", () => {
    const e = effectiveBudgetSettings(null, ceil({}));
    expect(e.mode).toEqual({ value: "fixed", source: "default" });
    expect(e.emergencyStop).toEqual({ value: false, source: "default" });
    expect(e.hardCapMicros.value).toBeNull();
    expect(e.utilisation).toEqual({ value: 1.2, source: "default" });
    expect(e.grantedCap).toEqual({ value: AI_BUDGET_SETTING_DEFAULTS.grantedCap, source: "default" });
    expect(e.freeCap).toEqual({ value: AI_BUDGET_SETTING_DEFAULTS.freeCap, source: "default" });
  });
  it("scaled in the database without the deployment's hard cap stays fixed", () => {
    const e = effectiveBudgetSettings(row({ hardCapUsd: 900 }), ceil({}));
    expect(e.mode).toEqual({ value: "fixed", source: "database", heldFrom: "scaled" });
    expect(e.blockedNoCeiling).toBe(true);
    expect(e.hardCapMicros.value).toBeNull();
  });
  it("the deployment's ceiling binds over the database: C, u and both caps are held at it", () => {
    const e = effectiveBudgetSettings(row({ hardCapUsd: 9_000, utilisation: 3, grantedCap: 5_000, freeCap: 50_000 }), ceil({ AI_GLOBAL_HARD_CAP_USD: "5000", AI_GLOBAL_BUDGET_MAX_UTILISATION: "1.5" }));
    expect(e.mode.value).toBe("scaled");
    expect(e.hardCapMicros).toEqual({ value: 5_000_000_000, source: "database", heldFrom: 9_000_000_000 });
    expect(e.utilisation).toEqual({ value: 1.5, source: "database", heldFrom: 3 });
    expect(e.grantedCap).toEqual({ value: 100, source: "database", heldFrom: 5_000 });
    expect(e.freeCap).toEqual({ value: 2_000, source: "database", heldFrom: 50_000 });
  });
  it("a database value below the ceiling is used as given; unset ones come from the environment", () => {
    const e = effectiveBudgetSettings(row({ hardCapUsd: 1_234.5, grantedCap: 20 }), ceil({ AI_GLOBAL_HARD_CAP_USD: "5000", AI_GLOBAL_BUDGET_HEADROOM: "1.3" }));
    expect(e.hardCapMicros).toEqual({ value: 1_234_500_000, source: "database" });
    expect(e.utilisation).toEqual({ value: 1.3, source: "environment" });
    expect(e.grantedCap).toEqual({ value: 20, source: "database" });
    expect(effectiveBudgetSettings(row({ mode: "fixed" }), ceil({ AI_GLOBAL_HARD_CAP_USD: "5000", AI_GLOBAL_BUDGET_MODE: "scaled" })).mode).toEqual({ value: "fixed", source: "database" });
  });
  it("a database row that can't be trusted is refused (treated as unreadable)", () => {
    expect(() => settingsRowFrom({ mode: "unlimited" })).toThrow();
    expect(() => settingsRowFrom({ mode: "scaled", hard_cap_usd: "NaN" })).toThrow();
    expect(settingsRowFrom({ mode: "scaled", hard_cap_usd: "500.00", utilisation: 1.2, granted_cap: null, free_cap: 10, emergency_stop: true, version: 3 })).toMatchObject({
      hardCapUsd: 500,
      utilisation: 1.2,
      grantedCap: null,
      freeCap: 10,
      emergencyStop: true,
      version: 3,
    });
  });
});

describe("administrator input", () => {
  const ceilings = deploymentCeilings({ AI_GLOBAL_HARD_CAP_USD: "5000" });
  const ok = { mode: "scaled", hardCapUsd: "2280", utilisation: "1.2", grantedCap: "25", freeCap: "300", reason: "Founder approved scaled budget", confirm: "yes", expectedVersion: "4" };

  it("accepts values within the bounds; blank fields mean 'not set here'", () => {
    expect(parseBudgetSettingsInput(ok, ceilings)).toEqual({ ok: true, value: { mode: "scaled", hardCapUsd: 2280, utilisation: 1.2, grantedCap: 25, freeCap: 300, reason: "Founder approved scaled budget", expectedVersion: 4 } });
    const blank = parseBudgetSettingsInput({ ...ok, mode: "fixed", hardCapUsd: "", utilisation: " ", grantedCap: "", freeCap: "" }, ceilings);
    expect(blank).toMatchObject({ ok: true, value: { mode: "fixed", hardCapUsd: null, utilisation: null, grantedCap: null, freeCap: null } });
  });
  it("rejects NaN, negatives, exponents, infinity and other non-numbers", () => {
    for (const bad of ["NaN", "-5", "1e3", "Infinity", "12abc", "0x10", "1,000"]) {
      const r = parseBudgetSettingsInput({ ...ok, hardCapUsd: bad, utilisation: bad, grantedCap: bad, freeCap: bad }, ceilings);
      expect(r.ok, bad).toBe(false);
      if (!r.ok) expect(Object.keys(r.errors).sort()).toEqual(["freeCap", "grantedCap", "hardCapUsd", "utilisation"]);
    }
    const frac = parseBudgetSettingsInput({ ...ok, grantedCap: "2.5", hardCapUsd: "10.001" }, ceilings);
    expect(frac.ok).toBe(false);
  });
  it("u between 1 and the deployment's maximum; C, T_cap and N_free_cap within the deployment's ceilings", () => {
    expect(parseBudgetSettingsInput({ ...ok, utilisation: "1" }, ceilings).ok).toBe(true);
    expect(parseBudgetSettingsInput({ ...ok, utilisation: "2" }, ceilings).ok).toBe(true);
    for (const [k, v] of [
      ["utilisation", "0.99"],
      ["utilisation", "2.001"],
      ["hardCapUsd", "5000.01"],
      ["grantedCap", "101"],
      ["freeCap", "2001"],
    ] as const) {
      const r = parseBudgetSettingsInput({ ...ok, [k]: v }, ceilings);
      expect(r.ok, `${k}=${v}`).toBe(false);
      if (!r.ok) expect(Object.keys(r.errors)).toEqual([k]);
    }
    expect(parseBudgetSettingsInput({ ...ok, hardCapUsd: "5000" }, ceilings).ok).toBe(true);
    expect(parseBudgetSettingsInput({ ...ok, hardCapUsd: "0" }, ceilings).ok).toBe(true);
  });
  it("without the deployment's hard cap: scaled mode and any C are refused", () => {
    const none = deploymentCeilings({});
    const r = parseBudgetSettingsInput(ok, none);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(Object.keys(r.errors).sort()).toEqual(["hardCapUsd", "mode"]);
    expect(parseBudgetSettingsInput({ ...ok, mode: "fixed", hardCapUsd: "" }, none).ok).toBe(true);
  });
  it("a reason (5 to 500 characters), a ticked confirmation, a known mode and the version read are required", () => {
    for (const [k, v] of [
      ["reason", "ok"],
      ["reason", "x".repeat(501)],
      ["confirm", ""],
      ["mode", "unlimited"],
      ["expectedVersion", ""],
      ["expectedVersion", "-1"],
    ] as const) {
      const r = parseBudgetSettingsInput({ ...ok, [k]: v }, ceilings);
      expect(r.ok, `${k}=${v}`).toBe(false);
    }
  });
  it("the emergency stop: on or off, with a reason and a confirmation", () => {
    expect(parseEmergencyStopInput({ stop: "on", reason: "Cost spike at 3am", confirm: "yes" })).toEqual({ ok: true, value: { stop: true, reason: "Cost spike at 3am" } });
    expect(parseEmergencyStopInput({ stop: "off", reason: "Spike explained", confirm: "yes" })).toEqual({ ok: true, value: { stop: false, reason: "Spike explained" } });
    expect(parseEmergencyStopInput({ stop: "maybe", reason: "Cost spike", confirm: "yes" }).ok).toBe(false);
    expect(parseEmergencyStopInput({ stop: "on", reason: "", confirm: "yes" }).ok).toBe(false);
    expect(parseEmergencyStopInput({ stop: "on", reason: "Cost spike", confirm: "" }).ok).toBe(false);
  });
});

describe("resolveAiBudget with the administrator settings", () => {
  it("default (no environment change, no settings row): exactly today's fixed $100 budget; neither settings nor counts are read", async () => {
    const read = settings(null);
    const count = counter(5_000);
    const r = await resolveAiBudget(NOV, count, read);
    expect(r).toEqual({ ...aiBudgetConfig(NOV), mode: "fixed" });
    expect(r.globalMonthlyMicros).toBe(100_000_000);
    expect(r.globalDailyMicros).toBe(6_666_667);
    expect(read).not.toHaveBeenCalled();
    expect(count).not.toHaveBeenCalled();
  });

  it("without the deployment's hard cap, nothing in the database can turn scaled mode on (the settings are not even read)", async () => {
    const read = settings(row({ hardCapUsd: 100_000, utilisation: 2 }));
    const r = await resolveAiBudget(NOV, counter(5_000), read);
    expect(r).toEqual({ ...aiBudgetConfig(NOV), mode: "fixed" });
    expect(read).not.toHaveBeenCalled();
  });

  it("both keys: the settings row's values, held at the deployment's ceilings", async () => {
    vi.stubEnv("AI_GLOBAL_HARD_CAP_USD", "5000");
    // u 1.5, T_cap 25, N_free_cap 300: 1.5 × $1.90 × 1,000 + $0.30 × 300 + $1.90 × 25 = 2,850 + 90 + 47.50 → $2,988.
    const r = await resolveAiBudget(NOV, counter(1_000, 500, 40), settings(row({ hardCapUsd: 4_000, utilisation: 1.5, grantedCap: 25, freeCap: 300 })));
    expect(r.mode).toBe("scaled");
    expect(r.globalMonthlyMicros).toBe(2_988_000_000);
    expect(r.globalDailyMicros).toBe(Math.ceil((2_988_000_000 * 2) / 30));
    expect(r.scaling).toMatchObject({ aiPlanMembers: 1_000, grantedMembers: 40, freeAiMembers: 500, grantedCounted: 25, freeCounted: 300, hardCapMicros: 4_000_000_000, headroom: 1.5, settings: "database", capped: false });
    // The member's own limits never change.
    expect(r.memberMonthlyMicros).toBe(aiBudgetConfig(NOV).memberMonthlyMicros);
    expect(r.maxInflightPerMember).toBe(2);
  });

  it("the deployment's hard cap binds over a higher C in the database, and a count jump stops at C", async () => {
    vi.stubEnv("AI_GLOBAL_HARD_CAP_USD", "1000");
    const r = await resolveAiBudget(NOV, counter(1_000_000), settings(row({ hardCapUsd: 900_000, utilisation: 10 })));
    expect(r.globalMonthlyMicros).toBe(1_000_000_000);
    // u asked 10, held at the deployment's maximum of 2: 2 × $1.90 × 1,000,000.
    expect(r.scaling).toMatchObject({ hardCapMicros: 1_000_000_000, headroom: 2, capped: true, neededMicros: 3_800_000_000_000 });
    expect(logs.info).toContain("ai.budget_scaled_capped");
  });

  it("C = 0 in the database stops AI for everyone (a budget of 0), within the deployment's cap", async () => {
    vi.stubEnv("AI_GLOBAL_HARD_CAP_USD", "5000");
    const r = await resolveAiBudget(NOV, counter(1_000), settings(row({ hardCapUsd: 0 })));
    expect(r).toMatchObject({ mode: "scaled", globalMonthlyMicros: 0, globalDailyMicros: 0 });
  });

  it("the settings row turns scaled mode off even when the environment asks for it", async () => {
    vi.stubEnv("AI_GLOBAL_HARD_CAP_USD", "5000");
    vi.stubEnv("AI_GLOBAL_BUDGET_MODE", "scaled");
    const count = counter(1_000);
    expect(await resolveAiBudget(NOV, count, settings(row({ mode: "fixed" })))).toEqual({ ...aiBudgetConfig(NOV), mode: "fixed" });
    expect(count).not.toHaveBeenCalled();
  });

  it("settings that can't be read: the fixed budget, said once, and never an older read", async () => {
    vi.stubEnv("AI_GLOBAL_HARD_CAP_USD", "5000");
    vi.stubEnv("AI_GLOBAL_BUDGET_MODE", "scaled");
    await resolveAiBudget(NOV, counter(1_000), settings(row()));
    const failing = vi.fn(async (): Promise<Row | null> => {
      throw new Error("database unavailable");
    });
    const later = new Date(NOV.getTime() + SETTINGS_TTL_MS);
    for (let i = 0; i < 3; i++) {
      expect(await resolveAiBudget(new Date(later.getTime() + i), counter(1_000), failing)).toEqual({ ...aiBudgetConfig(NOV), mode: "fixed", fallback: "settings_unavailable" });
    }
    expect(logs.error.filter((s) => s === "ai.budget_settings")).toHaveLength(1);
    // Readable again: back to scaled.
    expect((await resolveAiBudget(new Date(later.getTime() + 10), counter(1_000), settings(row()))).mode).toBe("scaled");
  });

  it("settings are read at most once per SETTINGS_TTL_MS (and once for requests arriving together)", async () => {
    vi.stubEnv("AI_GLOBAL_HARD_CAP_USD", "5000");
    const read = settings(row());
    await Promise.all([resolveAiBudget(NOV, counter(10), read), resolveAiBudget(NOV, counter(10), read), resolveAiBudget(NOV, counter(10), read)]);
    await resolveAiBudget(new Date(NOV.getTime() + SETTINGS_TTL_MS - 1), counter(10), read);
    expect(read).toHaveBeenCalledTimes(1);
    await resolveAiBudget(new Date(NOV.getTime() + SETTINGS_TTL_MS), counter(10), read);
    expect(read).toHaveBeenCalledTimes(2);
  });

  it("a count that can't be read: the last count this month, else fixed; a new month never uses last month's count", async () => {
    vi.stubEnv("AI_GLOBAL_HARD_CAP_USD", "5000");
    const read = settings(row({ grantedCap: 10 }));
    const failing = vi.fn(async () => {
      throw new Error("database unavailable");
    });
    expect(await resolveAiBudget(NOV, failing, read)).toMatchObject({ mode: "fixed", fallback: "count_unavailable", globalMonthlyMicros: 100_000_000 });
    await resolveAiBudget(new Date(NOV.getTime() + 1), counter(1_000, 0, 10), read);
    const r = await resolveAiBudget(new Date(NOV.getTime() + 10 * 60_000), failing, read);
    // 2,280 + 1.90 × 10 = $2,299 from the last count this month.
    expect(r).toMatchObject({ mode: "scaled", globalMonthlyMicros: 2_299_000_000 });
    expect(r.scaling?.stale).toBe(true);
    // 1 December: the month boundary resets the count (and the monthly budget row is the new month's).
    expect(await resolveAiBudget(new Date("2026-12-01T00:00:00Z"), failing, read)).toMatchObject({ mode: "fixed", fallback: "count_unavailable" });
    expect((await resolveAiBudget(new Date("2026-12-01T00:00:01Z"), counter(3), read)).globalMonthlyMicros).toBe(100_000_000);
  });
});

describe("provider-incident switch (migration 114)", () => {
  it("accepts 0 to 72 whole hours with a reason and a ticked confirmation, and nothing else", () => {
    expect(parseFailureIncidentInput({ hours: "6", reason: "Provider status page reports errors", confirm: "yes" })).toEqual({ ok: true, value: { hours: 6, reason: "Provider status page reports errors" } });
    expect(parseFailureIncidentInput({ hours: "0", reason: "Provider recovered", confirm: "yes" })).toEqual({ ok: true, value: { hours: 0, reason: "Provider recovered" } });
    expect(parseFailureIncidentInput({ hours: "72", reason: "Long outage", confirm: "yes" }).ok).toBe(true);
    for (const hours of ["73", "-1", "1.5", "", "abc", "100", undefined]) {
      expect(parseFailureIncidentInput({ hours, reason: "Long outage", confirm: "yes" }).ok).toBe(false);
    }
    expect(parseFailureIncidentInput({ hours: "6", reason: "no", confirm: "yes" }).ok).toBe(false);
    expect(parseFailureIncidentInput({ hours: "6", reason: "Provider errors", confirm: "" }).ok).toBe(false);
  });
});
