// @vitest-environment node
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { MeteredCall } from "../../scripts/ai-eval/budget-proxy";
import { BudgetInputError } from "../../scripts/eval/phase5-budget";
import { latestStageFile, pilotReport, renderPilotReport } from "../../scripts/eval/phase5-pilot-report";

/**
 * 7 December: the pilot's purpose is the actual costs, tokens, times, success rates and tool reliability of both
 * assistants on both models. The report reads them from one stage run's result files, per step and per model, and
 * sends nothing.
 */
const ROOT = path.resolve(__dirname, "../..");
const EVERYDAY = "claude-haiku-5-5";
const LARGER = "claude-sonnet-5-5";
const JUDGE = "claude-opus-5-5";
const call = (o: Partial<MeteredCall>): MeteredCall => ({ at: "2026-12-08T10:00:00Z", model: EVERYDAY, status: 200, stream: true, firstByteMs: 100, totalMs: 1000, usage: { input_tokens: 100, output_tokens: 10 }, costUsd: 0.001, billing: "metered", tag: "t", toolUses: 0, toolResults: 0, toolErrors: 0, ...o });

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

/** A scratch checkout with a stage run's record and its steps' result files under docs/phase-5/results. */
function stageRun(o: { live?: boolean; label?: string; files?: Record<string, unknown>; steps?: unknown[]; stoppedBy?: string | null } = {}) {
  const root = mkdtempSync(path.join(os.tmpdir(), "p5-pilot-report-"));
  dirs.push(root);
  const out = path.join(root, "docs/phase-5/results");
  mkdirSync(out, { recursive: true });
  const live = o.live ?? true;
  const label = o.label ?? (live ? "stage-p" : "stage-p-dryrun");
  const r = (f: string) => `docs/phase-5/results/${f.replaceAll("{label}", label)}`;
  const files = o.files ?? {
    "coach-development-{label}-abcdef12/results.json": {
      meta: { mode: live ? "live" : "self-test", stopped: null },
      records: [
        { item: "D01", status: "done", calls: [call({ firstByteMs: 100, totalMs: 1000, toolUses: 1 }), call({ firstByteMs: 300, totalMs: 3000, toolResults: 1, toolErrors: 1, usage: { input_tokens: 200, output_tokens: 20, cache_read_input_tokens: 1000 } })] },
        { item: "D13", status: "done", calls: [call({ model: LARGER, costUsd: 0.05, usage: { input_tokens: 2000, output_tokens: 900, cache_creation_input_tokens: 4000 } }), call({ model: JUDGE, tag: "judge:D13", costUsd: 0.04 })] },
        { item: "D15", status: "error", calls: [call({ status: 500, billing: "uncertain", costUsd: 0.2, usage: {}, error: { type: "api_error", message: "x" } }), call({ status: 529, billing: "not-billed", costUsd: 0, usage: {}, error: { type: "overloaded_error", message: "x" } })] },
      ],
    },
    "biblical-answers-development-{label}-abcdef12.json": { run: { mode: live ? "live" : "stand-in" }, set: { name: "development", role: "development" }, calls: [call({ firstByteMs: 50, totalMs: 500 }), call({ model: LARGER, firstByteMs: 70, totalMs: 9000, costUsd: 0.15 })] },
    "safety-model-check-{label}-abcdef12.json": { mode: live ? "live" : "stand-in", requests: { requests: 6, succeeded: 6, billing: { metered: 6, notBilled: 0, uncertain: 0 }, costUsd: 0.0004, uncertainUsd: 0, tokens: { input: 6000, output: 300, cacheRead: 0, cacheWrite: 0 }, failures: {} } },
  };
  for (const [f, v] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, r(f))), { recursive: true });
    writeFileSync(path.join(root, r(f)), JSON.stringify(v));
  }
  const steps = o.steps ?? [
    { id: "key", capUsd: 0, exit: 0, seconds: 1 },
    { id: "coach-development", capUsd: 1.01, exit: 0, seconds: 60, results: [r("coach-development-{label}-abcdef12/results.json")] },
    { id: "biblical", capUsd: 0.7, exit: 0, seconds: 60, results: [r("biblical-answers-development-{label}-abcdef12.json")] },
    { id: "safety-model", capUsd: 0.01, exit: 0, seconds: 5, results: [r("safety-model-check-{label}-abcdef12.json")] },
    { id: "cache", capUsd: 0.25, exit: null, seconds: 0, skipped: "the coach gate after coach-development: x" },
  ];
  const stageFile = path.join(out, `stage-P-${label}-abcdef12.json`);
  writeFileSync(stageFile, JSON.stringify({ kind: live ? "Phase 5 live stage run" : "Phase 5 stage dry run: every step against local stand-ins (SIMULATED / SELF-TEST); nothing was sent and nothing was spent", stage: "P", commit: "abcdef12", stoppedBy: o.stoppedBy ?? null, steps }));
  return { root, stageFile, out };
}

