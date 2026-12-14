import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { TextPart } from "@/lib/bible/red-letter";
import { parseReference } from "@/lib/bible/reference";
import { passageParts, passageText } from "@/server/bible/text";

/*
 * The older Bible study helper's saved conversations (bible_ai_messages), read-only. The helper itself was retired
 * (DECISIONS.md, E-13b): nothing here asks, answers or writes, and nothing read here is sent to any AI. The rows stay
 * where they always were, under the same owner-only RLS (migration 053), retention, account export and deletion.
 */

/** The most messages shown on the page; the full set is always in the member's data download. */
export const HELPER_HISTORY_LIMIT = 500;

export interface HelperCitation {
  reference: string;
  text: string;
  parts?: TextPart[];
}
export interface HelperMessage {
  role: "user" | "assistant";
  content: string;
  createdAt: string;
  /** Passages the helper cited, shown from the verified BSB text (never from the saved answer). */
  citations: HelperCitation[];
}
export interface HelperThread {
  id: string;
  startedAt: string;
  messages: HelperMessage[];
}

/**
 * The member's own conversations, newest conversation first and each in the order it was written. `supabase` is the
 * member's own sign-in, so RLS decides what can be read; the user id filter only narrows it further.
 */
export async function loadBibleHelperHistory(supabase: SupabaseClient, userId: string): Promise<{ threads: HelperThread[]; truncated: boolean }> {
  const { data } = await supabase
    .from("bible_ai_messages")
    .select("thread_id, role, content, citations, created_at")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(HELPER_HISTORY_LIMIT + 1);
  const rows = data ?? [];
  const truncated = rows.length > HELPER_HISTORY_LIMIT;
  const byThread = new Map<string, HelperThread>();
  // Newest first, so the first time a thread is seen is its latest message: threads come out newest first.
  for (const r of rows.slice(0, HELPER_HISTORY_LIMIT)) {
    const id = String(r.thread_id);
    const thread = byThread.get(id) ?? { id, startedAt: String(r.created_at), messages: [] };
    byThread.set(id, thread);
    thread.messages.unshift({
      role: r.role === "assistant" ? "assistant" : "user",
      content: String(r.content ?? ""),
      createdAt: String(r.created_at),
      citations: ((r.citations as string[] | null) ?? []).map((reference) => {
        const ref = parseReference(reference);
        return { reference, text: (ref && passageText(ref)) ?? "", parts: (ref && passageParts(ref)) ?? undefined };
      }),
    });
    thread.startedAt = String(r.created_at);
  }
  return { threads: [...byThread.values()], truncated };
}
