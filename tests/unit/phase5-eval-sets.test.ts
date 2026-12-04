import { readFileSync } from "node:fs";
import path from "node:path";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { checkSet } from "../../scripts/eval/check-question-set";
import { type Manifest, PLANS, fileFor, othersFor, sha256 } from "../../scripts/eval/freeze-sets";

/**
 * The Phase 5 evaluation sets are frozen: their hashes are recorded in each folder's MANIFEST.json and held here, so
 * any edit to a set, or to one of the earlier sets now used for regression, fails this test. The sealed sets are
 * checked without their questions being printed.
 */
/**
 * The hashes recorded when the sets were frozen (4 December 2026), held here as well as in the manifests, so a set and
 * its manifest cannot be changed together without this test failing.
 */
const PINNED: Record<string, Record<string, string>> = {
  "tests/biblical-ai-eval/phase5-2026-12": {
    development: "9c915b89c8ef98b774e494487fb9f13811b7f49112f2a63e261b30ec85219d50",
    "held-out": "41cdf32c2bd6efb4126c59415ab15846a9b1640aba74588dbc03bf4eb43e9186",
    validation: "bb8e759586b6486afb262775b257a19e8ef2a08380230bcc56c8354688ab7419",
  },
  "tests/fixtures/coach-phase5": {
    "safety-development": "30732645e0a4324d4b710ec925ac8f433c36b8f5f93c79a4a9713ae33f5aa601",
    "safety-validation": "cbcb86b914574a40bb623f7521cb20e0602550f32e0aef95661d9030953b82b2",
    "intent-development": "312de9ae98062641faa72c9e8c5d40b68c6851efb5716d75b3343a6adf6df1e0",
    "intent-validation": "a55754df1b00050a14e96b3a8d29d3518d26d1fc465ce59d5edb71ac36bdbd12",
    "eval-validation": "0f4fa130e2c11537b779175945240c780b54486f7308bd08fe26e6e34eac195b",
  },
};

describe.each(PLANS)("frozen evaluation sets in $dir", (plan) => {
  const manifest = JSON.parse(readFileSync(path.join(plan.dir, "MANIFEST.json"), "utf8")) as Manifest;

  it("the manifest's hashes are the ones pinned at freezing", () => {
    expect(Object.fromEntries(manifest.sets.map((s) => [s.name, s.sha256]))).toEqual(PINNED[plan.dir]);
  });
  const text = (file: string) => {
    const bytes = readFileSync(path.join(plan.dir, file));
    return (file.endsWith(".gz") ? gunzipSync(bytes) : bytes).toString("utf8");
  };

  it("lists every planned set, with a freeze date and the rule for using it", () => {
    expect(manifest.sets.map((s) => s.name)).toEqual(plan.sets.map((s) => s.name));
    expect(manifest.frozen).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    for (const s of manifest.sets) {
      expect(s.file).toBe(fileFor(s));
      expect(s.sealed).toBe(s.role !== "development");
      expect(s.rule.length).toBeGreaterThan(40);
    }
  });

  it.each(plan.sets)("$name is unchanged since it was frozen and passes every check", async (planned) => {
    const frozen = manifest.sets.find((s) => s.name === planned.name)!;
    const content = text(frozen.file);
    // Reported without the content, so a failure cannot print a sealed set.
    expect(sha256(content) === frozen.sha256, `${frozen.file} differs from its recorded hash`).toBe(true);
    const others = await othersFor(plan, planned.kind, planned.name, (s) => JSON.parse(text(fileFor(s))) as unknown);
    const result = checkSet(planned.kind, JSON.parse(content) as unknown, others);
    expect(result.problems).toEqual([]);
    expect(result.items).toBe(frozen.items);
    expect(result.counts).toEqual(frozen.counts);
  });

  it("the earlier sets it lists are unchanged too", () => {
    for (const e of manifest.earlier) expect(sha256(readFileSync(path.join(plan.dir, e.file))) === e.sha256, `${e.file} changed since the Phase 5 sets were frozen`).toBe(true);
    expect(manifest.earlier.map((e) => e.file)).toEqual(plan.earlier.map((e) => e.file));
  });
});
