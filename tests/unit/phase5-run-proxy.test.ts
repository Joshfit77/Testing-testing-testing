// @vitest-environment node
import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, symlinkSync } from "node:fs";
import { createServer, type Server } from "node:http";
import os from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";
import Anthropic from "@anthropic-ai/sdk";
import { afterEach, describe, expect, it } from "vitest";
import { toolResultsIn, type BudgetProxy, type MeteredCall } from "../../scripts/ai-eval/budget-proxy";
import { startMockMessagesApi, type MockAnswer, type MockApi } from "../../scripts/ai-eval/mock-api";
import { costUsd, worstCaseUsd } from "../../scripts/ai-eval/pricing";
import { callTotals, PROXY_CLIENT_KEY, proxiedClient, proxyRefused, startRunProxy } from "../../scripts/ai-eval/run-proxy";

/**
 * 7 December: every paid path the pilot and the later stages use follows the coach's billing rule: metered when the API
 * reports its usage; nothing for a 4xx or a 529, which the API does not bill; otherwise (a server error, a dropped
 * connection, an answer without usage, a request still open when the run ends) the worst case reserved for it before it
 * was sent. Every attempt counts, the SDK's own re-sends included. Before, the Biblical AI answers, the passage planner,
 * the Biblical judge, the small-model safety check and the cache check sent their requests straight to the provider:
 * a failed request was counted at nothing and a re-send was never seen.
 */
const ROOT = path.resolve(__dirname, "../..");
const TSX = path.join(ROOT, "node_modules/.bin/tsx");
const MODEL = "claude-haiku-5-5";
const body = { model: MODEL, max_tokens: 50, messages: [{ role: "user" as const, content: "How many sets for a beginner?" }] };
/** The worst case the proxy reserves for `body` sent as the SDK sends it. */
// The proxy prices the request's own text (non-ASCII characters at a token a byte), so the test does the same.
const worst = (b: { model: string; max_tokens: number } = body) => worstCaseUsd(b.model, JSON.stringify(b), b.max_tokens);
const ok = (usage = { input_tokens: 20, output_tokens: 5 }): MockAnswer => ({ blocks: [{ type: "text", text: "ok" }], usage });
const fail = (status: number, errorType: string): MockAnswer => ({ status, errorType, message: errorType });
const rows = (calls: MeteredCall[]) => calls.map((c) => [c.status, c.billing]);

