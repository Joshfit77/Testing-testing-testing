// @vitest-environment node
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { billingFor, meteredCost, providerError, redactProviderMessage, servedOtherwise, startBudgetProxy, STOP_AFTER_INVALID_REQUESTS, withoutFallbackBeta, withoutFallbacks, type BudgetProxy } from "../../scripts/ai-eval/budget-proxy";
import { startMockMessagesApi, type MockAnswer, type MockApi } from "../../scripts/ai-eval/mock-api";
import { asksForOneHourCache, costUsd, PRICES, worstCaseUsd } from "../../scripts/ai-eval/pricing";

/**
 * Phase 5, Stage B review: the proxy kept only the status of a refused request, so the reason every coach request
 * failed (too many strict tools) had to be reconstructed afterwards; and the run went on sending 68 requests the API
 * refused the same way. Now it keeps the provider's reason and stops after a few invalid requests in a row.
 */
describe("budget proxy: why the API refused, and stopping on a systematic refusal", () => {
  let upstream: MockApi;
  let proxy: BudgetProxy;
  afterEach(async () => {
    await proxy?.close();
    await upstream?.close();
  });
  const ok = { model: "claude-haiku-5-5", max_tokens: 10, messages: [{ role: "user", content: "hi" }] };
  const send = (body: Record<string, unknown> = ok) => fetch(`${proxy.url}/v1/messages`, { method: "POST", headers: { "content-type": "application/json", "anthropic-version": "2023-06-01" }, body: JSON.stringify(body) });
  const start = async (answer: (n: number) => MockAnswer) => {
    let n = 0;
    upstream = await startMockMessagesApi(() => answer(n++));
    proxy = await startBudgetProxy({ upstream: upstream.url, apiKey: "k", limits: { maxRequests: 100, maxUsd: 5 } });
  };

  it("keeps the provider's error type and message, without account identifiers or anything shaped like a key", async () => {
    await start(() => ({ status: 400, errorType: "invalid_request_error", message: "prompt is too long: 250000 tokens > 200000 maximum (org_abc123; sk-ant-api03-Zz9_x)" }));
    const res = await send();
    expect(res.status).toBe(400);
    expect(proxy.calls[0]!.error).toEqual({ type: "invalid_request_error", message: "prompt is too long: 250000 tokens > 200000 maximum ([org id removed]; [key removed])" });
    expect(JSON.stringify(proxy.calls)).not.toMatch(/org_abc123|sk-ant-/);
  });

  it("records the live API's own words when the request breaks one of its rules (the stand-in now enforces them)", async () => {
    await start(() => ({ blocks: [{ type: "text", text: "never reached" }] }));
    const tools = Array.from({ length: 25 }, (_, i) => ({ name: `t${i}`, description: "d", input_schema: { type: "object", properties: {} }, strict: true }));
    await send({ ...ok, tools });
    expect(proxy.calls[0]!.status).toBe(400);
    expect(proxy.calls[0]!.error?.message).toContain("Too many strict tools (25)");
    expect(proxy.calls[0]!.costUsd).toBe(0);
  });

  it(`stops the run after ${STOP_AFTER_INVALID_REQUESTS} requests in a row refused as invalid, and sends nothing more`, async () => {
    await start(() => ({ status: 400, errorType: "invalid_request_error", message: "messages.2: `tool_use` ids were found without `tool_result` blocks" }));
    for (let i = 0; i < STOP_AFTER_INVALID_REQUESTS; i++) expect((await send()).status).toBe(400);
    expect(proxy.stopped()).toMatch(new RegExp(`refused ${STOP_AFTER_INVALID_REQUESTS} requests in a row as invalid`));
    const after = await send();
    expect(after.status).toBe(400);
    expect(await after.text()).toMatch(/Evaluation stopped: the API refused/);
    expect(upstream.requests).toHaveLength(STOP_AFTER_INVALID_REQUESTS);
  });

  it("does not stop for an occasional invalid request between answered ones, or for provider outages", async () => {
    await start((n) => (n % 2 === 0 ? { status: 400, errorType: "invalid_request_error", message: "bad" } : { blocks: [{ type: "text", text: "ok" }] }));
    for (let i = 0; i < 12; i++) await send();
    expect(proxy.stopped()).toBeNull();
    await proxy.close();
    await upstream.close();
    await start(() => ({ status: 500, errorType: "api_error", message: "Internal server error" }));
    for (let i = 0; i < 8; i++) await send();
    expect(proxy.stopped()).toBeNull();
    expect(proxy.calls.every((c) => c.error?.type === "api_error")).toBe(true);
  });

  it("reads the error out of a streamed error event and out of an unreadable body", () => {
    expect(providerError('{"type":"error","error":{"type":"overloaded_error","message":"Overloaded"}}')).toEqual({ type: "overloaded_error", message: "Overloaded" });
    expect(providerError("<html>Bad gateway</html>")).toEqual({ type: "unreadable", message: "<html>Bad gateway</html>" });
    expect(redactProviderMessage("x".repeat(400))).toHaveLength(300);
  });
});

