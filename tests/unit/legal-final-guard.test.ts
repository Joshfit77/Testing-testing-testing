// @vitest-environment node
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { checkLegalFinal, OWNER_FACTS, publishedUrl } from "../../scripts/legal/check-legal-final.mjs";
import { OWNER_FACT_FIELDS } from "@/lib/legal/owner-facts";

/**
 * The release check for the legal texts members see (scripts/legal/check-legal-final.mjs). It must fail while the
 * drafts are what members get (it does today, which proves it notices them), and pass for a set of final pages. It
 * judges no wording: passing means the placeholders are gone, not that the texts are adequate.
 */
const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

const FINAL_FACTS = {
  legalEntityName: "Narrow Gate Fitness LLC",
  entityType: "limited liability company",
  stateOfFormation: "Texas",
  postalAddress: "100 Main Street, Austin, TX 78701",
  supportEmail: "support@narrowgatefitness.com",
  privacyEmail: "privacy@narrowgatefitness.com",
  legalNoticeEmail: "legal@narrowgatefitness.com",
  hostingProvider: "Vercel",
  emailProvider: "Postmark",
  markets: "United States",
};

/** A minimal repository with final-looking legal files; `over` replaces any of them. */
function fixture(over: Record<string, string> = {}): string {
  const root = mkdtempSync(join(tmpdir(), "legal-final-"));
  dirs.push(root);
  const files: Record<string, string> = {
    "src/lib/legal/owner-facts.json": JSON.stringify(FINAL_FACTS),
    "src/lib/legal/versions.ts": [
      "export const LEGAL_PAGES = {",
      '  terms: { version: "2027-01-15", sha256: "x", path: "src/app/legal/terms/page.tsx" },',
      '  privacy: { version: "2027-01-15", sha256: "y", path: "src/app/legal/privacy/page.tsx" },',
      "};",
    ].join("\n"),
    "src/app/legal/layout.tsx": "export default function L({ children }) { return <article className=\"[&_h1]:font-bold\">{children}</article>; }",
    "src/app/legal/terms/page.tsx": 'export const metadata = { title: "Terms of Service" };\nexport default function T() { return <p>Effective January 15, 2027. Items[0] are listed.</p>; }',
    "src/app/legal/privacy/page.tsx": 'export const metadata = { title: "Privacy Policy" };\nexport default function P() { return <p>Last updated January 15, 2027.</p>; }',
    "src/app/legal/notices/page.tsx": "export default function N() { return <p>Notices.</p>; }",
    ...over,
  };
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  return root;
}

