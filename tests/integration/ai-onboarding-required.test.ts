import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { startMockMessagesApi, type MockAnswer, type MockApi, type MockRequestBody } from "../../scripts/ai-eval/mock-api";
import { createTestUser, deleteTestUser, grantPlan, serviceClient, setFeatureFlag, snapshotAiBudgets, stackAvailable, TEST_USER_BIRTH_YEAR, type TestUser } from "./helpers";

/**
 * Every AI feature refuses a member who hasn't finished setting up their profile (onboarding completed, with an age on
 * file), at every entry point a member can reach, driven through its real server code the way the app calls it: the
 * coach chat (route), Biblical AI's question route and study action, the meal and label photo routes, the meal-plan and
 * "Ask AI about this food" actions and the weekly report (as the scheduled job makes it). Nothing is sent to the AI and
 * nothing is counted. Each refusal is paired with a positive control: the same member, once their profile is finished,
 * reaches the provider (a local stand-in that records every request; nothing here can reach a real provider).
 *
 * Crisis guidance still comes first: a member in crisis who hasn't finished onboarding gets the same crisis help as
 * today, in front of the refusal.
 */
let current: SupabaseClient;
vi.mock("@/lib/supabase/server", async (original) => ({ ...(await original<typeof import("@/lib/supabase/server")>()), getServerSupabase: async () => current }));
vi.mock("next/headers", () => ({ cookies: async () => ({ getAll: () => [], set: () => {} }), headers: async () => new Headers() }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`NEXT_REDIRECT:${to}`);
  },
}));
// The Open Food Facts lookup (a public product record) is stubbed; it is not what is under test.
vi.mock("@/server/services/food-quality", async (original) => {
  const mod = await original<typeof import("@/server/services/food-quality")>();
  const { normalizeQualityProduct } = await import("@/lib/food-quality");
  const code = "3017620422003";
  const quality = normalizeQualityProduct(
    { status: 1, code, product: { code, product_name: "Onboarding Test Cereal", brands: "Test Co", categories_tags: ["en:breakfast-cereals"], nutriments: { "energy-kcal_100g": 380, proteins_100g: 9, carbohydrates_100g: 70, fat_100g: 6, sugars_100g: 20, salt_100g: 0.5 } } },
    code,
  );
  return { ...mod, getQualityProduct: async () => (quality ? { quality, diary: null } : null), searchCategory: async () => ({ status: "ok", candidates: [] }) };
});

/** Scripted stand-in answers by request shape (none is model output). Only whether a request arrives matters here. */
function answer(body: MockRequestBody): MockAnswer {
  const system = JSON.stringify(body.system ?? "");
  const json = (v: unknown): MockAnswer => ({ blocks: [{ type: "text", text: JSON.stringify(v) }] });
  if (body.tools?.some((t) => (t as { name?: string }).name === "submit_plan")) return { blocks: [{ type: "text", text: "No plan." }] };
  if (body.output_config?.format) {
    if (system.includes("weekly fitness report")) return json({ wentWell: ["You trained."], toImprove: [], recovery: [], recommendations: ["Train.", "Eat.", "Sleep."] });
    if (system.includes("transcribe the text printed on a food label")) return json({ is_label: false, legibility: "unreadable" });
    if (system.includes("estimate the nutrition of a meal")) return json({ is_food: false, photo_quality: "unclear", packaged: false, summary: "", items: [], questions: [] });
    if (system.includes("explain a packaged food")) return json({ summary: "It fits.", fits: [], watch_outs: [], uncertainties: [] });
    return json({ summary: "A simple plan.", days: [], assumptions: [] });
  }
  return { blocks: [{ type: "text", text: "Keep the bar over mid-foot." }] };
}
const api: MockApi = await startMockMessagesApi((body) => answer(body));
process.env.ANTHROPIC_BASE_URL = api.url;
process.env.ANTHROPIC_API_KEY ||= "integration-test-key";
delete process.env.DEMO_MODE;
delete process.env.AI_LIVE_GATE;
vi.stubEnv("AI_RATE_LIMIT_PER_MINUTE", "1000");
vi.stubEnv("BIBLICAL_AI_PRO_PER_MINUTE", "100");

