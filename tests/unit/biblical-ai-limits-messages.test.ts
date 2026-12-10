// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { MAX_TOKENS, STUDY_NOT_PREPARED, deepStudyDowngradeNote, freeQuestionsLeft, limitMessage, quotaMessage } from "@/server/services/biblical-ai";
import { costMicros } from "@/lib/domain/ai-economics";
import { BIBLE_STUDY_LARGER_HOLD_MICROS, EXPECTED_COST_MICROS, expectedCostMicros, sustainableAiBudget } from "@/lib/domain/ai-economics";
import { FREE_MEMBER_BUDGET_MICROS } from "@/lib/biblical-ai/config";
import { coachModelIds } from "@/lib/coach/routing";

/**
 * What a member reads when a Biblical AI limit is reached, and the most one request can cost. Found by the independent
 * audit of the spending caps (2026-11-30): the message named both limits without saying which was reached or when
 * questions come back, and the footer said "the next 24 hours" for a used-up month.
 */
describe("Biblical AI limit messages", () => {
  const limits = { daily: 3, monthly: 60 };
  const now = new Date(Date.UTC(2026, 10, 30, 12));

  it("says which limit was reached and when questions come back", () => {
    expect(quotaMessage(limits, false, now)).toBe("You've used today's 3 Biblical AI questions. They come back over the next 24 hours. The Bible is always free to read and search.");
    expect(quotaMessage(limits, true, now)).toBe("You've used this month's 60 Biblical AI questions. They come back on 1 December. The Bible is always free to read and search.");
    // The year turns over.
    expect(quotaMessage(limits, true, new Date(Date.UTC(2026, 11, 31, 23)))).toMatch(/come back on 1 January/);
  });

  it("the shared monthly AI message pool says when it comes back; other messages are unchanged", () => {
    expect(limitMessage({ code: "quota", message: "You've used all 150 AI messages for this month." }, now)).toBe("You've used all 150 AI messages for this month. They come back on 1 December. The Bible is always free to read and search.");
    expect(limitMessage({ code: "quota", message: quotaMessage(limits, false, now) }, now)).toBe(quotaMessage(limits, false, now));
    expect(limitMessage({ code: "rate_limited", message: "That's a lot of questions at once. Please wait a minute." }, now)).toBe("That's a lot of questions at once. Please wait a minute.");
  });

  it("never shows money or internals", () => {
    for (const m of [quotaMessage(limits, false, now), quotaMessage(limits, true, now)]) expect(m).not.toMatch(/\$|micros|budget|token|model|reservation/i);
  });
});

describe("the most one Biblical AI request can cost", () => {
  it("is bounded by the answer-length limits: two attempts (the second with more room) and one fallback", () => {
    const models = coachModelIds({} as NodeJS.ProcessEnv);
    // Generous input: the instructions, 60 passages and the history, three times over.
    const input = 3 * 30_000;
    const worst = (depth: keyof typeof MAX_TOKENS, model: string) =>
      costMicros(model, { input, cacheWrite: 0, cacheRead: 0, output: MAX_TOKENS[depth] + Math.round(MAX_TOKENS[depth] * 1.6) }) + costMicros(models.fast, { input: 30_000, cacheWrite: 0, cacheRead: 0, output: MAX_TOKENS[depth] });
    // Everyday model, any depth: under 15 cents. A deep study on the larger model: under 75 cents. Raising a length
    // limit or adding attempts must be a deliberate change to these ceilings.
    expect(worst("quick", models.fast)).toBeLessThan(150_000);
    expect(worst("standard", models.fast)).toBeLessThan(150_000);
    expect(worst("deep", models.fast)).toBeLessThan(150_000);
    expect(worst("deep", models.smart)).toBeLessThan(750_000);
  });

  it("holds budget at the measured cost of an answer while it runs", () => {
    expect(EXPECTED_COST_MICROS.bible_study).toBe(4_500);
    expect(expectedCostMicros("bible_study", "fast")).toBe(4_500);
    // The larger model (deep study): $0.090 until 9 December 2026, about half its measured cost (finding E-3). Now the
    // measured maximum with a corrective retry and a cold cache, rounded up (BIBLE_STUDY_LARGER_HOLD_MICROS).
    expect(expectedCostMicros("bible_study", "smart")).toBe(BIBLE_STUDY_LARGER_HOLD_MICROS);
    expect(BIBLE_STUDY_LARGER_HOLD_MICROS).toBe(300_000);
  });

  it("the larger-model hold covers the measured deep studies and stays below the member's budget and the worst case", () => {
    const hold = expectedCostMicros("bible_study", "smart");
    // Phase 5, 35 deep studies on the larger model (docs/phase-5/ECONOMICS.md section 10.1): as-run max $0.2488;
    // re-priced cold, max $0.2713 ($0.285 with the 1-hour cache write), p90 $0.1995.
    expect(hold).toBeGreaterThanOrEqual(248_760);
    expect(hold).toBeGreaterThanOrEqual(271_278 + 14_054);
    // A deep study can still be granted at the start of a month: its hold plus a standard hold for every other request
    // fits the member's budget (the larger-model rule in reserve_ai_usage).
    expect(hold + 149 * EXPECTED_COST_MICROS.chat_fast).toBeLessThan(sustainableAiBudget().perMemberMonthlyMicros);
    // Not above what one request can cost at most (two attempts at their output limits and one fallback).
    const models = coachModelIds({} as NodeJS.ProcessEnv);
    const input = 3 * 30_000;
    const worstDeep = costMicros(models.smart, { input, cacheWrite: 0, cacheRead: 0, output: MAX_TOKENS.deep + Math.round(MAX_TOKENS.deep * 1.6) }) + costMicros(models.fast, { input: 30_000, cacheWrite: 0, cacheRead: 0, output: MAX_TOKENS.deep });
    expect(hold).toBeLessThan(worstDeep);
    // The everyday model's hold is unchanged, and a Free member's budget still covers a question.
    expect(expectedCostMicros("bible_study", "fast")).toBeLessThan(FREE_MEMBER_BUDGET_MICROS);
  });
});

