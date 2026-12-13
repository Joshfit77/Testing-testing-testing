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

/** A job's steps, in order, each as its own text. */
const steps = (jobText: string) => jobText.split(/\n {6}- /).slice(1).map((x) => `- ${x}`);
const stepName = (step: string) => step.match(/^- name: ([^\n]*)|\n {8}name: ([^\n]*)/)?.slice(1).find(Boolean) ?? step.split("\n")[0]!;
/** Without comment lines, so only what actually runs is matched. */
const code = (text: string) => text.split("\n").filter((l) => !/^\s*#/.test(l)).join("\n");
/** The text of a job's own `env:` block (job level, not a step's). */
const jobEnv = (jobText: string) => jobText.match(/\n {4}env:\n((?: {6,}[^\n]*\n|\s*\n)*)/)?.[1] ?? "";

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

  // The Play bundle job holds the Android upload key (docs/operations/SIGNING_JOB_HARDENING.md, section 7).
  describe("the Android Play signing job", () => {
    const playText = read("android-play.yml");
    const play = job(playText, "bundle");
    const playSteps = steps(play);
    const at = (name: string) => playSteps.findIndex((x) => stepName(x) === name);
    const sign = at("Sign the bundle with the upload key (owner's manual runs only)");
    const cleanup = at("Remove the upload key");
    const SIGNING_SECRETS = ["ANDROID_UPLOAD_KEYSTORE_BASE64", "ANDROID_UPLOAD_KEYSTORE_PASSWORD", "ANDROID_UPLOAD_KEY_ALIAS", "ANDROID_UPLOAD_KEY_PASSWORD"];

    it("installs dependencies with npm ci --ignore-scripts and keeps no shared npm cache", () => {
      const installs = [...code(play).matchAll(/\bnpm (ci|install|i|rebuild|run|exec)\b[^\n]*/g)].map((m) => m[0]);
      expect(installs).toEqual(["npm ci --ignore-scripts"]);
      const node = playSteps.find((x) => x.includes("actions/setup-node@"))!;
      expect(code(node)).toMatch(/\n {10}package-manager-cache: false(\n|$)/);
      expect(code(node)).not.toMatch(/\n {10}cache: /);
    });

    it("sets the signing secrets only on the signing step: never at workflow or job level, never inside run: text", () => {
      expect(playText.slice(0, playText.indexOf("\njobs:\n"))).not.toContain("secrets.");
      expect(jobEnv(play)).not.toContain("secrets.");
      expect(sign).toBeGreaterThan(0);
      playSteps.forEach((step, i) => {
        const run = step.match(/\n {8}run: ([\s\S]*)$/)?.[1] ?? "";
        expect(run, stepName(step)).not.toMatch(/\$\{\{[^}]*secrets\./);
        if (i !== sign) expect(step, stepName(step)).not.toContain("secrets.");
      });
      for (const s of SIGNING_SECRETS) expect(playSteps[sign], s).toContain(`\${{ secrets.${s} }}`);
      // Gradle is never told where a key is (it reads ANDROID_UPLOAD_KEYSTORE), so it can only build an unsigned bundle.
      expect(code(playText)).not.toMatch(/ANDROID_UPLOAD_KEYSTORE\b/);
      expect(code(playText)).not.toContain("GITHUB_ENV");
    });

    it("runs every install, sync, Gradle build and check before the key exists, and signs with the JDK's jarsigner only", () => {
      for (const before of ["actions/checkout@", "actions/setup-node@", "actions/setup-java@", "npm ci", "npx cap sync android", "./gradlew bundleRelease", "aapt2"]) {
        const i = playSteps.findIndex((x) => code(x).includes(before));
        expect(i, before).toBeGreaterThanOrEqual(0);
        expect(i, before).toBeLessThan(sign);
      }
      const s = code(playSteps[sign]!);
      expect(s).not.toMatch(/gradlew|\b(npm|npx|node|yarn|pnpm|pip3?|curl|wget|sdkmanager|aapt2)\b /);
      expect(playSteps[sign]).not.toMatch(/\n {8}uses:|^- uses:/);
      // Written under umask 077 into a folder of its own, passwords passed by environment name, never on the command line.
      expect(s).toMatch(/\n {10}umask 077\n/);
      expect(s).toContain('dir="$RUNNER_TEMP/upload-key"');
      expect(s).toMatch(/"\$JAVA_HOME\/bin\/jarsigner" -keystore "\$dir\/upload\.jks" -storepass:env ANDROID_UPLOAD_KEYSTORE_PASSWORD -keypass:env ANDROID_UPLOAD_KEY_PASSWORD /);
      expect(s).not.toMatch(/-(storepass|keypass) "?\$/);
      // The key file is deleted as soon as jarsigner is done, and the signature is checked (an unsigned bundle fails).
      const signAt = s.indexOf("-storepass:env");
      expect(s.indexOf('rm -f "$dir/upload.jks"')).toBeGreaterThan(signAt);
      expect(s).toMatch(/verified=\$\("\$JAVA_HOME\/bin\/jarsigner" -verify "\$AAB"\)\n\s*case "\$verified" in \*"jar verified\."\*\) ;; \*\) [^\n]*exit 1 ;; esac/);
      // Nowhere else in the workflow is the key file named.
      expect(code(playText).replace(code(playSteps[sign]!), "")).not.toContain("upload.jks");
    });

    it("only the owner's manual runs are signed (anyone else's run builds and checks an unsigned bundle)", () => {
      expect(playSteps[sign]).toMatch(/\n {8}if: github\.event_name == 'workflow_dispatch' && github\.triggering_actor == 'Joshfit77'\n/);
      expect(play).not.toMatch(/\n {4}if: /);
    });

    it("removes the key in an always-run step right after signing, before the artifact upload", () => {
      expect(cleanup).toBe(sign + 1);
      expect(playSteps[cleanup]).toMatch(/\n {8}if: always\(\)\n/);
      expect(code(playSteps[cleanup]!)).toMatch(/\n {8}run: rm -rf "\$RUNNER_TEMP\/upload-key"(\n|$)/);
      const upload = playSteps.findIndex((x) => x.includes("actions/upload-artifact@"));
      expect(upload).toBe(cleanup + 1);
      expect(upload).toBe(playSteps.length - 1);
    });
  });

  describe("the demo preview job", () => {
    const demoText = read("demo-preview.yml");
    const demo = job(demoText, "deploy");
    const demoSteps = steps(demo);
    const secretsOf = (step: string) => [...new Set([...step.matchAll(/secrets\.([A-Z0-9_]+)/g)].map((m) => m[1]!))].sort();

    it("sets no secret at workflow or job level and never inside run: text", () => {
      expect(demoText.slice(0, demoText.indexOf("\njobs:\n"))).not.toContain("secrets.");
      expect(jobEnv(demo)).not.toContain("secrets.");
      for (const step of demoSteps) {
        const run = step.match(/\n {8}run: ([\s\S]*)$/)?.[1] ?? "";
        expect(run, stepName(step)).not.toMatch(/\$\{\{[^}]*secrets\./);
      }
    });

    it("gives each step only the secrets it uses", () => {
      const got = Object.fromEntries(demoSteps.map((x) => [stepName(x), secretsOf(x)] as const).filter(([, v]) => v.length > 0));
      expect(got).toEqual({
        "Check the secrets and that they name one demo project": ["DEMO_SUPABASE_ANON_KEY", "DEMO_SUPABASE_DB_URL", "DEMO_SUPABASE_SERVICE_ROLE_KEY", "DEMO_SUPABASE_URL", "VERCEL_TOKEN"],
        "Refuse a database with real accounts": ["DEMO_SUPABASE_SERVICE_ROLE_KEY", "DEMO_SUPABASE_URL"],
        "Apply the app's migrations and reference data to the demo database": ["DEMO_SUPABASE_DB_URL"],
        "Load the sample data": ["DEMO_SUPABASE_SERVICE_ROLE_KEY", "DEMO_SUPABASE_URL"],
        "Create the Vercel project and switch on Vercel Authentication": ["VERCEL_SCOPE", "VERCEL_TOKEN"],
        "Deploy a preview (not production)": ["DEMO_SUPABASE_ANON_KEY", "DEMO_SUPABASE_SERVICE_ROLE_KEY", "DEMO_SUPABASE_URL", "VERCEL_SCOPE", "VERCEL_TOKEN"],
        "Check the preview is private": ["VERCEL_SCOPE", "VERCEL_TOKEN"],
        "Walk through the demo on the preview (iPhone and desktop sizes)": ["VERCEL_SCOPE", "VERCEL_TOKEN"],
      });
    });

    it("installs packages and browsers with no secret present, install scripts off, before any step that runs third-party code with a secret", () => {
      const installs = demoSteps.map((x, i) => [x, i] as const).filter(([x]) => /\bnpm (ci|install|i)\b|\bplaywright install\b/.test(code(x)));
      expect(installs.map(([x]) => code(x).match(/\b(npm (ci|install|i)|npx playwright install)\b[^\n]*/)![0].replace(/ >\/dev\/null$/, ""))).toEqual([
        "npm ci --ignore-scripts",
        "npm ci --prefix tools/vercel --ignore-scripts",
        "npx playwright install --with-deps chromium",
      ]);
      for (const [x] of installs) expect(x, stepName(x)).not.toContain("secrets.");
      // The only step with secrets before them is the presence check, which runs nothing but the shell.
      const firstSecret = demoSteps.findIndex((x) => x.includes("secrets."));
      expect(stepName(demoSteps[firstSecret]!)).toBe("Check the secrets and that they name one demo project");
      expect(code(demoSteps[firstSecret]!)).not.toMatch(/\b(npm|npx|node|tsx|vercel|curl|wget)\b /);
      const nextSecret = demoSteps.findIndex((x, i) => i > firstSecret && x.includes("secrets."));
      for (const [x, i] of installs) expect(i, stepName(x)).toBeLessThan(nextSecret);
      // The demo account's password goes into GITHUB_ENV (every later step) only after every install.
      const env = demoSteps.findIndex((x) => code(x).includes("GITHUB_ENV") && code(x).includes("DEMO_ACCOUNT_PASSWORD"));
      for (const [x, i] of installs) expect(i, stepName(x)).toBeLessThan(env);
    });

    it("installs the Vercel command line from its own lockfile: every package pinned by version and checksum", () => {
      const dir = join(process.cwd(), "tools/vercel");
      const pkg = JSON.parse(readFileSync(join(dir, "package.json"), "utf8")) as { private?: boolean; dependencies?: Record<string, string>; scripts?: unknown };
      expect(pkg.private).toBe(true);
      expect(pkg.dependencies).toEqual({ vercel: "62.7.0" });
      expect(pkg.scripts).toBeUndefined();
      const lock = JSON.parse(readFileSync(join(dir, "package-lock.json"), "utf8")) as {
        lockfileVersion: number;
        packages: Record<string, { version?: string; resolved?: string; integrity?: string; link?: boolean; dependencies?: Record<string, string> }>;
      };
      expect(lock.lockfileVersion).toBe(3);
      expect(lock.packages[""]?.dependencies).toEqual({ vercel: "62.7.0" });
      expect(lock.packages["node_modules/vercel"]?.version).toBe("62.7.0");
      const entries = Object.entries(lock.packages).filter(([k]) => k !== "");
      expect(entries.length).toBeGreaterThan(100);
      for (const [name, entry] of entries) {
        expect(entry.link, name).toBeUndefined();
        expect(entry.resolved, name).toMatch(/^https:\/\/registry\.npmjs\.org\//);
        expect(entry.integrity, name).toMatch(/^sha512-[A-Za-z0-9+/]+=*$/);
      }
      // Nothing installs the command line any other way, and the installed copy is the one later steps run.
      expect(code(demoText)).not.toMatch(/npm (install|i) (-g|--global)\b/);
      const install = code(demoSteps.find((x) => code(x).includes("--prefix tools/vercel"))!);
      expect(install).toContain('echo "$GITHUB_WORKSPACE/tools/vercel/node_modules/.bin" >> "$GITHUB_PATH"');
      // Security updates still reach the pinned tree.
      expect(readFileSync(join(process.cwd(), ".github/dependabot.yml"), "utf8")).toMatch(/package-ecosystem: npm\n\s+directory: \/tools\/vercel\n/);
    });

    it("runs the browser tests without the Vercel token in their environment", () => {
      const walk = code(demoSteps.find((x) => stepName(x).startsWith("Walk through the demo"))!);
      const line = walk.split("\n").find((l) => l.includes("npx playwright test"))!;
      expect(line).toMatch(/^\s*env -u VERCEL_TOKEN -u VERCEL_SCOPE /);
    });
  });
});
