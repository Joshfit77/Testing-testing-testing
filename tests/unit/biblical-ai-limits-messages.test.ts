// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { MAX_TOKENS, limitMessage, quotaMessage } from "@/server/services/biblical-ai";
import { costMicros } from "@/lib/domain/ai-economics";
import { EXPECTED_COST_MICROS, expectedCostMicros } from "@/lib/domain/ai-economics";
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
    expect(expectedCostMicros("bible_study", "smart")).toBe(90_000);
  });
});
