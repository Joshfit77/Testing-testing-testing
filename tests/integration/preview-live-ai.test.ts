import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startMockMessagesApi, type MockAnswer, type MockApi, type MockRequestBody } from "../../scripts/ai-eval/mock-api";
import { anonClient, clearAiSpend, createTestUser, deleteTestUser, grantPlan, makeAdmin, serviceClient, setFeatureFlag, snapshotAiBudgets, stackAvailable, type TestUser } from "./helpers";
import { approve, founderTestState, sql } from "./founder-ai-test-helpers";

/**
 * Live AI in the private preview, for the founder's own account only (src/lib/demo/preview-live-ai.ts,
 * docs/phase-5/FOUNDER-TEST-GUIDE.md), against the real test database: the app runs as the demo, the preview's switch is
 * on with a made-up key, and a local stand-in plays the AI provider (it records each request and its headers). Nothing
 * here can reach a real provider: the stand-in is on this machine, and the key is a made-up string.
 *
 * Since migration 134 the founder's account is answered live only on the founder pathway: an administrator signed in
 * with two-step sign-in, on the tester list, not a demo account, under an approved cap, with the deployment's ceiling
 * (FOUNDER_AI_TEST_MAX_USD) above $0 and PREVIEW_AI_SIMULATED_ONLY not set. It then reaches the stand-in with the
 * preview's key; any other account in the preview gets the script's replies, labelled as simulated, and sends nothing;
 * a missing condition (no key, off the list, no second factor, no ceiling, a cap reached) falls back to simulated
 * without an error, with a notice for the founder where it helps; the preview's money limits apply to live requests;
 * and the start-up's own step really puts the sample member on the list.
 */
const PREVIEW_KEY = "preview-FAKE-TEST-ONLY-not-a-key";
const LIVE_TEXT = "Stand-in reply: keep the bar over mid-foot.";
const STUDY = { title: "God's love", answer: "God loved the world and gave His Son (John 3:16).", scripture: [{ reference: "John 3:16", quote: "For God so loved the world" }], application: "Trust Him." };

function answer(body: MockRequestBody): MockAnswer {
  const forced = (body as MockRequestBody & { tool_choice?: { type: string; name?: string } }).tool_choice;
  if (body.output_config?.format) return { blocks: [{ type: "text", text: JSON.stringify(STUDY) }] };
  if (forced?.type === "tool" && forced.name) return { blocks: [{ type: "tool_use", id: "toolu_preview_1", name: forced.name, input: STUDY }], stop: "tool_use" };
  return { blocks: [{ type: "text", text: LIVE_TEXT }] };
}
const api: MockApi = await startMockMessagesApi((body) => answer(body));
// The app runs as the private preview does: the demo, with the preview's switch and key (no deployment key at all).
process.env.DEMO_MODE = "true";
process.env.PREVIEW_LIVE_AI = "founder";
process.env.PREVIEW_ANTHROPIC_API_KEY = PREVIEW_KEY;
process.env.ANTHROPIC_BASE_URL = api.url;
process.env.AI_RATE_LIMIT_PER_MINUTE = "100";
process.env.BIBLICAL_AI_PRO_PER_MINUTE = "100";
process.env.FOUNDER_AI_TEST_MAX_USD = "5";
delete process.env.PREVIEW_AI_SIMULATED_ONLY;
delete process.env.VERCEL_ENV;
delete process.env.STRIPE_LIVE_APPROVED;
const available = await stackAvailable();

