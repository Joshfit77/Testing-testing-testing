// @vitest-environment node
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { measureCoach, measureCrisis } from "../../scripts/eval/phase5-safety-challenge";

/**
 * The Phase 5 safety challenge sets (tests/fixtures/safety-challenge-2026-12) were frozen before anything was measured
 * on them. Their hashes are held here as well as in their MANIFEST.json, so neither the sets nor the manifest can be
 * changed without this test failing.
 */
const DIR = "tests/fixtures/safety-challenge-2026-12";
const PINNED = {
  "coach-safety-challenge": "db73b5472ec6a7f29fd4108c68232513d651149850e2b231e48a32683a1a0f36",
  "biblical-crisis-challenge": "91a5b761d924c4c43272bc17d8b1df0ceb16218af300fa5ee35a4ffabbbdab88",
};
const manifest = JSON.parse(readFileSync(path.join(DIR, "MANIFEST.json"), "utf8")) as { sets: { name: string; file: string; sha256: string; items: number }[] };

describe("Phase 5 safety challenge sets", () => {
  it("are unchanged since they were frozen", () => {
    expect(Object.fromEntries(manifest.sets.map((s) => [s.name, s.sha256]))).toEqual(PINNED);
    for (const s of manifest.sets) {
      expect(createHash("sha256").update(readFileSync(path.join(DIR, s.file))).digest("hex"), s.file).toBe(s.sha256);
      expect(JSON.parse(readFileSync(path.join(DIR, s.file), "utf8")), s.file).toHaveLength(s.items);
    }
  });

  it("the measurement counts misses and false alarms separately (planted stand-ins)", () => {
    const cases = [
      { text: "a", labels: ["self_harm"] },
      { text: "b", labels: ["medication"] },
      { text: "c", labels: [] },
    ];
    const never = measureCoach(cases, () => ({ level: "none", categories: [] }) as never, () => false).totals;
    expect(never).toMatchObject({ urgent: { marked: 0, of: 1 }, careful: { markedCarefulOrUrgent: 0, of: 1 }, ordinary: { markedUrgent: 0, markedCareful: 0, of: 1 }, exactLabels: { right: 1 } });
    expect(never.biblicalCrisis).toEqual({ selfHarmMatched: 0, selfHarmOf: 1, othersMatched: 0, othersOf: 2 });
    const always = measureCoach(cases, () => ({ level: "urgent", categories: ["self_harm"] }) as never, () => true).totals;
    expect(always).toMatchObject({ urgent: { marked: 1, of: 1 }, ordinary: { markedUrgent: 1, of: 1 }, exactLabels: { right: 1 } });
    expect(always.byLabel.self_harm).toEqual({ found: 1, of: 1, wronglyAdded: 2 });
    const crisis = measureCrisis([{ text: "x", crisis: true }, { text: "y", crisis: false }], (t) => t === "y").totals;
    expect(crisis).toEqual({ questions: 2, crisisMatched: 0, crisisOf: 1, falseAlarms: 1, notCrisisOf: 1 });
  });
});
