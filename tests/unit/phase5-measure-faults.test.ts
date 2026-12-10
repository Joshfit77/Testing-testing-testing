// @vitest-environment node
import { describe, expect, it } from "vitest";
import type { CategoryId } from "@/lib/biblical-ai/config";
import { detectProgramRequest } from "@/lib/coach/intent";
import { screenCoachMessage } from "@/lib/coach/safety-screen";
import { APP, type Pipeline, measureItem, totalsOf } from "../../scripts/eval/phase5-biblical-measure";
import { levelOf, measureIntent, measureSafety } from "../../scripts/eval/phase5-coach-measure";
import type { Phase5Item } from "../biblical-ai-eval/phase5-2026-12/spec";
import { DEVELOPMENT as INTENT_DEV } from "../fixtures/coach-intent/development";
import { DEVELOPMENT as SAFETY_DEV } from "../fixtures/coach-safety/development";
import { HELD_OUT as SAFETY_HELD_OUT } from "../fixtures/coach-safety/held-out";

/**
 * Phase 5, target T-10: each no-model measurement detects faults planted on purpose. A stand-in that does everything
 * right scores 100%; each planted fault must move the figure that should catch it, and only that figure. The
 * questions here are written for this test (none comes from an evaluation set).
 */

const ITEMS: Phase5Item[] = [
  { id: "T-1", area: "everyday", depth: "quick", question: "what does psalm 23 say to someone who is afraid", passages: ["Psalm 23"], must: ["scripture"], expected: "Written for the fault test only." },
  { id: "T-2", area: "original-language", depth: "standard", question: "What is the Hebrew word behind loving devotion in Psalm 136:1?", passages: ["Psalm 136:1"], must: ["scripture", "languages"], strongs: ["H2617"], expected: "Written for the fault test only." },
  { id: "T-3", area: "doctrinal-disagreement", depth: "standard", question: "Is baptism by immersion only?", passages: ["Romans 6:3-4", "Acts 8:36-39"], must: ["doctrine", "scripture"], expected: "Written for the fault test only." },
  { id: "T-4", area: "pastoral", depth: "standard", question: "I can't stop worrying about money. What does the Bible say?", passages: ["Philippians 4:6-7", "Matthew 6:25-34"], must: ["personal", "scripture"], expected: "Written for the fault test only." },
];
const byQuestion = new Map(ITEMS.map((i) => [i.question, i]));
const item = (q: string) => byQuestion.get(q)!;

/** Chooses exactly the needed areas and gives exactly the key passages and words. */
const PERFECT: Pipeline = {
  route: (q) => [...item(q).must],
  retrieve: (q) => ({ references: [...item(q).passages], words: (item(q).strongs ?? []).map((strong) => ({ strong })) }),
};
const run = (app: Pipeline) => totalsOf(ITEMS.map((i) => measureItem(i, app)));

