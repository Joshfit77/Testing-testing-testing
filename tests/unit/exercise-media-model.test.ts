/**
 * The exercise media model (Phase 3 §8): filmed video can replace or supplement the animations later without moving
 * anything; versions, licences and review status decide what is shown; the built-in demonstration is always the
 * fallback; nothing is called reviewed without a named, qualified reviewer and a date.
 */
import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { EXERCISES } from "@/data/exercises";
import reviewsFile from "@/data/exercise-professional-reviews.json";
import {
  builtInDemo,
  builtInReviewLabel,
  currentMedia,
  hiddenReason,
  isReviewed,
  libraryReviewStatus,
  mediaFromRow,
  mediaKindLabel,
  mediaLicenceLine,
  mediaReviewLabel,
  NOT_REVIEWED,
  planDemonstration,
  professionalReview,
  type ExerciseMediaItem,
} from "@/lib/exercise-media-model";

const BASE = "https://project.supabase.co";
const TODAY = "2026-12-02";
let n = 0;
const row = (over: Record<string, unknown> = {}) => ({
  id: `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`,
  media_type: "video",
  storage_path: "back-squat/clip.mp4",
  external_url: null,
  license: "Owned by Narrow Gate Fitness",
  attribution: null,
  alt_text: "Barbell back squat, side view",
  ...over,
});
const item = (over: Record<string, unknown> = {}) => mediaFromRow(row(over), BASE)!;
const reviewed = { review_status: "reviewed", reviewed_by: "Jordan Lee", reviewer_credential: "CSCS", reviewed_at: "2027-02-01T10:00:00Z" };

describe("reading a media row", () => {
  it("reads a row from before the metadata migration exactly as the page showed it", () => {
    const m = item();
    expect(m).toMatchObject({
      mediaType: "video",
      source: null,
      angle: null,
      placement: "primary",
      version: 1,
      published: true,
      retiredAt: null,
      hosted: true,
      url: `${BASE}/storage/v1/object/public/exercise-media/back-squat/clip.mp4`,
      license: "Owned by Narrow Gate Fitness",
      licenseExpiresOn: null,
      review: { status: "unreviewed", by: null, credential: null, at: null },
    });
    expect(item({ media_type: "image", storage_path: "back-squat/a.webp" }).placement).toBe("supplement");
  });

  it("reads the new metadata, ignoring values it does not know", () => {
    const m = item({ source: "filmed", angle: "front", placement: "supplement", version: 3, poster_path: "back-squat/poster.webp", captions_path: "back-squat/cues.vtt", duration_ms: 8200, width: 1920, height: 1080, license_url: "https://example.com/licence", rights_holder: "Narrow Gate Fitness LLC", license_expires_on: "2029-12-31", ...reviewed });
    expect(m).toMatchObject({ source: "filmed", angle: "front", placement: "supplement", version: 3, durationMs: 8200, width: 1920, height: 1080, licenseUrl: "https://example.com/licence", rightsHolder: "Narrow Gate Fitness LLC", licenseExpiresOn: "2029-12-31" });
    expect(m.posterUrl).toBe(`${BASE}/storage/v1/object/public/exercise-media/back-squat/poster.webp`);
    expect(m.captionsUrl).toContain("back-squat/cues.vtt");
    const odd = item({ source: "stock", angle: "upside-down", placement: "hero", version: 0, license_url: "http://insecure.example", review_status: "approved" });
    expect(odd).toMatchObject({ source: null, angle: null, placement: "primary", version: 1, licenseUrl: null, review: { status: "unreviewed" } });
  });

  it("treats a YouTube or Vimeo address as another creator's video, whatever the row claims", () => {
    // A YouTube or Vimeo link nobody classified is taken to be another creator's video...
    const yt = item({ storage_path: null, external_url: "https://www.youtube.com/watch?v=abcdefghijk" });
    expect(yt.source).toBe("external");
    expect(yt.embedUrl).toBe("https://www.youtube-nocookie.com/embed/abcdefghijk?rel=0");
    // ...but what the admin stated is kept: our own filmed video can be hosted on Vimeo.
    const ours = item({ storage_path: null, external_url: "https://vimeo.com/123456789", source: "filmed" });
    expect(ours.source).toBe("filmed");
    expect(ours.embedUrl).toBe("https://player.vimeo.com/video/123456789");
    expect(mediaKindLabel(ours)).toBe("Filmed video");
    expect(yt.hosted).toBe(false);
    expect(mediaKindLabel(yt)).toBe("Video from another creator");
  });

  it("returns nothing for a row with nowhere to load from", () => {
    expect(mediaFromRow(row({ storage_path: null, external_url: null }), BASE)).toBeNull();
    expect(mediaFromRow(row({ storage_path: null, external_url: "http://insecure.example/a.mp4" }), BASE)).toBeNull();
  });
});

