import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * The maintained operating documents must not point at things that no longer exist, and must keep up with the
 * migrations and settings they describe. Historical reports (dated audits, phase reports) are records of their day
 * and are not checked.
 */
const read = (p: string) => readFileSync(p, "utf8");
const mdIn = (dir: string) => readdirSync(dir).filter((f) => f.endsWith(".md")).map((f) => join(dir, f));

const MAINTAINED = [
  "CLAUDE.md",
  ...mdIn("docs/operations"),
  ...mdIn("docs/engineering-handoff"),
  ...mdIn("docs/device-testing"),
  "docs/release/REGRESSION_CHECKLIST.md",
  "docs/MOBILE_BILLING.md",
  "docs/STAGING_ENVIRONMENT.md",
];

/** Repository paths written in backticks, e.g. `src/server/flags.ts` or `scripts/x.sql:12-20`. */
const PATH = /`((?:src|scripts|supabase|docs|tests|e2e|ios|android|\.github)\/[A-Za-z0-9_./[\]()@-]+?)(?::\d+(?:-\d+)?)?`/g;

function resolves(path: string): boolean {
  const p = path.replace(/[.,]+$/, "");
  // Shorthand the documents use: "e2e/coach" for e2e/coach.spec.ts, a module without its extension.
  return [p, `${p}.spec.ts`, `${p}.ts`, `${p}.tsx`].some((c) => existsSync(c));
}

describe("maintained documents", () => {
  it("only reference repository files that exist", () => {
    const missing: string[] = [];
    for (const file of MAINTAINED) {
      for (const m of read(file).matchAll(PATH)) {
        const p = m[1]!;
        if (/[*<>]|\.\.\./.test(p)) continue; // globs, placeholders and elided paths
        if (!resolves(p)) missing.push(`${file}: ${p}`);
      }
    }
    expect(missing).toEqual([]);
  });

  it("list every operations document in the operations index, and every link there resolves", () => {
    const index = read("docs/operations/README.md");
    const links = [...index.matchAll(/\]\(([^)#]+\.md)\)/g)].map((m) => m[1]!);
    for (const l of links) expect(existsSync(join("docs/operations", l)), l).toBe(true);
    const unlisted = mdIn("docs/operations").map((f) => f.split("/").pop()!).filter((f) => f !== "README.md" && !links.includes(f));
    expect(unlisted).toEqual([]);
  });

  it("name every setting in .env.example in the secret and setting inventory", () => {
    const names = new Set([...read(".env.example").matchAll(/^#?\s?([A-Z][A-Z0-9_]{2,})=/gm)].map((m) => m[1]!));
    const inventory = read("docs/operations/SECRET_NAME_INVENTORY.md");
    expect(names.size).toBeGreaterThan(50);
    expect([...names].filter((n) => !inventory.includes(`\`${n}\``))).toEqual([]);
  });

  it("describe the newest migration in the deploy runbook's current-release table", () => {
    const migrations = readdirSync("supabase/migrations").filter((f) => /^\d{14}_.+\.sql$/.test(f)).sort();
    const newest = migrations[migrations.length - 1]!;
    const number = Number(newest.slice(11, 14));
    const name = newest.slice(15, -4);
    const runbook = read("docs/operations/DEPLOY_RUNBOOK.md");
    expect(runbook).toContain(`| ${number} \`${name}\` |`);
    expect(runbook).toMatch(new RegExp(`### 2\\.1 The current release: migrations \\d+ to ${number}\\b`));
  });
});

describe("the phone checklists", () => {
  it("number each test once, so a result or a reference names one row", () => {
    for (const file of ["docs/production-consolidation/ANDROID_DEVICE_TESTING.md", "docs/production-consolidation/IPHONE_DEVICE_TESTING.md"]) {
      const numbers = [...read(file).matchAll(/^\| (\d+[a-z]?) \|/gm)].map((m) => m[1]!);
      expect(numbers.length, file).toBeGreaterThan(10);
      expect(numbers.filter((n, i) => numbers.indexOf(n) !== i), file).toEqual([]);
    }
  });
});
