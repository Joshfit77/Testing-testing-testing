import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Guard rules for the website deploy workflow (E-05a, .github/workflows/deploy-web.yml; runbook
 * docs/operations/DEPLOY_RUNBOOK.md). Checked as text, like tests/unit/release-workflows.test.ts, because no YAML
 * library is a direct dependency of this repository:
 * - it starts only by hand, and only with the typed confirmation "deploy-<target>";
 * - it is inert until the repository variable DEPLOY_WEB_ENABLED is 'true', on every job;
 * - every job that reads a secret runs in the GitHub environment named after the target (required reviewers), and that
 *   environment must already exist with required reviewers (production: deployments from main only), checked before it
 *   is first used and again before the database changes;
 * - settings are checked before the database changes, the database is migrated and verified before the deploy, the
 *   hook's branch is re-read right before the hook is called, and the deployed commit and readiness are checked after it
 *   (a third commit going live stops the run at once);
 * - dependencies install without install scripts; actions are pinned to commits already used by other workflows;
 * - permissions are read-only, inputs never reach a shell script directly, and every secret or variable name it reads
 *   is listed in docs/operations/SECRET_NAME_INVENTORY.md.
 */
const ROOT = process.cwd();
const DIR = join(ROOT, ".github/workflows");
const FILE = "deploy-web.yml";
const text = readFileSync(join(DIR, FILE), "utf8");

/** Top-level section text: from "name:\n" to the next unindented key. */
function section(name: string): string {
  const start = text.indexOf(`\n${name}:`);
  if (start < 0) throw new Error(`section ${name} not found`);
  const rest = text.slice(start + 1);
  const next = rest.slice(1).search(/\n[a-z]/);
  return next < 0 ? rest : rest.slice(0, next + 1);
}

const jobsText = text.slice(text.indexOf("\njobs:\n"));
const jobs = jobsText
  .split(/\n(?= {2}[a-z0-9-]+:\n)/)
  .slice(1)
  .map((body) => ({ name: body.match(/^ {2}([a-z0-9-]+):/)![1]!, body }));

interface Step {
  title: string;
  body: string;
}
function stepsOf(job: string): Step[] {
  const start = job.indexOf("\n    steps:\n");
  if (start < 0) return [];
  return job
    .slice(start + "\n    steps:\n".length)
    .split(/\n(?= {6}- )/)
    .filter((s) => s.trim().startsWith("- "))
    .map((body) => {
      const m = body.match(/^ {6}- (?:name: "?([^"\n]+)"?|uses: (\S+))/);
      return { title: (m?.[1] ?? m?.[2] ?? "").trim(), body };
    });
}

/** The shell script of a step: a one-line `run:` or a `run: |` block (lines indented deeper than `run:`). */
function scriptOf(step: string): string {
  const lines = step.split("\n");
  const i = lines.findIndex((l) => /^ {8}run:/.test(l));
  if (i < 0) return "";
  const first = lines[i]!.replace(/^ {8}run:\s*/, "");
  if (first !== "|") return first;
  const out: string[] = [];
  for (const l of lines.slice(i + 1)) {
    if (l.trim() !== "" && !/^ {10}/.test(l)) break;
    out.push(l);
  }
  return out.join("\n");
}

const deploy = jobs.find((j) => j.name === "deploy")!;
const check = jobs.find((j) => j.name === "check")!;
const deploySteps = stepsOf(deploy.body);
const checkSteps = stepsOf(check.body);
const indexOf = (title: RegExp) => deploySteps.findIndex((s) => title.test(s.title));
const PROTECTION = /^Check the target's GitHub environment is protected$/;

