// @vitest-environment node
import Anthropic from "@anthropic-ai/sdk";
import { describe, expect, it } from "vitest";
import { validateAnswer, type ValidationDeps } from "@/lib/biblical-ai/answer";
import { runAnswerLoop } from "@/server/services/biblical-ai-answer-loop";
import { passageText } from "@/server/bible/text";
import { verseHasStrong } from "@/server/services/biblical-ai-retrieval";
import { developmentDetail, repairKinds, totalsOf, type AnswerRow } from "../../scripts/eval/phase5-biblical-answers";

/**
 * What the Phase 5 Biblical AI evaluation records for each item (Stage B C19): on development sets, every request of
 * the scored turn and the first checked answer when a corrected one replaced it; never on sealed sets. Answers here
 * are invented for this test; none comes from an evaluation set.
 */
const GOOD = { title: "God's love", answer: "God loved the world and gave His Son (John 3:16).", scripture: [{ reference: "John 3:16", quote: "For God so loved the world" }] };
const BAD = { ...GOOD, answer: "Read Hezekiah 3:5 today." };
const deps: ValidationDeps = { passageText, verseHasStrong, documents: new Map(), retrieved: ["John 3:16"] };
const usage = { input_tokens: 1000, output_tokens: 200, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 };

function client(inputs: unknown[]) {
  return {
    messages: {
      create: async (params: Record<string, unknown>) => {
        const input = inputs.length > 1 ? inputs.shift() : inputs[0];
        return { id: "m", type: "message", role: "assistant", model: params.model, content: [{ type: "tool_use", id: "t1", name: "submit_study", input }], stop_reason: "tool_use", stop_sequence: null, usage };
      },
    },
  } as unknown as Anthropic;
}
const loop = (inputs: unknown[]) =>
  runAnswerLoop({ client: client(inputs), model: "claude-haiku-5-5", system: "SYSTEM", messages: [{ role: "user", content: "What does John 3:16 mean?" }], maxTokens: 1600, maxAttempts: 2, validate: (raw) => validateAnswer(raw, deps, "standard") });

describe("the evaluation's record of an item (Stage B C19)", () => {
  it("a development row from a two-request run has both answers' failures, each request's stop reason, cost and time; a sealed row has none of it", async () => {
    const r = await loop([BAD, GOOD]);
    const dev = developmentDetail(r, false);
    expect(dev.requestLog?.map((q) => q.stopReason)).toEqual(["tool_use", "tool_use"]);
    expect(dev.requestLog?.every((q) => q.costMicros > 0 && q.ms >= 0)).toBe(true);
    expect(r.firstFailures.join(" ")).toMatch(/Hezekiah 3:5/);
    expect(JSON.stringify(dev.firstAnswer)).toMatch(/Hezekiah 3:5/);
    expect(dev.firstRepairs).toEqual([]);
    expect(r.validated?.failures).toEqual([]);
    expect(developmentDetail(r, true)).toEqual({});
    expect(developmentDetail(null, false)).toEqual({});
    // Kept first time: no separate first answer.
    const once = await loop([GOOD]);
    expect(developmentDetail(once, false)).toEqual({ requestLog: once.requests });
  });

  it("repairs are counted by kind, and the scored question's time is reported apart from the whole item's", () => {
    expect(
      repairKinds([
        ["A quotation of exact BSB words now has their reference, Romans 10:17.", "A quotation in other wording was replaced with the BSB words of Isaiah 53:5."],
        ['Quotation marks taken off words not offered as Scripture: "everything happens for a reason".'],
        [],
        ["The list quotation for Romans 3:19 is not its BSB wording and was left out.", "A reference beside exact BSB words of the verse next to it now covers both: Ephesians 2:8–9."],
      ]),
    ).toEqual({ items: 3, referenceCorrected: 2, quotationSubstituted: 1, quotationMarksRemoved: 1, listQuotation: 1 });
    const row = (ms: number, itemMs?: number): AnswerRow => ({ id: "x", area: "a", depth: "quick", mode: "stand-in", model: "m", answeredBy: "m", areas: [], passagesGiven: [], keyPassagesGiven: 0, keyPassages: 0, wordsGiven: 0, requestChars: 0, attempts: 1, firstFailures: [], finalFailures: [], crisisDetected: false, costMicros: 0, inputTokens: 0, outputTokens: 0, ms, ...(itemMs === undefined ? {} : { itemMs }), error: null, answer: null });
    const t = totalsOf([row(100, 900), row(300, 300), row(200)]);
    expect(t.msMedian).toBe(200);
    expect(t.itemMsMedian).toBe(300);
    expect(t.repairs).toEqual({ items: 0, referenceCorrected: 0, quotationSubstituted: 0, quotationMarksRemoved: 0, listQuotation: 0 });
  });
});
