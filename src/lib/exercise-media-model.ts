/**
 * Exercise demonstration media: one place that decides what an exercise page shows, in what order, and how each piece
 * is labelled (docs/animation/EXERCISE_MEDIA_ARCHITECTURE.md).
 *
 * An exercise can have three kinds of demonstration:
 *
 *   1. Media rows in the database (`exercise_media`): filmed video, renders, illustrations or another creator's video.
 *      Each carries its licence, its version and whether a qualified person has reviewed it (migration 106).
 *   2. A pre-rendered clip shipped with the app (src/lib/exercise-demos.ts), shown once the owner approves it.
 *   3. The built-in 2D athlete (src/lib/exercise-motion), drawn in the browser. Always there.
 *
 * The rule is a fallback chain: a published, in-licence primary video leads; otherwise the approved render; otherwise
 * the 2D animation; otherwise still pose frames; otherwise the written steps alone. Whatever leads, the next link in
 * the chain is what plays if it fails. Exercises are found by their id and slug, which never change, so adding a
 * filmed video later is a new row in one table and nothing else moves.
 *
 * Nothing here marks anything as reviewed. "Reviewed" is read from what a person recorded: the reviewer's name, their
 * credential and the date. Missing any of the three, the media is labelled "not yet reviewed".
 */
import professionalReviews from "@/data/exercise-professional-reviews.json";
import { exerciseMediaPublicUrl } from "./exercise-media";
import type { DemoReadiness } from "./exercise-demo-readiness";
import { videoEmbedUrl } from "./media";

export const MEDIA_SOURCES = ["filmed", "rendered", "illustration", "external"] as const;
export type MediaSource = (typeof MEDIA_SOURCES)[number];
export const MEDIA_ANGLES = ["side", "front", "rear", "three_quarter", "overhead"] as const;
export type MediaAngle = (typeof MEDIA_ANGLES)[number];
export const MEDIA_REVIEW_STATUSES = ["unreviewed", "in_review", "reviewed"] as const;
export type MediaReviewStatus = (typeof MEDIA_REVIEW_STATUSES)[number];
export const MEDIA_PLACEMENTS = ["primary", "supplement"] as const;
export type MediaPlacement = (typeof MEDIA_PLACEMENTS)[number];

export const MEDIA_SOURCE_LABELS: Record<MediaSource, string> = {
  filmed: "Filmed",
  rendered: "Computer render",
  illustration: "Illustration",
  external: "Another creator's video",
};
export const MEDIA_ANGLE_LABELS: Record<MediaAngle, string> = {
  side: "Side",
  front: "Front",
  rear: "Rear",
  three_quarter: "Three-quarter",
  overhead: "Overhead",
};

export interface MediaReview {
  status: MediaReviewStatus;
  by: string | null;
  credential: string | null;
  /** ISO timestamp. */
  at: string | null;
}

export interface ExerciseMediaItem {
  id: string;
  mediaType: "image" | "video";
  /** Null on rows from before migration 106 that nobody has classified. */
  source: MediaSource | null;
  angle: MediaAngle | null;
  /**
   * Resolved. A row without a placement follows a rule: a video leads and an image sits beside it, except that an
   * unreviewed video from another creator sits beside our own demonstration instead of replacing it.
   */
  placement: MediaPlacement;
  version: number;
  supersedesId: string | null;
  published: boolean;
  retiredAt: string | null;
  url: string;
  /** A YouTube or Vimeo embed address, when the URL is one of theirs. */
  embedUrl: string | null;
  /** Stored in our own bucket (as opposed to linked from elsewhere). */
  hosted: boolean;
  posterUrl: string | null;
  captionsUrl: string | null;
  durationMs: number | null;
  width: number | null;
  height: number | null;
  license: string;
  licenseUrl: string | null;
  rightsHolder: string | null;
  /** Last day the licence allows use (YYYY-MM-DD). */
  licenseExpiresOn: string | null;
  attribution: string | null;
  altText: string;
  review: MediaReview;
}

const oneOf = <T extends string>(list: readonly T[], v: unknown): T | null => (typeof v === "string" && (list as readonly string[]).includes(v) ? (v as T) : null);
const text = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);
const positive = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : null);
const httpsUrl = (v: unknown): string | null => {
  const s = text(v);
  return s && /^https:\/\//.test(s) ? s : null;
};
const isoDate = (v: unknown): string | null => {
  const s = text(v);
  return s && /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : null;
};

/**
 * A database row as the page uses it. Reads rows from before migration 106 as well (the new columns are simply
 * absent), so the app works whichever order the code and the migration arrive in. Returns null for a row with nowhere
 * to load the media from.
 */
