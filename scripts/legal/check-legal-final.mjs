#!/usr/bin/env node
// Release check: are the legal texts members see final? It fails (exit 1) while any of these is true:
//   - an owner fact in src/lib/legal/owner-facts.json is still missing (entity, address, contact emails, providers,
//     markets);
//   - the Terms or Privacy version members accept (src/lib/legal/versions.ts) is still a placeholder version;
//   - an in-app legal page (src/app/legal/**/page.tsx) still has a bracketed blank such as "[To be completed.]" or says
//     it is a draft; the Terms and Privacy pages are exempt when LEGAL_TERMS_URL / LEGAL_PRIVACY_URL point to the
//     published documents (an https address on a real host), because the in-app page then redirects there;
//   - the legal layout still shows the "not legally binding" draft banner;
//   - LEGAL_TERMS_URL or LEGAL_PRIVACY_URL is set but is not an https address on a real host.
//
//   node scripts/legal/check-legal-final.mjs          (or: npm run check:legal-final)
//
// It reads files and two settings only; it changes nothing and contacts nothing. Passing it means the placeholders are
// gone, not that the texts are adequate: whether they are is for counsel, and nothing here is legal advice or a
// statement of compliance with any law or store rule. It is not part of the everyday checks (the drafts are expected
// to fail it until counsel has finished); the production deploy runs it (.github/workflows/deploy-web.yml).
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { pathToFileURL } from "node:url";

/** Owner facts, as in src/lib/legal/owner-facts.ts (tests/unit/legal-final-guard.test.ts keeps the two lists equal). */
export const OWNER_FACTS = {
  legalEntityName: { label: "Legal entity name", email: false },
  entityType: { label: "Entity type (for example LLC)", email: false },
  stateOfFormation: { label: "State of formation", email: false },
  postalAddress: { label: "Postal address to publish", email: false },
  supportEmail: { label: "Support email", email: true },
  privacyEmail: { label: "Privacy email", email: true },
  legalNoticeEmail: { label: "Legal-notice email", email: true },
  hostingProvider: { label: "Web hosting provider", email: false },
  emailProvider: { label: "Email delivery provider", email: false },
  markets: { label: "Countries the service is offered in", email: false },
};

const EMAIL = /^[^\s@<>()[\]",;:]+@[^\s@<>()[\]",;:]+\.[A-Za-z]{2,}$/;
const RESERVED_HOST = /(^|\.)(example\.(com|org|net)|example|test|invalid|localhost)$/i;
const URL_SETTING = { terms: "LEGAL_TERMS_URL", privacy: "LEGAL_PRIVACY_URL" };
const PAGE = { terms: "src/app/legal/terms/page.tsx", privacy: "src/app/legal/privacy/page.tsx" };
/** A bracketed blank in page text: letters inside square brackets, with at least one space (not code such as a[i]). */
const BLANK = /\[[A-Za-z][^\][{}<>=()`]*\s[^\][{}<>=()`]*\]/g;
const DRAFT_WORDING = /\(Draft\)|Draft last updated|DRAFT FOR COUNSEL|not\s+in\s+force|requires\s+legal\s+review|not\s+legally\s+binding/g;

function ownerFactMissing(spec, value) {
  if (typeof value !== "string") return true;
  const v = value.trim();
  if (!v || /^\[.*\]$/.test(v)) return true;
  return spec.email && (!EMAIL.test(v) || RESERVED_HOST.test(v.split("@")[1]));
}

/** An https address on a real host, or null; `set` says whether the setting had any value at all. */
export function publishedUrl(value) {
  const v = (value ?? "").trim();
  if (!v) return { set: false, url: null };
  try {
    const u = new URL(v);
    const ok = u.protocol === "https:" && u.hostname && !u.username && !u.password && !RESERVED_HOST.test(u.hostname) && !/^[\d.]+$|:/.test(u.hostname);
    return { set: true, url: ok ? u.toString() : null };
  } catch {
    return { set: true, url: null };
  }
}

function lineOf(text, index) {
  return text.slice(0, index).split("\n").length;
}

function legalPages(root) {
  const dir = join(root, "src/app/legal");
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { recursive: true, encoding: "utf8" })
    .filter((f) => f.endsWith("page.tsx"))
    .map((f) => relative(root, join(dir, f)).split("\\").join("/"))
    .sort();
}

/** Every reason the legal texts are not final yet, as plain sentences. Empty when the check passes. */
export function checkLegalFinal({ root = process.cwd(), env = process.env } = {}) {
  const failures = [];

  let facts = {};
  try {
    facts = JSON.parse(readFileSync(join(root, "src/lib/legal/owner-facts.json"), "utf8"));
  } catch {
    failures.push("src/lib/legal/owner-facts.json is missing or is not valid JSON.");
  }
  for (const [key, spec] of Object.entries(OWNER_FACTS)) {
    if (ownerFactMissing(spec, facts?.[key])) failures.push(`Owner fact missing: ${spec.label} (${key} in src/lib/legal/owner-facts.json).`);
  }

  const versions = readFileSync(join(root, "src/lib/legal/versions.ts"), "utf8");
  for (const doc of ["terms", "privacy"]) {
    const version = versions.match(new RegExp(`\\b${doc}: \\{ version: "([^"]*)"`))?.[1];
    if (version === undefined) failures.push(`src/lib/legal/versions.ts: no ${doc} version found.`);
    else if (/placeholder|draft/i.test(version)) failures.push(`src/lib/legal/versions.ts: the ${doc} version members accept is "${version}", a placeholder version.`);
  }

  const published = {};
  for (const doc of ["terms", "privacy"]) {
    const { set, url } = publishedUrl(env[URL_SETTING[doc]]);
    published[doc] = url;
    if (set && !url) failures.push(`${URL_SETTING[doc]} is set, but not to an https address on a real host.`);
  }

  for (const page of legalPages(root)) {
    const doc = Object.keys(PAGE).find((d) => PAGE[d] === page);
    if (doc && published[doc]) continue;
    const text = readFileSync(join(root, page), "utf8");
    for (const m of text.matchAll(BLANK)) failures.push(`${page}:${lineOf(text, m.index)}: bracketed blank ${JSON.stringify(m[0].replace(/\s+/g, " ").slice(0, 90))}.`);
    for (const m of text.matchAll(DRAFT_WORDING)) failures.push(`${page}:${lineOf(text, m.index)}: says it is a draft ("${m[0].replace(/\s+/g, " ")}").`);
  }

  const layoutPath = "src/app/legal/layout.tsx";
  if (existsSync(join(root, layoutPath))) {
    const layout = readFileSync(join(root, layoutPath), "utf8");
    for (const m of layout.matchAll(DRAFT_WORDING)) failures.push(`${layoutPath}:${lineOf(layout, m.index)}: the draft banner is still shown ("${m[0].replace(/\s+/g, " ")}").`);
  }
  return failures;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const failures = checkLegalFinal();
  if (failures.length) {
    console.log(`Legal texts are not final: ${failures.length} item(s).`);
    for (const f of failures) console.log(`  FAIL  ${f}`);
    console.log("Counsel finishes the texts and the owner supplies the facts; see docs/LEGAL_REQUIREMENTS.md. This check does not judge the texts.");
    process.exit(1);
  }
  console.log("Legal texts: no placeholders, draft wording or missing owner facts found. This is not a legal review.");
}
