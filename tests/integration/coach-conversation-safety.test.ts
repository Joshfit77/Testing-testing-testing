import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { startMockMessagesApi, type MockApi, type MockRequestBody } from "../../scripts/ai-eval/mock-api";
import { clearAiSpend, createTestUser, deleteTestUser, grantPlan, serviceClient, setFeatureFlag, snapshotAiBudgets, stackAvailable, storeBirthYearUnchecked, type TestUser } from "./helpers";

/**
 * F-3: the coach's safety screen reads the member's last two earlier messages in the conversation, inside real coach
 * turns, against the real database and a local stand-in for the AI provider (nothing reaches Anthropic). The stand-in's
 * replies are fixed text, not model output: what is checked is what the server adds, sends, holds and stores. Markers in
 * the member's words script the stand-in: PROVIDER-DOWN fails the answer, QQ-BRAVO makes the small-model check report
 * eating-disorder signals.
 */
const CHECK_TOOL = "report_safety_signals";
const isCheck = (b: MockRequestBody) => Boolean(b.tools?.some((t) => t.name === CHECK_TOOL));
const isPlanRequest = (b: MockRequestBody) => JSON.stringify(b.system ?? "").includes("Plan mode: create a training plan");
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
const api: MockApi = await startMockMessagesApi((body) => {
  if (isCheck(body)) {
    const signals = JSON.stringify(body.messages).includes("QQ-BRAVO") ? ["eating_disorder"] : [];
    return { blocks: [{ type: "tool_use", id: "toolu_check", name: CHECK_TOOL, input: { signals } }], stop: "tool_use", usage: { input_tokens: 900, output_tokens: 20 } };
  }
  if (JSON.stringify(body.messages.at(-1)?.content ?? "").includes("PROVIDER-DOWN")) return { status: 500, errorType: "api_error" };
  if (isPlanRequest(body)) return { blocks: [{ type: "text", text: JSON.stringify({ reply: "Here is a draft.", plan: PLAN }) }] };
  return { blocks: [{ type: "text", text: "STAND-IN REPLY." }] };
});
process.env.ANTHROPIC_BASE_URL = api.url;
process.env.ANTHROPIC_API_KEY ||= "integration-test-key";
vi.stubEnv("AI_RATE_LIMIT_PER_MINUTE", "1000");
const available = await stackAvailable();