/**
 * 7 December: the founder's spending rules ask for failed requests that incur charges to be counted, with conservative
 * estimates, and for the run to stop before the limit if uncertain billing could cause an overrun. A request the API
 * may have worked on, but whose usage never arrived, is counted at the worst case reserved for it before it was sent.
 */
describe("budget proxy: requests whose billing is uncertain are counted at their worst case", () => {
  let proxy: BudgetProxy | undefined;
  let upstream: Server | undefined;
  afterEach(async () => {
    await proxy?.close();
    proxy = undefined;
    await new Promise<void>((r) => (upstream ? upstream.close(() => r()) : r()));
    upstream = undefined;
  });
  const body = { model: "claude-haiku-5-5", max_tokens: 2000, messages: [{ role: "user", content: "How many sets for a beginner?" }] };
  // The worst case the proxy reserves for the streamed request the test sends.
  const worst = worstCaseUsd("claude-haiku-5-5", Buffer.byteLength(JSON.stringify({ ...body, stream: true })), 2000);
  const ev = (e: Record<string, unknown>) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`;
  const start = { type: "message_start", message: { id: "m1", type: "message", role: "assistant", model: "claude-haiku-5-5", content: [], usage: { input_tokens: 900, output_tokens: 1 } } };
  // A stand-in API whose answer the test writes byte by byte (the mock API only sends whole answers).
  const serve = async (answer: (res: import("node:http").ServerResponse) => void) => {
    upstream = createServer((req, res) => {
      req.resume();
      req.on("end", () => answer(res));
    });
    await new Promise<void>((r) => upstream!.listen(0, "127.0.0.1", r));
    const { port } = upstream.address() as AddressInfo;
    proxy = await startBudgetProxy({ upstream: `http://127.0.0.1:${port}`, apiKey: "k", limits: { maxRequests: 10, maxUsd: 5 } });
  };
  const send = (stream = true) => fetch(`${proxy!.url}/v1/messages`, { method: "POST", headers: { "content-type": "application/json", "anthropic-version": "2023-06-01" }, body: JSON.stringify({ ...body, stream }) }).then((r) => r.text()).catch(() => "");

  it("sorts each kind of ending into metered, not billed or uncertain", () => {
    expect(billingFor({ status: 200, ended: true })).toBe("metered");
    expect(billingFor({ status: 200, ended: false })).toBe("uncertain");
    for (const status of [400, 401, 403, 404, 413, 429, 529]) expect(billingFor({ status, ended: false })).toBe("not-billed");
    for (const status of [0, 500, 502, 503, 504]) expect(billingFor({ status, ended: false })).toBe("uncertain");
  });

  it("prices a stream that finished from the usage it reported", async () => {
    await serve((res) => {
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.end(ev(start) + ev({ type: "message_delta", delta: { stop_reason: "end_turn" }, usage: { output_tokens: 300 } }) + ev({ type: "message_stop" }));
    });
    await send();
    const call = proxy!.calls[0]!;
    expect(call.billing).toBe("metered");
    expect(call.costUsd).toBeCloseTo(costUsd("claude-haiku-5-5", { input_tokens: 900, output_tokens: 300 }), 10);
    expect(call.costUsd).toBeLessThan(worst);
  });

  it("counts a stream that broke off before message_stop at its worst case, not at the partial usage", async () => {
    await serve((res) => {
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.write(ev(start) + ev({ type: "message_delta", delta: {}, usage: { output_tokens: 40 } }));
      res.destroy();
    });
    await send();
    const call = proxy!.calls[0]!;
    expect(call.billing).toBe("uncertain");
    expect(call.costUsd).toBeCloseTo(worst, 12);
    expect(proxy!.spentUsd()).toBeCloseTo(worst, 12);
  });

  it("counts a stream that ended with an error event after a 200 at its worst case", async () => {
    await serve((res) => {
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.end(ev(start) + ev({ type: "error", error: { type: "overloaded_error", message: "Overloaded" } }));
    });
    await send();
    expect(proxy!.calls[0]!.billing).toBe("uncertain");
    expect(proxy!.calls[0]!.costUsd).toBeCloseTo(worst, 12);
  });

  it("counts a 200 whose body carries no usage, and a server error, at the worst case", async () => {
    await serve((res) => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end("{\"type\":\"message\"");
    });
    await send(false);
    expect(proxy!.calls[0]!).toMatchObject({ status: 200, billing: "uncertain" });
    expect(proxy!.calls[0]!.costUsd).toBeCloseTo(worstCaseUsd("claude-haiku-5-5", Buffer.byteLength(JSON.stringify({ ...body, stream: false })), 2000), 12);
    await proxy!.close();
    proxy = undefined;
    await new Promise<void>((r) => upstream!.close(() => r()));
    await serve((res) => {
      res.writeHead(500, { "content-type": "application/json" });
      res.end(JSON.stringify({ type: "error", error: { type: "api_error", message: "Internal server error" } }));
    });
    await send();
    expect(proxy!.calls[0]!).toMatchObject({ status: 500, billing: "uncertain" });
    expect(proxy!.calls[0]!.costUsd).toBeCloseTo(worst, 12);
  });

  it("counts nothing for a request refused before any work (400, 429, 529)", async () => {
    let n = 0;
    const answers = [
      [400, "invalid_request_error"],
      [429, "rate_limit_error"],
      [529, "overloaded_error"],
    ] as const;
    await serve((res) => {
      const [status, type] = answers[n++ % answers.length]!;
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify({ type: "error", error: { type, message: type } }));
    });
    for (let i = 0; i < 3; i++) await send();
    expect(proxy!.calls.map((c) => [c.status, c.billing, c.costUsd])).toEqual([
      [400, "not-billed", 0],
      [429, "not-billed", 0],
      [529, "not-billed", 0],
    ]);
    expect(proxy!.spentUsd()).toBe(0);
  });

  it("refuses the next request once uncertain calls leave too little room under the ceiling", async () => {
    await serve((res) => {
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.write(ev(start));
      res.destroy();
    });
    await proxy!.close();
    const { port } = upstream!.address() as AddressInfo;
    // Room for exactly two worst cases: the third request must not be sent.
    proxy = await startBudgetProxy({ upstream: `http://127.0.0.1:${port}`, apiKey: "k", limits: { maxRequests: 10, maxUsd: worst * 2.5 } });
    for (let i = 0; i < 3; i++) await send();
    expect(proxy.calls).toHaveLength(2);
    expect(proxy.calls.every((c) => c.billing === "uncertain")).toBe(true);
    expect(proxy.spentUsd()).toBeLessThanOrEqual(worst * 2.5);
    expect(proxy.stopped()).toMatch(/spend ceiling/);
  });
});

