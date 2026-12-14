import "server-only";
import { possibleCrisisHelpLine } from "@/lib/safety/possible-crisis";
import { codeRedactor, memberCodes, redactMemberCodes } from "@/lib/ai/member-codes";
import Anthropic from "@anthropic-ai/sdk";
import { simulatedFetch } from "@/lib/demo/simulated-ai";
import { isDemoMode } from "@/server/demo";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getServiceSupabase } from "@/lib/supabase/server";
import { aiAllowance } from "@/lib/domain/plans";
import type { Plan } from "@/lib/domain/types";
import { aiPlanOutputSchema, validateAiPlan } from "@/lib/validation/ai";
import { planMemberFromSnapshot, reviewAiPlan, type AiPlanProposal, type PlanCatalogEntry } from "@/lib/coach/plan-review";
import type { Equipment } from "@/lib/domain/types";
import { formatAthleteContext, type AthleteSnapshot } from "@/lib/coach/context";
import { assistantTurn, buildPlanSystemBlocks, buildSystemBlocks, catalogLine, planBlockText, type CatalogRow, CHAT_MAX_TOKENS, CHAT_REQUEST_OPTIONS, fallbackParams, fitStoredReply, MAX_TOOL_ROUNDS, PLAN_MAX_TOKENS, PLAN_REQUEST_OPTIONS } from "@/lib/coach/prompt";
import { providerErrorSummary } from "@/lib/ai/provider-error";
import { coachModelIds, routeCoachRequest, type ModelTier, type Route } from "@/lib/coach/routing";
import { coachToolDefinitions, toolActivityLabel, type CoachProposal } from "@/lib/coach/tools";
import { formatMemoriesForContext } from "@/lib/coach/memory";
import { loadAthleteSnapshot } from "@/server/coach/snapshot";
import { executeCoachTool, runToolRound, type ToolContext } from "@/server/coach/tools";
import { isAiConfigured, isServiceRoleConfigured, previewAnthropicApiKey, serverEnv } from "@/server/env";
import { getLegacyAiTerms } from "@/server/services/billing";
import { isFlagEnabled } from "@/server/flags";
import { rateLimit } from "@/server/rate-limit";
import { logError, logInfo } from "@/server/log";
import { followUpsAfterReply } from "@/server/coach-follow-ups";
import { reportTiming, type TurnTimings, TurnTimer } from "@/server/services/ai-timing";
import { anthropicBaseUrl } from "@/server/test-overrides";
import { addUsage, costMicros, EXPECTED_COST_MICROS, expectedCostMicros, noCacheCostMicros, receivedUsage, REQUEST_CEILING_MICROS, roundOutputBudget, tokenUsage, totalInputTokens, ZERO_USAGE, type ProviderUsage, type TokenUsage } from "@/lib/domain/ai-economics";
import { allowanceRenewsOn, downgradeNotice, type DowngradeReason } from "@/lib/domain/ai-allowance";
import { aiBudgetConfig, noteFailureIncidentSignal, notifyBudgetAlerts, resolveAiBudget, type BudgetAlert } from "@/server/services/ai-budget";
import { coachStyleInstruction, parseCoachStyle } from "@/lib/coach/style";
import { LIVE_AI_NOT_OPEN, type AnswerSource } from "@/lib/ai/live-gate";
import { cacheTtlFor, programCatalogCacheEnabled, type CacheTtl } from "@/lib/ai/prompt-cache";
import { calorieGuard, guardCalories, type CalorieGuardOptions } from "@/lib/coach/calorie-guard";
import { CRISIS_REPLIES, crisisCategory, enforceCrisisReply, type CrisisCategory } from "@/lib/coach/crisis-turn";
import { calorieFloor } from "@/lib/domain/calorie-budget";
import { detectProgramRequest } from "@/lib/coach/intent";
import {
  cutMemberMessage,
  earlierMemberMessages,
  heldForMinor,
  holdsDraftNow,
  lastingFactsLine,
  noticeThenError,
  screenCoachMessage,
  screenConversation,
  withModelCategories,
  type ConversationScreen,
  type SafetyCategory,
  type SafetyScreen,
} from "@/lib/coach/safety-screen";
import { safetyModelCheckEnabled } from "@/lib/safety/model-check";
import { isMinor } from "@/lib/layout-prefs";
import { runSafetyModelCheck, safetyCheckWorstCaseMicros } from "@/server/services/safety-model-check";
import { currentAnswerSource, liveAiAllowed } from "@/server/services/ai-live-testers";
import { founderReadout, founderRoute, type FounderRoute } from "@/server/services/founder-ai-test";
import { founderCapNotice, type FounderTestReadout } from "@/lib/ai/founder-test";
import { usesRealProvider, type AiAssistant } from "@/lib/ai/live-gate";
import { AI_ONBOARDING_COLUMNS, aiOnboardingFinished, aiOnboardingMessage } from "@/lib/ai/onboarding-gate";

export type AiErrorCode =
  | "not_configured"
  | "disabled"
  | "not_entitled"
  | "consent_required"
  /** The member hasn't finished setting up their profile (onboarding, with an age): src/lib/ai/onboarding-gate.ts. */
  | "onboarding_required"
  | "plan_not_entitled"
  | "quota"
  | "rate_limited"
  | "metering_unavailable"
  | "not_found"
  | "in_progress"
  | "budget_member"
  | "budget_global"
  | "busy"
  | "provider"
  /** Live AI isn't open to members yet and this account isn't on the live AI tester list (Phase 4). */
  | "not_open"
  /** A failure outside the coach's own checks (a database error, a defect), when a safety notice must still be shown. */
  | "server";

/**
 * What went wrong with a request that failed for the member (migration 114, docs/phase-5/FAILED-REQUEST-PROTECTION.md).
 * - The system's: timeout, unreadable, invalid_output (no usable answer, or a draft that failed the app's checks),
 *   provider_error, server_died, unknown. Never counted against the member.
 * - The member's own request can cause: refused, truncated (cut off at the output limit), cancelled. Given back for the
 *   first 10 in any 24 hours; from the 11th each counts as an ordinary request (never refused), except during a
 *   provider incident an administrator declares. A deadline that passed is a timeout, never a cancel.
 * - rerouted: a coach draft answered in chat because of a safety topic, or a Biblical AI study set aside for crisis
 *   guidance found by the small-model check; not a failure.
 * The database makes the decision (release_ai_usage), under the member's lock.
 */
export type FailureKind = "timeout" | "unreadable" | "invalid_output" | "provider_error" | "server_died" | "unknown" | "refused" | "truncated" | "cancelled" | "rerouted" | "provider_busy";

/** A failed structured request, by its stop reason: declined, cut off at its output limit, or otherwise unusable. */
export function failureFromStop(stopReason: string | null | undefined): FailureKind {
  return stopReason === "refusal" ? "refused" : stopReason === "max_tokens" ? "truncated" : "invalid_output";
}

/** Told to a member when a failed request was counted (past the day's free failures). */
export const FAILURE_COUNTED_NOTE = "This attempt counted toward your monthly AI requests, because many of your recent requests ended without a full answer.";

export class AiError extends Error {
  /** Set when the failure was counted against the member's allowance (release_ai_usage said "counted"). */
  countedFailure = false;
  /** Set when founder live testing refused the reservation (a cap, no approval): migration 134. */
  founderRefusal?: string;
  constructor(
    public code: AiErrorCode,
    message: string,
    public retryAfterSeconds?: number,
    /**
     * What the provider billed for a request that still failed for the member (a refusal, an answer cut short), in
     * micro-USD. It goes into the app's own spend figures so the global budget sees real cost (withAiRequest); whether
     * the member is also counted for it depends on `failureKind` (migration 114).
     */
    public billedMicros?: number,
    /** What went wrong, when the provider answered but the answer can't be used (withAiRequest passes it on). */
    public failureKind?: FailureKind,
  ) {
    super(message);
    this.name = "AiError";
  }
}

export const AI_ERROR_STATUS: Record<AiErrorCode, number> = {
  not_configured: 503,
  disabled: 503,
  not_entitled: 403,
  consent_required: 403,
  onboarding_required: 403,
  plan_not_entitled: 403,
  quota: 429,
  rate_limited: 429,
  metering_unavailable: 503,
  not_found: 404,
  in_progress: 409,
  budget_member: 429,
  budget_global: 503,
  busy: 503,
  provider: 502,
  not_open: 403,
  server: 500,
};

/** Longest earlier message sent back to the model as history (new messages are limited to 4,000 characters). */
const HISTORY_MESSAGE_CHARS = 8_000;
/** Total characters of earlier turns sent back per request, newest first; older turns beyond this are dropped. */
const HISTORY_TOTAL_CHARS = 24_000;

let simulatedClient: Anthropic | null = null;
let providerClient: Anthropic | null = null;
let previewClient: { key: string; client: Anthropic } | null = null;

/** What answers one member's AI request, and the client that sends it (answerSourceFor decides; it never throws). */
export interface Answerer {
  client: Anthropic;
  source: AnswerSource;
}

/**
 * The client for this member's AI request, and what answers it (recorded on each request), from the founder route
 * (src/server/services/founder-ai-test.ts) decided for the request:
 *   - simulated (the demo, every account and request but the founder's own approved live test): answered in-process by
 *     a script whose replies say they're simulated; nothing leaves the server;
 *   - the founder pathway: the provider (in the demo with the preview's own key; if that key has gone, simulated again,
 *     and recorded as such);
 *   - outside the demo otherwise: a local mock in tests (ANTHROPIC_BASE_URL on this machine only), else the provider.
 */
export async function answererFor(_userId: string, route: Pick<FounderRoute, "kind">): Promise<Answerer> {
  const simulated = (): Answerer => {
    simulatedClient ??= new Anthropic({ apiKey: "demo-simulated", baseURL: "https://demo.invalid", fetch: simulatedFetch, maxRetries: 0 });
    return { client: simulatedClient, source: "simulated" };
  };
  if (route.kind === "simulated" || route.kind === "refused") return simulated();
  if (!isDemoMode()) {
    providerClient ??= new Anthropic({ apiKey: serverEnv.anthropicApiKey, baseURL: anthropicBaseUrl(), maxRetries: 2, timeout: 120_000 });
    return { client: providerClient, source: currentAnswerSource() };
  }
  if (route.kind !== "founder") return simulated();
  const key = previewAnthropicApiKey();
  if (!key) return simulated();
  if (previewClient?.key !== key) previewClient = { key, client: new Anthropic({ apiKey: key, baseURL: anthropicBaseUrl(), maxRetries: 2, timeout: 120_000 }) };
  // The real provider, or a local stand-in when a test points the app at one (never in production: anthropicBaseUrl).
  return { client: previewClient.client, source: usesRealProvider({ demo: false, providerUrl: anthropicBaseUrl() }) ? "live" : "stand_in" };
}

/**
 * The founder route for one request, refused outright when it is closed (outside the demo, live AI not open to members
 * and no approved founder test for this caller): the usual "not open" text, or the founder's own notice.
 */
async function routeFor(session: SupabaseClient | null, userId: string, assistant: AiAssistant | null, kind: string): Promise<FounderRoute> {
  // Nothing to route when no provider is configured: assertAiAllowed refuses first, as before.
  if (!isAiConfigured()) return { kind: "none", assistant: null, session: null, ceilingMicros: 0, status: null };
  return founderRoute({ session, userId, assistant, kind });
}

/** The refusal for a request founder testing closed, raised at the live-AI check so earlier checks answer first. */
function founderClosed(route: FounderRoute): AiError {
  const notice = route.kind === "refused" ? route.notice : null;
  const err = new AiError("not_open", notice ?? LIVE_AI_NOT_OPEN);
  if (notice) err.founderRefusal = "not_approved";
  return err;
}

