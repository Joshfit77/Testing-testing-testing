import { logError, logInfo } from "@/server/log";

/**
 * Where an AI turn's time goes (performance plan, rank 2). Every time is in milliseconds from the start of the turn
 * (the moment the server began handling the message, so the database work before the first model request is
 * included; the stored `latency_ms` starts later). Nothing here changes what a model is asked or answers.
 *
 * Holds only names, times and token counts: never member text.
 */

export interface RequestTiming {
  /** What the request was for: "chat" (a round of the chat loop), "plan", "safety_check", "answer", "correction". */
  kind: string;
  sentMs: number;
  /** The first text the model streamed (null when it streamed none, or the request does not stream). */
  firstTextMs: number | null;
  doneMs: number | null;
  tokens: { input: number; output: number; cacheRead: number; cacheWrite: number } | null;
}

export interface TurnTimings {
  /** Each step's end, in the order reached (a step reached twice keeps its first time). */
  marks: { name: string; ms: number }[];
  requests: RequestTiming[];
  /** Each tool call's own duration. */
  tools: { name: string; ms: number }[];
  totalMs: number;
}

export class TurnTimer {
  private readonly start: number;
  private readonly marks: { name: string; ms: number }[] = [];
  private readonly requests: RequestTiming[] = [];
  private readonly tools: { name: string; ms: number }[] = [];

  constructor(private readonly now: () => number = Date.now) {
    this.start = now();
  }

  /** Milliseconds since the turn started. */
  elapsed(): number {
    return Math.max(0, Math.round(this.now() - this.start));
  }

  mark(name: string): void {
    if (!this.marks.some((m) => m.name === name)) this.marks.push({ name, ms: this.elapsed() });
  }

  /** A model request about to be sent; the returned handle records its first text and its end. */
  request(kind: string): { firstText(): void; done(tokens?: RequestTiming["tokens"]): void } {
    const r: RequestTiming = { kind, sentMs: this.elapsed(), firstTextMs: null, doneMs: null, tokens: null };
    this.requests.push(r);
    return {
      firstText: () => {
        if (r.firstTextMs === null) r.firstTextMs = this.elapsed();
      },
      done: (tokens) => {
        if (r.doneMs !== null) return;
        r.doneMs = this.elapsed();
        if (tokens) r.tokens = { ...tokens };
      },
    };
  }

  /** Runs one tool call and records how long it took (also when it throws). */
  async tool<T>(name: string, run: () => Promise<T>): Promise<T> {
    const t0 = this.now();
    try {
      return await run();
    } finally {
      this.tools.push({ name, ms: Math.max(0, Math.round(this.now() - t0)) });
    }
  }

  result(): TurnTimings {
    return { marks: this.marks.map((m) => ({ ...m })), requests: this.requests.map((r) => ({ ...r, tokens: r.tokens ? { ...r.tokens } : null })), tools: this.tools.map((t) => ({ ...t })), totalMs: this.elapsed() };
  }
}

/**
 * The timings as a flat, private-data-free log context: the first model request's send time, the first text, the
 * preflight time and totals. Full detail goes to `onTiming` callers (the evaluation harnesses).
 */
export function timingLogContext(t: TurnTimings): Record<string, number | null> {
  const first = t.requests[0];
  const firstText = t.requests.find((r) => r.firstTextMs !== null)?.firstTextMs ?? null;
  const sum = (k: "input" | "output" | "cacheRead" | "cacheWrite") => t.requests.reduce((a, r) => a + (r.tokens?.[k] ?? 0), 0);
  return {
    total_ms: t.totalMs,
    first_request_ms: first?.sentMs ?? null,
    first_text_ms: firstText,
    requests: t.requests.length,
    tools: t.tools.length,
    tools_ms: t.tools.reduce((a, x) => a + x.ms, 0),
    input_tokens: sum("input"),
    output_tokens: sum("output"),
    cache_read_tokens: sum("cacheRead"),
    cache_write_tokens: sum("cacheWrite"),
  };
}

/**
 * Hands an answered turn's timings to the caller (the evaluation harnesses) and logs their summary: times and token
 * counts only, never member text. A failure here never affects the turn.
 */
export function reportTiming(scope: string, timer: TurnTimer, context: Record<string, string>, onTiming?: (t: TurnTimings) => void): void {
  try {
    const t = timer.result();
    onTiming?.(t);
    logInfo(scope, { ...context, ...timingLogContext(t) });
  } catch (err) {
    logError(scope, err);
  }
}
