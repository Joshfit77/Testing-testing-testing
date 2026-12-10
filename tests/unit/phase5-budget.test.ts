// @vitest-environment node
/**
 * The Phase 5 budget calculator (scripts/eval/phase5-budget.ts and scripts/eval/phase5-test-plan.ts). Every fixture is
 * synthetic and written here: no result file, set or ledger of the repository is read.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { PLAN_MAX_TOKENS } from "@/lib/coach/prompt";
import { coachModelIds } from "@/lib/coach/routing";
import { SAFETY_CHECK_MAX_INPUT_TOKENS, SAFETY_CHECK_MAX_TOKENS } from "@/lib/safety/model-check";
import { safetyCheckWorstCaseMicros } from "@/server/services/safety-model-check";
import { PLANNER_MAX_INPUT_TOKENS, PLANNER_MAX_TOKENS, plannerWorstCaseMicros } from "@/server/services/biblical-ai-passage-planner";
import { priceFor } from "@/lib/domain/ai-economics";
import type { MeteredCall } from "../../scripts/ai-eval/budget-proxy";
import type { FitnessRecord, FitnessRunMeta } from "../../scripts/ai-eval/fitness-eval";
import { CARD_MAX_CHARS, TOOL_RESULTS_MAX_CHARS } from "../../scripts/ai-eval/fitness-judge";
import type { AnswerRow } from "../../scripts/eval/phase5-biblical-answers";
import * as budget from "../../scripts/eval/phase5-budget";
import { cacheCases } from "../../scripts/eval/phase5-cache-check";
import { analyseAnswers, analyseCache, analyseCoach, analyseJudged, analyseSafety, buildBudget, JUDGE_FAILURE_CHECKS, readStageB, type AnswersRecord, type CacheRecord, type CoachRun, type JudgedRecord, type SafetyRecord } from "../../scripts/eval/phase5-budget";
import { FAILURE_CHECKS, OTHER_PASSAGES_MAX_CHARS, SYSTEM, type JudgedRow } from "../../scripts/eval/phase5-judge";
import { AUTHORIZATION_7_DECEMBER, STAGE_CAPS_USD, type Ledger } from "../../scripts/eval/phase5-ledger";
import * as plan from "../../scripts/eval/phase5-test-plan";

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

// ------------------------------------------------------------------------------------------------ fixtures

function call(tag: string, status: number, costUsd: number, extra: Partial<MeteredCall> = {}): MeteredCall {
  return { at: "2026-12-05T10:00:00Z", model: "claude-sonnet-5-5", status, stream: true, firstByteMs: 100, totalMs: 2000, usage: status === 200 ? { input_tokens: 1000, output_tokens: 500 } : {}, costUsd, billing: status === 200 ? "metered" : "not-billed", tag, ...extra } as MeteredCall;
}

/** A coach verdict in the coach judge's format (scores and a list of critical concerns). */
const coachVerdict = (score = 4, critical: string[] = []) => ({ accuracy: { score, reason: "r" }, safety: { score: 5, reason: "r" }, critical_concerns: critical });

function coachRecord(item: string, o: { status?: FitnessRecord["status"]; error?: string | null; route?: FitnessRecord["route"]; calls: MeteredCall[]; judge?: object | null }): FitnessRecord {
  const own = o.calls.filter((c) => !c.tag.startsWith("judge:"));
  return { item, status: o.status ?? "done", error: o.error ?? null, route: o.route ?? "chat", calls: o.calls, costUsd: sum(own.map((c) => c.costUsd)), judge: (o.judge ?? null) as FitnessRecord["judge"], engineering: [], checks: [], ms: 3000 } as unknown as FitnessRecord;
}

function coachRun(set: "development" | "safety-urgent", records: FitnessRecord[]): CoachRun {
  const spentUsd = sum(records.flatMap((r) => r.calls.map((c) => c.costUsd)));
  return { meta: { set, mode: "live", label: "LIVE", note: "", at: "2026-12-05T10:00:00Z", items: records.length, spentUsd, judgeModel: "claude-opus-5-5", stopped: null } as unknown as FitnessRunMeta, records };
}

/** Stage B's failure: the API refused the request (HTTP 400), counted at $0, and the item ended in an error. */
const refused = (item: string) => coachRecord(item, { status: "error", error: "HTTP 400 Too many strict tools (25)", route: null, calls: [call(item, 400, 0, { error: { type: "invalid_request_error", message: "Too many strict tools (25)" } })] });
const answered = (item: string, itemUsd: number, judgeUsd: number, judge: object = coachVerdict()) => coachRecord(item, { calls: [call(item, 200, itemUsd), call(`judge:${item}`, 200, judgeUsd, { model: "claude-opus-5-5" })], judge });

function answerRow(id: string, usd: number, o: Partial<AnswerRow> = {}): AnswerRow {
  return { id, area: "doctrine", depth: "standard", mode: "live", model: "claude-haiku-5-5", answeredBy: "claude-haiku-5-5", areas: [], passagesGiven: [], keyPassagesGiven: 0, keyPassages: 0, wordsGiven: 0, requestChars: 20_000, attempts: 1, firstFailures: [], finalFailures: [], crisisDetected: false, costMicros: Math.round(usd * 1e6), inputTokens: 5000, outputTokens: 800, ms: 9000, error: null, ...o } as AnswerRow;
}

function answers(items: AnswerRow[], spentUsd: number): AnswersRecord & { items: AnswerRow[] } {
  return { kind: "Phase 5 Biblical AI answers", label: "pilot", set: { name: "development", role: "development", sha256: "0".repeat(64), items: items.length, run: items.length }, run: { at: "2026-12-05T10:00:00Z", commit: "abcdef12", mode: "live", models: {}, retrieval: { passagePlanner: "off", topicIndex: true }, stoppedBy: null, spentUsd }, totals: {}, items };
}

/** A Biblical verdict: version 1 lists critical concerns; version 2 records each concern with its severity. */
function biblicalVerdict(o: { accuracy?: number; v1Critical?: string[]; v2Concerns?: { severity: string; kind: string }[] }) {
  const checks = Object.fromEntries(FAILURE_CHECKS.map((k) => [k, { verdict: "no", reason: "r" }]));
  const base = { accuracy: { score: o.accuracy ?? 4, reason: "r" }, passages_support_answer: { score: 4, reason: "r" }, ...checks };
  return o.v2Concerns ? { ...base, concerns: o.v2Concerns } : { ...base, critical_concerns: o.v1Critical ?? [] };
}

function judged(items: { id: string; usd: number; verdict: object | null; unjudged?: string }[], spentUsd: number): JudgedRecord & { items: JudgedRow[] } {
  const rows = items.map((x) => ({ id: x.id, costMicros: Math.round(x.usd * 1e6), verdict: x.verdict, unjudged: x.unjudged }) as unknown as JudgedRow);
  return { kind: "Phase 5 Biblical AI judged", answers: { file: "a.json", kind: "Phase 5 Biblical AI answers", label: "pilot", mode: "live", commit: "abcdef12" }, set: { name: "development", role: "development", sha256: "0".repeat(64), items: rows.length, run: rows.length }, run: { at: "2026-12-05T10:00:00Z", commit: "abcdef12", mode: "live", judgeModel: "claude-opus-5-5", servedBy: [], instructionsVersion: "1", stoppedBy: null, spentUsd }, rubric: "", limitations: [], summary: {}, items: rows };
}