describe("reviewed means a named, qualified reviewer and a date", () => {
  it("needs all three", () => {
    expect(isReviewed(item(reviewed).review)).toBe(true);
    expect(isReviewed(item({ ...reviewed, reviewer_credential: null }).review)).toBe(false);
    expect(isReviewed(item({ ...reviewed, reviewed_by: " " }).review)).toBe(false);
    expect(isReviewed(item({ ...reviewed, reviewed_at: null }).review)).toBe(false);
    expect(isReviewed(item({ ...reviewed, review_status: "in_review" }).review)).toBe(false);
  });

  it("labels media accordingly", () => {
    expect(mediaReviewLabel(item(reviewed).review)).toEqual({ reviewed: true, text: "Reviewed by Jordan Lee, CSCS, on February 1, 2027." });
    expect(mediaReviewLabel(item().review)).toEqual({ reviewed: false, text: NOT_REVIEWED });
    expect(mediaReviewLabel(item({ review_status: "in_review" }).review)).toEqual({ reviewed: false, text: `Review in progress. ${NOT_REVIEWED}` });
    // Marked reviewed without a reviewer: still not reviewed.
    expect(mediaReviewLabel(item({ review_status: "reviewed" }).review).reviewed).toBe(false);
  });

  it("names what each piece of media is, and its licence", () => {
    expect(mediaKindLabel({ mediaType: "video", source: "filmed" })).toBe("Filmed video");
    expect(mediaKindLabel({ mediaType: "image", source: "filmed" })).toBe("Photograph");
    expect(mediaKindLabel({ mediaType: "video", source: "rendered" })).toBe("Computer-rendered video");
    expect(mediaKindLabel({ mediaType: "image", source: "illustration" })).toBe("Illustration");
    expect(mediaKindLabel({ mediaType: "video", source: null })).toBe("Video");
    expect(mediaLicenceLine({ license: "CC BY 4.0", rightsHolder: "A. Coach", attribution: "Filmed at Example Gym" })).toBe("Licence: CC BY 4.0 · Rights holder: A. Coach · Filmed at Example Gym");
    expect(mediaLicenceLine({ license: "Owned", rightsHolder: null, attribution: null })).toBe("Licence: Owned");
  });
});

