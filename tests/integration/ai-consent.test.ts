import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startMockMessagesApi, type MockAnswer, type MockApi } from "../../scripts/ai-eval/mock-api";
import { createTestUser, deleteTestUser, grantPlan, serviceClient, setFeatureFlag, stackAvailable, type TestUser } from "./helpers";

/**
 * AI consent, end to end against the real database and a local stand-in for the AI provider (nothing reaches
 * Anthropic): no AI feature (coach chat and plans, Biblical AI, meal photos, label photos, and every other
 * request made through withAiRequest) sends anything to the provider until the member has agreed; withdrawing the
 * agreement stops the calls again; and prayer-journal text reaches the provider only for entries the member marked
 * share_with_coach. "Sent to the provider" is measured by the requests the stand-in received.
 */
let answer: () => MockAnswer = () => ({ blocks: [{ type: "text", text: "Keep going: three sets of five." }] });
const api: MockApi = await startMockMessagesApi(() => answer());
process.env.ANTHROPIC_BASE_URL = api.url;
const available = await stackAvailable();

describe.skipIf(!available)("AI consent gates every provider call", () => {
  const svc = serviceClient();
  let pro: TestUser;
  const usageCount = async () => (await svc.from("ai_usage_events").select("id", { count: "exact", head: true }).eq("user_id", pro.id)).count ?? 0;
  const setConsent = async (fields: { ai_data_consent_at?: string | null; food_photo_consent_at?: string | null; journal_ai_consent_at?: string | null }) => {
    // The member's own session, as the consent switches on the AI Coach and photo screens do it.
    const { error } = await pro.client.from("profiles").update(fields).eq("id", pro.id);
    if (error) throw error;
  };
  const photo = { base64: "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////2wBDAf//////////////////////////////////////////////////////////////////////////////////////wAARCAABAAEDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAf/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIQAxAAAAG/AP/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAQUCf//EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQMBAT8Bf//EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQIBAT8Bf//Z", mediaType: "image/jpeg" as const };

  beforeAll(async () => {
    pro = await createTestUser("ai-consent");
    await grantPlan(pro, "pro");
    // Start with no consent of any kind.
    await svc.from("profiles").update({ ai_data_consent_at: null, food_photo_consent_at: null }).eq("id", pro.id);
  });
  afterAll(async () => {
    await deleteTestUser(pro);
    await api.close();
  });

  it("without AI consent: coach chat and plan generation are refused before the provider is called or usage is counted", async () => {
    const { coachTurn } = await import("@/server/services/ai-coach");
    const before = api.requests.length;
    const usage = await usageCount();
    for (const mode of ["chat", "plan"] as const) {
      await expect(coachTurn({ supabase: pro.client, userId: pro.id, plan: "pro", conversationId: null, message: "How should I train this week?", mode })).rejects.toMatchObject({
        code: "consent_required",
      });
    }
    expect(api.requests.length).toBe(before);
    expect(await usageCount()).toBe(usage);
    // No conversation or message was stored for the refused turns either.
    expect((await svc.from("ai_messages").select("id").eq("user_id", pro.id)).data).toEqual([]);
  });

  it("without AI consent: requests made through withAiRequest (meal plans, food explanations, photos) never run", async () => {
    const { withAiRequest } = await import("@/server/services/ai-coach");
    let ran = 0;
    for (const kind of ["meal_plan", "food_explain", "food_photo"] as const) {
      await expect(
        withAiRequest({ supabase: pro.client, userId: pro.id, plan: "pro", kind }, async () => {
          ran++;
          return { value: null, inputTokens: 0, outputTokens: 0 };
        }),
      ).rejects.toMatchObject({ code: "consent_required" });
    }
    expect(ran).toBe(0);
  });

  it("meal and label photos need their own photo consent as well as AI consent; either one missing sends nothing", async () => {
    const { analyzeFoodPhoto } = await import("@/server/services/food-photo");
    const { readLabelPhoto } = await import("@/server/services/label-photo");
    const before = api.requests.length;
    // Neither consent.
    await expect(analyzeFoodPhoto(pro.client, pro.id, "pro", photo, "")).rejects.toMatchObject({ code: "consent_required" });
    await expect(readLabelPhoto(pro.client, pro.id, "pro", photo)).rejects.toMatchObject({ code: "consent_required" });
    // Photo consent only (general AI consent still off).
    await setConsent({ food_photo_consent_at: new Date().toISOString() });
    await expect(analyzeFoodPhoto(pro.client, pro.id, "pro", photo, "")).rejects.toMatchObject({ code: "consent_required" });
    await expect(readLabelPhoto(pro.client, pro.id, "pro", photo)).rejects.toMatchObject({ code: "consent_required" });
    // AI consent only (photo consent withdrawn).
    await setConsent({ ai_data_consent_at: new Date().toISOString(), food_photo_consent_at: null });
    await expect(analyzeFoodPhoto(pro.client, pro.id, "pro", photo, "")).rejects.toMatchObject({ code: "consent_required" });
    await expect(readLabelPhoto(pro.client, pro.id, "pro", photo)).rejects.toMatchObject({ code: "consent_required" });
    expect(api.requests.length).toBe(before);
    await setConsent({ ai_data_consent_at: null });
  });

  it("Biblical AI, where Bible questions now go, sends nothing without consent, asks with it, and stops again when consent is withdrawn", async () => {
    // The older Bible helper this case covered was retired (E-13b); the same assertions on the one Bible pipeline left.
    const { askBiblicalAi } = await import("@/server/services/biblical-ai");
    const restoreFlag = await setFeatureFlag("biblical_ai", true);
    try {
      const question = (q: string) => askBiblicalAi({ userId: pro.id, plan: "pro", question: q, depth: "quick", requestId: crypto.randomUUID() });
      const before = api.requests.length;
      expect(await question("What does John 3:16 mean?")).toMatchObject({ ok: false, code: "consent_required" });
      expect(api.requests.length).toBe(before);

      await setConsent({ ai_data_consent_at: new Date().toISOString() });
      await question("What does John 3:16 mean?");
      const sent = api.requests.length;
      expect(sent).toBeGreaterThan(before);

      await setConsent({ ai_data_consent_at: null });
      expect(await question("And John 3:17?")).toMatchObject({ ok: false, code: "consent_required" });
      expect(api.requests.length).toBe(sent);
    } finally {
      await restoreFlag();
    }
  });

  it("prayer journal text reaches the provider only with the journal permission and for entries shared with the coach; withdrawal stops the coach", async () => {
    const { coachTurn } = await import("@/server/services/ai-coach");
    const sharedMarker = `SHARED-${crypto.randomUUID().slice(0, 8)}`;
    const privateMarker = `PRIVATE-${crypto.randomUUID().slice(0, 8)}`;
    const { error } = await svc.from("faith_journal_entries").insert([
      { user_id: pro.id, body: `Grateful for strength today ${sharedMarker}`, share_with_coach: true },
      { user_id: pro.id, body: `A private prayer ${privateMarker}`, share_with_coach: false },
      { user_id: pro.id, body: `Another private prayer ${privateMarker}`, share_with_coach: false },
    ]);
    if (error) throw error;

    answer = () => ({ blocks: [{ type: "text", text: "Keep going: three sets of five." }] });
    await setConsent({ ai_data_consent_at: new Date().toISOString() });
    // Without the separate journal permission (migration 080), even an entry marked as shared stays out of the prompt.
    // (Until Phase 2 a faith switch was a third condition; the app's Christian identity is no longer a setting.)
    const noJournalBefore = api.requests.length;
    await coachTurn({ supabase: pro.client, userId: pro.id, plan: "pro", conversationId: null, message: "How should I train this week?", mode: "chat" });
    const noJournalSent = JSON.stringify(api.requests.slice(noJournalBefore));
    expect(noJournalSent.length).toBeGreaterThan(2);
    expect(noJournalSent).not.toContain(sharedMarker);
    expect(noJournalSent).not.toContain(privateMarker);
    // With the journal permission too: only the shared entry is sent.
    await setConsent({ journal_ai_consent_at: new Date().toISOString() });
    // Turning the permission on clears every mark (migration 089, as the app's own action does); the member then marks
    // the entry they want shared.
    await svc.from("faith_journal_entries").update({ share_with_coach: true }).eq("user_id", pro.id).like("body", `%${sharedMarker}%`);
    const before = api.requests.length;
    const result = await coachTurn({ supabase: pro.client, userId: pro.id, plan: "pro", conversationId: null, message: "How should I train this week?", mode: "chat" });
    expect(result.assistantMessage.content).toContain("three sets of five");
    const sent = api.requests.slice(before);
    expect(sent.length).toBeGreaterThan(0);
    const everything = JSON.stringify(sent);
    expect(everything).toContain(sharedMarker);
    expect(everything).not.toContain(privateMarker);

    // Withdrawal: the next message is refused and nothing more is sent. (This test sends four messages within a minute;
    // the per-member burst limit is cleared first so the refusal checked below is the consent one, not the rate limit.)
    await svc.from("rate_limit_counters").delete().eq("key", `ai:${pro.id}`);
    await setConsent({ ai_data_consent_at: null });
    const afterAllowed = api.requests.length;
    await expect(
      coachTurn({ supabase: pro.client, userId: pro.id, plan: "pro", conversationId: result.conversationId, message: "One more question.", mode: "chat" }),
    ).rejects.toMatchObject({ code: "consent_required" });
    expect(api.requests.length).toBe(afterAllowed);
  });
});