describe("legal texts release check", () => {
  it("fails on this repository today, naming every placeholder members can see", () => {
    const failures = checkLegalFinal({ root: process.cwd(), env: {} });
    const terms = failures.filter((f) => f.startsWith("src/app/legal/terms/page.tsx:") && f.includes("bracketed blank"));
    // The four blanks of the in-app Terms: the date, subscriptions/refunds, acceptable use, limitation of liability.
    expect(terms.map((f) => Number(f.split(":")[1]))).toEqual([8, 19, 21, 23]);
    expect(failures.some((f) => f.startsWith("src/app/legal/privacy/page.tsx:") && f.includes("[Contact details to be added.]"))).toBe(true);
    expect(failures).toContain('src/lib/legal/versions.ts: the terms version members accept is "2026-10-26-placeholder", a placeholder version.');
    expect(failures.some((f) => /^src\/lib\/legal\/versions\.ts: the privacy version members accept is ".*placeholder"/.test(f))).toBe(true);
    expect(failures.some((f) => f.startsWith("src/app/legal/layout.tsx:") && f.includes("not legally binding"))).toBe(true);
    // The command line fails (exit 1) on the same tree.
    const run = spawnSync(process.execPath, ["scripts/legal/check-legal-final.mjs"], { encoding: "utf8", env: { ...process.env, LEGAL_TERMS_URL: "", LEGAL_PRIVACY_URL: "" } });
    expect(run.status).toBe(1);
    expect(run.stdout).toContain("Legal texts are not final");
  });

  it("names every owner fact that is missing, and only those", () => {
    const committed = JSON.parse(readFileSync("src/lib/legal/owner-facts.json", "utf8")) as Record<string, unknown>;
    const missingNow = Object.keys(OWNER_FACTS).filter((k) => typeof committed[k] !== "string" || !(committed[k] as string).trim());
    const failures = checkLegalFinal({ root: process.cwd(), env: {} });
    for (const k of missingNow) expect(failures.some((f) => f.includes(`(${k} in src/lib/legal/owner-facts.json)`)), k).toBe(true);

    const partial = fixture({ "src/lib/legal/owner-facts.json": JSON.stringify({ ...FINAL_FACTS, privacyEmail: "privacy@example.com", postalAddress: "[POSTAL ADDRESS]", markets: " " }) });
    expect(checkLegalFinal({ root: partial, env: {} }).filter((f) => f.startsWith("Owner fact missing"))).toEqual([
      "Owner fact missing: Postal address to publish (postalAddress in src/lib/legal/owner-facts.json).",
      "Owner fact missing: Privacy email (privacyEmail in src/lib/legal/owner-facts.json).",
      "Owner fact missing: Countries the service is offered in (markets in src/lib/legal/owner-facts.json).",
    ]);
  });

  it("passes for final pages, final versions, no draft banner and every owner fact supplied", () => {
    expect(checkLegalFinal({ root: fixture(), env: {} })).toEqual([]);
  });

  it("catches each kind of draft marker on its own", () => {
    const cases: [Record<string, string>, RegExp][] = [
      [{ "src/app/legal/terms/page.tsx": "<p>[To be completed by counsel.]</p>" }, /terms\/page\.tsx:1: bracketed blank/],
      [{ "src/app/legal/notices/page.tsx": "<p>Kept for\n [OWNER DECISION: how long]</p>" }, /notices\/page\.tsx:2: bracketed blank/],
      [{ "src/app/legal/privacy/page.tsx": 'export const metadata = { title: "Privacy Policy (Draft)" };' }, /privacy\/page\.tsx:1: says it is a draft/],
      [{ "src/app/legal/layout.tsx": "<div>Placeholder. This document is not\n legally binding.</div>" }, /layout\.tsx:1: the draft banner is still shown/],
      [{ "src/lib/legal/versions.ts": 'terms: { version: "2027-01-15-placeholder" }, privacy: { version: "2027-01-15" }' }, /terms version members accept is "2027-01-15-placeholder"/],
    ];
    for (const [over, expected] of cases) {
      const failures = checkLegalFinal({ root: fixture(over), env: {} });
      expect(failures.length, String(expected)).toBe(1);
      expect(failures[0]).toMatch(expected);
    }
  });

  it("skips the in-app Terms or Privacy page once its published address is set, and refuses an address that is not final", () => {
    const drafts = { "src/app/legal/terms/page.tsx": "<p>[To be completed.]</p>", "src/app/legal/privacy/page.tsx": "<p>[Contact details to be added.]</p>" };
    const published = { LEGAL_TERMS_URL: "https://legal.narrowgatefitness.com/terms", LEGAL_PRIVACY_URL: "https://legal.narrowgatefitness.com/privacy" };
    expect(checkLegalFinal({ root: fixture(drafts), env: published })).toEqual([]);
    // Only the documents with an address are skipped; the placeholder version still fails whatever the address.
    const onlyTerms = checkLegalFinal({ root: fixture(drafts), env: { LEGAL_TERMS_URL: published.LEGAL_TERMS_URL } });
    expect(onlyTerms).toEqual(['src/app/legal/privacy/page.tsx:1: bracketed blank "[Contact details to be added.]".']);
    for (const bad of ["http://legal.narrowgatefitness.com/terms", "https://example.com/terms", "https://localhost/terms", "https://10.0.0.1/terms", "not a url"]) {
      const failures = checkLegalFinal({ root: fixture(drafts), env: { LEGAL_TERMS_URL: bad } });
      expect(failures, bad).toContain("LEGAL_TERMS_URL is set, but not to an https address on a real host.");
      expect(failures.some((f) => f.startsWith("src/app/legal/terms/page.tsx:")), bad).toBe(true);
    }
    expect(publishedUrl("  ")).toEqual({ set: false, url: null });
  });

  it("checks the same owner facts as the app's owner-facts module", () => {
    expect(Object.keys(OWNER_FACTS)).toEqual(Object.keys(OWNER_FACT_FIELDS));
    for (const [k, spec] of Object.entries(OWNER_FACT_FIELDS)) {
      expect(OWNER_FACTS[k]!.label, k).toBe(spec.label);
      expect(OWNER_FACTS[k]!.email, k).toBe(spec.kind === "email");
    }
  });

  it("is a release check: the production deploy runs it, staging and everyday CI do not", () => {
    const { scripts } = JSON.parse(readFileSync("package.json", "utf8")) as { scripts: Record<string, string> };
    expect(scripts["check:legal-final"]).toBe("node scripts/legal/check-legal-final.mjs");
    const deploy = readFileSync(".github/workflows/deploy-web.yml", "utf8");
    const step = deploy.slice(deploy.indexOf("- name: Legal texts are final (production only)"), deploy.indexOf("- name: Install dependencies (no install scripts)"));
    expect(step.length).toBeGreaterThan(0);
    expect(step).toContain("TARGET: ${{ inputs.target }}");
    expect(step).toContain("LEGAL_TERMS_URL: ${{ vars.LEGAL_TERMS_URL }}");
    expect(step).toContain("LEGAL_PRIVACY_URL: ${{ vars.LEGAL_PRIVACY_URL }}");
    expect(step).toMatch(/if \[ "\$TARGET" = "production" \]; then\n\s+node scripts\/legal\/check-legal-final\.mjs\n/);
    // It sits in the check job, before anything is installed or deployed.
    expect(deploy.indexOf("- name: Legal texts are final (production only)")).toBeLessThan(deploy.indexOf("\n  deploy:\n"));
    expect(readFileSync(".github/workflows/ci.yml", "utf8")).not.toContain("check-legal-final");
  });
});
