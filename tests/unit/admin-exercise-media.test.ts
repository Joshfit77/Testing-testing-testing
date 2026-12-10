import { beforeEach, describe, expect, it, vi } from "vitest";
import { initialActionState } from "@/lib/action-state";

/**
 * The admin side of exercise media (Phase 3, media architecture): the optional details are saved only when given, and
 * a "reviewed" label can only come from an admin entering a named reviewer, their qualification and a date and
 * confirming it. The database is replaced by a recorder so the test reads exactly what each action would write.
 */
const state = {
  admin: true,
  inserts: [] as Record<string, unknown>[],
  updates: [] as { values: Record<string, unknown>; id: unknown }[],
  audits: [] as Record<string, unknown>[],
  updateError: null as null | { message: string },
  missingRow: false,
};

class Redirect extends Error {}
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/server/auth", () => ({
  requireAdmin: vi.fn(async () => {
    if (!state.admin) throw new Redirect("/home");
    return { user: { id: "admin-1" }, profile: { role: "admin" } };
  }),
}));
vi.mock("@/server/env", () => ({ isServiceRoleConfigured: () => true, serverEnv: {} }));
vi.mock("@/server/log", () => ({ logError: vi.fn(), logInfo: vi.fn() }));

const MEDIA_ID = "22222222-2222-4222-8222-222222222222";
const EXERCISE_ID = "11111111-1111-4111-8111-111111111111";

function mediaTable() {
  return {
    insert: (row: Record<string, unknown>) => {
      state.inserts.push(row);
      return { select: () => ({ single: async () => ({ data: { id: MEDIA_ID }, error: null }) }) };
    },
    update: (values: Record<string, unknown>) => ({
      eq: (_col: string, id: unknown) => {
        state.updates.push({ values, id });
        const result = { data: state.missingRow ? null : { id }, error: state.updateError };
        // The review action reads the row back; the other actions just await the update.
        return Object.assign(Promise.resolve({ error: state.updateError }), { select: () => ({ maybeSingle: async () => result }) });
      },
    }),
    select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { exercise: { slug: "back-squat" } }, error: null }) }) }),
  };
}
vi.mock("@/lib/supabase/server", () => ({
  getServerSupabase: vi.fn(async () => ({ from: () => mediaTable() })),
  getServiceSupabase: vi.fn(() => ({
    from: () => ({
      insert: async (row: Record<string, unknown>) => {
        state.audits.push(row);
        return { error: null };
      },
    }),
  })),
}));

const { addExerciseMediaAction, recordExerciseMediaReviewAction, withdrawExerciseMediaReviewAction, setExerciseMediaPublishedAction } = await import("@/server/actions/admin");

const form = (fields: Record<string, string>) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  return fd;
};
const link = { exerciseId: EXERCISE_ID, mediaType: "video", externalUrl: "https://vimeo.com/123456789", license: "Owned by Narrow Gate", altText: "Barbell back squat from the side", confirm: "on" };
const review = { id: MEDIA_ID, reviewedBy: "Dr. Jordan Hale", reviewerCredential: "CSCS, DPT", reviewedOn: "2026-11-30", confirm: "on" };

beforeEach(() => {
  Object.assign(state, { admin: true, inserts: [], updates: [], audits: [], updateError: null, missingRow: false });
});

describe("adding media", () => {
  it("with the details left blank writes exactly the columns it always wrote", async () => {
    // Blank fields arrive as empty strings from the form.
    const res = await addExerciseMediaAction(initialActionState, form({ ...link, source: "", angle: "", placement: "", version: "", rightsHolder: "", licenseUrl: "", licenseExpiresOn: "" }));
    expect(res.ok).toBe(true);
    expect(Object.keys(state.inserts[0]!).sort()).toEqual(["alt_text", "attribution", "exercise_id", "external_url", "license", "media_type"]);
  });

  it("saves the details that were given, under the database's column names", async () => {
    const res = await addExerciseMediaAction(
      initialActionState,
      form({ ...link, source: "filmed", angle: "side", placement: "primary", version: "2", rightsHolder: "Narrow Gate Fitness", licenseUrl: "https://example.com/licence", licenseExpiresOn: "2028-01-31" }),
    );
    expect(res.ok).toBe(true);
    expect(state.inserts[0]).toMatchObject({
      source: "filmed",
      angle: "side",
      placement: "primary",
      version: 2,
      rights_holder: "Narrow Gate Fitness",
      license_url: "https://example.com/licence",
      license_expires_on: "2028-01-31",
    });
  });

  it("refuses a link to a video file on another site, which the app could never play, and accepts an image link", async () => {
    const res = await addExerciseMediaAction(initialActionState, form({ ...link, externalUrl: "https://example.com/squat.mp4" }));
    expect(res.ok).toBe(false);
    expect(res.message).toMatch(/Upload the video file instead/);
    expect(state.inserts).toHaveLength(0);
    const image = await addExerciseMediaAction(initialActionState, form({ ...link, mediaType: "image", externalUrl: "https://example.com/squat.webp" }));
    expect(image.ok).toBe(true);
    expect(state.inserts).toHaveLength(1);
  });

  it("never marks new media as reviewed, whatever the form sends", async () => {
    await addExerciseMediaAction(initialActionState, form({ ...link, review_status: "reviewed", reviewStatus: "reviewed", reviewedBy: "Someone", reviewed_by: "Someone" }));
    const row = state.inserts[0]!;
    for (const key of ["review_status", "reviewed_by", "reviewer_credential", "reviewed_at"]) expect(row).not.toHaveProperty(key);
  });

  it.each([
    ["an unknown kind of media", { source: "stock-footage" }],
    ["an unknown camera angle", { angle: "underneath" }],
    ["a version below 1", { version: "0" }],
    ["a licence link that is not https", { licenseUrl: "http://example.com/licence" }],
    ["a licence end date that is not a date", { licenseExpiresOn: "next year" }],
  ])("refuses %s", async (_label, extra) => {
    const res = await addExerciseMediaAction(initialActionState, form({ ...link, ...extra }));
    expect(res.ok).toBe(false);
    expect(state.inserts).toHaveLength(0);
  });
});

