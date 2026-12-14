/**
 * The evaluation harness's spending guard: a local HTTP proxy (127.0.0.1 only) that every model call of an evaluation
 * goes through. It holds the real API key (the app under test is given a dummy one), refuses any request that could
 * take the run past its request or dollar ceiling (judged on the request's worst case before it is sent), meters
 * what each response actually used, and keeps no request or response bodies and no headers. When the API refuses a
 * request it keeps the provider's error type and the first 300 characters of its message (account identifiers and
 * anything shaped like a key removed), so a failure can be diagnosed afterwards: Phase 5's first live run lost the reason
 * for every refused coach request because only the status was kept. And it stops the run once the API has refused
 * several requests in a row as invalid: a request the app builds wrongly is refused every time, so sending the rest only
 * hides the defect (400s are not billed, but they cost the run its time).
 *
 * A request whose billing it cannot be sure of is counted at the worst case it reserved before sending it (billingFor):
 * no response, a dropped connection, a server error other than "overloaded", or a 200 that broke off or ended without its
 * usage. The provider may have done some or all of the work, and the founder's spending rules of 7 December ask for
 * failed requests that incur charges to be counted, with conservative estimates. Such a call is marked "uncertain".
 *
 * Every attempt is a call of its own: an SDK that re-sends a request after a server error or a dropped connection
 * sends it through the proxy again, so each attempt is metered (or counted at its worst case) by the same rule. A request
 * still waiting for the API when the run closes the proxy is counted at its worst case then (close), so a run that ends
 * early, or whose own time limit gave up on a request the API may still be answering, never leaves it uncounted.
 *
 * Each call also records why the response stopped, the tool calls the model asked for and the tool results (and tool
 * errors) the request carried back, so a pilot can report tool reliability per model without keeping any text.
 *
 * Server-side refusal fallbacks are removed from every request (withoutFallbacks). The app asks for them in production
 * (`fallbacks: "default"` under the server-side-fallback beta, src/lib/coach/prompt.ts fallbackParams, on the coach's
 * larger model, the coach's judge and the cache check): when a model's safety classifier declines, the API runs the
 * request again on another model inside the same call, and bills the declined attempt and the fallback attempt, the
 * second at the fallback model's own price. The proxy reserves one attempt on the requested model, and the fallback
 * models' prices are not in the verified price table (pricing.ts), so a fallback would be outside its worst case and its
 * metering. Reserving a second attempt at least as dear as the first would add at least one more worst-case coach
 * request ($0.35, phase5-test-plan.ts worstRequests) to each of the pilot's two coach steps, $0.70 in all, when the
 * pilot's step caps already add up to $2.96 of its $3. So the evaluation sends the request the app sends, less `fallbacks`
 * (and the server-side-fallback beta value), and a classifier's decline is recorded as what it is (stop_reason
 * "refusal" on the call, `fallbacksRemoved` marking the request) instead of being answered by another model: for every
 * request that is not declined the evaluation is the member's experience; for one that is, it errs against the app (a
 * member would have had the fallback model's answer), never in its favour. As a tripwire, a response that reports
 * being served by another model or an attempt the proxy does not price is counted at no less than its worst case and
 * stops the run.
 *
 * After each response, a run whose spending has passed its dollar ceiling (a response that cost more than the worst
 * case reserved for it, which the estimate is built never to allow) is stopped and the overrun logged; the run's ledger
 * entry then records what was spent, marked as more than its cap (phase5-ledger.ts OVERRUN_NOTE). There is no margin
 * below the ceiling: each pilot step's cap is the smallest that covers one reserved worst case on top of its expected
 * spend (phase5-test-plan.ts), and a margin of 3% would stop the pilot's coach step before its last worst-case request
 * (0.97 x $1.01 is below the $1.0096 its headroom check needs).
 *
 * Opt-in only (`observe`, 14 December 2026): the text the model wrote in each response can be handed to the
 * harness, so an evaluation can keep the model's first draft apart from the reply the member was shown. The proxy itself
 * still keeps no body: it passes the text on and forgets it, and the harness keeps it for development sets only.
 *
 * It is not a public endpoint: it binds to the loopback interface, accepts POST /v1/messages only, and exists only for
 * the life of one harness run.
 */
