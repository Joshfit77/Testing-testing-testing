import "server-only";
import { createHash } from "node:crypto";
import { redactMessage } from "@/lib/error-redact";

type LogContext = Record<string, string | number | boolean | null>;

/** Context keys that would say something about a member's health. They are never written, whatever the caller passes. */
const HEALTH_KEYS = new Set(["eatingDisorder", "eating_disorder", "crisis", "crisisCategory", "crisis_category", "diagnosis", "condition", "medication", "injury", "pregnant"]);
/**
 * Whether a member's turn was a crisis (self-harm, a medical emergency) is mental-health data. A key or a value that
 * names one is never written, whatever the caller passes, so a new log line cannot carry it by accident.
 */
const CRISIS_WORDS = /crisis|self[_ -]?harm|suicid/i;
/** Context keys holding our own member ids. Written as a short one-way hash, so lines can still be grouped by member. */
const MEMBER_ID_KEYS = new Set(["userId", "user_id", "memberId", "member_id", "ownerId", "owner_id"]);

/** A stable, non-reversible stand-in for a member id. LOG_ID_SALT (optional) makes it unguessable from a known id. */
export function hashMemberId(id: string): string {
  return `m_${createHash("sha256").update(`${process.env.LOG_ID_SALT ?? "ngf-log"}:${id}`).digest("hex").slice(0, 16)}`;
}

/** The context as it may be written: health flags and crisis signals dropped, member ids hashed, free-text values scrubbed. */
export function safeLogContext(context: LogContext): LogContext {
  const out: LogContext = {};
  for (const [key, value] of Object.entries(context)) {
    if (HEALTH_KEYS.has(key) || CRISIS_WORDS.test(key)) continue;
    if (typeof value === "string" && CRISIS_WORDS.test(value)) continue;
    if (MEMBER_ID_KEYS.has(key) && typeof value === "string") out[key] = hashMemberId(value);
    else out[key] = typeof value === "string" ? redactMessage(value) : value;
  }
  return out;
}

/**
 * Structured error logging that avoids leaking private data: only error names, codes and
 * messages are logged — never request bodies, health data, journal text or tokens. The message is scrubbed first
 * (redactMessage): provider errors can quote what was sent, e.g. Supabase Auth naming the email address. The context goes
 * through safeLogContext: health flags are dropped and member ids hashed.
 */
export function logError(scope: string, error: unknown, context: LogContext = {}) {
  const e = error as { name?: string; message?: string; code?: string | number; status?: number };
  console.error(
    JSON.stringify({
      level: "error",
      scope,
      name: e?.name ?? "Error",
      code: e?.code ?? null,
      status: e?.status ?? null,
      message: redactMessage(typeof e?.message === "string" ? e.message : String(error)),
      ...safeLogContext(context),
      at: new Date().toISOString(),
    }),
  );
}

/** A notable event that isn't an error (same privacy rules as logError: ids and codes only). */
export function logInfo(scope: string, context: LogContext = {}) {
  console.info(JSON.stringify({ level: "info", scope, ...safeLogContext(context), at: new Date().toISOString() }));
}