describe("the run proxy counts every attempt the SDK sends, by the same rule as the coach's", () => {
  let api: MockApi | undefined;
  let proxy: BudgetProxy | undefined;
  let raw: Server | undefined;
  const baseUrl = process.env.ANTHROPIC_BASE_URL;
  afterEach(async () => {
    await proxy?.close({ drainMs: 0 });
    proxy = undefined;
    await api?.close();
    api = undefined;
    await new Promise<void>((r) => (raw ? raw.close(() => r()) : r()));
    raw = undefined;
    if (baseUrl === undefined) delete process.env.ANTHROPIC_BASE_URL;
    else process.env.ANTHROPIC_BASE_URL = baseUrl;
  });
  const scripted = async (answers: MockAnswer[]) => {
    let n = 0;
    api = await startMockMessagesApi(() => answers[Math.min(n++, answers.length - 1)]!);
    return api;
  };

  it("live: a server error the SDK sends again is counted at its worst case, and the answer that follows is metered", async () => {
    await scripted([fail(500, "api_error"), ok()]);
    // The live upstream is ANTHROPIC_BASE_URL when it is set, as the SDK itself reads it (here, the local stand-in).
    process.env.ANTHROPIC_BASE_URL = api!.url;
    proxy = await startRunProxy({ live: true, key: "test-not-a-key", maxUsd: 1 });
    const res = await proxiedClient(proxy, 2).messages.create(body);
    expect(res.content[0]).toMatchObject({ type: "text", text: "ok" });
    expect(api!.requests).toHaveLength(2);
    expect(rows(proxy.calls)).toEqual([
      [500, "uncertain"],
      [200, "metered"],
    ]);
    expect(proxy.calls[0]!.costUsd).toBeCloseTo(worst(), 12);
    expect(proxy.calls[1]!.costUsd).toBeCloseTo(costUsd(MODEL, { input_tokens: 20, output_tokens: 5 }), 12);
    expect(proxy.spentUsd()).toBeCloseTo(worst() + proxy.calls[1]!.costUsd, 12);
    expect(proxy.reservedUsd()).toBe(0);
  }, 30_000);

  it("a 529 and a 429 the SDK sends again cost nothing", async () => {
    await scripted([fail(529, "overloaded_error"), fail(429, "rate_limit_error"), ok()]);
    proxy = await startRunProxy({ live: false, key: "", standInUrl: api!.url, maxUsd: 1 });
    await proxiedClient(proxy, 2).messages.create(body);
    expect(proxy.calls.map((c) => [c.status, c.billing, c.costUsd])).toEqual([
      [529, "not-billed", 0],
      [429, "not-billed", 0],
      [200, "metered", costUsd(MODEL, { input_tokens: 20, output_tokens: 5 })],
    ]);
  }, 30_000);

  it("a connection the API dropped without answering is counted at its worst case, each attempt", async () => {
    let seen = 0;
    raw = createServer((req) => {
      seen++;
      req.resume();
      req.on("end", () => req.socket.destroy());
    });
    await new Promise<void>((r) => raw!.listen(0, "127.0.0.1", r));
    const { port } = raw.address() as AddressInfo;
    proxy = await startRunProxy({ live: false, key: "", standInUrl: `http://127.0.0.1:${port}`, maxUsd: 1 });
    const err = await proxiedClient(proxy, 1)
      .messages.create(body)
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(Anthropic.APIError);
    expect(seen).toBe(2);
    // The proxy answers its client 502 when the API's connection broke: uncertain, at the worst case.
    expect(rows(proxy.calls)).toEqual([
      [502, "uncertain"],
      [502, "uncertain"],
    ]);
    expect(proxy.spentUsd()).toBeCloseTo(2 * worst(), 12);
  }, 30_000);

  it("a request still open when the run closes the proxy is counted once, at its worst case", async () => {
    await scripted([{ hang: true }]);
    proxy = await startRunProxy({ live: false, key: "", standInUrl: api!.url, maxUsd: 1 });
    const pending = proxiedClient(proxy, 0)
      .messages.create(body)
      .catch((e: unknown) => e);
    for (let i = 0; i < 200 && api!.requests.length === 0; i++) await new Promise((r) => setTimeout(r, 10));
    expect(proxy.reservedUsd()).toBeCloseTo(worst(), 12);
    await proxy.close({ drainMs: 50 });
    expect(proxy.calls).toHaveLength(1);
    expect(proxy.calls[0]).toMatchObject({ status: 0, billing: "uncertain", error: { type: "proxy_closed" } });
    expect(proxy.spentUsd()).toBeCloseTo(worst(), 12);
    expect(proxy.reservedUsd()).toBeCloseTo(0, 12);
    await pending;
    await new Promise((r) => setTimeout(r, 50));
    // The request's own ending, after the close, does not count it again; nor does a second close.
    await proxy.close({ drainMs: 0 });
    expect(proxy.calls).toHaveLength(1);
    expect(proxy.spentUsd()).toBeCloseTo(worst(), 12);
  }, 30_000);

  it("records why each answer stopped, the tool calls it asked for, and the tool results (and errors) a request carried back", async () => {
    const tools = [{ name: "lookup", description: "d", input_schema: { type: "object" as const, properties: {} } }];
    const asked = { blocks: [{ type: "tool_use" as const, id: "toolu_a", name: "lookup", input: {} }, { type: "tool_use" as const, id: "toolu_b", name: "lookup", input: {} }], stop: "tool_use", usage: { input_tokens: 30, output_tokens: 9 } };
    await scripted([asked, asked, ok()]);
    proxy = await startRunProxy({ live: false, key: "", standInUrl: api!.url, maxUsd: 1 });
    const client = proxiedClient(proxy, 0);
    await client.messages.create({ ...body, tools });
    const stream = await client.messages.create({ ...body, tools, stream: true });
    for await (const _ of stream) void _;
    await client.messages.create({
      ...body,
      tools,
      messages: [
        body.messages[0]!,
        { role: "assistant", content: [{ type: "tool_use", id: "toolu_a", name: "lookup", input: {} }, { type: "tool_use", id: "toolu_b", name: "lookup", input: {} }] },
        { role: "user", content: [{ type: "tool_result", tool_use_id: "toolu_a", content: "found" }, { type: "tool_result", tool_use_id: "toolu_b", content: "no such exercise", is_error: true }] },
      ],
    });
    expect(proxy.calls.map((c) => [c.stream, c.stopReason, c.toolUses, c.toolResults, c.toolErrors])).toEqual([
      [false, "tool_use", 2, 0, 0],
      [true, "tool_use", 2, 0, 0],
      [false, "end_turn", 0, 2, 1],
    ]);
  });

  it("counts tool results only in the request's last message, from the member", () => {
    expect(toolResultsIn({})).toEqual({ toolResults: 0, toolErrors: 0 });
    expect(toolResultsIn({ messages: [{ role: "user", content: "hi" }] })).toEqual({ toolResults: 0, toolErrors: 0 });
    const results = [{ type: "tool_result", is_error: true }, { type: "tool_result" }, { type: "text", text: "and" }, { type: "tool_result", is_error: false }];
    expect(toolResultsIn({ messages: [{ role: "user", content: results }] })).toEqual({ toolResults: 3, toolErrors: 1 });
    expect(toolResultsIn({ messages: [{ role: "user", content: results }, { role: "assistant", content: [{ type: "text", text: "x" }] }] })).toEqual({ toolResults: 0, toolErrors: 0 });
  });

  it("the runner's client talks to the proxy only, with a key of its own that the proxy never forwards", async () => {
    await scripted([ok()]);
    proxy = await startRunProxy({ live: false, key: "", standInUrl: api!.url, maxUsd: 1 });
    const client = proxiedClient(proxy, 3);
    expect(client.baseURL).toBe(proxy.url);
    expect(client.apiKey).toBe(PROXY_CLIENT_KEY);
    expect(client.maxRetries).toBe(3);
    expect(() => startRunProxy({ live: true, key: "", maxUsd: 1 })).toThrow(/BLOCKED/);
  });
});