describe.skipIf(!available)("live AI in the private preview: the founder's account only", async () => {
  const svc = serviceClient();
  const { coachTurn, AiError } = await import("@/server/services/ai-coach");
  const { askBiblicalAi } = await import("@/server/services/biblical-ai");
  const { SIMULATED_LABEL } = await import("@/lib/demo/simulated-ai");
  const { SIMULATED_STUDY_NOTICE } = await import("@/lib/demo/simulated-biblical-ai");
  let founder: TestUser;
  let member: TestUser;
  const restore: (() => Promise<void>)[] = [];
  let state: ReturnType<typeof founderTestState>;

  const sources = async (u: TestUser) => ((await svc.from("ai_usage_events").select("answer_source").eq("user_id", u.id).order("created_at")).data ?? []).map((r) => r.answer_source as string);
  const chat = (u: TestUser, message = "What's one cue for my squat?") => coachTurn({ supabase: u.client, userId: u.id, plan: "pro", conversationId: null, message, mode: "chat" });
  // Asked as the route asks: with the member's own sign-in (founder testing reads who is asking from it).
  const ask = (u: TestUser, session: TestUser["client"] | null = u.client) => askBiblicalAi({ userId: u.id, plan: "pro", question: "What does John 3:16 mean?", depth: "standard", category: "scripture", requestId: crypto.randomUUID(), session });

  beforeAll(async () => {
    restore.push(await snapshotAiBudgets());
    await clearAiSpend();
    restore.push(await setFeatureFlag("ai_coach", true), await setFeatureFlag("ai_coach_public", false), await setFeatureFlag("biblical_ai", true));
    [founder, member] = await Promise.all([createTestUser("preview-founder"), createTestUser("preview-other")]);
    await Promise.all([grantPlan(founder, "pro"), grantPlan(member, "pro")]);
    await svc.from("profiles").update({ ai_data_consent_at: new Date().toISOString() }).in("id", [founder.id, member.id]);
    process.env.PREVIEW_LIVE_AI_USER_ID = founder.id;
    expect((await svc.from("ai_live_testers").insert({ user_id: founder.id, note: "Integration: the preview's founder account" })).error).toBeNull();
    // The founder pathway: an administrator with two-step sign-in, and an approved cap.
    state = founderTestState();
    await makeAdmin(founder);
    expect((await approve(founder.client, 5, 3)).error).toBeNull();
  });
  afterAll(async () => {
    for (const k of ["DEMO_MODE", "PREVIEW_LIVE_AI", "PREVIEW_ANTHROPIC_API_KEY", "PREVIEW_LIVE_AI_USER_ID", "AI_GLOBAL_DAILY_BUDGET_USD", "FOUNDER_AI_TEST_MAX_USD", "PREVIEW_AI_SIMULATED_ONLY"]) delete process.env[k];
    state?.restore([founder?.id, member?.id].filter(Boolean) as string[]);
    await Promise.all([deleteTestUser(founder), deleteTestUser(member)]);
    for (const r of restore.reverse()) await r();
    await api.close();
  });

  it("the founder's coach replies come from the provider, sent with the preview's own key, and are recorded as such", async () => {
    const before = api.requests.length;
    const r = await chat(founder);
    expect(r.assistantMessage.content).toContain(LIVE_TEXT);
    expect(r.assistantMessage.content).not.toContain(SIMULATED_LABEL);
    expect(api.requests.length).toBeGreaterThan(before);
    for (const h of api.headers.slice(before)) expect(h["x-api-key"]).toBe(PREVIEW_KEY);
    // A local stand-in answered, so it is recorded as one; against the real provider this reads "live".
    expect(await sources(founder)).toEqual(["stand_in"]);
    // Held and settled on the founder pathway, with the readout the screen shows.
    expect(r.founderTest).toMatchObject({ source: "stand_in", totalCapMicros: 5_000_000, dayCapMicros: 3_000_000 });
    expect(r.founderTest!.answerMicros).toBeGreaterThan(0);
  });

  it("the founder's account is simulated, with a notice where it helps, whenever a condition is missing", async () => {
    const before = api.requests.length;
    // Signed in without the second factor.
    const aal1 = anonClient();
    expect((await aal1.auth.signInWithPassword({ email: founder.email, password: "Integration-Test-1" })).error).toBeNull();
    const noMfa = await coachTurn({ supabase: aal1, userId: founder.id, plan: "pro", conversationId: null, message: "One squat cue?", mode: "chat" });
    expect(noMfa.assistantMessage.content).toContain(SIMULATED_LABEL);
    expect(noMfa.founderTest?.notice).toContain("two-step");
    await aal1.auth.signOut();
    // No ceiling on this deployment.
    process.env.FOUNDER_AI_TEST_MAX_USD = "0";
    const zero = await chat(founder);
    expect(zero.assistantMessage.content).toContain(SIMULATED_LABEL);
    expect(zero.founderTest?.notice).toBe("Founder live testing isn't approved yet; replies are simulated.");
    process.env.FOUNDER_AI_TEST_MAX_USD = "5";
    // The preview held to simulated answers.
    process.env.PREVIEW_AI_SIMULATED_ONLY = "1";
    const held = await chat(founder);
    expect(held.assistantMessage.content).toContain(SIMULATED_LABEL);
    delete process.env.PREVIEW_AI_SIMULATED_ONLY;
    expect(api.requests.length).toBe(before);
  });

  it("at the approved cap the founder's replies are simulated, with the amount, and nothing is sent", async () => {
    expect((await approve(founder.client, 0.65, 0.65)).error).toBeNull();
    const [approvalId] = sql(`select id from public.founder_ai_test_approvals where revoked_at is null and superseded_at is null`)[0]!;
    const spent = Number(sql(`select coalesce(sum(coalesce(settled_micros, held_micros)), 0) from public.founder_ai_test_requests`)[0]![0]);
    const fill = Math.max(0, 650_000 - spent - 10_000);
    expect((await svc.from("founder_ai_test_requests").insert({ approval_id: approvalId, user_id: founder.id, assistant: "coach", kind: "chat", tier: "fast", held_micros: fill, settled_micros: fill, status: "settled" })).error).toBeNull();
    try {
      const before = api.requests.length;
      const r = await chat(founder);
      expect(r.assistantMessage.content).toContain(SIMULATED_LABEL);
      expect(r.founderTest).toMatchObject({ source: "simulated", answerMicros: 0, notice: "Founder live testing has reached its approved $0.65; replies are simulated now." });
      expect(api.requests.length).toBe(before);
    } finally {
      expect((await approve(founder.client, 5, 3)).error).toBeNull();
    }
  });

  it("a demo-flagged account is never answered live, even as an approved administrator on the list", async () => {
    expect((await svc.auth.admin.updateUserById(founder.id, { app_metadata: { demo: true } })).error).toBeNull();
    try {
      // A fresh sign-in carries the flag; the database reads it from the account itself either way.
      const before = api.requests.length;
      const r = await chat(founder);
      expect(r.assistantMessage.content).toContain(SIMULATED_LABEL);
      expect(api.requests.length).toBe(before);
    } finally {
      expect((await svc.auth.admin.updateUserById(founder.id, { app_metadata: { demo: null } })).error).toBeNull();
    }
  });

  it("any other account in the preview gets the script's reply, labelled as simulated, and nothing is sent", async () => {
    const before = api.requests.length;
    const r = await chat(member);
    expect(r.assistantMessage.content).toContain(SIMULATED_LABEL);
    expect(api.requests.length).toBe(before);
    expect(await sources(member)).toEqual(["simulated"]);
  });

  it("Biblical AI: live for the founder (no simulated notice) with a cost readout, simulated and labelled for anyone else", async () => {
    let before = api.requests.length;
    const live = await ask(founder);
    expect(live.ok).toBe(true);
    if (!live.ok) return;
    expect(live.answer.notices ?? []).not.toContain(SIMULATED_STUDY_NOTICE);
    expect(api.requests.length).toBeGreaterThan(before);
    for (const h of api.headers.slice(before)) expect(h["x-api-key"]).toBe(PREVIEW_KEY);
    expect(live.founderTest).toMatchObject({ source: "stand_in", totalCapMicros: 5_000_000, dayCapMicros: 3_000_000 });
    expect(live.founderTest!.answerMicros).toBeGreaterThan(0);

    // Without the founder's own sign-in nothing identifies the founder: simulated, nothing sent.
    before = api.requests.length;
    const noSession = await ask(founder, null);
    expect(noSession.ok && noSession.answer.notices?.[0]).toBe(SIMULATED_STUDY_NOTICE);
    expect(api.requests.length).toBe(before);

    before = api.requests.length;
    const sim = await ask(member);
    expect(sim.ok).toBe(true);
    if (!sim.ok) return;
    expect(sim.answer.notices?.[0]).toBe(SIMULATED_STUDY_NOTICE);
    expect(api.requests.length).toBe(before);
  });

  it("without a key (the secret removed or empty), the founder's replies are simulated again, with no error", async () => {
    process.env.PREVIEW_ANTHROPIC_API_KEY = "  ";
    try {
      const before = api.requests.length;
      const r = await chat(founder);
      expect(r.assistantMessage.content).toContain(SIMULATED_LABEL);
      expect(api.requests.length).toBe(before);
      const study = await ask(founder);
      expect(study.ok && study.answer.notices?.[0]).toBe(SIMULATED_STUDY_NOTICE);
      expect(api.requests.length).toBe(before);
    } finally {
      process.env.PREVIEW_ANTHROPIC_API_KEY = PREVIEW_KEY;
    }
  });

  it("the preview's money limits apply to the founder's live requests", async () => {
    process.env.AI_GLOBAL_DAILY_BUDGET_USD = "0";
    try {
      const before = api.requests.length;
      const err = await chat(founder).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(AiError);
      expect((err as InstanceType<typeof AiError>).code).toBe("budget_global");
      expect(api.requests.length).toBe(before);
    } finally {
      delete process.env.AI_GLOBAL_DAILY_BUDGET_USD;
    }
  });

  it("off the tester list, the founder's account is simulated too", async () => {
    await svc.from("ai_live_testers").delete().eq("user_id", founder.id);
    const before = api.requests.length;
    const r = await chat(founder);
    expect(r.assistantMessage.content).toContain(SIMULATED_LABEL);
    expect(api.requests.length).toBe(before);
  });

  it("the start-up step puts the sample member, and only it, on the tester list, and never writes the key", async () => {
    const sample = await createTestUser("preview-sample");
    try {
      const dir = mkdtempSync(path.join(tmpdir(), "preview-live-ai-it-"));
      mkdirSync(path.join(dir, ".preview"));
      const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
      const env: NodeJS.ProcessEnv = {
        NODE_ENV: "test",
        PATH: process.env.PATH ?? "",
        HOME: dir,
        CODESPACE_NAME: "integration",
        API_URL: url,
        ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
        SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY!,
        DEMO_ACCOUNT_EMAIL: sample.email,
        DEMO_ACCOUNT_PASSWORD: "Integration-Test-1",
        PREVIEW_ANTHROPIC_API_KEY: PREVIEW_KEY,
      };
      const out = execFileSync("bash", ["-c", `. "${path.resolve("scripts/preview/lib.sh")}"; preview_live_ai`], { cwd: dir, env, encoding: "utf8" });
      expect(out).not.toContain(PREVIEW_KEY);
      expect(readFileSync(path.join(dir, ".preview/live-ai"), "utf8")).toContain("key found, but replies stay simulated: the sample member is a demo account");
      expect(readFileSync(path.join(dir, ".preview/live-ai-account"), "utf8").trim()).toBe(sample.id);
      const { data } = await svc.from("ai_live_testers").select("user_id, expires_at").eq("user_id", sample.id).single();
      expect(data).toMatchObject({ user_id: sample.id, expires_at: null });
      // Run again (every start does): still one row, no error.
      execFileSync("bash", ["-c", `. "${path.resolve("scripts/preview/lib.sh")}"; preview_live_ai`], { cwd: dir, env, encoding: "utf8" });
      expect((await svc.from("ai_live_testers").select("user_id", { count: "exact", head: true }).eq("user_id", sample.id)).count).toBe(1);
      for (const f of [".preview/live-ai", ".preview/live-ai-account"]) expect(readFileSync(path.join(dir, f), "utf8")).not.toContain(PREVIEW_KEY);
    } finally {
      await deleteTestUser(sample);
    }
  });
});