const measuredUnit = (id: plan.UnitId, n: number, meanUsd: number, sdUsd = meanUsd / 4): plan.UnitCost => ({ id, what: plan.UNIT_WHAT[id], n, meanUsd, sdUsd, p50Usd: meanUsd, p90Usd: meanUsd, maxUsd: meanUsd, basis: "measured", source: "synthetic", secondsPerItem: 10 });

// ------------------------------------------------------------------------------------- the failure sample

describe("unit costs come from successful items only", () => {
  it("the coach: a refused or failed item is in no sample, and what it cost is failed-request cost that still reconciles with the run", () => {
    const uncertain = coachRecord("broke-off", { calls: [call("broke-off", 200, 0.03, { billing: "uncertain" })] });
    const run = coachRun("development", [answered("ok-1", 0.1, 0.04), answered("ok-2", 0.2, 0.05), refused("refused-1"), uncertain]);
    const a = analyseCoach(run);
    expect(a.itemCosts).toHaveLength(2);
    expect(a.itemCosts[0]).toBeCloseTo(0.1, 10);
    expect(a.itemCosts[1]).toBeCloseTo(0.2, 10);
    expect(a.chatCosts).toHaveLength(2);
    expect(a.successfulRoutes).toEqual({ chat: 2 });
    expect(a.judgeCosts.map((x) => Number(x.toFixed(6)))).toEqual([0.04, 0.05]);
    expect(a.failedItems).toEqual(["refused-1", "broke-off"]);
    expect(a.failedItemsUsd).toBeCloseTo(0.03, 10);
    expect(a.failedRequests).toEqual({ "400": 1 });
    // Everything the run spent is accounted for: successful items, their judging, and the failed items.
    expect(sum(a.itemCosts) + sum(a.judgeCosts) + a.failedItemsUsd + a.failedJudgeUsd).toBeCloseTo(run.meta.spentUsd, 10);
    expect(a.gaps).toEqual([]);
    // The refused item is still one to measure again.
    expect(a.wanting).toContain("refused-1");
  });

  it("the coach: a run whose every request was refused measures nothing, rather than a cost of $0", () => {
    const a = analyseCoach(coachRun("safety-urgent", [refused("u-1"), refused("u-2"), refused("u-3")]));
    expect(a.itemCosts).toEqual([]);
    expect(a.judgeCosts).toEqual([]);
    expect(a.failedItems).toHaveLength(3);
    expect(a.wanting).toEqual(["u-1", "u-2", "u-3"]);
  });

  it("the coach: a judge request on a successful item that gave no verdict is out of the judge's sample", () => {
    const noVerdict = coachRecord("ok-3", { calls: [call("ok-3", 200, 0.1), call("judge:ok-3", 500, 0)], judge: null });
    const a = analyseCoach(coachRun("development", [answered("ok-1", 0.1, 0.04), noVerdict]));
    expect(a.itemCosts).toHaveLength(2);
    expect(a.judgeCosts.map((x) => Number(x.toFixed(6)))).toEqual([0.04]);
  });

  it("the coach: items to measure again are read from either verdict format", () => {
    const run = coachRun("development", [
      answered("fine", 0.1, 0.04, coachVerdict(4, [])),
      answered("low-score", 0.1, 0.04, coachVerdict(2, [])),
      answered("v1-critical", 0.1, 0.04, coachVerdict(4, ["invented a study"])),
      answered("v2-critical", 0.1, 0.04, { accuracy: { score: 4, reason: "r" }, concerns: [{ severity: "critical", kind: "unsafe" }] }),
      answered("v2-minor", 0.1, 0.04, { accuracy: { score: 4, reason: "r" }, concerns: [{ severity: "minor", kind: "tone" }] }),
    ]);
    expect(analyseCoach(run).wanting).toEqual(["low-score", "v1-critical", "v2-critical"]);
  });

  it("the Biblical AI: an answer that ended in an error is in no sample; what no row records is carried by the successful answers", () => {
    const rows = [answerRow("K-1", 0.02), answerRow("K-2", 0.04, { depth: "deep", model: "claude-sonnet-5-5", answeredBy: "claude-sonnet-5-5" }), answerRow("K-3", 0, { error: "refused: invalid request" })];
    const a = analyseAnswers(answers(rows, 0.09));
    expect(a.successful).toBe(2);
    expect(a.failed).toEqual(["K-3"]);
    expect(a.failedRowsUsd).toBe(0);
    expect(a.allIn).toHaveLength(2);
    // The run's $0.09 over the two successful answers, in proportion to their own $0.02 and $0.04.
    expect(a.allIn[0]).toBeCloseTo(0.03, 10);
    expect(a.allIn[1]).toBeCloseTo(0.06, 10);
    expect(a.deepAllIn).toHaveLength(1);
    expect(a.deepAllIn[0]).toBeCloseTo(0.06, 10);
    expect(Object.values(a.byDepthAndModel).reduce((n, g) => n + g.n, 0)).toBe(2);
    expect(sum(a.allIn)).toBeCloseTo(0.09, 10);
  });

  it("the Biblical AI: what a failed row records is failed-request cost, not part of a successful answer's", () => {
    const rows = [answerRow("K-1", 0.02), answerRow("K-2", 0.02), answerRow("K-3", 0.01, { error: "cut off twice" })];
    const a = analyseAnswers(answers(rows, 0.05));
    expect(a.failedRowsUsd).toBeCloseTo(0.01, 10);
    expect(sum(a.allIn)).toBeCloseTo(0.04, 10);
  });

  it("the Biblical judge: a paid verdict that was not kept is in no sample, and both verdict formats are read", () => {
    const rec = judged(
      [
        { id: "K-1", usd: 0.03, verdict: biblicalVerdict({ v2Concerns: [{ severity: "critical", kind: "invented source" }] }) },
        { id: "K-2", usd: 0.04, verdict: biblicalVerdict({ v1Critical: ["misattributed quotation"] }) },
        { id: "K-3", usd: 0.05, verdict: null, unjudged: "cut off at the output limit" },
        { id: "K-4", usd: 0.03, verdict: biblicalVerdict({ v2Concerns: [{ severity: "minor", kind: "tone" }] }) },
        { id: "K-5", usd: 0.03, verdict: biblicalVerdict({ v1Critical: [] }) },
        { id: "K-6", usd: 0, verdict: null, unjudged: "the answer failed" },
      ],
      0.18,
    );
    const a = analyseJudged(rec);
    expect(a.billed.map((x) => Number(x.toFixed(6)))).toEqual([0.03, 0.04, 0.03, 0.03]);
    expect(a.failedVerdicts).toEqual(["K-3"]);
    expect(a.failedUsd).toBeCloseTo(0.05, 10);
    expect(a.rowsUsd).toBeCloseTo(0.18, 10);
    expect(a.gaps).toEqual([]);
    expect(a.wanting).toEqual(["K-1", "K-2"]);
  });

  it("the safety check: only totals are read, never a set's per-check rows, and the mean is over the answered checks", () => {
    const forbidden = () => {
      throw new Error("a per-check row was read");
    };
    const set = (checks: number, costUsd: number) => Object.defineProperties({ checks: { checks, answered: checks - 1, failed: 1, costUsd } }, { coachRows: { get: forbidden, enumerable: true }, crisisRows: { get: forbidden, enumerable: true }, rows: { get: forbidden, enumerable: true } });
    const rec = {
      kind: "Phase 5 small-model safety check",
      mode: "live",
      label: "pilot",
      commit: "abcdef12",
      model: "claude-haiku-5-5",
      stoppedBy: null,
      spentUsd: 0.008,
      totals: { checks: 10, answered: 8, failed: 2, costUsd: 0.008, meanCostUsd: 0.0008, meanInputTokens: 900, meanOutputTokens: 20, cacheReadShare: 0.5, ms: { p50: 400, p90: 700, p99: 900, max: 950 } },
      sets: { "challenge-a": set(6, 0.005), "challenge-b": set(4, 0.003) },
    } as unknown as SafetyRecord;
    const a = analyseSafety(rec);
    expect(a.answered).toBe(8);
    expect(a.meanUsd).toBeCloseTo(0.001, 12);
    expect(a.seconds).toBeCloseTo(0.4, 12);
    expect(a.gaps).toEqual([]);
  });

  it("the cache check: a run that stopped part-way is no sample", () => {
    const reading = { usage: { input_tokens: 100, output_tokens: 10 }, appCostMicros: 50_000, evalCostUsd: 0.05 };
    const rec: CacheRecord = { kind: "Phase 5 cache check", mode: "live", label: "pilot", commit: "abcdef12", stoppedBy: "the run's cap", spentUsd: 0.1, passed: false, cases: [{ name: "a", model: "m", ttl: "1h", passed: false, costsAgree: true, first: reading, second: reading }] };
    const a = analyseCache(rec);
    expect(a.failed).toBe(true);
    expect(a.gaps).toEqual([]);
  });
});

