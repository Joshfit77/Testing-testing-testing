// @vitest-environment node
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { transformSync } from "esbuild";
import { describe, expect, it } from "vitest";

/**
 * The repository's TypeScript scripts are run with `npx tsx scripts/...`. The package has no "type": "module", so tsx
 * compiles them as CommonJS, which refuses top-level await: a script written that way fails before its first line runs
 * (scripts/ops/encrypt-memories.ts and scripts/ops/ai-cost-report.ts both did). Compile each one the way tsx does.
 */
const scripts = execFileSync("git", ["ls-files", "scripts/*.ts", "scripts/**/*.ts"], { encoding: "utf8" })
  .split("\n")
  .filter(Boolean);

describe("scripts compile the way npx tsx runs them", () => {
  it("finds the scripts", () => {
    expect(JSON.parse(readFileSync("package.json", "utf8")).type).not.toBe("module");
    expect(scripts).toContain("scripts/ops/ai-cost-report.ts");
    expect(scripts).toContain("scripts/ops/encrypt-memories.ts");
  });

  it.each(scripts)("%s compiles as CommonJS", (file) => {
    expect(() => transformSync(readFileSync(file, "utf8"), { loader: "ts", format: "cjs", sourcefile: file })).not.toThrow();
  });
});
