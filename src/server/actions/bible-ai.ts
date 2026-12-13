"use server";

import { z } from "zod";
import { getServerSupabase } from "@/lib/supabase/server";
import { AuthUnavailableError, getUserPlan, requireUser } from "@/server/auth";
import { askBible, bibleFailureBeforeAsking, type BibleAskResult } from "@/server/services/bible-ai";

/** Ask the Bible study helper (Pro All Access, within daily and monthly limits). */
export async function askBibleAction(question: string, threadId: string): Promise<BibleAskResult> {
  let user;
  try {
    user = await requireUser();
  } catch (err) {
    // Supabase Auth unreachable: "try again", with the fixed crisis guidance or the help line when the question calls for it.
    if (!(err instanceof AuthUnavailableError)) throw err;
    return bibleFailureBeforeAsking({ ok: false, code: "error", error: "Couldn't check your sign-in just now (you're still signed in). Please try again in a moment." }, typeof question === "string" ? question.slice(0, 2000) : "");
  }
  const q = z.string().min(1).max(2000).safeParse(question);
  const t = z.string().uuid().safeParse(threadId);
  if (!q.success || !t.success) return { ok: false, code: "invalid", error: "Ask a question about the Bible." };
  return askBible(user.id, await getUserPlan(user.id), q.data, t.data);
}

/** Delete the member's Bible helper conversations. */
export async function clearBibleAiHistoryAction(): Promise<void> {
  const user = await requireUser();
  const supabase = await getServerSupabase();
  await supabase.from("bible_ai_messages").delete().eq("user_id", user.id);
}
