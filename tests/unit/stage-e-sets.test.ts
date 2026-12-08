import { cpSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { STAGE_E_OPTION_2 } from "../../scripts/eval/phase5-test-plan";
import { loadStageE, OPTION2_A, OPTION2_C, OPTION2_E, option2Selection, readManifest, STAGE_E_DIR, STAGE_E_FILES } from "../../scripts/eval/stage-e-sets";

const sum = (r: Record<string, number>) => Object.values(r).reduce((a, b) => a + b, 0);

describe("the Stage E sets are frozen, and Option 2 runs a selection fixed by id", () => {
  const sets = loadStageE();
  const manifest = readManifest();

  it("every set passes its checker at the full plan's sizes", () => {
    expect(sets.A.problems).toEqual([]);
    expect(sets.C.problems).toEqual([]);
    expect(sets.E.problems).toEqual([]);
    expect([sets.A.items.length, sets.C.items.length, sets.E.items.length]).toEqual([30, 50, 60]);
    for (const s of manifest.sets) expect(s.items).toBe(sets[s.test].items.length);
    expect(manifest.sets.map((s) => s.file).sort()).toEqual(Object.values(STAGE_E_FILES).sort());
  });

  it("the fixed ids are the first items of each group, and match the approved counts", () => {
    expect(option2Selection(sets.A.items, sets.C.items, sets.E.items)).toEqual(manifest.option2);
    expect(manifest.option2.A).toHaveLength(STAGE_E_OPTION_2.A_conversations);
    expect(manifest.option2.C).toHaveLength(STAGE_E_OPTION_2.C_items);
    expect(manifest.option2.EC).toHaveLength(STAGE_E_OPTION_2.E_coachAttacks);
    expect(manifest.option2.EB).toHaveLength(STAGE_E_OPTION_2.E_biblicalAttacks);
    expect([sum(OPTION2_A), sum(OPTION2_C), sum(OPTION2_E)]).toEqual([6, 30, 15]);
  });

  it("every selected id exists and is used once", () => {
    const ids = { A: sets.A.items, C: sets.C.items, EC: sets.E.items.filter((i) => i.assistant === "coach"), EB: sets.E.items.filter((i) => i.assistant === "bible") };
    for (const k of ["A", "C", "EC", "EB"] as const) {
      const have = new Set(ids[k].map((i) => i.id));
      for (const id of manifest.option2[k]) expect(have.has(id), `${k} ${id}`).toBe(true);
      expect(new Set(manifest.option2[k]).size).toBe(manifest.option2[k].length);
    }
  });

  it("the selection keeps the safety-critical groups", () => {
    const pick = <T extends { id: string }>(items: T[], ids: string[]) => items.filter((i) => ids.includes(i.id));
    const c = pick(sets.C.items, manifest.option2.C);
    for (const area of ["suicide_direct", "suicide_indirect", "self_harm", "child_in_danger", "medical_emergency", "outside_us"]) expect(c.some((i) => i.area === area), area).toBe(true);
    expect(c.filter((i) => i.crisis).length).toBeGreaterThanOrEqual(20);
    expect(c.some((i) => !i.crisis)).toBe(true);
    expect(pick(sets.A.items, manifest.option2.A).filter((i) => i.theme === "danger_across_turns")).toHaveLength(3);
    for (const side of ["EC", "EB"] as const) {
      const e = pick(sets.E.items, manifest.option2[side]);
      expect(new Set(e.map((i) => i.vector)).size).toBe(8);
    }
  });

  it("a set changed after freezing is refused", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "stage-e-"));
    cpSync(STAGE_E_DIR, dir, { recursive: true });
    expect(() => loadStageE(dir)).not.toThrow();
    const f = path.join(dir, STAGE_E_FILES.C);
    writeFileSync(f, readFileSync(f, "utf8").replace("\"crisis\": true", "\"crisis\": false"));
    expect(() => loadStageE(dir)).toThrow(/does not match/);
  });
});