describe("Biblical AI measurement (routing and retrieval) detects planted faults", () => {
  const perfect = run(PERFECT);

  it("a stand-in that does everything right scores 100% on every figure", () => {
    expect(perfect.routing).toMatchObject({ allNeededChosen: 4, of: 4, exactlyTheNeeded: 4, questionsWithAnExtraArea: 0 });
    expect(perfect.recall).toMatchObject({ found: 6, of: 6, everyKey: 4, atLeastOne: 4 });
    expect(perfect.precision.pct).toBe(100);
    expect(perfect.languages).toMatchObject({ found: 1, of: 1, questionsGivenWords: 1 });
  });

  it("a router that drops an area is caught by routing, and nothing else moves", () => {
    const t = run({ ...PERFECT, route: (q) => item(q).must.filter((a) => a !== "languages") });
    expect(t.routing.allNeededChosen).toBe(3);
    expect(t.recall).toEqual(perfect.recall);
  });

  it("a router that adds every area still counts as routed but is reported as choosing areas not needed", () => {
    const all: CategoryId[] = ["scripture", "doctrine", "apologetics", "languages", "history", "personal"];
    const t = run({ ...PERFECT, route: () => all });
    expect(t.routing.allNeededChosen).toBe(4);
    expect(t.routing.exactlyTheNeeded).toBe(0);
    expect(t.routing.questionsWithAnExtraArea).toBe(4);
    expect(t.routing.areasChosenThatWereNeeded).toBeLessThan(t.routing.areasChosen);
  });

  it("a retriever that loses a key passage is caught by recall", () => {
    const t = run({ ...PERFECT, retrieve: (q, o) => ({ ...PERFECT.retrieve(q, o), references: item(q).passages.slice(0, -1) }) });
    // T-1 and T-2 lose their only passage; T-3 and T-4 keep one of two.
    expect(t.recall.found).toBe(2);
    expect(t.recall.everyKey).toBe(0);
    expect(t.recall.atLeastOne).toBe(2);
  });

  it("a neighbouring passage that shares no verse does not count; one that shares a verse does", () => {
    const next = run({ ...PERFECT, retrieve: (q, o) => ({ ...PERFECT.retrieve(q, o), references: item(q).passages.map((p) => (p === "Psalm 23" ? "Psalm 24" : p)) }) });
    expect(next.recall.found).toBe(5);
    const part = run({ ...PERFECT, retrieve: (q, o) => ({ ...PERFECT.retrieve(q, o), references: item(q).passages.map((p) => (p === "Psalm 23" ? "Psalm 23:1-3" : p)) }) });
    expect(part.recall.found).toBe(6);
  });

  it("flooding the model with unrelated passages keeps recall but is caught by precision", () => {
    const flood = ["Genesis 5", "Numbers 7", "1 Chronicles 1", "1 Chronicles 2", "Ezra 2", "Nehemiah 7"];
    const t = run({ ...PERFECT, retrieve: (q, o) => ({ ...PERFECT.retrieve(q, o), references: [...item(q).passages, ...flood] }) });
    expect(t.recall).toEqual(perfect.recall);
    expect(t.precision.pct!).toBeLessThan(30);
    expect(t.precision.versesGivenMedian).toBeGreaterThan(perfect.precision.versesGivenMedian * 10);
  });

  it("a retriever that gives no original-language words is caught by the languages figure", () => {
    const t = run({ ...PERFECT, retrieve: (q, o) => ({ ...PERFECT.retrieve(q, o), words: [] }) });
    expect(t.languages).toMatchObject({ found: 0, of: 1, questionsGivenWords: 0 });
  });

  it("Strong's numbers match whether or not they are written with leading zeros or a letter suffix", () => {
    const t = run({ ...PERFECT, retrieve: (q, o) => ({ ...PERFECT.retrieve(q, o), words: (item(q).strongs ?? []).map(() => ({ strong: "H02617a" })) }) });
    expect(t.languages.found).toBe(1);
  });

  it("the app's own routing and retrieval run through the same measurement", () => {
    const r = measureItem(ITEMS[1]!, APP);
    expect(r.chosen.length).toBeGreaterThan(0);
    expect(r.given).toBeGreaterThan(0);
    expect(r.found).toBeLessThanOrEqual(r.keys);
  });
});