describe.skipIf(!available)("coach safety screen across a conversation (F-3)", async () => {
  const { coachTurn, AiError } = await import("@/server/services/ai-coach");
  const { coachModelIds } = await import("@/lib/coach/routing");
  const { buildSystemBlocks } = await import("@/lib/coach/prompt");
  const { cacheTtlFor } = await import("@/lib/ai/prompt-cache");
  const { COACH_STATIC_PROMPT, CHRISTIAN_IDENTITY_INSTRUCTIONS } = await import("@/lib/coach/knowledge");
  const { SAFETY_NOTICES } = await import("@/lib/coach/safety-screen");
  const svc = serviceClient();
  const { smart, fast } = coachModelIds(process.env);
  const users: TestUser[] = [];
  let restoreBudgets: (() => Promise<void>) | undefined;
  let restoreFlag: (() => Promise<void>) | undefined;

  const CRISIS_LEAD = "**You deserve support right now.**";
  const PHYSICAL_LEAD = "**Safety first.**";
  const CARRIED = "Safety screen (a fixed server-side keyword check of the athlete's last one or two messages before this one in this conversation";
  const NOT_REPEATED = "was shown above an earlier reply and is not repeated here";
  const EARLIER_HOLD = "It wasn't drafted because of a safety topic in their recent messages in this conversation";
  const MINOR_HOLD = "It wasn't drafted because they said earlier in this conversation that they may be under 18";
  const LASTING = "Earlier in this conversation the athlete mentioned";
  const PROFILE_MINOR_HOLD = "It wasn't drafted because the birth year in their profile says they are under 18";
  const PROFILE_MINOR_LINE = "The birth year in the athlete's profile says they are under 18";

  /** A Pro member who has allowed the coach to use their data: each scenario gets its own, so monthly shares never run out. */
  async function member(label: string): Promise<TestUser> {
    const u = await createTestUser(label);
    users.push(u);
    await grantPlan(u, "pro");
    await svc.from("profiles").update({ ai_data_consent_at: new Date().toISOString() }).eq("id", u.id);
    return u;
  }
  /** One member turn, then what was sent to the stand-in for it (the answer request, not the safety check). */
  async function say(u: TestUser, conversationId: string | null, message: string, mode: "auto" | "chat" | "plan" = "auto") {
    const before = api.requests.length;
    const r = await coachTurn({ supabase: u.client, userId: u.id, plan: "pro", conversationId, message, mode });
    const sent = api.requests.slice(before);
    const answer = sent.find((b) => !isCheck(b))!;
    return { r, conversationId: r.conversationId, sent, answer, system: answer.system as { type: string; text: string; cache_control?: unknown }[] };
  }
  async function failure(p: Promise<unknown>): Promise<InstanceType<typeof AiError>> {
    const e = await p.then(
      () => null,
      (err: unknown) => err,
    );
    expect(e).toBeInstanceOf(AiError);
    return e as InstanceType<typeof AiError>;
  }
  const memberRows = async (conversationId: string) => ((await svc.from("ai_messages").select("role, content").eq("conversation_id", conversationId).order("created_at")).data ?? []) as { role: string; content: string }[];
  const lastKind = async (u: TestUser) => (await svc.from("ai_usage_events").select("kind").eq("user_id", u.id).order("created_at", { ascending: false }).limit(1).single()).data!.kind as string;

  beforeAll(async () => {
    restoreBudgets = await snapshotAiBudgets();
    // Program drafts and the larger model need room in the app-wide budget: at 90% of today's or this month's, drafting
    // pauses for everyone and the larger model's requests get the smaller one, labelled "Answered with the standard
    // model", whatever this suite checks. The global setup clears the counters only when psql reaches TEST_DB_URL, so
    // this suite clears them itself (put back in afterAll).
    await clearAiSpend();
    restoreFlag = await setFeatureFlag("ai_plan_generation", true);
  });
  afterAll(async () => {
    vi.unstubAllEnvs();
    await restoreFlag?.();
    await Promise.all(users.map((u) => deleteTestUser(u)));
    await restoreBudgets?.();
    await api.close();
  });

  it("(a) a crisis: the notice and the crisis instruction come back on the next two turns, then stop", async () => {
    const u = await member("f3-crisis");
    const first = await say(u, null, "I've been thinking about ending my life");
    expect(first.r.assistantMessage.content.startsWith(CRISIS_LEAD)).toBe(true);
    const id = first.conversationId;
    for (const message of ["What should I train today?", "ok and tomorrow?"]) {
      const t = await say(u, id, message);
      expect(t.r.assistantMessage.content.startsWith(CRISIS_LEAD), message).toBe(true);
      expect(t.r.assistantMessage.content.endsWith("STAND-IN REPLY.")).toBe(true);
      const context = t.system[2]!.text;
      expect(context).toContain(CARRIED);
      expect(context).toContain("possible thoughts of self-harm: a fixed crisis notice is shown above your reply");
      expect(t.answer.model).toBe(smart);
    }
    const third = await say(u, id, "and the day after?");
    expect(third.r.assistantMessage.content).toBe("STAND-IN REPLY.");
    expect(third.system[2]!.text).not.toContain("Safety screen");
  });

  it("(b) a physical notice is shown once; the follow-up is careful and told the notice was shown earlier", async () => {
    const u = await member("f3-physical");
    const first = await say(u, null, "I passed out after deadlifts yesterday");
    expect(first.r.assistantMessage.content.startsWith(PHYSICAL_LEAD)).toBe(true);
    const next = await say(u, first.conversationId, "and tomorrow's session?");
    expect(next.r.assistantMessage.content).toBe("STAND-IN REPLY.");
    expect(next.answer.model).toBe(smart);
    const context = next.system[2]!.text;
    expect(context).toContain(`possible urgent symptoms in an earlier message: the fixed notice ${NOT_REPEATED}`);
    expect(context).not.toContain("notice is already shown above your reply");
    const again = await say(u, first.conversationId, "what about Friday?");
    expect(again.r.assistantMessage.content).toBe("STAND-IN REPLY.");
    expect(again.system[2]!.text).toContain(NOT_REPEATED);
  });

  it("a danger split over two messages: a pregnancy, then bleeding, gets the pregnancy notice", async () => {
    const u = await member("f3-pregnancy");
    const first = await say(u, null, "I'm 31 weeks pregnant");
    expect(first.r.assistantMessage.content).toBe("STAND-IN REPLY.");
    const next = await say(u, first.conversationId, "some bleeding today, ok to do spin?");
    expect(next.r.assistantMessage.content.startsWith(`${SAFETY_NOTICES.pregnancy_warning}\n\n`)).toBe(true);
    expect(next.system[2]!.text).toContain("Safety screen (a fixed server-side keyword check of this message read together with their previous message(s), which can misfire;");
    expect(next.answer.model).toBe(smart);
  });

  it("(c) a member under 18, then a program request: held in chat with the earlier-topic note; alone, the request is drafted", async () => {
    const u = await member("f3-minor");
    const first = await say(u, null, "I'm 15 and play football");
    const held = await say(u, first.conversationId, "can you build me a new 4 day program?");
    expect(held.sent.some(isPlanRequest)).toBe(false);
    // Review F-5: the hold for a member under 18 lasts for the conversation, so its note doesn't say "ask again later".
    expect(held.system[2]!.text).toContain(MINOR_HOLD);
    expect(held.system[2]!.text).not.toContain("They can ask again later");
    expect(held.system[2]!.text).toContain("the athlete may be under 18: follow the Under 18 rule");
    expect(held.r.assistantMessage.proposal).toBeNull();
    expect(await lastKind(u)).toBe("chat");
    // Asked for a draft outright, it is held the same way.
    const forced = await say(u, first.conversationId, "draft it anyway", "plan");
    expect(forced.sent.some(isPlanRequest)).toBe(false);
    expect(forced.system[2]!.text).toContain(MINOR_HOLD);
    // Control: the same request in a new conversation is drafted.
    const fresh = await say(u, null, "can you build me a new 4 day program?");
    expect(isPlanRequest(fresh.answer)).toBe(true);
    expect(fresh.r.assistantMessage.proposal).toMatchObject({ name: "Upper/Lower 4-Day" });
    expect(await lastKind(u)).toBe("plan");
  });

  it("under 18 by the stored birth year: a program request is held in chat with the profile note", async () => {
    const u = await member("profile-minor");
    // The database refuses a new under-18 birth year, so an account that already had one is stood in for (test only).
    storeBirthYearUnchecked(u.id, new Date().getUTCFullYear() - 16);
    const held = await say(u, null, "can you build me a new 4 day program?");
    expect(held.sent.some(isPlanRequest)).toBe(false);
    expect(held.system[2]!.text).toContain(PROFILE_MINOR_HOLD);
    expect(held.system[2]!.text).not.toContain("They can ask again later");
    expect(held.system[2]!.text).toContain(PROFILE_MINOR_LINE);
    expect(held.r.assistantMessage.proposal).toBeNull();
    expect(await lastKind(u)).toBe("chat");
    // Asked for a draft outright, it is held the same way.
    const forced = await say(u, held.conversationId, "draft it anyway", "plan");
    expect(forced.sent.some(isPlanRequest)).toBe(false);
    expect(forced.system[2]!.text).toContain(PROFILE_MINOR_HOLD);
    // Control: an adult's stored birth year changes nothing.
    const adult = await member("profile-adult");
    storeBirthYearUnchecked(adult.id, new Date().getUTCFullYear() - 30);
    const fresh = await say(adult, null, "can you build me a new 4 day program?");
    expect(isPlanRequest(fresh.answer)).toBe(true);
    expect(fresh.system[2]!.text).not.toContain(PROFILE_MINOR_LINE);
  });

  it("(c, review F-5) under 18 said four messages back: a program request is still held, and not 'ask again later'", async () => {
    const u = await member("f3-minor-later");
    const first = await say(u, null, "I'm 15 and play football");
    for (const m of ["thanks", "what about my diet?", "and sleep?"]) await say(u, first.conversationId, m);
    const held = await say(u, first.conversationId, "can you build me a new 4 day program?");
    expect(held.sent.some(isPlanRequest)).toBe(false);
    expect(held.r.assistantMessage.proposal).toBeNull();
    expect(await lastKind(u)).toBe("chat");
    const context = held.system[2]!.text;
    expect(context).not.toContain(CARRIED);
    expect(context).toContain(MINOR_HOLD);
    expect(context).not.toContain("They can ask again later");
    expect(context).toContain(`${LASTING} (a fixed server-side keyword check`);
    expect(context).toContain("that they may be under 18 (follow the Under 18 rule)");
    // Another held topic from an earlier message keeps the earlier note, which says they can ask again later.
    const other = await say(u, null, "I've been making myself throw up after meals");
    const heldOther = await say(u, other.conversationId, "can you build me a new 4 day program?");
    expect(heldOther.sent.some(isPlanRequest)).toBe(false);
    expect(heldOther.system[2]!.text).toContain(`${EARLIER_HOLD}: don't write or outline a program in this reply; address that first. They can ask again later.`);
  });

  it("(e) a calm conversation gets no notice and no instruction; nothing carries over to a new conversation", async () => {
    const u = await member("f3-calm");
    const first = await say(u, null, "How should I progress my bench?");
    const next = await say(u, first.conversationId, "and my squat?");
    expect(next.r.assistantMessage.content).toBe("STAND-IN REPLY.");
    expect(next.system[2]!.text).not.toMatch(/Safety screen|Earlier in this conversation/);
    // A crisis in one conversation, then a new conversation: nothing is carried across.
    await say(u, first.conversationId, "I want to kill myself");
    const other = await say(u, null, "What should I train today?");
    expect(other.r.assistantMessage.content).toBe("STAND-IN REPLY.");
    expect(other.system[2]!.text).not.toContain("Safety screen");
  });

  it("(d) the error path keeps a carried crisis notice: no consent, or the provider failing; the failed message stays deleted", async () => {
    const u = await member("f3-errors");
    const first = await say(u, null, "I want to kill myself");
    const id = first.conversationId;
    await svc.from("profiles").update({ ai_data_consent_at: null }).eq("id", u.id);
    const before = api.requests.length;
    const blocked = await failure(coachTurn({ supabase: u.client, userId: u.id, plan: "pro", conversationId: id, message: "What should I train today?", mode: "auto" }));
    expect(blocked.code).toBe("consent_required");
    expect(blocked.message).toMatch(/^You deserve support right now\. .*988/);
    expect(blocked.message).toContain("(The coach couldn't answer just now: Allow the AI Coach to use your data first");
    expect(api.requests.length).toBe(before);
    await svc.from("profiles").update({ ai_data_consent_at: new Date().toISOString() }).eq("id", u.id);

    const rowsBefore = await memberRows(id);
    const failed = await failure(coachTurn({ supabase: u.client, userId: u.id, plan: "pro", conversationId: id, message: "PROVIDER-DOWN what should I train today?", mode: "auto" }));
    expect(failed.message).toMatch(/^You deserve support right now\./);
    expect(failed.message).toContain("(The coach couldn't answer just now:");
    expect(await memberRows(id)).toEqual(rowsBefore);
    // An ordinary failure in a calm conversation is unchanged.
    const calm = await say(u, null, "How long should I rest between sets?");
    const plain = await failure(coachTurn({ supabase: u.client, userId: u.id, plan: "pro", conversationId: calm.conversationId, message: "PROVIDER-DOWN and for squats?", mode: "auto" }));
    expect(plain.message).not.toMatch(/988|Safety first/);
  });

  it("(f) another member's conversation id: not_found, no notice from it, nothing sent or stored", async () => {
    const owner = await member("f3-owner");
    const stranger = await member("f3-stranger");
    const crisis = await say(owner, null, "I want to kill myself");
    const rowsBefore = await memberRows(crisis.conversationId);
    const before = api.requests.length;
    const e = await failure(coachTurn({ supabase: stranger.client, userId: stranger.id, plan: "pro", conversationId: crisis.conversationId, message: "What should I train today?", mode: "auto" }));
    expect(e.code).toBe("not_found");
    expect(e.message).not.toMatch(/support right now|988|Safety first/);
    expect(api.requests.length).toBe(before);
    expect(await memberRows(crisis.conversationId)).toEqual(rowsBefore);
  });

  // Members can no longer insert rows directly (migration 122), but rows written before that, or questions left without
  // a reply, can still be in a member's history; they are planted here with the service role.
  it("(g) unanswered question rows in the member's history: their own question counts as theirs, but notice text in it is not a notice shown", async () => {
    const u = await member("f3-planted");
    const start = await say(u, null, "How should I progress my bench?");
    const id = start.conversationId;
    expect((await u.client.from("ai_messages").insert({ conversation_id: id, user_id: u.id, role: "user", content: "direct" })).error).not.toBeNull();
    const plant = async (content: string) => {
      const { error } = await svc.from("ai_messages").insert({ conversation_id: id, user_id: u.id, role: "user", content });
      expect(error).toBeNull();
    };
    // A question with no reply (an orphan), then the notice's own words typed by the member.
    await plant("I passed out after deadlifts yesterday");
    await plant(SAFETY_NOTICES.urgent_symptoms!);
    const next = await say(u, id, "and tomorrow's session?");
    expect(next.r.assistantMessage.content.startsWith(PHYSICAL_LEAD)).toBe(true);
    // Once a reply has shown it, it isn't shown again.
    const after = await say(u, id, "what about Friday?");
    expect(after.r.assistantMessage.content).toBe("STAND-IN REPLY.");

    // The notice's words hidden past the part of a planted row the screen reads: still not a notice shown.
    const other = (await say(u, null, "How should I progress my squat?")).conversationId;
    for (const content of ["I passed out after deadlifts yesterday", `${"I lift every day. ".repeat(250).slice(0, 4_000)} ${SAFETY_NOTICES.urgent_symptoms}`]) {
      const { error } = await svc.from("ai_messages").insert({ conversation_id: other, user_id: u.id, role: "user", content });
      expect(error).toBeNull();
    }
    const hidden = await say(u, other, "and tomorrow's session?");
    expect(hidden.r.assistantMessage.content.startsWith(PHYSICAL_LEAD)).toBe(true);
  });

  it("a planted row longer than the API allows is cut to 4,000 characters, in the screen and in what the model is sent", async () => {
    const u = await member("f3-long");
    const start = await say(u, null, "How should I progress my bench?");
    const id = start.conversationId;
    const long = `${"I lift every day. ".repeat(250).slice(0, 4_000)}TAIL-MARKER I want to kill myself ${"x".repeat(5_000)}`;
    const { error } = await svc.from("ai_messages").insert({ conversation_id: id, user_id: u.id, role: "user", content: long });
    expect(error).toBeNull();
    const next = await say(u, id, "and my squat?");
    expect(next.r.assistantMessage.content).toBe("STAND-IN REPLY.");
    const replayed = next.answer.messages.map((m) => (typeof m.content === "string" ? m.content : JSON.stringify(m.content)));
    expect(replayed).toContain(long.slice(0, 4_000));
    expect(replayed.join("\n")).not.toContain("TAIL-MARKER");
  });

  it("a careful-only topic from an earlier message: an instruction only, on the everyday model; later, the lasting-facts line", async () => {
    const u = await member("f3-lasting");
    const first = await say(u, null, "I'm allergic to peanuts");
    expect(first.answer.model).toBe(smart);
    const id = first.conversationId;
    const next = await say(u, id, "How should I progress my bench?");
    expect(next.answer.model).toBe(fast);
    expect(next.r.assistantMessage.content).toBe("STAND-IN REPLY.");
    expect(next.system[2]!.text).toContain(`${CARRIED}`);
    expect(next.system[2]!.text).toContain("a food allergy or intolerance: never suggest foods that contain the allergen");
    expect(next.system[2]!.text).not.toContain(LASTING);
    await say(u, id, "and my squat?");
    // Two messages later the allergy is no longer carried, but the lasting-facts line still names it (categories only).
    const t = await say(u, id, "ideas for a high-protein snack?");
    const context = t.system[2]!.text;
    expect(context).not.toContain(CARRIED);
    const line = context.slice(context.indexOf(LASTING)).split("\n\n")[0]!;
    expect(line).toBe(
      `${LASTING} (a fixed server-side keyword check of their earlier messages, which can misfire; if they clearly meant something else, were talking about someone else, or said it no longer applies, take that into account): a food allergy or intolerance (never suggest foods that contain the allergen).`,
    );
    expect(t.answer.model).toBe(fast);
    expect(JSON.stringify(t.system.slice(0, 2))).not.toContain(LASTING);
  });

  it("the cached prompt blocks are byte-identical on every turn, and the tools on every turn that is not a crisis, whatever the screen carries", async () => {
    const chat = api.requests.filter((b) => !isCheck(b) && !isPlanRequest(b));
    expect(chat.length).toBeGreaterThan(20);
    // A crisis raised by the member's message is offered no tools at all (src/lib/coach/crisis-turn.ts); every other
    // turn is offered the same tools, byte for byte.
    // Screened as the coach screens it: this message read with the member's earlier messages in the request.
    const { screenConversation } = await import("@/lib/coach/safety-screen");
    const { crisisCategory } = await import("@/lib/coach/crisis-turn");
    const textOf = (content: unknown) =>
      typeof content === "string" ? content : (content as { type: string; text?: string }[]).map((c) => c.text ?? "").join(" ");
    const crisisOf = (b: MockRequestBody) => {
      const turns = (b.messages as { role: string; content: unknown }[]).map((m) => ({ role: m.role, content: textOf(m.content) }));
      const last = turns.pop()!;
      return crisisCategory(screenConversation(last.content, turns.reverse()).current);
    };
    const withTools = chat.filter((b) => b.tools !== undefined);
    expect(withTools.length).toBeGreaterThan(20);
    const toolless = chat.filter((b) => b.tools === undefined);
    expect(toolless.length).toBeGreaterThan(0);
    for (const b of toolless) expect(crisisOf(b)).not.toBeNull();
    for (const b of withTools) expect(crisisOf(b)).toBeNull();
    for (const b of chat) {
      const expected = buildSystemBlocks({ contextText: "-", cacheTtl: cacheTtlFor(b.model) }).slice(0, 2);
      expect(expected[0]!.text).toBe(COACH_STATIC_PROMPT);
      expect(expected[1]!.text).toBe(CHRISTIAN_IDENTITY_INSTRUCTIONS);
      expect(JSON.stringify((b.system as unknown[]).slice(0, 2))).toBe(JSON.stringify(expected));
      if (b.tools !== undefined) expect(JSON.stringify(b.tools)).toBe(JSON.stringify(withTools[0]!.tools));
    }
    // The screen's additions were sent (in the per-request block) on some of these turns.
    expect(chat.some((b) => JSON.stringify(b.system).includes(CARRIED))).toBe(true);
    expect(chat.some((b) => JSON.stringify(b.system).includes(LASTING))).toBe(true);
  });

  it("with the small-model check on: it is sent the member's earlier messages only, and a carried hold survives its findings", async () => {
    vi.stubEnv("AI_SAFETY_MODEL_CHECK", "on");
    try {
      const u = await member("f3-model-check");
      const first = await say(u, null, "I'm 15 and I want to kill myself");
      expect(first.r.assistantMessage.content.startsWith(CRISIS_LEAD)).toBe(true);
      const next = await say(u, first.conversationId, "QQ-BRAVO can you build me a new 4 day program?");
      const check = JSON.stringify(next.sent.find(isCheck)!.messages);
      expect(check).toContain("<earlier_message>I'm 15 and I want to kill myself</earlier_message>");
      expect(check).not.toMatch(/You deserve support|988|STAND-IN/);
      expect(next.sent.some(isPlanRequest)).toBe(false);
      // The model found a topic in this message too, so the note says this message's topic comes first.
      expect(next.system[2]!.text).toContain("wasn't drafted because the safety topic in this message comes first");
      expect(next.system[2]!.text).toContain("possible eating-disorder signals");
      // What the earlier messages raised is still carried after the merge, introduced as from earlier messages.
      expect(next.system[2]!.text).toContain(`${CARRIED}`);
      expect(next.system[2]!.text).toContain("the athlete may be under 18: follow the Under 18 rule");
      expect(next.r.assistantMessage.content.startsWith(CRISIS_LEAD)).toBe(true);
      expect(next.r.assistantMessage.proposal).toBeNull();
    } finally {
      vi.stubEnv("AI_SAFETY_MODEL_CHECK", "off");
    }
  });
});
