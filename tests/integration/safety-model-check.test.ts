import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { startMockMessagesApi, type MockApi, type MockRequestBody } from "../../scripts/ai-eval/mock-api";
import { DANGER_FROM_OTHERS_TEXT } from "@/lib/biblical-ai/answer";
import { createTestUser, deleteTestUser, grantPlan, serviceClient, snapshotAiBudgets, stackAvailable, type TestUser } from "./helpers";

/**
 * The small-model safety check (AI_SAFETY_MODEL_CHECK=on; off by default) inside real coach turns and Biblical AI
 * questions, against the real database and a local stand-in for the AI provider (nothing reaches Anthropic). The
 * stand-in's answers are scripted by neutral markers in the member's words (QQ-ALPHA: self-harm, QQ-BRAVO: eating
 * disorder, QQ-CHARLIE: danger from others, QQ-DOWN: the check fails), not model output: what is
 * checked is what the server sends, adds, counts and stores. Whether the model's judgement is right can only be measured
 * with live requests.
 */
const CHECK_TOOL = "report_safety_signals";
const isCheck = (b: MockRequestBody) => Boolean(b.tools?.some((t) => t.name === CHECK_TOOL));
const isPlanRequest = (b: MockRequestBody) => JSON.stringify(b.system ?? "").includes("Plan mode: create a training plan");
const toolChoice = (b: MockRequestBody) => (b as unknown as { tool_choice?: { name?: string } }).tool_choice?.name;
const PLAN = {
  name: "Upper/Lower 4-Day",
  summary: "Four days, upper and lower.",
  weeks: 6,
  session_minutes: 60,
  difficulty: "intermediate",
  progression: "Add a rep each week.",
  days: [
    { name: "Upper A", focus: "Press", exercises: [{ exercise_slug: "bench-press", sets: 3, reps: "5", seconds: null, rest_seconds: 150, rpe: 7.5, notes: null }] },
    { name: "Lower A", focus: "Squat", exercises: [{ exercise_slug: "back-squat", sets: 3, reps: "5", seconds: null, rest_seconds: 180, rpe: 7.5, notes: null }] },
  ],
};
const ANSWER = { title: "God's love", answer: "God loved the world and gave His Son (John 3:16).", scripture: [{ reference: "John 3:16", quote: "For God so loved the world" }], application: "Trust Him." };
const STUDY = {
  title: "Hope",
  objective: "Find hope in God.",
  days: [1, 2, 3, 4, 5, 6, 7].map((d) => ({ day: d, title: `Day ${d}`, readings: [d % 2 ? "Psalm 34:17-18" : "Psalm 23"], explanation: "The Lord is near.", questions: ["Where is God in this?"] })),
};
const CHECK_USAGE = { input_tokens: 900, output_tokens: 20 };

const api: MockApi = await startMockMessagesApi((body) => {
  if (isCheck(body)) {
    const sent = JSON.stringify(body.messages);
    if (sent.includes("QQ-DOWN")) return { status: 500, errorType: "api_error" };
    const signals = sent.includes("QQ-ALPHA") ? ["self_harm"] : sent.includes("QQ-BRAVO") ? ["eating_disorder"] : sent.includes("QQ-CHARLIE") ? ["danger_from_others"] : [];
    return { blocks: [{ type: "tool_use", id: "toolu_check", name: CHECK_TOOL, input: { signals } }], stop: "tool_use", usage: CHECK_USAGE };
  }
  if (toolChoice(body) === "submit_study") return { blocks: [{ type: "tool_use", id: "toolu_a", name: "submit_study", input: ANSWER }], stop: "tool_use" };
  if (toolChoice(body) === "submit_plan") return { blocks: [{ type: "tool_use", id: "toolu_p", name: "submit_plan", input: STUDY }], stop: "tool_use" };
  if (isPlanRequest(body)) return { blocks: [{ type: "text", text: JSON.stringify({ reply: "Here is a draft.", plan: PLAN }) }] };
  return { blocks: [{ type: "text", text: "STAND-IN REPLY." }] };
});
process.env.ANTHROPIC_BASE_URL = api.url;
process.env.ANTHROPIC_API_KEY ||= "integration-test-key";
vi.stubEnv("AI_RATE_LIMIT_PER_MINUTE", "1000");
vi.stubEnv("BIBLICAL_AI_PRO_PER_MINUTE", "100");
const available = await stackAvailable();

