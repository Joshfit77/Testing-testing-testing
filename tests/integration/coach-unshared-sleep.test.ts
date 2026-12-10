import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestUser, deleteTestUser, grantPlan, serviceClient, stackAvailable, type TestUser } from "./helpers";

const available = await stackAvailable();
const DAY = 86_400_000;

/**
 * Sleep the coach can't see is never "no sleep logged" (Phase 5, QC-3). A member allows AI and optional wellness data
 * but not the separate sharing of Apple Health / Health Connect data with the AI (the default). Their nights from a
 * watch are left out of everything the coach reads; every tool must say they exist and aren't shared, never that no
 * sleep was logged, and never that no night was recorded by a wearable. On the isolated test database.
 */
describe.skipIf(!available)("sleep from a health platform that isn't shared with the coach", async () => {
  const { executeCoachTool } = await import("@/server/coach/tools");
  const { loadAthleteSnapshot } = await import("@/server/coach/snapshot");
  const { loadReviewInput } = await import("@/server/services/adaptive-training");
  const { HEALTH_SHARING_OFF_NOTE } = await import("@/lib/domain/health-ai-sharing");

  const svc = serviceClient();
  let u: TestUser;

  const night = (back: number, source: string) => {
    const now = new Date();
    const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 6, 30) - back * DAY);
    const start = new Date(end.getTime() - 7.5 * 3_600_000);
    return {
      id: crypto.randomUUID(),
      user_id: u.id,
      kind: "night",
      started_at: start.toISOString(),
      ended_at: end.toISOString(),
      overlap_until: end.toISOString(),
      timezone: "UTC",
      night_of: end.toISOString().slice(0, 10),
      source,
      ...(source === "manual" ? {} : { source_id: `hk-${crypto.randomUUID()}` }),
    };
  };
  const setHealthSharing = async (on: boolean) => {
    const { error } = await svc.from("profiles").update({ health_ai_share_consent_at: on ? new Date().toISOString() : null }).eq("id", u.id);
    if (error) throw error;
  };
  const call = async (name: string, input: Record<string, unknown>) => {
    const out = await executeCoachTool({ supabase: u.client, userId: u.id, timeZone: "UTC", snapshot: await loadAthleteSnapshot(u.client, u.id), proposal: null }, name, input);
    expect(out.isError, name).toBe(false);
    return { text: out.content, out: JSON.parse(out.content) };
  };
  const tools = async () => ({
    review: await call("get_training_review", {}),
    lift: await call("analyze_lift_progress", { exercise: "bench-press", weeks: null }),
    recovery: await call("get_recovery_summary", { days: null }),
    sleep: await call("get_sleep_summary", { days: 14 }),
  });
  const NONE_LOGGED = /no sleep logged|No nights logged|recorded by a wearable/i;

  beforeAll(async () => {
    u = await createTestUser("unshared-sleep");
    await grantPlan(u, "pro");
    const now = new Date().toISOString();
    expect((await svc.from("profiles").update({ ai_data_consent_at: now, wellness_consent_at: now, health_ai_share_consent_at: null, timezone: "UTC" }).eq("id", u.id)).error).toBeNull();
    // Three nights from a watch, nothing entered by hand (yet).
    for (const row of [night(1, "apple_health"), night(2, "apple_health"), night(3, "health_connect")]) expect((await svc.from("sleep_sessions").insert(row)).error).toBeNull();
  });

  afterAll(async () => deleteTestUser(u));

  it("only a watch's nights, not shared: every tool says they exist and aren't shared, never that none were logged", async () => {
    const { review, lift, recovery, sleep } = await tools();
    for (const [name, r] of Object.entries({ review, lift, recovery, sleep })) {
      expect(r.text, name).not.toMatch(NONE_LOGGED);
      expect(r.out.health_platform_nights_not_shared, name).toBe(3);
      expect(r.out.health_platform_note, name).toBe(HEALTH_SHARING_OFF_NOTE);
    }
    expect(review.out.data_gaps).toContain("Sleep isn't part of this review: in the last two weeks 3 nights from Apple Health, Health Connect or a wearable aren't shared with the coach, and no other night was logged.");
    expect(review.out.recovery.sleep).toBeNull();
    expect(lift.out.missing).toContain("no sleep the coach can see in this window: 3 nights from Apple Health, Health Connect or a wearable aren't shared with the coach, and no other night was logged");
    expect(recovery.out.missing).toContain("no sleep the coach can see in the last 14 days: 3 nights from Apple Health, Health Connect or a wearable aren't shared with the coach, and no other night was logged");
    expect(sleep.out).toMatchObject({ available: true, nights_shared_with_coach: 0 });
    expect(sleep.out).not.toHaveProperty("nights_logged");
    expect(sleep.out.note).toBe("No night you can see in the last 14 days: 3 nights from Apple Health, Health Connect or a wearable aren't shared with the coach, and no other night was logged. Say you can't see their sleep, not that none was logged, and don't estimate it.");
    // The watch's figures themselves never reach the coach.
    for (const r of [review, lift, recovery, sleep]) expect(r.text).not.toMatch(/apple_health|health_connect/);
  });

  it("a night entered by hand as well: the figures cover that night and say what they leave out", async () => {
    expect((await svc.from("sleep_sessions").insert(night(5, "manual"))).error).toBeNull();
    const { review, lift, recovery, sleep } = await tools();
    for (const [name, r] of Object.entries({ review, lift, recovery, sleep })) {
      expect(r.text, name).not.toMatch(NONE_LOGGED);
      expect(r.out.health_platform_nights_not_shared, name).toBe(3);
    }
    expect(review.out.recovery.sleep).toMatchObject({ nights7: 1, avgAsleep7: 450 });
    expect(review.out.data_gaps).toContain("In the last two weeks 3 nights from Apple Health, Health Connect or a wearable aren't shared with the coach, so the sleep figures here cover only nights entered in the app.");
    expect(lift.out.recovery.sleep).toMatchObject({ nights: 1, recorded_nights: 0 });
    expect(lift.out.missing).toContain("in this window 3 nights from Apple Health, Health Connect or a wearable aren't shared with the coach, so the sleep figures cover only nights entered in the app");
    expect(recovery.out.sleep).toMatchObject({ available: true, nights: 1 });
    expect(recovery.out.missing).toContain("in the last 14 days 3 nights from Apple Health, Health Connect or a wearable aren't shared with the coach, so the sleep figures cover only nights entered in the app");
    expect(sleep.out).toMatchObject({ nights_logged: 1, recorded: null });
    expect(sleep.out.data_gaps).toContain("In this window 3 nights from Apple Health, Health Connect or a wearable aren't shared with the coach, so these figures cover only nights entered in the app.");
  });

  it("with sharing allowed nothing is left out, and the member's own review always counts every night", async () => {
    // The member's own review screen: every night, no count of nights left out.
    const own = (await loadReviewInput(u.client, u.id)).input.sleep;
    expect(own?.nights.length).toBe(4);
    expect(own).not.toHaveProperty("notSharedNights");
    await setHealthSharing(true);
    try {
      const { review, lift, recovery, sleep } = await tools();
      for (const [name, r] of Object.entries({ review, lift, recovery, sleep })) {
        expect(r.out, name).not.toHaveProperty("health_platform_nights_not_shared");
        expect(r.text, name).not.toMatch(/aren't shared|isn't shared/);
      }
      expect(review.out.recovery.sleep).toMatchObject({ nights7: 4 });
      expect(sleep.out).toMatchObject({ nights_logged: 4 });
    } finally {
      await setHealthSharing(false);
    }
  });
});
