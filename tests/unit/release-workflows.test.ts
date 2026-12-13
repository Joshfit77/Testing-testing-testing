import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Release safety rules for the GitHub workflows (checked as text, so no YAML library is needed):
 * - Apple signing secrets are read only by the TestFlight job, only under their TF_ names, and only inside the
 *   protected "testflight" environment (approval required, release branch only: set in GitHub's settings).
 * - The website check runs before the key is written or anything is archived, signed or uploaded.
 * - Every action is pinned to an exact commit; no workflow runs pull-request code with secrets.
 */
const DIR = join(process.cwd(), ".github/workflows");
const files = readdirSync(DIR).filter((f) => f.endsWith(".yml"));
const read = (f: string) => readFileSync(join(DIR, f), "utf8");
const ios = read("ios.yml");

/** The text of one job: from "  name:" to the next job at the same indentation. */
function job(text: string, name: string): string {
  const start = text.indexOf(`\n  ${name}:\n`);
  if (start < 0) throw new Error(`job ${name} not found`);
  const rest = text.slice(start + 1);
  const next = rest.slice(1).search(/\n {2}[a-z0-9-]+:\n/);
  return next < 0 ? rest : rest.slice(0, next + 1);
}

describe("release workflows", () => {
  it("the TestFlight job runs in the protected environment and reads only TF_ signing secrets", () => {
    const tf = job(ios, "testflight");
    expect(tf).toMatch(/\n {4}environment:\n {6}name: testflight\n/);
    // Only the owner can start it, whatever the GitHub plan (required reviewers aren't offered on every plan).
    expect(tf).toMatch(/\n {4}if: github\.event_name == 'workflow_dispatch' && inputs\.job == 'testflight' && github\.triggering_actor == 'Joshfit77'\n/);
    const used = [...ios.matchAll(/secrets\.([A-Z0-9_]+)/g)].map((m) => m[1]);
    expect(used.length).toBeGreaterThan(0);
    expect(used.every((s) => s!.startsWith("TF_"))).toBe(true);
    // Every secret use is inside the TestFlight job.
    expect([...tf.matchAll(/secrets\.([A-Z0-9_]+)/g)].length).toBe(used.length);
    expect(ios).not.toContain("ASC_KEY_P8_BASE64");
  });

  it("no other workflow can read the signing secrets", () => {
    for (const f of files.filter((x) => x !== "ios.yml")) {
      const text = read(f);
      expect(text, f).not.toMatch(/secrets\.(TF_|ASC_|APPLE_)/);
    }
  });

  it("the website must serve the commit being built before the key is written or anything is archived", () => {
    const tf = job(ios, "testflight");
    const check = tf.indexOf('python3 scripts/ios-verify/check-site.py "$SERVER_URL" "$GITHUB_SHA"');
    expect(check).toBeGreaterThan(0);
    for (const later of ["Write the App Store Connect key", "Archive (automatic signing", "Check this build against App Store Connect", "xcodebuild -exportArchive"]) {
      expect(tf.indexOf(later), later).toBeGreaterThan(check);
    }
    // The old behaviour (a warning only) is gone.
    expect(tf).not.toContain("::warning::The site serves commit");
  });

  it("every action is pinned to a full commit id, and no workflow runs pull-request code with secrets", () => {
    for (const f of files) {
      const text = read(f);
      for (const m of text.matchAll(/uses:\s*([^\s#]+)/g)) expect(m[1], `${f}: ${m[1]}`).toMatch(/^[\w.-]+\/[\w.-]+@[0-9a-f]{40}$/);
      expect(text, f).not.toContain("pull_request_target");
    }
  });

  // Private-repository preparation (report 13 step 4.3, "commit A", 11 December 2026).
  it("each workflow's secrets are read only inside its own environment", () => {
    const envOf: Record<string, string> = { "android-play.yml": "android-release", "demo-preview.yml": "demo-preview", "billing-reconcile.yml": "billing", "ios.yml": "testflight" };
    for (const [f, env] of Object.entries(envOf)) {
      const text = read(f);
      expect(text, f).toMatch(new RegExp(`\n {4}environment:\n {6}name: ${env}\n`));
      // Every job that reads a secret is that environment's job.
      const jobs = text.slice(text.indexOf("\njobs:\n")).split(/\n(?= {2}[a-z0-9-]+:\n)/).slice(1);
      for (const j of jobs.filter((x) => /secrets\./.test(x))) expect(j, `${f}: ${j.split("\n")[0]}`).toContain(`name: ${env}`);
    }
  });

  it("the Mac and Android release builds start only by hand", () => {
    for (const f of ["ios.yml", "android-play.yml"]) {
      const on = read(f).slice(0, read(f).indexOf("\njobs:"));
      expect(on, f).toContain("workflow_dispatch:");
      expect(on, f).not.toMatch(/\n {2}(push|pull_request|schedule):/);
    }
  });

  it("store builds can't be inspected from a connected computer, and the release checks fail if they could", () => {
    // iPhone: only the Debug configurations take debug.xcconfig (CAPACITOR_DEBUG = true) as their base.
    const pbx = readFileSync(join(process.cwd(), "ios/App/App.xcodeproj/project.pbxproj"), "utf8");
    const configs = [...pbx.matchAll(/isa = XCBuildConfiguration;([\s\S]*?)\n\t\t\tname = (\w+);/g)].map((m) => ({ name: m[2], body: m[1]! }));
    expect(configs.filter((c) => c.name === "Release").length).toBeGreaterThanOrEqual(2);
    for (const c of configs.filter((x) => x.name === "Release")) expect(c.body).not.toContain("debug.xcconfig");
    expect(pbx).not.toMatch(/WK_WEB_?INSPECTABLE|webContentsDebuggingEnabled/);
    // The archive check on the archived app (both the unsigned push check and the TestFlight job) asserts it too.
    const archiveCheck = readFileSync(join(process.cwd(), "scripts/ios-verify/check-archive.py"), "utf8");
    expect(archiveCheck).toContain("CAPACITOR_DEBUG");
    expect(archiveCheck).toContain("webContentsDebuggingEnabled");
    // Android: the release build type never asks to be debuggable, and the Play build fails if the APK is.
    const gradle = readFileSync(join(process.cwd(), "android/app/build.gradle"), "utf8");
    expect(gradle).not.toMatch(/debuggable\s+true|webContentsDebuggingEnabled/);
    const play = job(read("android-play.yml"), "bundle");
    expect(play).toMatch(/aapt2" dump badging "\$APK" \| grep -q "application-debuggable"/);
    expect(play).toMatch(/webContentsDebuggingEnabled/);
  });

  it("every artifact upload is kept for 14 days at most (paid evaluation workflows excepted)", () => {
    let n = 0;
    for (const f of files.filter((x) => !["phase5-live-eval.yml", "biblical-ai-eval.yml"].includes(x))) {
      const text = read(f);
      for (const m of text.matchAll(/uses: actions\/upload-artifact@[^\n]*\n((?: {8,}[^\n]*\n?)+)/g)) {
        n++;
        expect(m[1], f).toMatch(/\n? {10}retention-days: 14\n?/);
      }
    }
    expect(n).toBeGreaterThanOrEqual(12);
  });

  // Signing-job hardening (E-14a, docs/operations/SIGNING_JOB_HARDENING.md).
  describe("the TestFlight signing job", () => {
    /** A job's steps, in order, each as its own text. */
    const steps = (jobText: string) => jobText.split(/\n {6}- /).slice(1).map((x) => `- ${x}`);
    const stepName = (step: string) => step.match(/^- name: ([^\n]*)|\n {8}name: ([^\n]*)/)?.slice(1).find(Boolean) ?? step.split("\n")[0]!;
    /** The text of a job's own `env:` block (job level, not a step's). */
    /** Without comment lines, so only what actually runs is matched. */
    const code = (text: string) => text.split("\n").filter((l) => !/^\s*#/.test(l)).join("\n");
    const jobEnv = (jobText: string) => jobText.match(/\n {4}env:\n((?: {6,}[^\n]*\n|\s*\n)*)/)?.[1] ?? "";
    const tf = job(ios, "testflight");
    const tfSteps = steps(tf);
    const index = (name: string) => {
      const i = tfSteps.findIndex((x) => stepName(x) === name);
      expect(i, name).toBeGreaterThanOrEqual(0);
      return i;
    };
    const KEY = '"$RUNNER_TEMP/asc';
    const write = index("Write the App Store Connect key");
    const usesKey = tfSteps.map((x, i) => [x, i] as const).filter(([x]) => x.includes("-authenticationKeyPath") && x.includes(KEY)).map(([, i]) => i);
    const cleanup = index("Remove the key");

    it("installs dependencies with npm ci --ignore-scripts and runs no other install", () => {
      const installs = [...code(tf).matchAll(/\bnpm (ci|install|i|rebuild|run|exec)\b[^\n]*/g)].map((m) => m[0]);
      expect(installs).toEqual(["npm ci --ignore-scripts"]);
      // The unsigned rehearsal installs the same way, so a checks run proves the signed job needs no install script.
      expect([...code(job(ios, "archive-check")).matchAll(/\bnpm (ci|install|i|rebuild)\b[^\n]*/g)].map((m) => m[0])).toEqual(["npm ci --ignore-scripts"]);
    });

    it("the packages with install scripts are the reviewed ones (none of them is needed to sign)", () => {
      // Reviewed for the signing job: the app's own postinstall patches Next's bundled React (web builds only; this
      // job builds no web bundle); esbuild, unrs-resolver and fsevents are development tools the job doesn't run.
      // A new entry here means: decide whether the signing job needs it, and record why in SIGNING_JOB_HARDENING.md.
      const lock = JSON.parse(readFileSync(join(process.cwd(), "package-lock.json"), "utf8")) as { packages: Record<string, { hasInstallScript?: boolean }> };
      const withScripts = Object.entries(lock.packages).filter(([, v]) => v.hasInstallScript).map(([k]) => k).sort();
      expect(withScripts).toEqual(["", "node_modules/esbuild", "node_modules/fsevents", "node_modules/unrs-resolver"]);
      // Each one's decision is written down for whoever reviews the signing job.
      const doc = join(process.cwd(), "docs/operations/SIGNING_JOB_HARDENING.md");
      expect(existsSync(doc)).toBe(true);
      const text = readFileSync(doc, "utf8");
      for (const name of ["react-hydration-replay-fix.mjs", ...withScripts.filter(Boolean).map((k) => k.replace("node_modules/", ""))]) {
        expect(text, name).toContain(`\`${name}\``);
      }
    });

    it("archives only the Swift packages fetched before the key is written (no package resolution during the archive)", () => {
      const fetch = tfSteps.findIndex((x) => code(x).includes("-resolvePackageDependencies"));
      expect(fetch).toBeGreaterThanOrEqual(0);
      expect(fetch).toBeLessThan(write);
      expect(code(tfSteps[write + 1]!)).toMatch(/xcodebuild [\s\S]*-disableAutomaticPackageResolution[\s\S]* archive(\n|$)/);
      // The unsigned rehearsal archives the same way, so a checks run proves the signed archive needs no fetch.
      const rehearsal = steps(job(ios, "archive-check"));
      const rFetch = rehearsal.findIndex((x) => code(x).includes("-resolvePackageDependencies"));
      const rArchive = rehearsal.findIndex((x) => stepName(x) === "Archive for iPhone (Release, unsigned)");
      expect(rFetch).toBeGreaterThanOrEqual(0);
      expect(rArchive).toBeGreaterThan(rFetch);
      expect(code(rehearsal[rArchive]!)).toContain("-disableAutomaticPackageResolution");
    });

    it("runs on a GitHub-hosted Mac that is thrown away after the job (any certificate Xcode adds to its keychain goes with it)", () => {
      const runsOn = tf.match(/\n {4}runs-on: ([^\n]*)\n/)?.[1];
      expect(runsOn).toMatch(/^macos-(latest|\d+)(-(large|xlarge|intel|arm64))?$/);
      expect(code(tf)).not.toMatch(/self-hosted/);
    });

    it("writes the key after every install, sync and package fetch, immediately before the archive that uses it", () => {
      for (const before of ["actions/setup-node@", "npm ci", "npx cap sync", "-resolvePackageDependencies"]) {
        const i = tfSteps.findIndex((x) => code(x).includes(before));
        expect(i, before).toBeGreaterThanOrEqual(0);
        expect(i, before).toBeLessThan(write);
      }
      expect(usesKey.length).toBe(2);
      expect(usesKey[0]).toBe(write + 1);
      expect(stepName(tfSteps[write + 1]!)).toBe("Archive (automatic signing with the API key)");
      // In RUNNER_TEMP, private to the runner user.
      expect(tfSteps[write]).toMatch(/\n {10}umask 077\n/);
      expect(tfSteps[write]).toContain('key="$RUNNER_TEMP/asc/AuthKey_${ASC_KEY_ID}.p8"');
      // Nothing written anywhere else.
      expect(tf.match(/AuthKey_/g)?.length).toBe(1 + usesKey.length);
    });

    it("runs no third-party code it doesn't need while the key is on disk", () => {
      const window = tfSteps.slice(write, cleanup);
      expect(window.map(stepName)).toEqual([
        "Write the App Store Connect key",
        "Archive (automatic signing with the API key)",
        "Check this build against App Store Connect's requirements (before anything is uploaded)",
        "${{ inputs.upload && 'Sign and upload to App Store Connect (TestFlight)' || 'Sign only (no upload)' }}",
      ]);
      for (const step of window) {
        expect(step, stepName(step)).not.toMatch(/\n {8}uses:|^- uses:/);
        expect(code(step), stepName(step)).not.toMatch(/\b(npm|npx|node|yarn|pnpm|pip3?|brew|gem|pod|curl|wget|bundle)\b /);
      }
    });

    it("removes the key in an always-run step right after its last use", () => {
      expect(cleanup).toBe(Math.max(...usesKey) + 1);
      expect(cleanup).toBe(tfSteps.length - 1);
      expect(tfSteps[cleanup]).toMatch(/\n {8}if: always\(\)\n/);
      expect(tfSteps[cleanup]).toMatch(/rm -rf "\$RUNNER_TEMP\/asc"/);
    });

    it("sets secrets only on the steps that use them: never at workflow or job level, never inside run: text", () => {
      expect(ios.slice(0, ios.indexOf("\njobs:\n"))).not.toContain("secrets.");
      for (const name of ["native-tests", "compile", "archive-check", "app-in-simulator", "testflight"]) {
        expect(jobEnv(job(ios, name)), name).not.toContain("secrets.");
      }
      expect(jobEnv(tf)).toContain("SERVER_URL:");
      for (const step of tfSteps) {
        const run = step.match(/\n {8}run: ([\s\S]*)$/)?.[1] ?? "";
        expect(run, stepName(step)).not.toMatch(/\$\{\{[^}]*secrets\./);
      }
      // The private key itself goes only to the presence check and the step that writes it.
      const withP8 = tfSteps.filter((x) => x.includes("secrets.TF_ASC_KEY_P8")).map(stepName);
      expect(withP8).toEqual(["Check secrets (environment \"testflight\")", "Write the App Store Connect key"]);
    });
  });
});
