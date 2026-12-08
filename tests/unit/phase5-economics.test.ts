// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { readFileSync } from "node:fs";
import { EXPECTED_COST_MICROS } from "@/lib/domain/ai-economics";
import { chatTurnCost, worstChatRequest, worstPlanRequest } from "../../scripts/ai-eval/cost-model";
import { HOLD, KINDS, PROFILES, costTable, memberMonth, type Kind } from "../../scripts/eval/phase5-economics";

/**
 * The member-month model behind docs/phase-5/ECONOMICS.md (directive sections 27 to 32). It must apply the server's
 * rules (reserve_ai_usage, migration 081) the way the server does, and the figures the report quotes are pinned here,
 * so a change to the model, the holds or the measured costs that moves them fails this test instead of silently
 * changing the report. No provider is involved.
 */
const flat = (usd: number) => Object.fromEntries(KINDS.map((k) => [k, usd])) as Record<Kind, number>;

describe("phase5-economics: a member's month under the server's rules", () => {
  it("stops at 150 requests, whatever the budget", () => {
    const r = memberMonth({ chat_fast: 200 }, flat(0.001), 100);
    expect(r.served).toBe(150);
    expect(r.refusedAllowance).toBe(50);
    expect(r.refusedBudget).toBe(0);
  });

  it("uses the larger model for at most 10 requests; further chats and deep studies run on the everyday model", () => {
    const r = memberMonth({ chat_smart: 12, bible_deep: 3 }, flat(0.001), 100);
    expect(r.larger).toBe(10);
    expect(r.downgraded).toBe(5);
    expect(r.served).toBe(15);
  });

  it("refuses a program draft instead of downgrading it when the larger model is not allowed", () => {
    const r = memberMonth({ plan: 12 }, flat(0.001), 100);
    expect(r.served).toBe(10);
    expect(r.draftsRefused).toBe(2);
    expect(r.downgraded).toBe(0);
  });

  it("allows the larger model only while the budget still covers a standard request for every request left", () => {
    // Budget just short of one larger hold plus 149 standard holds: the first larger request is downgraded.
    const need = HOLD.chat_smart + 149 * (EXPECTED_COST_MICROS.chat_fast / 1_000_000);
    const below = memberMonth({ chat_smart: 1 }, flat(0), need - 0.0001);
    expect(below.larger).toBe(0);
    expect(below.downgraded).toBe(1);
    const at = memberMonth({ chat_smart: 1 }, flat(0), need);
    expect(at.larger).toBe(1);
  });

  it("compares spending plus the request's hold (not its final cost) with the budget, so the last request can overshoot", () => {
    // Each request really costs $0.50 but holds only the everyday estimate. At $1.00 spent the hold still fits under
    // $1.40, so a third is granted and the month ends at $1.50; the fourth is refused.
    expect(HOLD.chat_fast).toBeLessThan(0.4);
    const r = memberMonth({ chat_fast: 10 }, flat(0.5), 1.4);
    expect(r.served).toBe(3);
    expect(r.refusedBudget).toBe(7);
    expect(r.totalUsd).toBeCloseTo(1.5, 10);
  });

  it("the figures ECONOMICS.md quotes (measured and estimated costs, cold and warm cache)", () => {
    const cold = costTable({ fast: 1, smart: 1 }).values;
    const warm = costTable({ fast: 0, smart: 0 }).values;
    // The coach's shared instructions and tool definitions were measured again on 8 December 2026 (61,539 and 21,815
    // characters; 58,340 and 21,084 on 3 December), so every cold-cache coach cost rose. Until then these were
    // [114, 7, 3, 36] and $1.8394 for the Fitness member, [126, 7, 13, 130] and $1.7794 for the member of both
    // assistants. One fewer request now runs on the larger model at $1.40, and more everyday requests fit. ECONOMICS.md
    // 2.3 quotes both sets; its tables still show the 3 December sizes until they are regenerated.
    const fitness140 = memberMonth(PROFILES.fitnessOnly!.usage, cold, 1.4);
    expect([fitness140.served, fitness140.larger, fitness140.downgraded, fitness140.refusedBudget]).toEqual([128, 6, 4, 22]);
    const fitness190 = memberMonth(PROFILES.fitnessOnly!.usage, cold, 1.9);
    expect(fitness190.served).toBe(150);
    expect(fitness190.totalUsd).toBeCloseTo(1.8915, 3);
    const heavy140 = memberMonth(PROFILES.heavy!.usage, cold, 1.4);
    expect([heavy140.served, heavy140.larger, heavy140.downgraded, heavy140.refusedBudget]).toEqual([143, 6, 14, 113]);
    const heavy190 = memberMonth(PROFILES.heavy!.usage, cold, 1.9);
    expect(heavy190.served).toBe(150);
    expect(heavy190.totalUsd).toBeCloseTo(1.8193, 3);
    expect(memberMonth(PROFILES.heavy!.usage, warm, 1.4).served).toBe(150);
    const biblical140 = memberMonth(PROFILES.biblicalOnly!.usage, cold, 1.4);
    expect([biblical140.served, biblical140.larger]).toEqual([144, 10]);
    expect(memberMonth(PROFILES.biblicalOnly!.usage, cold, 1.9).served).toBe(150);
  });

  it("the cache-setting figures ECONOMICS.md quotes (sections 2.3, 2.4, 5 and 5.1; both settings off by default)", () => {
    // 0.595, 0.2706 and 0.284 until the coach's shared instructions and tools were measured again on 8 December 2026
    // (see the note in the test above); ECONOMICS.md 2.3 quotes both.
    expect(worstChatRequest("smart", "1h")).toBeCloseTo(0.5994, 3);
    expect(worstPlanRequest({ ttl: "1h" })).toBeCloseTo(0.2747, 3);
    expect(worstPlanRequest({ ttl: "1h", catalogCached: true })).toBeCloseTo(0.2881, 3);
    // The generated results the report quotes from (regenerated by scripts/eval/phase5-economics.ts; the worst month
    // and the Biblical worst case measure retrieval sizes, too slow to recompute here).
    const results = JSON.parse(readFileSync("docs/phase-5/results/economics.json", "utf8")) as {
      worstMonth: { budget: number; worstMonthUsd: number; overshootUsd: number }[];
      worstMonthCacheSettings: { budget: number; worstMonthUsd: number; overshootUsd: number }[];
      worstSingleRequestCacheSettings: { feature: string; setting: string; worstUsd: number }[];
      caching: { key: string; bySubscribers: { subscribers: number; savingUsd: number; missFiveMin: number; missOneHour: number }[] }[];
      catalogCaching: { bySubscribers: { subscribers: number; uncachedUsd: number; fiveMinUsd: number; oneHourUsd: number }[] };
    };
    for (const w of results.worstMonth) expect(w.overshootUsd).toBeCloseTo(0.92, 2);
    for (const w of results.worstMonthCacheSettings) expect(w.overshootUsd).toBeCloseTo(1.03, 2);
    expect(results.worstMonthCacheSettings.find((w) => w.budget === 1.4)!.worstMonthUsd).toBeCloseTo(2.43, 2);
    expect(results.worstSingleRequestCacheSettings.find((w) => w.feature.startsWith("Biblical AI, deep study") && w.setting === "1-hour cache")!.worstUsd).toBeCloseTo(0.4888, 3); // 0.4773 until the founder's decisions D-19 to D-21 and safety round 6 (4 December 2026) lengthened the Biblical AI instructions
    const larger = ["coach_chat_larger", "coach_draft", "biblical_larger"];
    const saving = (n: number) => results.caching.filter((c) => larger.includes(c.key)).reduce((a, c) => a + c.bySubscribers.find((b) => b.subscribers === n)!.savingUsd, 0);
    // -6.14, 68.02, 184.17 and 385.23 until D-19 to D-21 and safety round 6 (4 December 2026) lengthened the Biblical
    // AI instructions; ECONOMICS.md 5 and 5.1 quote both.
    expect(saving(100)).toBeCloseTo(-6.275, 2);
    expect(saving(500)).toBeCloseTo(69.585, 2);
    expect(saving(1000)).toBeCloseTo(188.343, 2);
    expect(saving(5000)).toBeCloseTo(393.755, 2);
    const chat1000 = results.caching.find((c) => c.key === "coach_chat_larger")!.bySubscribers.find((b) => b.subscribers === 1000)!;
    const average = (miss: number, ttl: "5m" | "1h") => miss * chatTurnCost("smart", false, undefined, ttl) + (1 - miss) * chatTurnCost("smart", true, undefined, ttl);
    expect(average(chat1000.missFiveMin, "5m")).toBeCloseTo(0.085, 2);
    expect(average(chat1000.missOneHour, "1h")).toBeCloseTo(0.041, 2);
    const catalog = Object.fromEntries(results.catalogCaching.bySubscribers.map((b) => [b.subscribers, [b.uncachedUsd, b.fiveMinUsd, b.oneHourUsd]]));
    const quoted: Record<number, number[]> = { 100: [2.62, 3.2, 4.04], 500: [13.08, 14.7, 7.36], 1000: [26.17, 26.44, 4.84], 5000: [130.85, 58.13, 6.54], 10000: [261.69, 46.99, 13.08], 25000: [654.23, 35.72, 32.71] };
    for (const [n, figures] of Object.entries(quoted)) figures.forEach((f, i) => expect(catalog[Number(n)]![i]).toBeCloseTo(f, 2));
  });
});