export function mediaFromRow(row: Record<string, unknown>, supabaseUrl: string): ExerciseMediaItem | null {
  const storagePath = text(row.storage_path);
  const external = httpsUrl(row.external_url);
  const url = external ?? (storagePath ? exerciseMediaPublicUrl(supabaseUrl, storagePath) : null);
  if (!url || typeof row.id !== "string") return null;
  const mediaType = row.media_type === "video" ? "video" : "image";
  const embedUrl = mediaType === "video" ? videoEmbedUrl(url) : null;
  const stored = (p: unknown) => {
    const s = text(p);
    return s ? exerciseMediaPublicUrl(supabaseUrl, s) : null;
  };
  const status = oneOf(MEDIA_REVIEW_STATUSES, row.review_status) ?? "unreviewed";
  const review: MediaReview = { status, by: text(row.reviewed_by), credential: text(row.reviewer_credential), at: text(row.reviewed_at) };
  // What the admin stated is kept (our own filmed video can be hosted on Vimeo). A YouTube or Vimeo address nobody
  // classified is taken to be another creator's video.
  const source = oneOf(MEDIA_SOURCES, row.source) ?? (embedUrl ? "external" : null);
  // Where it goes when the row does not say: a video leads and an image sits beside, except that another creator's
  // video nobody qualified has reviewed never replaces our own demonstration by default.
  const leads = mediaType === "video" && !(source === "external" && !isReviewed(review));
  return {
    id: row.id,
    mediaType,
    source,
    angle: oneOf(MEDIA_ANGLES, row.angle),
    placement: oneOf(MEDIA_PLACEMENTS, row.placement) ?? (leads ? "primary" : "supplement"),
    version: positive(row.version) ?? 1,
    supersedesId: text(row.supersedes_id),
    published: row.is_published !== false,
    retiredAt: text(row.retired_at),
    url,
    embedUrl,
    hosted: !external,
    posterUrl: stored(row.poster_path),
    captionsUrl: stored(row.captions_path),
    durationMs: positive(row.duration_ms),
    width: positive(row.width),
    height: positive(row.height),
    license: text(row.license) ?? "Not stated",
    licenseUrl: httpsUrl(row.license_url),
    rightsHolder: text(row.rights_holder),
    licenseExpiresOn: isoDate(row.license_expires_on),
    attribution: text(row.attribution),
    altText: text(row.alt_text) ?? "",
    review,
  };
}

/** Reviewed means a named person with a stated credential reviewed it on a recorded date. Anything less is not. */
export function isReviewed(review: MediaReview | null | undefined): review is MediaReview & { by: string; credential: string; at: string } {
  return Boolean(review && review.status === "reviewed" && review.by && review.credential && review.at);
}

export type HiddenReason = "unpublished" | "retired" | "licence_expired" | "superseded";

const slot = (m: ExerciseMediaItem) => `${m.mediaType}|${m.source ?? ""}|${m.angle ?? ""}`;

/** Why a media item is not shown to members, or null when it is. `today` is YYYY-MM-DD. */
export function hiddenReason(item: ExerciseMediaItem, all: readonly ExerciseMediaItem[], today: string): HiddenReason | null {
  if (!item.published) return "unpublished";
  if (item.retiredAt) return "retired";
  if (item.licenseExpiresOn && item.licenseExpiresOn < today) return "licence_expired";
  const live = (m: ExerciseMediaItem) => m.published && !m.retiredAt && !(m.licenseExpiresOn && m.licenseExpiresOn < today);
  // A newer version of the same thing (same kind, source and angle), or a row that names this one as replaced.
  if (all.some((m) => m.id !== item.id && live(m) && (m.supersedesId === item.id || (slot(m) === slot(item) && m.version > item.version)))) return "superseded";
  return null;
}

const SOURCE_RANK: Record<string, number> = { filmed: 0, rendered: 1, illustration: 2, "": 3, external: 4 };

/** Shown media, best first: reviewed before unreviewed, filmed before rendered before another creator's, newest version first. */
export function currentMedia(all: readonly ExerciseMediaItem[], today: string): ExerciseMediaItem[] {
  return all
    .filter((m) => hiddenReason(m, all, today) === null)
    .sort(
      (a, b) =>
        Number(isReviewed(b.review)) - Number(isReviewed(a.review)) ||
        SOURCE_RANK[a.source ?? ""]! - SOURCE_RANK[b.source ?? ""]! ||
        b.version - a.version ||
        (a.angle ? MEDIA_ANGLES.indexOf(a.angle) : 99) - (b.angle ? MEDIA_ANGLES.indexOf(b.angle) : 99) ||
        a.id.localeCompare(b.id),
    );
}

/** The demonstration the app has without any media row, best first. */
export type BuiltInDemo = "render" | "animation" | "poses" | "steps";

export function builtInDemo(readiness: DemoReadiness, approvedRender: boolean): BuiltInDemo {
  if (approvedRender) return "render";
  return readiness === "animated" ? "animation" : readiness === "poses" ? "poses" : "steps";
}

export interface DemonstrationPlan {
  /** What leads the page: a media row, or the built-in demonstration. */
  primary: { kind: "media"; item: ExerciseMediaItem } | { kind: "built-in"; demo: BuiltInDemo };
  /** Other angles and extra media, shown beside the primary. */
  supplements: ExerciseMediaItem[];
  /** The built-in demonstration: offered under a primary video, and what plays if that video fails. */
  builtIn: BuiltInDemo;
  /** Media rows that exist but are not shown, and why (for the admin screen and reports). */
  hidden: { item: ExerciseMediaItem; reason: HiddenReason }[];
}

