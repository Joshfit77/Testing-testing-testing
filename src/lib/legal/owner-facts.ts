import raw from "./owner-facts.json";

/**
 * Business facts only the owner can supply for the legal texts: who operates the service, where to write to them and
 * which providers hold member data. They live in one file, `src/lib/legal/owner-facts.json`, so the answers drop in
 * once, without hunting through the drafts. Every value is `null` until the owner supplies it. Nothing here is
 * invented, and nothing here is legal text: the wording that uses these facts is counsel's.
 *
 * The in-app legal pages do not read this file yet. Wiring a page to it changes the text members accept, so it is done
 * together with a new version in `src/lib/legal/versions.ts`, once the owner has supplied the values. Until then the
 * pages keep their bracketed blanks, and `scripts/legal/check-legal-final.mjs` (the release check for final legal
 * texts) reports every fact that is still missing.
 */
export const OWNER_FACT_FIELDS = {
  legalEntityName: { label: "Legal entity name", placeholder: "[LEGAL ENTITY NAME]", kind: "text" },
  entityType: { label: "Entity type (for example LLC)", placeholder: "[ENTITY TYPE]", kind: "text" },
  stateOfFormation: { label: "State of formation", placeholder: "[STATE OF FORMATION]", kind: "text" },
  postalAddress: { label: "Postal address to publish", placeholder: "[POSTAL ADDRESS]", kind: "text" },
  supportEmail: { label: "Support email", placeholder: "[SUPPORT EMAIL]", kind: "email" },
  privacyEmail: { label: "Privacy email", placeholder: "[PRIVACY EMAIL]", kind: "email" },
  legalNoticeEmail: { label: "Legal-notice email", placeholder: "[LEGAL NOTICE EMAIL]", kind: "email" },
  hostingProvider: { label: "Web hosting provider", placeholder: "[HOSTING PROVIDER]", kind: "text" },
  emailProvider: { label: "Email delivery provider", placeholder: "[EMAIL DELIVERY PROVIDER]", kind: "text" },
  markets: { label: "Countries the service is offered in", placeholder: "[MARKETS]", kind: "text" },
} as const satisfies Record<string, { label: string; placeholder: string; kind: "text" | "email" }>;

export type OwnerFactKey = keyof typeof OWNER_FACT_FIELDS;
export type OwnerFacts = Record<OwnerFactKey, string | null>;

const EMAIL = /^[^\s@<>()[\]",;:]+@[^\s@<>()[\]",;:]+\.[A-Za-z]{2,}$/;
/** Reserved example and test domains (RFC 2606, RFC 6761): never a real contact address. */
const RESERVED_HOST = /(^|\.)(example\.(com|org|net)|example|test|invalid|localhost)$/i;

/** A supplied value, trimmed; `null` when it is missing, blank, still a bracketed blank, or not a usable address. */
function factValue(key: OwnerFactKey, value: unknown): string | null {
  if (typeof value !== "string") return null;
  const v = value.trim();
  if (!v || /^\[.*\]$/.test(v)) return null;
  if (OWNER_FACT_FIELDS[key].kind === "email" && (!EMAIL.test(v) || RESERVED_HOST.test(v.split("@")[1]!))) return null;
  return v;
}

/** Reads owner facts from a parsed `owner-facts.json` (or another object in the same shape, for tests). */
export function readOwnerFacts(source: unknown = raw): OwnerFacts {
  const obj = source && typeof source === "object" ? (source as Record<string, unknown>) : {};
  return Object.fromEntries((Object.keys(OWNER_FACT_FIELDS) as OwnerFactKey[]).map((k) => [k, factValue(k, obj[k])])) as OwnerFacts;
}

/** The labels of the facts still missing, in a fixed order. Empty once the owner has supplied every one. */
export function missingOwnerFacts(facts: OwnerFacts = readOwnerFacts()): string[] {
  return (Object.keys(OWNER_FACT_FIELDS) as OwnerFactKey[]).filter((k) => !facts[k]).map((k) => OWNER_FACT_FIELDS[k].label);
}

/** The owner's value, or the bracketed blank the drafts already show, so a missing fact is never filled with a guess. */
export function ownerFactText(key: OwnerFactKey, facts: OwnerFacts = readOwnerFacts()): string {
  return facts[key] ?? OWNER_FACT_FIELDS[key].placeholder;
}

/** The blank the in-app Privacy Policy shows under "Contact" today (`src/app/legal/privacy/page.tsx`). */
export const PRIVACY_CONTACT_PLACEHOLDER = "[Contact details to be added.]";

/**
 * The facts for the Privacy Policy's contact section: who to write to and where. While any of them is missing it is the
 * page's existing blank, word for word, so wiring the page to this changes nothing a member sees until the owner has
 * supplied all three. The sentence around the facts is for counsel to approve before the page uses it.
 */
export function privacyContactFacts(facts: OwnerFacts = readOwnerFacts()): string {
  const { legalEntityName, privacyEmail, postalAddress } = facts;
  if (!legalEntityName || !privacyEmail || !postalAddress) return PRIVACY_CONTACT_PLACEHOLDER;
  return `${legalEntityName}, ${postalAddress}. Privacy questions and requests: ${privacyEmail}.`;
}
