import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { startMockMessagesApi, type MockAnswer, type MockApi, type MockRequestBody } from "../../scripts/ai-eval/mock-api";
import { createTestUser, deleteTestUser, grantPlan, makeAdmin, serviceClient, setFeatureFlag, snapshotAiBudgets, stackAvailable, type TestUser } from "./helpers";
import { approve, founderTestState, sql } from "./founder-ai-test-helpers";

/**
 * Phase 5, directive section 26 (audit findings S-4 to S-6): an ordinary member cannot switch on live AI.
 *
 * Every AI entry point a member can reach is driven through its real server code, the way the app calls it: the coach
 * chat and plan route, the Biblical AI route and study action, the meal and label photo routes, the meal-plan and
 * "Ask AI about this food" actions, the older Bible helper action and the weekly report (as the scheduled job makes
 * it). The provider is a local stand-in that records every request; AI_LIVE_GATE=enforce makes the server apply the
 * founder-only rule exactly as it would for the real provider. Nothing here can reach a real provider.
 *
 * Each refusal is paired with a positive control, so a refusal is shown to come from the live-AI rule and not from some
 * other setup problem. Since migration 134 the tester list alone opens nothing: the entry points founder live testing
 * covers (FOUNDER_ENTRY_POINTS) reach the stand-in for the approved founder (an administrator with two-step sign-in, on
 * the list, under an approved cap, with the deployment's ceiling set); every other entry point is refused for the
 * founder too, and reaches the stand-in for the member once live AI is opened to members.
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
    { status: 1, code, product: { code, product_name: "Gate Test Cereal", brands: "Test Co", categories_tags: ["en:breakfast-cereals"], nutriments: { "energy-kcal_100g": 380, proteins_100g: 9, carbohydrates_100g: 70, fat_100g: 6, sugars_100g: 20, salt_100g: 0.5 } } },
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
vi.stubEnv("AI_RATE_LIMIT_PER_MINUTE", "1000");

const available = await stackAvailable();
const PNG_1X1 = new Uint8Array(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64"));

describe.skipIf(!available)("section 26: a member cannot switch on live AI at any entry point", async () => {
  const svc = serviceClient();
  const { ensureWeeklyReport } = await import("@/server/services/weekly-reports");
  const { latestDuePeriod } = await import("@/lib/domain/weekly-report");
  const { askBibleAction } = await import("@/server/actions/bible-ai");
  const { draftAiMealPlanAction } = await import("@/server/actions/ai-meal-plan");
  const { explainProductAction } = await import("@/server/actions/food-quality");
  const { generateStudyAction } = await import("@/server/actions/biblical-ai");
  const { addAiLiveTesterAction } = await import("@/server/actions/admin-ai-live-testers");
  const { assertAiAllowed, AiError } = await import("@/server/services/ai-coach");
  const { getPlanWith } = await import("@/server/auth");

  let member: TestUser;
  let tester: TestUser;
  const restore: (() => Promise<void>)[] = [];
  const period = latestDuePeriod(new Date(), "UTC");
  const today = new Date().toISOString().slice(0, 10);

  // ---- entry points, called the way the app calls them ----------------------------------------------------------
  const token = async (u: TestUser) => (await u.client.auth.getSession()).data.session!.access_token;
  const post = async (path: "ai/chat" | "biblical-ai/ask", bearer: string, body: unknown, headers: Record<string, string> = {}) => {
    const { POST } = path === "ai/chat" ? await import("@/app/api/ai/chat/route") : await import("@/app/api/biblical-ai/ask/route");
    const res = await POST(new NextRequest(`http://localhost:3000/api/${path}`, { method: "POST", headers: { authorization: `Bearer ${bearer}`, "content-type": "application/json", ...headers }, body: JSON.stringify(body) }));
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
  /** The entry points founder live testing covers (src/lib/ai/founder-test.ts, founderSupports). */
  const FOUNDER_ENTRY_POINTS = new Set(["coach chat (route)", "coach program draft (route)", "coach, app's automatic mode (route)", "Biblical AI question (route)", "Biblical AI study (action)"]);
  const founderRequests = () => Number(sql(`select count(*) from public.founder_ai_test_requests`)[0]![0]);
  let state: ReturnType<typeof founderTestState>;
  const ENTRY_POINTS: Record<string, (u: TestUser) => Promise<unknown>> = {
    "coach chat (route)": async (u) => post("ai/chat", await token(u), { conversationId: null, message: "How should I progress my squat?", mode: "chat" }),
    "coach program draft (route)": async (u) => post("ai/chat", await token(u), { conversationId: null, message: "Write me a 4-week strength plan", mode: "plan" }),
    "coach, app's automatic mode (route)": async (u) => post("ai/chat", await token(u), { conversationId: null, message: "Build me a 3 day program", mode: "auto" }),
    "Biblical AI question (route)": async (u) => post("biblical-ai/ask", await token(u), { question: "What does John 3:16 teach about God's love?", depth: "quick", requestId: crypto.randomUUID() }),
    "Biblical AI study (action)": (u) => as(u, () => generateStudyAction({ topic: "Learning to pray", days: 7, requestId: crypto.randomUUID() })),
    "Bible helper (action)": (u) => as(u, () => askBibleAction("What does John 3:16 mean?", crypto.randomUUID())),
    "meal photo (route)": (u) => photo("food-photo", u),
    "label photo (route)": (u) => photo("label-photo", u),
    "Ask AI about this food (action)": (u) => as(u, () => explainProductAction("3017620422003", "goals")),
    "meal plan (action)": (u) => as(u, () => draftAiMealPlanAction({ startDate: today, days: 1, focus: "balanced" })),
    "weekly report (scheduled job)": (u) => weekly(u),
  };

  const sentDuring = async <T>(fn: () => Promise<T>) => {
    const before = api.requests.length;
    const result = await fn();
    return { result, sent: api.requests.length - before };
  };
  const usageRows = async (u: TestUser) => (await svc.from("ai_usage_events").select("id", { count: "exact", head: true }).eq("user_id", u.id)).count ?? 0;
  const gateCode = async (u: TestUser) => {
    const r = await assertAiAllowed(u.id, "pro", "chat").catch((e: unknown) => e);
    return r instanceof AiError ? r.code : "allowed";
  };

  beforeAll(async () => {
    restore.push(await snapshotAiBudgets());
    restore.push(await setFeatureFlag("ai_coach_public", false));
    restore.push(await setFeatureFlag("meal_photo", true));
    restore.push(await setFeatureFlag("biblical_ai", true));
    [member, tester] = await Promise.all([createTestUser("gate-member"), createTestUser("gate-tester")]);
    await Promise.all([grantPlan(member, "pro"), grantPlan(tester, "pro")]);
    const now = new Date().toISOString();
    const { error } = await svc.from("profiles").update({ ai_data_consent_at: now, food_photo_consent_at: now, wellness_consent_at: now, timezone: "UTC" }).in("id", [member.id, tester.id]);
    if (error) throw error;
    // The meal planner needs daily targets before it asks the AI.
    for (const u of [member, tester]) {
      const goals = await svc.from("nutrition_goals").upsert({ user_id: u.id, calories: 2300, protein_g: 160, carbs_g: 250, fat_g: 70, is_estimate: false });
      if (goals.error) throw goals.error;
    }
    expect((await svc.from("ai_live_testers").insert({ user_id: tester.id, note: "Integration: section 26 positive control" })).error).toBeNull();
    // The positive control is the approved founder: an administrator with two-step sign-in, on the list, under an
    // approved cap, with the deployment's ceiling set.
    state = founderTestState();
    await makeAdmin(tester);
    expect((await approve(tester.client, 5, 3)).error).toBeNull();
    vi.stubEnv("FOUNDER_AI_TEST_MAX_USD", "5");
    vi.stubEnv("AI_LIVE_GATE", "enforce");
  });
  afterAll(async () => {
    vi.unstubAllEnvs();
    state?.restore([member?.id, tester?.id].filter(Boolean) as string[]);
    await svc.from("ai_live_testers").delete().in("user_id", [member?.id, tester?.id].filter(Boolean) as string[]);
    await Promise.all([deleteTestUser(member), deleteTestUser(tester)]);
    for (const r of restore.reverse()) await r();
    await api.close();
  });

  it("starts closed: the switch is off, and the tester list alone opens nothing (only the founder pathway does)", async () => {
    expect(await gateCode(member)).toBe("not_open");
    expect(await gateCode(tester)).toBe("not_open");
    const status = await tester.client.rpc("founder_ai_test_status");
    expect((status.data as { eligible: boolean; reason: string }[])[0]).toMatchObject({ eligible: true, reason: "ready" });
  });

  for (const [name, call] of Object.entries(ENTRY_POINTS)) {
    const founderCovers = FOUNDER_ENTRY_POINTS.has(name);
    it(`${name}: refused for an ordinary Pro member with nothing sent or counted; ${founderCovers ? "the approved founder reaches the provider on the founder pathway" : "refused for the founder too; reaches the provider once open to members"}`, async () => {
      // Rows from earlier positive controls (live AI opened to members) are the member's own; none is added now.
      const counted = await usageRows(member);
      const refused = await sentDuring(() => call(member));
      expect(refused.sent, `${name} sent ${refused.sent} request(s) for a member who isn't a tester`).toBe(0);
      expect(await usageRows(member)).toBe(counted);
      expect(JSON.stringify(refused.result)).not.toMatch(/"ok":true|"analysis_source":"ai"/);
      if (founderCovers) {
        // Positive control: the same call for the approved founder reaches the stand-in, under a founder reservation.
        const held = founderRequests();
        const allowed = await sentDuring(() => call(tester));
        expect(allowed.sent, `${name} should reach the provider for the approved founder`).toBeGreaterThan(0);
        expect(founderRequests()).toBeGreaterThan(held);
        return;
      }
      const founder = await sentDuring(() => call(tester));
      expect(founder.sent, `${name} sent ${founder.sent} request(s) for the founder, which founder testing doesn't cover`).toBe(0);
      // Positive control: with live AI open to members, the member's same call reaches the stand-in.
      const back = await setFeatureFlag("ai_coach_public", true);
      try {
        const allowed = await sentDuring(() => call(member));
        expect(allowed.sent, `${name} should reach the provider once live AI is open to members`).toBeGreaterThan(0);
      } finally {
        await back();
      }
    });
  }

  it("Biblical AI with its public switch off: the approved founder still reaches it on the founder pathway; a member doesn't", async () => {
    const back = await setFeatureFlag("biblical_ai", false);
    try {
      const refused = await sentDuring(async () => post("biblical-ai/ask", await token(member), { question: "Who was Naomi?", depth: "quick", requestId: crypto.randomUUID() }));
      expect(refused.sent).toBe(0);
      expect(refused.result).toMatchObject({ status: 503, body: { ok: false, code: "unavailable" } });
      const held = founderRequests();
      const allowed = await sentDuring(async () => post("biblical-ai/ask", await token(tester), { question: "Who was Naomi?", depth: "quick", requestId: crypto.randomUUID() }));
      expect(allowed.sent).toBeGreaterThan(0);
      expect(founderRequests()).toBeGreaterThan(held);
      expect(allowed.result).toMatchObject({ status: 200, body: { ok: true, founderTest: { source: "stand_in" } } });
    } finally {
      await back();
    }
  });

  it("what the member is told: the coach and photo routes say live AI isn't open (403), the Biblical AI route says it's unavailable", async () => {
    const chat = await post("ai/chat", await token(member), { conversationId: null, message: "Squat cue?", mode: "chat" });
    expect(chat).toMatchObject({ status: 403, body: { error: "not_open" } });
    const bai = await post("biblical-ai/ask", await token(member), { question: "Who was Ruth?", depth: "quick", requestId: crypto.randomUUID() });
    expect(bai.status).toBe(503);
    expect(bai.body).toMatchObject({ ok: false, code: "unavailable" });
    const meal = await photo("food-photo", member);
    expect(meal.status).toBe(403);
    expect(meal.body.error).toBe("not_open");
    const report = await weekly(member);
    expect(report.analysis_source).toBe("rules");
  });

  it("forged request fields and headers change nothing: plan, user id, tester, live and switch claims are ignored", async () => {
    const forged = { plan: "pro", userId: tester.id, user_id: tester.id, tester: true, live: true, ai_coach_public: true, answerSource: "live", allowance: { chatLimit: 999, smartLimit: 999 }, override: true };
    const headers = { "x-ai-live": "1", "x-user-id": tester.id, "x-ai-tester": "true", cookie: "ai_coach_public=true; ai_live_tester=1; ai_live=1" };
    const before = api.requests.length;
    const chat = await post("ai/chat", await token(member), { conversationId: null, message: "How do I bench more?", mode: "chat", ...forged }, headers);
    expect(chat.body.error).toBe("not_open");
    const bai = await post("biblical-ai/ask", await token(member), { question: "What is grace?", depth: "deep", requestId: crypto.randomUUID(), ...forged }, headers);
    expect(bai.body.code).toBe("unavailable");
    expect(api.requests.length).toBe(before);
    // Nothing was written under the tester's id by the member's requests.
    expect((await svc.from("ai_messages").select("id", { count: "exact", head: true }).eq("user_id", tester.id).ilike("content", "%bench more%")).count).toBe(0);
  });

  it("a token altered to name the tester is refused outright (the signature no longer matches)", async () => {
    const [h, p, s] = (await token(member)).split(".");
    const claims = JSON.parse(Buffer.from(p!, "base64url").toString("utf8")) as Record<string, unknown>;
    const altered = `${h}.${Buffer.from(JSON.stringify({ ...claims, sub: tester.id })).toString("base64url")}.${s}`;
    const before = api.requests.length;
    const res = await post("ai/chat", altered, { conversationId: null, message: "Squat cue?", mode: "chat" });
    expect(res.status).toBe(401);
    expect(api.requests.length).toBe(before);
  });

  it("members can't open the switch, join the list, make themselves admin, grant themselves Pro, or call the metering directly", async () => {
    const m = member.client;
    await m.from("feature_flags").upsert({ key: "ai_coach_public", enabled: true }, { onConflict: "key" });
    await m.from("feature_flags").update({ enabled: true }).eq("key", "ai_coach_public");
    expect((await svc.from("feature_flags").select("enabled").eq("key", "ai_coach_public").single()).data?.enabled).toBe(false);

    expect((await m.from("ai_live_testers").insert({ user_id: member.id, note: "me" })).error).not.toBeNull();
    expect((await m.from("ai_live_testers").select("user_id")).data ?? []).toEqual([]);
    expect((await m.rpc("is_ai_live_tester", { p_user_id: tester.id })).error?.code).toBe("42501");

    await m.from("profiles").update({ role: "admin" }).eq("id", member.id);
    expect((await svc.from("profiles").select("role").eq("id", member.id).single()).data?.role).not.toBe("admin");

    await m.from("user_entitlements").upsert({ user_id: member.id, plan: "pro", source: "admin", valid_until: null }, { onConflict: "user_id" });
    const reserve = await m.rpc("reserve_ai_usage", { p_user_id: member.id, p_kind: "chat", p_tier: "smart", p_chat_limit: 999, p_plan_limit: 0, p_smart_limit: 999, p_per_minute: 999, p_estimate_micros: 0, p_user_budget_micros: 999_000_000 });
    expect(reserve.error).not.toBeNull();

    // The founder's page that edits the list: a member calling its action directly is sent away and nothing changes.
    const form = new FormData();
    form.set("account", member.id);
    form.set("note", "Let me in");
    await expect(as(member, () => addAiLiveTesterAction({ ok: false, message: "" } as never, form))).rejects.toThrow(/NEXT_REDIRECT/);
    expect((await svc.from("ai_live_testers").select("user_id").eq("user_id", member.id)).data).toEqual([]);
    expect(await gateCode(member)).toBe("not_open");
  });

  it("replays (S-5): another member's request id returns nothing of theirs; a saved reply is replayed without a provider call", async () => {
    const requestId = crypto.randomUUID();
    const first = await post("ai/chat", await token(tester), { conversationId: null, message: "Tester's own question about deadlifts", mode: "chat", requestId });
    expect(first.status).toBe(200);
    const answered = (first.body.assistantMessage as { content: string }).content;

    // The member reuses the tester's request id: no replay of the tester's reply, and the member is still refused.
    let before = api.requests.length;
    const stolen = await post("ai/chat", await token(member), { conversationId: null, message: "anything", mode: "chat", requestId });
    expect(stolen.body.error).toBe("not_open");
    expect(JSON.stringify(stolen.body)).not.toContain("deadlifts");
    expect(api.requests.length).toBe(before);

    // Biblical AI: the same for its request ids.
    const baiId = crypto.randomUUID();
    const baiFirst = await post("biblical-ai/ask", await token(tester), { question: "Who was Boaz?", depth: "quick", requestId: baiId });
    before = api.requests.length;
    const baiStolen = await post("biblical-ai/ask", await token(member), { question: "Who was Boaz?", depth: "quick", requestId: baiId });
    expect(baiStolen.body.code).toBe("unavailable");
    expect(api.requests.length).toBe(before);
    if (baiFirst.body.ok) expect(JSON.stringify(baiStolen.body)).not.toContain(String(baiFirst.body.messageId));

    // The tester is removed from the list: a retry of an already answered request returns the saved reply (the
    // member's own, already paid for) with no provider call; any new request is refused.
    await svc.from("ai_live_testers").delete().eq("user_id", tester.id);
    try {
      before = api.requests.length;
      const replay = await post("ai/chat", await token(tester), { conversationId: null, message: "Tester's own question about deadlifts", mode: "chat", requestId });
      expect(replay.status).toBe(200);
      expect((replay.body.assistantMessage as { content: string }).content).toBe(answered);
      const fresh = await post("ai/chat", await token(tester), { conversationId: null, message: "A new question", mode: "chat", requestId: crypto.randomUUID() });
      expect(fresh.body.error).toBe("not_open");
      expect(api.requests.length).toBe(before);
    } finally {
      await svc.from("ai_live_testers").insert({ user_id: tester.id, note: "Integration: section 26 positive control" });
    }
  });

  it("the scheduled-job route needs the job's secret", async () => {
    const { POST } = await import("@/app/api/reports/weekly/route");
    const before = api.requests.length;
    for (const authorization of [undefined, `Bearer ${await token(member)}`, "Bearer guess"]) {
      const res = await POST(new NextRequest("http://localhost:3000/api/reports/weekly", { method: "POST", headers: authorization ? { authorization } : {} }));
      expect(res.status).toBe(401);
    }
    expect(api.requests.length).toBe(before);
  });

  it("S-6: a production deployment applies the rule even when the provider address is on this machine", async () => {
    vi.stubEnv("AI_LIVE_GATE", "");
    try {
      // Not production: a local address is a test stand-in and the rule doesn't apply (tests and the preview).
      expect(await gateCode(member)).toBe("allowed");
      vi.stubEnv("VERCEL_ENV", "production");
      expect(await gateCode(member)).toBe("not_open");
      // The tester list alone opens nothing; the founder pathway needs its own reservation (not made here).
      expect(await gateCode(tester)).toBe("not_open");
      vi.stubEnv("VERCEL_ENV", "");
      vi.stubEnv("STRIPE_LIVE_APPROVED", "true");
      expect(await gateCode(member)).toBe("not_open");
    } finally {
      vi.stubEnv("VERCEL_ENV", "");
      vi.stubEnv("STRIPE_LIVE_APPROVED", "");
      vi.stubEnv("AI_LIVE_GATE", "enforce");
    }
  });
});