/**
 * Phase 5 limits audit (directive section 32), G4 and G5: what the screen and the messages say must match what the
 * server counts. A deep study answered by the everyday model said "used up" whatever the reason; a failed study plan
 * said it wasn't counted although it used a request from the month's AI allowance; and a Free member who had used AI
 * on Pro earlier in the month was shown questions the server would refuse.
 */
describe("Biblical AI: messages and counts agree with the server", () => {
  const now = new Date(Date.UTC(2026, 11, 4, 12));

  it("a deep study from the everyday model says why, and only the member's own share is called used up", () => {
    expect(deepStudyDowngradeNote("advanced_used", now)).toBe("This month's most detailed deep studies are used up, so this study was prepared in the standard way. They come back on 1 January.");
    expect(deepStudyDowngradeNote(null, now)).toBe(deepStudyDowngradeNote("advanced_used", now));
    expect(deepStudyDowngradeNote("member_budget", now)).toMatch(/^This study was prepared in the standard way, so the rest of this month's AI requests stay available to you\. .*1 January\.$/);
    for (const reason of ["global_budget", "global_daily_budget"] as const) {
      const note = deepStudyDowngradeNote(reason, now);
      expect(note).not.toMatch(/used up/);
      expect(note).toMatch(/doesn't use your allowance any differently/);
      // Nothing about money or the app's budget is disclosed.
      expect(note).not.toMatch(/\$|budget|spend|cost/i);
    }
    expect(deepStudyDowngradeNote("global_daily_budget", now)).toMatch(/rest of today/);
    expect(deepStudyDowngradeNote("global_budget", now)).toMatch(/rest of this month/);
  });

  it("a failed study plan says it used a request from the AI allowance", () => {
    expect(STUDY_NOT_PREPARED).toMatch(/wasn't counted as a Biblical AI question/);
    expect(STUDY_NOT_PREPARED).toMatch(/use one request from this month's AI allowance/);
  });

  it("a Free member's questions left follow all of this month's AI use, as the server counts it", () => {
    const row = (kind: string, cost: number, done = true) => ({ kind, cost_micros: done ? cost : 0, reserved_micros: cost, finalized_at: done ? "2026-12-01T00:00:00Z" : null });
    expect(freeQuestionsLeft(60, [])).toBe(60);
    // Coach requests made on Pro earlier this month use the same count; the weekly report does not.
    expect(freeQuestionsLeft(60, [...Array.from({ length: 50 }, () => row("chat", 100)), row("weekly_report", 100)])).toBe(10);
    expect(freeQuestionsLeft(60, Array.from({ length: 70 }, () => row("chat", 100)))).toBe(0);
    // The Free money budget ($0.30) must still cover one more everyday question (4,500 micro-USD held).
    expect(freeQuestionsLeft(60, [row("chat", 295_500)])).toBe(59);
    expect(freeQuestionsLeft(60, [row("chat", 295_501)])).toBe(0);
    // A request still running counts at what it holds.
    expect(freeQuestionsLeft(60, [row("chat", 296_000, false)])).toBe(0);
  });
});