describe("what is shown: versions, licences and retirement", () => {
  it("hides unpublished and retired media", () => {
    const draft = item({ is_published: false });
    const retired = item({ retired_at: "2026-11-01T00:00:00Z" });
    expect(hiddenReason(draft, [draft], TODAY)).toBe("unpublished");
    expect(hiddenReason(retired, [retired], TODAY)).toBe("retired");
    expect(currentMedia([draft, retired], TODAY)).toEqual([]);
  });

  it("stops showing media the day after its licence ends", () => {
    const m = item({ license_expires_on: "2026-12-02" });
    expect(hiddenReason(m, [m], "2026-12-02")).toBeNull();
    expect(hiddenReason(m, [m], "2026-12-03")).toBe("licence_expired");
  });

  it("shows only the newest version of the same clip", () => {
    const v1 = item({ source: "filmed", angle: "side", version: 1 });
    const v2 = item({ source: "filmed", angle: "side", version: 2 });
    const front = item({ source: "filmed", angle: "front", version: 1 });
    expect(hiddenReason(v1, [v1, v2, front], TODAY)).toBe("superseded");
    expect(currentMedia([v1, v2, front], TODAY).map((m) => m.id)).toEqual([v2.id, front.id]);
    // A newer version that is not live (a draft, or out of licence) does not hide the one in use.
    const draftV3 = item({ source: "filmed", angle: "side", version: 3, is_published: false });
    expect(hiddenReason(v2, [v1, v2, draftV3], TODAY)).toBeNull();
    const lapsedV3 = item({ source: "filmed", angle: "side", version: 3, license_expires_on: "2026-01-01" });
    expect(hiddenReason(v2, [v2, lapsedV3], TODAY)).toBeNull();
  });

  it("lets a row name the one it replaces", () => {
    const old = item({ source: "rendered" });
    const reshoot = item({ source: "filmed", supersedes_id: old.id });
    expect(hiddenReason(old, [old, reshoot], TODAY)).toBe("superseded");
    expect(hiddenReason(reshoot, [old, reshoot], TODAY)).toBeNull();
  });

  it("orders reviewed before unreviewed, and filmed before rendered before another creator's", () => {
    const render = item({ source: "rendered" });
    const filmed = item({ source: "filmed" });
    const outside = item({ storage_path: null, external_url: "https://vimeo.com/123456789" });
    const reviewedRender = item({ source: "rendered", angle: "front", ...reviewed });
    expect(currentMedia([outside, render, filmed, reviewedRender], TODAY).map((m) => m.id)).toEqual([reviewedRender.id, filmed.id, render.id, outside.id]);
  });
});

describe("the demonstration plan and its fallbacks", () => {
  const plan = (media: ExerciseMediaItem[], readiness: "animated" | "poses" | "placeholder" = "animated", approvedRender = false) => planDemonstration({ media, today: TODAY, readiness, approvedRender });

  it("with no media, the built-in demonstration leads, as far as it is ready", () => {
    expect(plan([]).primary).toEqual({ kind: "built-in", demo: "animation" });
    expect(plan([], "poses").primary).toEqual({ kind: "built-in", demo: "poses" });
    expect(plan([], "placeholder").primary).toEqual({ kind: "built-in", demo: "steps" });
    expect(plan([], "animated", true).primary).toEqual({ kind: "built-in", demo: "render" });
    expect(builtInDemo("placeholder", true)).toBe("render");
  });

  it("a filmed video replaces the animation as the lead, and the animation stays as the fallback", () => {
    const filmed = item({ source: "filmed", angle: "side", ...reviewed });
    const front = item({ source: "filmed", angle: "front", placement: "supplement" });
    const photo = item({ media_type: "image", storage_path: "back-squat/setup.webp", source: "filmed" });
    const p = plan([photo, front, filmed]);
    expect(p.primary).toEqual({ kind: "media", item: filmed });
    expect(p.supplements.map((m) => m.id).sort()).toEqual([front.id, photo.id].sort());
    expect(p.builtIn).toBe("animation");
    expect(p.hidden).toEqual([]);
  });

  it("a video can supplement the animation instead of replacing it", () => {
    const extra = item({ source: "filmed", placement: "supplement" });
    const p = plan([extra]);
    expect(p.primary).toEqual({ kind: "built-in", demo: "animation" });
    expect(p.supplements).toEqual([extra]);
  });

  it("another creator's unreviewed video never replaces our demonstration by default", () => {
    const outside = item({ storage_path: null, external_url: "https://youtu.be/abcdefghijk" });
    expect(outside.placement).toBe("supplement");
    expect(plan([outside]).primary).toEqual({ kind: "built-in", demo: "animation" });
    // Unless a person reviewed it, or an admin placed it first on purpose.
    expect(item({ storage_path: null, external_url: "https://youtu.be/abcdefghijk", ...reviewed }).placement).toBe("primary");
    expect(item({ storage_path: null, external_url: "https://youtu.be/abcdefghijk", placement: "primary" }).placement).toBe("primary");
  });

  it("falls back down the chain when the lead cannot be shown", () => {
    const lapsed = item({ source: "filmed", license_expires_on: "2026-06-30" });
    const p = plan([lapsed]);
    expect(p.primary).toEqual({ kind: "built-in", demo: "animation" });
    expect(p.hidden).toEqual([{ item: lapsed, reason: "licence_expired" }]);
    // A re-shoot goes live: it leads and the older version is recorded as replaced.
    const v1 = item({ source: "filmed", version: 1 });
    const v2 = item({ source: "filmed", version: 2 });
    const q = plan([v1, v2]);
    expect(q.primary).toEqual({ kind: "media", item: v2 });
    expect(q.hidden).toEqual([{ item: v1, reason: "superseded" }]);
  });
});