describe("the pilot report: per step and per model", () => {
  it("counts requests, successes, failures by reason, billing, tokens, cost, times and tools from each request's record", () => {
    const { stageFile } = stageRun();
    const r = pilotReport(stageFile, { standIn: false });
    expect(r.live).toBe(true);
    const row = (step: string, model: string) => r.rows.find((x) => x.step === step && x.model === model)!;
    expect(r.rows.map((x) => [x.step, x.model])).toEqual([
      ["coach-development", EVERYDAY],
      ["coach-development", JUDGE],
      ["coach-development", LARGER],
      ["biblical", EVERYDAY],
      ["biblical", LARGER],
      ["safety-model", "all models"],
    ]);
    const everyday = row("coach-development", EVERYDAY);
    expect(everyday).toMatchObject({ requests: 4, succeeded: 2, failures: { "500 api_error": 1, "529 overloaded_error": 1 }, billing: { metered: 2, notBilled: 1, uncertain: 1 }, toolCalls: 1, toolErrors: 1 });
    expect(everyday.tokens).toEqual({ input: 300, output: 30, cacheRead: 1000, cacheWrite: 0 });
    expect(everyday.costUsd).toBeCloseTo(0.202, 10);
    expect(everyday.uncertainUsd).toBeCloseTo(0.2, 10);
    // Times over the requests answered in full only.
    expect(everyday.firstByteMs).toEqual({ median: 300, p90: 300 });
    expect(everyday.totalMs).toEqual({ median: 3000, p90: 3000 });
    expect(row("coach-development", LARGER).tokens.cacheWrite).toBe(4000);
    expect(row("coach-development", JUDGE).costUsd).toBeCloseTo(0.04, 10);
    expect(row("biblical", LARGER)).toMatchObject({ requests: 1, costUsd: 0.15, totalMs: { median: 9000, p90: 9000 } });
    // A step that kept totals only: one row, without times or tools.
    expect(row("safety-model", "all models")).toMatchObject({ requests: 6, succeeded: 6, toolCalls: null, firstByteMs: { median: null, p90: null } });
    // Each step's own total, and the stage's.
    expect(r.stepTotals.find((x) => x.step === "coach-development")).toMatchObject({ requests: 6, succeeded: 4 });
    expect(r.total).toMatchObject({ requests: 14, succeeded: 12 });
    expect(r.total.costUsd).toBeCloseTo(0.202 + 0.05 + 0.04 + 0.001 + 0.15 + 0.0004, 6);
    const md = renderPilotReport(r);
    expect(md).toContain("| coach-development | claude-haiku-5-5 | 4 | 2 | 1× 500 api_error; 1× 529 overloaded_error | 2 / 1 / 1 | 300 | 30 | 1000 | 0 | $0.2020 ($0.2000) | 300 / 300 | 3000 / 3000 | 1 | 1 |");
    expect(md).toContain("| cache | – | not run: the coach gate after coach-development: x |");
    expect(md).not.toMatch(/STAND-IN/);
  });

  it("reports a step whose file was never written, and a stage the coach gate stopped", () => {
    const { stageFile } = stageRun({
      stoppedBy: "the coach gate after coach-development: only 0 of the coach's 2 requests were answered in full",
      steps: [{ id: "coach-development", capUsd: 1.01, exit: 1, seconds: 3, results: ["docs/phase-5/results/coach-development-stage-p-abcdef12/missing.json"] }],
    });
    const r = pilotReport(stageFile, { standIn: false });
    expect(r.rows).toEqual([]);
    expect(r.steps[0]!.files).toEqual([{ file: "docs/phase-5/results/coach-development-stage-p-abcdef12/missing.json", read: false, note: "not written (the step ended before writing it)" }]);
    expect(renderPilotReport(r)).toContain("Stopped by: the coach gate after coach-development: only 0 of the coach's 2 requests were answered in full.");
  });
});