describe("deploy workflow (E-05a)", () => {
  it("has the two expected jobs", () => {
    expect(jobs.map((j) => j.name)).toEqual(["check", "deploy"]);
    expect(deploy.body).toMatch(/\n {4}needs: check\n/);
  });

  it("starts only by hand: workflow_dispatch is its only trigger", () => {
    const on = section("on");
    const triggers = [...on.matchAll(/^ {2}([a-z_]+):/gm)].map((m) => m[1]);
    expect(triggers).toEqual(["workflow_dispatch"]);
    for (const t of ["push", "pull_request", "pull_request_target", "schedule", "workflow_run", "workflow_call", "repository_dispatch"]) {
      expect(on, t).not.toMatch(new RegExp(`\\n {2}${t}:`));
    }
    // Inputs: the target is a fixed choice; the confirmation and ref are required.
    expect(on).toMatch(/\n {6}target:\n(?: {8}[^\n]*\n)*? {8}type: choice\n {8}options:\n {10}- staging\n {10}- production\n/);
    expect(on).toMatch(/\n {6}confirm:\n(?: {8}[^\n]*\n)*? {8}required: true\n/);
    expect(on).toMatch(/\n {6}ref:\n(?: {8}[^\n]*\n)*? {8}required: true\n/);
  });

  it("refuses to run without the typed confirmation deploy-<target> (and a backup for production)", () => {
    const first = stepsOf(check.body)[0]!;
    expect(first.title).toBe("Check the request");
    expect(first.body).toContain("CONFIRM: ${{ inputs.confirm }}");
    const script = scriptOf(first.body);
    expect(script).toContain('if [ "$CONFIRM" != "deploy-$TARGET" ]; then');
    expect(script).toMatch(/if \[ "\$TARGET" = "production" \] && \[ "\$BACKUP_TAKEN" != "true" \]; then\n[^\n]*exit 1/);
    // Production deploys only a commit already on main.
    expect(check.body).toContain('git merge-base --is-ancestor "$sha" origin/main');
  });

  it("every job is inert unless the repository variable DEPLOY_WEB_ENABLED is 'true'", () => {
    for (const j of jobs) expect(j.body, j.name).toMatch(/\n {4}if: \$\{\{ vars\.DEPLOY_WEB_ENABLED == 'true'( && [^\n]+)? \}\}\n/);
  });

  it("every job that reads a secret runs in the target's GitHub environment, and the check job reads none", () => {
    const withSecrets = jobs.filter((j) => /secrets\./.test(j.body));
    expect(withSecrets.map((j) => j.name)).toEqual(["deploy"]);
    for (const j of withSecrets) {
      expect(j.body, j.name).toMatch(/\n {4}environment:\n {6}name: \$\{\{ inputs\.target \}\}\n/);
      expect(j.body, j.name).toMatch(/\n {4}if: \$\{\{ vars\.DEPLOY_WEB_ENABLED == 'true'/);
      // Secrets are given to the steps that need them, never to the whole job.
      expect(j.body, j.name).not.toMatch(/\n {4}env:\n/);
    }
    expect(check.body).not.toContain("environment:");
  });

  it("requires the target's environment to exist with required reviewers, before it is first used and before any change", () => {
    // In the check job (no environment, so GitHub never creates an unprotected one), before checkout and install.
    const inCheck = checkSteps.findIndex((s) => PROTECTION.test(s.title));
    expect(inCheck).toBe(1);
    expect(checkSteps[inCheck + 1]!.title).toMatch(/^actions\/checkout@/);
    // In the deploy job, before the settings check and the migration.
    const inDeploy = indexOf(PROTECTION);
    expect(inDeploy).toBeGreaterThanOrEqual(0);
    expect(inDeploy).toBeLessThan(indexOf(/^Check every setting before anything changes$/));
    expect(inDeploy).toBeLessThan(indexOf(/^Migrate the database/));
    // The same step in both places.
    expect(deploySteps[inDeploy]!.body.replace(/^\s*#[^\n]*\n/gm, "")).toBe(checkSteps[inCheck]!.body.replace(/^\s*#[^\n]*\n/gm, ""));
    const step = checkSteps[inCheck]!.body;
    expect(step).toContain("GH_TOKEN: ${{ github.token }}");
    expect(step).toContain("TARGET: ${{ inputs.target }}");
    const script = scriptOf(step);
    expect(script.split("\n")[0]!.trim()).toBe("set -euo pipefail");
    expect(script).toContain('gh api "repos/$REPO/environments/$TARGET"');
    // Fails closed: unreadable environment, no required reviewers, or (production) any branch but main.
    expect(script).toMatch(/if ! gh api "repos\/\$REPO\/environments\/\$TARGET"[^\n]*; then\n[^\n]*exit 1/);
    expect(script).toContain('select(.type == "required_reviewers")');
    expect(script).toMatch(/if ! \[ "\$reviewers" -ge 1 \] 2>\/dev\/null; then\n[^\n]*exit 1/);
    expect(script).toContain("deployment-branch-policies");
    expect(script).toMatch(/if \[ "\$branches" != "branch:main" \]; then\n[^\n]*exit 1/);
  });

  it("checks settings, migrates, verifies the database, deploys, then checks the served commit, in that order", () => {
    const settings = indexOf(/^Check every setting before anything changes$/);
    const migrate = indexOf(/^Migrate the database/);
    const verify = indexOf(/^Verify the database/);
    const host = indexOf(/^Deploy to the host/);
    const wait = indexOf(/^Wait for this commit to be served/);
    for (const [name, i] of Object.entries({ settings, migrate, verify, host, wait })) expect(i, name).toBeGreaterThanOrEqual(0);
    expect(settings).toBeLessThan(migrate);
    expect(migrate).toBeLessThan(verify);
    expect(verify).toBeLessThan(host);
    expect(host).toBeLessThan(wait);
    // The settings check covers the host's names, so a missing host secret stops the run before the database changes.
    const settingsBody = deploySteps[settings]!.body;
    for (const name of ["DEPLOY_DATABASE_URL", "DEPLOY_HOOK_URL", "DEPLOY_SITE_URL", "DEPLOY_HOOK_BRANCH"]) expect(settingsBody, name).toContain(name);
    // ...and receives only whether each secret is set, never a value.
    expect(settingsBody).not.toMatch(/\$\{\{ secrets\.[A-Z_]+ \}\}/);
    // Each migration runs in one transaction and is recorded the way `supabase db push` records it.
    const migrateScript = scriptOf(deploySteps[migrate]!.body);
    expect(migrateScript).toContain("--single-transaction");
    expect(migrateScript).toContain("insert into supabase_migrations.schema_migrations (version, name)");
    expect(migrateScript).toContain("MIGRATIONS_DIR");
    expect(deploySteps[migrate]!.body).toContain("MIGRATIONS_DIR: supabase/migrations");
    // The read-only database check expects both assistants off for members unless DEPLOY_MEMBER_AI says otherwise, and
    // refuses any value the verify script does not know.
    const verifyScript = scriptOf(deploySteps[verify]!.body);
    expect(deploySteps[verify]!.body).toContain("MEMBER_AI: ${{ vars.DEPLOY_MEMBER_AI }}");
    expect(verifyScript).toContain('expect="${MEMBER_AI:-off}"');
    expect(verifyScript).toContain("off|on|any) ;;");
    expect(verifyScript).toContain('-v member_ai="$expect" -f scripts/verify-database.sql');
    // The served commit and readiness are checked after the deploy.
    const waitScript = scriptOf(deploySteps[wait]!.body);
    expect(waitScript).toContain("/api/health");
    expect(waitScript).toContain("/api/health/ready");
    expect(waitScript).toContain('[ "$served" = "$SHA" ]');
  });

  it("calls the hook only if its branch still points at the commit, and stops at once if a third commit goes live", () => {
    const hostStep = deploySteps[indexOf(/^Deploy to the host/)]!;
    expect(hostStep.body).toMatch(/\n {8}id: host\n/);
    const hostScript = scriptOf(hostStep.body);
    const recheck = hostScript.indexOf('gh api "repos/$REPO/git/ref/heads/$HOOK_BRANCH"');
    const post = hostScript.indexOf("-X POST");
    expect(recheck).toBeGreaterThanOrEqual(0);
    expect(post).toBeGreaterThan(recheck);
    expect(hostScript.slice(recheck, post)).toMatch(/if \[ "\$head" != "\$SHA" \]; then\n[^\n]*exit 1/);
    // The commit served before the hook is recorded for the wait step.
    expect(hostScript.indexOf('echo "previous=$previous" >> "$GITHUB_OUTPUT"')).toBeGreaterThanOrEqual(0);
    expect(hostScript.indexOf('echo "previous=$previous" >> "$GITHUB_OUTPUT"')).toBeLessThan(post);
    const waitStep = deploySteps[indexOf(/^Wait for this commit to be served/)]!;
    expect(waitStep.body).toContain("PREVIOUS: ${{ steps.host.outputs.previous }}");
    expect(scriptOf(waitStep.body)).toMatch(/\[ "\$served" != "\$PREVIOUS" \]; then\n[^\n]*Roll back now[^\n]*exit 1/);
  });

  it("installs dependencies without install scripts and runs the quick gate before any deploy", () => {
    const installs = [...text.matchAll(/npm (ci|install|i)\b[^\n]*/g)].map((m) => m[0]);
    expect(installs.length).toBeGreaterThan(0);
    for (const line of installs) expect(line).toMatch(/^npm ci --ignore-scripts\b/);
    // No third-party CLI is fetched and run next to the database secret.
    expect(text).not.toMatch(/\bnpx\b|npm exec|npm rebuild/);
    const gate = stepsOf(check.body).map((s) => scriptOf(s.body));
    expect(gate).toContain("npm run typecheck");
    expect(gate).toContain("npm run test:unit");
  });

  it("pins every action to a full commit that other workflows already use", () => {
    const used = [...text.matchAll(/uses:\s*([^\s#]+)/g)].map((m) => m[1]!);
    expect(used.length).toBeGreaterThan(0);
    const elsewhere = new Set(
      readdirSync(DIR)
        .filter((f) => f.endsWith(".yml") && f !== FILE)
        .flatMap((f) => [...readFileSync(join(DIR, f), "utf8").matchAll(/uses:\s*([^\s#]+)/g)].map((m) => m[1]!)),
    );
    for (const u of used) {
      expect(u).toMatch(/^[\w.-]+\/[\w.-]+@[0-9a-f]{40}$/);
      expect(elsewhere.has(u), u).toBe(true);
    }
    // Checkouts never leave a token behind for later steps.
    const checkouts = text.split("uses: actions/checkout@").slice(1);
    expect(checkouts.length).toBe(2);
    for (const c of checkouts) expect(c.split("\n      - ")[0]).toContain("persist-credentials: false");
  });

  it("asks for the least privilege: nothing at the top; per job, read access to the code and to the environment's settings", () => {
    expect(text).toMatch(/\npermissions: \{\}\n/);
    for (const j of jobs) {
      const block = j.body.match(/\n {4}permissions:\n((?: {6}[^\n]*\n)+)/);
      // actions: read lets the token read the environment's protection rules (GET .../environments/{name}).
      expect(block?.[1], j.name).toBe("      actions: read\n      contents: read\n");
    }
    expect(text).not.toMatch(/:\s*write\b/);
    expect(text).not.toContain("write-all");
  });

  it("never lets an input, secret or variable expand inside a shell script", () => {
    for (const j of jobs) {
      for (const s of stepsOf(j.body)) {
        expect(scriptOf(s.body), `${j.name}: ${s.title}`).not.toMatch(/\$\{\{\s*(inputs|github\.event|secrets|vars)\./);
      }
    }
  });

  it("runs one deploy per target at a time and never cancels one in progress", () => {
    expect(section("concurrency")).toMatch(/\n {2}group: deploy-web-\$\{\{ inputs\.target \}\}\n {2}cancel-in-progress: false\n/);
  });

  it("every secret and variable name a workflow reads, every .env.example name and the build and test tools' names are in the names-only inventory", () => {
    const inventoryPath = join(ROOT, "docs/operations/SECRET_NAME_INVENTORY.md");
    expect(existsSync(join(ROOT, "docs/operations/DEPLOY_RUNBOOK.md"))).toBe(true);
    const inventory = readFileSync(inventoryPath, "utf8");
    const names = new Set<string>();
    for (const f of readdirSync(DIR).filter((x) => x.endsWith(".yml"))) {
      for (const m of readFileSync(join(DIR, f), "utf8").matchAll(/\b(?:secrets|vars)\.([A-Z][A-Z0-9_]+)/g)) names.add(m[1]!);
    }
    for (const m of readFileSync(join(ROOT, ".env.example"), "utf8").matchAll(/^#?\s*([A-Z][A-Z0-9_]+)=/gm)) names.add(m[1]!);
    // The native shell's build settings, the browser tests' settings and the app-links script.
    const tools = ["capacitor.config.ts", "playwright.config.ts", ...readdirSync(join(ROOT, "scripts/native")).map((f) => `scripts/native/${f}`)];
    for (const f of tools) {
      for (const m of readFileSync(join(ROOT, f), "utf8").matchAll(/process\.env\.([A-Z][A-Z0-9_]+)/g)) names.add(m[1]!);
    }
    for (const n of ["CAP_SERVER_URL", "CAP_MODE", "CAP_ALLOW_CLEARTEXT", "E2E_VERCEL_BYPASS", "APP_LINKS_DOMAIN"]) expect(names, n).toContain(n);
    // A provider credential name the evaluation scripts deliberately remove from their environment.
    names.add("ANTHROPIC_AUTH_TOKEN");
    expect(names.size).toBeGreaterThan(50);
    const missing = [...names].filter((n) => !new RegExp(`\`${n}\``).test(inventory));
    expect(missing).toEqual([]);
    // Names only: nothing in the inventory looks like a key or a connection string with a password.
    expect(inventory).not.toMatch(/\b(sk|rk)_(live|test)_[A-Za-z0-9]{8,}|sb_secret_[A-Za-z0-9]{8,}|postgres(?:ql)?:\/\/[^\s:@/]+:[^\s@/]+@|eyJ[A-Za-z0-9_-]{20,}/);
  });
});