import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { asksForOneHourCache, costUsd, priceFor, worstCaseUsd, type Usage } from "./pricing";

export interface BudgetLimits {
  /** The most model requests the run may send (each tool round and each judge call is one). */
  maxRequests: number;
  /** The most the run may spend, in USD at list price. */
  maxUsd: number;
}

/**
 * How a call's cost was counted. "metered": the API answered in full and reported its usage, which is priced.
 * "not-billed": the API refused the request before doing any work (a 4xx status, or 529 overloaded): $0.
 * "uncertain": anything else once the request had been sent, counted at the worst case reserved for it.
 */
export type Billing = "metered" | "not-billed" | "uncertain";

/** Which of the three a response is (see Billing). `ended`: the response finished with its usage (message_stop). */
export function billingFor(o: { status: number; ended: boolean }): Billing {
  if (o.status === 200) return o.ended ? "metered" : "uncertain";
  if ((o.status >= 400 && o.status < 500) || o.status === 529) return "not-billed";
  return "uncertain";
}

export interface MeteredCall {
  at: string;
  model: string;
  status: number;
  stream: boolean;
  /** Time to the first byte of the response, and to its end. */
  firstByteMs: number;
  totalMs: number;
  usage: Usage;
  costUsd: number;
  /** How costUsd was counted: from the reported usage, as not billed, or at the reserved worst case (Billing). */
  billing: Billing;
  /** Who sent it (`x-ai-eval-tag`), e.g. "S03#2" or "judge:S03#2". */
  tag: string;
  /** Why the API refused or broke off the request, in its own words (see providerError); absent when it answered. */
  error?: { type: string; message: string };
  /** Why the response stopped (`stop_reason`: end_turn, tool_use, max_tokens, refusal, ...), when it said. */
  stopReason?: string;
  /** Tool calls the model asked for in this response (its `tool_use` blocks). */
  toolUses?: number;
  /** Tool results the request carried back to the model in its last message, and how many were errors (`is_error`). */
  toolResults?: number;
  toolErrors?: number;
  /** The request asked for server-side refusal fallbacks, which the proxy removed before sending it (withoutFallbacks). */
  fallbacksRemoved?: boolean;
}

/** The server-side-fallback beta values (`anthropic-beta`), removed with the `fallbacks` field they enable. */
const FALLBACK_BETA = /^server-side-fallback-/;

/**
 * The request as the proxy sends it: without `fallbacks` (server-side refusal fallbacks, see the header). `removed`:
 * whether the request had asked for them.
 */
export function withoutFallbacks(body: Record<string, unknown>): { body: Record<string, unknown>; removed: boolean } {
  if (!("fallbacks" in body)) return { body, removed: false };
  const rest = { ...body };
  delete rest.fallbacks;
  return { body: rest, removed: true };
}

/** An `anthropic-beta` header without the server-side-fallback values (null when nothing else is left). */
export function withoutFallbackBeta(header: string): string | null {
  const kept = header
    .split(",")
    .map((v) => v.trim())
    .filter((v) => v && !FALLBACK_BETA.test(v));
  return kept.length ? kept.join(",") : null;
}

/**
 * Why a response cannot be priced as one attempt on the requested model (null when it can): it names another model, or
 * its usage lists an attempt that is not a plain message on that model (a fallback attempt, for one).
 */
export function servedOtherwise(model: string, responseModel: string | undefined, usage: unknown): string | null {
  // The same model under a longer (dated) id is the same price.
  if (responseModel && responseModel !== model && !responseModel.startsWith(`${model}-`)) return `the response was served by ${responseModel}, not ${model}`;
  const iterations = (usage as { iterations?: unknown } | undefined)?.iterations;
  if (iterations === undefined || iterations === null) return null;
  if (!Array.isArray(iterations)) return "its usage lists attempts the proxy cannot read";
  const other = iterations.find((it) => !it || typeof it !== "object" || (it as { type?: unknown }).type !== "message" || ((it as { model?: unknown }).model !== undefined && (it as { model?: unknown }).model !== model));
  return other ? `its usage lists an attempt that is not a message on ${model} (${JSON.stringify(other).slice(0, 120)})` : null;
}

