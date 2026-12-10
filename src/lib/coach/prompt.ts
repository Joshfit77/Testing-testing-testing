/**
 * Prompt assembly for the AI coach (pure, unit-tested). Model choice is in `routing.ts`.
 *
 * Cache layout (render order is tools → system → messages): the tool list and `COACH_STATIC_PROMPT`
 * are identical for every user on a model, so the first breakpoint caches them for everyone. The app's Christian identity
 * (with the verse list in the active translation) is a second cached block, also the same for every member. The per-user
 * athlete context comes last and is never cached across users.
 */
import type Anthropic from "@anthropic-ai/sdk";
import { cacheControl, type CacheTtl } from "@/lib/ai/prompt-cache";
import { COACH_STATIC_PROMPT, CHRISTIAN_IDENTITY_INSTRUCTIONS, PRO_PLAN_NOTE } from "./knowledge";

/** Models that accept server-side refusal fallbacks in the `"default"` routing form. */
const FALLBACK_MODELS = new Set(["claude-opus-5-5", "claude-opus-5", "claude-fable-5-1", "claude-sonnet-5-5"]);
export function fallbackParams(model: string): { betas?: Anthropic.Beta.AnthropicBeta[]; fallbacks?: "default" } {
  return FALLBACK_MODELS.has(model) ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" } : {};
}

/** Output budget per chat request (includes adaptive thinking): enough for a long answer, small enough to bound cost. */
export const CHAT_MAX_TOKENS = 12_000;
/** Output budget for plan generation, whose structured output (a whole program) is much longer than a chat reply. */
export const PLAN_MAX_TOKENS = 16_000;
/** Upper bound on model round-trips per user message (each tool batch is one round-trip). */
export const MAX_TOOL_ROUNDS = 6;
/**
 * Plan generation is one request, sent once: the SDK's automatic retries could re-send a slow or failed plan (each
 * attempt billed) past the route's 180 s limit, which then ended the function mid-retry. A failed plan is reported at
 * once and the member can try again.
 */
export const PLAN_REQUEST_OPTIONS = { timeout: 150_000, maxRetries: 0 } as const;
/**
 * A chat turn is up to MAX_TOOL_ROUNDS requests, each allowed 120 s, inside the route's 180 s limit. Each request is
 * retried at most once, and the whole turn is ended at COACH_TURN_DEADLINE_MS (the route passes an AbortSignal),
 * which leaves time to give the reserved message back and tell the member before the platform ends the function.
 */
export const CHAT_REQUEST_OPTIONS = { maxRetries: 1 } as const;
export const COACH_TURN_DEADLINE_MS = 165_000;

/** Longest reply saved (matches the `ai_messages.content` check, migration 049). */
export const REPLY_MAX_CHARS = 60_000;
const SHORTENED_NOTE = "_(Response shortened — ask me to continue.)_";
/**
 * The reply as it is saved: whole when it fits; otherwise cut at a line or word break with the "shortened" note at the
 * end, so the note itself is never what gets cut.
 */
export function fitStoredReply(reply: string, max = REPLY_MAX_CHARS): string {
  if (reply.length <= max) return reply;
  if (reply.endsWith(SHORTENED_NOTE) && reply.length - SHORTENED_NOTE.length <= max) return reply;
  const room = max - SHORTENED_NOTE.length - 2;
  const head = reply.slice(0, room);
  const cut = Math.max(head.lastIndexOf("\n"), head.lastIndexOf(" "));
  return `${(cut > room * 0.8 ? head.slice(0, cut) : head).trimEnd()}\n\n${SHORTENED_NOTE}`;
}

/**
 * `cacheTtl` (default "5m", the request as before): how long the two shared blocks are cached for. The larger model's
 * requests use "1h" when AI_CACHE_LARGER_MODEL_TTL=1h (src/lib/ai/prompt-cache.ts). The member's own block is never
 * marked for the cache.
 */
export function buildSystemBlocks(opts: { contextText: string; memoryText?: string | null; styleText?: string | null; cacheTtl?: CacheTtl }): Anthropic.Beta.BetaTextBlockParam[] {
  return [
    { type: "text", text: COACH_STATIC_PROMPT, cache_control: cacheControl(opts.cacheTtl ?? "5m") },
    // The app's Christian identity goes to every conversation (it is not a member setting), so it is cached with the rest.
    { type: "text", text: CHRISTIAN_IDENTITY_INSTRUCTIONS, cache_control: cacheControl(opts.cacheTtl ?? "5m") },
    {
      type: "text",
      text: [PRO_PLAN_NOTE, opts.styleText ?? null, `Athlete context (this user's own logged data, loaded just now):\n${opts.contextText}`, opts.memoryText ?? null].filter(Boolean).join("\n\n"),
    },
  ];
}

/**
 * The program-draft instructions (moved from src/server/services/ai-coach.ts, so the cache check can build the same block).
 * D37/EC-06 (9 December 2026): the reply no longer states session lengths, set totals or that limits are met, which the
 * app works out after the reply is written.
 */
