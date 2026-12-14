/**
 * How a qualified reviewer's approval is tied to the exact text or rule they approved.
 *
 * Every reviewed item carries a fingerprint (SHA-256) of its current text or code. An approval records the fingerprint
 * the reviewer saw. When the item changes, its fingerprint changes, the approval no longer matches and the item needs
 * review again: an approval can never silently carry over to wording or a threshold nobody reviewed.
 *
 * Used by the theology review manifest (src/lib/biblical-ai/review-manifest.ts, docs/biblical-ai/REVIEW-MANIFEST.json)
 * and the fitness, nutrition and safety review registry (src/lib/coach/review-registry.ts). Unit tests hold both to it.
 * Approvals name the reviewer's role and where the signed review is kept, never the reviewer's personal details.
 */

export type ReviewStatus = "pending-review" | "approved" | "needs-re-review";

export interface Approval {
  /** The day the reviewer signed off, YYYY-MM-DD. */
  date: string;
  /** The reviewer's qualification, e.g. "registered dietitian" (no name or contact details). */
  reviewerRole: string;
  /** Where the signed review is kept, e.g. "docs/biblical-ai/PRODUCT_DECISIONS.md, G-13 review". */
  record: string;
  /** The fingerprint of the text or rule the reviewer approved. */
  fingerprint: string;
}

/** What an item's status is, given its current fingerprint and its recorded approval. */
export function statusFor(currentFingerprint: string, approval: Approval | null | undefined): ReviewStatus {
  if (!approval) return "pending-review";
  return approval.fingerprint === currentFingerprint ? "approved" : "needs-re-review";
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const FINGERPRINT = /^[0-9a-f]{64}$/;
/** Personal details an approval must not hold (the repository is public): an email address or a titled name. */
const PERSONAL = /@|\b(?:Mr|Mrs|Ms|Dr|Rev|Pastor|Prof)\.?\s+[A-Z]/;

/**
 * Everything wrong with one recorded item: the code changed without the record being updated, the recorded status
 * doesn't follow from the approval, or the approval is malformed or names a person. Empty when the record is sound.
 */
export function recordProblems(
  id: string,
  recorded: { fingerprint: string; status: ReviewStatus; approval: Approval | null },
  liveFingerprint: string,
): string[] {
  const problems: string[] = [];
  if (recorded.fingerprint !== liveFingerprint) {
    problems.push(
      `${id}: the reviewed text or rule changed (recorded ${recorded.fingerprint.slice(0, 12)}, now ${liveFingerprint.slice(0, 12)}). Record the new fingerprint` +
        (recorded.approval ? ` and set its status to "needs-re-review" until a qualified reviewer approves the new version.` : "."),
    );
  }
  const expected = statusFor(recorded.fingerprint, recorded.approval);
  if (recorded.status !== expected) problems.push(`${id}: status is "${recorded.status}" but its approval makes it "${expected}".`);
  const a = recorded.approval;
  if (a) {
    if (!DATE.test(a.date)) problems.push(`${id}: approval date "${a.date}" is not YYYY-MM-DD.`);
    if (!FINGERPRINT.test(a.fingerprint)) problems.push(`${id}: approval fingerprint is not a SHA-256.`);
    if (!a.reviewerRole.trim() || !a.record.trim()) problems.push(`${id}: an approval needs the reviewer's role and where the signed review is kept.`);
    if (PERSONAL.test(a.reviewerRole) || PERSONAL.test(a.record)) problems.push(`${id}: an approval must not name the reviewer or hold contact details (the repository is public).`);
  }
  return problems;
}
