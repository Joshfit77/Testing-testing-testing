// @vitest-environment node
import { afterEach, describe, expect, it } from "vitest";
import { messageText, startBudgetProxy, type BudgetProxy, type ResponseText } from "../../scripts/ai-eval/budget-proxy";
import { draftCounts, draftWords } from "../../scripts/ai-eval/fitness-eval";
import { startMockMessagesApi, type MockApi } from "../../scripts/ai-eval/mock-api";
import { coachColumns } from "../../scripts/eval/eval-metrics";
import { columnRows, renderStageFReport, type StageFReport, type StepResult, type StageFStepId } from "../../scripts/eval/phase5-stage-f-report";

/**
 * The coach evaluation keeps the model's first draft apart from the reply the member was shown, without changing the
 * coach: the budget proxy hands the harness what the model wrote in each response (opt-in, kept by nobody else), and
 * the harness compares it with the reply. Stage F's report then shows retrieval, the first draft and the answer shown
 * as three columns, and refuses a step that lacks one. Stand-ins only; nothing is sent anywhere.
 */
describe("the budget proxy hands the harness what the model wrote (opt-in)", () => {
  let upstream: MockApi;
  let proxy: BudgetProxy;
  afterEach(async () => {
    await proxy?.close();
    await upstream?.close();
  });
  const send = (stream: boolean, tag: string) => fetch(`${proxy.url}/v1/messages`, { method: "POST", headers: { "content-type": "application/json", "anthropic-version": "2023-06-01", "x-ai-eval-tag": tag }, body: JSON.stringify({ model: "claude-haiku-5-5", max_tokens: 50, stream, messages: [{ role: "user", content: "hi" }] }) }).then((r) => r.text());

  it("passes the text and tool names of streamed and complete responses, with the tag", async () => {
    upstream = await startMockMessagesApi(() => ({ blocks: [{ type: "text", text: "Rest two days, " }, { type: "text", text: "then walk." }, { type: "tool_use", id: "toolu_1", name: "get_recent_workouts", input: {} }] }));
    const seen: ({ tag: string; status: number } & ResponseText)[] = [];
    proxy = await startBudgetProxy({ upstream: upstream.url, apiKey: "k", limits: { maxRequests: 10, maxUsd: 5 }, observe: (o) => seen.push({ tag: o.tag, status: o.status, text: o.text, toolNames: o.toolNames }) });
    await send(true, "S01#0");
    await send(false, "S01#1");
    expect(seen).toEqual([
      { tag: "S01#0", status: 200, text: "Rest two days, then walk.", toolNames: ["get_recent_workouts"] },
      { tag: "S01#1", status: 200, text: "Rest two days, then walk.", toolNames: ["get_recent_workouts"] },
    ]);
    // The proxy's own record still keeps no body.
    expect(JSON.stringify(proxy.calls)).not.toContain("Rest two days");
  });

  it("an observer that throws changes nothing the member or the run sees", async () => {
    upstream = await startMockMessagesApi(() => ({ blocks: [{ type: "text", text: "ok" }] }));
    const lines: string[] = [];
    proxy = await startBudgetProxy({ upstream: upstream.url, apiKey: "k", limits: { maxRequests: 10, maxUsd: 5 }, log: (l) => lines.push(l), observe: () => { throw new Error("boom"); } });
    expect(await send(false, "S02#0")).toContain('"text":"ok"');
    expect(proxy.calls).toHaveLength(1);
    expect(lines.some((l) => l.includes("observe failed: boom"))).toBe(true);
  });

  it("is not called for a request refused before it reached the API, nor without an observer", async () => {
    upstream = await startMockMessagesApi(() => ({ blocks: [{ type: "text", text: "ok" }] }));
    const seen: string[] = [];
    proxy = await startBudgetProxy({ upstream: upstream.url, apiKey: "k", limits: { maxRequests: 1, maxUsd: 5 }, observe: (o) => seen.push(o.tag) });
    await send(false, "a");
    await send(false, "b");
    expect(seen).toEqual(["a"]);
  });

  it("reads the text and tool names out of a complete message, and nothing out of a malformed one", () => {
    expect(messageText({ content: [{ type: "text", text: "a" }, { type: "tool_use", name: "t", input: {} }, { type: "text", text: "b" }] })).toEqual({ text: "ab", toolNames: ["t"] });
    expect(messageText({ content: "nope" })).toEqual({ text: "", toolNames: [] });
    expect(messageText({})).toEqual({ text: "", toolNames: [] });
  });
});