/** What an answered response cost: its top-level usage, or the attempts its usage lists added up, whichever is more. */
export function meteredCost(model: string, usage: Usage): number {
  const top = costUsd(model, usage);
  const iterations = (usage as { iterations?: unknown }).iterations;
  if (!Array.isArray(iterations)) return top;
  const each = iterations.reduce((sum: number, it) => sum + (reportsUsage(it) ? costUsd(model, it) : 0), 0);
  return Math.max(top, each);
}

/** The tool results (and tool errors) a request carries back to the model in its last message. */
export function toolResultsIn(body: { messages?: unknown }): { toolResults: number; toolErrors: number } {
  const messages = Array.isArray(body.messages) ? (body.messages as { role?: unknown; content?: unknown }[]) : [];
  const last = messages.at(-1);
  const blocks = last && last.role === "user" && Array.isArray(last.content) ? (last.content as { type?: unknown; is_error?: unknown }[]) : [];
  const results = blocks.filter((b) => b && b.type === "tool_result");
  return { toolResults: results.length, toolErrors: results.filter((b) => b.is_error === true).length };
}

/** The API refused the request as invalid (a defect in the request, never a result about the model's answer). */
export function isInvalidRequest(call: Pick<MeteredCall, "status" | "error">): boolean {
  return call.status === 400 && call.error?.type === "invalid_request_error";
}

/** How many requests in a row the API may refuse as invalid before the run is stopped (startBudgetProxy's default). */
export const STOP_AFTER_INVALID_REQUESTS = 5;

/**
 * Account identifiers and anything shaped like a key, removed from a provider's error message before it is kept, and
 * the message cut to `max` characters.
 */
export function redactProviderMessage(message: string, max = 300): string {
  return message
    .replace(/sk-ant-[A-Za-z0-9_-]+/g, "[key removed]")
    .replace(/\b(org|wrkspc|apikey)_[A-Za-z0-9]+/g, "[$1 id removed]")
    .slice(0, max);
}

/** The error type and message out of a provider's error body (`{"type":"error","error":{"type","message"}}`). */
export function providerError(text: string): { type: string; message: string } {
  try {
    const e = (JSON.parse(text) as { error?: { type?: unknown; message?: unknown } }).error;
    return { type: typeof e?.type === "string" ? e.type : "unknown", message: redactProviderMessage(typeof e?.message === "string" ? e.message : "") };
  } catch {
    return { type: "unreadable", message: redactProviderMessage(text) };
  }
}

export interface BudgetProxy {
  url: string;
  calls: MeteredCall[];
  spentUsd: () => number;
  /** The worst cases reserved for requests still waiting for the API. */
  reservedUsd: () => number;
  /** Set once a request was refused for the budget: the run must stop. */
  stopped: () => string | null;
  /** Labels the requests that follow (the coach's own requests carry no tag header; the harness sends one turn at a time). */
  setTag: (tag: string) => void;
  /**
   * Stops accepting requests. A request still waiting for the API is given up to `drainMs` (default 5 seconds) to
   * finish; one that has not is counted then, at its worst case ("uncertain"), and never again when it ends.
   */
  close: (o?: { drainMs?: number }) => Promise<void>;
}

async function readBody(req: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  return Buffer.concat(chunks);
}

/**
 * Whether a response's usage is complete enough to price: input and output token counts that are numbers of at least
 * zero. Anything less (an empty object, a missing or non-numeric count) is not metered: its billing is uncertain.
 */
export function reportsUsage(u: unknown): u is Usage {
  if (!u || typeof u !== "object") return false;
  const { input_tokens: i, output_tokens: o } = u as Usage;
  return typeof i === "number" && Number.isFinite(i) && i >= 0 && typeof o === "number" && Number.isFinite(o) && o >= 0;
}

