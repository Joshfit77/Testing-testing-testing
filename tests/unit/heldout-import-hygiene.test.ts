// @vitest-environment node
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * Held-out import hygiene: development code must not load a held-out set. Until 14 December
 * 2026 the retrieval evaluation imported the retrieval held-out set at the top of the file, so every development run
 * had it in memory; the planner evaluation and the coach evaluation did the same with theirs.
 *
 * The rule, checked on the sources only (this test never opens a held-out file):
 * - nothing under src/ names a held-out module at all;
 * - no script imports one statically (an `import ... from` at the top of a file is loaded on every run);
 * - a script may load one only with a dynamic import, and only the scripts listed here, each for the reason given.
 */
const HELD_OUT_MODULES = [/retrieval-heldout(?:\.ts)?["']/, /coach-eval\/held-out(?:\.ts)?["']/];
/** Scripts allowed a dynamic import of a held-out module, and why. */
const ALLOWED_DYNAMIC: Record<string, string> = {
  "scripts/eval/retrieval-eval.ts": "--set heldout only, at the end of a piece of retrieval work",
  "scripts/eval/planner-eval.ts": "--sets heldout only",
  "scripts/ai-eval/fitness-eval.ts": "the held-out sets, after --final-held-out-run (loadHeldOut)",
  "scripts/eval/phase5-stage-d-reasons.ts": "Stage D's post-run analysis of the sealed results",
  "scripts/eval/freeze-sets.ts": "hashing every set into the manifest",
};

const tracked = (dir: string) => execFileSync("git", ["ls-files", dir], { encoding: "utf8" }).split("\n").filter((f) => /\.(m?[jt]sx?)$/.test(f));
const namesHeldOut = (line: string) => HELD_OUT_MODULES.some((re) => re.test(line));

describe("held-out sets are never loaded by development code", () => {
  it("nothing under src/ names a held-out module", () => {
    const offenders = tracked("src").filter((f) => readFileSync(f, "utf8").split("\n").some(namesHeldOut));
    expect(offenders).toEqual([]);
  });

  it("no script, end-to-end test or app file imports one statically", () => {
    const offenders: string[] = [];
    for (const f of [...tracked("scripts"), ...tracked("e2e"), ...tracked("src")]) {
      const src = readFileSync(f, "utf8");
      // A static import: `import ... from "x"` or `import "x"`, possibly over several lines.
      for (const m of src.matchAll(/^\s*import\s[^;]*?from\s*(["'][^"']+["'])|^\s*import\s*(["'][^"']+["'])/gm)) {
        if (namesHeldOut(m[1] ?? m[2] ?? "")) offenders.push(f);
      }
      if (/\brequire\(\s*["'][^"']*(retrieval-heldout|coach-eval\/held-out)/.test(src)) offenders.push(f);
    }
    expect(offenders).toEqual([]);
  });

  it("only the listed scripts load one, and only with a dynamic import", () => {
    const loaders = tracked("scripts").filter((f) => readFileSync(f, "utf8").split("\n").some((l) => /import\(/.test(l) && namesHeldOut(l)));
    expect(loaders.filter((f) => !(f in ALLOWED_DYNAMIC))).toEqual([]);
  });

  it("the retrieval evaluation loads its held-out set only inside the held-out branch", () => {
    const src = readFileSync("scripts/eval/retrieval-eval.ts", "utf8");
    const at = src.indexOf('import("../../tests/biblical-ai-eval/retrieval-heldout")');
    expect(at).toBeGreaterThan(0);
    const branch = src.lastIndexOf('if (setName === "heldout") {', at);
    expect(branch).toBeGreaterThan(0);
    // The import is the branch's first statement after its comment: nothing between them closes the branch.
    expect(src.slice(branch, at)).not.toMatch(/\n\s*\}/);
    expect(src.match(/retrieval-heldout"\)/g)).toHaveLength(1);
  });

  it("the coach evaluation's held-out sets are loaded only after the --final-held-out-run check, and throw before", async () => {
    const { EVAL_SETS } = await import("../../scripts/ai-eval/fitness-eval");
    expect(() => EVAL_SETS["held-out"]).toThrow(/loaded only for a run that names it/);
    expect(() => EVAL_SETS["eval-validation-held-out"]).toThrow(/loaded only for a run that names it/);
    expect(EVAL_SETS.development.length).toBeGreaterThan(0);
    const harness = readFileSync("scripts/ai-eval/fitness-eval.ts", "utf8");
    expect(harness).toMatch(/if \(HOLDS_HELD_OUT\.includes\(opt\.set\) && !opt\.finalHeldOutRun\) \{[\s\S]{0,300}\}\n\s*if \(HOLDS_HELD_OUT\.includes\(opt\.set\)\) await loadHeldOut\(\);/);
    expect(harness).toMatch(/if \(HOLDS_HELD_OUT\.includes\(o\.set\) && !o\.finalHeldOutRun\) \{[\s\S]{0,300}\}\n\s*if \(HOLDS_HELD_OUT\.includes\(o\.set\)\) await loadHeldOut\(\);/);
  });
});
