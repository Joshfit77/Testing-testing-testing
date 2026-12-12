import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestUser, deleteTestUser, stackAvailable, type TestUser } from "./helpers";
import { PHOTO_LIMITS } from "@/lib/domain/progress-photos";

/**
 * PROGRESS-1: the overview listed only the newest 120 photos, with no way to reach older ones, although a member may
 * keep up to 500. The list is now paged ("Show older"): the first page stays small, and each step loads more, up to
 * the 500 quota, so every photo can be seen, compared and deleted. Rows only (the list signs URLs for whatever exists).
 *
 * Follow-up: a member with more than 500 photos (kept from before the quota) saw "Show older photos" at the quota for
 * ever, each click reloading the same 500. At the quota there is no "older" link.
 */
const available = await stackAvailable();
const TOTAL = 130;
const dayBefore = (n: number) => new Date(Date.parse("2026-12-01T12:00:00Z") - n * 86_400_000).toISOString().slice(0, 10);

describe.skipIf(!available)("progress photos are paged so older photos can be reached", async () => {
  const { listProgressPhotos, photoShowCount, PHOTO_PAGE_SIZE } = await import("@/server/services/progress-photos");
  let member: TestUser;
  let oldestId: string;

  beforeAll(async () => {
    member = await createTestUser("photo-paging");
    const rows = Array.from({ length: TOTAL }, (_, i) => ({ user_id: member.id, storage_path: `${member.id}/paging-${i}.jpg`, taken_on: dayBefore(i), pose: "front" }));
    const { data, error } = await member.client.from("progress_photos").insert(rows).select("id, taken_on");
    if (error) throw error;
    oldestId = data!.find((r) => r.taken_on === dayBefore(TOTAL - 1))!.id as string;
  });
  afterAll(async () => deleteTestUser(member));

  it("the first page is the newest photos and says there are older ones", async () => {
    const page = await listProgressPhotos(member.client, member.id);
    expect(page.photos).toHaveLength(PHOTO_PAGE_SIZE);
    expect(page.hasMore).toBe(true);
    expect(page.photos[0]!.takenOn).toBe(dayBefore(0));
    expect(page.photos.some((p) => p.id === oldestId)).toBe(false);
  });

  it("'Show older' loads the rest, including the earliest photo, and then there is nothing more", async () => {
    const page = await listProgressPhotos(member.client, member.id, photoShowCount(String(PHOTO_PAGE_SIZE * 2)));
    expect(page.photos).toHaveLength(TOTAL);
    expect(page.hasMore).toBe(false);
    expect(page.photos.at(-1)!.id).toBe(oldestId);
  });

  it("the page size read from the address is whole pages, never more than the 500-photo quota", () => {
    expect(photoShowCount(undefined)).toBe(PHOTO_PAGE_SIZE);
    expect(photoShowCount("nonsense")).toBe(PHOTO_PAGE_SIZE);
    expect(photoShowCount("-5")).toBe(PHOTO_PAGE_SIZE);
    expect(photoShowCount("121")).toBe(PHOTO_PAGE_SIZE * 2);
    expect(photoShowCount("99999")).toBe(PHOTO_LIMITS.total);
  });

  it("with more photos than the quota, the list stops offering older photos once it shows the quota", async () => {
    // Up to 501 photos: the quota is enforced on uploads, so a member can hold more from before it existed.
    const extra = Array.from({ length: PHOTO_LIMITS.total + 1 - TOTAL }, (_, k) => {
      const i = TOTAL + k;
      return { user_id: member.id, storage_path: `${member.id}/paging-${i}.jpg`, taken_on: dayBefore(i), pose: "front" };
    });
    const { error } = await member.client.from("progress_photos").insert(extra);
    if (error) throw error;

    const belowQuota = await listProgressPhotos(member.client, member.id, photoShowCount(String(PHOTO_PAGE_SIZE * 4)));
    expect(belowQuota.photos).toHaveLength(PHOTO_PAGE_SIZE * 4);
    expect(belowQuota.hasMore).toBe(true);

    const atQuota = await listProgressPhotos(member.client, member.id, photoShowCount(String(PHOTO_PAGE_SIZE * 5)));
    expect(atQuota.photos).toHaveLength(PHOTO_LIMITS.total);
    expect(atQuota.hasMore).toBe(false);
  });
});
