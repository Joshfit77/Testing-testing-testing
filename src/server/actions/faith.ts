"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getServerSupabase } from "@/lib/supabase/server";
import { actionError, actionInvalid, actionOk, type ActionState } from "@/lib/action-state";
import { isoDateInTz } from "@/lib/domain/dates";
import { ANSWERABLE_KINDS, isAnswerable, JOURNAL_SEARCH_COOKIE, JOURNAL_SEARCH_MAX_AGE_SECONDS, JOURNAL_SHARE_NEEDS_CONSENT, journalSearchCookieValue, journalSharingAllowed, parseJournalFilter } from "@/lib/domain/journal";
import { canCheckIn, isPresetPractice, PRACTICE_INFO } from "@/lib/domain/practices";
import { customPracticeSchema, journalEntrySchema, prayerAnsweredSchema } from "@/lib/validation/schemas";
import { getProfile, requireUser } from "@/server/auth";
import { logError } from "@/server/log";

/*
 * Faith actions. Every query is scoped to the signed-in user (RLS plus an explicit user_id filter).
 * Clients call router.refresh() after a successful action (no revalidatePath; see IMPLEMENTATION_STATUS
 * "Loading boundaries").
 */

const uuid = z.string().uuid();
const MAX_PRACTICES = 12;

async function userToday(userId: string): Promise<string> {
  const profile = await getProfile(userId);
  return isoDateInTz(new Date(), profile?.timezone ?? "UTC");
}

// ---------------------------------------------------------------------------- Prayer journal

/**
 * The journal search form posts here, so the words never go in the page address (browser history and the host's
 * request logs keep addresses; a search can name people, illnesses or sins). They are kept in a short-lived http-only
 * cookie for /faith/journal only, tied to this member, and the member is sent back with only the filter in the address.
 * An empty search clears it.
 */
export async function searchJournalAction(formData: FormData): Promise<void> {
  const user = await requireUser();
  const q = String(formData.get("q") ?? "").replace(/\s+/g, " ").trim().slice(0, 80);
  const raw = formData.get("filter");
  const filter = parseJournalFilter(typeof raw === "string" ? raw : undefined);
  const jar = await cookies();
  if (q) {
    const https = (await headers()).get("x-forwarded-proto") === "https";
    jar.set(JOURNAL_SEARCH_COOKIE, journalSearchCookieValue(user.id, q), { path: "/faith/journal", maxAge: JOURNAL_SEARCH_MAX_AGE_SECONDS, httpOnly: true, sameSite: "lax", secure: https });
  } else {
    jar.delete({ name: JOURNAL_SEARCH_COOKIE, path: "/faith/journal" });
  }
  redirect(filter === "all" ? "/faith/journal" : `/faith/journal?filter=${filter}`);
}

/** The server-side check behind every "Share with AI Coach": the client is never trusted for this. */
async function mayShareJournal(userId: string): Promise<boolean> {
  return journalSharingAllowed(await getProfile(userId));
}

export async function saveJournalEntryAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser();
  const raw = Object.fromEntries(formData);
  const parsed = journalEntrySchema.safeParse({
    ...raw,
    theme: raw.theme ? raw.theme : null,
    kind: raw.kind ? raw.kind : "reflection",
    shareWithCoach: raw.shareWithCoach === "on" || raw.shareWithCoach === "true",
  });
  if (!parsed.success) return actionInvalid(parsed.error);
  if (parsed.data.shareWithCoach && !(await mayShareJournal(user.id))) return actionError(JOURNAL_SHARE_NEEDS_CONSENT);
  const id = uuid.safeParse(formData.get("id"));
  const supabase = await getServerSupabase();
  const row = {
    entry_date: parsed.data.entryDate,
    kind: parsed.data.kind,
    theme: parsed.data.theme,
    scripture_ref: parsed.data.scriptureRef || null,
    title: parsed.data.title || null,
    body: parsed.data.body,
    share_with_coach: parsed.data.shareWithCoach,
  };
  if (id.success) {
    // An answered prayer stays answered only while it is a prayer request.
    const patch = isAnswerable(row.kind) ? row : { ...row, answered_on: null, answered_note: null };
    const { data, error } = await supabase.from("faith_journal_entries").update(patch).eq("id", id.data).eq("user_id", user.id).select("id");
    if (error || !data?.length) {
      if (error) logError("faith.journal", error);
      return actionError("Couldn't save your entry.");
    }
    return actionOk("Entry updated.");
  }
  const { error } = await supabase.from("faith_journal_entries").insert({ ...row, user_id: user.id });
  if (error) {
    logError("faith.journal", error);
    return actionError("Couldn't save your entry.");
  }
  return actionOk(row.share_with_coach ? "Entry saved. Only you and the AI coach (as you chose) can see it." : "Entry saved. Only you can see it.");
}

