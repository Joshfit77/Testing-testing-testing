import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createTestUser, deleteTestUser, serviceClient, stackAvailable, type TestUser } from "./helpers";

/**
 * Faith audit findings FAITH-1…5 (2026-12-12), against the real database. Every case touches only the accounts it
 * creates; the journey case settles only its own journey (through the member's own faith_journey_settle_mine, at the
 * real time), never the app-wide job.
 */

let current: SupabaseClient;
vi.mock("@/lib/supabase/server", async (original) => ({ ...(await original<typeof import("@/lib/supabase/server")>()), getServerSupabase: async () => current }));
vi.mock("next/headers", () => ({ cookies: async () => ({ getAll: () => [], set: () => {}, delete: () => {} }), headers: async () => new Headers() }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`NEXT_REDIRECT:${to}`);
  },
  useRouter: () => ({ refresh: () => {}, push: () => {}, replace: () => {} }),
  usePathname: () => "/faith",
  useSearchParams: () => new URLSearchParams(),
}));

const available = await stackAvailable();
const svc = serviceClient();

describe.skipIf(!available)("Faith audit fixes", () => {
  let u: TestUser;

  beforeAll(async () => {
    u = await createTestUser("faith-audit");
    current = u.client;
  });
  afterAll(async () => {
    await deleteTestUser(u);
  });

  it("FAITH-1: an archived prayer is left out of the Faith tab's recent prayers and the journal count", async () => {
    const { loadRecentJournal } = await import("@/server/services/faith");
    const insert = async (entry_date: string, body: string) => {
      const { data, error } = await u.client.from("faith_journal_entries").insert({ user_id: u.id, entry_date, kind: "daily", body }).select("id").single();
      if (error) throw error;
      return data.id as string;
    };
    const kept = await insert("2026-12-01", "Kept prayer");
    const archived = await insert("2026-12-02", "A prayer I archived");
    const { error } = await u.client.from("faith_journal_entries").update({ archived_at: new Date().toISOString() }).eq("id", archived);
    if (error) throw error;

    const recent = await loadRecentJournal(u.client, u.id);
    expect(recent.entries.map((e) => e.id)).toEqual([kept]);
    expect(recent.count).toBe(1);
  });

  it("FAITH-2: a verse the BSB leaves out of its main text can't be saved to memory", async () => {
    const { addMemoryByReferenceAction, addMemoryVerseAction } = await import("@/server/actions/bible");
    for (const reference of ["Acts 8:37", "Matthew 18:11", "John 5:4"]) {
      const fd = new FormData();
      fd.set("reference", reference);
      expect(await addMemoryByReferenceAction({ ok: false }, fd)).toEqual({ ok: false, message: "That verse isn't in the BSB main text." });
    }
    expect(await addMemoryVerseAction("ACT", 8, 37, 37)).toEqual({ ok: false, error: "That verse isn't in the BSB main text." });
    const { count } = await svc.from("scripture_memory").select("id", { count: "exact", head: true }).eq("user_id", u.id);
    expect(count).toBe(0);

    // A run that includes such a verse but has text around it is still a passage worth learning.
    expect(await addMemoryVerseAction("ACT", 8, 36, 38)).toEqual({ ok: true });
    const fd = new FormData();
    fd.set("reference", "Acts 8:36");
    expect(await addMemoryByReferenceAction({ ok: false }, fd)).toEqual({ ok: true, message: "Acts 8:36 saved." });
  });

  it("FAITH-3: changing the text size keeps an existing reading position", async () => {
    const { recordChapterViewAction, setFontScaleAction } = await import("@/server/actions/bible");
    await svc.from("bible_reading_state").delete().eq("user_id", u.id);

    // A member with no saved state yet: the text size is saved with the chapter on screen.
    expect(await setFontScaleAction(1.1, "JHN", 3)).toEqual({ ok: true });
    let { data } = await svc.from("bible_reading_state").select("book_id, chapter, font_scale").eq("user_id", u.id).single();
    expect(data).toEqual({ book_id: "JHN", chapter: 3, font_scale: 1.1 });

    // Reading Romans 8, then peeking at Isaiah 53 from Biblical AI and enlarging the text there.
    expect(await recordChapterViewAction("ROM", 8, 28)).toEqual({ ok: true });
    expect(await setFontScaleAction(1.3, "ISA", 53)).toEqual({ ok: true });
    ({ data } = await svc.from("bible_reading_state").select("book_id, chapter, verse, font_scale").eq("user_id", u.id).single());
    expect(data).toEqual({ book_id: "ROM", chapter: 8, verse: 28, font_scale: 1.3 });
  });

  it("FAITH-4: a past journey shows the local date it ended, not the UTC one", async () => {
    const { loadPastJourneys } = await import("@/server/services/journeys");
    const { PastJourneys } = await import("@/components/faith/past-journeys");
    // Ended at 6:30 pm on December 10 in Los Angeles, which is 02:30 on December 11 in UTC.
    const { error } = await svc
      .from("faith_journeys")
      .insert({ user_id: u.id, plan_kind: "gospels", duration_days: 30, start_on: "2026-11-01", status: "ended", ended_at: "2026-12-11T02:30:00Z", timezone: "America/Los_Angeles" });
    if (error) throw error;

    const past = await loadPastJourneys(u.client, u.id, "America/Los_Angeles");
    const html = renderToStaticMarkup(createElement(PastJourneys, { past }));
    expect(html).toContain("ended Thursday, December 10");
    expect(html).not.toContain("December 11");
  });

  it("FAITH-5: an unfinished journey whose last day has passed reads as wrapping up, not as not started", async () => {
    const { addDays, isoDateInTz } = await import("@/lib/domain/dates");
    const { loadActiveJourney } = await import("@/server/services/journeys");
    const { TodayCard } = await import("@/components/faith/today-card");
    // A fixed-offset zone where it is now between 1 and 3 a.m.: after the last day's midnight, before settlement
    // (local midnight + 3 hours of offline grace) has looked at that day.
    const offset = (() => {
      const o = 1 - new Date().getUTCHours();
      return o < -12 ? o + 24 : o;
    })();
    const tz = offset === 0 ? "Etc/GMT" : offset > 0 ? `Etc/GMT-${offset}` : `Etc/GMT+${-offset}`;
    const today = isoDateInTz(new Date(), tz);
    const start = addDays(today, -30);
    await svc.from("profiles").update({ timezone: tz }).eq("id", u.id);
    const { data: j, error } = await svc.from("faith_journeys").insert({ user_id: u.id, plan_kind: "gospels", duration_days: 30, start_on: start, timezone: tz }).select("id").single();
    if (error) throw error;
    await svc.from("faith_journey_attempts").insert({ journey_id: j.id, user_id: u.id, attempt_number: 1, started_on: start });
    // Days 1–29 complete; Day 30 (yesterday, local) was missed.
    const done = new Date(Date.now() - 40 * 86_400_000).toISOString();
    const rows = Array.from({ length: 29 }, (_, i) => ({ journey_id: j.id, user_id: u.id, check_date: addDays(start, i), reading_day: i + 1, reading_completed_at: done, prayer_completed_at: done }));
    const ins = await svc.from("faith_journey_checkins").insert(rows);
    if (ins.error) throw ins.error;

    const view = await loadActiveJourney(u.client, u.id, tz);
    expect(view).not.toBeNull();
    expect(view!.status).toBe("active");
    expect(view!.day).toBeNull();

    const goals = {
      today,
      challenge: { text: "Pray for a neighbour.", reference: "Romans 12:12", verseText: null, verseParts: null, done: false },
      fitness: { kind: "none", programName: null, sessionName: null, minutes: null, workoutDone: false, marked: false },
    } as unknown as import("@/server/services/daily-goals").DailyGoals;
    const html = renderToStaticMarkup(createElement(TodayCard, { userId: u.id, journey: view, goals }));
    expect(html).not.toContain("Begins");
    expect(html).not.toContain("Day 1&#x27;s reading");
    expect(html).not.toContain("Day 1’s reading");
    expect(html).toContain("Last day has passed");
    expect(view!.finishing).toBe(true);
  });
});