describe("recording a qualified review", () => {
  it("stores who reviewed it, their qualification and when, and writes an audit entry", async () => {
    const res = await recordExerciseMediaReviewAction(initialActionState, form(review));
    expect(res.ok).toBe(true);
    expect(state.updates).toHaveLength(1);
    expect(state.updates[0]!.id).toBe(MEDIA_ID);
    expect(state.updates[0]!.values).toMatchObject({ review_status: "reviewed", reviewed_by: "Dr. Jordan Hale", reviewer_credential: "CSCS, DPT" });
    expect(String(state.updates[0]!.values.reviewed_at)).toMatch(/^2026-11-30T/);
    expect(state.audits[0]).toMatchObject({ actor_id: "admin-1", action: "exercise_media.review", entity_id: MEDIA_ID });
  });

  it.each([
    ["no reviewer name", { reviewedBy: "" }],
    ["no qualification", { reviewerCredential: " " }],
    ["no date", { reviewedOn: "" }],
    ["a date in the future", { reviewedOn: "2099-01-01" }],
    ["no confirmation", { confirm: "" }],
  ])("refuses %s and changes nothing", async (_label, extra) => {
    const res = await recordExerciseMediaReviewAction(initialActionState, form({ ...review, ...extra }));
    expect(res.ok).toBe(false);
    expect(state.updates).toHaveLength(0);
    expect(state.audits).toHaveLength(0);
  });

  it("says so when the media no longer exists, and writes no audit entry", async () => {
    state.missingRow = true;
    const res = await recordExerciseMediaReviewAction(initialActionState, form(review));
    expect(res.ok).toBe(false);
    expect(state.audits).toHaveLength(0);
  });

  it("explains a database that has not had the media update applied", async () => {
    state.updateError = { message: 'column "review_status" does not exist' };
    const res = await recordExerciseMediaReviewAction(initialActionState, form(review));
    expect(res.ok).toBe(false);
    expect(res.message).toMatch(/migration 106/);
    expect(state.audits).toHaveLength(0);
  });

  it("is refused for someone who is not an admin", async () => {
    state.admin = false;
    await expect(recordExerciseMediaReviewAction(initialActionState, form(review))).rejects.toBeInstanceOf(Redirect);
    expect(state.updates).toHaveLength(0);
  });
});

describe("withdrawing a review and hiding media", () => {
  it("withdrawing clears every review field, so the media is labelled as not yet reviewed again", async () => {
    await withdrawExerciseMediaReviewAction(form({ id: MEDIA_ID }));
    expect(state.updates[0]!.values).toEqual({ review_status: "unreviewed", reviewed_by: null, reviewer_credential: null, reviewed_at: null });
    expect(state.audits[0]).toMatchObject({ action: "exercise_media.review_withdrawn" });
  });

  it("hides and shows media without deleting it", async () => {
    await setExerciseMediaPublishedAction(form({ id: MEDIA_ID, published: "false" }));
    await setExerciseMediaPublishedAction(form({ id: MEDIA_ID, published: "true" }));
    expect(state.updates.map((u) => u.values)).toEqual([{ is_published: false }, { is_published: true }]);
    expect(state.audits.map((a) => a.action)).toEqual(["exercise_media.unpublish", "exercise_media.publish"]);
  });

  it("ignores a malformed request", async () => {
    await setExerciseMediaPublishedAction(form({ id: "not-an-id", published: "true" }));
    await withdrawExerciseMediaReviewAction(form({ id: "not-an-id" }));
    expect(state.updates).toHaveLength(0);
  });
});