describe("budget proxy: a request can never switch the dollar ceiling off or crash the run", () => {
  let proxy: BudgetProxy | undefined;
  let upstream: Server | undefined;
  let hits = 0;
  afterEach(async () => {
    await proxy?.close();
    proxy = undefined;
    await new Promise<void>((r) => (upstream ? upstream.close(() => r()) : r()));
    upstream = undefined;
    hits = 0;
  });
  // A stand-in API that answers every request with the same JSON body.
  const serve = async (answer: Record<string, unknown>, maxUsd: number) => {
    upstream = createServer((req, res) => {
      hits++;
      req.resume();
      req.on("end", () => {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify(answer));
      });
    });
    await new Promise<void>((r) => upstream!.listen(0, "127.0.0.1", r));
    const { port } = upstream.address() as AddressInfo;
    proxy = await startBudgetProxy({ upstream: `http://127.0.0.1:${port}`, apiKey: "k", limits: { maxRequests: 1000, maxUsd } });
  };
  const post = (body: string) => fetch(`${proxy!.url}/v1/messages`, { method: "POST", headers: { "content-type": "application/json" }, body }).then(async (r) => ({ status: r.status, text: await r.text() }));
  const ok = { content: [{ type: "text", text: "ok" }], stop_reason: "end_turn", usage: { input_tokens: 50, output_tokens: 1000 } };
  const request = (maxTokens: unknown) => JSON.stringify({ model: "claude-opus-5-5", ...(maxTokens === undefined ? {} : { max_tokens: maxTokens }), messages: [{ role: "user", content: "hi" }] });

  it("refuses a max_tokens that is not a whole number of at least 1 before sending it, and the cap still holds afterwards", async () => {
    await serve(ok, 0.05);
    for (const bad of ["lots", {}, -1, -100000, 0, 1.5, null, undefined]) {
      const r = await post(request(bad));
      expect(r.status, String(bad)).toBe(400);
      expect(r.text).toMatch(/max_tokens/);
    }
    expect(hits).toBe(0);
    expect(proxy!.calls).toHaveLength(0);
    expect(proxy!.reservedUsd()).toBe(0);
    // Twenty requests of about $0.02 each: only what fits under the $0.05 is sent.
    let admitted = 0;
    for (let i = 0; i < 20; i++) if ((await post(request(1000))).status === 200) admitted++;
    expect(admitted).toBe(2);
    expect(Number.isFinite(proxy!.reservedUsd())).toBe(true);
    expect(proxy!.spentUsd()).toBeLessThanOrEqual(0.05);
  });

  it("refuses a body that is null, an array or a bare value, and keeps running", async () => {
    await serve(ok, 1);
    for (const body of ["null", "[]", "3", '"x"']) expect((await post(body)).status, body).toBe(400);
    expect(hits).toBe(0);
    expect(proxy!.stopped()).toBeNull();
    expect((await post(request(10))).status).toBe(200);
    expect(proxy!.calls).toHaveLength(1);
  });

  it("counts a 200 whose usage is empty or not numeric at its worst case, not at $0", async () => {
    for (const usage of [{}, { input_tokens: "5", output_tokens: 3 }, { output_tokens: 3 }]) {
      await serve({ content: [], stop_reason: "end_turn", usage }, 1);
      const body = request(100);
      await post(body);
      const call = proxy!.calls[0]!;
      expect(call.billing, JSON.stringify(usage)).toBe("uncertain");
      expect(call.costUsd).toBeCloseTo(worstCaseUsd("claude-opus-5-5", body, 100), 12);
      await proxy!.close();
      proxy = undefined;
      await new Promise<void>((r) => upstream!.close(() => r()));
      upstream = undefined;
    }
  });
});

