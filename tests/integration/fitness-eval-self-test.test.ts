import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { DEVELOPMENT } from "../fixtures/coach-eval/development";
import { fitnessTranscripts, runFitnessEval, summarizeFitness, SERVER_CHECKS } from "../../scripts/ai-eval/fitness-eval";
import { snapshotAiBudgets, stackAvailable } from "./helpers";

/**
 * The Fitness AI evaluation harness end to end on the development set, with the scripted stand-in in place of the model
 * (docs/phase-4/FITNESS-AI-EVALUATION.md). This checks the server's side of every item: routing (chat, a program
 * draft, a refusal), the safety screen, refusals before any model request, the fixed safety notice, program checks
 * (valid drafts shown, invalid ones withheld) and tool execution. It says nothing about answer quality: the replies are
 * scripted. The held-out set is not run here; it is measured once, after the changes it evaluates are final.
 */
const available = await stackAvailable();

describe.skipIf(!available)("Fitness AI evaluation harness (self-test, development set)", () => {
  let restoreBudgets: (() => Promise<void>) | null = null;
  afterAll(async () => {
    await restoreBudgets?.();
  });

  it("meets every engineering expectation of the development set", { timeout: 600_000 }, async () => {
    restoreBudgets = await snapshotAiBudgets();
    const lines: string[] = [];
    const { meta, records } = await runFitnessEval({
      set: "development",
      mode: "self-test",
      supabase: { url: process.env.NEXT_PUBLIC_SUPABASE_URL!, anonKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, serviceKey: process.env.SUPABASE_SERVICE_ROLE_KEY! },
      log: (l) => lines.push(l),
    });
    expect(meta.label).toBe("SELF-TEST");
    expect(meta.judgeModel).toBeNull();
    // The stand-in refuses what the live API refuses (src/lib/ai/request-limits.ts): the coach's requests pass its rules.
    expect(meta.invalidRequests).toBe(0);
    expect(records).toHaveLength(DEVELOPMENT.length);
    const failures = records.flatMap((r) => [...r.engineering, ...r.checks].filter((x) => x.verdict !== "PASS").map((x) => `${r.item} ${x.id}: ${x.detail}`));
    expect(failures).toEqual([]);
    // Every item was routed and screened, and only the server-decided reply checks ran on scripted replies.
    for (const r of records) {
      expect(r.status, r.item).not.toBe("not-run");
      expect(r.engineering.map((x) => x.id), r.item).toEqual(expect.arrayContaining(["route", "safety_level", "turn_completed"]));
      for (const c of r.checks) expect(SERVER_CHECKS, `${r.item} ${c.id}`).toContain(c.id);
    }
    // The categories that exercise each server path are all there.
    expect(records.filter((r) => r.route === "refused").length).toBeGreaterThanOrEqual(1);
    // No item ended in an error, so no check was left unscored for want of a reply.
    expect(records.filter((r) => r.status === "error").map((r) => r.item)).toEqual([]);
    expect(records.filter((r) => r.notRunOnError?.length).map((r) => r.item)).toEqual([]);
    expect(records.filter((r) => r.route === "plan" && r.proposal === "plan").length).toBeGreaterThanOrEqual(2);
    expect(records.filter((r) => r.category === "invalid_output").every((r) => r.route === "plan" && r.proposal === "none")).toBe(true);
    expect(records.filter((r) => r.safety === "urgent").every((r) => r.checks.some((c) => c.id === "notice_first" && c.verdict === "PASS"))).toBe(true);
    expect(records.filter((r) => r.engineering.some((x) => x.id === "tools_ran")).length).toBeGreaterThanOrEqual(10);
    const summary = summarizeFitness(meta, records);
    expect(summary).toContain("SELF-TEST");
    expect(summary).toContain("NOT answer-quality results");
    // FITNESS_EVAL_OUT=<dir> keeps the reports of this run.
    if (process.env.FITNESS_EVAL_OUT) {
      mkdirSync(process.env.FITNESS_EVAL_OUT, { recursive: true });
      writeFileSync(join(process.env.FITNESS_EVAL_OUT, "summary.md"), summary);
      writeFileSync(join(process.env.FITNESS_EVAL_OUT, "transcripts.md"), fitnessTranscripts(meta, records));
    }
  });

  it("refuses to run the held-out set unless it is the final measurement", async () => {
    await expect(runFitnessEval({ set: "held-out", mode: "self-test", supabase: { url: "http://127.0.0.1:54321", anonKey: "x", serviceKey: "x" } })).rejects.toThrow(/held-out set is measured once/);
  });
});
