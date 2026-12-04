// @vitest-environment node
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import Anthropic from "@anthropic-ai/sdk";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sendOnce } from "@/server/services/provider-deadline";

// A local stand-in for the provider: counts the requests it receives. "slow" never answers in time; "busy" answers
// overloaded once, then normally. Nothing leaves this machine.
let server: Server;
let base = "";
const received: Record<string, number> = {};
let busyServed = false;

const reply = { id: "msg_1", type: "message", role: "assistant", model: "m", content: [{ type: "text", text: "ok" }], stop_reason: "end_turn", stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } };

beforeAll(async () => {
  server = createServer((req, res) => {
    const mode = (req.headers["x-test-mode"] as string) ?? "ok";
    received[mode] = (received[mode] ?? 0) + 1;
    req.resume();
    req.on("end", () => {
      if (mode === "slow") return void setTimeout(() => res.destroyed || res.end(), 5_000);
      if (mode === "busy" && !busyServed) {
        busyServed = true;
        res.writeHead(529, { "content-type": "application/json", "retry-after-ms": "1" });
        return void res.end(JSON.stringify({ type: "error", error: { type: "overloaded_error", message: "Overloaded" } }));
      }
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify(reply));
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => {
  server.closeAllConnections();
  server.close();
});

function client(mode: string) {
  // The app's settings: two automatic retries.
  return new Anthropic({ apiKey: "test", baseURL: base, maxRetries: 2, defaultHeaders: { "x-test-mode": mode } });
}
const params = { model: "m", max_tokens: 10, messages: [{ role: "user" as const, content: "hi" }] };

describe("sendOnce: a timed-out provider request is never re-sent", () => {
  it("the SDK's own timeout re-sends the request (the fault this guards against: each attempt may be billed)", async () => {
    received.slow = 0;
    const c = client("slow");
    await expect(c.messages.create(params, { timeout: 150 })).rejects.toBeInstanceOf(Anthropic.APIConnectionTimeoutError);
    expect(received.slow).toBe(3);
  }, 20_000);

  it("with sendOnce the request is sent once and reported as a timeout, as before", async () => {
    received.slow = 0;
    const c = client("slow");
    await expect(sendOnce(150, undefined, (o) => c.messages.create(params, o))).rejects.toBeInstanceOf(Anthropic.APIConnectionTimeoutError);
    await new Promise((r) => setTimeout(r, 400));
    expect(received.slow).toBe(1);
  }, 20_000);

  it("a stop by the member is still a cancellation, sent once", async () => {
    received.slow = 0;
    const member = new AbortController();
    setTimeout(() => member.abort(), 100);
    const c = client("slow");
    await expect(sendOnce(5_000, member.signal, (o) => c.messages.create(params, o))).rejects.toBeInstanceOf(Anthropic.APIUserAbortError);
    expect(received.slow).toBe(1);
  }, 20_000);

  it("an overloaded answer (not billed) is still retried by the SDK", async () => {
    const c = client("busy");
    const msg = await sendOnce(5_000, undefined, (o) => c.messages.create(params, o));
    expect(msg.content[0]).toMatchObject({ type: "text", text: "ok" });
    expect(received.busy).toBe(2);
  }, 20_000);

  it("an answer in time comes back unchanged", async () => {
    const c = client("ok");
    const msg = await sendOnce(5_000, undefined, (o) => c.messages.create(params, o));
    expect(msg.stop_reason).toBe("end_turn");
  });
});
