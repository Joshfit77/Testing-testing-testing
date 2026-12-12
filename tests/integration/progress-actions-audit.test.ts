import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { anonClient, createTestUser, deleteTestUser, exerciseIds, serviceClient, stackAvailable, type TestUser } from "./helpers";
import { initialActionState } from "@/lib/action-state";
import { addDays } from "@/lib/domain/dates";
import { CHALLENGE_SLUG } from "@/data/devotionals";

/**
 * Progress audit, December 2026: server actions against the real local database, signed in as members this file
 * creates. Only the request plumbing (cookies, revalidation) is stubbed.
 * - PROGRESS-5: re-saving a challenge day keeps the day it was checked in on.
 * - PROGRESS-6: the finish screen doesn't celebrate a badge the member was already awarded.
 * - PROGRESS-8: weight and measurement entries dated after the member's today are refused by the server.
 */
let current: SupabaseClient = anonClient();
vi.mock("@/lib/supabase/server", async (original) => ({ ...(await original<typeof import("@/lib/supabase/server")>()), getServerSupabase: async () => current }));
vi.mock("next/headers", () => ({ cookies: async () => ({ getAll: () => [], set: () => {} }), headers: async () => new Headers() }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`NEXT_REDIRECT:${to}`);
  },
}));

const available = await stackAvailable();
const TODAY = new Date().toISOString().slice(0, 10); // profiles below use UTC
const form = (fields: Record<string, string>) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  return fd;
};

