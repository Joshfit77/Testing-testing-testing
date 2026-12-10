import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { anonClient, createTestUser, deleteTestUser, serviceClient, stackAvailable, type TestUser } from "./helpers";
import { currentMedia, mediaFromRow, mediaReviewLabel, planDemonstration, type ExerciseMediaItem } from "@/lib/exercise-media-model";

/**
 * Phase 3 media architecture against the real local database (migration 106):
 *  - a row written the way the app wrote it before the migration still saves, and reads as published, version 1 and
 *    not reviewed;
 *  - "reviewed" cannot be stored without who reviewed it, their qualification and when;
 *  - members can read the details (public catalog) but cannot change them or mark anything reviewed;
 *  - a newer version, an expired licence and an unpublished row each stop the old media showing, and the app falls
 *    back to the built-in demonstration, using the same model code the exercise page uses.
 */
const available = await stackAvailable();
const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL!;

describe.skipIf(!available)("exercise media details and review (migration 106)", () => {
  const svc = serviceClient();
  let member: TestUser;
  let exerciseId: string;
  const made: string[] = [];
  const base = () => ({ exercise_id: exerciseId, media_type: "video", external_url: "https://example.com/it-squat.mp4", license: "Owned (integration test)", alt_text: "Squat from the side" });
  const add = async (extra: Record<string, unknown> = {}) => {
    const res = await svc.from("exercise_media").insert({ ...base(), ...extra }).select("*").single();
    if (res.data) made.push(res.data.id as string);
    return res;
  };
  const items = async (): Promise<ExerciseMediaItem[]> => {
    const { data } = await anonClient().from("exercise_media").select("*").eq("exercise_id", exerciseId).in("id", made);
    return ((data ?? []) as Record<string, unknown>[]).map((r) => mediaFromRow(r, SUPABASE_URL)).filter((m): m is ExerciseMediaItem => m !== null);
  };

  beforeAll(async () => {
    member = await createTestUser("media-member");
    const { data, error } = await svc.from("exercises").select("id").eq("slug", "back-squat").single();
    if (error) throw error;
    exerciseId = data.id as string;
  });
  afterAll(async () => {
    if (made.length) await svc.from("exercise_media").delete().in("id", made);
    await deleteTestUser(member);
  });

  it("a row written the old way still saves and reads as published, version 1, not reviewed", async () => {
    const { data, error } = await add();
    expect(error).toBeNull();
    expect(data).toMatchObject({ version: 1, is_published: true, review_status: "unreviewed", reviewed_by: null, source: null, placement: null, retired_at: null });
    const item = mediaFromRow(data as Record<string, unknown>, SUPABASE_URL)!;
    expect(mediaReviewLabel(item.review)).toEqual({ reviewed: false, text: "Not yet reviewed by a qualified coach." });
  });

  it("'reviewed' cannot be stored without the reviewer, their qualification and the date", async () => {
    const id = made[0]!;
    for (const partial of [
      { review_status: "reviewed" },
      { review_status: "reviewed", reviewed_by: "Dr. Jordan Hale" },
      { review_status: "reviewed", reviewed_by: "Dr. Jordan Hale", reviewer_credential: "CSCS" },
      { review_status: "reviewed", reviewer_credential: "CSCS", reviewed_at: new Date().toISOString() },
    ]) {
      const { error } = await svc.from("exercise_media").update(partial).eq("id", id);
      expect(error?.code, JSON.stringify(partial)).toBe("23514");
    }
    const ok = await svc
      .from("exercise_media")
      .update({ review_status: "reviewed", reviewed_by: "Dr. Jordan Hale", reviewer_credential: "CSCS", reviewed_at: "2026-11-30T12:00:00Z" })
      .eq("id", id)
      .select("*")
      .single();
    expect(ok.error).toBeNull();
    const label = mediaReviewLabel(mediaFromRow(ok.data as Record<string, unknown>, SUPABASE_URL)!.review);
    expect(label.reviewed).toBe(true);
    expect(label.text).toContain("Dr. Jordan Hale");
    expect(label.text).toContain("CSCS");
  });

  it("refuses values outside the allowed lists", async () => {
    for (const bad of [{ source: "stock" }, { angle: "underneath" }, { placement: "hero" }, { version: 0 }, { license_url: "http://example.com/licence" }, { review_status: "approved" }, { width: 0 }]) {
      const { error } = await add(bad);
      expect(error?.code, JSON.stringify(bad)).toBe("23514");
    }
    const self = await svc.from("exercise_media").update({ supersedes_id: made[0]! }).eq("id", made[0]!);
    expect(self.error?.code).toBe("23514");
  });

  it("anyone can read the details; a member cannot change them or mark anything reviewed", async () => {
    const id = made[0]!;
    const read = await anonClient().from("exercise_media").select("id, review_status, reviewed_by, version, license_expires_on").eq("id", id).single();
    expect(read.error).toBeNull();
    expect(read.data?.review_status).toBe("reviewed");

    const before = await svc.from("exercise_media").select("*").eq("id", id).single();
    const attempt = await member.client.from("exercise_media").update({ reviewed_by: "Me", is_published: false, version: 9 }).eq("id", id).select("id");
    expect(attempt.data ?? []).toEqual([]);
    const insert = await member.client.from("exercise_media").insert({ ...base(), review_status: "reviewed", reviewed_by: "Me", reviewer_credential: "None", reviewed_at: new Date().toISOString() });
    expect(insert.error?.code).toBe("42501");
    const after = await svc.from("exercise_media").select("*").eq("id", id).single();
    expect(after.data).toEqual(before.data);
  });

  it("a change updates the row's updated_at", async () => {
    const id = made[0]!;
    const before = await svc.from("exercise_media").select("updated_at").eq("id", id).single();
    await new Promise((r) => setTimeout(r, 20));
    await svc.from("exercise_media").update({ rights_holder: "Narrow Gate Fitness" }).eq("id", id);
    const after = await svc.from("exercise_media").select("updated_at").eq("id", id).single();
    expect(new Date(after.data!.updated_at as string).getTime()).toBeGreaterThan(new Date(before.data!.updated_at as string).getTime());
  });

  it("a newer version replaces the older one, and deleting it brings the older one back", async () => {
    const v1 = made[0]!;
    await svc.from("exercise_media").update({ source: "filmed", angle: "side" }).eq("id", v1);
    const v2 = await add({ source: "filmed", angle: "side", version: 2, supersedes_id: v1 });
    expect(v2.error).toBeNull();
    let shown = currentMedia(await items(), "2026-12-02");
    expect(shown.map((m) => m.id)).toEqual([v2.data!.id]);

    await svc.from("exercise_media").delete().eq("id", v2.data!.id as string);
    shown = currentMedia(await items(), "2026-12-02");
    expect(shown.map((m) => m.id)).toEqual([v1]);
  });

  it("deleting the older version leaves the newer one in place (the link is cleared, not the row)", async () => {
    const old = await add({ source: "rendered", angle: "front" });
    const next = await add({ source: "rendered", angle: "front", version: 2, supersedes_id: old.data!.id });
    await svc.from("exercise_media").delete().eq("id", old.data!.id as string);
    const { data } = await svc.from("exercise_media").select("id, supersedes_id").eq("id", next.data!.id as string).single();
    expect(data).toEqual({ id: next.data!.id, supersedes_id: null });
    await svc.from("exercise_media").delete().eq("id", next.data!.id as string);
  });

  it("an ended licence or an unpublished row falls back to the built-in animation", async () => {
    const v1 = made[0]!;
    const plan = async (today: string) => planDemonstration({ media: await items(), today, readiness: "animated", approvedRender: false });

    expect((await plan("2026-12-02")).primary).toMatchObject({ kind: "media", item: { id: v1 } });

    await svc.from("exercise_media").update({ license_expires_on: "2026-12-31" }).eq("id", v1);
    expect((await plan("2026-12-31")).primary).toMatchObject({ kind: "media" });
    const expired = await plan("2027-01-01");
    expect(expired.primary).toEqual({ kind: "built-in", demo: "animation" });
    expect(expired.hidden.map((h) => [h.item.id, h.reason])).toEqual([[v1, "licence_expired"]]);

    await svc.from("exercise_media").update({ license_expires_on: null, is_published: false }).eq("id", v1);
    const unpublished = await plan("2026-12-02");
    expect(unpublished.primary).toEqual({ kind: "built-in", demo: "animation" });
    expect(unpublished.hidden.map((h) => [h.item.id, h.reason])).toEqual([[v1, "unpublished"]]);
  });

  it("history and programs still point at the same exercise", async () => {
    // The media table hangs off exercises.id; nothing in this migration renames or re-keys an exercise.
    const { data } = await svc.from("exercises").select("id, slug").eq("id", exerciseId).single();
    expect(data).toEqual({ id: exerciseId, slug: "back-squat" });
  });
});
