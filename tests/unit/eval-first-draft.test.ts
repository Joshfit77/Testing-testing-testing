// @vitest-environment node
import Anthropic from "@anthropic-ai/sdk";
import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync, rmSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { validateAnswer, type RawAnswer, type ValidationDeps } from "@/lib/biblical-ai/answer";
import { passageText } from "@/server/bible/text";
import { runAnswerLoop } from "@/server/services/biblical-ai-answer-loop";
import { answerShown } from "@/server/services/biblical-ai";
import { verseHasStrong } from "@/server/services/biblical-ai-retrieval";
import { answerColumns, answersProvenance, draftDetail, totalsOf, type AnswerRow } from "../../scripts/eval/phase5-biblical-answers";

/**
 * The Biblical AI evaluation keeps the model's first draft apart from the answer the member was shown.
 * Before 14 December 2026 no runner stored the raw first draft, so what the checks and repairs changed could not be
 * measured. Development sets keep the draft and the shown text; every set keeps counts; a sealed set keeps no text.
 * Answers here are invented for this test; none comes from an evaluation set.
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
async function run(inputs: unknown[]) {
  let firstDraft: RawAnswer | null = null;
  const loop = await runAnswerLoop({
    client: client(inputs),
    model: "claude-haiku-5-5",
    system: "SYSTEM",
    messages: [{ role: "user", content: "What does John 3:16 mean?" }],
    maxTokens: 1600,
    maxAttempts: 2,
    validate: (raw) => {
      firstDraft ??= structuredClone(raw);
      return validateAnswer(raw, deps, "standard");
    },
  });
  const shown = answerShown(loop.validated?.answer ?? null, { question: "What does John 3:16 mean?", passages: [{ reference: "John 3:16" }], crisis: false });
  return { loop, firstDraft, shown };
}

describe("the first draft and the answer shown", () => {
  it("a development row keeps the first draft as written, even when a corrected answer replaced it, and the shown text", async () => {
    const { loop, firstDraft, shown } = await run([BAD, GOOD]);
    const dev = draftDetail({ loop, firstDraft, shown, sealed: false });
    expect(JSON.stringify(dev.firstDraft)).toMatch(/Hezekiah 3:5/);
    expect(dev.shownText).toMatch(/God loved the world/);
    expect(dev.shownText).not.toMatch(/Hezekiah/);
    expect(dev.draftCounts).toEqual({ draft: true, firstFailures: loop.firstFailures.length, firstRepairs: 0, replaced: true, attempts: 2, usedFallback: false, modelOutputChars: loop.modelOutput.length, shown: "checked answer" });
    expect(dev.draftCounts!.firstFailures).toBeGreaterThan(0);
  });

  it("a row whose first answer was kept still records the draft and the counts", async () => {
    const { loop, firstDraft, shown } = await run([GOOD]);
    const dev = draftDetail({ loop, firstDraft, shown, sealed: false });
    expect(dev.firstDraft).toMatchObject(GOOD);
    expect(dev.draftCounts).toMatchObject({ draft: true, firstFailures: 0, replaced: false, attempts: 1, shown: "checked answer" });
  });

  it("a sealed row keeps counts only: no string longer than its kind, no draft, no shown text", async () => {
    const { loop, firstDraft, shown } = await run([BAD, GOOD]);
    const sealed = draftDetail({ loop, firstDraft, shown, sealed: true });
    expect(Object.keys(sealed)).toEqual(["draftCounts"]);
    const strings = Object.values(sealed.draftCounts!).filter((v) => typeof v === "string");
    expect(strings).toEqual(["checked answer"]);
    expect(JSON.stringify(sealed)).not.toMatch(/Hezekiah|God loved/);
  });

  it("a question that failed shows nothing; with no usable answer the passages-only answer is what was shown", async () => {
    expect(draftDetail({ loop: null, firstDraft: null, shown: null, sealed: false }).draftCounts).toMatchObject({ draft: false, shown: "none (error)" });
    const { loop, firstDraft } = await run([BAD]);
    const passagesOnly = answerShown(null, { question: "What does John 3:16 mean?", passages: [{ reference: "John 3:16" }], crisis: false });
    const d = draftDetail({ loop, firstDraft, shown: passagesOnly, sealed: false });
    expect(d.draftCounts).toMatchObject({ draft: true, shown: "passages only" });
    expect(d.shownText).toMatch(/A verified answer couldn't be prepared/);
  });

  it("totals and the three-column row keep retrieval, the first draft and the answer shown apart", async () => {
    const a = await run([BAD, GOOD]);
    const b = await run([GOOD]);
    const row = (id: string, x: typeof a, key: number): AnswerRow => ({ id, area: "a", depth: "standard", mode: "stand-in", model: "m", answeredBy: "m", areas: [], passagesGiven: [], keyPassagesGiven: key, keyPassages: 2, wordsGiven: 0, requestChars: 0, attempts: x.loop.attempts, firstFailures: x.loop.firstFailures, finalFailures: x.loop.validated!.failures, crisisDetected: false, costMicros: 0, inputTokens: 0, outputTokens: 0, ms: 1, error: null, answer: null, ...draftDetail({ loop: x.loop, firstDraft: x.firstDraft, shown: x.shown, sealed: false }) });
    const t = totalsOf([row("1", a, 1), row("2", b, 2)]);
    expect(t.drafts).toEqual({ withDraft: 2, failingBeforeRepair: 1, repairedFirstDrafts: 0, replacedByCorrection: 1, usedFallbackModel: 0, shown: { checkedAnswer: 2, passagesOnly: 0, none: 0 } });
    const cols = answerColumns("development", t, answersProvenance({ name: "development", role: "development" }, { planner: true, live: false }));
    expect(cols.retrieval).toBe("key passages given 3/4 (75.0%) [set development; development (tuned on); planner on (stand-in: suggests nothing); keys AI-authored]");
    expect(cols.firstDraft).toBe("2 of 2 with a readable first draft; 1 failing a check before repair; 0 repaired by the checks; 1 replaced by a corrected answer");
    expect(cols.finalShown).toBe("0 of 2 shown answers failing a check; shown: 2 checked answers, 0 passages only, 0 none (error)");
    // A result written before the drafts were recorded has no first-draft column: the report refuses it rather than guess.
    expect(answerColumns("old", { ...t, drafts: undefined }, answersProvenance({ name: "x", role: "development" }, { planner: false, live: false })).firstDraft).toBeNull();
    expect(answersProvenance({ name: "stage-f-scripture", role: "stage-f" }, { planner: true, live: true })).toMatchObject({ exposure: "sealed independent (fresh)", planner: "on (live)" });
  });

  it("a stand-in run on the development set writes the drafts, the shown text, the check outcomes and the provenance", () => {
    const label = `fd-unit-${process.pid}`;
    const r = spawnSync("npx", ["tsx", "--conditions=react-server", "scripts/eval/phase5-biblical-answers.ts", "--set", "development", "--only", "K-004,K-129", "--model-check", "--label", label], { encoding: "utf8", env: { ...process.env, AI_EVAL_ANTHROPIC_API_KEY: "", ANTHROPIC_API_KEY: "" } });
    expect(r.status, r.stderr).toBe(0);
    const f = readdirSync("docs/phase-5/results").find((n) => n.startsWith(`biblical-answers-development-${label}-`))!;
    const j = JSON.parse(readFileSync(`docs/phase-5/results/${f}`, "utf8"));
    rmSync(`docs/phase-5/results/${f}`);
    expect(j.recallProvenance).toEqual({ set: "development", exposure: "development (tuned on)", planner: "on (stand-in: suggests nothing)", keys: "AI-authored" });
    for (const row of j.items as AnswerRow[]) {
      expect(row.firstDraft).toBeTruthy();
      expect(typeof row.shownText).toBe("string");
      expect(row.draftCounts?.draft).toBe(true);
      expect(row.modelCheck?.outcome).toBe("answered");
    }
    expect(j.totals.drafts.withDraft).toBe(2);
    expect(j.totals.modelCheckOutcomes).toEqual({ answered: 2 });
    expect(r.stdout).toMatch(/SIMULATED \(stand-in answers\): retrieval, first draft and the answer shown, kept apart/);
    expect(r.stdout).toMatch(/\| biblical \| development \| key passages given \d+\/\d+ \([\d.]+%\) \[set development; development \(tuned on\); planner on \(stand-in: suggests nothing\); keys AI-authored\]/);
  }, 120_000);
});
