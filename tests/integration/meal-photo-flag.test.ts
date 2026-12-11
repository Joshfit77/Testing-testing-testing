import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { anonClient, createTestUser, deleteTestUser, grantPlan, serviceClient, setFeatureFlag, stackAvailable, type TestUser } from "./helpers";

/**
 * Meal photo is behind the strict `meal_photo` feature flag (migration 102), off by default until the
 * intellectual-property review is done. Off: the analysis route and the save action refuse everyone, before the plan
 * is read or the upload parsed, and nothing is written. On: exactly as before, which includes the Pro gate. Only an
 * administrator can change the flag. Nothing here reaches an AI provider (a slip would hit a closed port).
 */
let current: SupabaseClient;
vi.mock("@/lib/supabase/server", async (original) => ({ ...(await original<typeof import("@/lib/supabase/server")>()), getServerSupabase: async () => current }));
vi.mock("next/headers", () => ({ cookies: async () => ({ getAll: () => [], set: () => {} }), headers: async () => new Headers() }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
process.env.ANTHROPIC_BASE_URL = "http://127.0.0.1:9";
delete process.env.DEMO_MODE;

const available = await stackAvailable();

// A file with a PNG signature and nothing decodable after it: a server that reads and decodes the upload answers 415.
const UNDECODABLE_PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const ITEMS = [{ kind: "estimate", name: "Grilled chicken breast", portion: "a palm-sized fillet", grams: 150, calories: 248, protein_g: 46, carbs_g: 0, fat_g: 5.4 }];

describe.skipIf(!available)("meal photo behind the meal_photo flag", () => {
  const svc = serviceClient();
  let pro: TestUser;
  let free: TestUser;
  let restoreFlag: () => Promise<void>;
  const token = async (u: TestUser) => (await u.client.auth.getSession()).data.session!.access_token;
  const flag = async (enabled: boolean) => {
    const { error } = await svc.from("feature_flags").update({ enabled }).eq("key", "meal_photo");
    if (error) throw error;
  };
  const upload = async (u: TestUser) => {
    const { POST } = await import("@/app/api/ai/food-photo/route");
    const form = new FormData();
    form.append("photo", new Blob([UNDECODABLE_PNG], { type: "image/png" }), "meal.png");
    const built = new Request("http://localhost:3000/api/ai/food-photo", { method: "POST", body: form });
    const body = await built.arrayBuffer();
    const res = await POST(new NextRequest(built.url, { method: "POST", headers: { authorization: `Bearer ${await token(u)}`, "content-type": built.headers.get("content-type")!, "content-length": String(body.byteLength) }, body }));
    return { status: res.status, body: (await res.json()) as { error?: string; message?: string } };
  };
  const save = async (u: TestUser, clientId: string) => {
    current = u.client;
    const { logFoodPhotoItemsAction } = await import("@/server/actions/food-photo");
    return logFoodPhotoItemsAction({ date: "2026-11-20", mealType: "lunch", clientId, items: ITEMS });
  };
  const photoRows = async (u: TestUser) => (await svc.from("meal_items").select("id", { count: "exact", head: true }).eq("user_id", u.id).eq("source", "photo")).count ?? 0;
  const usage = async (u: TestUser) => (await svc.from("ai_usage_events").select("id", { count: "exact", head: true }).eq("user_id", u.id)).count ?? 0;

  beforeAll(async () => {
    // Whatever state the database is in (the private preview switches the flag on), it is put back afterwards.
    restoreFlag = await setFeatureFlag("meal_photo", false);
    [pro, free] = await Promise.all([createTestUser("mealphoto-pro"), createTestUser("mealphoto-free")]);
    await grantPlan(pro, "pro");
    const now = new Date().toISOString();
    // Both have completed onboarding and given both consents: only the flag (and, for Free, the plan) can refuse.
    await svc.from("profiles").update({ onboarding_completed_at: now, ai_data_consent_at: now, food_photo_consent_at: now, timezone: "UTC" }).in("id", [pro.id, free.id]);
  });
  afterAll(async () => {
    await Promise.all([deleteTestUser(pro), deleteTestUser(free)]);
    await restoreFlag?.();
  });

  it("the flag exists after the migrations, and only an administrator can change it", async () => {
    const { data } = await svc.from("feature_flags").select("key, enabled, description").eq("key", "meal_photo").single();
    expect(data).toMatchObject({ key: "meal_photo", enabled: false });
    expect(data!.description).toContain("intellectual-property review");
    // A member (even Pro) can read it but not switch it on; a signed-out visitor can do neither (migration 117).
    await pro.client.from("feature_flags").update({ enabled: true }).eq("key", "meal_photo");
    await anonClient().from("feature_flags").update({ enabled: true }).eq("key", "meal_photo");
    expect((await pro.client.from("feature_flags").insert({ key: "meal_photo_2", enabled: true, description: "x" })).error).not.toBeNull();
    expect((await svc.from("feature_flags").select("enabled").eq("key", "meal_photo").single()).data?.enabled).toBe(false);
  });

  it("off: the analysis route refuses a Pro member who has agreed to everything, before the upload is read", async () => {
    const { mealPhotoFlagOn } = await import("@/server/meal-photo");
    expect(await mealPhotoFlagOn()).toBe(false);
    const res = await upload(pro);
    // 415 would mean the photo was parsed and decoded; 403 or 429 that the plan or allowance was consulted first.
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: "not_available", message: "Meal photo isn't available." });
    expect((await upload(free)).status).toBe(404);
    expect(await usage(pro)).toBe(0);
  });

  it("off: the save action refuses and writes nothing, even with a well-formed, reviewed meal", async () => {
    const res = await save(pro, crypto.randomUUID());
    expect(res).toEqual({ ok: false, error: "Meal photo isn't available." });
    expect(await photoRows(pro)).toBe(0);
    expect((await svc.from("meals").select("id", { count: "exact", head: true }).eq("user_id", pro.id)).count).toBe(0);
  });

  it("off: withdrawing or giving the photo consent still works (label photos use the same consent)", async () => {
    current = pro.client;
    const { setFoodPhotoConsentAction } = await import("@/server/actions/food-photo");
    expect((await setFoodPhotoConsentAction(false)).ok).toBe(true);
    expect((await svc.from("profiles").select("food_photo_consent_at").eq("id", pro.id).single()).data?.food_photo_consent_at).toBeNull();
    expect((await setFoodPhotoConsentAction(true)).ok).toBe(true);
    expect((await svc.from("profiles").select("food_photo_consent_at").eq("id", pro.id).single()).data?.food_photo_consent_at).not.toBeNull();
  });

  it("on: it works as before for Pro, and Free is still refused for the plan", async () => {
    await flag(true);
    try {
      const { mealPhotoFlagOn } = await import("@/server/meal-photo");
      expect(await mealPhotoFlagOn()).toBe(true);
      // The route now gets as far as reading the upload for Pro (an undecodable file is 415), and Free is refused on the plan.
      const proUpload = await upload(pro);
      expect(proUpload.status).toBe(415);
      expect(proUpload.body.error).toBe("invalid_image");
      const freeUpload = await upload(free);
      expect(freeUpload.status).toBe(403);
      expect(freeUpload.body.error).toBe("not_entitled");

      const id = crypto.randomUUID();
      expect(await save(pro, id)).toEqual({ ok: true, message: "Added 1 item to lunch." });
      // Sent twice (a retry): still one row.
      expect((await save(pro, id)).ok).toBe(true);
      expect(await photoRows(pro)).toBe(1);
      const { data: row } = await svc.from("meal_items").select("name, calories, is_estimate, source, amount_label").eq("user_id", pro.id).eq("source", "photo").single();
      expect(row).toMatchObject({ name: "Grilled chicken breast", calories: 248, is_estimate: true, source: "photo", amount_label: "a palm-sized fillet (estimated from a photo)" });

      const refused = await save(free, crypto.randomUUID());
      expect(refused).toEqual({ ok: false, error: "Food photo analysis is included with Pro." });
      expect(await photoRows(free)).toBe(0);
    } finally {
      await flag(false);
    }
  });

  it("a missing flag row means off (strict), not on", async () => {
    const { data: before } = await svc.from("feature_flags").select("key, enabled, description").eq("key", "meal_photo").single();
    await svc.from("feature_flags").delete().eq("key", "meal_photo");
    try {
      const { mealPhotoFlagOn } = await import("@/server/meal-photo");
      expect(await mealPhotoFlagOn()).toBe(false);
      expect((await upload(pro)).status).toBe(404);
    } finally {
      const { error } = await svc.from("feature_flags").upsert(before!, { onConflict: "key" });
      if (error) throw error;
    }
  });
});