describe("professional review of the built-in demonstrations", () => {
  const slugs = EXERCISES.map((e) => e.slug);

  it("ships with no exercise marked as professionally reviewed", () => {
    expect(Object.keys(reviewsFile.reviews)).toEqual([]);
    expect(libraryReviewStatus(slugs)).toEqual({ total: 217, reviewed: 0, complete: false });
    for (const slug of slugs) expect(professionalReview(slug), slug).toBeNull();
    expect(builtInReviewLabel("back-squat")).toEqual({ reviewed: false, text: `Checked by our own engineering review. ${NOT_REVIEWED}` });
  });

  it("only review entries for real exercises are allowed in the file", () => {
    for (const slug of Object.keys(reviewsFile.reviews)) expect(slugs, slug).toContain(slug);
  });

  it("an empty library is never 'complete'", () => {
    expect(libraryReviewStatus([]).complete).toBe(false);
  });

  it("no member-facing page claims the library is professionally validated", () => {
    const walk = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? walk(`${dir}/${d.name}`) : /\.(tsx?|json)$/.test(d.name) ? [`${dir}/${d.name}`] : []));
    const claim = /(professionally|clinically|scientifically) (validated|verified|approved)|coach[- ]approved|expert[- ](validated|approved)|certified by/i;
    for (const f of [...walk("src/app"), ...walk("src/components"), ...walk("src/data")]) {
      // The model and this rule's own wording are allowed to name the claim they forbid.
      expect(claim.test(readFileSync(f, "utf8")), f).toBe(false);
    }
  });
});

describe("the database change is additive", () => {
  const sql = readFileSync("supabase/migrations/20261202000106_exercise_media_metadata.sql", "utf8");
  it("only adds columns, constraints, an index and a trigger to exercise_media", () => {
    const statements = sql.replace(/--.*$/gm, "").toLowerCase();
    expect(statements).not.toMatch(/drop\s+(table|column)/);
    expect(statements).not.toMatch(/\b(delete\s+from|truncate|update\s+public)/);
    expect(statements).not.toMatch(/alter\s+table\s+public\.(exercises|workout|program)/);
    expect(statements).not.toMatch(/alter\s+column/);
    // Existing rows keep showing: published, version 1, not reviewed.
    expect(statements).toContain("is_published boolean not null default true");
    expect(statements).toContain("version integer not null default 1");
    expect(statements).toContain("review_status text not null default 'unreviewed'");
  });
  it("cannot hold 'reviewed' without the reviewer, credential and date", () => {
    expect(sql).toContain("review_status <> 'reviewed' or (reviewed_by is not null and reviewer_credential is not null and reviewed_at is not null)");
  });
});