/** What a one-tap action (ActionButton) reports back, so a failure is shown instead of looking like success. */
export interface TapResult {
  ok: boolean;
  error?: string;
}

export async function deleteJournalEntryAction(formData: FormData): Promise<TapResult> {
  const user = await requireUser();
  const id = uuid.safeParse(formData.get("id"));
  if (!id.success) return { ok: false, error: "That entry couldn't be found." };
  const supabase = await getServerSupabase();
  const { error } = await supabase.from("faith_journal_entries").delete().eq("id", id.data).eq("user_id", user.id);
  if (error) {
    logError("faith.journal.delete", error);
    return { ok: false, error: "Couldn't delete your entry. Please try again." };
  }
  return { ok: true };
}

export async function markPrayerAnsweredAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser();
  const parsed = prayerAnsweredSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return actionInvalid(parsed.error);
  const today = await userToday(user.id);
  if (parsed.data.answeredOn > today) return actionError("The answered date can't be in the future.", { answeredOn: "Choose today or an earlier date" });
  const supabase = await getServerSupabase();
  const { data, error } = await supabase
    .from("faith_journal_entries")
    .update({ answered_on: parsed.data.answeredOn, answered_note: parsed.data.note || null })
    .eq("id", parsed.data.id)
    .eq("user_id", user.id)
    .in("kind", [...ANSWERABLE_KINDS])
    .select("id");
  if (error || !data?.length) {
    if (error) logError("faith.answered", error);
    return actionError("Couldn't mark this prayer answered.");
  }
  return actionOk("Marked as answered. Praise God!");
}

export async function clearPrayerAnsweredAction(formData: FormData): Promise<TapResult> {
  const user = await requireUser();
  const id = uuid.safeParse(formData.get("id"));
  if (!id.success) return { ok: false, error: "That entry couldn't be found." };
  const supabase = await getServerSupabase();
  const { error } = await supabase.from("faith_journal_entries").update({ answered_on: null, answered_note: null }).eq("id", id.data).eq("user_id", user.id);
  if (error) {
    logError("faith.answered.clear", error);
    return { ok: false, error: "Couldn't update your entry. Please try again." };
  }
  return { ok: true };
}

/** Archive (hide from the journal without deleting) or restore an entry. */
export async function setJournalArchivedAction(formData: FormData): Promise<TapResult> {
  const user = await requireUser();
  const id = uuid.safeParse(formData.get("id"));
  if (!id.success) return { ok: false, error: "That entry couldn't be found." };
  const supabase = await getServerSupabase();
  const { error } = await supabase
    .from("faith_journal_entries")
    .update({ archived_at: formData.get("archived") === "true" ? new Date().toISOString() : null })
    .eq("id", id.data)
    .eq("user_id", user.id);
  if (error) {
    logError("faith.journal.archive", error);
    return { ok: false, error: "Couldn't update your entry. Please try again." };
  }
  return { ok: true };
}

export async function setJournalShareAction(formData: FormData): Promise<TapResult> {
  const user = await requireUser();
  const id = uuid.safeParse(formData.get("id"));
  if (!id.success) return { ok: false, error: "That entry couldn't be found." };
  const share = formData.get("share") === "true";
  // Turning sharing off is always allowed; turning it on needs the separate journal permission.
  if (share && !(await mayShareJournal(user.id))) return { ok: false, error: JOURNAL_SHARE_NEEDS_CONSENT };
  const supabase = await getServerSupabase();
  const { error } = await supabase.from("faith_journal_entries").update({ share_with_coach: share }).eq("id", id.data).eq("user_id", user.id);
  if (error) {
    logError("faith.journal.share", error);
    return { ok: false, error: "Couldn't update your entry. Please try again." };
  }
  return { ok: true };
}

// ---------------------------------------------------------------------------- Daily practices

async function activePracticeCount(userId: string): Promise<number> {
  const supabase = await getServerSupabase();
  const { count } = await supabase.from("discipline_goals").select("id", { count: "exact", head: true }).eq("user_id", userId).eq("is_active", true);
  return count ?? 0;
}

/** Add a preset practice (Scripture, prayer, …) if it isn't chosen yet. */
export async function addPresetPracticeAction(formData: FormData): Promise<ActionState> {
  const user = await requireUser();
  const practice = formData.get("practice");
  if (!isPresetPractice(practice)) return actionError("That practice isn't available.");
  const supabase = await getServerSupabase();
  const { data: existing } = await supabase.from("discipline_goals").select("id").eq("user_id", user.id).eq("practice", practice).eq("is_active", true).maybeSingle();
  // Already chosen (a second tap, or another tab): nothing to add.
  if (existing) return actionOk();
  if ((await activePracticeCount(user.id)) >= MAX_PRACTICES) return actionError(`You can choose up to ${MAX_PRACTICES} practices.`);
  const { error } = await supabase.from("discipline_goals").insert({ user_id: user.id, title: PRACTICE_INFO[practice].label, cadence: "daily", practice });
  if (error) {
    logError("faith.practice.add", error);
    return actionError("Couldn't add the practice.");
  }
  return actionOk();
}