export const PLAN_INSTRUCTIONS = `Plan mode: create a training plan for this athlete as structured output.
Rules:
- Use ONLY exercise slugs from the provided catalog list, and only exercises the athlete's equipment allows.
- Catalog equipment lists the implements an exercise can be done with (any one will do; the band-assisted pull-up and chin-up need both the bar and the band) and what it is done on or from: a listed bench, rack or box is needed too when the exercise is done with free weights (a barbell, dumbbells or a kettlebell), but not for a bodyweight, machine or cable form. A few exercises have their own exceptions, which the plan check applies.
- 1–7 days per week (match the athlete's available days unless they asked otherwise), 3–8 exercises per day, realistic for their session length.
- Order each day: main lifts first, then accessories, then core or conditioning.
- reps as a string like "5", "8-12", "10 per side" or "AMRAP"; use seconds (and reps null) for timed exercises.
- rest_seconds 30–240 typically; rpe 5–9 (null for mobility/timed work). session_minutes: the athlete's available time.
- warmup: 2–4 short steps per day, specific to that day's first lifts (general warm-up, mobility, ramp-up sets).
- substitute_slugs: 0–2 catalog slugs per exercise that train the same movement with the athlete's equipment.
- weeks 1–12. Include a clear progression description (how to add load/reps). deload: when and how (for 4+ weeks the app makes the final week a deload).
- Apply the coaching principles above: sensible weekly volume per muscle for their experience, progression and a deload.
- The app checks every draft before the athlete sees it. It estimates each session's length (sets × work and rest, about a minute to set up each exercise, ramp-up sets before heavy lifts, warm-up and cool-down) and counts weekly hard sets per muscle group (strength sets only). Keep sessions within the athlete's time; keep weekly sets per muscle group at or under about 16 for beginners, 20 intermediate, 25 advanced. Drafts with a session over 150 minutes or over 30 weekly sets for a muscle group are not shown.
- Respect stated limitations and logged pain skips by avoiding aggravating movements, without diagnosing anything.
- In "reply", briefly explain the plan's logic in 3–6 sentences. The reply is written before the app checks the plan, so don't state session lengths or weekly set totals or say the plan meets the limits: the card shows the app's own estimate and checks. Remind the athlete they can skip anything that causes pain.`;

/** One published exercise as the draft's catalog lists it. */
export type CatalogRow = { slug: string; name: string; equipment: string[]; difficulty: string; is_timed: boolean | null };

/** One catalog line, exactly as the draft has always sent it. */
export function catalogLine(e: CatalogRow): string {
  return `${e.slug} | ${e.name} | equipment: ${e.equipment.join("/")} | ${e.difficulty}${e.is_timed ? " | timed" : ""}`;
}

/** The plan block: the instructions and the exercise catalog, the same text for every member. */
export function planBlockText(catalog: string[]): string {
  return `${PLAN_INSTRUCTIONS}\n\nExercise catalog (slug | name | equipment | difficulty):\n${catalog.join("\n")}`;
}

/**
 * The system blocks of a program draft: the chat blocks plus the plan block (the plan instructions and the exercise
 * catalog, the same for every member). Without `cacheCatalog` (the default) the plan block goes last, uncached, as
 * before. With it (AI_CACHE_PROGRAM_CATALOG=on) the plan block goes before the member's own block and is marked for the
 * cache, so every member's draft shares it; the member's block stays last and uncached. The mark's time-to-live
 * matches the shared blocks' (a longer one must never follow a shorter one).
 */
export function buildPlanSystemBlocks(system: Anthropic.Beta.BetaTextBlockParam[], planText: string, opts: { cacheCatalog: boolean; cacheTtl?: CacheTtl }): Anthropic.Beta.BetaTextBlockParam[] {
  if (!opts.cacheCatalog) return [...system, { type: "text", text: planText }];
  const shared = system.filter((b) => b.cache_control);
  const member = system.filter((b) => !b.cache_control);
  return [...shared, { type: "text", text: planText, cache_control: cacheControl(opts.cacheTtl ?? "5m") }, ...member];
}

/**
 * After a mid-output server-side fallback, the declined model's thinking / tool_use blocks before the
 * last `fallback` block must not be echoed back (only its text is continuation context).
 */
/**
 * The assistant turn as it goes back into the conversation (sanitizeAssistantContent), and the tool calls in that same
 * content: every call sent back gets a result, and no result is sent for a call that was removed (the API refuses
 * both; src/lib/ai/request-limits.ts).
 */
export function assistantTurn(content: Anthropic.Beta.BetaContentBlock[]): { content: Anthropic.Beta.BetaContentBlockParam[]; toolUses: Anthropic.Beta.BetaToolUseBlockParam[] } {
  const kept = sanitizeAssistantContent(content);
  return { content: kept, toolUses: kept.filter((b): b is Anthropic.Beta.BetaToolUseBlockParam => b.type === "tool_use") };
}

export function sanitizeAssistantContent(content: Anthropic.Beta.BetaContentBlock[]): Anthropic.Beta.BetaContentBlockParam[] {
  const lastFallback = content.map((b) => b.type).lastIndexOf("fallback");
  if (lastFallback < 0) return content as Anthropic.Beta.BetaContentBlockParam[];
  return content.filter((b, i) => i > lastFallback || !["thinking", "redacted_thinking", "tool_use", "server_tool_use"].includes(b.type)) as Anthropic.Beta.BetaContentBlockParam[];
}