/**
 * What a response says the model wrote: its text blocks joined, and the names of the tools it called. For the harness's
 * `observe` only (the proxy keeps neither).
 */
export interface ResponseText {
  text: string;
  toolNames: string[];
}

/** The text and tool names of a complete (non-streamed) message. */
export function messageText(message: { content?: unknown }): ResponseText {
  const blocks = Array.isArray(message.content) ? (message.content as { type?: unknown; text?: unknown; name?: unknown }[]) : [];
  return { text: blocks.filter((b) => b?.type === "text" && typeof b.text === "string").map((b) => b.text as string).join(""), toolNames: blocks.filter((b) => b?.type === "tool_use" && typeof b.name === "string").map((b) => b.name as string) };
}

/** Reads usage out of a streamed (server-sent events) response as it passes through; with `keepText`, its text too. */
function sseUsageReader(keepText = false) {
  let buffer = "";
  const usage: Usage = {};
  const state: { error?: { type: string; message: string }; ended?: boolean; stopReason?: string; toolUses: number; model?: string; text: string; toolNames: string[] } = { toolUses: 0, text: "", toolNames: [] };
  return {
    usage,
    state,
    push(text: string) {
      buffer += text;
      let i: number;
      while ((i = buffer.indexOf("\n")) >= 0) {
        const line = buffer.slice(0, i).trim();
        buffer = buffer.slice(i + 1);
        if (!line.startsWith("data:")) continue;
        try {
          const ev = JSON.parse(line.slice(5)) as { type?: string; message?: { usage?: Usage; model?: unknown }; usage?: Usage; error?: unknown; delta?: { stop_reason?: unknown; type?: unknown; text?: unknown }; content_block?: { type?: unknown; name?: unknown } };
          if (keepText && ev.type === "content_block_delta" && ev.delta?.type === "text_delta" && typeof ev.delta.text === "string") state.text += ev.delta.text;
          if (keepText && ev.type === "content_block_start" && ev.content_block?.type === "tool_use" && typeof ev.content_block.name === "string") state.toolNames.push(ev.content_block.name);
          // message_start carries the input side; message_delta the running output count (cumulative).
          if (ev.type === "message_start" && ev.message?.usage) Object.assign(usage, ev.message.usage);
          if (ev.type === "message_start" && typeof ev.message?.model === "string") state.model = ev.message.model;
          if (ev.type === "message_delta" && ev.usage) Object.assign(usage, ev.usage);
          if (ev.type === "message_delta" && typeof ev.delta?.stop_reason === "string") state.stopReason = ev.delta.stop_reason;
          if (ev.type === "content_block_start" && ev.content_block?.type === "tool_use") state.toolUses++;
          // The stream finished: the usage it reported is complete.
          if (ev.type === "message_stop") state.ended = true;
          // A stream can break off with an error event after a 200 (an overloaded provider, for one).
          if (ev.type === "error") state.error = providerError(line.slice(5));
        } catch {
          /* a partial or non-JSON line: ignore */
        }
      }
    },
  };
}

const refuse = (message: string) => JSON.stringify({ type: "error", error: { type: "invalid_request_error", message } });