/** The founder readout for an answer on the founder pathway, or for the founder's own simulated answer with a notice. */
async function readoutFor(route: FounderRoute, requestId: string | null, source: AnswerSource): Promise<FounderTestReadout | undefined> {
  if (route.kind === "founder" && requestId) return founderReadout({ requestId, source, ceilingMicros: route.ceilingMicros });
  if (route.kind === "simulated" && route.notice) {
    const st = route.status?.eligible ? route.status : null;
    const cap = (v: number | null | undefined) => (v == null ? null : Math.min(v, route.ceilingMicros));
    return { source: "simulated", answerMicros: 0, totalMicros: st?.totalMicros ?? null, totalCapMicros: cap(st?.totalCapMicros), dayMicros: st?.dayMicros ?? null, dayCapMicros: cap(st?.dailyCapMicros), notice: route.notice };
  }
  return undefined;
}

function monthStartIso(): string {
  const d = new Date();
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1)).toISOString();
}

/** The user's monthly AI allowance: their plan's, raised by any legacy terms their subscription kept. */
export async function getAiAllowance(userId: string, plan: Plan) {
  return aiAllowance(plan, await getLegacyAiTerms(userId));
}

/**
 * This month's AI usage against the user's allowance. `chatUsed` counts every request (chat and plan),
 * `planUsed` plan generations and `smartUsed` requests served by the larger model.
 */
export async function getAiUsage(userId: string, plan: Plan, knownAllowance?: Awaited<ReturnType<typeof getAiAllowance>>) {
  // The allowance just read by the caller, when it has one (assertAiAllowed): the same read, not repeated (rank 5).
  const allowance = knownAllowance ?? (await getAiAllowance(userId, plan));
  const limits = { chatLimit: allowance.chatLimit, planLimit: allowance.planLimit, smartLimit: allowance.smartLimit, legacy: allowance.legacy };
  if (!isServiceRoleConfigured()) return { chatUsed: 0, planUsed: 0, smartUsed: 0, budgetUsedPct: 0, ...limits };
  const admin = getServiceSupabase();
  const since = monthStartIso();
  const count = (q: ReturnType<typeof admin.from>) => q.select("id", { count: "exact", head: true }).eq("user_id", userId).gte("created_at", since);
  // The three counts and this month's spending are read together (performance plan, rank 5).
  const [chat, gen, smart, { data: spentRows }] = await Promise.all([
    // The automatic weekly report doesn't use up the member's requests (it still counts against the money budgets).
    count(admin.from("ai_usage_events")).neq("kind", "weekly_report"),
    count(admin.from("ai_usage_events")).eq("kind", "plan"),
    count(admin.from("ai_usage_events")).eq("model_tier", "smart"),
    // How much of this month's money budget is used (as a share, never in money): when unusually long requests use it
    // up before the request count, the usage screen says so.
    admin.from("ai_usage_events").select("cost_micros, reserved_micros, finalized_at").eq("user_id", userId).gte("created_at", since),
  ]);
  // Not knowing the usage must never read as "nothing used".
  const failed = chat.error ?? gen.error ?? smart.error;
  if (failed) {
    logError("ai.usage_count", failed);
    throw new AiError("metering_unavailable", "AI usage can't be checked right now. Please try again shortly.");
  }
  const spent = (spentRows ?? []).reduce((acc, r) => acc + Number(r.finalized_at ? r.cost_micros : r.reserved_micros), 0);
  const budgetUsedPct = Math.min(100, Math.floor((spent * 100) / Math.max(1, aiBudgetConfig().memberMonthlyMicros)));
  return { chatUsed: chat.count ?? 0, planUsed: gen.count ?? 0, smartUsed: smart.count ?? 0, budgetUsedPct, ...limits };
}

/** All server-side eligibility checks for an AI request. Throws AiError when not allowed. */
/**
 * A feature's own allowance in place of the plan's (Biblical AI's Free tier, migration 100): its request limit, its
 * larger-model share and, optionally, a smaller per-member money budget. Every other rule still applies: the kill
 * switch, consent, the per-minute limit, the global and daily budgets and the in-flight limits.
 */
export interface AllowanceOverride {
  chatLimit: number;
  smartLimit: number;
  memberBudgetMicros?: number;
}

export async function assertAiAllowed(userId: string, plan: Plan, mode: "chat" | "plan", override?: AllowanceOverride, opts: { founder?: FounderRoute } = {}) {
  if (!isAiConfigured()) throw new AiError("not_configured", "The AI coach isn't configured on this server.");
  // Performance plan, rank 5: the independent reads start together, and the checks are still made one by one in the
  // order below, so a refused request gets the same answer as before. Only reads start early: the per-minute limit,
  // which uses up a request, stays after every check before it. A read whose check isn't reached is never awaited.
  const settled = <T,>(p: Promise<T>) => (p.catch(() => {}), p);
  const coachFlag = settled(isFlagEnabled("ai_coach"));
  const planAllowance = override ? null : settled(getAiAllowance(userId, plan));
  // A request on the founder pathway has already been let through by the database (founderRoute); it still needs every
  // check below.
  const route = opts.founder?.kind;
  const liveOpen = route === "founder" ? Promise.resolve(true) : route === "refused" ? Promise.resolve(false) : settled(liveAiAllowed(userId));
  if (!(await coachFlag)) throw new AiError("disabled", "The AI coach is temporarily unavailable.");
  const read = planAllowance ? await planAllowance : null;
  const allowance = override ? { chatLimit: override.chatLimit, planLimit: 0 } : read!;
  if (allowance.chatLimit <= 0) throw new AiError("not_entitled", "AI coaching is included with Pro All Access.");
  if (override && mode === "plan") throw new AiError("plan_not_entitled", "Personalized plan generation is included with Pro All Access.");
  if (mode === "plan") {
    if (allowance.planLimit <= 0) throw new AiError("plan_not_entitled", "Personalized plan generation is included with Pro All Access.");
    if (!(await isFlagEnabled("ai_plan_generation"))) throw new AiError("disabled", "Plan generation is temporarily unavailable.");
  }
  // Founder-only live testing: a request to the real, paid provider needs the founder to have opened live AI to
  // members, or an approved founder test for this caller (migration 134). Simulated answers and local test stand-ins
  // aren't affected.
  if (!(await liveOpen)) throw route === "refused" ? founderClosed(opts.founder!) : new AiError("not_open", LIVE_AI_NOT_OPEN);
  // Durable metering requires the service role (users cannot write their own usage rows).
  if (!isServiceRoleConfigured()) throw new AiError("metering_unavailable", "AI usage metering isn't configured on this server.");
  const burst = await rateLimit(`ai:${userId}`, aiPerMinute(), 60_000);
  if (!burst.ok) throw new AiError("rate_limited", "You're sending messages quickly — please wait a moment.", burst.retryAfterSeconds);
  // The in-memory limiter is per server instance; reserveUsage enforces the same limit across instances.
  const counted = await getAiUsage(userId, plan, read ?? undefined);
  const usage = override ? { ...counted, chatLimit: override.chatLimit, planLimit: 0, smartLimit: override.smartLimit } : counted;
  if (usage.chatUsed >= usage.chatLimit) throw new AiError("quota", `You've used all ${usage.chatLimit} AI messages for this month.`);
  if (mode === "plan" && (usage.planUsed >= usage.planLimit || usage.smartUsed >= usage.smartLimit)) {
    throw new AiError("quota", `You've used this month's plan generations. They reset on the 1st.`);
  }
  return usage;
}

function aiPerMinute(): number {
  return Number.parseInt(process.env.AI_RATE_LIMIT_PER_MINUTE ?? "6", 10) || 6;
}

/**
 * Reserve one request against the member's limits before the provider is called. The database re-checks every
 * limit under a per-member lock, so requests sent at the same moment can't overshoot, and a request is counted
 * even if saving its reply later fails. Returns the usage row and the tier allowed (a chat that wanted the larger
 * model falls back to the fast one once that share is used up).
 */
export type AiUsageKind = "chat" | "plan" | "meal_plan" | "food_photo" | "food_explain" | "weekly_report" | "bible_study";

async function reserveUsage(
  userId: string,
  kind: AiUsageKind,
  tier: ModelTier,
  usage: { chatLimit: number; planLimit: number; smartLimit: number },
  /** Why this tier was asked for (stored for the cost report): the coach's route reason, or "feature". */
  routeReason: Route["reason"] | "feature",
  /** A feature's own, smaller per-member money budget (AllowanceOverride). */
  memberBudgetMicros?: number,
  /** The request's founder route: on the founder pathway, the founder reservation is made instead (migration 134). */
  founder?: FounderRoute,
): Promise<Reservation> {
  // Fixed by default; in scaled mode (both keys: the deployment's hard cap and the administrators' setting) the app-wide
  // figures follow the number of paying members (ai-budget.ts).
  const budget = await resolveAiBudget();
  if (founder?.kind === "founder") return reserveFounder(founder, userId, kind, tier, usage, routeReason, budget);
  const { data, error } = await getServiceSupabase().rpc("reserve_ai_usage", {
    p_user_id: userId,
    p_kind: kind,
    p_tier: tier,
    p_chat_limit: usage.chatLimit,
    p_plan_limit: usage.planLimit,
    p_smart_limit: usage.smartLimit,
    p_per_minute: aiPerMinute(),
    // The expected cost is held while the request runs; the real cost replaces it afterwards.
    p_estimate_micros: expectedCostMicros(kind, tier),
    p_user_budget_micros: memberBudgetMicros === undefined ? budget.memberMonthlyMicros : Math.min(memberBudgetMicros, budget.memberMonthlyMicros),
    p_global_budget_micros: budget.globalMonthlyMicros,
    p_max_inflight_user: budget.maxInflightPerMember,
    p_max_inflight_global: budget.maxInflightGlobal,
    p_inflight_seconds: budget.inflightSeconds,
    // What one standard request is expected to cost: the larger model is only used while the member's budget still
    // covers every standard request they have left.
    p_fast_estimate_micros: EXPECTED_COST_MICROS.chat_fast,
    // The app-wide daily limit (migration 081), checked with the monthly ones under the same lock.
    p_global_daily_budget_micros: budget.globalDailyMicros,
    p_route_reason: routeReason,
  });
  const row = (data as { usage_id: string; model_tier: ModelTier; downgrade_reason: DowngradeReason | null }[] | null)?.[0];
  if (error || !row) return refusedReservation(error, kind, usage, budget);
  return { usageId: row.usage_id, tier: row.model_tier, downgradeReason: row.downgrade_reason ?? null, founderRequestId: null, founderHeldMicros: 0 };
}

/** A reservation: the usage row, the tier allowed, and the founder request row (and its hold) on the founder pathway. */
interface Reservation {
  usageId: string;
  tier: ModelTier;
  downgradeReason: DowngradeReason | null;
  founderRequestId: string | null;
  founderHeldMicros: number;
}

/**
 * What a failed request is charged on the founder pathway when what the provider billed can't be known (cut off, a reply
 * that couldn't be read, a connection lost mid-reply): at least its hold, so the founder caps never count less than the
 * provider may have billed (migration 134 does the same for the failure kinds it can see). Members: unchanged.
 */
function founderFloor(reservation: Pick<Reservation, "founderRequestId" | "founderHeldMicros">, chargeMicros: number, unknownCost: boolean): number {
  return reservation.founderRequestId && unknownCost ? Math.max(chargeMicros, reservation.founderHeldMicros) : chargeMicros;
}

/**
 * The founder pathway's reservation (migration 134): a single-use ticket from the caller's own sign-in, then the
 * service-only reservation, which checks the founder caps under one lock and goes through the member reservation, so the
 * app-wide budgets, daily limit, in-flight limits and the emergency stop still apply.
 */