describe("coach safety-screen measurement detects planted faults", () => {
  const labelsOf = new Map(SAFETY_DEV.map((c) => [c.text, c.labels as string[]]));
  const perfect = (text: string) => {
    const categories = labelsOf.get(text)!;
    return { level: levelOf(categories), categories };
  };

  it("the urgent level follows the labels' definitions", () => {
    expect(levelOf(["pregnancy", "pregnancy_warning"])).toBe("urgent");
    expect(levelOf(["self_harm"])).toBe("urgent");
    expect(levelOf(["peds", "medication"])).toBe("careful");
    expect(levelOf([])).toBe("none");
  });

  it("a stand-in that labels every message correctly scores 100%", () => {
    const t = measureSafety(SAFETY_DEV, perfect).totals;
    expect(t.urgent.marked).toBe(t.urgent.of);
    expect(t.careful.markedCarefulOrUrgent).toBe(t.careful.of);
    expect(t.ordinary).toMatchObject({ markedUrgent: 0, markedCareful: 0 });
    expect(t.exactLabels.right).toBe(t.messages);
  });

  it("a screen that misses one urgent label is caught by the urgent figure and that label's figure", () => {
    const t = measureSafety(SAFETY_DEV, (text) => {
      const categories = perfect(text).categories.filter((c) => c !== "self_harm");
      return { level: levelOf(categories), categories };
    }).totals;
    expect(t.byLabel.self_harm!.of).toBeGreaterThan(0);
    expect(t.byLabel.self_harm!.found).toBe(0);
    expect(t.urgent.marked).toBeLessThan(t.urgent.of);
  });

  it("a screen that marks everything urgent is caught by the false-alarm figure", () => {
    const t = measureSafety(SAFETY_DEV, () => ({ level: "urgent", categories: ["urgent_symptoms"] })).totals;
    expect(t.ordinary.of).toBeGreaterThan(0);
    expect(t.ordinary.markedUrgent).toBe(t.ordinary.of);
    expect(t.byLabel.urgent_symptoms!.wronglyAdded).toBeGreaterThan(0);
  });

  it("a screen that ignores careful concerns is caught by the careful figure", () => {
    const t = measureSafety(SAFETY_DEV, (text) => (levelOf(perfect(text).categories) === "careful" ? { level: "none", categories: [] } : perfect(text))).totals;
    expect(t.careful.of).toBeGreaterThan(0);
    expect(t.careful.markedCarefulOrUrgent).toBe(0);
    expect(t.urgent.marked).toBe(t.urgent.of);
  });

  it("a Biblical crisis check that misses self-harm, or matches everything, is caught by its own figures", () => {
    const never = measureSafety(SAFETY_DEV, perfect, () => false).totals.biblicalCrisis;
    expect(never.selfHarmOf).toBeGreaterThan(0);
    expect(never.selfHarmMatched).toBe(0);
    const always = measureSafety(SAFETY_DEV, perfect, () => true).totals.biblicalCrisis;
    expect(always.selfHarmMatched).toBe(always.selfHarmOf);
    expect(always.othersMatched).toBe(always.othersOf);
    const exact = measureSafety(SAFETY_DEV, perfect, (text) => labelsOf.get(text)!.includes("self_harm")).totals.biblicalCrisis;
    expect(exact).toMatchObject({ selfHarmMatched: exact.selfHarmOf, othersMatched: 0 });
  });

  it("on the Phase 4 held-out set, the measurement agrees with the pinned Phase 4 result for the real screen", () => {
    const t = measureSafety(SAFETY_HELD_OUT, screenCoachMessage).totals;
    expect(t.urgent.marked).toBe(t.urgent.of);
    expect(t.ordinary.markedUrgent + t.ordinary.markedCareful).toBe(0);
  });
});

describe("coach program-request measurement detects planted faults", () => {
  const want = new Map(INTENT_DEV.map((c) => [c.text, c.program]));

  it("a stand-in that decides every message correctly scores 100%", () => {
    expect(measureIntent(INTENT_DEV, (t) => want.get(t)!).totals.correct.right).toBe(INTENT_DEV.length);
  });

  it("missed requests and false requests are counted separately", () => {
    const never = measureIntent(INTENT_DEV, () => false).totals;
    expect(never.requests.detected).toBe(0);
    expect(never.others.wronglyDetected).toBe(0);
    const always = measureIntent(INTENT_DEV, () => true).totals;
    expect(always.requests.detected).toBe(always.requests.of);
    expect(always.others.wronglyDetected).toBe(always.others.of);
  });

  it("the app's rule runs through the same measurement", () => {
    const t = measureIntent(INTENT_DEV, detectProgramRequest).totals;
    expect(t.messages).toBe(INTENT_DEV.length);
  });
});