describe("the worst case reserved before a request is never below what it could be billed", () => {
  it("counts every byte of a non-ASCII character as a token (pointed Hebrew, polytonic Greek)", () => {
    const hebrew = "בְּרֵאשִׁית".repeat(2_000);
    const chars = [...hebrew].length;
    const opus = PRICES["claude-opus-5-5"]!;
    // At least one token a character, at the dearest input rate: more than the old bytes / 3.
    expect(worstCaseUsd("claude-opus-5-5", hebrew, 0)).toBeGreaterThanOrEqual((chars * opus.cacheWrite) / 1e6);
    expect(worstCaseUsd("claude-opus-5-5", hebrew, 0)).toBeGreaterThan(worstCaseUsd("claude-opus-5-5", Buffer.byteLength(hebrew), 0));
    // ASCII text is counted as before.
    expect(worstCaseUsd("claude-opus-5-5", "a".repeat(3_000), 10)).toBeCloseTo(worstCaseUsd("claude-opus-5-5", 3_000, 10), 12);
  });

  it("uses the long-context tier whenever a request could reach it", () => {
    const haiku = PRICES["claude-haiku-5-5"]!;
    // 290,000 ASCII bytes: about 96,667 tokens at 3 bytes a token, but up to 145,000 at 2.
    const worst = worstCaseUsd("claude-haiku-5-5", "a".repeat(290_000), 0, true);
    expect(worst).toBeCloseTo((Math.ceil(290_000 / 3) * haiku.longContext!.cacheWrite1h) / 1e6, 12);
  });

  it("sees a request for the 1-hour cache however the JSON is written", () => {
    expect(asksForOneHourCache('{"cache_control":{"type":"ephemeral","t\\u0074l":"1h"}}')).toBe(true);
    expect(asksForOneHourCache('{"cache_control":{"type":"ephemeral","ttl":"\\u0031h"}}')).toBe(true);
    expect(asksForOneHourCache('{"system":[{"type":"text","text":"x","cache_control":{"type":"ephemeral"}}]}')).toBe(false);
    expect(asksForOneHourCache('{"cache_control":{"type":"ephemeral","ttl":"5m"}}')).toBe(false);
  });
});