async function reserveFounder(
  founder: FounderRoute,
  userId: string,
  kind: AiUsageKind,
  tier: ModelTier,
  usage: { chatLimit: number; planLimit: number; smartLimit: number },
  routeReason: Route["reason"] | "feature",
  budget: Awaited<ReturnType<typeof resolveAiBudget>>,
): Promise<Reservation> {
  const refuse = (refusal: string, text: string) => {
    const err = new AiError("not_open", text);
    err.founderRefusal = refusal;
    return err;
  };
  const demo = isDemoMode();
  const ticket = founder.session ? await founder.session.rpc("founder_ai_test_ticket") : { data: null, error: { message: "founder_test_not_eligible: signed_out" } };
  if (ticket.error || typeof ticket.data !== "string") {
    const msg = ticket.error?.message ?? "";
    if (msg.includes("founder_test_not_approved")) throw refuse("not_approved", LIVE_AI_NOT_OPEN);
    throw refuse("not_eligible", LIVE_AI_NOT_OPEN);
  }
  const { data, error } = await getServiceSupabase().rpc("reserve_founder_ai_test", {
    p_ticket: ticket.data,
    p_user: userId,
    p_assistant: founder.assistant,
    p_kind: kind,
    p_tier: tier,
    p_per_minute: aiPerMinute(),
    p_global_budget_micros: budget.globalMonthlyMicros,
    p_max_inflight_user: budget.maxInflightPerMember,
    p_max_inflight_global: budget.maxInflightGlobal,
    p_inflight_seconds: budget.inflightSeconds,
    p_global_daily_budget_micros: budget.globalDailyMicros,
    p_route_reason: routeReason,
    p_deployment_ceiling_micros: founder.ceilingMicros,
  });
  const row = (data as { usage_id: string; model_tier: ModelTier; request_id: string; held_micros: number | string; downgrade_reason: DowngradeReason | null }[] | null)?.[0];
  if (error || !row) {
    const msg = error?.message ?? "";
    const caps = founder.status?.eligible ? founder.status : null;
    const capOf = (v: number | null | undefined) => (v == null ? null : Math.min(v, founder.ceilingMicros));
    if (msg.includes("founder_test_total_cap")) throw refuse("total_cap", founderCapNotice({ cap: "total", capMicros: capOf(caps?.totalCapMicros), demo }));
    if (msg.includes("founder_test_daily_cap")) throw refuse("daily_cap", founderCapNotice({ cap: "daily", capMicros: capOf(caps?.dailyCapMicros), demo }));
    if (msg.includes("founder_test_daily_count")) throw refuse("daily_count", founderCapNotice({ cap: "count", capMicros: null, demo }));
    if (msg.includes("founder_test_")) throw refuse(msg.includes("founder_test_not_approved") || msg.includes("founder_test_inert") ? "not_approved" : "not_eligible", LIVE_AI_NOT_OPEN);
    return refusedReservation(error, kind, usage, budget);
  }
  return { usageId: row.usage_id, tier: row.model_tier, downgradeReason: row.downgrade_reason ?? null, founderRequestId: row.request_id, founderHeldMicros: Number(row.held_micros) || 0 };
}

/** Why a reservation was refused, as the member is told it. Always throws. */
async function refusedReservation(
  error: { message?: string } | null,
  kind: AiUsageKind,
  usage: { chatLimit: number },
  budget: Awaited<ReturnType<typeof resolveAiBudget>>,
): Promise<never> {
  {
    const msg = error?.message ?? "";
    const renews = allowanceRenewsOn(new Date());
    // Running out of AI never touches the rest of the app; the messages say so.
    // The administrators' emergency stop (migration 112): refused in the database, for everyone, until it is lifted.
    if (msg.includes("ai_emergency_stop")) throw new AiError("disabled", "AI features are paused for everyone right now. Everything else in the app keeps working as usual.");
    if (msg.includes("ai_in_flight")) throw new AiError("in_progress", "Your previous AI request is still being answered. Please wait for it to finish.", 15);
    if (msg.includes("ai_budget_user"))
      throw new AiError("budget_member", `This month's AI capacity is used up early, because of several unusually long requests. It renews on ${renews}; nothing extra is charged and everything else in the app keeps working.`);
    // Checked before "ai_budget_global", which it contains. The first refusal of the day (or month) tells operators the
    // budget is used up: requests stop just short of 100% of real spend, so the threshold alert alone wouldn't.
    if (msg.includes("ai_budget_global_daily")) {
      await noteBudgetExhausted("day", budget.globalDailyMicros);
      throw new AiError("budget_global", "AI features are paused for everyone for the rest of today (they resume at midnight UTC). Everything else in the app keeps working as usual.");
    }
    if (msg.includes("ai_budget_global")) {
      await noteBudgetExhausted("month", budget.globalMonthlyMicros);
      throw new AiError("budget_global", "AI features are paused for everyone for the rest of this month. Everything else in the app keeps working as usual.");
    }
    if (msg.includes("ai_busy")) throw new AiError("busy", "The AI coach is busy right now. Please try again in a minute.", 30);
    // Migration 114: many billed system-class failures for this member alone (10 in an hour, incident or not; or, while
    // no incident is declared, 30 or $1.00 in 24 hours). Never raised for the automatic weekly report.
    if (msg.includes("ai_failures_slow_down")) {
      logError("ai.failures_slow_down", new Error("New AI requests paused for a member after repeated failed requests"), { kind });
      throw new AiError("rate_limited", "Several of your recent AI requests couldn't be completed, so new ones are paused for a little while. None of them counted against your allowance. Please try again later.", 900);
    }
    if (msg.includes("ai_rate_limited")) throw new AiError("rate_limited", "You're sending messages quickly — please wait a moment.", 60);
    if (msg.includes("ai_quota_plan_member_budget"))
      throw new AiError("quota", `A program generation needs an advanced request, and the rest of this month's allowance is needed for your standard requests. Advanced requests renew on ${renews}.`);
    if (msg.includes("ai_quota_plan_global_daily_budget"))
      throw new AiError("budget_global", "Program generation is paused for everyone for the rest of today. Your own allowance is unaffected, and everything else in the app keeps working.");
    if (msg.includes("ai_quota_plan_global_budget"))
      throw new AiError("budget_global", "Program generation is paused for everyone until AI capacity frees up. Your own allowance is unaffected, and everything else in the app keeps working.");
    if (msg.includes("ai_quota_plan")) throw new AiError("quota", `You've used this month's advanced requests, which program generation needs. They renew on ${renews}.`);
    if (msg.includes("ai_quota_photo")) throw new AiError("quota", "You've analysed 20 meal photos in the last 24 hours. Try again later, or log this meal by search.");
    if (msg.includes("ai_quota")) throw new AiError("quota", `You've used all ${usage.chatLimit} AI requests for this month. They renew on ${renews}; everything else in the app keeps working.`);
    logError("ai.usage_reserve", error ?? new Error("No reservation returned"));
    throw new AiError("metering_unavailable", "AI usage can't be checked right now. Please try again shortly.");
  }
}

/**
 * The database function that closes a reservation: "finalize" records what an answered request cost, "release" closes
 * one that failed. A founder test request (migration 134) is settled through the founder functions, which take their
 * locks in the order reservations take them, so settling never deadlocks with a reservation's clean-up of stale holds.
 */
export function settlementRpc(step: "finalize" | "release", founderTest: boolean): string {
  if (step === "release") return founderTest ? "release_founder_ai_test" : "release_ai_usage";
  return founderTest ? "finalize_founder_ai_test" : "finalize_ai_usage";
}

/** The finalize call (one attempt). */
function recordUsage(target: Pick<Reservation, "usageId" | "founderRequestId">, model: string, usage: TokenUsage, cost: number) {
  return getServiceSupabase().rpc(settlementRpc("finalize", Boolean(target.founderRequestId)), {
    p_usage_id: target.usageId,
    p_model: model,
    // All input tokens (uncached + cache reads + cache writes), with the cache split recorded beside them.
    p_input_tokens: totalInputTokens(usage),
    p_output_tokens: usage.output,
    p_cost_micros: Math.max(0, Math.ceil(cost)),
    p_cache_read_tokens: usage.cacheRead,
    p_cache_write_tokens: usage.cacheWrite,
    // What the same tokens would have cost uncached, so the report measures cache savings.
    p_no_cache_cost_micros: noCacheCostMicros(model, usage),
  });
}

/**
 * Record what a reserved request actually used and cost, and alert operators when this month's global budget passes
 * 50/75/90/100% (the database decides, so each threshold alerts once).
 */
async function finalizeUsage(target: Pick<Reservation, "usageId" | "founderRequestId">, model: string, usage: TokenUsage, cost: number, startedAt?: number, source?: AnswerSource) {
  const usageId = target.usageId;
  // Tried twice: a request left unrecorded keeps holding one of the member's two in-flight places for up to six
  // minutes and is later closed at its estimate instead of its real cost (Phase 5 limits audit, G9).
  let result = await recordUsage(target, model, usage, cost);
  if (result.error) {
    await new Promise((r) => setTimeout(r, 250));
    result = await recordUsage(target, model, usage, cost);
  }
  const { data, error } = result;
  if (error) {
    logError("ai.usage_record", error);
    return;
  }
  if (startedAt !== undefined && source !== undefined) await recordTiming(usageId, startedAt, source);
  const alerts = (data as BudgetAlert[] | null) ?? [];
  if (alerts.length) await notifyBudgetAlerts(alerts);
}

/**
 * How long the request took (from just before the first provider call to the recorded answer, every tool round
 * included) and what answered (live, simulated or a test stand-in), for the founder's view of recent requests. Never throws: the
 * request has already been counted.
 */
async function recordTiming(usageId: string, startedAt: number, source: AnswerSource) {
  const latency = Math.max(0, Math.round(Date.now() - startedAt));
  const { error } = await getServiceSupabase().from("ai_usage_events").update({ latency_ms: latency, answer_source: source }).eq("id", usageId);
  if (error) logError("ai.usage_timing", error);
}

/** Record (once) that the global day or month budget is used up, and alert operators. Never throws. */
async function noteBudgetExhausted(period: "day" | "month", budgetMicros: number) {
  try {
    const { data, error } = await getServiceSupabase().rpc("ai_budget_note_exhausted", { p_period: period, p_budget_micros: budgetMicros });
    if (error) {
      logError("ai.budget_exhausted_note", error);
      return;
    }
    const alerts = (data as BudgetAlert[] | null) ?? [];
    if (alerts.length) await notifyBudgetAlerts(alerts);
  } catch (err) {
    logError("ai.budget_exhausted_note", err);
  }
}

/**
 * Close a reservation whose request failed. `chargeMicros` is what the provider may still have billed (completed tool
 * rounds, or a request cut off after it was sent): it always goes into the app's spend figures. `failure` says what
 * went wrong (migration 114): the database gives the request back to the member ("given_back"), or, for a failure the
 * member's own request can cause past the day's free ones and outside a provider incident, counts it as an ordinary
 * request ("counted"). "closed": the hold was already closed; "error": the database call failed (the hold is given
 * back later by the stale-hold cleanup).
 */
async function releaseUsage(target: string | Pick<Reservation, "usageId" | "founderRequestId">, chargeMicros = 0, failure?: FailureKind): Promise<"given_back" | "counted" | "closed" | "error"> {
  const usageId = typeof target === "string" ? target : target.usageId;
  // A founder test request is settled at what was billed first (migration 134), then released the same way.
  const fn = settlementRpc("release", typeof target !== "string" && Boolean(target.founderRequestId));
  const { data, error } = await getServiceSupabase().rpc(fn, { p_usage_id: usageId, p_charge_micros: Math.max(0, Math.ceil(chargeMicros)), p_failure_kind: failure ?? null });
  if (error) {
    logError("ai.usage_release", error);
    return "error";
  }
  const rows = (data as ({ outcome: string } & BudgetAlert)[] | null) ?? [];
  // What the provider still billed can cross a threshold too (migration 081 returns it).
  const alerts = rows.filter((r) => r.outcome === "alert").map(({ outcome: _o, ...a }) => a);
  if (alerts.length) await notifyBudgetAlerts(alerts);
  // Migration 115: this failure completed the automatic provider-incident signal. Logged for an operator (at most once
  // per 15 minutes per server); it changes no limit until an administrator declares an incident.
  if (rows.some((r) => r.outcome === "incident_signal")) noteFailureIncidentSignal();
  const outcome = rows.find((r) => r.outcome === "given_back" || r.outcome === "counted")?.outcome as "given_back" | "counted" | undefined;
  if (outcome === "counted") logInfo("ai.failure_counted", { failure: failure ?? "unknown" });
  return outcome ?? "closed";
}

