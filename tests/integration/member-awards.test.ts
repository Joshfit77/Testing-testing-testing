import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { anonClient, createTestUser, deleteTestUser, serviceClient, stackAvailable, type TestUser } from "./helpers";

/**
 * Permanent awards (founder decision C, Phase 2; migration 105) against the real local database.
 *
 * An award the member's own history has earned is recorded once and then stays unlocked when that history is deleted.
 * Members cannot write the table; only what the server's calculation produced is ever recorded. Activity entered in
 * bulk and back-dated shows as progress but is not made permanent. Existing members keep what they earned through a
 * backfill that can be run again safely.
 */
const available = await stackAvailable();
const TODAY = new Date().toISOString().slice(0, 10);
// Noon UTC, `n` days before today: the same whatever the hour the tests run at. (Taken from the clock, a run between
// 04:00 and 07:00 UTC gave every workout an early-morning start, which also earns Early Bird, and the lists below
// did not match.)
const dayBefore = (n: number) => new Date(Date.parse(`${TODAY}T12:00:00Z`) - n * 86_400_000).toISOString();

describe.skipIf(!available)("permanent awards", async () => {
  const { getMemberAwards, backfillMemberAwards, loadStoredAwards } = await import("@/server/services/awards");
  const svc = serviceClient();
  let honest: TestUser;
  let bulk: TestUser;
  let other: TestUser;
  let dormant: TestUser;

  /** `n` completed workouts. `entered(i)` is when the server "created" row i: spread over days, or all at once. */
  const workouts = async (u: TestUser, n: number, entered: (i: number) => string) => {
    const rows = Array.from({ length: n }, (_, i) => ({
      user_id: u.id,
      client_id: crypto.randomUUID(),
      name: `Session ${i + 1}`,
      status: "completed",
      started_at: dayBefore(n - i),
      ended_at: new Date(Date.parse(dayBefore(n - i)) + 3_600_000).toISOString(),
      total_volume_kg: 1000,
      created_at: entered(i),
    }));
    const { error } = await svc.from("workout_sessions").insert(rows);
    if (error) throw error;
  };
  const rowsOf = async (id: string) => ((await svc.from("member_awards").select("award_id, kind, level, milestone, earned_on, rule_version").eq("user_id", id).order("award_id")).data ?? []) as { award_id: string; kind: string; level: number | null; milestone: string; earned_on: string; rule_version: number }[];
  const view = (u: TestUser) => getMemberAwards(u.client, u.id, "UTC", TODAY);
  const badge = (v: Awaited<ReturnType<typeof view>>, id: string) => v.badges.find((b) => b.id === id)!;
  const fitness = (v: Awaited<ReturnType<typeof view>>) => v.ranks.find((p) => p.category === "fitness")!;

  beforeAll(async () => {
    [honest, bulk, other, dormant] = await Promise.all([createTestUser("aw-honest"), createTestUser("aw-bulk"), createTestUser("aw-other"), createTestUser("aw-dormant")]);
    await svc.from("profiles").update({ timezone: "UTC", onboarding_completed_at: new Date().toISOString() }).in("id", [honest.id, bulk.id, other.id, dormant.id]);
    // A member who logged ten workouts over ten days; one who entered twelve back-dated workouts this minute; and one
    // with eleven honest workouts who has not opened the app since the release.
    await workouts(honest, 10, (i) => dayBefore(10 - i));
    await workouts(bulk, 12, () => new Date().toISOString());
    await workouts(dormant, 11, (i) => dayBefore(11 - i));
  });
  afterAll(async () => Promise.all([honest, bulk, other, dormant].map((u) => deleteTestUser(u))));

  it("records what a member has earned the first time their awards are shown", async () => {
    expect(await rowsOf(honest.id)).toEqual([]);
    const v = await view(honest);
    expect(badge(v, "workouts-10").earned).toBe(true);
    expect(fitness(v).current?.level).toBe(2);
    const rows = await rowsOf(honest.id);
    expect(rows.map((r) => r.award_id)).toEqual(["badge:first-workout", "badge:workouts-10", "rank:fitness:1", "rank:fitness:2"]);
    expect(rows.find((r) => r.award_id === "badge:workouts-10")).toMatchObject({ kind: "achievement", level: 1, milestone: "Showing Up", rule_version: 1 });
    expect(rows.find((r) => r.award_id === "rank:fitness:2")).toMatchObject({ kind: "rank", level: 2, milestone: "Faithful: 10 workouts" });
    // The date is the day the tenth workout happened, not the day it was recorded.
    expect(rows.find((r) => r.award_id === "badge:workouts-10")!.earned_on).toBe(dayBefore(1).slice(0, 10));
  });

  it("never records an award twice: showing them again, or twice at once, adds nothing and keeps the first date", async () => {
    const before = await rowsOf(honest.id);
    await Promise.all([view(honest), view(honest), view(honest)]);
    await view(honest);
    expect(await rowsOf(honest.id)).toEqual(before);
    // The database itself refuses a second row for the same award.
    const dup = await svc.from("member_awards").insert({ user_id: honest.id, award_id: "badge:workouts-10", kind: "achievement", level: 1, milestone: "Showing Up", earned_on: "2020-01-01" });
    expect(dup.error?.code).toBe("23505");
  });

  it("keeps awards unlocked after the workouts behind them are deleted, while progress goes back to what is really there", async () => {
    const del = await honest.client.from("workout_sessions").delete().eq("user_id", honest.id).select("id");
    expect(del.data).toHaveLength(10);
    const v = await view(honest);
    expect(v.stats.workouts).toEqual([]);
    expect(badge(v, "workouts-10")).toMatchObject({ earned: true, current: 0, target: 10 });
    expect(badge(v, "first-workout").earned).toBe(true);
    // Something never earned is still not earned.
    expect(badge(v, "workouts-25").earned).toBe(false);
    const f = fitness(v);
    expect(f.count).toBe(0);
    expect(f.current).toMatchObject({ level: 2, earned: true });
    expect(f.next).toMatchObject({ level: 3, earned: false });
    expect(f.percentToNext).toBe(0);
    expect((await rowsOf(honest.id)).map((r) => r.award_id)).toEqual(["badge:first-workout", "badge:workouts-10", "rank:fitness:1", "rank:fitness:2"]);
  });

  it("does not make bulk, back-dated entries permanent: they show as progress, and go when they are deleted", async () => {
    const v = await view(bulk);
    // Twelve workouts are in the history, so the screens show them...
    expect(badge(v, "workouts-10").earned).toBe(true);
    // ...but all twelve were entered on one day, so only three count as evidence: the first-workout awards alone.
    expect((await rowsOf(bulk.id)).map((r) => r.award_id)).toEqual(["badge:first-workout", "rank:fitness:1"]);
    await bulk.client.from("workout_sessions").delete().eq("user_id", bulk.id);
    const after = await view(bulk);
    expect(badge(after, "workouts-10").earned).toBe(false);
    expect(badge(after, "first-workout").earned).toBe(true);
    expect(fitness(after).current?.level).toBe(1);
  });

  it("a member cannot forge the evidence: the day a record was written is the server's, on insert and on update", async () => {
    // Entered now, claimed to have been written two years ago.
    const forged = await other.client
      .from("workout_sessions")
      .insert({ user_id: other.id, client_id: crypto.randomUUID(), name: "Forged", status: "completed", started_at: "2024-12-01T10:00:00Z", ended_at: "2024-12-01T11:00:00Z", created_at: "2024-12-01T10:00:00Z" })
      .select("id, created_at")
      .single();
    expect(forged.error).toBeNull();
    expect(forged.data!.created_at.slice(0, 10)).toBe(TODAY);
    const moved = await other.client.from("workout_sessions").update({ created_at: "2024-12-01T10:00:00Z", name: "Renamed" }).eq("id", forged.data!.id).select("name, created_at").single();
    expect(moved.error).toBeNull();
    expect(moved.data).toMatchObject({ name: "Renamed" });
    expect(moved.data!.created_at.slice(0, 10)).toBe(TODAY);
    // The same for a daily practice check-in (the column is new) and a weigh-in.
    const weigh = await other.client.from("weight_entries").insert({ user_id: other.id, recorded_on: "2024-12-01", weight_kg: 80, created_at: "2024-12-01T08:00:00Z" }).select("created_at").single();
    expect(weigh.error).toBeNull();
    expect(weigh.data!.created_at.slice(0, 10)).toBe(TODAY);
    await svc.from("workout_sessions").delete().eq("user_id", other.id);
    await svc.from("weight_entries").delete().eq("user_id", other.id);
    await svc.from("member_awards").delete().eq("user_id", other.id);
  });

  it("cannot be written by the member: no inserting an award, changing its date or deleting it", async () => {
    const plant = await honest.client.from("member_awards").insert({ user_id: honest.id, award_id: "rank:fitness:9", kind: "rank", level: 9, milestone: "Conqueror: 600 workouts", earned_on: TODAY });
    expect(plant.error?.code).toBe("42501");
    const change = await honest.client.from("member_awards").update({ earned_on: "2020-01-01" }).eq("user_id", honest.id).select("award_id");
    expect(change.error?.code ?? (change.data?.length === 0 ? "none-changed" : "changed")).toMatch(/42501|none-changed/);
    const remove = await honest.client.from("member_awards").delete().eq("user_id", honest.id).select("award_id");
    expect(remove.error?.code ?? (remove.data?.length === 0 ? "none-removed" : "removed")).toMatch(/42501|none-removed/);
    expect((await rowsOf(honest.id)).map((r) => r.award_id)).toEqual(["badge:first-workout", "badge:workouts-10", "rank:fitness:1", "rank:fitness:2"]);
    expect((await rowsOf(honest.id)).every((r) => r.earned_on !== "2020-01-01")).toBe(true);
  });

  it("is private: a member reads their own awards and nobody else's; a signed-out visitor reads none", async () => {
    expect((await loadStoredAwards(honest.client, honest.id)).map((a) => a.awardId).sort()).toEqual(["badge:first-workout", "badge:workouts-10", "rank:fitness:1", "rank:fitness:2"]);
    expect(await loadStoredAwards(other.client, honest.id)).toEqual([]);
    expect((await other.client.from("member_awards").select("*")).data).toEqual([]);
    const anon = await anonClient().from("member_awards").select("*");
    expect(anon.data ?? []).toEqual([]);
  });

  it("refuses rows that are not awards, even from the server", async () => {
    for (const bad of [
      { award_id: "anything", kind: "rank", level: 1, milestone: "x", earned_on: TODAY },
      { award_id: "rank:fitness:1", kind: "gift", level: 1, milestone: "x", earned_on: TODAY },
      { award_id: "rank:fitness:2", kind: "rank", level: 12, milestone: "x", earned_on: TODAY },
      { award_id: "badge:food-7", kind: "achievement", level: 1, milestone: "", earned_on: TODAY },
    ]) {
      const res = await svc.from("member_awards").insert({ user_id: other.id, ...bad });
      expect(res.error?.code, JSON.stringify(bad)).toBe("23514");
    }
    expect(await rowsOf(other.id)).toEqual([]);
  });

  it("backfill: existing members keep what they earned without opening the app, and running it again changes nothing", async () => {
    expect(await rowsOf(dormant.id)).toEqual([]);
    const dry = await backfillMemberAwards({ dryRun: true, onlyUserIds: [dormant.id] });
    expect(dry).toMatchObject({ members: 1, membersAwarded: 1, awardsRecorded: 4, failed: 0 });
    expect(await rowsOf(dormant.id)).toEqual([]);
    const first = await backfillMemberAwards({ onlyUserIds: [dormant.id, other.id] });
    expect(first).toMatchObject({ members: 2, membersAwarded: 1, awardsRecorded: 4, failed: 0 });
    const rows = await rowsOf(dormant.id);
    expect(rows.map((r) => r.award_id)).toEqual(["badge:first-workout", "badge:workouts-10", "rank:fitness:1", "rank:fitness:2"]);
    const again = await backfillMemberAwards({ onlyUserIds: [dormant.id, other.id] });
    expect(again).toMatchObject({ members: 2, membersAwarded: 0, awardsRecorded: 0, failed: 0 });
    expect(await rowsOf(dormant.id)).toEqual(rows);
    // A member with no history gets nothing.
    expect(await rowsOf(other.id)).toEqual([]);
  });

  it("is deleted with the account", async () => {
    const temp = await createTestUser("aw-temp");
    await svc.from("member_awards").insert({ user_id: temp.id, award_id: "badge:first-workout", kind: "achievement", level: 1, milestone: "First Step", earned_on: TODAY });
    expect(await rowsOf(temp.id)).toHaveLength(1);
    await deleteTestUser(temp);
    expect(await rowsOf(temp.id)).toEqual([]);
  });
});
