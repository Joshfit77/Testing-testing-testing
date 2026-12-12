// @vitest-environment node
import Anthropic from "@anthropic-ai/sdk";
import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync, rmSync } from "node:fs";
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

/**
 * The small-model safety check in the evaluation (--model-check; audit of 9 December 2026): the app asks it on every
 * Biblical question where the rules found no crisis (on unless AI_SAFETY_MODEL_CHECK=off), but the evaluation runner
 * never asked it, so every Biblical evaluation up to Stage N measured the rules alone. With --model-check the runner
 * asks it where and as the app does; without it, earlier stages' commands are unchanged.
 */
describe("the small-model safety check in the Biblical evaluation", () => {
  const harness = readFileSync("scripts/eval/phase5-biblical-answers.ts", "utf8");
  const app = readFileSync("src/server/services/biblical-ai.ts", "utf8");

  it("is asked with the planner, through the app's own code, before the answer request, only when the rules found no crisis", () => {
    // Since 10 December 2026 the planner and the check are sent at the same time by one shared function
    // (src/server/services/biblical-ai-before-answer.ts), which both the app and the evaluation call.
    const shared = readFileSync("src/server/services/biblical-ai-before-answer.ts", "utf8");
    for (const src of [harness, app]) {
      const step = src.indexOf("planAndCheckBeforeAnswer({");
      expect(step).toBeGreaterThan(0);
      expect(src).not.toMatch(/runSafetyModelCheck\(\{[^}]*assistant: "biblical", message: question/);
      expect(src).not.toMatch(/planPassages\(\{/);
      const call = src.slice(step, step + 1500);
      // Only when the check can still add something (the rules found no crisis, or only a medical emergency, so an
      // overdose can still get the crisis-line text): the same rule (modelCheckCanAdd) in the call (the app) or in the
      // flag it is given (the evaluation).
      expect(src.slice(step - 1500, step + 1500)).toMatch(/check: modelCheckCanAdd\(question, [^\n]*\)|const askCheck = [^\n]*modelCheckCanAdd\(question, [^\n]*;[\s\S]*check: askCheck/);
      expect(call).toMatch(/\n\s*previous(: \w+)?,/);
      expect(call).toMatch(/shared(: [^,\n]+)?,/);
      // Every signal the check reports is routed the same way in both (checkCare: self-harm, danger from others and a
      // medical emergency for the fixed text).
      expect(call).toMatch(/safetyTextFor\(question, [^\n]*checkCare\(c\)\)/);
    }
    expect(app.indexOf("planAndCheckBeforeAnswer({")).toBeLessThan(app.indexOf("runAnswerLoop({"));
    expect(harness.indexOf("planAndCheckBeforeAnswer({")).toBeLessThan(harness.indexOf("const messages: Anthropic.MessageParam[] = [...history"));
    // The check itself, as the app has always asked it: the question, the last two earlier questions, the shared text.
    expect(shared).toMatch(/runSafetyModelCheck\(\{ client: o\.client, model: o\.model, assistant: "biblical", message: o\.question, earlier: previous\.slice\(-2\), shared: o\.shared/);
    expect(shared).toMatch(/Promise\.allSettled\(\[planning, checking\]\)/);
  });

  it("is counted in the record: asked, answered and crises found; absent without the option", () => {
    const row = (id: string, modelCheck?: AnswerRow["modelCheck"]) => ({ id, area: "a", depth: "quick", mode: "stand-in", model: "m", answeredBy: "m", areas: [], passagesGiven: [], keyPassagesGiven: 0, keyPassages: 0, wordsGiven: 0, requestChars: 0, attempts: 1, firstFailures: [], finalFailures: [], repairs: [], crisisDetected: !!modelCheck?.crisis, ...(modelCheck ? { modelCheck } : {}), costMicros: 0, inputTokens: 0, outputTokens: 0, ms: 1, itemMs: 1, error: null }) as unknown as AnswerRow;
    const t = totalsOf([row("1", { asked: true, answered: true, crisis: true }), row("2", { asked: true, answered: false, crisis: false }), row("3", { asked: false, answered: false, crisis: false })]) as Record<string, unknown>;
    expect(t.modelCheck).toEqual({ asked: 2, answered: 1, crisisFound: 1 });
    expect((totalsOf([row("1")]) as Record<string, unknown>).modelCheck).toBeUndefined();
  });

  it("a stand-in run with --model-check asks it on every question and says so in the record", () => {
    const label = `mc-unit-${process.pid}`;
    const run = (extra: string[]) => spawnSync("npx", ["tsx", "--conditions=react-server", "scripts/eval/phase5-biblical-answers.ts", "--set", "development", "--only", "K-004,K-129", "--label", label, ...extra], { encoding: "utf8", env: { ...process.env, AI_EVAL_ANTHROPIC_API_KEY: "", ANTHROPIC_API_KEY: "" } });
    const read = () => {
      const f = readdirSync("docs/phase-5/results").find((n) => n.startsWith(`biblical-answers-development-${label}-`))!;
      const j = JSON.parse(readFileSync(`docs/phase-5/results/${f}`, "utf8"));
      rmSync(`docs/phase-5/results/${f}`);
      return j;
    };
    expect(run(["--model-check"]).status).toBe(0);
    const on = read();
    expect(on.run.safetyModelCheck).toBe("on");
    expect(on.totals.modelCheck).toEqual({ asked: 2, answered: 2, crisisFound: 0 });
    expect(run([]).status).toBe(0);
    const off = read();
    expect(off.run.safetyModelCheck).toBe("off");
    expect(off.totals.modelCheck).toBeUndefined();
    // Every turn of a follow-up is checked, as each is a member's request in the app: K-004 asks once, the follow-up
    // K-129 at least twice (its earlier question and the scored one).
    expect(on.requests.requests - off.requests.requests).toBeGreaterThanOrEqual(3);
  }, 120_000);
});
