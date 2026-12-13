/**
 * Prayer journal (SPEC §12). Entries are private: owner-only RLS, never shown to administrators, and
 * NOT shared with the AI coach unless the user ticks "Share with AI Coach" on that entry (off by default).
 */

export const JOURNAL_KINDS = ["daily", "request", "intercession", "praise", "confession", "reflection"] as const;
export type JournalKind = (typeof JOURNAL_KINDS)[number];

export const JOURNAL_KIND_LABELS: Record<JournalKind, string> = {
  daily: "Daily prayer",
  request: "Prayer request",
  intercession: "For others",
  praise: "Praise / thanksgiving",
  confession: "Confession",
  reflection: "Reflection",
};

/** Kinds that can be marked answered. */
export const ANSWERABLE_KINDS: readonly JournalKind[] = ["request", "intercession"];
export const isAnswerable = (k: string | null | undefined) => (ANSWERABLE_KINDS as readonly string[]).includes(k ?? "");

export const JOURNAL_FILTERS = ["all", "daily", "request", "intercession", "open", "answered", "praise", "confession", "reflection", "shared", "archived"] as const;
export type JournalFilter = (typeof JOURNAL_FILTERS)[number];

export const JOURNAL_FILTER_LABELS: Record<JournalFilter, string> = {
  all: "All",
  daily: "Daily",
  request: "Requests",
  intercession: "For others",
  open: "Still praying",
  answered: "Answered",
  praise: "Praise",
  confession: "Confession",
  reflection: "Reflections",
  shared: "Shared with coach",
  archived: "Archived",
};

export function parseJournalFilter(v: string | undefined): JournalFilter {
  return v && (JOURNAL_FILTERS as readonly string[]).includes(v) ? (v as JournalFilter) : "all";
}

/**
 * Prayer-journal search words never go in the page address (browser history and the host's request logs keep it). The
 * search form posts to searchJournalAction, which keeps them here for this member and this page only, for a short time.
 */
export const JOURNAL_SEARCH_COOKIE = "ngf_journal_search";
export const JOURNAL_SEARCH_MAX_AGE_SECONDS = 10 * 60;
const JOURNAL_SEARCH_MAX = 80;

/** The cookie's value: the member's id with the words, so a search is never shown to someone else on the device. */
export function journalSearchCookieValue(userId: string, q: string): string {
  return JSON.stringify({ u: userId, q: q.slice(0, JOURNAL_SEARCH_MAX) });
}

/** The words saved for this member, or "" (no cookie, unreadable, or saved by someone else). */
export function readJournalSearch(raw: string | undefined, userId: string): string {
  if (!raw) return "";
  try {
    const v = JSON.parse(raw) as { u?: unknown; q?: unknown };
    return v && v.u === userId && typeof v.q === "string" ? v.q.slice(0, JOURNAL_SEARCH_MAX) : "";
  } catch {
    return "";
  }
}

/**
 * Turn free text into a safe PostgREST `ilike` pattern: strips characters that have meaning in the
 * filter syntax (`,()%*\`) and caps the length. Returns null for an empty search.
 */
export function journalSearchPattern(q: string | undefined): string | null {
  const clean = (q ?? "").replace(/[,()%*\\_:"']/g, " ").replace(/\s+/g, " ").trim().slice(0, 80);
  return clean ? `%${clean}%` : null;
}

export interface JournalRowForCoach {
  entry_date: string;
  kind: string | null;
  title: string | null;
  scripture_ref: string | null;
  body: string;
  answered_on: string | null;
  share_with_coach: boolean | null;
}

export interface SharedJournalEntry {
  date: string;
  kind: JournalKind;
  title: string | null;
  scriptureRef: string | null;
  excerpt: string;
  answeredOn: string | null;
}

/**
 * Whether any prayer-journal entry may reach the AI Coach at all: the separate journal permission (migration 080), the
 * general AI consent must both be on. Even then only entries marked "Share with AI Coach" are read
 * (journalEntriesForCoach). Missing or null values mean no.
 */
export function journalSharingAllowed(p: { ai_data_consent_at?: string | null; journal_ai_consent_at?: string | null } | null | undefined): boolean {
  return Boolean(p?.ai_data_consent_at && p.journal_ai_consent_at);
}

/** Shown when an entry is marked for the AI Coach without the separate journal permission (migration 080). */
export const JOURNAL_SHARE_NEEDS_CONSENT =
  "Sharing journal entries with the AI Coach is off. Turn on \"Share prayer journal entries with the AI Coach\" in Profile first.";

/** Most entries the coach ever sees, and how much of each. */
export const COACH_JOURNAL_LIMIT = 5;
export const COACH_JOURNAL_EXCERPT = 400;

/**
 * The only path from journal rows to the AI coach. Anything not explicitly shared (`share_with_coach`
 * strictly true) is dropped, so entries are excluded by default.
 */
export function journalEntriesForCoach(rows: readonly JournalRowForCoach[] | null | undefined): SharedJournalEntry[] {
  return (rows ?? [])
    .filter((r) => r.share_with_coach === true)
    .slice(0, COACH_JOURNAL_LIMIT)
    .map((r) => {
      const body = r.body.replace(/\s+/g, " ").trim();
      return {
        date: r.entry_date,
        kind: (JOURNAL_KINDS as readonly string[]).includes(r.kind ?? "") ? (r.kind as JournalKind) : "reflection",
        title: r.title,
        scriptureRef: r.scripture_ref,
        excerpt: body.length > COACH_JOURNAL_EXCERPT ? `${body.slice(0, COACH_JOURNAL_EXCERPT - 1)}…` : body,
        answeredOn: r.answered_on,
      };
    });
}
