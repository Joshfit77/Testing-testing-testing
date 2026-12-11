import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestUser, deleteTestUser, serviceClient, stackAvailable, type TestUser } from "./helpers";

/**
 * Migration 108 (Phase 5 limits audit, G1). A billed request given back to the member (a refusal, a cut-off or unreadable
 * answer) is not counted against their requests or money budget, but it still counts toward the per-minute limit and
 * the 20-photos-a-day limit. Before 108 the row was deleted, so a member could repeat billed failures until the app's
 * own daily budget paused AI for everyone.
 *
 * The metering functions are called directly, as the server calls them; no provider is involved.
 */
const available = await stackAvailable();

describe.skipIf(!available)("billed requests given back still count toward the per-minute and photo limits", () => {
  const svc = serviceClient();
  let member: TestUser;

  const reserve = (kind: string, perMinute: number) =>
    svc.rpc("reserve_ai_usage", {
      p_user_id: member.id,
      p_kind: kind,
      p_tier: "fast",
      p_chat_limit: 150,
      p_plan_limit: 4,
      p_smart_limit: 10,
      p_per_minute: perMinute,
      p_estimate_micros: 2_000,
      p_user_budget_micros: 1_400_000,
      p_global_budget_micros: 1_000_000_000,
      p_max_inflight_user: 2,
      p_max_inflight_global: 1_000,
      p_inflight_seconds: 360,
      p_fast_estimate_micros: 3_400,
      p_global_daily_budget_micros: 1_000_000_000,
      p_route_reason: "feature",
    });
  const usageId = (r: { data: unknown }) => String((r.data as { usage_id: string }[] | null)?.[0]?.usage_id);
  // What went wrong (migration 114): left out, a failure is "unknown", one of the system's kinds.
  const giveBack = (id: string, charge: number, failure: string | null = null) => svc.rpc("release_ai_usage", { p_usage_id: id, p_charge_micros: charge, p_failure_kind: failure });
  const clear = async () => {
    await svc.from("ai_usage_events").delete().eq("user_id", member.id);
    await svc.from("ai_returned_requests").delete().eq("user_id", member.id);
  };

  beforeAll(async () => {
    member = await createTestUser("returned-requests");
  });
  afterAll(async () => {
    await clear();
    await deleteTestUser(member);
  });

  it("billed failures given back reach the per-minute limit; the member's request count is untouched", async () => {
    await clear();
    for (let i = 0; i < 3; i++) {
      const r = await reserve("food_explain", 3);
      expect(r.error).toBeNull();
      expect((await giveBack(usageId(r), 1_370)).error).toBeNull();
    }
    const fourth = await reserve("food_explain", 3);
    expect(fourth.error?.message).toContain("ai_rate_limited");
    // Not counted against the member: no usage rows (the monthly count and money budget read these).
    expect((await svc.from("ai_usage_events").select("id").eq("user_id", member.id)).data).toEqual([]);
    const kept = (await svc.from("ai_returned_requests").select("kind, charge_micros").eq("user_id", member.id)).data ?? [];
    expect(kept).toHaveLength(3);
    expect(kept.every((k) => k.kind === "food_explain" && k.charge_micros === 1_370)).toBe(true);
  });

  it("a request given back with no charge is not kept and does not count", async () => {
    await clear();
    for (let i = 0; i < 4; i++) {
      const r = await reserve("food_explain", 3);
      expect(r.error).toBeNull();
      expect((await giveBack(usageId(r), 0)).error).toBeNull();
    }
    expect((await svc.from("ai_returned_requests").select("id").eq("user_id", member.id)).data).toEqual([]);
  });

  it("billed photo failures the member's request caused count toward the 20 photos a day", async () => {
    await clear();
    // Migration 114: only failures the member's request can cause (here, the model declining the photo) count; a
    // photo the system failed on doesn't use one of the 20 (tests/integration/ai-failed-request-protection.test.ts).
    for (let i = 0; i < 20; i++) {
      const r = await reserve("food_photo", 1_000);
      expect(r.error).toBeNull();
      expect((await giveBack(usageId(r), 170, "refused")).error).toBeNull();
    }
    const next = await reserve("food_photo", 1_000);
    expect(next.error?.message).toContain("ai_quota_photo");
    // Other features are not limited by the photo count.
    const other = await reserve("food_explain", 1_000);
    expect(other.error).toBeNull();
    await giveBack(usageId(other), 0);
  });

  it("records older than 25 hours are deleted when a request is reserved; recent ones are kept", async () => {
    await clear();
    const hoursAgo = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();
    const put = await svc.from("ai_returned_requests").insert([
      { user_id: member.id, kind: "food_explain", charge_micros: 900, created_at: hoursAgo(26) },
      { user_id: member.id, kind: "food_photo", charge_micros: 170, created_at: hoursAgo(23) },
    ]);
    expect(put.error).toBeNull();
    const r = await reserve("food_explain", 100);
    expect(r.error).toBeNull();
    await giveBack(usageId(r), 0);
    const left = (await svc.from("ai_returned_requests").select("kind").eq("user_id", member.id)).data ?? [];
    expect(left).toEqual([{ kind: "food_photo" }]);
  });

  it("members can neither read nor write the record", async () => {
    await clear();
    const r = await reserve("food_explain", 100);
    await giveBack(usageId(r), 500);
    const read = await member.client.from("ai_returned_requests").select("id");
    expect(read.data ?? []).toEqual([]);
    const del = await member.client.from("ai_returned_requests").delete().eq("user_id", member.id).select("id");
    expect(del.data ?? []).toEqual([]);
    const write = await member.client.from("ai_returned_requests").insert({ user_id: member.id, kind: "chat", charge_micros: 1 });
    expect(write.error).not.toBeNull();
    expect((await svc.from("ai_returned_requests").select("id").eq("user_id", member.id)).data).toHaveLength(1);
  });
});