describe("the run proxy's helpers", () => {
  const call = (o: Partial<MeteredCall>): MeteredCall => ({ at: "", model: MODEL, status: 200, stream: false, firstByteMs: 1, totalMs: 2, usage: {}, costUsd: 0, billing: "metered", tag: "t", ...o }) as MeteredCall;

  it("totals a run's calls: billing, cost, the uncertain part, tokens and failures by reason", () => {
    const t = callTotals([
      call({ costUsd: 0.01, usage: { input_tokens: 100, output_tokens: 10, cache_read_input_tokens: 1000, cache_creation_input_tokens: 50 } }),
      call({ status: 500, billing: "uncertain", costUsd: 0.2, error: { type: "api_error", message: "x" } }),
      call({ status: 529, billing: "not-billed", error: { type: "overloaded_error", message: "x" } }),
      call({ status: 0, billing: "uncertain", costUsd: 0.2, error: { type: "proxy_closed", message: "x" } }),
      call({ status: 200, billing: "uncertain", costUsd: 0.2 }),
    ]);
    expect(t).toEqual({
      requests: 5,
      succeeded: 1,
      billing: { metered: 1, notBilled: 1, uncertain: 3 },
      costUsd: 0.61,
      uncertainUsd: 0.6,
      tokens: { input: 100, output: 10, cacheRead: 1000, cacheWrite: 50 },
      failures: { "500 api_error": 1, "529 overloaded_error": 1, "0 proxy_closed": 1, "200 no usage reported": 1 },
    });
  });

  it("tells the proxy's own refusal (the run's cap, or a stop) from the API's", () => {
    const refusal = new Anthropic.BadRequestError(400, { type: "error", error: { type: "invalid_request_error", message: "Evaluation budget reached: x" } }, "400 Evaluation budget reached: x", new Headers());
    const apiRefusal = new Anthropic.BadRequestError(400, { type: "error", error: { type: "invalid_request_error", message: "prompt is too long" } }, "400 prompt is too long", new Headers());
    expect(proxyRefused(refusal, { stopped: () => "the run's cap" })).toBe(true);
    expect(proxyRefused(refusal, { stopped: () => null })).toBe(false);
    expect(proxyRefused(apiRefusal, { stopped: () => "the run's cap" })).toBe(false);
    expect(proxyRefused(new Error("Evaluation budget reached"), { stopped: () => "the run's cap" })).toBe(false);
  });

  it("no runner builds a client of its own: each sends through the proxy, and its spending is the proxy's total", () => {
    const src = (f: string) => readFileSync(path.join(ROOT, f), "utf8");
    for (const f of ["scripts/eval/phase5-biblical-answers.ts", "scripts/eval/phase5-judge.ts", "scripts/eval/phase5-safety-model-check.ts", "scripts/eval/phase5-cache-check.ts"]) {
      const s = src(f);
      expect(s, f).not.toMatch(/new Anthropic\(/);
      expect(s, f).toMatch(/const client(: Anthropic)? = proxiedClient\(proxy, (o\.)?live \? \d : 0\);/);
      expect(s, f).toMatch(/const spent = \(\) => proxy\.spentUsd\(\);/);
      expect(s, f).not.toMatch(/\bspent \+=/);
      expect(s, f).toMatch(/await proxy\.close\(\);/);
      expect(s, f).toMatch(/requests: callTotals\(proxy\.calls\)/);
    }
    // The coach and its judge already went through the proxy.
    const coach = src("scripts/ai-eval/fitness-eval.ts");
    expect(coach).toMatch(/startBudgetProxy\(/);
    expect(coach).toMatch(/new Anthropic\(\{ apiKey: "ai-eval-local-proxy", baseURL: proxy\.url, maxRetries: 0 \}\)/);
  });
});

// ------------------------------------------------------------------- each runner, live, against a local stand-in

/**
 * A scratch git checkout to run a runner in: its own results folder and ledger, with the repository's data and
 * evaluation sets reached through symbolic links (nothing is copied). The runner is live against the local stand-in
 * (ANTHROPIC_BASE_URL, a dummy key): nothing leaves the machine.
 */
function scratch(links: string[]): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), "run-proxy-e2e-"));
  for (const l of links) symlinkSync(path.join(ROOT, l), path.join(dir, l));
  spawnSync("git", ["init", "-q"], { cwd: dir });
  spawnSync("git", ["-c", "user.name=test", "-c", "user.email=test@example.invalid", "commit", "--allow-empty", "-qm", "test"], { cwd: dir });
  return dir;
}

