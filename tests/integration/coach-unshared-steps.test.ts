import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestUser, deleteTestUser, grantPlan, serviceClient, stackAvailable, type TestUser } from "./helpers";

const available = await stackAvailable();
const DAY = 86_400_000;

/**
 * Step counts the coach can't see are never treated as days without steps (Phase 5, QC-3). A member allows AI but not
 * the separate sharing of Apple Health / Health Connect data with it (the default). The athlete summary must say those
 * days exist and aren't shared, show none of their figures, and average only the days typed in. On the isolated test
 * database.
 */
describe.skipIf(!available)("steps from a health platform that aren't shared with the coach", async () => {
  const { loadAthleteSnapshot } = await import("@/server/coach/snapshot");
  const { formatAthleteContext } = await import("@/lib/coach/context");

  const svc = serviceClient();
  let u: TestUser;
  const day = (back: number) => new Date(Date.now() - back * DAY).toISOString().slice(0, 10);
  const stepsLines = async () => formatAthleteContext(await loadAthleteSnapshot(u.client, u.id)).split("\n").filter((l) => l.startsWith("Steps:"));
  const setHealthSharing = async (on: boolean) => {
    const { error } = await svc.from("profiles").update({ health_ai_share_consent_at: on ? new Date().toISOString() : null }).eq("id", u.id);
    if (error) throw error;
  };
  // A phone's counts on four of the last 7 days, with figures the summary must never show while they aren't shared.
  const IMPORTED_FIGURES = ["12,345", "12345", "11,111", "11111", "10,987", "10987", "9,876", "9876"];

  beforeAll(async () => {
    u = await createTestUser("unshared-steps");
    await grantPlan(u, "pro");
    const now = new Date().toISOString();
    expect((await svc.from("profiles").update({ ai_data_consent_at: now, health_ai_share_consent_at: null, timezone: "UTC", step_goal: 8000 }).eq("id", u.id)).error).toBeNull();
    const { error } = await svc.from("daily_steps").insert([
      { user_id: u.id, day: day(1), steps: 12_345, source: "apple_health" },
      { user_id: u.id, day: day(2), steps: 11_111, source: "apple_health" },
      { user_id: u.id, day: day(3), steps: 10_987, source: "health_connect" },
      { user_id: u.id, day: day(4), steps: 9_876, source: "apple_health" },
    ]);
    expect(error).toBeNull();
  });

  afterAll(async () => {
    await deleteTestUser(u);
  });

  it("only a phone's days, not shared: the summary says they exist and aren't shared, with none of their figures", async () => {
    const snapshot = await loadAthleteSnapshot(u.client, u.id);
    const text = formatAthleteContext(snapshot);
    expect(text.split("\n")).toContain(
      "Steps: in the last 7 days 4 days of steps from Apple Health or Health Connect aren't shared with the coach, and no other day was entered. Say you can't see their steps, not that none were logged, and don't estimate them; they can turn sharing on under You > Privacy & data.",
    );
    for (const figure of IMPORTED_FIGURES) expect(text).not.toContain(figure);
    expect(snapshot.steps).toEqual([]);
    expect(snapshot.stepDaysNotShared).toBe(4);
  });

  it("a day typed in as well: the average covers that day only and says what it leaves out", async () => {
    expect((await svc.from("daily_steps").insert({ user_id: u.id, day: day(5), steps: 6_000, source: "manual" })).error).toBeNull();
    expect(await stepsLines()).toEqual([
      "Steps: avg 6,000/day over 1 day entered in the app (goal 8,000); in the last 7 days 4 days of steps from Apple Health or Health Connect aren't shared with the coach and aren't in the average.",
    ]);
    const text = formatAthleteContext(await loadAthleteSnapshot(u.client, u.id));
    for (const figure of IMPORTED_FIGURES) expect(text).not.toContain(figure);
  });

  it("with sharing allowed nothing is left out, and the line is as it always was", async () => {
    await setHealthSharing(true);
    try {
      // (12,345 + 11,111 + 10,987 + 9,876 + 6,000) / 5 = 10,063.8, shown as 10,064.
      expect(await stepsLines()).toEqual(["Steps: avg 10,064/day over 5 logged days (goal 8,000)."]);
      const snapshot = await loadAthleteSnapshot(u.client, u.id);
      expect(snapshot.steps).toHaveLength(5);
      expect(snapshot.stepDaysNotShared).toBe(0);
    } finally {
      await setHealthSharing(false);
    }
  });
});