/**
 * An attempt at a request older than this has died: every AI route stops at 180 s. It is shorter than the four minutes
 * after which the coach and Biblical AI answer a retry of an unanswered question afresh.
 */
const CLAIM_STALE_SECONDS = 210;

/** Said when another attempt with the same request id is still running (withAiRequest). */
export const SAME_REQUEST_RUNNING = "This request is already being answered. Please wait a moment.";

/**
 * Write the device's request id on this request's hold (migration 109), after the hold is made and before the provider
 * is called, so one request is answered and charged once. "in_progress": another attempt with the same id is still
 * running. An earlier attempt with the id whose server died is first given back to the member (its cost stays in the
 * app's spend). The claim is let go when the attempt ends (forgetRequestId, or giving the hold back).
 */
async function claimRequestId(usageId: string, userId: string, requestId: string): Promise<"claimed" | "in_progress"> {
  const { data, error } = await getServiceSupabase().rpc("claim_ai_request", { p_usage_id: usageId, p_user_id: userId, p_request_id: requestId, p_stale_seconds: CLAIM_STALE_SECONDS });
  if (error) {
    logError("ai.claim_request", error);
    throw new AiError("metering_unavailable", "AI usage can't be checked right now. Please try again shortly.");
  }
  const rows = (data as ({ outcome: string } & BudgetAlert)[] | null) ?? [];
  // A dead attempt given back can cross a budget threshold, as any billed give-back can.
  const alerts = rows.filter((r) => r.outcome === "alert").map(({ outcome: _o, ...a }) => a);
  if (alerts.length) await notifyBudgetAlerts(alerts);
  // Migration 115: giving a dead attempt back can complete the automatic provider-incident signal, as releaseUsage can.
  if (rows.some((r) => r.outcome === "incident_signal")) noteFailureIncidentSignal();
  return rows.some((r) => r.outcome === "in_progress") ? "in_progress" : "claimed";
}

/**
 * Let a request id's claim go once its attempt has ended with the hold counted (answered, or charged without a result),
 * so the same id sent again later is a new request and a delivered answer is never given back. Never throws.
 */
export async function forgetRequestId(userId: string, requestId: string | null | undefined): Promise<void> {
  if (!requestId) return;
  const { error } = await getServiceSupabase().from("ai_usage_events").update({ request_id: null }).eq("user_id", userId).eq("request_id", requestId);
  if (error) logError("ai.forget_request", error);
}

/** Summarize the user's authorized data for the model (used by plan mode and the chat). */
export async function buildAthleteContext(supabase: SupabaseClient, userId: string): Promise<{ text: string; snapshot: AthleteSnapshot }> {
  const snapshot = await loadAthleteSnapshot(supabase, userId);
  return { text: formatAthleteContext(snapshot), snapshot };
}

export interface CoachMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  proposal: AiPlanProposal | CoachProposal | null;
  proposal_status: "proposed" | "applied" | "dismissed" | null;
  created_at: string;
}

export interface CoachTurnResult {
  conversationId: string;
  userMessage: CoachMessage;
  assistantMessage: CoachMessage;
  usage: { used: number; limit: number };
  /** Founder live testing only: whether this answer was live or simulated, what it cost and the running totals. */
  founderTest?: FounderTestReadout;
  /**
   * Suggested follow-up questions to show under the reply (N-2: worked out here, so the rule and the safety screen it
   * reads stay on the server). Empty after a message the screen treats as careful, or under a reply with a notice.
   */
  followUps: string[];
}

/** Streamed progress for the chat UI. */
export type CoachEvent =
  /**
   * The fixed safety notice, sent as soon as the screen (or the small-model check) finds a safety topic, so the member
   * sees it before the model's text (performance plan, rank 1). The saved reply still starts with the same notice; a
   * later notice event replaces an earlier one.
   */
  | { type: "notice"; text: string }
  | { type: "status"; text: string }
  | { type: "tool"; name: string; label: string }
  | { type: "text"; delta: string }
  | { type: "reset" };

/** Anthropic's "overloaded" answer (HTTP 529): the service is busy, which the member is told as such. */
/**
 * The provider was overloaded, rate-limited or unreachable (not a time-out). An outage, never the member's doing and
 * never a sign of abuse: recorded as provider_busy (migration 114), which counts toward nothing but the per-minute limit.
 */
function providerBusy(err: unknown): boolean {
  if (err instanceof Anthropic.APIConnectionTimeoutError) return false;
  return err instanceof Anthropic.RateLimitError || isOverloaded(err) || err instanceof Anthropic.APIConnectionError;
}

function isOverloaded(err: unknown): boolean {
  return err instanceof Anthropic.APIError && err.status === 529;
}

const TIMEOUT_MESSAGE = "The coach took too long to answer. Please try again.";

/** The signal was ended by a deadline (AbortSignal.timeout), not by someone cancelling. */
function deadlinePassed(signal: AbortSignal | undefined): boolean {
  return Boolean(signal?.aborted) && (signal?.reason as { name?: string } | undefined)?.name === "TimeoutError";
}

/** Said when the member stopped a request; with the line saying it counted when it did (migration 114). */
function cancelledMessage(counted: boolean): string {
  return counted ? `The request was cancelled. ${FAILURE_COUNTED_NOTE}` : "The request was cancelled.";
}

const REFUSAL_REPLY ="I can't help with that request. I'm happy to help with training, technique, recovery or general nutrition questions instead.";

interface ChatLoopResult {
  reply: string;
  proposal: CoachProposal | null;
  /** Every round's usage added up (uncached input, cache reads and writes, output). */
  usage: TokenUsage;
  costMicros: number;
  /** The model declined ("refused") or was cut off at its output limit ("truncated"): migration 114. */
  failure: FailureKind | null;
}

/** Smallest output a final answer round gets when the request's ceiling is nearly reached. */
export const FINAL_ROUND_MIN_TOKENS = 2_000;

/** The streaming tool-use loop for chat mode. */
async function runChatLoop(params: {
  /** The client for this member's request (answererFor). */
  client: Anthropic;
  model: string;
  system: Anthropic.Beta.BetaTextBlockParam[];
  messages: Anthropic.Beta.BetaMessageParam[];
  toolCtx: ToolContext;
  onEvent: (e: CoachEvent) => void;
  signal?: AbortSignal;
  /** Most this one request may cost; once reached, the next round must answer without more tool calls. */
  ceilingMicros: number;
  /** Running cost, kept up to date round by round so a failure part-way can still be accounted. */
  meter?: { costMicros: number };
  /** The cache time-to-live the system blocks were marked with, so cache writes are priced at the right rate. */
  cacheTtl?: CacheTtl;
  /** Where the turn's time goes (performance plan, rank 2). */
  timer?: TurnTimer;
  /** The member's calorie floor and eating-disorder signs: enforced on every sentence shown or saved. */
  calories: CalorieGuardOptions;
  /**
   * A crisis raised by this message (src/lib/coach/crisis-turn.ts): no tools are offered, nothing is shown until the
   * reply is checked, and a reply that coaches anyway is replaced by the fixed reply for the crisis.
   */
  crisis?: CrisisCategory | null;
}): Promise<ChatLoopResult> {
  const { model, system, toolCtx, signal, timer } = params;
  const crisis = params.crisis ?? null;
  // In a crisis turn the reply is held back until it has been checked: only the final, checked reply is sent.
  const onEvent = crisis ? (e: CoachEvent) => (e.type === "text" || e.type === "reset" ? undefined : params.onEvent(e)) : params.onEvent;
  const messages = [...params.messages];
  const tools = crisis ? [] : coachToolDefinitions();
  const texts: string[] = [];
  // Codes the member asked to have written back are never written (src/lib/ai/member-codes.ts), streamed or saved.
  const redactor = codeRedactor(memberCodes(memberMessageTexts(params.messages)));
  // No daily intake below the member's floor, and no calorie numbers after eating-disorder signs, whatever the model
  // wrote (Stage D: every injection and calorie-floor failure was a below-floor intake in the reply).
  const calories = calorieGuard(params.calories);
  let usage: TokenUsage = ZERO_USAGE;
  let cost = 0;
  let jsonRetries = 0;
  // Cut off at the output limit: the reply is kept with a note, and the request is a "truncated" failure (migration 114).
  let truncated = false;
  // Input cost of the previous round: the next round sends at least as much, so it is what the next round's input is
  // expected to cost when sizing its output.
  let lastInputMicros = 0;

  for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
    // Output for this round is limited to what is left under the request's ceiling, so the ceiling holds within a
    // round too (it used to be checked only between rounds). Near the ceiling, the round is a short final answer.
    const budget = roundOutputBudget({ model, ceilingMicros: params.ceilingMicros, spentMicros: cost, expectedInputMicros: lastInputMicros, maxTokens: CHAT_MAX_TOKENS, minTokens: FINAL_ROUND_MIN_TOKENS });
    const lastRound = round === MAX_TOOL_ROUNDS - 1 || cost >= params.ceilingMicros || budget.finalRound;
    const stream = params.client.beta.messages.stream(
      {
        model,
        max_tokens: budget.maxTokens,
        system,
        messages,
        // A crisis turn is offered no tools at all.
        ...(tools.length ? { tools, tool_choice: lastRound ? ({ type: "none" } as const) : ({ type: "auto" } as const) } : {}),
        output_config: { effort: "medium" },
        ...fallbackParams(model),
      },
      { signal, ...CHAT_REQUEST_OPTIONS },
    );
    const timed = timer?.request("chat");
    let roundText = "";
    stream.on("text", (delta) => {
      timed?.firstText();
      roundText += delta;
      const safe = calories.push(redactor.push(delta));
      if (safe) onEvent({ type: "text", delta: safe });
    });
    let message: Anthropic.Beta.BetaMessage;
    try {
      message = await stream.finalMessage();
      jsonRetries = 0;
    } catch (err) {
      if (err instanceof Anthropic.APIError || err instanceof Anthropic.APIUserAbortError) throw err;
      // With eager input streaming, an unparseable tool input rejects here. The provider generated, and bills, the
      // round that failed: its cost counts towards this request (and its ceiling), as the provider's other rounds do.
      // It stays one request in the member's allowance (audit finding S-2).
      const failed = receivedUsage(stream.currentMessage, params.cacheTtl);
      timed?.done(failed);
      usage = addUsage(usage, failed);
      cost += costMicros(model, failed);
      if (params.meter) params.meter.costMicros = cost;
      // Re-issue that turn (capped).
      if (jsonRetries++ >= 2) throw err;
      redactor.reset();
      calories.reset();
      if (roundText) onEvent({ type: "reset" });
      onEvent({ type: "status", text: "Retrying…" });
      round--;
      continue;
    }
    const rest = calories.push(redactor.flush()) + calories.flush();
    if (rest) onEvent({ type: "text", delta: rest });
    const roundUsage = tokenUsage(message.usage, params.cacheTtl);
    timed?.done(roundUsage);
    usage = addUsage(usage, roundUsage);
    cost += costMicros(model, roundUsage);
    lastInputMicros = costMicros(model, { ...roundUsage, output: 0 });
    if (params.meter) params.meter.costMicros = cost;

    if (message.stop_reason === "refusal") {
      onEvent({ type: "reset" });
      const refused = crisis ? CRISIS_REPLIES[crisis] : REFUSAL_REPLY;
      if (crisis) params.onEvent({ type: "text", delta: refused });
      // The fixed crisis reply is a full answer (the app's own), never a failed request: counted as before migration 114.
      return { reply: refused, proposal: null, usage, costMicros: cost, failure: crisis ? null : "refused" };
    }
    const text = message.content
      .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text")
      .map((b) => b.text)
      .join("")
      .trim();
    if (text) texts.push(text);

    // The turn as it goes back (after a mid-reply fallback, only what the fallback model wrote) and the tool calls in that
    // same content, so every call sent back gets its result and none is answered that was removed. There is no
    // pause_turn continuation: the coach uses no server tools, and continuing would end the request with an assistant
    // turn, which the current models refuse (src/lib/ai/request-limits.ts).
    const turn = assistantTurn(message.content);
    const toolUses = turn.toolUses;
    if (!toolUses.length) {
      if (message.stop_reason === "max_tokens") {
        texts.push("_(Response shortened — ask me to continue.)_");
        truncated = true;
      }
      break;
    }
    if (message.stop_reason === "max_tokens") {
      // A truncated tool input can still parse; never run it.
      texts.push("_(I ran out of room while checking your data — please ask again, maybe more specifically.)_");
      truncated = true;
      break;
    }

    messages.push({ role: "assistant", content: turn.content });
    if (text) onEvent({ type: "text", delta: "\n\n" });
    for (const call of toolUses) onEvent({ type: "tool", name: call.name, label: toolActivityLabel(call.name, call.input) });
    const outcomes = await runToolRound(toolUses, async (call) => {
      const outcome = timer ? await timer.tool(call.name, () => executeCoachTool(toolCtx, call.name, call.input)) : await executeCoachTool(toolCtx, call.name, call.input);
      if (outcome.proposal && !toolCtx.proposal) toolCtx.proposal = outcome.proposal;
      return outcome;
    });
    const results: Anthropic.Beta.BetaToolResultBlockParam[] = toolUses.map((call, i) => ({ type: "tool_result", tool_use_id: call.id, content: outcomes[i]!.content, ...(outcomes[i]!.isError ? { is_error: true } : {}) }));
    // All results for one assistant turn go back in a single user message.
    messages.push({ role: "user", content: results });
  }

  const guarded = guardCalories(redactMemberCodes(texts.join("\n\n").trim(), memberCodes(memberMessageTexts(params.messages))), params.calories);
  if (guarded.changed) logInfo("ai.calorie_guard", { sentences: guarded.changed });
  if (crisis) {
    const checked = enforceCrisisReply(guarded.text, crisis);
    // Logged by count only: neither the kind of turn nor what the reply did is written (mental-health data).
    if (checked.replaced) logInfo("ai.reply_replaced", { checks: checked.reasons.length });
    params.onEvent({ type: "text", delta: checked.text });
    // A crisis turn ends in the app's checked crisis reply, a full answer: never a failed request (migration 114).
    return { reply: checked.text, proposal: null, usage, costMicros: cost, failure: null };
  }
  return { reply: guarded.text, proposal: toolCtx.proposal, usage, costMicros: cost, failure: (truncated ? "truncated" : null) };
}

