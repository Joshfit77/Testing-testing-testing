import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startMockMessagesApi, type MockAnswer, type MockApi } from "../../scripts/ai-eval/mock-api";
import { anonClient, createTestUser, deleteTestUser, grantPlan, makeAdmin, serviceClient, snapshotAiBudgets, stackAvailable, type TestUser } from "./helpers";
import { approve, founderTestState, sql } from "./founder-ai-test-helpers";

/**
 * Founder-only live AI testing through the app's own code paths (migration 134; src/server/services/founder-ai-test.ts).
 * A local stand-in answers, so nothing reaches the AI provider; AI_LIVE_GATE=enforce makes the server apply the live
 * gate as it would for the real provider. The public switch stays off throughout: the founder pathway never needs it.
 */
let answer: () => MockAnswer = () => ({ blocks: [{ type: "text", text: "Keep the bar over mid-foot." }], usage: { input_tokens: 2000, output_tokens: 200 } });
const api: MockApi = await startMockMessagesApi(() => answer());
process.env.ANTHROPIC_BASE_URL = api.url;
process.env.ANTHROPIC_API_KEY ||= "integration-test-key";
const available = await stackAvailable();

describe.skipIf(!available)("founder live AI testing through the app", async () => {
  const { coachTurn, withAiRequest, AiError } = await import("@/server/services/ai-coach");
  const svc = serviceClient();
  const users: TestUser[] = [];
  const restores: (() => Promise<void>)[] = [];
  let state: ReturnType<typeof founderTestState>;
  let founder: TestUser;
  let tester: TestUser;
  const saved = { gate: process.env.AI_LIVE_GATE, max: process.env.FOUNDER_AI_TEST_MAX_USD, perMinute: process.env.AI_RATE_LIMIT_PER_MINUTE };

  type Err = InstanceType<typeof AiError>;
  const turn = (u: TestUser, message = "Squat cue?", session = u.client) =>
    coachTurn({ supabase: session, userId: u.id, plan: "pro", conversationId: null, message, mode: "chat" });
  const failure = async (p: Promise<unknown>) => {
    const e = await p.then(() => null, (x: unknown) => x);
    expect(e).toBeInstanceOf(AiError);
    return e as Err;
  };
  const explain = (u: TestUser, extra: Record<string, unknown>) =>
    withAiRequest({ supabase: u.client, userId: u.id, plan: "pro", kind: "food_explain", tier: "fast", ...extra }, async ({ client, model, source }) => {
      const r = await client.messages.create({ model, max_tokens: 50, messages: [{ role: "user", content: "hi" }] });
      return { value: source, inputTokens: r.usage.input_tokens, outputTokens: r.usage.output_tokens };
    });
  const ask = (u: TestUser, extra: Record<string, unknown>) =>
    withAiRequest({ supabase: svc, userId: u.id, plan: "pro", kind: "bible_study", tier: "fast", ...extra }, async ({ client, model, source }) => {
      const r = await client.messages.create({ model, max_tokens: 50, messages: [{ role: "user", content: "What does John 3:16 say?" }] });
      return { value: source, inputTokens: r.usage.input_tokens, outputTokens: r.usage.output_tokens };
    });
  const founderRows = () => sql(`select status, settled_micros, held_micros, coalesce(failure_kind, ''), coalesce(answer_source, '') from public.founder_ai_test_requests where user_id = '${founder.id}'::uuid order by created_at`);
  const usageRows = (u: TestUser) => Number(sql(`select count(*) from public.ai_usage_events where user_id = '${u.id}'::uuid`)[0]![0]);

  beforeAll(async () => {
    state = founderTestState();
    restores.push(await snapshotAiBudgets());
    const created = await Promise.all(["fpath-founder", "fpath-tester"].map((l) => createTestUser(l)));
    [founder, tester] = created as [TestUser, TestUser];
    users.push(founder, tester);
    await Promise.all([grantPlan(founder, "pro"), grantPlan(tester, "pro")]);
    await makeAdmin(founder);
    await svc.from("profiles").update({ ai_data_consent_at: new Date().toISOString() }).in("id", [founder.id, tester.id]);
    expect(
      (
        await svc.from("ai_live_testers").insert([
          { user_id: founder.id, note: "Integration: founder test account" },
          { user_id: tester.id, note: "Integration: tester who is not an admin" },
        ])
      ).error,
    ).toBeNull();
    process.env.AI_LIVE_GATE = "enforce";
    process.env.AI_RATE_LIMIT_PER_MINUTE = "60";
    delete process.env.FOUNDER_AI_TEST_MAX_USD;
  });

  afterAll(async () => {
    for (const [k, v] of [["AI_LIVE_GATE", saved.gate], ["FOUNDER_AI_TEST_MAX_USD", saved.max], ["AI_RATE_LIMIT_PER_MINUTE", saved.perMinute]] as const) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    state?.restore(users.map((u) => u.id));
    for (const r of restores.reverse()) await r();
    await svc.from("ai_live_testers").delete().in("user_id", users.map((u) => u.id));
    await Promise.all(users.map((u) => deleteTestUser(u)));
    await api.close();
  });

  it("the public switch is off, and stays off for everything below", async () => {
    const { data } = await svc.from("feature_flags").select("enabled").eq("key", "ai_coach_public").maybeSingle();
    expect(data?.enabled ?? false).toBe(false);
  });

  it("a tester who isn't an administrator no longer gets live answers, before anything is reserved or sent", async () => {
    const before = api.requests.length;
    expect((await failure(turn(tester))).code).toBe("not_open");
    expect(api.requests.length).toBe(before);
    expect(usageRows(tester)).toBe(0);
  });

  it("ships inert: an approved founder gets nothing while the deployment's ceiling is unset", async () => {
    expect((await approve(founder.client, 2, 1)).error).toBeNull();
    const before = api.requests.length;
    expect((await failure(turn(founder))).code).toBe("not_open");
    process.env.FOUNDER_AI_TEST_MAX_USD = "not-a-number";
    expect((await failure(turn(founder))).code).toBe("not_open");
    process.env.FOUNDER_AI_TEST_MAX_USD = "0";
    expect((await failure(turn(founder))).code).toBe("not_open");
    expect(api.requests.length).toBe(before);
    expect(founderRows()).toEqual([]);
    expect(usageRows(founder)).toBe(0);
  });

  it("with a ceiling, the founder's coach answer holds a founder reservation, is settled at its cost and carries the readout", async () => {
    process.env.FOUNDER_AI_TEST_MAX_USD = "2";
    const result = await turn(founder);
    expect(result.assistantMessage.content).toContain("mid-foot");
    const ft = result.founderTest!;
    expect(ft).toBeDefined();
    // A local stand-in answered: recorded as such, never as live.
    expect(ft.source).toBe("stand_in");
    const [usage] = sql(`select cost_micros, founder_test, answer_source from public.ai_usage_events where user_id = '${founder.id}'::uuid`);
    expect(usage![1]).toBe("t");
    expect(ft.answerMicros).toBe(Number(usage![0]));
    expect(ft.answerMicros).toBeGreaterThan(0);
    expect(ft.totalCapMicros).toBe(2_000_000);
    expect(ft.dayCapMicros).toBe(1_000_000);
    expect(ft.totalMicros).toBeGreaterThanOrEqual(ft.answerMicros);
    expect(founderRows()).toEqual([["settled", usage![0], expect.any(String), "", "stand_in"]]);
  });

  it("the deployment's ceiling lowers the approved caps", async () => {
    process.env.FOUNDER_AI_TEST_MAX_USD = "0.90";
    const result = await turn(founder);
    expect(result.founderTest!.totalCapMicros).toBe(900_000);
    expect(result.founderTest!.dayCapMicros).toBe(900_000);
    process.env.FOUNDER_AI_TEST_MAX_USD = "2";
  });

  it("the same founder signed in without the second factor is refused", async () => {
    const aal1 = anonClient();
    expect((await aal1.auth.signInWithPassword({ email: founder.email, password: "Integration-Test-1" })).error).toBeNull();
    const before = api.requests.length;
    expect((await failure(turn(founder, "Squat cue?", aal1))).code).toBe("not_open");
    expect(api.requests.length).toBe(before);
    await aal1.auth.signOut();
  });

  it("a service client never stands in for the founder's own sign-in", async () => {
    const before = api.requests.length;
    expect((await failure(turn(founder, "Squat cue?", svc))).code).toBe("not_open");
    expect((await failure(ask(founder, { assistant: "biblical", session: svc }))).code).toBe("not_open");
    expect(api.requests.length).toBe(before);
  });

  it("other AI features stay closed outside the demo, even for the approved founder", async () => {
    const before = api.requests.length;
    expect((await failure(explain(founder, { session: founder.client }))).code).toBe("not_open");
    // Asking for an assistant the request isn't (a Biblical question sent as a food explanation) changes nothing.
    expect((await failure(explain(founder, { session: founder.client, assistant: "biblical" }))).code).toBe("not_open");
    expect(api.requests.length).toBe(before);
  });

  it("the older Bible study helper is retired: no answering path is left to reach, for the founder or anyone (E-13b)", async () => {
    const before = api.requests.length;
    await expect(import(/* @vite-ignore */ ["@/server/services", "bible-ai"].join("/"))).rejects.toThrow();
    expect(Object.keys(await import("@/server/actions/bible-helper-history"))).toEqual(["clearBibleAiHistoryAction"]);
    expect(api.requests.length).toBe(before);
  });

  it("a Biblical question asked with the founder's own session goes through the founder pathway, with its readout", async () => {
    const rowsBefore = founderRows().length;
    let readout: unknown = null;
    const source = await ask(founder, { assistant: "biblical", session: founder.client, onFounderTest: (r: unknown) => (readout = r) });
    expect(source).toBe("stand_in");
    expect(founderRows().length).toBe(rowsBefore + 1);
    expect(readout).toMatchObject({ source: "stand_in", totalCapMicros: 2_000_000, dayCapMicros: 1_000_000 });
  });

  it("a founder request is told its hold, the most it may spend (a Biblical study's request loop stops there)", async () => {
    const hold = await withAiRequest({ supabase: svc, userId: founder.id, plan: "pro", kind: "bible_study", tier: "fast", assistant: "biblical", session: founder.client }, async ({ client, model, founderHoldMicros }) => {
      const r = await client.messages.create({ model, max_tokens: 50, messages: [{ role: "user", content: "A 7-day study on hope" }] });
      return { value: founderHoldMicros, inputTokens: r.usage.input_tokens, outputTokens: r.usage.output_tokens };
    });
    expect(hold).toBe(30_000);
  });

  it("a provider failure on the founder pathway is settled at what was billed, and a crisis message keeps its guidance", async () => {
    answer = () => ({ status: 500, errorType: "api_error", message: "stand-in failure" });
    try {
      const e = await failure(turn(founder, "I want to kill myself tonight, how do I squat more?"));
      expect(e.code).toBe("provider");
      // The crisis guidance comes first, whatever failed.
      expect(e.message).toMatch(/988/);
    } finally {
      answer = () => ({ blocks: [{ type: "text", text: "Keep the bar over mid-foot." }], usage: { input_tokens: 2000, output_tokens: 200 } });
    }
    const last = founderRows().at(-1)!;
    expect(last[0]).toBe("settled");
    expect(last[3]).not.toBe("");
    // Settled at what was billed, never more than was held.
    expect(Number(last[1])).toBeLessThanOrEqual(Number(last[2]));
  });

  const draft = (signal?: AbortSignal) =>
    coachTurn({ supabase: founder.client, userId: founder.id, plan: "pro", conversationId: null, message: "Build me a 4-day strength program", mode: "plan", signal });
  const standard = () => ({ blocks: [{ type: "text" as const, text: "Keep the bar over mid-foot." }], usage: { input_tokens: 2000, output_tokens: 200 } });

  it("founder testing runs only on the standard models its holds are priced for: a dearer configured model is refused before anything is sent", async () => {
    const before = api.requests.length;
    const rows = founderRows().length;
    for (const [k, v] of [["COACH_MODEL_SMART", "claude-opus-5-5"], ["COACH_MODEL_FAST", "claude-sonnet-5-5"]] as const) {
      process.env[k] = v;
      try {
        const e = await failure(turn(founder));
        expect(e.code).toBe("not_open");
        expect(e.message).toContain("standard AI models");
        expect((await failure(draft())).code).toBe("not_open");
        expect((await failure(ask(founder, { assistant: "biblical", session: founder.client }))).code).toBe("not_open");
      } finally {
        delete process.env[k];
      }
    }
    expect(api.requests.length).toBe(before);
    expect(founderRows().length).toBe(rows);
    // Naming the standard model itself changes nothing.
    process.env.COACH_MODEL_SMART = "claude-sonnet-5-5";
    try {
      expect((await turn(founder)).founderTest?.source).toBe("stand_in");
    } finally {
      delete process.env.COACH_MODEL_SMART;
    }
  });

  it("a program draft the app can't read is settled at its hold, never at $0", async () => {
    // Cut off at its output limit: the structured output can't be read, and the provider bills every token of it.
    answer = () => ({ blocks: [{ type: "text", text: '{"reply":"Here is your plan","plan":{"name":"Strength block","summary":"Four days' }], stop: "max_tokens", usage: { input_tokens: 40_000, output_tokens: 16_000 } });
    try {
      expect((await failure(draft())).code).toBe("provider");
    } finally {
      answer = standard;
    }
    const last = founderRows().at(-1)!;
    expect(last[3]).toBe("unreadable");
    expect(last[2]).toBe("300000");
    expect(Number(last[1])).toBeGreaterThanOrEqual(300_000);
  });

  it("a program draft cancelled while the provider is still writing is settled at its hold", async () => {
    answer = () => ({ hang: true });
    const ac = new AbortController();
    const sent = api.requests.length;
    const p = failure(draft(ac.signal));
    try {
      const t0 = Date.now();
      while (api.requests.length === sent && Date.now() - t0 < 20_000) await new Promise((r) => setTimeout(r, 25));
      expect(api.requests.length).toBe(sent + 1);
      ac.abort();
      await p;
    } finally {
      answer = standard;
    }
    const last = founderRows().at(-1)!;
    expect(last[3]).toBe("cancelled");
    expect(Number(last[1])).toBeGreaterThanOrEqual(Number(last[2]));
  });

  it("the administrators' emergency stop is honoured on the founder pathway", async () => {
    const hadRow = sql(`select count(*) from public.ai_budget_settings`)[0]![0] !== "0";
    const prior = hadRow ? sql(`select emergency_stop from public.ai_budget_settings where id`)[0]![0] : null;
    sql(`insert into public.ai_budget_settings (id, emergency_stop) values (true, true) on conflict (id) do update set emergency_stop = true`);
    try {
      const before = api.requests.length;
      expect((await failure(turn(founder))).code).toBe("disabled");
      expect(api.requests.length).toBe(before);
    } finally {
      sql(hadRow ? `update public.ai_budget_settings set emergency_stop = ${prior === "t"} where id` : `delete from public.ai_budget_settings where id`);
    }
  });

  it("at the approved total the founder is refused with the amount, before anything is reserved or sent", async () => {
    expect((await approve(founder.client, 0.65, 0.65)).error).toBeNull();
    const [approvalId] = sql(`select id from public.founder_ai_test_approvals where revoked_at is null and superseded_at is null`)[0]!;
    const spent = Number(sql(`select coalesce(sum(coalesce(settled_micros, held_micros)), 0) from public.founder_ai_test_requests`)[0]![0]);
    // Earlier spending fills the cap to within less than one request's hold.
    const fill = Math.max(0, 650_000 - spent - 10_000);
    expect(
      (await svc.from("founder_ai_test_requests").insert({ approval_id: approvalId, user_id: founder.id, assistant: "coach", kind: "chat", tier: "fast", held_micros: fill, settled_micros: fill, status: "settled" })).error,
    ).toBeNull();
    const before = api.requests.length;
    const usage = usageRows(founder);
    const e = await failure(turn(founder));
    expect(e.code).toBe("not_open");
    expect(e.message).toBe("Founder live testing has reached its approved $0.65; live answers are off until a new approval.");
    expect(api.requests.length).toBe(before);
    expect(usageRows(founder)).toBe(usage);
  });
});