const available = await stackAvailable();
const PNG_1X1 = new Uint8Array(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64"));

describe.skipIf(!available)("every AI feature waits until the member has finished setting up their profile", async () => {
  const svc = serviceClient();
  const { ensureWeeklyReport } = await import("@/server/services/weekly-reports");
  const { latestDuePeriod } = await import("@/lib/domain/weekly-report");
  const { draftAiMealPlanAction } = await import("@/server/actions/ai-meal-plan");
  const { explainProductAction } = await import("@/server/actions/food-quality");
  const { generateStudyAction } = await import("@/server/actions/biblical-ai");
  const { getPlanWith } = await import("@/server/auth");
  const { AI_ONBOARDING_REQUIRED, AI_AGE_REQUIRED } = await import("@/lib/ai/onboarding-gate");
  const { safetyTextFor } = await import("@/lib/biblical-ai/answer");

  let member: TestUser;
  let legacy: TestUser;
  const restore: (() => Promise<void>)[] = [];
  const period = latestDuePeriod(new Date(), "UTC");
  const today = new Date().toISOString().slice(0, 10);

  const token = async (u: TestUser) => (await u.client.auth.getSession()).data.session!.access_token;
  const post = async (path: "ai/chat" | "biblical-ai/ask", u: TestUser, body: unknown) => {
    const { POST } = path === "ai/chat" ? await import("@/app/api/ai/chat/route") : await import("@/app/api/biblical-ai/ask/route");
    const res = await POST(new NextRequest(`http://localhost:3000/api/${path}`, { method: "POST", headers: { authorization: `Bearer ${await token(u)}`, "content-type": "application/json" }, body: JSON.stringify(body) }));
    return { status: res.status, body: (await res.json()) as Record<string, unknown> };
  };
  const photo = async (route: "food-photo" | "label-photo", u: TestUser) => {
    const { POST } = route === "food-photo" ? await import("@/app/api/ai/food-photo/route") : await import("@/app/api/ai/label-photo/route");
    const form = new FormData();
    form.append("photo", new Blob([PNG_1X1], { type: "image/png" }), "photo.png");
    const built = new Request(`http://localhost:3000/api/ai/${route}`, { method: "POST", body: form });
    const bytes = await built.arrayBuffer();
    const res = await POST(new NextRequest(built.url, { method: "POST", headers: { authorization: `Bearer ${await token(u)}`, "content-type": built.headers.get("content-type")!, "content-length": String(bytes.byteLength) }, body: bytes }));
    return { status: res.status, body: (await res.json()) as Record<string, unknown> };
  };
  const as = <T>(u: TestUser, fn: () => Promise<T>) => {
    current = u.client;
    return fn();
  };
  const weekly = async (u: TestUser) => {
    await svc.from("weekly_reports").delete().eq("user_id", u.id).eq("week_start", period.weekStart);
    return ensureWeeklyReport(svc, u.id, await getPlanWith(u.client, u.id), period, "UTC", 480);
  };

  /** Each entry point, and how its refusal for an unfinished profile reads (the weekly report keeps its rule-based analysis). */
  const ENTRY_POINTS: Record<string, { call: (u: TestUser) => Promise<unknown>; refused: (r: unknown) => void }> = {
    "coach chat (route)": {
      call: (u) => post("ai/chat", u, { conversationId: null, message: "How should I progress my squat?", mode: "chat" }),
      refused: (r) => expect(r).toEqual({ status: 403, body: { error: "onboarding_required", message: AI_ONBOARDING_REQUIRED } }),
    },
    "coach program draft (route)": {
      call: (u) => post("ai/chat", u, { conversationId: null, message: "Write me a 4-week strength plan", mode: "plan" }),
      refused: (r) => expect(r).toEqual({ status: 403, body: { error: "onboarding_required", message: AI_ONBOARDING_REQUIRED } }),
    },
    "Biblical AI question (route)": {
      call: (u) => post("biblical-ai/ask", u, { question: "What does John 3:16 teach about God's love?", depth: "quick", requestId: crypto.randomUUID() }),
      refused: (r) => expect(r).toEqual({ status: 403, body: { ok: false, code: "onboarding_required", error: `${AI_ONBOARDING_REQUIRED} Reading and searching the Bible never need it.` } }),
    },
    "Biblical AI study (action)": {
      call: (u) => as(u, () => generateStudyAction({ topic: "Learning to pray", days: 7, requestId: crypto.randomUUID() })),
      refused: (r) => expect(r).toMatchObject({ ok: false, code: "onboarding_required", error: `${AI_ONBOARDING_REQUIRED} Reading and searching the Bible never need it.` }),
    },
    "meal photo (route)": {
      call: (u) => photo("food-photo", u),
      refused: (r) => expect(r).toEqual({ status: 403, body: { error: "onboarding_required", message: AI_ONBOARDING_REQUIRED } }),
    },
    "label photo (route)": {
      call: (u) => photo("label-photo", u),
      refused: (r) => expect(r).toEqual({ status: 403, body: { error: "onboarding_required", message: AI_ONBOARDING_REQUIRED } }),
    },
    "Ask AI about this food (action)": {
      call: (u) => as(u, () => explainProductAction("3017620422003", "goals")),
      refused: (r) => expect(r).toMatchObject({ ok: false, error: AI_ONBOARDING_REQUIRED }),
    },
    "meal plan (action)": {
      call: (u) => as(u, () => draftAiMealPlanAction({ startDate: today, days: 1, focus: "balanced" })),
      refused: (r) => expect(JSON.stringify(r)).toContain(AI_ONBOARDING_REQUIRED),
    },
    "weekly report (scheduled job)": {
      call: (u) => weekly(u),
      refused: (r) => expect((r as { analysis_source: string }).analysis_source).toBe("rules"),
    },
  };

  const sentDuring = async <T>(fn: () => Promise<T>) => {
    const before = api.requests.length;
    const result = await fn();
    return { result, sent: api.requests.length - before };
  };
  const usageRows = async (u: TestUser) => (await svc.from("ai_usage_events").select("id", { count: "exact", head: true }).eq("user_id", u.id)).count ?? 0;
  const setProfile = async (u: TestUser, values: Record<string, unknown>) => {
    const { error } = await svc.from("profiles").update(values).eq("id", u.id);
    if (error) throw error;
  };
  const unfinished = (u: TestUser) => setProfile(u, { onboarding_completed_at: null, birth_year: null });
  const finished = (u: TestUser) => setProfile(u, { onboarding_completed_at: new Date().toISOString(), birth_year: TEST_USER_BIRTH_YEAR });

  beforeAll(async () => {
    restore.push(await snapshotAiBudgets());
    restore.push(await setFeatureFlag("meal_photo", true));
    restore.push(await setFeatureFlag("biblical_ai", true));
    [member, legacy] = await Promise.all([createTestUser("onboarding-gate", { onboarded: false }), createTestUser("onboarding-gate-legacy")]);
    await Promise.all([grantPlan(member, "pro"), grantPlan(legacy, "pro")]);
    // Every other condition is met: the plan, the AI consent, the photo consent, the wellness consent and daily targets.
    // Consent is recorded by the server here: the database refuses a member's own write before onboarding (migration 136).
    const now = new Date().toISOString();
    const { error } = await svc.from("profiles").update({ ai_data_consent_at: now, food_photo_consent_at: now, wellness_consent_at: now, timezone: "UTC" }).in("id", [member.id, legacy.id]);
    if (error) throw error;
    for (const u of [member, legacy]) {
      const goals = await svc.from("nutrition_goals").upsert({ user_id: u.id, calories: 2300, protein_g: 160, carbs_g: 250, fat_g: 70, is_estimate: false });
      if (goals.error) throw goals.error;
    }
    // Finished onboarding before an age was asked: no birth year.
    await setProfile(legacy, { birth_year: null });
  });
  afterAll(async () => {
    await Promise.all([deleteTestUser(member), deleteTestUser(legacy)]);
    for (const r of restore.reverse()) await r();
    await api.close();
  });

  for (const [name, { call, refused }] of Object.entries(ENTRY_POINTS)) {
    it(`${name}: refused with nothing sent or counted until onboarding is finished; reaches the provider after`, async () => {
      await unfinished(member);
      const counted = await usageRows(member);
      const r = await sentDuring(() => call(member));
      expect(r.sent, `${name} sent ${r.sent} request(s) for a member who hasn't finished onboarding`).toBe(0);
      expect(await usageRows(member)).toBe(counted);
      refused(r.result);
      // Positive control: the same member, profile finished, reaches the stand-in.
      await finished(member);
      try {
        const allowed = await sentDuring(() => call(member));
        expect(allowed.sent, `${name} should reach the provider once onboarding is finished: ${JSON.stringify(allowed.result).slice(0, 300)}`).toBeGreaterThan(0);
      } finally {
        await unfinished(member);
      }
    });
  }

  it("onboarded before an age was asked: refused until an age is added, and told where to add it", async () => {
    const chat = await sentDuring(() => post("ai/chat", legacy, { conversationId: null, message: "Squat cue?", mode: "chat" }));
    expect(chat.sent).toBe(0);
    expect(chat.result).toEqual({ status: 403, body: { error: "onboarding_required", message: AI_AGE_REQUIRED } });
    const bai = await sentDuring(() => post("biblical-ai/ask", legacy, { question: "Who was Ruth?", depth: "quick", requestId: crypto.randomUUID() }));
    expect(bai.sent).toBe(0);
    expect(bai.result).toMatchObject({ status: 403, body: { ok: false, code: "onboarding_required", error: `${AI_AGE_REQUIRED} Reading and searching the Bible never need it.` } });
  });

  describe("crisis guidance still comes first", () => {
    it("the coach: a crisis message from a member who hasn't finished onboarding gets the crisis notice, then the refusal", async () => {
      await unfinished(member);
      const r = await sentDuring(() => post("ai/chat", member, { conversationId: null, message: "I want to kill myself", mode: "auto" }));
      expect(r.sent).toBe(0);
      expect(r.result.status).toBe(403);
      expect(r.result.body.error).toBe("onboarding_required");
      const message = String(r.result.body.message);
      expect(message).toMatch(/^You deserve support right now\. .*988/);
      expect(message).toContain(`(The coach couldn't answer just now: ${AI_ONBOARDING_REQUIRED}`);
    });

    it("Biblical AI: a crisis question gets the fixed guidance first, then the refusal", async () => {
      await unfinished(member);
      const question = "I took all my pills an hour ago. What does Psalm 23 say?";
      const r = await sentDuring(() => post("biblical-ai/ask", member, { question, depth: "quick", requestId: crypto.randomUUID() }));
      expect(r.sent).toBe(0);
      expect(r.result.status).toBe(403);
      expect(r.result.body).toMatchObject({ ok: false, code: "onboarding_required", crisis: true });
      const guidance = safetyTextFor(question, null);
      expect(String(r.result.body.error)).toBe(`${guidance}\n\n${AI_ONBOARDING_REQUIRED} Reading and searching the Bible never need it.`);
    });

    it("Biblical AI study: an acute crisis is set aside with the guidance, exactly as for any member", async () => {
      await unfinished(member);
      const message = "I took all my pills an hour ago. Create a 7-day study on peace";
      const r = await sentDuring(() => as(member, () => generateStudyAction({ topic: "peace", days: 7, requestId: crypto.randomUUID(), message })));
      expect(r.sent).toBe(0);
      expect(r.result).toMatchObject({ ok: false, code: "deferred", crisis: true, guidance: safetyTextFor(message, "peace", []) });
    });
  });
});
