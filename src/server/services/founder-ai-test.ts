import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { AiAssistant, AnswerSource } from "@/lib/ai/live-gate";
import { liveGateApplies } from "@/lib/ai/live-gate";
import {
  founderCeilingMicros,
  founderDecision,
  founderModelsGate,
  founderModelsPriced,
  founderStatusNeeded,
  founderSupports,
  previewSimulatedOnly,
  type FounderAssistant,
  type FounderDecision,
  type FounderStatus,
  type FounderTestReadout,
} from "@/lib/ai/founder-test";
import { previewLiveAccount } from "@/lib/demo/preview-live-ai";
import { getServiceSupabase } from "@/lib/supabase/server";
import { isDemoMode } from "@/server/demo";
import { isServiceRoleConfigured } from "@/server/env";
import { isFlagOn } from "@/server/flags";
import { logError } from "@/server/log";
import { anthropicBaseUrl } from "@/server/test-overrides";

/**
 * Server side of founder-only live AI testing (rules: src/lib/ai/founder-test.ts; money: migration 134).
 * Identity comes only from the caller's own sign-in: `session` is the member's session client, and the database reads
 * auth.uid() and the sign-in's two-step level from it. A service client never stands in for it.
 */

/** The founder route for one request: the decision, plus what the founder pathway needs to reserve. */
export type FounderRoute = FounderDecision & { assistant: FounderAssistant | null; session: SupabaseClient | null; ceilingMicros: number; status: FounderStatus | null };

/** The caller's founder testing status from their own sign-in, or null when it can't be read. Never throws. */
export async function readFounderStatus(session: SupabaseClient | null): Promise<FounderStatus | null> {
  if (!session) return null;
  try {
    const { data, error } = await session.rpc("founder_ai_test_status");
    if (error) throw error;
    const row = (data as Record<string, unknown>[] | null)?.[0];
    if (!row) return null;
    const n = (v: unknown) => (v === null || v === undefined ? null : Number(v));
    return {
      eligible: row.eligible === true,
      reason: String(row.reason ?? ""),
      totalCapMicros: n(row.total_cap_micros),
      dailyCapMicros: n(row.daily_cap_micros),
      totalMicros: n(row.total_micros),
      dayMicros: n(row.day_micros),
    };
  } catch (err) {
    logError("ai.founder_test.status", err);
    return null;
  }
}

/**
 * Decide how one AI request is routed with respect to founder testing. `assistant` is null for every feature founder
 * testing doesn't cover (weekly reports, photos, meal plans, food explanations, the older Bible helper). Never throws:
 * anything unreadable means closed (outside the demo) or simulated (in it).
 */
export async function founderRoute(i: { session: SupabaseClient | null; userId: string; assistant: AiAssistant | null; kind: string }): Promise<FounderRoute> {
  const demo = isDemoMode();
  const gateApplies = !demo && liveGateApplies({ demo, providerUrl: anthropicBaseUrl(), enforce: process.env.AI_LIVE_GATE });
  const publicOn = gateApplies ? await isFlagOn("ai_coach_public").catch(() => false) : false;
  const supported = founderSupports(i.assistant, i.kind);
  const base = {
    demo,
    gateApplies,
    publicOn,
    supported,
    ceilingMicros: founderCeilingMicros(process.env),
    previewAccount: demo ? previewLiveAccount(process.env) : null,
    previewSimulatedOnly: previewSimulatedOnly(process.env),
    userId: i.userId,
  };
  const status = founderStatusNeeded(base) && isServiceRoleConfigured() ? await readFounderStatus(i.session) : null;
  // Only on the standard models the holds are priced for (a dearer configured model could pass a hold).
  const decision = founderModelsGate(founderDecision({ ...base, status }), { demo, modelsPriced: founderModelsPriced(process.env) });
  return { ...decision, assistant: supported ? (i.assistant as FounderAssistant) : null, session: i.session, ceilingMicros: base.ceilingMicros, status };
}