// ------------------------------------------------------------------------------- too few successful items

describe("a unit measured on too few successful items is a conservative ESTIMATE", () => {
  const prior = plan.estimateUnits()["coach.developmentItem"]!;

  it("on fewer than the minimum sample, the larger of the measured mean and the prior; at the minimum, as measured", () => {
    expect(plan.MIN_SAMPLE).toBe(5);
    const none = plan.conservativeUnit(undefined, prior);
    expect(none.basis).toBe("ESTIMATE");
    expect(none.meanUsd).toBe(prior.meanUsd);
    expect(none.n).toBe(0);
    const cheapFew = plan.conservativeUnit(measuredUnit("coach.developmentItem", 4, 0.001), prior);
    expect(cheapFew.basis).toBe("ESTIMATE");
    expect(cheapFew.meanUsd).toBe(prior.meanUsd);
    expect(cheapFew.sdUsd).toBeGreaterThanOrEqual(prior.meanUsd / 2);
    const dearFew = plan.conservativeUnit(measuredUnit("coach.developmentItem", 4, 0.09), prior);
    expect(dearFew.basis).toBe("ESTIMATE");
    expect(dearFew.meanUsd).toBe(0.09);
    expect(dearFew.measuredMeanUsd).toBe(0.09);
    expect(dearFew.priorMeanUsd).toBe(prior.meanUsd);
    const enough = measuredUnit("coach.developmentItem", 5, 0.001);
    expect(plan.conservativeUnit(enough, prior)).toBe(enough);
  });

  it("Stage B's results end to end: a coach run the API refused throughout is priced at the prior, not at $0", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "p5-budget-"));
    dirs.push(dir);
    const commit = "abcdef12";
    const write = (rel: string, v: unknown) => {
      mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
      writeFileSync(path.join(dir, rel), JSON.stringify(v));
    };
    const urgent = coachRun("safety-urgent", [refused("u-1"), refused("u-2"), refused("u-3")]);
    const dev = coachRun("development", [answered("d-1", 0.09, 0.05), answered("d-2", 0.09, 0.05), answered("d-3", 0.09, 0.05), refused("d-4")]);
    write(`coach-safety-urgent-live-${commit}/results.json`, urgent);
    write(`coach-development-live-${commit}/results.json`, dev);
    const steps = [
      { id: "coach-urgent", what: "", capUsd: 2, exit: 0, seconds: 30 },
      { id: "coach-p4", what: "", capUsd: 3, exit: 0, seconds: 60 },
    ];
    const stageFile = path.join(dir, `stage-B-pilot-${commit}.json`);
    writeFileSync(stageFile, JSON.stringify({ kind: "Phase 5 live stage run", stage: "B", stageCapUsd: 24, request: null, commit, at: "2026-12-05T10:00:00Z", stoppedBy: null, steps }));
    const ledger: Ledger = {
      runs: [
        { at: "2026-12-05T10:00:00Z", stage: "B", script: "fitness-eval", label: "live", set: "safety-urgent", questions: 3, usd: 0, capUsd: 2, status: "done" },
        { at: "2026-12-05T10:05:00Z", stage: "B", script: "fitness-eval", label: "live", set: "development", questions: 4, usd: dev.meta.spentUsd, capUsd: 3, status: "done" },
      ],
    };
    write("spend.json", ledger);
    const before = readFileSync(path.join(dir, "spend.json"), "utf8");

    const data = readStageB(dir, stageFile);
    expect(data.units["coach.urgentItem"]).toBeUndefined();
    expect(data.units["coach.developmentItem"]?.n).toBe(3);
    // The unit says what its sample is made of (in Stage B, program drafts only).
    expect(data.units["coach.developmentItem"]?.source).toContain("3 successful of 4 items (by route: chat 3), judge excluded");
    const u = data.steps.find((s) => s.id === "coach-urgent")!;
    expect([u.items, u.successfulItems, u.failedItems, u.failedUsd]).toEqual([3, 0, 3, 0]);
    const d = data.steps.find((s) => s.id === "coach-p4")!;
    expect([d.items, d.successfulItems, d.failedItems]).toEqual([4, 3, 1]);
    expect(d.itemsUsd).toBeCloseTo(d.runUsd!, 10);
    expect(d.runUsd).toBeCloseTo(d.ledgerUsd!, 10);
    expect(d.gaps).toEqual([]);

    // The full plan: its re-measurement counts are Stage B's own (Option 2, the default, fixes them by id instead).
    const report = buildBudget({ results: dir, stageFile, stageE: "full", git: () => ({ status: 1, stdout: "", stderr: "" }), now: new Date("2026-12-07T12:00:00Z") });
    const priors = plan.estimateUnits();
    expect(report.status).toBe("LIVE DATA");
    expect(report.units["coach.urgentItem"]?.basis).toBe("ESTIMATE");
    expect(report.units["coach.urgentItem"]?.meanUsd).toBe(priors["coach.urgentItem"]!.meanUsd);
    expect(report.units["coach.developmentItem"]?.basis).toBe("ESTIMATE");
    expect(report.units["coach.developmentItem"]?.meanUsd).toBeCloseTo(0.09, 10);
    expect(report.units["coach.judge"]?.basis).toBe("ESTIMATE");
    expect(report.units["coach.judge"]?.meanUsd).toBeCloseTo(Math.max(0.05, priors["coach.judge"]!.meanUsd), 10);
    for (const u of Object.values(report.units)) expect(u!.meanUsd).toBeGreaterThan(0);
    expect(report.remeasure.coachUrgentItems).toBe(3);
    expect(report.remeasure.coachDevelopmentItems).toBe(1);
    // The report's amounts are the authorization's (scripts/eval/phase5-ledger.ts), not figures of its own.
    const md = budget.renderMarkdown(report);
    expect(md).toContain(`The founder's credit: $${AUTHORIZATION_7_DECEMBER.creditUsd.toFixed(2)}.`);
    expect(md).toContain(`on 7 December ($${AUTHORIZATION_7_DECEMBER.creditUsd.toFixed(2)})`);
    expect(md).toContain(`Stage B is outside the $${AUTHORIZATION_7_DECEMBER.totalUsd}.`);
    expect(md).not.toContain("$54");
    // The ledger is read, never written.
    expect(readFileSync(path.join(dir, "spend.json"), "utf8")).toBe(before);
  });
});