export async function createCustomPracticeAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser();
  const parsed = customPracticeSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return actionInvalid(parsed.error);
  if ((await activePracticeCount(user.id)) >= MAX_PRACTICES) return actionError(`You can choose up to ${MAX_PRACTICES} practices.`);
  const supabase = await getServerSupabase();
  const { error } = await supabase.from("discipline_goals").insert({ user_id: user.id, title: parsed.data.title, cadence: "daily", practice: "custom" });
  if (error) {
    logError("faith.practice.custom", error);
    return actionError("Couldn't add the practice.");
  }
  return actionOk("Practice added.");
}

/** Check off (or un-check) a practice for one day: today or one of the previous six days. */
export async function togglePracticeCheckinAction(formData: FormData): Promise<TapResult> {
  const failed = { ok: false, error: "Couldn't update that practice. Please try again." };
  const user = await requireUser();
  const id = uuid.safeParse(formData.get("goalId"));
  const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).safeParse(formData.get("date"));
  if (!id.success || !day.success) return failed;
  const today = await userToday(user.id);
  if (!canCheckIn(day.data, today)) return { ok: false, error: "That day can no longer be changed." };
  const supabase = await getServerSupabase();
  const { data: goal, error: goalErr } = await supabase.from("discipline_goals").select("id").eq("id", id.data).eq("user_id", user.id).maybeSingle();
  if (goalErr) {
    logError("faith.practice.toggle", goalErr);
    return failed;
  }
  if (!goal) return { ok: false, error: "That practice no longer exists." };
  const { data: existing, error: readErr } = await supabase.from("discipline_checkins").select("goal_id").eq("goal_id", id.data).eq("user_id", user.id).eq("checked_on", day.data).maybeSingle();
  if (readErr) {
    logError("faith.practice.toggle", readErr);
    return failed;
  }
  const { error } = existing
    ? await supabase.from("discipline_checkins").delete().eq("goal_id", id.data).eq("checked_on", day.data).eq("user_id", user.id)
    : await supabase.from("discipline_checkins").insert({ goal_id: id.data, user_id: user.id, checked_on: day.data });
  if (error) {
    logError("faith.practice.toggle", error);
    return failed;
  }
  return { ok: true };
}

/** Remove a practice and its check-off history (confirmed in the UI). */
export async function removePracticeAction(formData: FormData): Promise<TapResult> {
  const user = await requireUser();
  const id = uuid.safeParse(formData.get("goalId"));
  if (!id.success) return { ok: false, error: "That practice couldn't be found." };
  const supabase = await getServerSupabase();
  const { error } = await supabase.from("discipline_goals").delete().eq("id", id.data).eq("user_id", user.id);
  if (error) {
    logError("faith.practice.remove", error);
    return { ok: false, error: "Couldn't remove that practice. Please try again." };
  }
  return { ok: true };
}

// Faith reminders are saved with every other reminder in src/server/actions/notifications.ts (Profile → Notifications).

// ---------------------------------------------------------------------------- Daily goals (optional)

/**
 * Tick or untick today's optional Faith challenge or Fitness goal (the member's own local date). These are tracked on
 * their own and never affect a reading journey.
 */
export async function toggleDailyGoalAction(formData: FormData): Promise<TapResult> {
  const failed = { ok: false, error: "Couldn't update today's goal. Please try again." };
  const user = await requireUser();
  const kind = formData.get("kind");
  if (kind !== "faith_challenge" && kind !== "fitness") return failed;
  const today = await userToday(user.id);
  const supabase = await getServerSupabase();
  const { data, error: readErr } = await supabase.from("faith_daily_goals").select("kind").eq("user_id", user.id).eq("goal_date", today).eq("kind", kind).maybeSingle();
  if (readErr) {
    logError("faith.daily_goal", readErr);
    return failed;
  }
  if (data) {
    const { error } = await supabase.from("faith_daily_goals").delete().eq("user_id", user.id).eq("goal_date", today).eq("kind", kind);
    if (error) {
      logError("faith.daily_goal", error);
      return failed;
    }
    return { ok: true };
  }
  const { error } = await supabase.from("faith_daily_goals").insert({ user_id: user.id, goal_date: today, kind });
  // A unique violation means a second tap raced the first: it is ticked either way.
  if (error && error.code !== "23505") {
    logError("faith.daily_goal", error);
    return failed;
  }
  return { ok: true };
}