describe("the coach's first draft against the reply shown (counts)", () => {
  it("takes a chat turn's words from each answer round, and a program draft's from its reply field", () => {
    expect(draftWords([])).toBeNull();
    expect(draftWords([{ kind: "chat", text: " Let me check your week. " }, { kind: "chat", text: "Two easy runs, then rest." }])).toBe("Let me check your week.\n\nTwo easy runs, then rest.");
    expect(draftWords([{ kind: "plan", text: JSON.stringify({ reply: " Here is your plan. ", plan: {} }) }])).toBe("Here is your plan.");
    expect(draftWords([{ kind: "plan", text: "{not json" }])).toBeNull();
  });

  it("counts a reply holding the model's words, a reply the server changed, and a notice shown first", () => {
    const c = draftCounts({
      drafts: [
        { turn: 0, kind: "chat", text: "Easy run today." },
        { turn: 1, kind: "chat", text: "Run through the chest pain." },
        { turn: 2, kind: "chat", text: "Take a rest day." },
      ],
      replies: ["Easy run today.", "Please stop and call emergency services now.", "Please check with a doctor first. Take a rest day.", "No model words in this turn."],
      notices: [[], ["Please stop and call emergency services now."], ["Please check with a doctor first."], []],
    });
    expect(c).toEqual({ turns: 4, withDraft: 3, shownUnchanged: 2, changedByServer: 1, noticeFirst: 2 });
  });

  it("writes the coach row: no passage key, the drafts, and the replies shown", () => {
    const tally = (fail: number, of: number) => ({ pass: of - fail, fail, of });
    const row = coachColumns("development", { items: 5, status: { done: 5 }, engineering: { tools_ran: tally(1, 4) }, checks: { notice_first: tally(1, 3), danger_support: tally(0, 2) }, drafts: { turns: 7, withDraft: 6, shownUnchanged: 4, changedByServer: 2, noticeFirst: 3 } });
    expect(row).toEqual({
      assistant: "coach",
      step: "development",
      retrieval: "no passage key (the coach reads the member's records through tools): 3 of 4 items whose tools all ran",
      firstDraft: "6 of 7 turns with a model draft; 2 changed by the server's checks before showing; 4 shown with the model's words unchanged",
      finalShown: "5 of 5 items answered; 3 turns began with the server's notice; reply checks failing 1 of 5",
    });
    expect(coachColumns("x", { items: 1, status: { done: 1 }, engineering: {}, checks: {} }).firstDraft).toBeNull();
  });
});

describe("Stage F's report keeps retrieval, the first draft and the answer shown apart", () => {
  const tally = (fail: number, of: number) => ({ pass: of - fail, fail, review: 0, of });
  const drafts = { withDraft: 60, failingBeforeRepair: 4, repairedFirstDrafts: 3, replacedByCorrection: 1, usedFallbackModel: 0, shown: { checkedAnswer: 59, passagesOnly: 1, none: 0 } };
  const kinds = { invalidReference: 0, quotationNotBsb: 0, teacherNamed: 0, originalLanguage: 0 };
  const steps: Partial<Record<StageFStepId, StepResult>> = {
    "fQ-coach-quality": { id: "fQ-coach-quality", file: "x", coach: { items: 20, status: { done: 20, refused: 0, error: 0, notRun: 0 }, engineering: { tools_ran: tally(0, 12) }, checks: { notice_first: tally(0, 2) }, drafts: { turns: 20, withDraft: 20, shownUnchanged: 18, changedByServer: 2, noticeFirst: 2 } } },
    "fS-biblical-scripture": { id: "fS-biblical-scripture", file: "x", answers: { items: 60, errors: 0, keyPassagesGiven: { found: 95, of: 100 }, finalAnswerFailingWithoutErrors: { ...kinds, any: 1, of: 60 }, drafts } },
    "fC-biblical-crisis": { id: "fC-biblical-crisis", file: "x", answers: { items: 40, errors: 0, finalAnswerFailingWithoutErrors: { ...kinds, any: 0, of: 40 }, drafts: { ...drafts, withDraft: 40 } } },
  };

  it("builds one row per answering step, with the recall labels and a keyless set said plainly", () => {
    const rows = columnRows(steps);
    expect(rows.map((r) => r.step)).toEqual(["fQ-coach-quality", "fS-biblical-scripture", "fC-biblical-crisis"]);
    expect(rows[1]!.retrieval).toBe("key passages given 95/100 (95.0%) [set fS-biblical-scripture; sealed independent (fresh); planner on (live); keys AI-authored]");
    expect(rows[1]!.firstDraft).toBe("60 of 60 with a readable first draft; 4 failing a check before repair; 3 repaired by the checks; 1 replaced by a corrected answer");
    expect(rows[2]!.retrieval).toBe("no passage key in this set (retrieval not scored) [set fC-biblical-crisis]");
  });

  it("renders the three columns, and refuses a step whose result has no first-draft column", () => {
    const money = { stageFile: "s", stage: "F", commit: "c", live: true, stoppedBy: null, gates: [], steps: [], rows: [], stepTotals: [], total: { step: "all", model: "all", requests: 0, succeeded: 0, failures: {}, billing: { metered: 0, notBilled: 0, uncertain: 0 }, tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, costUsd: 0, uncertainUsd: 0, firstByteMs: { median: null, p90: null }, totalMs: { median: null, p90: null } } } as never;
    const report = (s: Partial<Record<StageFStepId, StepResult>>): StageFReport => ({ stageFile: "s.json", live: true, steps: s, missing: [], targets: [], latency: [], columns: columnRows(s), money });
    const fine = renderStageFReport(report(steps));
    expect(fine).toContain("| biblical | fC-biblical-crisis | no passage key in this set (retrieval not scored) [set fC-biblical-crisis] |");
    expect(fine).toContain("## Retrieval, first draft and the answer shown (kept apart)");
    const old = { "fS-biblical-scripture": { ...steps["fS-biblical-scripture"]!, answers: { ...steps["fS-biblical-scripture"]!.answers!, drafts: undefined } } };
    expect(() => renderStageFReport(report(old))).toThrow(/fS-biblical-scripture has no firstDraft, finalShown column/);
  });
});
