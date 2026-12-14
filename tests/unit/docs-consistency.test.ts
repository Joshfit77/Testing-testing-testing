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

describe("the agent instructions", () => {
  // The stash is shared by every worktree of a repository, so an agent that stashes can pop or drop another agent's
  // work. Fail-before proofs use `git show HEAD~1:<file>` or a throwaway worktree instead.
  const agentFiles = ["CLAUDE.md", ...mdIn(".claude/agents")];

  it("never recommend git stash", () => {
    expect(agentFiles.length).toBeGreaterThan(1);
    // A stash command (`git stash -- <file>`, `git stash pop`, ...), as opposed to the rule that forbids it.
    expect(agentFiles.filter((f) => /git stash\s+(-|pop|push|apply|save|drop|<)/.test(read(f)))).toEqual([]);
  });

  it("state the worktree isolation rule in CLAUDE.md", () => {
    expect(read("CLAUDE.md")).toMatch(/\*\*Work in your own worktree\.\*\*/);
    expect(read(".claude/agents/qa-testing.md")).toContain("git show HEAD~1:<file>");
  });
});

describe("the Biblical AI readiness documents", () => {
  // An outside reader starts at the top of these two documents, so the top must give the current, independent
  // figures (Stage D is the latest independent validation), not the better-looking earlier development figures.
  const docs = ["docs/biblical-ai/READINESS.md", "docs/biblical-ai/RETRIEVAL.md"];
  const firstSection = (text: string) => {
    const start = text.indexOf("\n## ");
    const next = text.indexOf("\n## ", start + 1);
    return text.slice(start, next < 0 ? undefined : next);
  };

  it.each(docs)("%s opens with a dated current-figures block naming Stage D as the latest independent evidence", (file) => {
    const block = firstSection(read(file));
    expect(block).toMatch(/^\n## Current figures \(\d{1,2} [A-Z][a-z]+ \d{4}\)/);
    expect(block).toMatch(/\*\*Stage D is the latest independent evidence\*\*/);
    expect(block).toContain("91 of 227");
    expect(block).toMatch(/90%/);
    expect(block).toMatch(/planner off/i);
    expect(block).toMatch(/planner on/i);
  });

  it("does not call the work complete or the founder decisions open once they are decided", () => {
    const readiness = read("docs/biblical-ai/READINESS.md");
    expect(readiness).not.toMatch(/engineering is complete and tested/i);
    const row = (id: string) => readiness.split("\n").find((l) => l.startsWith(`| ${id} |`)) ?? "";
    if (/\*\*Decided \(4 December 2026\)\.\*\* The founder approved all three/.test(read("docs/biblical-ai/PRODUCT_DECISIONS.md"))) {
      expect(row("G-18")).not.toMatch(/Three open/);
      expect(row("G-18")).toMatch(/Decided/);
    }
    // The retrieval gate states the independent figure and where the planner is on, not only "the planner is off".
    expect(row("G-26")).toContain("Stage D");
    expect(row("G-26")).toMatch(/private preview/);
  });
});

describe("the opening's approval record", () => {
  // The decision record and docs/OPENING.md must agree on what the opening does and whether that behaviour is approved.
  const decisions = read("docs/decisions/DECISIONS.md");
  const opening = read("docs/OPENING.md");
  const row = decisions.split("\n").find((l) => l.startsWith("| **The opening (the Narrow Gate door")) ?? "";

  it("does not call docs/OPENING.md the approved description of a behaviour it no longer describes", () => {
    expect(row.length).toBeGreaterThan(100);
    if (/waits until you tap the door/.test(opening)) {
      expect(row).not.toMatch(/until then `docs\/OPENING\.md` stays the approved description/);
      expect(row).not.toMatch(/work has started on a tap-to-open door/);
      // Either the founder's written approval is recorded with its date, or the record says it is still awaited.
      const approved = /approved in writing by the founder on \d{1,2} [A-Z][a-z]+ \d{4}/.test(row);
      if (!approved) {
        expect(row).toMatch(/awaiting the founder's written approval/);
        expect(opening).toMatch(/written approval of this exact behaviour\s+is not yet recorded/);
        expect(decisions).toMatch(/\| Approve, in writing, the tap-to-open door's exact behaviour/);
      }
    }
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

describe("the Terms of Service draft for counsel", () => {
  // Section 12 must describe the faith features and the Bible study AI the way the app has them, so counsel does not
  // review a description of an app that no longer exists.
  const terms = read("docs/legal/TERMS_OF_SERVICE_DRAFT.md");
  const section12 = terms.slice(terms.indexOf("## 12. Faith & Discipline content"), terms.indexOf("## 13. "));

  it("does not call the faith features optional while they are always on", () => {
    expect(section12.length).toBeGreaterThan(200);
    const migration = read("supabase/migrations/20261202000103_christian_identity_and_biological_sex.sql");
    expect(migration).toContain("alter table public.profiles alter column faith_enabled set default true;");
    expect(migration).toContain("revoke update (faith_enabled) on public.profiles from authenticated;");
    expect(section12).not.toMatch(/section is \*\*optional\*\*/i);
    expect(section12).not.toMatch(/turn faith content off/i);
    expect(section12).toMatch(/part of every account\*\* and cannot be switched off/);
  });

  it("gives Free members the Biblical AI allowance the code gives them, and says the older helper is retired", () => {
    const config = read("src/lib/biblical-ai/config.ts");
    const free = config.match(/free: \{ perMinute: \d+, daily: (\d+), monthly: (\d+)/);
    expect(free, "Free Biblical AI limits in config.ts").not.toBeNull();
    if (Number(free![1]) > 0) {
      expect(section12).toMatch(/\*\*Biblical AI\*\* \(Section 12\.1\) has its \*\*own question limits\*\*: the Free plan includes a small daily and monthly allowance/);
      expect(section12).not.toMatch(/\*\*AI Bible study helper is a Pro feature\*\*/);
    }
    // The older helper no longer answers (its service is gone), and section 12 must not offer it as a feature.
    expect(existsSync(join(process.cwd(), "src/server/services/bible-ai.ts"))).toBe(false);
    expect(section12).toMatch(/The older \*\*AI Bible study helper\*\* \("Ask about the Bible", under Faith > Ask\) \*\*has been retired\*\*/);
    expect(section12).not.toMatch(/AI Bible study helper\*\* \("Ask about the Bible", under Faith > Ask\) is a \*\*Pro\*\* feature/);
  });
});