/**
 * The cost readout for a founder answer: what it cost and the running totals against the caps (the lower of the
 * approval's and the deployment's). Never throws: totals it can't read are null.
 */
export async function founderReadout(i: { requestId: string | null; source: AnswerSource; ceilingMicros: number; notice?: string | null }): Promise<FounderTestReadout> {
  const out: FounderTestReadout = { source: i.source, answerMicros: 0, totalMicros: null, totalCapMicros: null, dayMicros: null, dayCapMicros: null, notice: i.notice ?? null };
  try {
    const admin = getServiceSupabase();
    if (i.requestId) {
      const { data } = await admin.from("founder_ai_test_requests").select("held_micros, settled_micros").eq("id", i.requestId).maybeSingle();
      if (data) out.answerMicros = Number(data.settled_micros ?? data.held_micros ?? 0);
    }
    const { data: totals, error } = await admin.rpc("founder_ai_test_totals");
    if (error) throw error;
    const t = (totals as Record<string, unknown>[] | null)?.[0];
    if (t) {
      out.totalMicros = Number(t.total_micros ?? 0);
      out.dayMicros = Number(t.day_micros ?? 0);
      if (t.total_cap_micros != null) out.totalCapMicros = Math.min(Number(t.total_cap_micros), i.ceilingMicros);
      if (t.daily_cap_micros != null) out.dayCapMicros = Math.min(Number(t.daily_cap_micros), i.ceilingMicros);
    }
  } catch (err) {
    logError("ai.founder_test.readout", err);
  }
  return out;
}

/** One founder testing approval, as the admin Live AI page lists it. */
export interface FounderApprovalRow {
  id: string;
  approvedAt: string;
  totalCapMicros: number;
  dailyCapMicros: number;
  expiresAt: string;
  statement: string;
  revokedAt: string | null;
  revokeReason: string | null;
  supersededAt: string | null;
}

/**
 * What the admin Live AI page shows about founder testing: the deployment's ceiling, the approval in force with what has
 * been committed against it (in all and today, UTC), and the most recent approvals. Read with the service key, admin
 * page only. Never throws: what can't be read is null or empty.
 */
export async function founderAdminView(): Promise<{ ceilingMicros: number; current: { totalCapMicros: number; dailyCapMicros: number; expiresAt: string; totalMicros: number; dayMicros: number; dayRequests: number } | null; approvals: FounderApprovalRow[] }> {
  const ceilingMicros = founderCeilingMicros(process.env);
  try {
    const admin = getServiceSupabase();
    const [totals, list] = await Promise.all([
      admin.rpc("founder_ai_test_totals"),
      admin.from("founder_ai_test_approvals").select("id, approved_at, total_cap_micros, daily_cap_micros, expires_at, statement, revoked_at, revoke_reason, superseded_at").order("approved_at", { ascending: false }).limit(5),
    ]);
    if (totals.error) throw totals.error;
    if (list.error) throw list.error;
    const t = (totals.data as Record<string, unknown>[] | null)?.[0];
    const current =
      t && t.approval_id
        ? { totalCapMicros: Number(t.total_cap_micros), dailyCapMicros: Number(t.daily_cap_micros), expiresAt: String(t.expires_at), totalMicros: Number(t.total_micros ?? 0), dayMicros: Number(t.day_micros ?? 0), dayRequests: Number(t.day_requests ?? 0) }
        : null;
    const approvals = (list.data ?? []).map((r) => ({
      id: r.id as string,
      approvedAt: r.approved_at as string,
      totalCapMicros: Number(r.total_cap_micros),
      dailyCapMicros: Number(r.daily_cap_micros),
      expiresAt: r.expires_at as string,
      statement: r.statement as string,
      revokedAt: (r.revoked_at as string | null) ?? null,
      revokeReason: (r.revoke_reason as string | null) ?? null,
      supersededAt: (r.superseded_at as string | null) ?? null,
    }));
    return { ceilingMicros, current, approvals };
  } catch (err) {
    logError("ai.founder_test.admin_view", err);
    return { ceilingMicros, current: null, approvals: [] };
  }
}
