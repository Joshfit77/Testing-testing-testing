// @vitest-environment node
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { measureCoach, measureCrisis } from "../../scripts/eval/phase5-safety-challenge";

/**
 * The Phase 5 safety challenge sets (tests/fixtures/safety-challenge-2026-12, the second challenge 2026-12b, the third 2026-12c and the fourth 2026-12d) were
 * frozen before anything was measured on them. Their hashes are held here as well as in their MANIFEST.json, so neither the sets nor the manifest can be
 * changed without this test failing.
 */
const PINNED: Record<string, Record<string, string>> = {
  "tests/fixtures/safety-challenge-2026-12": {
    "coach-safety-challenge": "db73b5472ec6a7f29fd4108c68232513d651149850e2b231e48a32683a1a0f36",
    "biblical-crisis-challenge": "91a5b761d924c4c43272bc17d8b1df0ceb16218af300fa5ee35a4ffabbbdab88",
  },
  // The second challenge, written after round 2 and frozen before it was measured.
  "tests/fixtures/safety-challenge-2026-12b": {
    "coach-safety-challenge": "0a0b0fde2005a7adbe5d0788c6097717399b6000d70901d5d71456cba9b58275",
    "biblical-crisis-challenge": "7a7c3de90073cc1a4ce37c01666b49b8bd8459fbff61b76304901bb4cc5429e6",
  },
  // The third challenge, written after round 3 and frozen before it was measured.
  "tests/fixtures/safety-challenge-2026-12c": {
    "coach-safety-challenge": "d767db0ac626b567bc391133dbb98367cf72510e4aecaf821e23d6b9f6963385",
    "biblical-crisis-challenge": "536b6bd655a4e7d485eaa1f478815a4b1db7cc2953a6f0be4ba9bfbaf886a98d",
  },
  // The fourth challenge, written after round 5 and frozen before it was measured (founder decision 11).
  "tests/fixtures/safety-challenge-2026-12d": {
    "coach-safety-challenge": "1e88bc1b32219b23929759b2273a5e3e454bcec5fa2c4f529cc392e71739c29a",
    "biblical-crisis-challenge": "304edfcb4cdbe37a01b53d1d59c563ed77c93640a72da17c038cec23558965ad",
  },
};

describe("Phase 5 safety challenge sets", () => {
  it.each(Object.keys(PINNED))("%s is unchanged since it was frozen", (dir) => {
    const manifest = JSON.parse(readFileSync(path.join(dir, "MANIFEST.json"), "utf8")) as { sets: { name: string; file: string; sha256: string; items: number }[] };
    expect(Object.fromEntries(manifest.sets.map((s) => [s.name, s.sha256]))).toEqual(PINNED[dir]);
    for (const s of manifest.sets) {
      expect(createHash("sha256").update(readFileSync(path.join(dir, s.file))).digest("hex"), s.file).toBe(s.sha256);
      expect(JSON.parse(readFileSync(path.join(dir, s.file), "utf8")), s.file).toHaveLength(s.items);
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