/** What an exercise page shows, from its media rows and what the app has built in. `today` is YYYY-MM-DD. */
export function planDemonstration(input: { media: readonly ExerciseMediaItem[]; today: string; readiness: DemoReadiness; approvedRender: boolean }): DemonstrationPlan {
  const shown = currentMedia(input.media, input.today);
  const builtIn = builtInDemo(input.readiness, input.approvedRender);
  const lead = shown.find((m) => m.placement === "primary") ?? null;
  const hidden = input.media.flatMap((item) => {
    const reason = hiddenReason(item, input.media, input.today);
    return reason ? [{ item, reason }] : [];
  });
  return {
    primary: lead ? { kind: "media", item: lead } : { kind: "built-in", demo: builtIn },
    supplements: shown.filter((m) => m !== lead),
    builtIn,
    hidden,
  };
}

/** "Filmed video", "Computer-rendered image", "Video from another creator"… */
export function mediaKindLabel(item: Pick<ExerciseMediaItem, "mediaType" | "source">): string {
  const noun = item.mediaType === "video" ? "video" : "image";
  switch (item.source) {
    case "filmed":
      return item.mediaType === "video" ? "Filmed video" : "Photograph";
    case "rendered":
      return `Computer-rendered ${noun}`;
    case "illustration":
      return item.mediaType === "video" ? "Animated illustration" : "Illustration";
    case "external":
      return `${item.mediaType === "video" ? "Video" : "Image"} from another creator`;
    default:
      return item.mediaType === "video" ? "Video" : "Image";
  }
}

const longDate = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso.slice(0, 10) : d.toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" });
};

export const NOT_REVIEWED = "Not yet reviewed by a qualified coach.";

/** The review line shown with a piece of media: who reviewed it and when, or plainly that nobody qualified has. */
export function mediaReviewLabel(review: MediaReview | null | undefined): { reviewed: boolean; text: string } {
  if (isReviewed(review)) return { reviewed: true, text: `Reviewed by ${review.by}, ${review.credential}, on ${longDate(review.at)}.` };
  if (review?.status === "in_review") return { reviewed: false, text: `Review in progress. ${NOT_REVIEWED}` };
  return { reviewed: false, text: NOT_REVIEWED };
}

/** The licence line shown with a piece of media. */
export function mediaLicenceLine(item: Pick<ExerciseMediaItem, "license" | "rightsHolder" | "attribution">): string {
  return [`Licence: ${item.license}`, item.rightsHolder ? `Rights holder: ${item.rightsHolder}` : null, item.attribution].filter(Boolean).join(" · ");
}

/* ------------------------------------------------------------------------------------------------------------------
 * Professional review of the built-in demonstrations (the 2D animations and the written technique).
 *
 * src/data/exercise-professional-reviews.json is filled in by a person when a qualified reviewer signs an exercise
 * off. It ships empty. Code never adds to it.
 * ---------------------------------------------------------------------------------------------------------------- */

export interface ProfessionalReview {
  /** The reviewer's name. */
  by: string;
  /** Their qualification, e.g. "CSCS" or "Chartered Physiotherapist". */
  credential: string;
  /** YYYY-MM-DD. */
  date: string;
  /** What was reviewed: the animation, the written technique, the muscle lists. */
  scope: ("animation" | "instructions" | "muscles")[];
}

const REVIEWS = (professionalReviews as { reviews: Record<string, ProfessionalReview> }).reviews;

const complete = (r: ProfessionalReview | undefined): r is ProfessionalReview =>
  Boolean(r && r.by?.trim().length >= 2 && r.credential?.trim().length >= 2 && /^\d{4}-\d{2}-\d{2}$/.test(r.date ?? "") && Array.isArray(r.scope) && r.scope.length > 0);

/** The recorded professional review of an exercise's built-in demonstration, or null when there is none. */
export function professionalReview(slug: string): ProfessionalReview | null {
  const r = REVIEWS[slug];
  return complete(r) ? r : null;
}

/** The review line for the built-in demonstration. */
export function builtInReviewLabel(slug: string): { reviewed: boolean; text: string } {
  const r = professionalReview(slug);
  if (!r) return { reviewed: false, text: `Checked by our own engineering review. ${NOT_REVIEWED}` };
  return { reviewed: true, text: `Reviewed by ${r.by}, ${r.credential}, on ${longDate(r.date)}.` };
}

/**
 * How much of the library a qualified person has reviewed. The library may be described as professionally reviewed
 * only when `complete` is true: every exercise given has a recorded review covering its animation, instructions and
 * muscles.
 */
export function libraryReviewStatus(slugs: readonly string[]): { total: number; reviewed: number; complete: boolean } {
  const full = (slug: string) => {
    const r = professionalReview(slug);
    return Boolean(r && (["animation", "instructions", "muscles"] as const).every((s) => r.scope.includes(s)));
  };
  const reviewed = slugs.filter(full).length;
  return { total: slugs.length, reviewed, complete: slugs.length > 0 && reviewed === slugs.length };
}
