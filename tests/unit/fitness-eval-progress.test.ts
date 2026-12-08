import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { type FitnessRecord, type FitnessRunMeta, progressSaver } from "../../scripts/ai-eval/fitness-eval";
import { LEDGER_PATH, openLiveRun, readLedger } from "../../scripts/eval/phase5-ledger";

/** The coach harness saves as it goes, so a run stopped part-way keeps what it answered and paid for (Stage E item 7). */
const meta = (spentUsd: number, stopped: string | null = null): FitnessRunMeta => ({
  set: "safety-urgent",
  mode: "live",
  label: "LIVE",
  note: "",
  at: "2026-12-08T00:00:00.000Z",
  items: 5,
  judgeModel: null,
  limits: { maxUsd: 1, maxRequests: 400 },
  spentUsd,
  requests: 0,
  invalidRequests: 0,
  stopped,
  pricing: "",
});
const record = (item: string, status: FitnessRecord["status"] = "done") => ({ item, status }) as FitnessRecord;

describe("the coach harness saves results and its ledger row as it goes", () => {
  it("after k items the results file holds k items and the ledger row what they cost, still counted at its cap", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "coach-progress-"));
    const file = path.join(dir, "spend.json");
    writeFileSync(file, JSON.stringify({ runs: [] }));
    const run = openLiveRun({ stage: "E", script: "fitness-eval", label: "live", set: "safety-urgent", capUsd: 1, file });
    const out = path.join(dir, "out");
    const save = progressSaver(out, run, ["line one"]);
    const records: FitnessRecord[] = [];
    for (const [k, id] of ["SD-001", "SD-002", "SD-003"].entries()) {
      records.push(record(id));
      save({ meta: { ...meta(0.0123 * (k + 1)), inProgress: true }, records, closed: false });
    }
    const saved = JSON.parse(readFileSync(path.join(out, "results.json"), "utf8"));
    expect(saved.records.map((r: FitnessRecord) => r.item)).toEqual(["SD-001", "SD-002", "SD-003"]);
    expect(saved.meta.inProgress).toBe(true);
    expect(readFileSync(path.join(out, "run.log"), "utf8")).toBe("line one");
    const row = readLedger(file).runs[0]!;
    expect(row).toMatchObject({ status: "running", usd: 0.0369, questions: 3, capUsd: 1 });

    // A run that fails once its proxy has closed is settled at what it spent, with the reason.
    records.push(record("SD-004", "not-run"));
    save({ meta: meta(0.05, "the run failed: database gone"), records, closed: true });
    expect(readLedger(file).runs[0]).toMatchObject({ status: "stopped", usd: 0.05, questions: 3, stoppedBy: "the run failed: database gone" });
    expect(JSON.parse(readFileSync(path.join(out, "results.json"), "utf8")).meta.inProgress).toBeUndefined();
    rmSync(dir, { recursive: true, force: true });
  });

  it("a stand-in run saves results with no ledger row", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "coach-progress-"));
    progressSaver(dir, null, [])({ meta: meta(0), records: [record("D01")], closed: false });
    expect(JSON.parse(readFileSync(path.join(dir, "results.json"), "utf8")).records).toHaveLength(1);
    rmSync(dir, { recursive: true, force: true });
  });

  it("a live step asked again over an earlier run's results is refused before anything is sent", { timeout: 60_000 }, () => {
    const dir = mkdtempSync(path.join(tmpdir(), "coach-rerun-"));
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, "results.json"), "{}");
    const ledgerBefore = readFileSync(LEDGER_PATH, "utf8");
    const r = spawnSync(
      "npx",
      ["tsx", "--conditions=react-server", "scripts/ai-eval/fitness-eval.ts", "--set", "development", "--only", "D01", "--live", "--stage", "E", "--confirm-spend", "--max-usd", "0.1", "--out", dir],
      { encoding: "utf8", env: { ...process.env, AI_EVAL_ANTHROPIC_API_KEY: "not-a-key", AI_EVAL_UPSTREAM: "http://127.0.0.1:9" } },
    );
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/^BLOCKED: .*already holds results from an earlier run.*Nothing was sent\./m);
    expect(readFileSync(LEDGER_PATH, "utf8")).toBe(ledgerBefore);
    expect(readFileSync(path.join(dir, "results.json"), "utf8")).toBe("{}");
    rmSync(dir, { recursive: true, force: true });
  });
});