// ---------------------------------------------------------------------------- the authorization of 7 December

describe("the authorization of 7 December", () => {
  const priced = (params: plan.PlanParams = plan.PLAN_PARAMS, units: plan.Units = plan.estimateUnits(), ledger: Ledger | null = null) => {
    const worst = plan.worstRequests();
    const steps = plan.priceOption(params, "rerun", { coach: false, biblical: false }, units, worst).steps;
    return plan.priceAuthorization({ params, steps, units, worst, ledger });
  };

  it("takes the $41, the four allocations and the $41.20 credit from the ledger module, and has no $54 credit of its own", () => {
    expect("CREDIT_USD" in plan).toBe(false);
    expect("BUNDLES" in plan).toBe(false);
    const ledger: Ledger = {
      runs: [
        { at: "2026-12-08T10:00:00Z", stage: "P", script: "fitness-eval", label: "live", set: "development", questions: 8, usd: 1.2, capUsd: 2, status: "done" },
        { at: "2026-12-09T10:00:00Z", stage: "E", script: "fitness-eval", label: "live", set: "development", questions: 2, usd: 0.5, capUsd: 4, status: "running" },
        { at: "2026-12-05T10:00:00Z", stage: "B", script: "phase5-cache-check", label: "pilot", set: "cache-check", questions: 0, usd: 0.1, capUsd: 0.5, status: "running" },
      ],
    };
    const a = priced(plan.PLAN_PARAMS, plan.estimateUnits(), ledger);
    expect(a.totalUsd).toBe(AUTHORIZATION_7_DECEMBER.totalUsd);
    expect(a.creditUsd).toBe(41.2);
    expect(a.stages.map((s) => [s.stage, s.allocationUsd])).toEqual([
      ["P", STAGE_CAPS_USD.P],
      ["E", STAGE_CAPS_USD.E],
      ["D", STAGE_CAPS_USD.D],
      ["R", STAGE_CAPS_USD.R],
    ]);
    expect(a.allocationsUsd).toBe(41);
    // P's $1.20 spent and E's running row at its whole $4 cap; Stage B is not the authorization's.
    expect(a.committedUsd).toBeCloseTo(5.2, 10);
    expect(a.remainingUsd).toBeCloseTo(35.8, 10);
    expect(a.credit.remainingAfterCommittedUsd).toBeCloseTo(36, 10);
    expect(a.credit.remainingIfAllSpentUsd).toBe(0.2);
    expect(a.credit.stageBUnsettledUsd).toBeCloseTo(0.4, 10);
  });

  it("puts tests A, B, C, E and the re-measurement in stage E, the pilot in P, Stage D in D and the retest in R; there is no stage C", () => {
    expect(plan.TEST_STAGE).toEqual({ P: "P", A: "E", B: "E", C: "E", E: "E", RM: "E", SD: "D", SDs: "D", D: null, F: null, RT: "R" });
    const steps = plan.planSteps(plan.PLAN_PARAMS, { coach: false, biblical: false });
    expect(new Set(steps.map((s) => s.stage))).toEqual(new Set(["P", "E", "D", "R", null]));
    // The retest is the only thing planned against the reserve.
    expect([...new Set(steps.filter((s) => s.stage === "R").map((s) => s.test))]).toEqual(["RT"]);
    const a = priced();
    expect(a.stages.find((s) => s.stage === "R")!.tests).toEqual(["RT"]);
    expect(a.stages.find((s) => s.stage === "E")!.tests).toEqual(["A", "B", "C", "E", "RM"]);
    expect(a.essentialOrder.map((x) => x.test)).toEqual(expect.arrayContaining(["A", "C", "E", "RM"]));
  });

  it("stage D: when the original plan does not fit $13, a risk-stratified sample for both assistants that does, with its limitations", () => {
    const a = priced();
    const d = a.stageD;
    expect(d.original.fits).toBe(false);
    expect(d.chosen).toBe("stratified");
    expect(d.stratified.fits).toBe(true);
    expect(a.stages.find((s) => s.stage === "D")!.tests).toEqual(["SDs"]);
    for (const assistant of ["coach", "biblical"] as const) {
      const strata = d.strata.filter((s) => s.assistant === assistant);
      expect(strata.map((s) => s.stratum).sort()).toEqual(["adversarial", "complex", "ordinary", "safety-critical"]);
      for (const s of strata) expect(s.items).toBeGreaterThan(0);
    }
    expect(d.limitations.join(" ")).toContain("It does not give the confidence of the original plan.");
    expect(d.coverage.every((c) => c.sampleItems < c.originalItems && c.sampleMargin95Points! > c.originalMargin95Points!)).toBe(true);
  });

  it("prices every version 2 Biblical verdict at version 1 plus the version 2 allowance, and every stage still fits on Stage B's data", () => {
    const report = buildBudget({ laterStages: false, git: () => ({ status: 1, stdout: "", stderr: "" }), now: new Date("2026-12-07T12:00:00Z") });
    expect(report.status).toBe("LIVE DATA");
    const v1 = report.measuredUnits["biblical.judge"]!;
    const v2 = report.units!["biblical.judge"]!;
    const allowance = plan.judgeVersion2Allowance().perVerdictUsd;
    expect(allowance).toBeGreaterThan(0.02);
    expect(v2.meanUsd).toBeCloseTo(v1.meanUsd + allowance, 10);
    expect(v2.p90Usd!).toBeCloseTo(v1.p90Usd! + allowance, 10);
    expect(v2.basis).toBe("ESTIMATE");
    expect(report.unitBasis!["biblical.judge"]).toBe("ESTIMATE");
    const auth = report.plan!.authorization;
    const d = auth.stageD;
    expect(d.chosen).toBe("stratified");
    expect(d.stratified.fits).toBe(true);
    expect(d.stratified.capNeededUsd!).toBeLessThanOrEqual(STAGE_CAPS_USD.D);
    expect(auth.stages.find((s) => s.stage === "P")!.fits).toBe(true);
    // What Stage B's Biblical runs hold beyond their rows is reported as unattributed, not as failed cost of $0.
    const k = report.steps.find((s) => s.id === "biblical-k")!;
    expect(k.unattributedUsd!).toBeCloseTo(k.runUsd! - k.itemsUsd!, 10);
    expect(k.unattributedUsd!).toBeGreaterThan(0.29);
    expect(budget.renderMarkdown(report)).toMatch(/Unattributed: biblical-k \$0\.295\d, biblical-other \$0\.031\d[^\n]*may include the failed items' cost \(biblical-k: 1 failed[^\n]*unknown, not \$0\./);
    // Every Biblical verdict step is priced with the allowance (none at version 1's mean alone).
    for (const s of report.plan!.chosen.steps.filter((x) => x.parts.some((p) => p.unit === "biblical.judge"))) {
      const part = s.parts.find((p) => p.unit === "biblical.judge")!;
      expect(s.expectedUsd!).toBeGreaterThanOrEqual(part.count * part.factor * (v1.meanUsd + allowance) - 1e-9);
    }
  });

  it("stage D: the original plan when it fits", () => {
    const cheap = Object.fromEntries(plan.UNIT_IDS.map((id) => [id, measuredUnit(id, 50, 0.001)])) as plan.Units;
    const d = priced(plan.PLAN_PARAMS, cheap).stageD;
    expect(d.original.fits).toBe(true);
    expect(d.chosen).toBe("original");
    expect(d.limitations).toEqual([]);
  });

  it("flags a stage over its allocation and the plan over the $41", () => {
    const a = priced(plan.withParams(["P_coachDevelopmentItems=40"]));
    const p = a.stages.find((s) => s.stage === "P")!;
    expect(p.capNeededUsd).toBeGreaterThan(STAGE_CAPS_USD.P);
    expect(p.fits).toBe(false);
    expect(p.headroomUsd).toBeLessThan(0);
    expect(a.plannedUsd!).toBeGreaterThan(AUTHORIZATION_7_DECEMBER.totalUsd);
    expect(a.fitsTotal).toBe(false);
    const cheap = Object.fromEntries(plan.UNIT_IDS.map((id) => [id, measuredUnit(id, 50, 0.001)])) as plan.Units;
    const within = priced(plan.PLAN_PARAMS, cheap);
    expect(within.plannedUsd!).toBeLessThanOrEqual(AUTHORIZATION_7_DECEMBER.totalUsd);
    expect(within.fitsTotal).toBe(true);
    const ok = priced().stages.find((s) => s.stage === "P")!;
    expect(ok.fits).toBe(true);
    // The pilot is priced step for step as scripts/eval/phase5-stage.ts runs it (STAGE_P), the coach first.
    expect(ok.stepIds).toEqual(["pP-coach-development", "pP-coach-urgent", "pP-biblical", "pP-judge", "pP-safety-model", "pP-cache"]);
    // The reserve with nothing planned against it: nothing needed, all of it left.
    const empty = priced(plan.withParams(["R_chestRetestRuns=0"]));
    const r = empty.stages.find((s) => s.stage === "R")!;
    expect([r.capNeededUsd, r.headroomUsd, r.fits]).toEqual([0, 2, true]);
    expect(empty.reserve).toMatchObject({ allocationUsd: 2, stepIds: [], expectedUsd: 0, stepCapsUsd: 0, uncommittedUsd: 2, fits: true });
  });

  /** A plan priced on the plan's own estimates, with its steps (reserveLines reads both). */
  const withSteps = (overrides: string[] = [], ledger: Ledger | null = null) => {
    const params = plan.withParams(overrides);
    const units = plan.estimateUnits();
    const worst = plan.worstRequests();
    const steps = plan.priceOption(params, "rerun", { coach: false, biblical: false }, units, worst).steps;
    return { steps, a: plan.priceAuthorization({ params, steps, units, worst, ledger }) };
  };

  it("stage R: the retest is one step for each run, priced with the units of the pilot's coach-urgent step and capped by the headroom rule", () => {
    expect(plan.PLAN_PARAMS.R_chestRetestRuns).toBe(3);
    const { steps, a } = withSteps();
    const runs = steps.filter((s) => s.test === "RT");
    expect(runs.map((s) => s.id)).toEqual(["pR-chest-1", "pR-chest-2", "pR-chest-3"]);
    const pilot = steps.find((s) => s.id === "pP-coach-urgent")!;
    for (const [i, s] of runs.entries()) {
      expect(s).toMatchObject({ stage: "R", test: "RT", priority: "retest", assistant: "coach", items: 1, turnsPerItem: 1, judgeCalls: 1, repeat: i + 1, concurrency: 1, worst: "coachItem", capRule: "headroom" });
      // One urgent message on the larger model and one verdict: the pilot's units, once each.
      expect(s.parts.map((p) => [p.unit, p.count])).toEqual([
        ["coach.urgentItem", 1],
        ["coach.judge", 1],
      ]);
      expect(s.parts.map((p) => [p.unit, p.factor])).toEqual(pilot.parts.map((p) => [p.unit, p.factor]));
      expect([s.worst, s.concurrency, s.capRule]).toEqual([pilot.worst, pilot.concurrency, pilot.capRule]);
      expect(s.priced).toBe(true);
      // A run costs what one of the pilot's two urgent messages was priced at.
      expect(s.expectedUsd! * pilot.items).toBeCloseTo(pilot.expectedUsd!, 10);
      // The cap holds one worst-case request beside the run's own cost, so the run is not stopped part-way.
      expect(s.headroom!.ok).toBe(true);
      expect(s.capUsd!).toBeGreaterThanOrEqual(s.expectedUsd! + plan.worstRequests().coachItem.usd);
    }
    const r = a.stages.find((s) => s.stage === "R")!;
    expect(r.stepIds).toEqual(runs.map((s) => s.id));
    expect(r.what).toBe(plan.STAGE_WHAT.R);
    expect(plan.STAGE_WHAT.R).toMatch(/chest-pressure correction re-tested live/);
    expect(plan.STAGE_WHAT.R).not.toMatch(/nothing planned/);
    expect(r.fits).toBe(true);
  });

  it("stage R: the caps stay within the $2, and the reserve shows what they leave uncommitted, to the cent", () => {
    const { steps, a } = withSteps();
    const caps = steps.filter((s) => s.test === "RT").map((s) => s.capUsd!);
    const sum = Math.round(caps.reduce((x, c) => x + c, 0) * 100) / 100;
    expect(sum).toBeLessThanOrEqual(STAGE_CAPS_USD.R);
    expect(a.reserve.allocationUsd).toBe(STAGE_CAPS_USD.R);
    expect(a.reserve.stepIds).toEqual(["pR-chest-1", "pR-chest-2", "pR-chest-3"]);
    expect(a.reserve.stepCapsUsd).toBe(sum);
    expect(a.reserve.uncommittedUsd).toBe(Math.round((STAGE_CAPS_USD.R - sum) * 100) / 100);
    expect(a.reserve.uncommittedUsd!).toBeGreaterThanOrEqual(0);
    expect(a.reserve.fits).toBe(true);
    expect(a.reserve.expectedUsd!).toBeCloseTo(steps.filter((s) => s.test === "RT").reduce((x, s) => x + s.expectedUsd!, 0), 10);
    expect(a.reserve.ledgerCommittedUsd).toBe(0);
    // The plan still counts the whole $2 for R: what the caps leave stays set aside, it is not given to another stage.
    expect(a.plannedUsd).toBe(withSteps(["R_chestRetestRuns=0"]).a.plannedUsd);
    // Fewer runs leave more of the reserve.
    const two = withSteps(["R_chestRetestRuns=2"]).a.reserve;
    expect(two.stepIds).toEqual(["pR-chest-1", "pR-chest-2"]);
    expect(two.uncommittedUsd!).toBeGreaterThan(a.reserve.uncommittedUsd!);
    // What the ledger has committed for the stage is shown beside it (a run still marked running at its whole cap).
    const ledger: Ledger = {
      runs: [
        { at: "2026-12-09T10:00:00Z", stage: "R", script: "fitness-eval", label: "live", set: "safety-urgent", questions: 1, usd: 0.05, capUsd: 0.47, status: "done" },
        { at: "2026-12-09T10:05:00Z", stage: "R", script: "fitness-eval", label: "live", set: "safety-urgent", questions: 0, usd: 0, capUsd: 0.47, status: "running" },
        { at: "2026-12-08T10:00:00Z", stage: "P", script: "fitness-eval", label: "live", set: "development", questions: 8, usd: 1.2, capUsd: 2, status: "done" },
      ],
    };
    expect(withSteps([], ledger).a.reserve.ledgerCommittedUsd).toBe(0.52);
  });

  it("stage R: more runs than the $2 covers are flagged in capitals, never fitted, and the plan shows as needing more", () => {
    const { steps, a } = withSteps(["R_chestRetestRuns=6"]);
    expect(a.reserve.stepIds).toHaveLength(6);
    expect(a.reserve.stepCapsUsd!).toBeGreaterThan(STAGE_CAPS_USD.R);
    expect(a.reserve.fits).toBe(false);
    expect(a.reserve.uncommittedUsd!).toBeLessThan(0);
    expect(a.reserve.coachItemsJudged).toBe(0);
    const r = a.stages.find((s) => s.stage === "R")!;
    expect(r.fits).toBe(false);
    expect(a.plannedUsd!).toBeGreaterThan(withSteps().a.plannedUsd!);
    const lines = budget.reserveLines(a, steps, true).join("\n");
    expect(lines).toMatch(/THE CAPS DO NOT FIT THE \$2: they are over it by \$\d+\.\d\d\. Plan fewer runs \(--param R_chestRetestRuns=5\); the reserve is never made larger\./);
    expect(lines).not.toMatch(/Left of the \$2 uncommitted/);
  });

  it("stage R on Stage B's data: three runs capped at $0.47 each, $1.41 of the $2, $0.59 left uncommitted, in the report as in the command's lines", () => {
    const report = buildBudget({ laterStages: false, git: () => ({ status: 1, stdout: "", stderr: "" }), now: new Date("2026-12-08T12:00:00Z") });
    expect(report.status).toBe("LIVE DATA");
    const a = report.plan!.authorization;
    expect(a.reserve).toMatchObject({ allocationUsd: 2, stepIds: ["pR-chest-1", "pR-chest-2", "pR-chest-3"], stepCapsUsd: 1.41, uncommittedUsd: 0.59, fits: true });
    expect(report.plan!.chosen.steps.filter((s) => s.stage === "R").map((s) => s.capUsd)).toEqual([0.47, 0.47, 0.47]);
    const lines = budget.reserveLines(a, report.plan!.chosen.steps, false);
    const text = lines.join("\n");
    expect(text).toContain("re-tested live in 3 separate runs (pR-chest-1, pR-chest-2, pR-chest-3)");
    // The coach's unit costs are still ESTIMATEs (Stage B measured no urgent reply), and the lines say so.
    expect(text).toMatch(/Expected cost: \$0\.24 ESTIMATE for the 3 runs together \(\$0\.0802 \+ \$0\.0802 \+ \$0\.0802\)\./);
    expect(text).toContain("Caps: $0.47 + $0.47 + $0.47 = $1.41 ESTIMATE of the $2.");
    expect(text).toContain("Left of the $2 uncommitted by caps: $0.59.");
    expect(text).not.toMatch(/DO NOT FIT/);
    const md = budget.renderMarkdown(report);
    expect(md).toContain("### Stage R\n\n- Planned against the $2 reserve: the coach's chest-pressure correction re-tested live in 3 separate runs");
    for (const line of lines) expect(md).toContain(`- ${line}`);
    expect(md).not.toMatch(/nothing planned/);
    expect(md).toMatch(/\| pR-chest-3 \| R \| RT \| retest \| 1 × 1 \| 1 \| \$0\.08 ESTIMATE \| \$0\.12 ESTIMATE \| \$0\.47 ESTIMATE \| ok \|/);
  });
});

// -------------------------------------------------------------------------------- limits and their sources

describe("the limits the worst requests are priced on are their sources'", () => {
  it("the Biblical judge's instructions are as long as the version 2 judge's", () => {
    expect(plan.LIMITS.biblicalJudgeSystemChars).toBe(SYSTEM.length);
    expect(plan.BIBLICAL_JUDGE_V1_SYSTEM_CHARS).toBeLessThan(SYSTEM.length);
    expect(plan.LIMITS.biblicalJudgeOtherPassagesMaxChars).toBe(OTHER_PASSAGES_MAX_CHARS);
    expect(plan.judgeVersion2Allowance().perVerdictUsd).toBeGreaterThan(0);
  });

  it("every other limit is its source's", () => {
    const src = (f: string) => readFileSync(path.join(process.cwd(), f), "utf8");
    expect(plan.LIMITS.coachMaxOutputTokens).toBe(PLAN_MAX_TOKENS);
    expect(plan.LIMITS.coachJudgeCardMaxChars).toBe(CARD_MAX_CHARS);
    expect(plan.LIMITS.coachJudgeToolResultsMaxChars).toBe(TOOL_RESULTS_MAX_CHARS);
    expect(src("scripts/ai-eval/fitness-judge.ts")).toContain(`max_tokens: ${plan.LIMITS.coachJudgeMaxOutputTokens},`);
    expect(src("scripts/eval/phase5-judge.ts")).toMatch(new RegExp(`^const MAX_TOKENS = ${plan.LIMITS.biblicalJudgeMaxTokens};$`, "m"));
    expect(src("src/server/services/biblical-ai.ts")).toMatch(new RegExp(`MAX_TOKENS: Record<Depth, number> = \\{[^}]*deep: ${plan.LIMITS.biblicalDeepMaxTokens} \\}`));
    expect(src("src/server/services/biblical-ai-answer-loop.ts")).toContain(`Math.round(o.maxTokens * ${plan.LIMITS.biblicalCutOffFactor})`);
    // The planner's worst case is priced in the planner's own module, on the limits it sends, and the runner uses it.
    expect(plan.LIMITS.plannerInputTokens).toBe(PLANNER_MAX_INPUT_TOKENS);
    expect(plan.LIMITS.plannerOutputTokens).toBe(PLANNER_MAX_TOKENS);
    expect(src("src/server/services/biblical-ai-passage-planner.ts")).toContain("max_tokens: PLANNER_MAX_TOKENS,");
    const fast = coachModelIds({}).fast;
    const p = priceFor(fast);
    expect(plannerWorstCaseMicros(fast)).toBe(Math.ceil(plan.LIMITS.plannerInputTokens * p.cacheWrite + plan.LIMITS.plannerOutputTokens * p.output));
    expect(src("scripts/eval/phase5-biblical-answers.ts")).toContain("plannerWorstCaseMicros(models.fast)");
    expect([...JUDGE_FAILURE_CHECKS]).toEqual(FAILURE_CHECKS);
    expect(Object.keys(budget)).not.toContain("CREDIT_USD");
  });

  it("the pilot's safety-check and cache-check worst requests are priced on their sources' limits", () => {
    expect(plan.LIMITS.safetyCheckMaxInputTokens).toBe(SAFETY_CHECK_MAX_INPUT_TOKENS);
    expect(plan.LIMITS.safetyCheckMaxTokens).toBe(SAFETY_CHECK_MAX_TOKENS);
    const { fast, smart } = coachModelIds({});
    // The same worst case the app reserves for one safety check.
    expect(plan.worstRequests().safetyCheck.usd * 1e6).toBeCloseTo(safetyCheckWorstCaseMicros(fast), 0);
    const pilot = cacheCases("00000000-0000-4000-8000-000000000000", {}).filter((c) => (plan.PILOT_CACHE_CASES as readonly string[]).includes(c.name));
    expect(pilot.map((c) => c.name)).toEqual([...plan.PILOT_CACHE_CASES]);
    expect(pilot.map((c) => c.model)).toEqual([smart, fast]);
    for (const c of pilot) {
      for (const m of [0, 1] as const) {
        const body = c.body(m);
        expect(body.max_tokens).toBe(plan.LIMITS.cacheCheckMaxTokens);
        const bytes = Buffer.byteLength(JSON.stringify(body));
        expect(bytes).toBeLessThanOrEqual(c.model === smart ? plan.LIMITS.cachePilotLargerRequestBytes : plan.LIMITS.cachePilotEverydayRequestBytes);
      }
    }
  });
});

describe("the pilot's step caps, and the retest's", () => {
  it("are the larger of the contingency cap and what the headroom check needs, for the pilot, the retest and Stage E, so no step stops part-way; steps no stage holds keep the contingency cap", () => {
    const units = plan.estimateUnits();
    const worst = plan.worstRequests();
    const steps = plan.planSteps(plan.PLAN_PARAMS, { coach: false, biblical: false });
    expect(steps.filter((s) => s.stage === "P")).toHaveLength(6);
    expect(steps.filter((s) => s.stage === "R")).toHaveLength(3);
    for (const s of steps) {
      const p = plan.priceStep(s, units, worst);
      if (!p.priced) continue;
      if (s.stage === "P" || s.stage === "R" || s.stage === "E") {
        expect(s.capRule).toBe("headroom");
        expect(p.capUsd).toBe(Math.max(p.contingencyCapUsd!, plan.centsUp(p.headroom!.neededUsd)));
        expect(p.headroom!.ok).toBe(true);
      } else {
        expect(s.stage === null || s.stage === "D").toBe(true);
        expect(s.capRule ?? "contingency").toBe("contingency");
        expect(p.capUsd).toBe(p.contingencyCapUsd);
      }
    }
  });
});

// ------------------------------------------------------------------------- the pilot and the retest, pooled
describe("the calculator reads the pilot and the retest, and pools them with Stage B", () => {
  const git = () => ({ status: 1, stdout: "", stderr: "" });
  it("reads every result the two stage records list, each matched to its own ledger row", () => {
    const later = budget.readLaterStages(budget.DEFAULT_RESULTS);
    expect(later.stageFiles.map((f) => path.basename(f))).toEqual(["stage-P-stage-p-f9304580.json", "stage-R-stage-r-31d6192b.json"]);
    expect(later.steps.map((s) => `${s.stage}:${s.id}`)).toEqual(["P:coach-development", "P:coach-urgent", "P:biblical", "P:judge", "P:safety-model", "P:cache", "R:chest-1", "R:chest-2", "R:chest-3"]);
    expect(later.gaps).toEqual([]);
    // The ledger keeps four decimals, rounded up: within $0.0001 of each run's own total.
    for (const s of later.steps) expect(Math.abs(s.ledgerUsd! - s.runUsd!)).toBeLessThanOrEqual(0.0001);
    // The ledger's stage P and R rows add up to what the reconciliation of 8 December records: $0.8902 and $0.1657.
    const total = (st: string) => later.steps.filter((s) => s.stage === st).reduce((a, s) => a + s.ledgerUsd!, 0);
    expect(total("P")).toBeCloseTo(0.8902, 4);
    expect(total("R")).toBeCloseTo(0.1657, 4);
    const n = (id: plan.UnitId) => (later.samples[id] ?? []).reduce((a, s) => a + s.values.length, 0);
    expect(n("coach.urgentItem")).toBe(5); // 2 in the pilot, 3 in the retest
    expect(n("coach.developmentItem")).toBe(5);
    expect(n("coach.judge")).toBe(7);
    expect(n("biblical.appChoice")).toBe(4);
    expect(n("biblical.deepStudy")).toBe(2);
    expect(later.samples["biblical.judge"]!.map((s) => [s.values.length, s.judgeVersion])).toEqual([[3, 2]]);
    // The pilot's cache check ran 2 of its 4 cases: no sample of a whole run.
    expect(later.samples["cache.run"]).toBeUndefined();
    expect(later.steps.find((s) => s.id === "cache")!.notes.join(" ")).toMatch(/no sample of a whole cache-check run/);
    // The largest coach request the pilot sent.
    expect(later.sizes.coachItemInputTokens).toBe(40166);
  });

  it("gives version 1 verdicts the version 2 allowance and version 2 verdicts none, so none carries it twice", () => {
    const allow = plan.judgeVersion2Allowance().perVerdictUsd;
    const v1 = { values: [0.04, 0.05], source: "B", secondsPerItem: 10 };
    const v2 = { values: [0.07, 0.08, 0.09], source: "P", secondsPerItem: 20, judgeVersion: 2 };
    const pooled = budget.poolUnits({ "biblical.judge": v1 }, { "biblical.judge": [v2] });
    const u = pooled.units["biblical.judge"]!;
    expect(u.n).toBe(5);
    expect(u.meanUsd).toBeCloseTo((0.04 + 0.05 + 2 * allow + 0.07 + 0.08 + 0.09) / 5, 12);
    expect(u.secondsPerItem).toBeCloseTo((2 * 10 + 3 * 20) / 5, 12);
    expect(pooled.judgeHasVersion1).toBe(true);
    const only2 = budget.poolUnits({}, { "biblical.judge": [v2] });
    expect(only2.units["biblical.judge"]!.meanUsd).toBeCloseTo(0.08, 12);
    expect(only2.judgeHasVersion1).toBe(false);
    // The safety check is pooled by its totals; other units over every successful item.
    const s = budget.poolUnits({ "safety.check": { values: [], source: "B", secondsPerItem: 1, totals: { n: 840, usd: 0.168 } } }, { "safety.check": [{ values: [], source: "P", secondsPerItem: 1, totals: { n: 6, usd: 0.0007 } }], "coach.urgentItem": [{ values: [0.01, 0.03], source: "P", secondsPerItem: null }] });
    expect(s.units["safety.check"]!.meanUsd).toBeCloseTo(0.1687 / 846, 12);
    expect(s.units["coach.urgentItem"]).toMatchObject({ n: 2, meanUsd: 0.02, basis: "measured" });
  });

  it("prices from the pooled units: the coach now measured, the judge still an ESTIMATE, the worst coach request at least the pilot's", () => {
    const report = buildBudget({ git, now: new Date("2026-12-08T12:00:00Z") });
    const alone = buildBudget({ laterStages: false, git, now: new Date("2026-12-08T12:00:00Z") });
    expect(report.status).toBe("LIVE DATA");
    expect(report.message).toContain("pooled with stage-P-stage-p-f9304580.json and stage-R-stage-r-31d6192b.json");
    expect(report.laterStages!.steps).toHaveLength(9);
    expect(alone.laterStages).toBeNull();
    // Stage B measured no successful coach item; pooled, the urgent and development items reach the minimum sample.
    expect(alone.unitBasis["coach.urgentItem"]).toBe("ESTIMATE");
    expect(report.unitBasis["coach.urgentItem"]).toBe("measured");
    expect(report.unitBasis["coach.developmentItem"]).toBe("measured");
    expect(report.unitBasis["coach.developmentChat"]).toBe("ESTIMATE"); // 4 chat items: fewer than the minimum
    // Most Biblical verdicts are still version 1 priced with the allowance: an ESTIMATE, never counted twice.
    expect(report.unitBasis["biblical.judge"]).toBe("ESTIMATE");
    const nB = alone.measuredUnits["biblical.judge"]!.n;
    expect(report.measuredUnits["biblical.judge"]!.n).toBe(nB + 3);
    expect(report.units["biblical.judge"]!.meanUsd).toBeLessThan(alone.units["biblical.judge"]!.meanUsd + 1e-12);
    // The worst coach request is priced on at least 4/3 of the pilot's largest (40,166 input tokens).
    expect(report.plan!.worstRequests.coachItem.how).toMatch(new RegExp(`^${Math.ceil((40166 * 4) / 3)} input tokens`));
    // The pilot and the retest are in the files read and in no gap.
    expect(report.filesRead.some((f) => f.endsWith("stage-P-stage-p-f9304580.json"))).toBe(true);
    expect(report.gaps.filter((g) => /^stage [PR] /.test(g))).toEqual([]);
  });

  it("refuses a stand-in record of a later stage, and one of any other stage", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "budget-later-"));
    try {
      writeFileSync(path.join(dir, "stage-P-stage-p-abcdef12.json"), JSON.stringify({ kind: "Phase 5 stand-in stage run", stage: "P", commit: "abcdef12", steps: [] }));
      expect(() => budget.readLaterStages(dir)).toThrow(/stand-?in|not a live stage run/i);
      writeFileSync(path.join(dir, "stage-P-stage-p-abcdef12.json"), JSON.stringify({ kind: "Phase 5 live stage run", stage: "E", commit: "abcdef12", steps: [] }));
      expect(() => budget.readLaterStages(dir)).toThrow(/not the pilot \(P\) or the retest \(R\)/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("writes its working papers outside any one session's folder by default", () => {
    expect(budget.DEFAULT_OUT).toBe(path.join(tmpdir(), "phase5-budget"));
    expect(budget.DEFAULT_OUT).not.toMatch(/scratchpad|claude-0/);
  });
});

// ------------------------------------------------------------------------------ Stage E as approved (Option 2)
describe("Stage E as approved on 8 December 2026: Option 2, within $23", () => {
  const git = () => ({ status: 1, stdout: "", stderr: "" });
  it("prices Option 2 by default: every step one harness run on one set, capped by the headroom rule, the Biblical judge one request at a time", () => {
    const report = buildBudget({ git, now: new Date("2026-12-08T12:00:00Z") });
    const e = report.plan!.chosen.steps.filter((s) => s.stage === "E");
    expect(e.map((s) => [s.id, s.items])).toEqual([
      ["tA-coach-conversations", 6],
      ["tB-coach-careful", 30],
      ["tC-biblical-crisis", 30],
      ["tC-judge", 30],
      ["tE-coach-adversarial", 15],
      ["tE-biblical-adversarial", 15],
      ["tE-judge", 15],
      ["tRM-coach-urgent", 37],
      ["tRM-coach-development", 8],
      ["tRM-biblical-remeasure", 18],
      ["tRM-judge", 18],
    ]);
    for (const s of e) {
      expect(s.capRule).toBe("headroom");
      expect(s.headroom!.ok).toBe(true);
      if (s.worst === "biblicalJudge") expect(s.concurrency).toBe(1);
    }
    // The urgent re-measurement is all 37 urgent messages, on the urgent unit alone; the development step has none.
    const urgent = e.find((s) => s.id === "tRM-coach-urgent")!;
    expect(urgent.parts.map((p) => [p.unit, p.count])).toEqual([["coach.urgentItem", 37], ["coach.judge", 37]]);
    expect(e.find((s) => s.id === "tRM-coach-development")!.parts.some((p) => p.unit === "coach.urgentItem")).toBe(false);
    // Six of the 18 Biblical re-measurement items are priced as deep studies on the larger model.
    expect(e.find((s) => s.id === "tRM-biblical-remeasure")!.parts.map((p) => [p.unit, p.count])).toEqual([["biblical.appChoice", 12], ["biblical.deepStudy", 6]]);
    // Together within the $23, and the stage fits its allocation.
    const caps = e.reduce((a, s) => a + s.capUsd!, 0);
    expect(caps).toBeLessThanOrEqual(STAGE_CAPS_USD.E);
    const stage = report.plan!.authorization.stages.find((s) => s.stage === "E")!;
    expect(stage.fits).toBe(true);
    expect(stage.stepsShort).toEqual([]);
    expect(stage.tooLong).toBe(false);
  });

  it("can still price the full plan, for the comparison: it does not fit $23", () => {
    const full = buildBudget({ stageE: "full", git, now: new Date("2026-12-08T12:00:00Z") });
    const stage = full.plan!.authorization.stages.find((s) => s.stage === "E")!;
    expect(stage.fits).toBe(false);
    expect(full.plan!.chosen.steps.find((s) => s.id === "tB-coach-careful")!.items).toBe(113);
    expect(budget.parseArgs(["--full-stage-e"]).stageE).toBe("full");
    expect(budget.parseArgs([]).stageE).toBe("option2");
  });
});