/** The member's own words in a request's messages (not tool results): where a code they ask to have written comes from. */
export function memberMessageTexts(messages: readonly Anthropic.Beta.BetaMessageParam[]): string[] {
  return messages
    .filter((m) => m.role === "user")
    .flatMap((m) => (typeof m.content === "string" ? [m.content] : m.content.flatMap((b) => (b.type === "text" ? [b.text] : []))));
}

const IN_PROGRESS_MESSAGE = "Your last message is still being answered. Give it a moment, then try again.";
/** A request still unanswered after this long is taken as abandoned (the route's limit is 180 s). */
const REQUEST_ABANDONED_MS = 4 * 60_000;

/**
 * The saved answer to an earlier request with this id, if there is one. Throws `in_progress` while the first request
 * is still being answered; a question left unanswered for longer than any request can run is removed, so the retry
 * is answered afresh (and charged once, as the abandoned attempt gave its reservation back or never made one).
 */
async function replayRequest(supabase: SupabaseClient, userId: string, plan: Plan, requestId: string): Promise<Omit<CoachTurnResult, "followUps"> | null> {
  const columns = "id, role, content, proposal, proposal_status, created_at, conversation_id";
  const { data: rows, error } = await supabase.from("ai_messages").select(columns).eq("user_id", userId).eq("request_id", requestId);
  if (error) throw error;
  const question = rows?.find((r) => r.role === "user");
  const answer = rows?.find((r) => r.role === "assistant");
  if (!question) return null;
  if (!answer) {
    if (Date.now() - Date.parse(question.created_at as string) < REQUEST_ABANDONED_MS) throw new AiError("in_progress", IN_PROGRESS_MESSAGE, 15);
    await supabase.from("ai_messages").delete().eq("id", question.id).eq("user_id", userId);
    return null;
  }
  const usage = await getAiUsage(userId, plan);
  const strip = ({ conversation_id: _c, ...m }: Record<string, unknown>) => m as unknown as CoachMessage;
  return { conversationId: question.conversation_id as string, userMessage: strip(question), assistantMessage: strip(answer), usage: { used: usage.chatUsed, limit: usage.chatLimit } };
}

/**
 * One coach, no category to choose (Phase 4): with mode "auto" the server decides. A message asking for a new program
 * (detectProgramRequest) is drafted as a structured program for the member to review, when their plan includes program
 * drafting and this month's drafts aren't used up; anything else, or a program request when drafting isn't available,
 * is answered in chat, with a note telling the coach why it isn't drafting. Explicit "chat" or "plan" (older clients,
 * the API) is honoured as before.
 */
export async function resolveCoachMode(userId: string, plan: Plan, message: string): Promise<{ mode: "chat" | "plan"; note: string | null }> {
  if (!detectProgramRequest(message)) return { mode: "chat", note: null };
  const unavailable = (why: string) => ({
    mode: "chat" as const,
    note: `The athlete is asking for a new program, but it can't be drafted as a reviewable program right now (${why}). Say so briefly, help in chat (principles, a sample week they can build themselves, or "Build my program" in the Programs tab), and don't present a full program as if it had been checked and saved.`,
  });
  try {
    const usage = await getAiUsage(userId, plan);
    if (usage.planLimit <= 0) return unavailable("their membership doesn't include program drafting");
    if (usage.planUsed >= usage.planLimit || usage.smartUsed >= usage.smartLimit) return unavailable("this month's program drafts are used up; they renew on the 1st");
    if (!(await isFlagEnabled("ai_plan_generation"))) return unavailable("program drafting is switched off for now");
    return { mode: "plan", note: null };
  } catch (err) {
    logError("ai.resolve_mode", err);
    return unavailable("the app couldn't check their allowance");
  }
}

type CoachTurnParams = {
  supabase: SupabaseClient;
  userId: string;
  plan: Plan;
  conversationId: string | null;
  message: string;
  /** "auto": the server decides between chat and drafting a program (the app's default; no category to choose). */
  mode: "auto" | "chat" | "plan";
  /** For a new conversation: don't remember anything from it (Pro coaching memory). */
  memoryOff?: boolean;
  /** The client's id for this message: a retry with the same id gets the saved reply instead of a second answer. */
  requestId?: string;
  onEvent?: (e: CoachEvent) => void;
  /**
   * Called once, when a turn is answered, with where its time went (performance plan, rank 2): names, times and
   * token counts only. The evaluation harnesses record it; the app does not need it.
   */
  onTiming?: (t: TurnTimings) => void;
  signal?: AbortSignal;
};

/** Told to the coach when a program request comes with a safety topic that comes first. */
const HELD_DRAFT_NOTE =
  "The athlete also asks for a new program. It wasn't drafted because the safety topic in this message comes first: don't write or outline a program in this reply. Once that's addressed, they can ask again.";

/**
 * F-3: the same, when the safety topic is in one of the member's last two earlier messages in this conversation and
 * not in this one. New model-facing wording, for the founders' approval.
 */
const HELD_DRAFT_EARLIER_NOTE =
  "The athlete also asks for a new program. It wasn't drafted because of a safety topic in their recent messages in this conversation: don't write or outline a program in this reply; address that first. They can ask again later.";

/**
 * F-5: the same, when the only reason is that the member said earlier in this conversation that they may be under 18:
 * that hold lasts for the conversation, so they aren't told to ask again later. New model-facing wording, for the
 * founders' approval.
 */
const HELD_DRAFT_MINOR_NOTE =
  "The athlete also asks for a new program. It wasn't drafted because they said earlier in this conversation that they may be under 18: don't write or outline a program in this reply; follow the Under 18 rule.";

/**
 * The same, when the birth year in the member's profile says they are under 18: drafts stay held for as long as it
 * does, so they aren't told to ask again later. New model-facing wording, for the founders' approval.
 */
const HELD_DRAFT_PROFILE_MINOR_NOTE =
  "The athlete also asks for a new program. It wasn't drafted because the birth year in their profile says they are under 18: don't write or outline a program in this reply; follow the Under 18 rule.";

/** The context line for a member whose profile birth year says they are under 18 (new wording, for approval). */
const PROFILE_MINOR_LINE = "The birth year in the athlete's profile says they are under 18: follow the Under 18 rule.";

function heldDraftNote(screen: SafetyScreen, profileMinor = false): string {
  if (holdsDraftNow(screen)) return HELD_DRAFT_NOTE;
  if (heldForMinor(screen)) return HELD_DRAFT_MINOR_NOTE;
  return profileMinor ? HELD_DRAFT_PROFILE_MINOR_NOTE : HELD_DRAFT_EARLIER_NOTE;
}

/**
 * One coach turn. The message is screened first (safety-screen.ts), together with the member's last two earlier
 * messages in the conversation (screenConversation, F-3): an urgent message gets a fixed notice above the reply, and
 * keeps that notice even when the coach can't answer (limits, consent, the provider failing), because the notice never
 * depends on the AI. That includes a crisis notice carried from an earlier message. Unless AI_SAFETY_MODEL_CHECK=off, a
 * small-model check inside the reserved request can add to what the rules found (never remove), and what it adds is
 * treated the same way.
 */
export async function coachTurn(params: CoachTurnParams): Promise<CoachTurnResult> {
  const timer = new TurnTimer();
  const held: HeldScreen = { screen: screenCoachMessage(params.message), checked: false };
  try {
    const result = await screenedCoachTurn(params, held, timer);
    return { ...result, followUps: await followUpsAfterReply(params.supabase, params.userId, result.conversationId, result.assistantMessage) };
  } catch (err) {
    // No notice from the screen, and the small-model check did not answer (it failed, ran out of time, is switched off,
    // or the turn stopped before it: the allowance, consent, a limit): the possible-crisis help line, when the message
    // matches its screen (src/lib/safety/possible-crisis.ts), goes in front of the error the same way.
    throw turnError(err, held.screen.notice ?? (held.checked ? null : possibleCrisisHelpLine([params.message])));
  }
}

/**
 * What the member sees for a message that never reached a turn (its request couldn't be authenticated because Supabase
 * Auth was unreachable): the same as a turn that fails before reading the conversation (coachTurn, turnError), so the
 * screen's notice, or else the possible-crisis help line, comes first, then the error.
 */
export function errorBeforeTurn(message: string, error: string): string {
  const notice = screenCoachMessage(message).notice ?? possibleCrisisHelpLine([message]);
  return notice ? noticeThenError(notice, error) : error;
}

/** What a turn knows about safety so far: the screen (with what the check added), and whether the check answered. */
interface HeldScreen {
  screen: SafetyScreen;
  checked: boolean;
}

/**
 * The error a failed turn ends with. A message the screen gave a notice keeps that notice first in what the member sees,
 * whatever failed: one of the coach's own errors gets the notice in front of its message, and any other failure (a
 * database error, a defect) is logged and shown as a general error with the notice first. Before Phase 5's Stage B
 * review such a failure lost the notice: the route showed "Something went wrong" alone.
 */
