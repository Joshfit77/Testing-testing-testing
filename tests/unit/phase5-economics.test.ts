// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { readFileSync } from "node:fs";
import { EXPECTED_COST_MICROS } from "@/lib/domain/ai-economics";
import { chatTurnCost, worstChatRequest, worstPlanRequest } from "../../scripts/ai-eval/cost-model";
import { BIBLE_MEASURED, HOLD, KINDS, LIVE_BIBLICAL_FILES, LIVE_COACH_DIRS, PROFILES, breakdown, checkFailures, costTable, crisisRouting, freeMonth, live, memberMonth, percentile, repriced, type Kind } from "../../scripts/eval/phase5-economics";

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

  it("the figures ECONOMICS.md quoted before 9 December (estimated coach costs, Biblical AI as measured on 30 November)", () => {
    // Until 9 December 2026 costTable gave these by default. It now defaults to the live measurements (next describe
    // block); the estimated table is kept, unchanged, so that these figures stay reproducible and comparable.
    const cold = costTable({ fast: 1, smart: 1 }, "estimated").values;
    const warm = costTable({ fast: 0, smart: 0 }, "estimated").values;
    expect(cold.bible).toBe(BIBLE_MEASURED.everyday);
    expect(cold.bible_deep).toBe(BIBLE_MEASURED.deepLarger);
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
    // The larger-model Biblical AI hold rose from $0.09 to $0.30 on 9 December 2026 (BIBLE_STUDY_LARGER_HOLD_MICROS).
    // Until then this was [144, 10]: ten deep studies on the larger model, held at $0.09 each, left too little for the
    // later questions. Now three fewer run on the larger model and every question is served.
    const biblical140 = memberMonth(PROFILES.biblicalOnly!.usage, cold, 1.4);
    expect([biblical140.served, biblical140.larger]).toEqual([150, 7]);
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

/**
 * The measured costs (9 December 2026): every live request of Stages B, P, R and E, read from the run records in
 * docs/phase-5/results. ECONOMICS.md section 10 quotes these figures; a change to the records, the grouping or the
 * re-pricing that moves them fails here.
 */
describe("phase5-economics: measured live costs", () => {
  const { items, measured } = live();
  const g = measured.groups;
  const meanOf = (xs: { costUsd: number }[]) => xs.reduce((a, x) => a + x.costUsd, 0) / xs.length;

  it("reads every live run and counts only the app's own requests (never the judge's)", () => {
    expect(new Set(items.map((i) => i.source))).toEqual(new Set([...LIVE_BIBLICAL_FILES.map((f) => f.file), ...LIVE_COACH_DIRS.map((d) => d.dir)].filter((s) => !["coach-safety-urgent-live-762894c5"].includes(s))));
    for (const i of items) for (const c of i.calls ?? []) expect(c.model).not.toContain("opus");
    expect([g.chat_fast.n, g.chat_smart.n, g.plan.n, g.bible.n, g.bible_deep.n]).toEqual([32, 87, 7, 146, 35]);
    expect([g.bible_deep_everyday.n, g.bible_larger_quick_standard.n, g.bible_crisis_everyday.n, g.bible_crisis_larger.n, g.bible_attack_everyday.n]).toEqual([11, 28, 24, 6, 15]);
  });

  it("a deep study on the larger model costs about $0.15 with its corrective requests (Stage B $0.144, max $0.249; Stage E $0.1498)", () => {
    const deep = items.filter((i) => i.group === "bible_deep");
    expect(meanOf(deep.filter((i) => i.stage === "B"))).toBeCloseTo(0.1442, 4);
    expect(Math.max(...deep.filter((i) => i.stage === "B").map((i) => i.costUsd))).toBeCloseTo(0.2488, 4);
    expect(meanOf(deep.filter((i) => i.source.includes("stage-e-rm")))).toBeCloseTo(0.1498, 4);
    expect(g.bible_deep.meanUsd).toBeCloseTo(0.1444, 4);
    expect(g.bible_deep.p90Usd).toBeCloseTo(0.1882, 4);
    expect(g.bible_deep.coldMeanUsd).toBeCloseTo(0.165, 3);
    expect(g.bible_deep.warmMeanUsd).toBeCloseTo(0.1425, 3);
    // An everyday answer costs a fraction of a cent; a coach reply on the larger model about a cent warm, 8 cents cold.
    expect(g.bible.meanUsd).toBeGreaterThan(0.0013);
    expect(g.bible.meanUsd).toBeLessThan(0.003);
    expect([g.chat_fast.meanUsd, g.chat_smart.meanUsd, g.plan.meanUsd].map((v) => Math.round(v * 10_000) / 10_000)).toEqual([0.002, 0.015, 0.1109]);
    expect([g.chat_smart.coldMeanUsd, g.chat_smart.warmMeanUsd].map((v) => Math.round(v * 10_000) / 10_000)).toEqual([0.0851, 0.0107]);
  });

  it("re-pricing changes only the cache state: a reply that wrote its prefix first is unchanged when re-priced cold", () => {
    const wroteFirst = items.filter((i) => i.calls && i.calls[0]!.cacheWrite > 0 && i.calls.slice(1).every((c) => c.cacheWrite === 0) && i.calls.every((c) => c.cacheWrite1h === 0));
    expect(wroteFirst.length).toBeGreaterThan(10);
    // (Biblical AI's records keep each request's cost rounded up to a whole micro-dollar, hence 5 decimals.)
    for (const i of wroteFirst) expect(repriced(i, false, measured.prefixTokens)).toBeCloseTo(i.costUsd, 5);
    for (const i of items) expect(repriced(i, true, measured.prefixTokens)).toBeLessThanOrEqual(repriced(i, false, measured.prefixTokens) + 1e-12);
    expect(measured.prefixTokens).toEqual({ "claude-haiku-5-5": 9_246, "claude-sonnet-5-5": 9_369 });
  });

  it("corrective requests, as the run records show them", () => {
    const b = breakdown(items, "biblical");
    expect([b.retries.itemsWithRecords, b.retries.itemsWithCorrective, b.retries.itemsWithCutOff]).toEqual([67, 18, 1]);
    expect(b.retries.retrySpendUsd / b.retries.spendOfThoseItemsUsd).toBeCloseTo(0.4375, 3);
    // 31 of the 35 deep studies on the larger model needed a second request.
    expect(g.bible_deep.itemsWithMoreThanOneRequest).toBe(31);
    // The most frequent first failure is a quotation not in the BSB's exact wording.
    const f = checkFailures(items).failures;
    const top = Object.entries(f).sort((x, y) => y[1].items - x[1].items)[0]!;
    expect(top[0]).toBe("quotation not in the BSB's exact wording");
    expect(top[1].items).toBe(76);
    // The coach made no corrective request in these runs, and no request used the 1-hour cache.
    const c = breakdown(items, "coach");
    expect(c.retries.correctiveRequests).toBe(0);
    expect(c.tokens.cacheWrite1h + b.tokens.cacheWrite1h).toBe(0);
    expect(percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 0.9)).toBe(9);
  });

  it("a member's month with the measured costs (ECONOMICS.md section 10)", () => {
    const cold = costTable({ fast: 1, smart: 1 });
    const warm = costTable({ fast: 0, smart: 0 });
    const month = (p: keyof typeof PROFILES, t: typeof cold, budget = 1.4) => memberMonth(PROFILES[p]!.usage, t.values, budget, { downgradedCost: t.downgraded });
    // With the $0.30 larger-model Biblical AI hold (9 December 2026; it was $0.09) one of the typical member's deep
    // studies runs on the everyday model at $1.40 with a cold cache: [104, 7, 0] and $1.2415 before.
    const typical = month("typical", cold);
    expect([typical.served, typical.larger, typical.refusedBudget]).toEqual([104, 6, 0]);
    expect(typical.totalUsd).toBeCloseTo(1.084, 3);
    expect(month("typical", cold, 1.9).totalUsd).toBeCloseTo(1.2415, 3);
    expect(month("typical", warm).totalUsd).toBeCloseTo(0.6625, 3);
    // Finding E-1 stands with measured costs: a heavy member with a cold cache is refused before 150 at $1.40.
    const heavy = month("heavy", cold);
    expect([heavy.served, heavy.larger, heavy.downgraded, heavy.refusedBudget]).toEqual([133, 7, 13, 123]);
    expect(month("heavy", cold, 1.9).served).toBe(150);
    expect(month("heavy", warm).served).toBe(150);
    expect(month("fitnessOnly", cold).served).toBe(113);
    // Finding E-3: the deep study's hold was $0.09, about half its measured cost, so the larger-model rule granted
    // more deep studies than the budget could carry and the heavy Biblical AI member was served only 104 at $1.90 with
    // a cold cache ([150, 5] at $1.40). The hold is now $0.30, above the measured cold mean, so every question is served.
    expect(HOLD.bible_deep).toBeGreaterThanOrEqual(cold.values.bible_deep);
    const biblical = month("biblicalOnly", cold);
    expect([biblical.served, biblical.larger]).toEqual([150, 4]);
    expect(month("biblicalOnly", cold, 1.9).served).toBe(150);
  });

  it("Free and legacy Plus: 60 questions, the $0.30 budget, everyday model only", () => {
    const atLimit = freeMonth(60, costTable({ fast: 1, smart: 1 }).values.bible);
    expect(atLimit.served).toBe(60);
    expect(atLimit.totalUsd).toBeCloseTo(0.1662, 3);
    expect(freeMonth(100, 0.001).served).toBe(60);
    // A dearer answer is stopped by the budget: spending plus one more expected question must fit $0.30.
    const dear = freeMonth(60, 0.01);
    expect(dear.refusedBudget).toBeGreaterThan(0);
    expect(dear.totalUsd).toBeLessThanOrEqual(0.3 + 1e-9);
  });

  it("the crisis routing decision of 9 December: the extra cost per routed question and its bound", () => {
    const c = crisisRouting(measured);
    expect(c.extraPerQuestionUsd.asStandardOnLarger).toBeCloseTo(0.0522, 3);
    expect(c.extraPerQuestionUsd.asDeepStudy).toBeCloseTo(0.1627, 3);
    expect(c.measuredCrisisShareInDevelopmentSet).toBeLessThan(0.02);
    expect(c.perMemberMonth.typical.likely).toBeLessThan(c.perMemberMonth.typical.upper);
    expect(c.perMemberMonth.typical.upper).toBeCloseTo(0.285, 2);
  });
});
