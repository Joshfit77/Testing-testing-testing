// @vitest-environment node
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import config from "../../next.config";
import { finalLegalUrl, legalRedirects } from "@/lib/legal/final-urls";
import {
  missingOwnerFacts,
  OWNER_FACT_FIELDS,
  ownerFactText,
  PRIVACY_CONTACT_PLACEHOLDER,
  privacyContactFacts,
  readOwnerFacts,
  type OwnerFacts,
} from "@/lib/legal/owner-facts";
import { LEGAL_PAGES } from "@/lib/legal/versions";

/**
 * Owner facts for the legal texts (src/lib/legal/owner-facts.json) and the redirect to the published documents
 * (src/lib/legal/final-urls.ts). Neither may change what a member sees until the owner supplies a value: a missing
 * fact shows the bracketed blank the drafts already show, and with no address set nothing redirects.
 */
const NONE = readOwnerFacts({});
const FULL: OwnerFacts = {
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

describe("owner facts", () => {
  it("treats a missing, blank, bracketed or reserved-domain value as not supplied, and never invents one", () => {
    const facts = readOwnerFacts({ ...FULL, legalEntityName: "  ", postalAddress: "[POSTAL ADDRESS]", supportEmail: "help@example.com", privacyEmail: "not-an-email", markets: 42 });
    expect(facts.legalEntityName).toBeNull();
    expect(facts.postalAddress).toBeNull();
    expect(facts.supportEmail).toBeNull();
    expect(facts.privacyEmail).toBeNull();
    expect(facts.markets).toBeNull();
    expect(facts.hostingProvider).toBe("Vercel");
    expect(missingOwnerFacts(facts)).toEqual(["Legal entity name", "Postal address to publish", "Support email", "Privacy email", "Countries the service is offered in"]);
    expect(missingOwnerFacts(readOwnerFacts(FULL))).toEqual([]);
    expect(missingOwnerFacts(NONE)).toEqual(Object.values(OWNER_FACT_FIELDS).map((f) => f.label));
  });

  it("shows the drafts' own bracketed blank for a fact that is missing", () => {
    expect(ownerFactText("legalEntityName", NONE)).toBe("[LEGAL ENTITY NAME]");
    expect(ownerFactText("legalEntityName", readOwnerFacts(FULL))).toBe("Narrow Gate Fitness LLC");
    // The blanks are the ones the Terms draft already uses, so a draft filled from these facts reads the same until then.
    const termsDraft = readFileSync("docs/legal/TERMS_OF_SERVICE_DRAFT.md", "utf8");
    for (const key of ["legalEntityName", "entityType", "stateOfFormation", "postalAddress", "legalNoticeEmail"] as const) expect(termsDraft, key).toContain(OWNER_FACT_FIELDS[key].placeholder);
  });

  it("leaves the in-app Privacy Policy exactly as it is until the owner supplies the contact facts", () => {
    const page = readFileSync(LEGAL_PAGES.privacy.path, "utf8");
    expect(privacyContactFacts(NONE)).toBe(PRIVACY_CONTACT_PLACEHOLDER);
    expect(page).toContain(`<p>${PRIVACY_CONTACT_PLACEHOLDER}</p>`);
    expect(privacyContactFacts(readOwnerFacts({ ...FULL, postalAddress: null }))).toBe(PRIVACY_CONTACT_PLACEHOLDER);
    expect(privacyContactFacts(readOwnerFacts(FULL))).toBe("Narrow Gate Fitness LLC, 100 Main Street, Austin, TX 78701. Privacy questions and requests: privacy@narrowgatefitness.com.");
    // The accepted texts are unchanged: their recorded fingerprints still match (a changed text needs a new version).
    for (const doc of ["terms", "privacy"] as const) expect(createHash("sha256").update(readFileSync(LEGAL_PAGES[doc].path)).digest("hex"), doc).toBe(LEGAL_PAGES[doc].sha256);
  });

  it("the committed file holds only real values or null, in the expected fields", () => {
    const committed = JSON.parse(readFileSync("src/lib/legal/owner-facts.json", "utf8")) as Record<string, unknown>;
    expect(Object.keys(committed)).toEqual(Object.keys(OWNER_FACT_FIELDS));
    const read = readOwnerFacts(committed);
    for (const [k, v] of Object.entries(committed)) expect(v === null || read[k as keyof OwnerFacts] !== null, k).toBe(true);
  });
});

describe("redirect to the published legal documents", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("redirects nothing while no address is set", () => {
    expect(legalRedirects({})).toEqual([]);
    expect(finalLegalUrl("terms", {})).toBeNull();
  });

  it("redirects each in-app page to its https address, and ignores an address it cannot safely use", () => {
    expect(legalRedirects({ LEGAL_TERMS_URL: "https://narrowgatefitness.com/legal-terms", LEGAL_PRIVACY_URL: " https://narrowgatefitness.com/privacy-policy " })).toEqual([
      { source: "/legal/terms", destination: "https://narrowgatefitness.com/legal-terms", permanent: false },
      { source: "/legal/privacy", destination: "https://narrowgatefitness.com/privacy-policy", permanent: false },
    ]);
    for (const bad of ["http://narrowgatefitness.com/terms", "javascript:alert(1)", "/terms", "https://user:pw@narrowgatefitness.com/terms"]) expect(legalRedirects({ LEGAL_TERMS_URL: bad }), bad).toEqual([]);
    // The final text published in the app itself: redirecting /legal/terms there would loop.
    expect(legalRedirects({ LEGAL_TERMS_URL: "https://www.narrowgatefitness.com/legal/terms/" })).toEqual([]);
  });

  it("is part of the site's redirects when the address is set at build time", async () => {
    vi.stubEnv("LEGAL_TERMS_URL", "");
    vi.stubEnv("LEGAL_PRIVACY_URL", "");
    const without = await config("phase-production-server").redirects!();
    expect(without.map((r) => r.source)).toEqual(["/train/3d"]);
    vi.stubEnv("LEGAL_PRIVACY_URL", "https://narrowgatefitness.com/privacy-policy");
    const withPrivacy = await config("phase-production-server").redirects!();
    expect(withPrivacy).toContainEqual({ source: "/legal/privacy", destination: "https://narrowgatefitness.com/privacy-policy", permanent: false });
    expect(withPrivacy.map((r) => r.source)).not.toContain("/legal/terms");
  });
});