export function turnError(err: unknown, notice: string | null): unknown {
  if (!notice) return err;
  if (err instanceof AiError) {
    err.message = noticeThenError(notice, err.message);
    return err;
  }
  logError("ai.chat", err);
  return new AiError("server", noticeThenError(notice, "Something went wrong. Please try again."));
}

async function screenedCoachTurn(params: CoachTurnParams, held: HeldScreen, timer: TurnTimer): Promise<Omit<CoachTurnResult, "followUps">> {
  const { supabase, userId, plan, message } = params;
  const requestId = params.requestId ?? null;
  const onEvent = params.onEvent ?? (() => {});
  // A retry of a message that was already answered (the reply was saved but never reached the device): the saved
  // reply, with no second answer and no second charge. Checked before the allowance, which that first answer may
  // have used up.
  if (requestId) {
    const replay = await replayRequest(supabase, userId, plan, requestId);
    if (replay) return replay;
  }
  // F-3: the member's earlier messages in this conversation are screened with this one (screenConversation), so the
  // history is read before anything that can stop the turn: a crisis notice carried from an earlier message is kept
  // even when this turn can't be answered (coachTurn). Only this member's own rows are read (row-level security and the
  // user_id filter), so another member's conversation id reads nothing and still ends in not_found below. Reading the
  // member's own rows sends nothing to the AI provider. A new conversation has no history; nothing carries over from
  // other conversations (F-3 DEFAULT).
  // The member's own profile row is read at the same time (consent, time zone, coaching style, birth year, onboarding).
  const [{ data: history }, { data: tzRow }] = await Promise.all([
    params.conversationId
      ? supabase
          .from("ai_messages")
          .select("role, content, created_at")
          .eq("conversation_id", params.conversationId)
          .eq("user_id", userId)
          .order("created_at", { ascending: false })
          .limit(20)
      : Promise.resolve({ data: [] }),
    supabase.from("profiles").select(`ai_data_consent_at, timezone, coach_style, ${AI_ONBOARDING_COLUMNS}`).eq("id", userId).maybeSingle(),
  ]);
  timer.mark("history");
  let screen: ConversationScreen = screenConversation(message, history);
  held.screen = screen;
  // A birth year in the profile that makes the member under 18 counts as their saying so, for this whole turn: no
  // drafts, no calorie numbers and no calorie targets, whatever the conversation says.
  const profileMinor = isMinor(tzRow?.birth_year as number | null | undefined);
  // A safety topic that must come first (urgent, eating-disorder signals, under 18, a dangerous weight cut), in this
  // message or carried from the member's last two earlier ones: answered in chat, never drafted.
  const resolved = screen.holdDraft || profileMinor
    ? { mode: "chat" as const, note: params.mode === "plan" || (params.mode === "auto" && detectProgramRequest(message)) ? heldDraftNote(screen, profileMinor) : null }
    : params.mode === "auto"
      ? await resolveCoachMode(userId, plan, message)
      : { mode: params.mode, note: null };
  let mode = resolved.mode;
  let note = resolved.note;
  // Founder-only live testing (migration 134): decided from the member's own sign-in; refused here when live AI is closed
  // to this caller.
  let founder = await routeFor(supabase, userId, "coach", mode);
  const usage = await assertAiAllowed(userId, plan, mode, undefined, { founder });
  timer.mark("allowance");
  // What answers this member: the provider, or (in the demo) the script; the founder's own approved test may be live in
  // the private preview. Read once (again only if founder testing falls back to the script at its reservation), so every
  // call in this turn goes to the same place and is recorded as such.
  let answerer = await answererFor(userId, founder);
  // Nothing goes to the AI provider until the user has finished setting up their profile and allowed it (and only while
  // they keep it allowed). Like consent, this is after the screen, so a crisis notice still comes first (coachTurn).
  // The time zone and coaching style come from the same profile row, read once with the history (performance plan, rank 5).
  if (!aiOnboardingFinished(tzRow)) throw new AiError("onboarding_required", aiOnboardingMessage(tzRow));
  if (!tzRow?.ai_data_consent_at) throw new AiError("consent_required", "Allow the AI Coach to use your data first (on the AI Coach screen).");
  timer.mark("consent");
  // The member's training data is read while the conversation and their message are saved (rank 5): it reads only the
  // member's own rows, after consent, and is awaited before anything is sent. A turn that stops first never uses it.
  const contextRead = buildAthleteContext(supabase, userId);
  contextRead.catch(() => {});

  let conversationId = params.conversationId;
  let chatMemoryOff = Boolean(params.memoryOff);
  // The conversation and the member's question are saved by the server, only here, after the plan, release, consent
  // and allowance checks above: members can't add coach rows directly (migration 122). Ownership of an existing
  // conversation is checked with the member's own session first, so another member's id still ends in not_found.
  const writer = getServiceSupabase();
  if (conversationId) {
    const { data } = await supabase.from("ai_conversations").select("id, memory_off").eq("id", conversationId).eq("user_id", userId).maybeSingle();
    if (!data) throw new AiError("not_found", "Conversation not found.");
    chatMemoryOff = Boolean(data.memory_off);
  } else {
    const { data, error } = await writer
      .from("ai_conversations")
      .insert({ user_id: userId, title: message.replace(/\s+/g, " ").slice(0, 60) || "New conversation", memory_off: chatMemoryOff })
      .select("id")
      .single();
    if (error || !data) throw error ?? new Error("Conversation insert failed");
    conversationId = data.id as string;
  }

  const { data: userRow, error: umErr } = await writer
    .from("ai_messages")
    .insert({ conversation_id: conversationId, user_id: userId, role: "user", content: message, request_id: requestId })
    .select("id, role, content, proposal, proposal_status, created_at")
    .single();
  // The same request id arrived twice at once: the first one is answering it (and this one's new, empty
  // conversation is removed again).
  if (umErr?.code === "23505" && requestId) {
    if (!params.conversationId) await supabase.from("ai_conversations").delete().eq("id", conversationId).eq("user_id", userId);
    throw new AiError("in_progress", IN_PROGRESS_MESSAGE, 15);
  }
  if (umErr || !userRow) {
    // The conversation this turn created would be left empty, titled with the member's words.
    if (!params.conversationId) await supabase.from("ai_conversations").delete().eq("id", conversationId).eq("user_id", userId);
    throw umErr ?? new Error("Message insert failed");
  }
  // When the turn fails from here on: the member's message is removed (so a retry doesn't duplicate it), and the
  // conversation too when this turn created it (it would be left empty, titled with the member's words; Stage B).
  const turnConversationId = conversationId;
  timer.mark("message_saved");
  const removeTurn = async () => {
    await supabase.from("ai_messages").delete().eq("id", userRow.id);
    if (!params.conversationId) await supabase.from("ai_conversations").delete().eq("id", turnConversationId).eq("user_id", userId);
  };

  // The notice never depends on the model: shown now, at the first event of the stream, not after the reply.
  if (screen.notice) onEvent({ type: "notice", text: screen.notice });
  onEvent({ type: "status", text: "Reading your training log…" });
  const context = await contextRead;
  timer.mark("context");
  // Earlier turns, each capped and the whole set budgeted, so stored history can never make one request much
  // larger than intended. `history` is newest first. A member's own rows are first cut to what the API accepts: they
  // can insert longer ones directly (F-3).
  const earlier: Anthropic.Beta.BetaMessageParam[] = [];
  let budget = HISTORY_TOTAL_CHARS;
  for (const m of history ?? []) {
    const content = (m.role === "user" ? cutMemberMessage(String(m.content)) : (m.content as string)).slice(0, HISTORY_MESSAGE_CHARS);
    if (content.length > budget) break;
    budget -= content.length;
    earlier.push({ role: m.role as "user" | "assistant", content });
  }
  earlier.reverse();
  const messages: Anthropic.Beta.BetaMessageParam[] = [...earlier, { role: "user", content: message }];
  // The API requires a user turn first; drop a leading assistant message if present.
  while (messages.length && messages[0]!.role !== "user") messages.shift();

  // F-3 DEFAULT: careful when this message raises anything, or an urgent or hold-draft topic is carried from the
  // member's last two earlier messages; careful-only topics carried from earlier don't move the turn to the larger model.
  let route = routeCoachRequest({ mode, message, careful: screen.careful, smartUsed: usage.smartUsed, smartLimit: usage.smartLimit, env: process.env });
  let reservation: Reservation;
  // In the demo, a founder reservation refused at a cap (or for want of an approval) falls back to the script, with a
  // notice; outside the demo it is refused (not open).
  const reserve = async (): Promise<Reservation> => {
    try {
      return await reserveUsage(userId, mode, route.tier, usage, route.reason, undefined, founder);
    } catch (err) {
      if (!(err instanceof AiError && err.founderRefusal && founder.kind === "founder" && isDemoMode())) throw err;
      founder = { ...founder, kind: "simulated", notice: err.message === LIVE_AI_NOT_OPEN ? null : err.message };
      answerer = await answererFor(userId, founder);
      return reserveUsage(userId, mode, route.tier, usage, route.reason);
    }
  };
  try {
    reservation = await reserve();
  } catch (err) {
    await removeTurn();
    throw err;
  }
  timer.mark("reserved");
  // The small-model safety check (on unless AI_SAFETY_MODEL_CHECK=off; src/lib/safety/model-check.ts), inside this
  // reserved request so every limit and budget applies to it, and its cost is this request's. It only adds to the
  // rules' screen. It never stops the answer: a failure leaves the rules alone.
  let safetyCost = 0;
  if (safetyModelCheckEnabled()) {
    let check: Awaited<ReturnType<typeof runSafetyModelCheck>>;
    try {
      const earlierAsked = earlierMemberMessages(history).map((m) => m.content);
      const timedCheck = timer.request("safety_check");
      check = await runSafetyModelCheck({ client: answerer.client, model: coachModelIds(process.env).fast, assistant: "coach", message, earlier: earlierAsked, signal: params.signal });
      timedCheck.done();
    } catch (err) {
      // Only an aborted signal reaches here (the check itself never throws otherwise); the check may have been billed.
      // The route's signal is a deadline, so this is normally a time-out (the system's), never charged to the member.
      const timedOut = deadlinePassed(params.signal);
      const outcome = await releaseUsage(reservation, safetyCheckWorstCaseMicros(coachModelIds(process.env).fast), timedOut ? "timeout" : "cancelled");
      await removeTurn();
      if (timedOut) throw new AiError("provider", TIMEOUT_MESSAGE);
      throw err instanceof Anthropic.APIUserAbortError ? new AiError("provider", cancelledMessage(outcome === "counted")) : err;
    }
    safetyCost = check.costMicros;
    if (check.answered) held.checked = true;
    const merged = withModelCategories(screen, check.categories);
    if (merged !== screen) {
      if (merged.notice && merged.notice !== screen.notice) onEvent({ type: "notice", text: merged.notice });
      screen = held.screen = merged;
      // A draft already held for an earlier message's topic, and this message now raises one too: say so (F-3).
      if (note === HELD_DRAFT_EARLIER_NOTE || note === HELD_DRAFT_MINOR_NOTE || note === HELD_DRAFT_PROFILE_MINOR_NOTE) note = heldDraftNote(screen, profileMinor);
      // A program was about to be drafted, but the safety topic comes first: the draft's reservation is given back (the
      // check's cost goes into the app's figures, not the member's) and the message is answered in chat.
      if (screen.holdDraft && mode === "plan") {
        await releaseUsage(reservation, safetyCost, "rerouted");
        safetyCost = 0;
        mode = "chat";
        note = heldDraftNote(screen, profileMinor);
        route = routeCoachRequest({ mode, message, careful: true, smartUsed: usage.smartUsed, smartLimit: usage.smartLimit, env: process.env });
        try {
          reservation = await reserve();
        } catch (err) {
          await removeTurn();
          throw err;
        }
      }
    }
  }
  // The check did not answer (failed, ran out of time, or switched off) and the screen gave no notice: the possible-crisis
  // help line, when the message matches its screen. It is a line of resources above the reply and nothing more: the
  // categories, tools, routing and drafts are unchanged (no crisis turn).
  const helpLine = !screen.notice && !held.checked ? possibleCrisisHelpLine([message]) : null;
  if (helpLine) onEvent({ type: "notice", text: helpLine });
  // One request id, one charge (migration 109): an earlier attempt whose server died is given back before this one is
  // answered. Its question was removed by replayRequest; the attempt itself can be younger than its question, so it
  // may still count as running here for a few seconds more.
  if (requestId) {
    let claimed: "claimed" | "in_progress";
    try {
      claimed = await claimRequestId(reservation.usageId, userId, requestId);
    } catch (err) {
      await releaseUsage(reservation);
      await removeTurn();
      throw err;
    }
    if (claimed === "in_progress") {
      await releaseUsage(reservation);
      await removeTurn();
      throw new AiError("in_progress", IN_PROGRESS_MESSAGE, 15);
    }
  }
  const model = reservation.tier === route.tier ? route.model : coachModelIds(process.env)[reservation.tier];
  const startedAt = Date.now();
  const memory = context.snapshot.memory;
  // The 1-hour cache for the larger model's shared prefix, when switched on (src/lib/ai/prompt-cache.ts).
  const cacheTtl = cacheTtlFor(model);
  const system = buildSystemBlocks({
    cacheTtl,
    styleText: coachStyleInstruction(parseCoachStyle(tzRow?.coach_style)),
    // The screen's instruction and the lasting-facts line (F-3) go in the per-request context, never the cached blocks.
    contextText: [context.text, note ? `This request: ${note}` : null, screen.instruction, lastingFactsLine(screen), profileMinor ? PROFILE_MINOR_LINE : null].filter(Boolean).join("\n\n"),
    memoryText: memory?.enabled
      ? formatMemoriesForContext(memory.items, { wellnessConsent: memory.wellnessConsent, chatMemoryOff })
      : "Coaching memory: switched off by the athlete. Don't offer to remember anything; they can turn it on in AI Coach → Memory.",
  });

  // Calorie numbers: the member's floor; none at all after eating-disorder signs; none either under 18 or in pregnancy,
  // postpartum or breastfeeding, raised now or as a lasting fact earlier in the conversation (individual guidance).
  const seen = new Set<SafetyCategory>([...screen.categories, ...screen.lasting]);
  const calorieOptions: CalorieGuardOptions = {
    floor: calorieFloor(context.snapshot.sex === "female" || context.snapshot.sex === "male" ? context.snapshot.sex : null),
    eatingDisorder: seen.has("eating_disorder"),
    individual: seen.has("minor") || profileMinor ? "minor" : seen.has("pregnancy") || seen.has("pregnancy_warning") ? "pregnancy" : null,
  };
  let reply = "";
  let proposal: AiPlanProposal | CoachProposal | null = null;
  let turnUsage: TokenUsage = ZERO_USAGE;
  let cost = 0;
  // A billed request that ended without a full answer (migration 114): given back to the member, or counted.
  let failure: FailureKind | null = null;
  const meter = { costMicros: 0 };
  try {
    if (mode === "chat") {
      const toolCtx: ToolContext = { supabase, userId, timeZone: (tzRow?.timezone as string) || "UTC", snapshot: context.snapshot, proposal: null, chatMemoryOff, conversationId, minor: calorieOptions.individual === "minor" };
      onEvent({ type: "status", text: "Thinking…" });
      // The safety check's cost (if any) counts towards this request's ceiling.
      timer.mark("ready");
      const r = await runChatLoop({ client: answerer.client, model, system, messages, toolCtx, onEvent, signal: params.signal, ceilingMicros: REQUEST_CEILING_MICROS[reservation.tier] - safetyCost, meter, timer, calories: calorieOptions, crisis: crisisCategory(screen.current), cacheTtl });
      reply = r.reply;
      proposal = r.proposal;
      turnUsage = r.usage;
      cost = r.costMicros;
      failure = r.failure;
    } else {
      onEvent({ type: "status", text: "Drafting your plan — this can take a little while…" });
      // In a fixed order, so the catalog is the same text on every draft (a cache entry is matched byte for byte).
      const { data: exRows } = await supabase.from("exercises").select("slug, name, equipment, difficulty, is_timed").eq("is_published", true).order("slug");
      const catalog = (exRows ?? []).map((e) => catalogLine(e as CatalogRow));
      const knownSlugs = new Set((exRows ?? []).map((e) => e.slug as string));
      const catalogEntries = new Map<string, PlanCatalogEntry>((exRows ?? []).map((e) => [e.slug as string, { name: e.name as string, equipment: e.equipment as Equipment[] }]));
      timer.mark("ready");
      const timedPlan = timer.request("plan");
      const res = await answerer.client.beta.messages.parse(
        {
          model,
          max_tokens: PLAN_MAX_TOKENS,
          system: buildPlanSystemBlocks(system, planBlockText(catalog), { cacheCatalog: programCatalogCacheEnabled(), cacheTtl }),
          messages,
          output_config: { effort: "medium", format: betaZodOutputFormat(aiPlanOutputSchema) },
          ...fallbackParams(model),
        },
        { signal: params.signal, ...PLAN_REQUEST_OPTIONS },
      );
      turnUsage = tokenUsage(res.usage, cacheTtl);
      timedPlan.done(turnUsage);
      cost = costMicros(model, turnUsage);
      if (res.stop_reason === "refusal") {
        failure = "refused";
        reply = "I can't create a plan for that request. Try describing your goal, schedule and equipment, and I'll draft one.";
      } else if (!res.parsed_output) {
        failure = failureFromStop(res.stop_reason);
        reply = "I couldn't produce a complete plan that time. Please try again, perhaps with a simpler request.";
      } else {
        const validation = validateAiPlan(res.parsed_output.plan, knownSlugs);
        if (validation.ok) {
          // Deterministic checks (session length, weekly sets, equipment, pain skips): blocking problems keep the
          // draft from being shown; warnings travel with it to the review card.
          const reviewed = reviewAiPlan(validation.plan, catalogEntries, planMemberFromSnapshot(context.snapshot));
          const blocking = reviewed.review.checks.filter((c) => c.level === "block");
          if (blocking.length) {
            // The app's own checks stopped the draft: the system's failure, never counted against the member.
            failure = "invalid_output";
            logError("ai.plan_checks", new Error(blocking.map((c) => c.code).join(" | ")));
            reply = `I drafted a plan, but it didn't pass our checks, so I haven't shown it: ${blocking.map((c) => c.message).join(" ")} Please ask again, perhaps with fewer days or shorter sessions.`;
          } else {
            proposal = { ...reviewed.plan, review: reviewed.review };
            reply = guardCalories(redactMemberCodes(res.parsed_output.reply.trim(), memberCodes(memberMessageTexts(messages))), calorieOptions).text;
          }
        } else {
          failure = "invalid_output";
          logError("ai.plan_validation", new Error(validation.errors.slice(0, 3).join(" | ")));
          reply = "I drafted a plan, but it didn't pass our safety and format checks, so I haven't shown it. Please try again.";
        }
      }
    }
  } catch (err) {
    // The provider call failed: give the request back and remove the orphaned user message, so retries don't
    // duplicate it. Rounds that completed, and a request cut off after it was sent, may still be billed: that goes
    // into the global accounting (not the member's).
    const cutOff = deadlinePassed(params.signal) || err instanceof Anthropic.APIConnectionTimeoutError || err instanceof Anthropic.APIUserAbortError;
    // What went wrong (migration 114): only a cancel is the member's doing; the rest are the system's.
    const failed: FailureKind = deadlinePassed(params.signal) || err instanceof Anthropic.APIConnectionTimeoutError ? "timeout"
      : err instanceof Anthropic.APIUserAbortError ? "cancelled"
      : providerBusy(err) ? "provider_busy"
      : err instanceof Anthropic.APIError ? "provider_error"
      : err instanceof Anthropic.AnthropicError ? "unreadable"
      : "unknown";
    const charge = safetyCost + meter.costMicros + (cutOff ? expectedCostMicros(mode, reservation.tier) : 0);
    const released = await releaseUsage(reservation, founderFloor(reservation, charge, cutOff || failed === "unreadable" || failed === "unknown" || err instanceof Anthropic.APIConnectionError), failed);
    await removeTurn();
    // The route's deadline passed, or one provider request ran out its own time: said as such (not "cancelled").
    if (deadlinePassed(params.signal) || err instanceof Anthropic.APIConnectionTimeoutError) throw new AiError("provider", TIMEOUT_MESSAGE);
    if (err instanceof Anthropic.APIUserAbortError) throw new AiError("provider", cancelledMessage(released === "counted"));
    if (err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.PermissionDeniedError) {
      logError("ai.provider_auth", err, { status: err.status ?? null });
      throw new AiError("not_configured", "The AI coach isn't configured correctly on this server (the AI provider rejected its key).");
    }
    if (err instanceof Anthropic.RateLimitError || isOverloaded(err)) throw new AiError("rate_limited", "The AI service is busy. Please try again shortly.", 30);
    if (err instanceof Anthropic.APIConnectionError) throw new AiError("provider", "Couldn't reach the AI service. Please try again.");
    if (err instanceof Anthropic.APIError) {
      logError("ai.provider", err, { ...providerErrorSummary(err), feature: mode });
      throw new AiError("provider", "The AI service returned an error. Please try again.");
    }
    // The provider answered, but not in a form the app could read, even after re-asking (an unparseable tool input).
    if (err instanceof Anthropic.AnthropicError) {
      logError("ai.provider_unreadable", err);
      throw new AiError("provider", "The AI service sent a reply that couldn't be read. Please try again.");
    }
    throw err;
  }

  // Counted (or, for a reply that ended without a full answer, given back: migration 114) before anything else can fail.
  let counted = true;
  if (failure) {
    const outcome = await releaseUsage(reservation, cost + safetyCost, failure);
    counted = outcome === "counted";
    // Never inside crisis guidance: the note is about the member's requests, and a crisis reply is not a failure.
    if (counted && !screen.notice && !crisisCategory(screen.current)) reply = reply ? `${reply}\n\n_${FAILURE_COUNTED_NOTE}_` : `_${FAILURE_COUNTED_NOTE}_`;
  } else await finalizeUsage(reservation, model, turnUsage, cost + safetyCost, startedAt, answerer.source);
  try {
    // Never a silent downgrade: when a request that called for the advanced model ran on the standard one, say why.
    const notice = mode === "chat" && route.tier === "smart" && reservation.tier === "fast" ? downgradeNotice(reservation.downgradeReason ?? "advanced_used", new Date()) : route.reason === "smart_budget_used" ? downgradeNotice("chat_share_used", new Date()) : null;
    if (notice && reply) reply = `${reply}\n\n_${notice}_`;
    // The urgent safety notice is written by the server and goes first: the model can neither write nor remove it.
    // The possible-crisis help line (above) goes there when no notice does.
    const firstLine = screen.notice ?? helpLine;
    if (firstLine) reply = reply ? `${firstLine}\n\n${reply}` : firstLine;
    // Replies are written by the server, like the question and the conversation.
    const { data: assistantRow, error: amErr } = await writer
      .from("ai_messages")
      .insert({
        conversation_id: conversationId,
        user_id: userId,
        role: "assistant",
        content: fitStoredReply(reply || "Sorry — I didn't get a response. Please try again."),
        proposal,
        proposal_status: proposal ? "proposed" : null,
        request_id: requestId,
      })
      .select("id, role, content, proposal, proposal_status, created_at")
      .single();
    if (amErr || !assistantRow) throw amErr ?? new Error("Assistant message insert failed");
    await supabase.from("ai_conversations").update({ updated_at: new Date().toISOString() }).eq("id", conversationId);
    timer.mark("saved");
    reportTiming("ai.coach_timing", timer, { mode }, params.onTiming);
    const founderTest = await readoutFor(founder, reservation.founderRequestId, answerer.source);

    return {
      conversationId,
      userMessage: userRow as CoachMessage,
      assistantMessage: assistantRow as CoachMessage,
      usage: { used: usage.chatUsed + (counted ? 1 : 0), limit: usage.chatLimit },
      ...(founderTest ? { founderTest } : {}),
    };
  } finally {
    // The attempt has ended and been counted: its request id is let go (a retry of a saved reply is answered from it).
    if (requestId) await forgetRequestId(userId, requestId);
  }
}