describe.skipIf(!available)("progress actions audit", () => {
  const svc = serviceClient();
  const users: TestUser[] = [];
  const make = async (label: string) => {
    const u = await createTestUser(label);
    users.push(u);
    const { error } = await svc.from("profiles").update({ timezone: "UTC", onboarding_completed_at: new Date().toISOString() }).eq("id", u.id);
    if (error) throw error;
    current = u.client;
    return u;
  };
  afterAll(async () => {
    if (users.length) await svc.from("workout_sessions").delete().in("user_id", users.map((u) => u.id));
    await Promise.all(users.map((u) => deleteTestUser(u)));
  });

  describe("challenge check-ins keep their date (PROGRESS-5)", () => {
    let member: TestUser;
    let enrollmentId: string;
    const checkin = async (day: number) => (await svc.from("challenge_checkins").select("checked_on, devotional_done, workout_done, note").eq("enrollment_id", enrollmentId).eq("day_number", day).single()).data;

    beforeAll(async () => {
      member = await make("challenge-date");
      const { data, error } = await svc.from("challenge_enrollments").insert({ user_id: member.id, challenge_slug: CHALLENGE_SLUG, started_on: addDays(TODAY, -3) }).select("id").single();
      if (error) throw error;
      enrollmentId = data.id as string;
      // Day 1 completed on its own day; day 2 had only its workout ticked, two days ago.
      const { error: cErr } = await svc.from("challenge_checkins").insert([
        { enrollment_id: enrollmentId, user_id: member.id, day_number: 1, devotional_done: true, workout_done: true, checked_on: addDays(TODAY, -3) },
        { enrollment_id: enrollmentId, user_id: member.id, day_number: 2, devotional_done: false, workout_done: true, checked_on: addDays(TODAY, -2) },
      ]);
      if (cErr) throw cErr;
    });

    it("adding a reflection to a finished day later keeps the day it was done", async () => {
      const { saveChallengeCheckinAction } = await import("@/server/actions/challenge");
      current = member.client;
      const res = await saveChallengeCheckinAction(initialActionState, form({ enrollmentId, dayNumber: "1", devotionalDone: "on", workoutDone: "on", note: "Thinking back on day 1" }));
      expect(res).toMatchObject({ ok: true });
      expect(await checkin(1)).toEqual({ checked_on: addDays(TODAY, -3), devotional_done: true, workout_done: true, note: "Thinking back on day 1" });
    });

    it("ticking the devotional today dates the day today, the day it was actually done", async () => {
      const { saveChallengeCheckinAction } = await import("@/server/actions/challenge");
      current = member.client;
      expect(await saveChallengeCheckinAction(initialActionState, form({ enrollmentId, dayNumber: "2", devotionalDone: "on", workoutDone: "on" }))).toMatchObject({ ok: true });
      expect(await checkin(2)).toMatchObject({ checked_on: TODAY, devotional_done: true });
    });

    it("a first check-in is dated today", async () => {
      const { saveChallengeCheckinAction } = await import("@/server/actions/challenge");
      current = member.client;
      expect(await saveChallengeCheckinAction(initialActionState, form({ enrollmentId, dayNumber: "3", devotionalDone: "on" }))).toMatchObject({ ok: true });
      expect(await checkin(3)).toMatchObject({ checked_on: TODAY, devotional_done: true, workout_done: false });
    });
  });

  describe("the finish screen celebrates only badges not already awarded (PROGRESS-6)", () => {
    let squat: string;
    beforeAll(async () => {
      squat = (await exerciseIds(["back-squat"]))["back-squat"]!;
      expect(squat).toBeTruthy();
    });
    const finish = async (clientId: string = crypto.randomUUID()) => {
      const { finishWorkoutAction } = await import("@/server/actions/workouts");
      const startedAt = new Date(Date.parse(`${TODAY}T12:00:00Z`) - 3_600_000).toISOString();
      const set = { reps: 5, weightKg: 60, durationSeconds: null, rpe: null, isWarmup: false, completed: true };
      return finishWorkoutAction({
        clientId,
        name: "Leg day",
        userProgramId: null,
        programDayId: null,
        startedAt,
        endedAt: new Date(Date.parse(startedAt) + 1_800_000).toISOString(),
        pausedSeconds: 0,
        notes: "",
        exercises: [{ exerciseId: squat, substitutedFromId: null, notes: "", skipped: false, skipReason: null, sets: [set, set] }],
      });
    };
    const badgeIds = (res: Awaited<ReturnType<typeof finish>>) => (res.ok ? res.data.badges.map((b) => b.id) : ["<finish failed>"]);

    it("a member's first workout still unlocks First Step", async () => {
      await make("badge-new");
      expect(badgeIds(await finish())).toContain("first-workout");
    });

    it("a retried finish (the first reply lost) still shows the badge that workout unlocked", async () => {
      await make("badge-retry");
      const clientId = crypto.randomUUID();
      expect(badgeIds(await finish(clientId))).toContain("first-workout");
      expect(badgeIds(await finish(clientId))).toContain("first-workout");
    });

    it("a member who earned First Step, deleted that workout and trains again is not told it unlocked again", async () => {
      const member = await make("badge-again");
      const { error } = await svc.from("member_awards").insert({ user_id: member.id, award_id: "badge:first-workout", kind: "achievement", level: 1, milestone: "First Step", earned_on: addDays(TODAY, -30) });
      if (error) throw error;
      const ids = badgeIds(await finish());
      expect(ids).not.toContain("<finish failed>");
      expect(ids).not.toContain("first-workout");
    });
  });

  describe("weight and measurements can't be dated in the future (PROGRESS-8)", () => {
    let member: TestUser;
    beforeAll(async () => {
      member = await make("future-date");
    });
    const rows = async (table: string) => ((await svc.from(table).select("recorded_on").eq("user_id", member.id).order("recorded_on")).data ?? []).map((r) => r.recorded_on as string);

    it("refuses a weigh-in dated after today, and still saves today's", async () => {
      const { logWeightAction } = await import("@/server/actions/progress");
      current = member.client;
      const future = await logWeightAction(initialActionState, form({ recordedOn: addDays(TODAY, 1), weight: "80" }));
      expect(future).toMatchObject({ ok: false, fieldErrors: { recordedOn: expect.any(String) } });
      expect(await logWeightAction(initialActionState, form({ recordedOn: "2027-01-15", weight: "80" }))).toMatchObject({ ok: false });
      expect(await logWeightAction(initialActionState, form({ recordedOn: TODAY, weight: "80" }))).toMatchObject({ ok: true });
      expect(await rows("weight_entries")).toEqual([TODAY]);
    });

    it("refuses measurements dated after today, and still saves today's", async () => {
      const { logMeasurementAction } = await import("@/server/actions/progress");
      current = member.client;
      const future = await logMeasurementAction(initialActionState, form({ recordedOn: addDays(TODAY, 1), waist: "80" }));
      expect(future).toMatchObject({ ok: false, fieldErrors: { recordedOn: expect.any(String) } });
      expect(await logMeasurementAction(initialActionState, form({ recordedOn: TODAY, waist: "80" }))).toMatchObject({ ok: true });
      expect(await rows("measurement_entries")).toEqual([TODAY]);
    });
  });
});
