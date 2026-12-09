import "server-only";
import { getServiceSupabase } from "@/lib/supabase/server";
import { answerSource, liveAiDecision, liveGateApplies, usesRealProvider, type AnswerSource } from "@/lib/ai/live-gate";
import { isServiceRoleConfigured } from "@/server/env";
import { isDemoMode } from "@/server/demo";
import { isFlagOn } from "@/server/flags";
import { logError } from "@/server/log";
import { anthropicBaseUrl } from "@/server/test-overrides";
import { previewAnswersLive, previewLiveAccount } from "@/lib/demo/preview-live-ai";

/** The strict switch that opens live AI to every entitled member (migration 107). Off unless set on. */
export const AI_PUBLIC_FLAG = "ai_coach_public";

function gateInputs() {
  return { demo: isDemoMode(), providerUrl: anthropicBaseUrl(), enforce: process.env.AI_LIVE_GATE };
}

/** Does this server send AI requests to the real, paid provider? */
export function realProviderInUse(): boolean {
  return usesRealProvider(gateInputs());
}

/** What answers this server's AI requests (recorded on each request). */
export function currentAnswerSource(): AnswerSource {
  return answerSource(gateInputs());
}

/**
 * What answers this member's AI requests. Outside the demo, the same for everyone (currentAnswerSource). In the demo,
 * the script, except for the founder's own account while live AI is switched on in the private preview
 * (src/lib/demo/preview-live-ai.ts): that account, and only while it is on the live AI tester list, gets the provider.
 * Never throws: a missing key, another account or a list that can't be read all mean simulated.
 */
export async function answerSourceFor(userId: string): Promise<AnswerSource> {
  if (!isDemoMode()) return currentAnswerSource();
  const account = previewLiveAccount(process.env);
  if (account === null || userId.toLowerCase() !== account) return "simulated";
  let tester: boolean | null = null;
  try {
    tester = isServiceRoleConfigured() ? await isAiLiveTester(userId) : null;
  } catch (err) {
    logError("ai.preview_live.read", err);
  }
  if (!previewAnswersLive({ account, userId, tester })) return "simulated";
  // The real provider, or a local stand-in when a test points the app at one (never in production: anthropicBaseUrl).
  return usesRealProvider({ demo: false, providerUrl: anthropicBaseUrl() }) ? "live" : "stand_in";
}

/** Is the account on the live AI tester list (and not expired)? Throws if the list can't be read. */
export async function isAiLiveTester(userId: string): Promise<boolean> {
  const { data, error } = await getServiceSupabase().rpc("is_ai_live_tester", { p_user_id: userId });
  if (error) throw error;
  return data === true;
}

/**
 * May this member's AI request go to the provider? True when no real provider is involved (demo, local stand-in), when
 * the founder has opened live AI to members, or when the member is on the tester list. Fails closed.
 */
export async function liveAiAllowed(userId: string): Promise<boolean> {
  const inputs = gateInputs();
  if (!liveGateApplies(inputs)) return true;
  const publicOn = await isFlagOn(AI_PUBLIC_FLAG);
  let tester: boolean | null = null;
  if (!publicOn) {
    if (!isServiceRoleConfigured()) return false;
    try {
      tester = await isAiLiveTester(userId);
    } catch (err) {
      logError("ai.live_testers.read", err);
    }
  }
  return liveAiDecision({ ...inputs, publicOn, tester }) !== "closed";
}

export interface AiLiveTester {
  userId: string;
  displayName: string | null;
  note: string;
  expiresAt: string | null;
  createdAt: string;
  active: boolean;
}

export async function listAiLiveTesters(): Promise<AiLiveTester[]> {
  const admin = getServiceSupabase();
  const { data, error } = await admin.from("ai_live_testers").select("user_id, note, expires_at, created_at").order("created_at", { ascending: false });
  if (error) throw error;
  const ids = (data ?? []).map((r) => r.user_id as string);
  const { data: profiles } = ids.length ? await admin.from("profiles").select("id, display_name").in("id", ids) : { data: [] };
  const names = new Map((profiles ?? []).map((p) => [p.id as string, (p.display_name as string | null) ?? null]));
  const now = Date.now();
  return (data ?? []).map((r) => ({
    userId: r.user_id as string,
    displayName: names.get(r.user_id as string) ?? null,
    note: r.note as string,
    expiresAt: (r.expires_at as string | null) ?? null,
    createdAt: r.created_at as string,
    active: !r.expires_at || new Date(r.expires_at as string).getTime() > now,
  }));
}

export async function addAiLiveTester(input: { userId: string; note: string; expiresAt: string | null; addedBy: string }): Promise<void> {
  const { error } = await getServiceSupabase()
    .from("ai_live_testers")
    .upsert({ user_id: input.userId, note: input.note, expires_at: input.expiresAt, added_by: input.addedBy }, { onConflict: "user_id" });
  if (error) throw error;
}

export async function removeAiLiveTester(userId: string): Promise<void> {
  const { error } = await getServiceSupabase().from("ai_live_testers").delete().eq("user_id", userId);
  if (error) throw error;
}

export interface RecentAiRequest {
  createdAt: string;
  kind: string;
  model: string | null;
  tier: string;
  source: AnswerSource | null;
  inputTokens: number;
  cacheReadTokens: number;
  outputTokens: number;
  costMicros: number;
  latencyMs: number | null;
  finished: boolean;
}

/** The most recent AI requests for the founder's view: no member is identified. */
export async function listRecentAiRequests(limit = 50): Promise<RecentAiRequest[]> {
  const { data, error } = await getServiceSupabase()
    .from("ai_usage_events")
    .select("created_at, kind, model, model_tier, answer_source, input_tokens, cache_read_tokens, output_tokens, cost_micros, latency_ms, finalized_at")
    .order("created_at", { ascending: false })
    .limit(Math.max(1, Math.min(200, limit)));
  if (error) throw error;
  return (data ?? []).map((r) => ({
    createdAt: r.created_at as string,
    kind: r.kind as string,
    model: (r.model as string | null) ?? null,
    tier: r.model_tier as string,
    source: (r.answer_source as AnswerSource | null) ?? null,
    inputTokens: Number(r.input_tokens ?? 0),
    cacheReadTokens: Number(r.cache_read_tokens ?? 0),
    outputTokens: Number(r.output_tokens ?? 0),
    costMicros: Number(r.cost_micros ?? 0),
    latencyMs: r.latency_ms == null ? null : Number(r.latency_ms),
    finished: r.finalized_at != null,
  }));
}