export async function startBudgetProxy(opts: {
  upstream: string;
  apiKey: string;
  limits: BudgetLimits;
  log?: (line: string) => void;
  /** Sees each request that is forwarded (after the budget check), e.g. to record its shape and tool results. */
  inspect?: (body: Record<string, unknown>, tag: string) => void;
  /**
   * Opt-in: sees what the model wrote in each response that came back (its text and the tools it called), with the
   * request it answered and its tag, once the response has been passed on. Not called for a request that never reached
   * the API. The proxy keeps none of it.
   */
  observe?: (o: { tag: string; request: Record<string, unknown>; status: number } & ResponseText) => void;
  /** Stop after this many requests in a row refused as invalid (HTTP 400 invalid_request_error). Default 5. */
  stopAfterInvalid?: number;
}): Promise<BudgetProxy> {
  const calls: MeteredCall[] = [];
  let spent = 0;
  let reserved = 0;
  let sent = 0;
  let invalidInARow = 0;
  const stopAfterInvalid = opts.stopAfterInvalid ?? STOP_AFTER_INVALID_REQUESTS;
  let stopReason: string | null = null;
  // The run stopped because the API kept refusing its requests, not because of the budget.
  let stoppedForInvalid = false;
  let currentTag = "untagged";
  const log = opts.log ?? (() => {});
  // Requests sent and not yet settled: close() counts any still open at its worst case, once.
  const open = new Set<{ settled: boolean; worst: number; model: string; tag: string; started: number; stream: boolean; tools: { toolResults: number; toolErrors: number } }>();
  const settle = (call: MeteredCall, worst: number) => {
    reserved -= worst;
    spent += call.costUsd;
    calls.push(call);
  };

  // Any failure inside the handler stops the run (fail closed): nothing more is sent, and the request is answered.
  const server: Server = createServer((req, res) => {
    handle(req, res).catch((err: unknown) => {
      stopReason ??= `the evaluation proxy failed (${(err as Error)?.message ?? String(err)})`;
      log(`stopped: ${stopReason}`);
      try {
        if (!res.headersSent) res.writeHead(400, { "content-type": "application/json" });
        res.end(refuse(`Evaluation stopped: ${stopReason}.`));
      } catch {
        /* the connection is already gone */
      }
    });
  });
  const handle = async (req: IncomingMessage, res: import("node:http").ServerResponse) => {
    if (req.method !== "POST" || !(req.url ?? "").startsWith("/v1/messages") || (req.url ?? "").startsWith("/v1/messages/batches")) {
      res.writeHead(404, { "content-type": "application/json" });
      res.end(refuse("The evaluation proxy only forwards POST /v1/messages."));
      return;
    }
    const raw = await readBody(req);
    let body: { model?: string; max_tokens?: unknown; stream?: boolean; messages?: unknown };
    try {
      body = JSON.parse(raw.toString("utf8"));
    } catch {
      res.writeHead(400, { "content-type": "application/json" });
      res.end(refuse("Invalid JSON."));
      return;
    }
    // Only a JSON object is a request (null, an array or a bare value is refused before anything is read from it).
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      res.writeHead(400, { "content-type": "application/json" });
      res.end(refuse("The request must be a JSON object."));
      return;
    }
    const model = String(body.model ?? "");
    const tag = String(req.headers["x-ai-eval-tag"] ?? currentTag).slice(0, 80);
    if (!priceFor(model)) {
      stopReason = `refused a request for ${model}, which has no verified price`;
      res.writeHead(400, { "content-type": "application/json" });
      res.end(refuse(`Evaluation budget: no verified price for ${model}.`));
      return;
    }
    // The reservation rests on max_tokens: anything but a whole number of at least 1 is refused before it is sent, so a
    // request can never reserve nothing, a negative amount or NaN (which would switch the dollar ceiling off).
    const maxTokens = body.max_tokens;
    if (typeof maxTokens !== "number" || !Number.isInteger(maxTokens) || maxTokens < 1) {
      res.writeHead(400, { "content-type": "application/json" });
      res.end(refuse("Evaluation budget: max_tokens must be a whole number of at least 1."));
      return;
    }
    const text = raw.toString("utf8");
    const worst = worstCaseUsd(model, text, maxTokens, asksForOneHourCache(text));
    if (!Number.isFinite(worst) || worst <= 0) {
      stopReason ??= `could not price the worst case of a request (${String(worst)})`;
    }
    if (stopReason || sent >= opts.limits.maxRequests || spent + reserved + worst > opts.limits.maxUsd) {
      stopReason ??= sent >= opts.limits.maxRequests ? `request ceiling of ${opts.limits.maxRequests} reached` : `spend ceiling of $${opts.limits.maxUsd.toFixed(2)} would be exceeded (spent $${spent.toFixed(4)}, next request up to $${worst.toFixed(4)})`;
      log(`${stoppedForInvalid ? "stopped" : "budget"}: refused ${tag} (${stopReason})`);
      // 400: not retried by the SDK, so a refused request costs nothing and ends at once.
      res.writeHead(400, { "content-type": "application/json" });
      res.end(refuse(stoppedForInvalid ? `Evaluation stopped: ${stopReason}.` : `Evaluation budget reached: ${stopReason}.`));
      return;
    }
    sent++;
    reserved += worst;
    // Server-side refusal fallbacks are removed (see the header): the request is otherwise sent as the app wrote it.
    const stripped = withoutFallbacks(body as Record<string, unknown>);
    const forward = stripped.removed ? Buffer.from(JSON.stringify(stripped.body), "utf8") : raw;
    opts.inspect?.(stripped.body, tag);
    const started = Date.now();
    const pending = { settled: false, worst, model, tag, started, stream: Boolean(body.stream), tools: toolResultsIn(body) };
    open.add(pending);
    let firstByte = 0;
    let status = 0;
    let usage: Usage = {};
    let error: { type: string; message: string } | undefined;
    let responseStop: string | undefined;
    let toolUses = 0;
    let responseModel: string | undefined;
    let said: ResponseText | null = null;
    // The response finished and reported its usage (a 200 only).
    let ended = false;
    try {
      // Only what the API needs is forwarded: never the dummy key or any other credential the app process holds.
      const headers: Record<string, string> = { "content-type": "application/json", "x-api-key": opts.apiKey };
      for (const h of ["anthropic-version", "anthropic-beta"]) {
        const v = req.headers[h];
        const value = typeof v === "string" && h === "anthropic-beta" ? withoutFallbackBeta(v) : v;
        if (typeof value === "string") headers[h] = value;
      }
      const upstream = await fetch(`${opts.upstream.replace(/\/$/, "")}/v1/messages`, { method: "POST", headers, body: new Uint8Array(forward) });
      status = upstream.status;
      firstByte = Date.now() - started;
      const contentType = upstream.headers.get("content-type") ?? "application/json";
      const passHeaders: Record<string, string> = { "content-type": contentType };
      for (const h of ["retry-after", "request-id"]) {
        const v = upstream.headers.get(h);
        if (v) passHeaders[h] = v;
      }
      res.writeHead(status, passHeaders);
      if (contentType.includes("text/event-stream") && upstream.body) {
        const reader = sseUsageReader(Boolean(opts.observe));
        const decoder = new TextDecoder();
        for await (const chunk of upstream.body as unknown as AsyncIterable<Uint8Array>) {
          reader.push(decoder.decode(chunk, { stream: true }));
          res.write(chunk);
        }
        usage = reader.usage;
        error = reader.state.error;
        ended = Boolean(reader.state.ended) && !error && reportsUsage(usage);
        responseStop = reader.state.stopReason;
        toolUses = reader.state.toolUses;
        responseModel = reader.state.model;
        if (opts.observe) said = { text: reader.state.text, toolNames: reader.state.toolNames };
      } else {
        const text = await upstream.text();
        if (status === 200) {
          try {
            const message = JSON.parse(text) as { usage?: Usage; stop_reason?: unknown; content?: unknown; model?: unknown };
            usage = message.usage ?? {};
            if (typeof message.model === "string") responseModel = message.model;
            ended = reportsUsage(message.usage);
            if (typeof message.stop_reason === "string") responseStop = message.stop_reason;
            if (Array.isArray(message.content)) toolUses = (message.content as { type?: unknown }[]).filter((b) => b?.type === "tool_use").length;
            if (opts.observe) said = messageText(message);
          } catch {
            /* keep empty: counted as uncertain */
          }
        } else error = providerError(text);
        res.write(text);
      }
      res.end();
    } catch (err) {
      status = status || 502;
      error ??= { type: "proxy_error", message: redactProviderMessage(`could not reach the API: ${(err as Error).message}`) };
      if (!res.headersSent) res.writeHead(502, { "content-type": "application/json" });
      res.end(refuse(`Evaluation proxy could not reach the API: ${(err as Error).message}`));
    } finally {
      open.delete(pending);
      // Already counted at its worst case when the run closed the proxy: never counted twice.
      if (pending.settled) return;
      pending.settled = true;
      // A response served by another model, or listing an attempt the proxy does not price, cannot happen once
      // `fallbacks` is removed; if it ever does, it is counted at no less than its worst case and the run stops.
      const otherwise = status === 200 ? servedOtherwise(model, responseModel, usage) : null;
      if (otherwise) {
        stopReason ??= `a response could not be priced as one attempt on ${model} (${otherwise}); the run stopped`;
        log(`stopped: ${stopReason}`);
      }
      const billing = otherwise ? "uncertain" : billingFor({ status, ended });
      const metered = ended && status === 200 ? meteredCost(model, usage) : 0;
      const cost = otherwise ? Math.max(worst, metered) : billing === "metered" ? metered : billing === "uncertain" ? worst : 0;
      settle(
        {
          at: new Date(started).toISOString(),
          model,
          status,
          stream: Boolean(body.stream),
          firstByteMs: firstByte,
          totalMs: Date.now() - started,
          usage,
          costUsd: cost,
          billing,
          tag,
          ...(error ? { error } : {}),
          ...(responseStop ? { stopReason: responseStop } : {}),
          toolUses,
          ...pending.tools,
          ...(stripped.removed ? { fallbacksRemoved: true } : {}),
        },
        worst,
      );
      // A response that cost more than the worst case reserved for it took the run past its ceiling: stop and say so.
      if (spent > opts.limits.maxUsd + 1e-12) {
        stopReason ??= `the run spent $${spent.toFixed(4)}, more than its ceiling of $${opts.limits.maxUsd.toFixed(2)} (a response cost more than the worst case reserved for it)`;
        log(`overrun: ${stopReason}`);
      }
      log(`${tag} ${model} ${status} ${Date.now() - started} ms $${cost.toFixed(5)}${billing === "uncertain" ? " (billing uncertain: counted at its worst case)" : ""} (run total $${spent.toFixed(4)})${error ? ` ${error.type}: ${error.message}` : ""}`);
      if (said && opts.observe) {
        try {
          opts.observe({ tag, request: stripped.body, status, ...said });
        } catch (err) {
          log(`observe failed: ${(err as Error)?.message ?? String(err)}`);
        }
      }
      if (isInvalidRequest({ status, error })) invalidInARow++;
      else if (status === 200 && !error) invalidInARow = 0;
      if (invalidInARow >= stopAfterInvalid && !stopReason) {
        stoppedForInvalid = true;
        stopReason = `the API refused ${invalidInARow} requests in a row as invalid (last: "${error?.message.slice(0, 160)}"); the run stopped so the defect can be fixed before more is sent`;
        log(`stopped: ${stopReason}`);
      }
    }
  };
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}`,
    calls,
    spentUsd: () => spent,
    reservedUsd: () => reserved,
    stopped: () => stopReason,
    setTag: (tag) => {
      currentTag = tag;
    },
    close: async (o = {}) => {
      const closed = new Promise<void>((resolve) => server.close(() => resolve()));
      const until = Date.now() + (o.drainMs ?? 5000);
      while (open.size && Date.now() < until) await new Promise((r) => setTimeout(r, 25));
      for (const p of open) {
        if (p.settled) continue;
        p.settled = true;
        const error = { type: "proxy_closed", message: "the run closed the proxy before the API answered; the API may still bill it" };
        settle({ at: new Date(p.started).toISOString(), model: p.model, status: 0, stream: p.stream, firstByteMs: 0, totalMs: Date.now() - p.started, usage: {}, costUsd: p.worst, billing: "uncertain", tag: p.tag, error, toolUses: 0, ...p.tools }, p.worst);
        log(`${p.tag} ${p.model} still open at close: counted at its worst case $${p.worst.toFixed(5)} (run total $${spent.toFixed(4)})`);
      }
      open.clear();
      // Connections still held by a request that never ended are cut, so the run is not kept waiting.
      server.closeAllConnections();
      await closed;
    },
  };
}
