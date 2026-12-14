/**
 * Where the final, published legal documents live, once counsel has approved them and the owner has published them:
 * `LEGAL_TERMS_URL` and `LEGAL_PRIVACY_URL`. While they are unset the app shows its in-app drafts (marked as drafts), as
 * the paywall links already do (`src/server/services/store-billing.ts`).
 *
 * When one is set to an https address, `/legal/terms` or `/legal/privacy` redirects there (next.config.ts), so every
 * link to the in-app page, including the sign-up links, reaches the published document. Redirects are worked out when
 * the site is built, so a changed address takes effect with the next deploy. Setting an address is the owner's
 * decision after legal review; it does not by itself publish anything or change the version members accept.
 */
export type LegalDocumentPage = "terms" | "privacy";

export const LEGAL_URL_SETTING: Record<LegalDocumentPage, "LEGAL_TERMS_URL" | "LEGAL_PRIVACY_URL"> = {
  terms: "LEGAL_TERMS_URL",
  privacy: "LEGAL_PRIVACY_URL",
};

export const LEGAL_PAGE_PATH: Record<LegalDocumentPage, string> = { terms: "/legal/terms", privacy: "/legal/privacy" };

type Env = Record<string, string | undefined>;

/** The configured address of a final document, or null when unset or not an absolute https address. */
export function finalLegalUrl(doc: LegalDocumentPage, env: Env = process.env): string | null {
  const value = (env[LEGAL_URL_SETTING[doc]] ?? "").trim();
  if (!value) return null;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || !url.hostname || url.username || url.password) return null;
  return url.toString();
}

/**
 * next.config.ts redirects: each in-app draft page to its published document, for the documents that have one. An
 * address whose path is the in-app page itself (the final text was published in the app, on this or another host
 * name of the same site) gets no redirect, since it could only loop back.
 */
export function legalRedirects(env: Env = process.env): { source: string; destination: string; permanent: false }[] {
  return (Object.keys(LEGAL_PAGE_PATH) as LegalDocumentPage[]).flatMap((doc) => {
    const destination = finalLegalUrl(doc, env);
    if (!destination || new URL(destination).pathname.replace(/\/+$/, "") === LEGAL_PAGE_PATH[doc]) return [];
    return [{ source: LEGAL_PAGE_PATH[doc], destination, permanent: false as const }];
  });
}
