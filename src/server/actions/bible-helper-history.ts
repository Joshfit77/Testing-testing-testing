"use server";

import { getServerSupabase } from "@/lib/supabase/server";
import { requireUser } from "@/server/auth";

/*
 * The older Bible study helper was retired (DECISIONS.md, E-13b): it answers nothing any more, and Bible questions go
 * to Narrow Gate Biblical AI. Its conversations stay readable, read-only, at /faith/ask. The one action left is the
 * member's own choice to delete them, as before (the RLS delete policy on bible_ai_messages, migration 053).
 */

/** Delete the member's own older Bible helper conversations (through their own sign-in, so RLS applies). */
export async function clearBibleAiHistoryAction(): Promise<void> {
  const user = await requireUser();
  const supabase = await getServerSupabase();
  await supabase.from("bible_ai_messages").delete().eq("user_id", user.id);
}
