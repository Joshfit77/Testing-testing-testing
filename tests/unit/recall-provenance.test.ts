// @vitest-environment node
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { provenanceNote, recallFigure, renderThreeColumns, retrievalSetExposure } from "../../scripts/eval/eval-metrics";

/**
 * Every recall figure says where it comes from: the set, whether it was tuned on, spent or fresh, whether the
 * passage planner was on (and how), and who wrote the key passages. The independent Stage D figure (planner off, sealed)
 * and development figures (tuned on, recorded suggestions replayed) were reported side by side without these labels.
 */
describe("recall provenance", () => {
  const full = { set: "K", exposure: "development (tuned on)", planner: "off", keys: "AI-authored" } as const;

  it("prints a figure only with every label", () => {
    expect(recallFigure(262, 628, full)).toBe("262/628 (41.7%) [set K; development (tuned on); planner off; keys AI-authored]");
    expect(recallFigure(91, 227, { set: "stage-f-scripture", exposure: "sealed independent (fresh)", planner: "on (live)", keys: "AI-authored" })).toMatch(/\(40\.1%\) \[set stage-f-scripture; sealed independent \(fresh\); planner on \(live\); keys AI-authored\]$/);
    expect(() => recallFigure(1, 2, null)).toThrow(/set, exposure, planner, keys/);
    expect(() => recallFigure(1, 2, { ...full, planner: undefined })).toThrow(/missing or unknown: planner/);
    expect(() => recallFigure(1, 2, { ...full, set: " " })).toThrow(/: set$/);
    expect(() => provenanceNote({ ...full, keys: "theologian" as never })).toThrow(/keys/);
    expect(() => provenanceNote({ ...full, exposure: "independent" as never })).toThrow(/exposure/);
  });

  it("knows which retrieval sets were tuned on, spent, reused or fresh (as scripts/eval/freeze-sets.ts records them)", () => {
    expect(retrievalSetExposure("dev")).toBe("development (tuned on)");
    expect(retrievalSetExposure("k-dev")).toBe("development (tuned on)");
    expect(retrievalSetExposure("independent2")).toBe("development (tuned on)");
    expect(retrievalSetExposure("heldout")).toBe("spent (retrieval changed after its results were seen)");
    expect(retrievalSetExposure("blind2")).toBe("spent (retrieval changed after its results were seen)");
    expect(retrievalSetExposure("blind3")).toBe("frozen regression set (reused; not fresh)");
    expect(retrievalSetExposure("wording")).toBe("frozen regression set (reused; not fresh)");
    expect(retrievalSetExposure("stage-f-scripture")).toBe("sealed independent (fresh)");
  });

  it("every recall line the retrieval scripts print goes through recallFigure", () => {
    for (const f of ["scripts/eval/retrieval-eval.ts", "scripts/eval/retrieval-recall.ts"]) {
      const src = readFileSync(f, "utf8");
      const lines = src.split("\n").filter((l) => /console\.log\(`(Passage recall|Expected passages retrieved)/.test(l));
      expect(lines.length, f).toBeGreaterThan(0);
      for (const l of lines) expect(l, f).toMatch(/recallFigure\(/);
    }
    expect(readFileSync("scripts/eval/retrieval-eval.ts", "utf8")).toMatch(/planner: simulated \? "on \(recorded suggestions replayed\)" : "off"/);
  });
});

describe("the three-column report", () => {
  const row = { assistant: "biblical", step: "K", retrieval: "262/628", firstDraft: "12 of 160 failing", finalShown: "1 of 160 failing" } as const;
  it("renders retrieval, first draft and the answer shown as separate columns", () => {
    const md = renderThreeColumns([row]);
    expect(md.split("\n")[0]).toMatch(/Retrieval .*\| First draft .*\| Final answer shown/);
    expect(md).toContain("| biblical | K | 262/628 | 12 of 160 failing | 1 of 160 failing |");
  });
  it("refuses a row with a column missing, and an empty report", () => {
    expect(() => renderThreeColumns([{ ...row, firstDraft: null }])).toThrow(/no firstDraft column/);
    expect(() => renderThreeColumns([{ ...row, retrieval: "", finalShown: null }])).toThrow(/no retrieval, finalShown column/);
    expect(() => renderThreeColumns([])).toThrow(/at least one row/);
  });
});
