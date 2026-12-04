// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { EXPECTED_COST_MICROS } from "@/lib/domain/ai-economics";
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
    const fitness140 = memberMonth(PROFILES.fitnessOnly!.usage, cold, 1.4);
    expect([fitness140.served, fitness140.larger, fitness140.downgraded, fitness140.refusedBudget]).toEqual([114, 7, 3, 36]);
    const fitness190 = memberMonth(PROFILES.fitnessOnly!.usage, cold, 1.9);
    expect(fitness190.served).toBe(150);
    expect(fitness190.totalUsd).toBeCloseTo(1.8394, 3);
    const heavy140 = memberMonth(PROFILES.heavy!.usage, cold, 1.4);
    expect([heavy140.served, heavy140.larger, heavy140.downgraded, heavy140.refusedBudget]).toEqual([126, 7, 13, 130]);
    const heavy190 = memberMonth(PROFILES.heavy!.usage, cold, 1.9);
    expect(heavy190.served).toBe(150);
    expect(heavy190.totalUsd).toBeCloseTo(1.7794, 3);
    expect(memberMonth(PROFILES.heavy!.usage, warm, 1.4).served).toBe(150);
    const biblical140 = memberMonth(PROFILES.biblicalOnly!.usage, cold, 1.4);
    expect([biblical140.served, biblical140.larger]).toEqual([144, 10]);
    expect(memberMonth(PROFILES.biblicalOnly!.usage, cold, 1.9).served).toBe(150);
  });
});
