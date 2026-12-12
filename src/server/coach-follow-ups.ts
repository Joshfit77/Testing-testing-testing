import type { SupabaseClient } from "@supabase/supabase-js";
import { followUpSuggestions } from "@/lib/coach/follow-ups";
import { logError } from "@/server/log";

/**
 * Suggested follow-up questions under the coach's latest reply, worked out on the server (N-2). The rule
 * (lib/coach/follow-ups.ts) reads the safety screen, so it is kept out of the browser: the chat receives only the
 * finished list, with each reply (CoachTurnResult.followUps) and with the page for a conversation that is reopened.
 */
export interface FollowUpMessage {
  role: string;
  content: string;
  proposal?: unknown;
  proposal_status?: string | null;
}

/** What came with a reply: a suggested change to confirm, a drafted program still awaiting review, or nothing. */
export function proposalKind(reply: FollowUpMessage): "plan" | "change" | null {
  const p = reply.proposal;
  if (!p) return null;
  if (typeof p === "object" && "kind" in p) return "change";
  return reply.proposal_status === "proposed" ? "plan" : null;
}

/**
 * The follow-ups for a conversation's messages, oldest first: none unless the last one is the coach's reply. The member's
 * last three messages are read, as the server's own screen reads them (F-3).
 */
export function followUpsForMessages(messages: readonly FollowUpMessage[]): string[] {
  const reply = messages.at(-1);
  if (!reply || reply.role !== "assistant") return [];
  const asked = messages.filter((m) => m.role === "user").map((m) => m.content);
  return followUpSuggestions({ userMessage: asked.at(-1) ?? "", earlierMessages: asked.slice(-3, -1), proposal: proposalKind(reply), reply: reply.content });
}

/**
 * The follow-ups for a reply just saved (or given back for a retried request id): the member's last three messages in the
 * conversation are read back, only from their own rows. A failed read offers none rather than failing the turn.
 */
export async function followUpsAfterReply(supabase: SupabaseClient, userId: string, conversationId: string, reply: FollowUpMessage): Promise<string[]> {
  try {
    const { data, error } = await supabase
      .from("ai_messages")
      .select("content, created_at")
      .eq("conversation_id", conversationId)
      .eq("user_id", userId)
      .eq("role", "user")
      .order("created_at", { ascending: false })
      .limit(3);
    if (error) throw error;
    const asked = (data ?? []).map((m) => ({ role: "user", content: m.content as string })).reverse();
    return followUpsForMessages([...asked, reply]);
  } catch (err) {
    logError("ai.coach_follow_ups", err);
    return [];
  }
}
