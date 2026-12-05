// @vitest-environment node
import { afterEach, describe, expect, it } from "vitest";
import { providerError, redactProviderMessage, startBudgetProxy, STOP_AFTER_INVALID_REQUESTS, type BudgetProxy } from "../../scripts/ai-eval/budget-proxy";
import { startMockMessagesApi, type MockAnswer, type MockApi } from "../../scripts/ai-eval/mock-api";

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
