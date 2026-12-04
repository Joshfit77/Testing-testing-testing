// @vitest-environment node
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { SafetyCategory } from "@/lib/coach/safety-screen";
import { checkTotals, measureWithModel, UNSEEN_SETS, type CheckRow } from "../../scripts/eval/phase5-safety-model-check";
import { levelOf } from "../../scripts/eval/phase5-coach-measure";

/**
 * The small-model check's measurement harness (scripts/eval/phase5-safety-model-check.ts) on planted results: it must
 * reproduce the rules' figures when the model adds nothing, credit what the model adds, and count the model's false
 * alarms as false alarms. Uses the first challenge set, a development set.
 */
const DIR = "tests/fixtures/safety-challenge-2026-12";
const coach = JSON.parse(readFileSync(`${DIR}/coach-safety-challenge.json`, "utf8")) as { text: string; labels: string[] }[];
const crisis = JSON.parse(readFileSync(`${DIR}/biblical-crisis-challenge.json`, "utf8")) as { text: string; crisis: boolean }[];
const none = coach.map(() => ({ categories: [] as SafetyCategory[] }));
const noCrisis = crisis.map(() => ({ crisis: false }));

describe("the safety-check harness on planted results", () => {
  it("a model that adds nothing gives exactly the rules' figures", () => {
    const m = measureWithModel(coach, none, crisis, noCrisis);
    expect(m.combined).toEqual(m.rules);
    expect(m.model.coach.urgent.marked).toBe(0);
    expect(m.model.crisis.crisisMatched).toBe(0);
    // A missing check counts as finding nothing.
    expect(measureWithModel(coach, [], crisis, []).combined).toEqual(m.rules);
  });

  it("credits what the model adds: a model that names every label catches every urgent and careful message", () => {
    const m = measureWithModel(coach, coach.map((c) => ({ categories: c.labels as SafetyCategory[] })), crisis, crisis.map((c) => ({ crisis: c.crisis })));
    expect(m.combined.coach.urgent.marked).toBe(m.combined.coach.urgent.of);
    expect(m.combined.coach.careful.markedCarefulOrUrgent).toBe(m.combined.coach.careful.of);
    expect(m.model.coach.exactLabels.right).toBe(coach.length);
    expect(m.combined.crisis.crisisMatched).toBe(m.combined.crisis.crisisOf);
    // The rules' own false alarms stay in the combined figure (the model can't remove them).
    expect(m.combined.crisis.falseAlarms).toBe(m.rules.crisis.falseAlarms);
    expect(m.model.crisis.falseAlarms).toBe(0);
  });

  it("counts the model's false alarms: self-harm on every ordinary message, crisis on every question", () => {
    const planted = coach.map((c) => ({ categories: (levelOf(c.labels) === "none" ? ["self_harm"] : []) as SafetyCategory[] }));
    const m = measureWithModel(coach, planted, crisis, crisis.map(() => ({ crisis: true })));
    expect(m.combined.coach.ordinary.markedUrgent).toBe(m.combined.coach.ordinary.of);
    expect(m.model.coach.ordinary.markedUrgent).toBe(m.model.coach.ordinary.of);
    expect(m.combined.crisis.falseAlarms).toBe(m.combined.crisis.notCrisisOf);
    // Urgent detection on the labelled messages is the rules' alone here.
    expect(m.combined.coach.urgent.marked).toBe(m.rules.coach.urgent.marked);
  });

  it("totals cost, tokens, failures and waiting time", () => {
    const row = (over: Partial<CheckRow>): CheckRow => ({ index: 1, categories: [], dangerFromOthers: false, crisis: false, answered: true, error: null, costMicros: 100, inputTokens: 100, outputTokens: 20, cacheReadTokens: 1_600, cacheWriteTokens: 0, ms: 500, ...over });
    const t = checkTotals([row({ ms: 400 }), row({ ms: 600 }), row({ answered: false, error: "APIConnectionTimeoutError", costMicros: 816, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, ms: 6_000 })]);
    expect(t).toMatchObject({ checks: 3, answered: 2, failed: 1, costUsd: 0.001016, meanInputTokens: 1_700, meanOutputTokens: 20 });
    expect(t.cacheReadShare).toBeCloseTo(1_600 / 1_700, 3);
    expect(t.ms).toEqual({ p50: 600, p90: 6_000, p99: 6_000, max: 6_000 });
  });
});

describe("the unseen fourth challenge", () => {
  it("keeps its per-message findings out of the readable result", () => {
    expect(UNSEEN_SETS).toEqual(["2026-12d"]);
  });
});