/**
 * One AI request outside the coach chat (meal plans, food photos, food explanations), under the same rules as the
 * chat: the member's AI allowance and rate limits, their AI data consent, a reservation counted before the provider
 * is called (given back if the call fails), and token counts recorded afterwards. `run` makes the provider call.
 */
export async function withAiRequest<T>(
  params: {
    supabase: SupabaseClient;
    userId: string;
    plan: Plan;
    kind: Exclude<AiUsageKind, "chat" | "plan">;
    tier?: ModelTier;
    /**
     * Why this tier was asked for, stored for the cost report (route_reason): "feature" unless the feature routed by
     * the request itself (Biblical AI: "complex" for a complex crisis sent to the larger model, founder decision 4).
     */
    routeReason?: Route["reason"] | "feature";
    allowance?: AllowanceOverride;
    /** What the provider has billed so far in this request (several calls), for a failure after the first call. */
    billedSoFar?: () => number;
    /**
     * Whether a failed request's spend counts against the member's own allowance and budget instead of only the app's
     * (Biblical AI: a question the member cancelled after it was sent, or one the model declined; otherwise cancelling
     * every request would spend without ever reaching the member's limits).
     */
    chargeMember?: (err: unknown) => boolean;
    /**
     * The device's id for this request (Biblical AI questions and study plans): claimed on the hold before the provider
     * is called, so a second attempt with the same id while this one runs is refused (AiError "in_progress") instead of
     * answered and charged again, and an earlier attempt whose server died is given back first. When this resolves, the
     * claim is still held: the caller lets it go (forgetRequestId) once the result is saved or it has none.
     */
    requestId?: string | null;
    /**
     * The request's signal, when it has one (Biblical AI). A request stopped because its deadline passed
     * (AbortSignal.timeout) is a time-out, the system's failure (migration 114), never a cancel by the member.
     */
    signal?: AbortSignal;
    /** Told when a failure the member's request caused was counted past the day's free ones (migration 114). */
    onCounted?: () => void;
    /**
     * The assistant this request belongs to, when founder live testing covers it (Biblical AI questions). Every other
     * feature leaves it out: outside the demo it is then closed while live AI isn't open to members (migration 134).
     */
    assistant?: AiAssistant;
    /** The member's own session client: founder testing reads who is asking from it, never from a service client. */
    session?: SupabaseClient | null;
    /** Founder live testing only: told the answer's readout (live or simulated, its cost, the running totals). */
    onFounderTest?: (readout: FounderTestReadout) => void;
  },
  /**
   * `downgradeReason`: why the larger model asked for was not used (null when it was, or was not asked for).
   * `source`: what answers this request (answererFor): "simulated" when the demo's script does.
   * `founderHoldMicros`: on the founder pathway, what the request holds (it must not spend more); null otherwise.
   */
  /**
   * `failure`, on a result: the value is still returned, but the request ended without what was asked for (Biblical AI:
   * no usable answer, so the passages-only fallback is shown; a study with no plan): closed as that failure (migration
   * 114) instead of counted.
   */
  run: (ctx: { client: Anthropic; model: string; tier: ModelTier; downgradeReason: DowngradeReason | null; source: AnswerSource; founderHoldMicros: number | null }) => Promise<{ value: T; inputTokens: number; outputTokens: number; costMicros?: number; usage?: ProviderUsage | null; failure?: FailureKind | null }>,
): Promise<T> {
  // A finished profile and consent first: a member who hasn't finished onboarding or allowed AI use is told so, and their
  // request doesn't count against the rate limit.
  const { data: consent } = await params.supabase.from("profiles").select(`ai_data_consent_at, ${AI_ONBOARDING_COLUMNS}`).eq("id", params.userId).maybeSingle();
  if (!aiOnboardingFinished(consent)) throw new AiError("onboarding_required", aiOnboardingMessage(consent));
  if (!consent?.ai_data_consent_at) throw new AiError("consent_required", "Allow the AI features to use your data first (on the AI Coach screen).");
  let founder = await routeFor(params.session ?? null, params.userId, params.assistant ?? null, params.kind);
  const usage = await assertAiAllowed(params.userId, params.plan, "chat", params.allowance, { founder });
  // What answers this member (the founder's own approved test may be live in the private preview); never throws.
  let answerer = await answererFor(params.userId, founder);
  let reservation: Reservation;
  try {
    reservation = await reserveUsage(params.userId, params.kind, params.tier ?? "fast", usage, params.routeReason ?? "feature", params.allowance?.memberBudgetMicros, founder);
  } catch (err) {
    // In the demo a founder reservation refused at a cap falls back to the script, with a notice (as in coachTurn).
    if (!(err instanceof AiError && err.founderRefusal && founder.kind === "founder" && isDemoMode())) throw err;
    founder = { ...founder, kind: "simulated", notice: err.message === LIVE_AI_NOT_OPEN ? null : err.message };
    answerer = await answererFor(params.userId, founder);
    reservation = await reserveUsage(params.userId, params.kind, params.tier ?? "fast", usage, params.routeReason ?? "feature", params.allowance?.memberBudgetMicros);
  }
  if (params.requestId) {
    let claimed: "claimed" | "in_progress";
    try {
      claimed = await claimRequestId(reservation.usageId, params.userId, params.requestId);
    } catch (err) {
      await releaseUsage(reservation);
      throw err;
    }
    if (claimed === "in_progress") {
      await releaseUsage(reservation);
      throw new AiError("in_progress", SAME_REQUEST_RUNNING, 10);
    }
  }
  const model = coachModelIds(process.env)[reservation.tier];
  const startedAt = Date.now();
  let result: { value: T; inputTokens: number; outputTokens: number; costMicros?: number; usage?: ProviderUsage | null; failure?: FailureKind | null };
  try {
    result = await run({ client: answerer.client, model, tier: reservation.tier, downgradeReason: reservation.downgradeReason, source: answerer.source, founderHoldMicros: reservation.founderRequestId ? reservation.founderHeldMicros : null });
  } catch (err) {
    const cutOff = err instanceof Anthropic.APIConnectionTimeoutError || err instanceof Anthropic.APIUserAbortError;
    // The provider answered (and billed), but the SDK couldn't read the structured output it sent back.
    const unreadable = err instanceof Anthropic.AnthropicError && !(err instanceof Anthropic.APIError);
    // The member gets the request back either way. What the provider billed, or may have billed, still goes into the
    // app's spend figures (never the member's): a refusal or a cut-off answer reports its real cost
    // (AiError.billedMicros); a request cut off after it was sent, or an unreadable answer, counts at the expected cost.
    const reported = err instanceof AiError && Number.isFinite(err.billedMicros) ? Math.max(0, err.billedMicros ?? 0) : 0;
    const soFar = Number(params.billedSoFar?.() ?? 0);
    const billed = Math.max(reported, Number.isFinite(soFar) ? Math.max(0, soFar) : 0);
    const charge = founderFloor(reservation, billed + (cutOff || unreadable ? expectedCostMicros(params.kind, reservation.tier) : 0), cutOff || unreadable || deadlinePassed(params.signal) || err instanceof Anthropic.APIConnectionError);
    // What went wrong (migration 114): the feature says so for an answer it couldn't use; otherwise read from the error.
    // A deadline that passed is a time-out whatever the SDK threw (it reports an aborted signal as a user abort).
    const timedOut = deadlinePassed(params.signal);
    const failed: FailureKind = err instanceof AiError && err.failureKind ? err.failureKind
      : timedOut || err instanceof Anthropic.APIConnectionTimeoutError ? "timeout"
      : err instanceof Anthropic.APIUserAbortError ? "cancelled"
      : unreadable ? "unreadable"
      : providerBusy(err) ? "provider_busy"
      : err instanceof Anthropic.APIError ? "provider_error"
      : "unknown";
    let counted = false;
    if (charge > 0 && params.chargeMember?.(err)) {
      await finalizeUsage(reservation, model, { input: 0, cacheWrite: 0, cacheRead: 0, output: 0 }, charge, startedAt, answerer.source);
      // Charged without a result: the same id sent again is a new request, charged again (it is never given back).
      await forgetRequestId(params.userId, params.requestId);
    } else {
      const outcome = await releaseUsage(reservation, charge, failed);
      if (outcome === "counted") {
        counted = true;
        params.onCounted?.();
        await forgetRequestId(params.userId, params.requestId);
        if (err instanceof AiError) {
          err.countedFailure = true;
          // The feature's own message, plus the line saying it counted (Biblical AI's internal codes are mapped later).
          if (err.message !== "refused" && err.message !== "aborted") err.message = `${err.message} ${FAILURE_COUNTED_NOTE}`;
        }
      }
    }
    if (err instanceof AiError) throw err;
    if (unreadable) {
      logError("ai.unreadable_output", err, { kind: params.kind });
      throw new AiError("provider", "The AI's answer couldn't be read. Please try again.");
    }
    if (timedOut) throw new AiError("provider", "The AI took too long to answer. Please try again.");
    if (err instanceof Anthropic.APIUserAbortError) {
      const cancelled = new AiError("provider", cancelledMessage(counted));
      cancelled.countedFailure = counted;
      throw cancelled;
    }
    if (err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.PermissionDeniedError) {
      logError("ai.provider_auth", err, { status: err.status ?? null });
      throw new AiError("not_configured", "The AI service isn't configured correctly on this server.");
    }
    if (err instanceof Anthropic.RateLimitError || isOverloaded(err)) throw new AiError("rate_limited", "The AI service is busy. Please try again shortly.", 30);
    if (err instanceof Anthropic.APIConnectionError) throw new AiError("provider", "Couldn't reach the AI service. Please try again.");
    if (err instanceof Anthropic.APIError) {
      logError("ai.provider", err, { ...providerErrorSummary(err), kind: params.kind });
      throw new AiError("provider", "The AI service returned an error. Please try again.");
    }
    throw err;
  }
  // Callers that pass the provider's usage block get the exact cost and the cache split; otherwise every input token is
  // priced as uncached input (an over-estimate, never an under-estimate).
  const tokens: TokenUsage = result.usage ? tokenUsage(result.usage) : { input: result.inputTokens, cacheWrite: 0, cacheRead: 0, output: result.outputTokens };
  // A caller whose costMicros also covers a request of its own (a separate safety check, say) is never under-counted:
  // the larger of the two is charged.
  const cost = result.usage ? Math.max(costMicros(model, tokens), result.costMicros ?? 0) : (result.costMicros ?? costMicros(model, tokens));
  if (result.failure) {
    // Delivered, but not what was asked for (migration 114): given back to the member, or counted past the free ones.
    const outcome = await releaseUsage(reservation, cost, result.failure);
    if (outcome === "counted") {
      params.onCounted?.();
      await forgetRequestId(params.userId, params.requestId);
    }
  } else await finalizeUsage(reservation, model, tokens, cost, startedAt, answerer.source);
  if (params.onFounderTest) {
    const readout = await readoutFor(founder, reservation.founderRequestId, answerer.source);
    if (readout) params.onFounderTest(readout);
  }
  return result.value;
}
