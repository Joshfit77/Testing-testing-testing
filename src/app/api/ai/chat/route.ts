import { NextResponse, type NextRequest } from "next/server";
import { aiChatRequestSchema } from "@/lib/validation/schemas";
import { AUTH_UNAVAILABLE_HEADERS, AUTH_UNAVAILABLE_TEXT, authenticateRequest, bodyToScreen, planForAuth } from "@/server/api-auth";
import { AI_ERROR_STATUS, AiError, coachTurn, errorBeforeTurn, type CoachEvent, type CoachTurnResult } from "@/server/services/ai-coach";
import { logError } from "@/server/log";
import { readCapped } from "@/server/read-capped";
import { COACH_TURN_DEADLINE_MS } from "@/lib/coach/prompt";

export const dynamic = "force-dynamic";
export const maxDuration = 180;

/**
 * Requests larger than this are refused before they are read (SEC-19). A 4,000-character message can reach about
 * 24 KB as JSON (\u escapes), plus the other fields.
 */
const MAX_BODY_BYTES = 32_000;

function errorBody(err: unknown): { status: number; body: { error: string; message: string }; retryAfter?: number } {
  if (err instanceof AiError) return { status: AI_ERROR_STATUS[err.code], body: { error: err.code, message: err.message }, retryAfter: err.retryAfterSeconds };
  logError("ai.chat", err);
  return { status: 500, body: { error: "server_error", message: "Something went wrong. Please try again." } };
}

/**
 * POST /api/ai/chat — one coach turn.
 *
 * Default: a JSON `CoachTurnResult` (native clients). With `Accept: application/x-ndjson` the reply is
 * streamed as newline-delimited JSON events: `status`, `tool` (activity label), `text` (delta),
 * `reset`, then a final `done` (with the saved messages) or `error`. Eligibility errors that happen
 * before anything is streamed are still returned as normal JSON with the matching HTTP status.
 */
export async function POST(request: NextRequest) {
  const auth = await authenticateRequest(request);
  if ("error" in auth) {
    // Supabase Auth unreachable: not a sign-out. 503 ("try again"), with the coach's fixed notice or help line first
    // when the message calls for it, as in the coach's other failures. Nothing goes to the AI and nothing is written.
    if ("authUnavailable" in auth && auth.authUnavailable) {
      const body = await bodyToScreen(request, MAX_BODY_BYTES);
      const message = typeof body?.message === "string" ? body.message.slice(0, 4000) : "";
      return NextResponse.json({ error: "auth_unavailable", message: errorBeforeTurn(message, AUTH_UNAVAILABLE_TEXT) }, { status: 503, headers: AUTH_UNAVAILABLE_HEADERS });
    }
    return NextResponse.json({ error: auth.error }, { status: auth.error === "unauthorized" ? 401 : 403 });
  }
  if (Number(request.headers.get("content-length") ?? "0") > MAX_BODY_BYTES) return NextResponse.json({ error: "too_large" }, { status: 413 });
  let body: unknown;
  try {
    const raw = await readCapped(request, MAX_BODY_BYTES);
    if (raw === null) return NextResponse.json({ error: "too_large" }, { status: 413 });
    body = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: "invalid_json" }, { status: 400 });
  }
  const parsed = aiChatRequestSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "invalid_request", message: parsed.error.issues[0]?.message }, { status: 400 });
  const wantsStream = (request.headers.get("accept") ?? "").includes("application/x-ndjson");
  // Through the same session that authenticated the request, so bearer-token (native/API) callers get their real plan.
  const plan = await planForAuth(auth).catch(() => null);
  if (!plan) return NextResponse.json({ error: "server_error", message: "Something went wrong. Please try again." }, { status: 500 });

  // Ends the turn before the platform's limit (maxDuration) would end the function mid-answer: the coach gives the
  // reserved message back and the member is told it took too long.
  const signal = AbortSignal.timeout(COACH_TURN_DEADLINE_MS);

  if (!wantsStream) {
    try {
      const result = await coachTurn({ supabase: auth.supabase, userId: auth.user.id, plan, ...parsed.data, signal });
      return NextResponse.json(result);
    } catch (err) {
      const e = errorBody(err);
      return NextResponse.json(e.body, { status: e.status, headers: e.retryAfter ? { "Retry-After": String(e.retryAfter) } : undefined });
    }
  }

  const encoder = new TextEncoder();
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  let closed = false;
  const stream = new ReadableStream<Uint8Array>({
    start(c) {
      controller = c;
    },
    cancel() {
      closed = true; // the client went away; the turn still finishes and is saved
    },
  });
  const send = (event: Record<string, unknown>) => {
    if (closed) return;
    try {
      controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
    } catch {
      closed = true;
    }
  };
  const close = () => {
    if (closed) return;
    closed = true;
    try {
      controller.close();
    } catch {
      /* already closed */
    }
  };

  let resolveStarted!: () => void;
  const started = new Promise<void>((resolve) => (resolveStarted = resolve));
  const turn: Promise<CoachTurnResult> = coachTurn({
    supabase: auth.supabase,
    userId: auth.user.id,
    plan,
    ...parsed.data,
    signal,
    onEvent: (e: CoachEvent) => {
      resolveStarted();
      send(e);
    },
  });

  try {
    await Promise.race([started, turn]);
  } catch (err) {
    // Failed before streaming started (not configured, quota, rate limit…): plain JSON with a status.
    const e = errorBody(err);
    return NextResponse.json(e.body, { status: e.status, headers: e.retryAfter ? { "Retry-After": String(e.retryAfter) } : undefined });
  }

  turn
    .then((result) => send({ type: "done", result }))
    .catch((err) => {
      const e = errorBody(err);
      send({ type: "error", status: e.status, ...e.body });
    })
    .finally(close);

  return new Response(stream, {
    headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-cache, no-transform", "X-Accel-Buffering": "no" },
  });
}