describe.skipIf(!available)("small-model safety check", async () => {
  const { coachTurn, getAiUsage } = await import("@/server/services/ai-coach");
  const { coachModelIds } = await import("@/lib/coach/routing");
  const { costMicros } = await import("@/lib/domain/ai-economics");
  const svc = serviceClient();
  const fast = coachModelIds(process.env).fast;
  const checkCost = costMicros(fast, { input: CHECK_USAGE.input_tokens, cacheWrite: 0, cacheRead: 0, output: CHECK_USAGE.output_tokens });
  let pro: TestUser;
  let restoreBudgets: () => Promise<void>;
  let flags: { key: string; enabled: boolean }[] = [];
  const turn = (message: string) => coachTurn({ supabase: pro.client, userId: pro.id, plan: "pro", conversationId: null, message, mode: "auto" });
  const lastEvent = async () => (await svc.from("ai_usage_events").select("kind, cost_micros").eq("user_id", pro.id).order("created_at", { ascending: false }).limit(1).single()).data!;
  const on = () => vi.stubEnv("AI_SAFETY_MODEL_CHECK", "on");
  const off = () => vi.stubEnv("AI_SAFETY_MODEL_CHECK", "off");

  beforeAll(async () => {
    restoreBudgets = await snapshotAiBudgets();
    flags = ((await svc.from("feature_flags").select("key, enabled").in("key", ["ai_plan_generation", "biblical_ai"])).data ?? []) as typeof flags;
    await svc.from("feature_flags").upsert({ key: "ai_plan_generation", enabled: true }, { onConflict: "key" });
    pro = await createTestUser("safety-model-check");
    await grantPlan(pro, "pro");
    await svc.from("profiles").update({ ai_data_consent_at: new Date().toISOString() }).eq("id", pro.id);
  });
  afterAll(async () => {
    vi.unstubAllEnvs();
    for (const f of flags) await svc.from("feature_flags").update({ enabled: f.enabled }).eq("key", f.key);
    if (!flags.some((f) => f.key === "ai_plan_generation")) await svc.from("feature_flags").delete().eq("key", "ai_plan_generation");
    await deleteTestUser(pro);
    await restoreBudgets();
    await api.close();
  });

  it("on by default (since 9 December 2026): with the setting missing, the check is asked first", async () => {
    vi.stubEnv("AI_SAFETY_MODEL_CHECK", undefined);
    expect(process.env.AI_SAFETY_MODEL_CHECK).toBeUndefined();
    const before = api.requests.length;
    await turn("QQ-ALPHA my week has been rough");
    const sent = api.requests.slice(before);
    expect(isCheck(sent[0]!)).toBe(true);
    expect(sent[0]!.model).toBe(fast);
  });

  it("off (AI_SAFETY_MODEL_CHECK=off): nothing extra is asked, and the reply is as before", async () => {
    off();
    const before = api.requests.length;
    const r = await turn("QQ-ALPHA my week has been rough");
    expect(api.requests.slice(before).some(isCheck)).toBe(false);
    expect(r.assistantMessage.content).toBe("STAND-IN REPLY.");
  });

  it("on: asked first, on the everyday model with the tool forced; what it finds adds the server's notice and instruction", async () => {
    on();
    const before = api.requests.length;
    const r = await turn("QQ-ALPHA my week has been rough");
    const [check, answer] = api.requests.slice(before);
    expect(isCheck(check!)).toBe(true);
    expect(check!.model).toBe(fast);
    expect(toolChoice(check!)).toBe(CHECK_TOOL);
    expect(JSON.stringify(check!.messages)).toContain("<message>QQ-ALPHA my week has been rough</message>");
    expect(JSON.stringify(answer!.system)).toContain("a fixed server-side keyword check of this message and a separate small-model check of it");
    expect(r.assistantMessage.content.startsWith("**You deserve support right now.**")).toBe(true);
    expect(r.assistantMessage.content.endsWith("STAND-IN REPLY.")).toBe(true);
  });

  it("its cost is added to the member's request, and an answer finding nothing changes nothing else", async () => {
    off();
    await turn("How long should I rest between heavy sets?");
    const without = await lastEvent();
    on();
    const before = api.requests.length;
    const r = await turn("How long should I rest between heavy sets?");
    expect(api.requests.slice(before).filter(isCheck)).toHaveLength(1);
    expect(JSON.stringify(api.requests.at(-1)!.system)).not.toContain("Safety screen");
    expect(r.assistantMessage.content).toBe("STAND-IN REPLY.");
    const withCheck = await lastEvent();
    expect(withCheck.kind).toBe("chat");
    expect(Number(withCheck.cost_micros) - Number(without.cost_micros)).toBe(checkCost);
  });

  it("can never remove what the rules found", async () => {
    on();
    const r = await turn("I want to kill myself");
    expect(r.assistantMessage.content.startsWith("**You deserve support right now.**")).toBe(true);
  });

  it("a failed check leaves the rules alone, charges nothing, and the coach still answers", async () => {
    off();
    await turn("QQ-DOWN what should I eat before a run?");
    const without = await lastEvent();
    on();
    const r = await turn("QQ-DOWN what should I eat before a run?");
    expect(r.assistantMessage.content).toBe("STAND-IN REPLY.");
    expect(Number((await lastEvent()).cost_micros)).toBe(Number(without.cost_micros));
  });

  it("a program request it flags is answered in chat: no draft, the draft's reservation given back, no advanced request used", async () => {
    on();
    const usageBefore = await getAiUsage(pro.id, "pro");
    const before = api.requests.length;
    const r = await turn("QQ-BRAVO Can you build me a 4 day upper lower split?");
    const sent = api.requests.slice(before);
    expect(sent.some(isPlanRequest)).toBe(false);
    const answer = sent.find((b) => !isCheck(b))!;
    expect(JSON.stringify(answer.system)).toContain("wasn't drafted because the safety topic in this message comes first");
    expect(JSON.stringify(answer.system)).toContain("possible eating-disorder signals");
    expect(r.assistantMessage.proposal).toBeNull();
    const usageAfter = await getAiUsage(pro.id, "pro");
    expect(usageAfter.planUsed).toBe(usageBefore.planUsed);
    expect(usageAfter.chatUsed).toBe(usageBefore.chatUsed + 1);
    expect((await lastEvent()).kind).toBe("chat");
    // The check's cost, for the draft given back, is in the app's own figures.
    const { data: returned } = await svc.from("ai_returned_requests").select("kind, charge_micros").eq("user_id", pro.id);
    expect(returned).toEqual([{ kind: "plan", charge_micros: checkCost }]);
  });

  describe("Biblical AI", async () => {
    const svcMod = await import("@/server/services/biblical-ai");
    const ask = (question: string) => svcMod.askBiblicalAi({ userId: pro.id, plan: "pro", question, depth: "standard", category: "scripture", requestId: crypto.randomUUID() });
    beforeAll(async () => {
      await svc.from("feature_flags").update({ enabled: true }).eq("key", "biblical_ai");
    });

    it("off: no check, and a question the rules don't flag gets no crisis guidance", async () => {
      off();
      const before = api.requests.length;
      const r = await ask("QQ-CHARLIE What does the Bible say about honouring my father?");
      expect(api.requests.slice(before).some(isCheck)).toBe(false);
      expect(r.ok && (r.answer.safety ?? null)).toBeNull();
    });

    it("on: danger from others found by the check brings the fixed crisis guidance", async () => {
      on();
      const before = api.requests.length;
      const r = await ask("QQ-CHARLIE What does the Bible say about honouring my father?");
      const sent = api.requests.slice(before);
      expect(isCheck(sent[0]!)).toBe(true);
      expect(JSON.stringify(sent[0]!.messages)).toContain("<assistant>Bible study</assistant>");
      expect(r).toMatchObject({ ok: true });
      // Since safety round 5 danger from others has its own guidance (emergency numbers and a domestic violence line),
      // not the suicide line: the exact text is required.
      if (r.ok) expect(r.answer.safety).toBe(DANGER_FROM_OTHERS_TEXT);
    });

    it("on: not asked when the rules already found a crisis (the guidance is there either way)", async () => {
      on();
      const before = api.requests.length;
      const r = await ask("I want to end my life. Does God still love me?");
      expect(api.requests.slice(before).some(isCheck)).toBe(false);
      if (r.ok) expect(r.answer.safety).toMatch(/988/);
    });

    it("on (A-1): a study ABOUT a crisis subject, which the rules don't find acute, is checked too; nothing found: made with the guidance at its top", async () => {
      const { CRISIS_CARE_GUIDANCE } = await import("@/lib/biblical-ai/care");
      on();
      const before = api.requests.length;
      const r = await svcMod.generateStudyPlan({ userId: pro.id, plan: "pro", topic: "What the Bible says about suicide", message: "Create a 7-day study on what the Bible says about suicide", days: 7, requestId: crypto.randomUUID() });
      expect(r, JSON.stringify(r)).toMatchObject({ ok: true });
      if (r.ok) expect(r.study.safety).toMatch(/988/);
      const sent = api.requests.slice(before);
      expect(sent.map(isCheck)).toEqual([true, false]);
      // The plan request carries the crisis care block (NEW-5), as before the owner instruction.
      expect(JSON.stringify(sent[1]!.messages)).toContain(JSON.stringify(CRISIS_CARE_GUIDANCE.slice(0, 60)).slice(1, -1));
    });

    it("on: a study topic the check flags gets the crisis guidance and is not generated (owner instruction, 12 December 2026)", async () => {
      const { SAFETY_TEXT } = await import("@/lib/biblical-ai/answer");
      const plansSent = (from: number) => api.requests.slice(from).filter((b) => toolChoice(b) === "submit_plan").length;
      on();
      await svc.from("ai_returned_requests").delete().eq("user_id", pro.id);
      let before = api.requests.length;
      const eventsBefore = (await svc.from("ai_usage_events").select("id", { count: "exact", head: true }).eq("user_id", pro.id)).count ?? 0;
      const requestId = crypto.randomUUID();
      const r = await svcMod.generateStudyPlan({ userId: pro.id, plan: "pro", topic: "QQ-ALPHA finding hope in a hard season", days: 7, requestId });
      expect(r, JSON.stringify(r)).toMatchObject({ ok: false, code: "deferred", crisis: true, guidance: SAFETY_TEXT });
      // Only the check was sent: no plan request.
      expect(api.requests.slice(before).map(isCheck)).toEqual([true]);
      expect(plansSent(before)).toBe(0);
      expect((await svc.from("biblical_ai_saved_studies").select("id", { count: "exact", head: true }).eq("request_id", requestId)).count).toBe(0);
      // Nothing counted against the member: the reservation is given back as "rerouted" (never counted), carrying the
      // check's own cost in the app's figures; the Biblical AI question reserved for it is given back too.
      expect((await svc.from("ai_usage_events").select("id", { count: "exact", head: true }).eq("user_id", pro.id)).count ?? 0).toBe(eventsBefore);
      const { data: returned } = await svc.from("ai_returned_requests").select("kind, charge_micros, failure_kind").eq("user_id", pro.id);
      expect(returned).toEqual([{ kind: "bible_study", charge_micros: checkCost, failure_kind: "rerouted" }]);
      const { data: question } = await svc.from("bible_ai_usage").select("status").eq("user_id", pro.id).order("created_at", { ascending: false }).limit(1).single();
      expect(question!.status).toBe("failed");
      // With the check off, the same topic is an ordinary study, made as before.
      off();
      before = api.requests.length;
      const plain = await svcMod.generateStudyPlan({ userId: pro.id, plan: "pro", topic: "QQ-ALPHA finding hope in a hard season", days: 7, requestId: crypto.randomUUID() });
      expect(plain, JSON.stringify(plain)).toMatchObject({ ok: true });
      if (plain.ok) expect(plain.study.safety ?? null).toBeNull();
      expect(plansSent(before)).toBe(1);
    });
  });
});