/**
 * Independent review of AUTH-2, M1: server-side refusal fallbacks (`fallbacks: "default"` under the server-side-fallback
 * beta, which the app sends on its larger model, the coach's judge and the cache check) bill a declined attempt and a
 * fallback attempt at the fallback model's price, outside the one attempt the proxy reserves and meters. The proxy now
 * removes them; a decline is recorded as a refusal. N1: a run that ever spends past its ceiling is stopped and says so.
 */
describe("budget proxy: server-side refusal fallbacks are removed, and an overrun stops the run (M1, N1)", () => {
  let proxy: BudgetProxy | undefined;
  let upstream: MockApi | undefined;
  let raw: Server | undefined;
  afterEach(async () => {
    await proxy?.close();
    proxy = undefined;
    await upstream?.close();
    upstream = undefined;
    await new Promise<void>((r) => (raw ? raw.close(() => r()) : r()));
    raw = undefined;
  });
  const asked = { model: "claude-sonnet-5-5", max_tokens: 50, fallbacks: "default", messages: [{ role: "user", content: "Write me a program" }] };
  const post = (body: Record<string, unknown>, beta = "server-side-fallback-2026-07-01,context-1m-2025-08-07") =>
    fetch(`${proxy!.url}/v1/messages`, { method: "POST", headers: { "content-type": "application/json", "anthropic-version": "2023-06-01", "anthropic-beta": beta }, body: JSON.stringify(body) }).then((r) => r.text());

  it("sends the request without fallbacks or their beta value, keeps everything else, and marks the call", async () => {
    upstream = await startMockMessagesApi(() => ({ blocks: [{ type: "text", text: "ok" }], stop: "refusal" }));
    proxy = await startBudgetProxy({ upstream: upstream.url, apiKey: "k", limits: { maxRequests: 10, maxUsd: 5 } });
    await post({ ...asked, stream: true });
    await post({ ...asked, fallbacks: [{ model: "claude-sonnet-5" }] }, "server-side-fallback-2026-07-01");
    await post({ model: "claude-haiku-5-5", max_tokens: 10, messages: [{ role: "user", content: "hi" }] }, "context-1m-2025-08-07");
    expect(upstream.requests.map((r) => "fallbacks" in r)).toEqual([false, false, false]);
    expect(upstream.requests[0]).toMatchObject({ model: "claude-sonnet-5-5", max_tokens: 50, stream: true, messages: asked.messages });
    expect(upstream.headers.map((h) => h["anthropic-beta"])).toEqual(["context-1m-2025-08-07", undefined, "context-1m-2025-08-07"]);
    expect(proxy.calls.map((c) => c.fallbacksRemoved ?? false)).toEqual([true, true, false]);
    // A decline is recorded as what it is.
    expect(proxy.calls[0]).toMatchObject({ status: 200, billing: "metered", stopReason: "refusal" });
    expect(proxy.stopped()).toBeNull();
    expect(withoutFallbacks({ a: 1 })).toEqual({ body: { a: 1 }, removed: false });
    expect(withoutFallbackBeta("server-side-fallback-2026-06-01, x")).toBe("x");
  });

  const serveJson = async (message: Record<string, unknown>, maxUsd = 5) => {
    raw = createServer((req, res) => {
      req.resume();
      req.on("end", () => {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ id: "m", type: "message", role: "assistant", content: [{ type: "text", text: "ok" }], stop_reason: "end_turn", ...message }));
      });
    });
    await new Promise<void>((r) => raw!.listen(0, "127.0.0.1", r));
    const { port } = raw.address() as AddressInfo;
    proxy = await startBudgetProxy({ upstream: `http://127.0.0.1:${port}`, apiKey: "k", limits: { maxRequests: 10, maxUsd } });
  };
  const body = { model: "claude-sonnet-5-5", max_tokens: 50, messages: [{ role: "user", content: "hi" }] };
  const worst = worstCaseUsd("claude-sonnet-5-5", JSON.stringify(body), 50);

  it("stops the run, counting at no less than the worst case, if a response was served by another model or lists another attempt", async () => {
    await serveJson({ model: "claude-sonnet-5", usage: { input_tokens: 10, output_tokens: 5 } });
    await post(body, "");
    expect(proxy!.calls[0]).toMatchObject({ billing: "uncertain" });
    expect(proxy!.calls[0]!.costUsd).toBeCloseTo(worst, 12);
    expect(proxy!.stopped()).toMatch(/served by claude-sonnet-5, not claude-sonnet-5-5/);
    await proxy!.close();
    await new Promise<void>((r) => raw!.close(() => r()));
    await serveJson({ model: "claude-sonnet-5-5", usage: { input_tokens: 10, output_tokens: 5, iterations: [{ type: "message", input_tokens: 10, output_tokens: 2 }, { type: "fallback_message", model: "claude-sonnet-5", input_tokens: 10, output_tokens: 3 }] } });
    await post(body, "");
    expect(proxy!.calls[0]!.billing).toBe("uncertain");
    expect(proxy!.stopped()).toMatch(/not a message on claude-sonnet-5-5/);
    expect(servedOtherwise("claude-sonnet-5-5", "claude-sonnet-5-5", { iterations: [{ type: "message", input_tokens: 1, output_tokens: 1 }] })).toBeNull();
    // The attempts a response lists are added up when they come to more than its top-level usage.
    expect(meteredCost("claude-sonnet-5-5", { input_tokens: 10, output_tokens: 5, iterations: [{ type: "message", input_tokens: 1000, output_tokens: 5 }] } as never)).toBeCloseTo(costUsd("claude-sonnet-5-5", { input_tokens: 1000, output_tokens: 5 }), 12);
  });

  it("stops the run and says so when a response cost more than the ceiling (an overrun the worst case should never allow)", async () => {
    await serveJson({ model: "claude-sonnet-5-5", usage: { input_tokens: 1_000_000, output_tokens: 10 } }, 1);
    await post(body, "");
    expect(proxy!.spentUsd()).toBeGreaterThan(1);
    expect(proxy!.stopped()).toMatch(/more than its ceiling of \$1\.00/);
    expect(await post(body, "")).toMatch(/Evaluation budget reached/);
    expect(proxy!.calls).toHaveLength(1);
  });
});
