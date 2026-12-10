// @vitest-environment node
import { describe, expect, it } from "vitest";
import { HOLD, LIMITS, MEASURED, PREFIX, heavyMemberMonth, perTurn, worstChatRequest, worstMemberMonth } from "../../scripts/ai-eval/cost-model";
import { buildSystemBlocks } from "@/lib/coach/prompt";
import { coachToolDefinitions } from "@/lib/coach/tools";
import { EXPECTED_COST_MICROS, sustainableAiBudget } from "@/lib/domain/ai-economics";

/**
 * The cost model's month for a member who uses the whole Pro allowance follows the server's budget rule
 * (reserve_ai_usage, migration 081; pinned on the database by tests/integration/ai-budget.test.ts): a larger-model
 * request is granted only while the budget still covers a standard hold for every request left after it.
 */
describe("cost model: a heavy member's month under the server's budget rule", () => {
  const atHolds = { fast: HOLD.fast, smart: HOLD.smart, plan: HOLD.plan };

  it("uses the server's own holds and budget", () => {
    expect(HOLD).toEqual({ fast: EXPECTED_COST_MICROS.chat_fast / 1e6, smart: EXPECTED_COST_MICROS.chat_smart / 1e6, plan: EXPECTED_COST_MICROS.plan / 1e6 });
    expect(LIMITS.memberBudgetUsd).toBe(sustainableAiBudget().perMemberMonthlyMicros / 1e6);
  });

  it("when requests cost what is held for them, the whole allowance fits and all ten advanced requests run on the larger model", () => {
    const m = heavyMemberMonth(atHolds);
    expect(m).toMatchObject({ served: 150, larger: 10, downgraded: 0, plansRefused: 0, stoppedEarly: false });
    expect(m.spent).toBeLessThanOrEqual(LIMITS.memberBudgetUsd);
  });

  it("when larger-model requests cost more than their holds, later ones run on the fast model so standard requests keep their room", () => {
    // Worked at the former $1.40 budget, where the rule binds within ten larger requests (at $1.90 it binds later).
    const m = heavyMemberMonth({ fast: HOLD.fast, smart: 0.2, plan: 0.2 }, 1.4);
    // Five drafts at $0.20 are $1.00. A sixth larger request needs its hold and a standard hold for each of the 144
    // requests after it: $1.00 + $0.08 + 144 x $0.0034 = $1.57, over $1.40. So all five advanced chats run on the fast
    // model. The $0.40 left then holds 117 standard requests at $0.0034, so the month stops at 122 of 150.
    expect(m).toMatchObject({ larger: 5, downgraded: 5, plansRefused: 0, served: 122, stoppedEarly: true });
    expect(m.spent).toBeCloseTo(5 * 0.2 + 117 * HOLD.fast, 6);
  });

  it("a program draft is refused, not downgraded, once the budget no longer covers the standard requests left", () => {
    const m = heavyMemberMonth({ fast: HOLD.fast, smart: 0.3, plan: 0.3 }, 1.4);
    // At the former $1.40 budget. After three drafts ($0.90): $0.90 + $0.10 + 146 x $0.0034 = $1.50, over the budget. The other two drafts are refused.
    expect(m.plansRefused).toBe(2);
    expect(m.larger).toBe(3);
    expect(m.downgraded).toBe(5);
  });

  it("at the $1.90 budget the same rule binds later: the drafts run, and the advanced chats move to the fast model", () => {
    const m = heavyMemberMonth({ fast: HOLD.fast, smart: 0.3, plan: 0.3 }, 1.9);
    // Five drafts at $0.30 are $1.50; a sixth larger request needs $1.50 + $0.10 + 144 x $0.0034 = $2.09, over $1.90.
    expect(m.plansRefused).toBe(0);
    expect(m.larger).toBe(5);
    expect(m.downgraded).toBe(5);
  });

  it("standard requests that cost more than their hold stop at the money budget, before the 150", () => {
    const m = heavyMemberMonth({ fast: 0.02, smart: HOLD.smart, plan: HOLD.plan });
    expect(m.stoppedEarly).toBe(true);
    expect(m.served).toBeLessThan(150);
    // The last request granted fitted by its hold; its real cost can pass the budget by less than one request.
    expect(m.spent).toBeLessThan(LIMITS.memberBudgetUsd + 0.02);
  });

  it("a larger budget serves at least as much, and the estimated cold-cache month fits from $1.90", () => {
    const cold = perTurn({ fast: false, smart: false });
    const served = [1.4, 1.9, 2.5, 3].map((b) => heavyMemberMonth(cold, b).served);
    expect(served).toEqual([...served].sort((a, b) => a - b));
    expect(heavyMemberMonth(cold, 1.4).stoppedEarly).toBe(true);
    expect(heavyMemberMonth(cold, 1.9)).toMatchObject({ served: 150, larger: 10, stoppedEarly: false });
  });

  it("the most a month can cost is the budget, less two larger-model holds, plus two larger-model chats at their ceiling", () => {
    expect(worstMemberMonth(1.4)).toBeCloseTo(1.4 - 2 * HOLD.smart + 2 * worstChatRequest("smart"), 6);
    expect(worstMemberMonth(2.5) - worstMemberMonth(1.4)).toBeCloseTo(1.1, 6);
  });
});

/**
 * The model prices every coach request from the size of the part all members share: the tool definitions and the
 * cached instructions. Those sizes are measured figures kept in the model, and the instructions keep growing, so a
 * figure measured once goes quietly out of date and every cost built on it comes out low. This holds the two figures
 * to the prompt and tools the app sends today: when either is more than 3% away, measure again and update the model
 * (scripts/ai-eval/cost-model.ts says how).
 */
describe("cost model: the shared part of a coach request is the size the app sends today", () => {
  const CHARS_PER_TOKEN = 3.1; // the model's own estimate, the same for every size in it
  // Exactly what the coach service sends and caches (src/server/services/ai-coach.ts): the system blocks marked for the
  // cache, and the tool definitions as JSON.
  const liveSystemChars = buildSystemBlocks({ contextText: "" }).filter((b) => b.cache_control).reduce((n, b) => n + b.text.length, 0);
  const liveToolChars = JSON.stringify(coachToolDefinitions()).length;
  const compare = (modelTokens: number, liveChars: number) => {
    const liveTokens = Math.round(liveChars / CHARS_PER_TOKEN);
    return { model_tokens: modelTokens, live_tokens: liveTokens, live_characters: liveChars, drift_pct: Math.round((Math.abs(modelTokens - liveTokens) / liveTokens) * 1000) / 10 };
  };

  it("the cached instructions are within 3% of the live size", () => {
    const seen = compare(MEASURED.cachedSystemTokens, liveSystemChars);
    expect(seen.drift_pct, JSON.stringify(seen)).toBeLessThanOrEqual(3);
  });

  it("the tool definitions are within 3% of the live size", () => {
    const seen = compare(MEASURED.toolTokens, liveToolChars);
    expect(seen.drift_pct, JSON.stringify(seen)).toBeLessThanOrEqual(3);
  });

  it("the cached part of a chat request is the two together, and a program draft sends no tools", () => {
    expect(PREFIX).toEqual({ chat: MEASURED.toolTokens + MEASURED.cachedSystemTokens, plan: MEASURED.cachedSystemTokens });
  });
});