describe("the pilot report refuses what it must not read", () => {
  it("a stand-in or dry-run record or result unless --stand-in is given, by its name or by what it says it is", () => {
    const dry = stageRun({ live: false });
    expect(() => pilotReport(dry.stageFile, { standIn: false })).toThrow(BudgetInputError);
    expect(() => pilotReport(dry.stageFile, { standIn: false })).toThrow(/stand-in or dry-run file/);
    const r = pilotReport(dry.stageFile, { standIn: true });
    expect(r.live).toBe(false);
    expect(renderPilotReport(r)).toContain("STAND-IN REHEARSAL");
    // A record named like a live run that says it is a dry run; and a live record listing a self-test result.
    const named = stageRun({ live: false, label: "stage-p" });
    expect(() => pilotReport(named.stageFile, { standIn: false })).toThrow(/not a live stage run/);
    const mixed = stageRun({ files: { "coach-development-stage-p-abcdef12/results.json": { meta: { mode: "self-test" }, records: [] } }, steps: [{ id: "coach-development", capUsd: 1, exit: 0, seconds: 1, results: ["docs/phase-5/results/coach-development-stage-p-abcdef12/results.json"] }] });
    expect(() => pilotReport(mixed.stageFile, { standIn: false })).toThrow(/not a live result/);
  });

  it("a sealed, held-out or validation file, or a compressed one, before opening it", () => {
    // None of these exists: the refusal comes before any attempt to open them.
    for (const f of ["/nonexistent/held-out/stage-P-stage-p-abcdef12.json", "/nonexistent/validation-set/x.json", "/nonexistent/x.items.sealed.json.gz", "/nonexistent/MANIFEST.json", "/nonexistent/routing-unseen-a/x.json", "/nonexistent/blind-d/x.json"]) {
      expect(() => pilotReport(f, { standIn: true }), f).toThrow(BudgetInputError);
    }
    const { stageFile } = stageRun({ steps: [{ id: "biblical", capUsd: 0.7, exit: 0, seconds: 1, results: ["docs/phase-5/results/held-out/biblical-answers.json", "docs/phase-5/results/never-read.json"] }] });
    expect(() => pilotReport(stageFile, { standIn: false })).toThrow(/sealed, held-out or validation file/);
    // A result for a set that is not a development set, whatever its name.
    const v = stageRun({ files: { "biblical-answers-x-stage-p-abcdef12.json": { run: { mode: "live" }, set: { name: "V", role: "validation" }, calls: [] } }, steps: [{ id: "biblical", capUsd: 0.7, exit: 0, seconds: 1, results: ["docs/phase-5/results/biblical-answers-x-stage-p-abcdef12.json"] }] });
    expect(() => pilotReport(v.stageFile, { standIn: false })).toThrow(/development results only/);
  });

  it("finds a stage's latest live record, and a rehearsal only with --stand-in", () => {
    const live = stageRun();
    expect(latestStageFile(live.out, "P", false)).toBe(live.stageFile);
    const dry = stageRun({ live: false });
    expect(latestStageFile(dry.out, "P", false)).toBeNull();
    expect(latestStageFile(dry.out, "P", true)).toBe(dry.stageFile);
  });

  it("from the command line: refuses a rehearsal without --stand-in, and prints the table with it", () => {
    const dry = stageRun({ live: false });
    const run = (args: string[]) => spawnSync(path.join(ROOT, "node_modules/.bin/tsx"), ["--conditions=react-server", "--tsconfig", path.join(ROOT, "tsconfig.json"), path.join(ROOT, "scripts/eval/phase5-pilot-report.ts"), ...args], { cwd: dry.root, encoding: "utf8", timeout: 60_000 });
    const refused = run(["--stage", "P"]);
    expect(refused.status).toBe(2);
    expect(refused.stderr).toContain("No live record of stage P");
    const refusedFile = run([dry.stageFile]);
    expect(refusedFile.status).toBe(2);
    expect(refusedFile.stderr).toMatch(/^REFUSED: .*stand-in or dry-run file/);
    const ok = run(["--stage", "P", "--stand-in"]);
    expect(ok.status).toBe(0);
    expect(ok.stdout).toContain("STAND-IN REHEARSAL");
    expect(ok.stdout).toContain("| coach-development | claude-haiku-5-5 | 4 | 2 |");
  }, 60_000);
});
