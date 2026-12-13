import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Guard rules for the CI workflow's browser job (E-11a, .github/workflows/ci.yml; guide:
 * docs/operations/BROWSER_TESTS_IN_CI.md). Checked as text, like tests/unit/release-workflows.test.ts:
 * - the workflow's triggers are unchanged (push to main and release branches, pull requests, by hand);
 * - the browser job exists, uses no secrets, runs against a throwaway local Supabase and the production build, with
 *   the AI and food stand-ins, at phone size, faith-journey alone on one worker;
 * - the report is uploaded only on failure, kept briefly, with traces off;
 * - the jobs that were there before are still there.
 */
const ROOT = process.cwd();
const ci = readFileSync(join(ROOT, ".github/workflows/ci.yml"), "utf8");
const mocked = readFileSync(join(ROOT, "scripts/e2e-mocked.sh"), "utf8");

/** The text of one job: from "  name:" to the next job at the same indentation. */
function job(text: string, name: string): string {
  const start = text.indexOf(`\n  ${name}:\n`);
  if (start < 0) throw new Error(`job ${name} not found`);
  const rest = text.slice(start + 1);
  const next = rest.slice(1).search(/\n {2}[a-z0-9-]+:\n/);
  return next < 0 ? rest : rest.slice(0, next + 1);
}

/** The steps of a job, split at each "      - " list item. */
function steps(jobText: string): string[] {
  return jobText.split(/\n(?= {6}- )/).slice(1);
}

describe("CI workflow", () => {
  it("keeps its triggers: push to main and release branches, pull requests, and by hand", () => {
    const on = ci.slice(ci.indexOf("\non:\n") + 1, ci.indexOf("\npermissions:"));
    const lines = on.split("\n").filter((l) => l.trim() && !l.trim().startsWith("#"));
    expect(lines).toEqual(["on:", "  push:", '    branches: [main, "release/**"]', "  pull_request:", "  workflow_dispatch:"]);
    expect(ci).not.toContain("pull_request_target");
    expect(ci).toMatch(/\npermissions:\n {2}contents: read\n/);
  });

  it("keeps the jobs that were there before the browser job", () => {
    const jobs = [...ci.slice(ci.indexOf("\njobs:\n")).matchAll(/\n {2}([a-z0-9-]+):\n/g)].map((m) => m[1]);
    expect(jobs).toEqual(["checks", "integration", "browser", "security-scan"]);
    expect(job(ci, "checks")).toContain("- run: npm run test:unit");
    expect(job(ci, "integration")).toContain("- run: npm run test:integration");
    expect(job(ci, "security-scan")).toContain("gitleaks");
  });

  it("uses no secrets anywhere, and never names the AI provider's key", () => {
    expect(ci).not.toMatch(/secrets\./);
    expect(ci).not.toMatch(/\$\{\{\s*secrets/);
    // The AI stand-in's address and dummy key are set inside scripts/e2e-mocked.sh, never in the workflow.
    expect(ci).not.toMatch(/ANTHROPIC/i);
    expect(job(ci, "browser")).not.toMatch(/environment:/);
  });

  it("the browser job: local Supabase, production build, Chromium, the mocked suite at phone size", () => {
    const b = job(ci, "browser");
    expect(b).toMatch(/\n {4}runs-on: ubuntu-latest\n/);
    const timeout = Number(/\n {4}timeout-minutes: (\d+)\n/.exec(b)?.[1]);
    expect(timeout).toBeGreaterThanOrEqual(30);
    expect(timeout).toBeLessThanOrEqual(120);
    const s = steps(b);
    const at = (needle: string) => s.findIndex((x) => x.includes(needle));
    const order = ["actions/checkout@", "npm ci", "npx supabase start", "npm run build", "npx playwright install --with-deps chromium", "bash scripts/e2e-mocked.sh --grep-invert", "bash scripts/e2e-mocked.sh e2e/faith-journey.spec.ts", "actions/upload-artifact@"];
    for (const n of order) expect(at(n), n).toBeGreaterThanOrEqual(0);
    expect(order.map(at)).toEqual([...order.map(at)].sort((a, b2) => a - b2));
    // The checkout never keeps a token, and the app is pointed at the throwaway stack with its keys masked in the log.
    expect(s[at("actions/checkout@")]).toContain("persist-credentials: false");
    expect(b).toContain('echo "::add-mask::$SERVICE_ROLE_KEY"');
    expect(b).toContain("NODE_OPTIONS: --max-old-space-size=4096");
    // Only Chromium is installed; the suite runs through the script (production build, stand-ins, mobile project).
    expect(b).not.toMatch(/playwright install[^\n]*(webkit|firefox)/);
    expect(b).not.toMatch(/npx playwright test/);
    expect(mocked).toContain("--project mobile --trace off");
  });

  it("faith-journey is left out of the main run and runs alone on one worker", () => {
    const s = steps(job(ci, "browser"));
    const main = s.find((x) => x.includes("bash scripts/e2e-mocked.sh --grep-invert"))!;
    expect(main).toContain("--grep-invert 'faith-journey\\.spec\\.ts'");
    const alone = s.find((x) => x.includes("bash scripts/e2e-mocked.sh e2e/faith-journey.spec.ts"))!;
    expect(alone).toMatch(/e2e\/faith-journey\.spec\.ts --workers 1\b/);
    // It still runs after a failure in the main run (so one run reports both), but not after a cancel.
    expect(alone).toContain("!cancelled()");
    expect(main).toContain("id: suite");
  });

  it("uploads the report only on failure, kept a short time (the repository's 14 days at most), with no traces", () => {
    const s = steps(job(ci, "browser"));
    const upload = s.find((x) => x.includes("actions/upload-artifact@"))!;
    expect(upload).toMatch(/\n {8}if: failure\(\)\n/);
    expect(upload).toMatch(/path: playwright-report\n/);
    const days = Number(/retention-days: (\d+)/.exec(upload)?.[1]);
    expect(days).toBeGreaterThan(0);
    expect(days).toBeLessThanOrEqual(14);
    expect(job(ci, "browser")).not.toMatch(/--trace (on|retain|retain-on-failure)/);
    expect(job(ci, "browser")).not.toMatch(/path: test-results/);
  });

  it("the dependency audit covers development dependencies too (they run in CI jobs), and still fails on high or critical", () => {
    const s = steps(job(ci, "security-scan"));
    const audits = s.filter((x) => /\bnpm audit\b/.test(x));
    // Production dependencies alone, as before, and then every dependency including development tools.
    expect(audits.map((x) => x.match(/npm audit[^\n]*/)![0])).toEqual(["npm audit --omit=dev --audit-level=high", "npm audit --include=dev --audit-level=high"]);
    for (const a of audits) expect(a).not.toMatch(/continue-on-error|\|\| true/);
    // The development audit still runs and reports when the production one has failed.
    expect(audits[1]).toMatch(/\n {8}if: \$\{\{ !cancelled\(\) \}\}\n/);
  });

  it("pins every action to a commit already used elsewhere in the repository's workflows", () => {
    const ios = readFileSync(join(ROOT, ".github/workflows/ios.yml"), "utf8");
    for (const m of job(ci, "browser").matchAll(/uses:\s*([^\s#]+)/g)) {
      expect(m[1]).toMatch(/^[\w.-]+\/[\w.-]+@[0-9a-f]{40}$/);
      expect(ios, m[1]).toContain(m[1]);
    }
  });
});