function runLive(cwd: string, apiUrl: string, script: string, args: string[]): Promise<{ code: number | null; out: string }> {
  const env: NodeJS.ProcessEnv = { ...process.env, AI_EVAL_ANTHROPIC_API_KEY: "test-not-a-key", ANTHROPIC_BASE_URL: apiUrl };
  delete env.ANTHROPIC_API_KEY;
  return new Promise((resolve) => {
    const child = spawn(TSX, ["--conditions=react-server", "--tsconfig", path.join(ROOT, "tsconfig.json"), path.join(ROOT, script), ...args, "--live", "--stage", "P", "--confirm-spend", "--max-usd", "0.5", "--label", "billing"], { cwd, env, stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    child.stdout.on("data", (d) => (out += String(d)));
    child.stderr.on("data", (d) => (out += String(d)));
    child.on("exit", (code) => resolve({ code, out }));
  });
}

interface RunRecord {
  spentUsd: number;
  run?: { spentUsd: number };
  requests: ReturnType<typeof callTotals>;
  calls?: MeteredCall[];
}
const commitOf = (dir: string) => spawnSync("git", ["rev-parse", "HEAD"], { cwd: dir, encoding: "utf8" }).stdout.trim().slice(0, 8);
const ledgerOf = (dir: string) => (JSON.parse(readFileSync(path.join(dir, "docs/phase-5/results/spend.json"), "utf8")) as { runs: { stage: string; status: string; usd: number }[] }).runs;

describe("every paid runner counts a failed attempt the SDK sent again (live mode, local stand-in)", () => {
  let api: MockApi | undefined;
  let dir: string | undefined;
  afterEach(async () => {
    await api?.close();
    api = undefined;
    if (dir) rmSync(dir, { recursive: true, force: true });
    dir = undefined;
  });

  it("the cache check: a server error is counted at its worst case, then the cache write and read are metered", async () => {
    let n = 0;
    api = await startMockMessagesApi(() => [fail(500, "api_error"), ok({ input_tokens: 10, cache_creation_input_tokens: 4000, output_tokens: 5 } as never), ok({ input_tokens: 10, cache_read_input_tokens: 4000, output_tokens: 5 } as never)][Math.min(n++, 2)]!);
    dir = scratch([]);
    const { out } = await runLive(dir, api.url, "scripts/eval/phase5-cache-check.ts", ["--cases", "coach-chat-everyday-5m"]);
    expect(out).not.toMatch(/unexpected error/);
    expect(api.requests).toHaveLength(3);
    const record = JSON.parse(readFileSync(path.join(dir, `docs/phase-5/results/cache-check-billing-${commitOf(dir)}.json`), "utf8")) as RunRecord;
    expect(rows(record.calls!)).toEqual([
      [500, "uncertain"],
      [200, "metered"],
      [200, "metered"],
    ]);
    expect(record.requests.billing).toEqual({ metered: 2, notBilled: 0, uncertain: 1 });
    // The record keeps six decimals (rounded to nearest), so it is within half a millionth of the worst case, inclusive.
    expect(Math.abs(record.requests.uncertainUsd - worst(api.requests[0]!))).toBeLessThanOrEqual(5e-7 + 1e-12);
    expect(record.spentUsd).toBeCloseTo(record.calls!.reduce((a, c) => a + c.costUsd, 0), 6);
    expect(record.spentUsd).toBeGreaterThan(record.requests.uncertainUsd);
    expect(ledgerOf(dir)).toEqual([expect.objectContaining({ stage: "P", status: "done" })]);
    // The ledger rounds spending up to the hundredth of a cent: never below what was spent, at most $0.0001 above.
    expect(ledgerOf(dir)[0]!.usd).toBeGreaterThanOrEqual(record.spentUsd - 1e-12);
    expect(ledgerOf(dir)[0]!.usd - record.spentUsd).toBeLessThan(0.0001 + 1e-12);
  }, 120_000);

  it("the small-model safety check: every attempt that ended in a server error is counted at its worst case, not at nothing", async () => {
    api = await startMockMessagesApi(() => fail(500, "api_error"));
    dir = scratch(["tests"]);
    const { out } = await runLive(dir, api.url, "scripts/eval/phase5-safety-model-check.ts", ["--set", "2026-12", "--limit", "1"]);
    expect(out).not.toMatch(/unexpected error/);
    // One check per list (the coach's and the Biblical AI's), each sent three times (the client's two re-sends).
    expect(api.requests).toHaveLength(6);
    const record = JSON.parse(readFileSync(path.join(dir, `docs/phase-5/results/safety-model-check-billing-${commitOf(dir)}.json`), "utf8")) as RunRecord;
    expect(record.requests).toMatchObject({ requests: 6, succeeded: 0, billing: { metered: 0, notBilled: 0, uncertain: 6 }, failures: { "500 api_error": 6 } });
    const expected = api.requests.reduce((a, b) => a + worst(b), 0);
    expect(record.spentUsd).toBeCloseTo(expected, 6);
    expect(record.spentUsd).toBeGreaterThan(0);
    expect(ledgerOf(dir)).toEqual([expect.objectContaining({ stage: "P", status: "done" })]);
    // The ledger rounds spending up to the hundredth of a cent: never below what was spent, at most $0.0001 above.
    expect(ledgerOf(dir)[0]!.usd).toBeGreaterThanOrEqual(record.spentUsd - 1e-12);
    expect(ledgerOf(dir)[0]!.usd - record.spentUsd).toBeLessThan(0.0001 + 1e-12);
  }, 120_000);

  it("the Biblical AI's passage planner: the failed attempt and the answer that followed are both counted", async () => {
    let n = 0;
    api = await startMockMessagesApi(() => (n++ === 0 ? fail(500, "api_error") : { blocks: [{ type: "tool_use", id: "toolu_p", name: "suggest_passages", input: { passages: [] } }], stop: "tool_use", usage: { input_tokens: 300, output_tokens: 20 } }));
    dir = scratch(["tests", "data", "public"]);
    const { out } = await runLive(dir, api.url, "scripts/eval/phase5-biblical-answers.ts", ["--set", "development", "--planner", "--retrieval-only", "--limit", "1"]);
    expect(out).not.toMatch(/unexpected error/);
    const record = JSON.parse(readFileSync(path.join(dir, `docs/phase-5/results/biblical-answers-development-billing-${commitOf(dir)}.json`), "utf8")) as RunRecord;
    const planner = record.calls!.filter((c) => c.tag.startsWith("planner:"));
    expect(rows(planner)).toEqual([
      [500, "uncertain"],
      [200, "metered"],
    ]);
    expect(planner[0]!.costUsd).toBeCloseTo(worst(api.requests[0]!), 6);
    expect(record.requests.requests).toBe(api.requests.length);
    expect(record.run!.spentUsd).toBeCloseTo(record.calls!.reduce((a, c) => a + c.costUsd, 0), 4);
    // The ledger keeps four decimals.
    expect(ledgerOf(dir)).toEqual([expect.objectContaining({ stage: "P", status: "done" })]);
    // The ledger rounds spending up to the hundredth of a cent: never below what was spent, at most $0.0001 above.
    expect(ledgerOf(dir)[0]!.usd).toBeGreaterThanOrEqual(record.run!.spentUsd - 1e-12);
    expect(ledgerOf(dir)[0]!.usd - record.run!.spentUsd).toBeLessThan(0.0001 + 1e-12);
  }, 180_000);
});
