import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestUser, deleteTestUser, stackAvailable, type TestUser } from "./helpers";
import { PHOTO_LIMITS } from "@/lib/domain/progress-photos";

/**
 * Phase 8 R-PROG-3 follow-up: a member who kept more than 500 photos from before the quota could list only the newest
 * 500 ("Show older" stopped at the quota). Beyond the quota the list now pages by position (keyset: taken_on,
 * created_at, id, newest first), a page at a time, so every photo can be reached, viewed and deleted.
 */
const available = await stackAvailable();
const TOTAL = PHOTO_LIMITS.total + 130; // 630: two keyset pages beyond the quota (120 + 10)
const dayBefore = (n: number) => new Date(Date.parse("2026-12-01T12:00:00Z") - n * 86_400_000).toISOString().slice(0, 10);

describe.skipIf(!available)("progress photos beyond the 500-photo quota can be reached", async () => {
  const mod = await import("@/server/services/progress-photos");
  const { listProgressPhotos, PHOTO_PAGE_SIZE } = mod;
  let member: TestUser;
  let other: TestUser;
  let oldestId: string;

  beforeAll(async () => {
    member = await createTestUser("photo-beyond-quota");
    other = await createTestUser("photo-beyond-quota-other");
    const rows = Array.from({ length: TOTAL }, (_, i) => ({ user_id: member.id, storage_path: `${member.id}/bq-${i}.jpg`, taken_on: dayBefore(i), pose: "front" }));
    const ids: { id: string; taken_on: string }[] = [];
    for (let i = 0; i < rows.length; i += 200) {
      const { data, error } = await member.client.from("progress_photos").insert(rows.slice(i, i + 200)).select("id, taken_on");
      if (error) throw error;
      ids.push(...(data as { id: string; taken_on: string }[]));
    }
    oldestId = ids.find((r) => r.taken_on === dayBefore(TOTAL - 1))!.id;
  }, 60_000);
  afterAll(async () => {
    await deleteTestUser(member);
    await deleteTestUser(other);
  });

  it("at the quota the list offers a way to the older photos", async () => {
    const atQuota = await listProgressPhotos(member.client, member.id, PHOTO_LIMITS.total);
    expect(atQuota.photos).toHaveLength(PHOTO_LIMITS.total);
    expect(atQuota.hasMore).toBe(false); // no bigger cumulative page
    expect(typeof atQuota.olderCursor).toBe("string");
  });

  it("following the older pages reaches every photo exactly once, ending at the earliest", async () => {
    const first = await listProgressPhotos(member.client, member.id, PHOTO_LIMITS.total);
    const seen = new Set(first.photos.map((p) => p.id));
    let cursor = mod.parsePhotoCursor(first.olderCursor ?? undefined);
    let pages = 0;
    let last = first.photos.at(-1)!;
    while (cursor) {
      const page = await listProgressPhotos(member.client, member.id, PHOTO_PAGE_SIZE, cursor);
      expect(page.photos.length).toBeLessThanOrEqual(PHOTO_PAGE_SIZE);
      for (const p of page.photos) {
        expect(seen.has(p.id)).toBe(false);
        expect(p.takenOn <= last.takenOn).toBe(true);
        seen.add(p.id);
        last = p;
      }
      cursor = mod.parsePhotoCursor(page.olderCursor ?? undefined);
      if (++pages > 5) throw new Error("paging did not end");
    }
    expect(pages).toBe(2);
    expect(seen.size).toBe(TOTAL);
    expect(last.id).toBe(oldestId);
  });

  it("a cursor never shows another member's photos (row-level security still applies)", async () => {
    const first = await listProgressPhotos(member.client, member.id, PHOTO_LIMITS.total);
    const cursor = mod.parsePhotoCursor(first.olderCursor ?? undefined)!;
    const page = await listProgressPhotos(other.client, other.id, PHOTO_PAGE_SIZE, cursor);
    expect(page.photos).toHaveLength(0);
  });

  it("a malformed or hostile cursor from the address is ignored, never passed into the query", () => {
    for (const bad of [undefined, "", "x", "2026-01-01~not-a-time~not-a-uuid", "2026-01-01~2026-01-01T00:00:00Z~11111111-1111-1111-1111-111111111111),user_id.neq.x", "2026-13-45~2026-01-01T00:00:00Z~11111111-1111-1111-1111-111111111111"]) {
      expect(mod.parsePhotoCursor(bad)).toBeNull();
    }
    const ok = mod.parsePhotoCursor("2026-01-01~2026-01-01T10:00:00.123456+00:00~11111111-1111-4111-8111-111111111111");
    expect(ok).not.toBeNull();
    expect(mod.parsePhotoCursor(mod.encodePhotoCursor(ok!))).toEqual(ok);
  });
});
