import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { BODY_SCAN_BUCKET } from "@/lib/domain/body-scan";
import { PROGRESS_PHOTO_BUCKET } from "@/lib/domain/progress-photos";
import { openMemories } from "@/server/crypto/memory-crypto";

/** How long the photo download links in an export stay valid. */
const EXPORT_PHOTO_URL_TTL_SECONDS = 60 * 60;

/**
 * Tables containing the user's own rows (all readable by the user under RLS). Every table whose rows
 * belong to a user (a column referencing auth.users ... on delete cascade) must be listed here or in
 * NOT_EXPORTED below — tests/unit/account-coverage.test.ts checks this against supabase/migrations.
 */
export interface UserTable {
  table: string;
  column: string;
  /** A second user column (e.g. the other member of a partnership): rows matching either column are the user's. */
  orColumn?: string;
  /**
   * The table's primary-key columns, for tables without an `id` column (default ["id"]). The export reads in pages of
   * 1,000 and must order by a unique key, or a member with more than 1,000 rows could get rows twice or not at all.
   */
  order?: string[];
}

export const USER_TABLES: UserTable[] = [
  { table: "profiles", column: "id" },
  { table: "onboarding_answers", column: "user_id", order: ["user_id"] },
  // Awards the member has earned, recorded once (Phase 2, migration 105).
  { table: "member_awards", column: "user_id", order: ["user_id", "award_id"] },
  { table: "fitness_goals", column: "user_id" },
  { table: "user_programs", column: "user_id" },
  { table: "training_programs", column: "owner_id" },
  { table: "workout_sessions", column: "user_id" },
  { table: "workout_exercises", column: "user_id" },
  { table: "workout_sets", column: "user_id" },
  { table: "personal_records", column: "user_id" },
  { table: "weight_entries", column: "user_id" },
  { table: "measurement_entries", column: "user_id" },
  { table: "recovery_checkins", column: "user_id" },
  { table: "foods", column: "owner_id" },
  { table: "meals", column: "user_id" },
  { table: "meal_items", column: "user_id" },
  { table: "nutrition_goals", column: "user_id", order: ["user_id"] },
  { table: "water_entries", column: "user_id" },
  { table: "ai_conversations", column: "user_id" },
  { table: "ai_messages", column: "user_id" },
  { table: "ai_message_feedback", column: "user_id" },
  { table: "activation_events", column: "user_id" },
  { table: "bible_reading_state", column: "user_id", order: ["user_id"] },
  { table: "bible_reading_history", column: "user_id" },
  { table: "bible_highlights", column: "user_id", order: ["user_id", "book_id", "chapter", "verse"] },
  { table: "bible_bookmarks", column: "user_id" },
  { table: "bible_notes", column: "user_id" },
  { table: "scripture_memory", column: "user_id" },
  { table: "bible_study_progress", column: "user_id", order: ["user_id", "study_slug", "lesson_slug"] },
  { table: "bible_ai_messages", column: "user_id" },
  { table: "bible_ai_usage", column: "user_id" },
  { table: "biblical_ai_feedback", column: "user_id" },
  { table: "biblical_ai_saved_studies", column: "user_id" },
  { table: "biblical_ai_messages", column: "user_id" },
  { table: "biblical_ai_conversations", column: "user_id" },
  { table: "faith_daily_goals", column: "user_id", order: ["user_id", "goal_date", "kind"] },
  { table: "faith_journeys", column: "user_id" },
  { table: "faith_journey_attempts", column: "user_id" },
  { table: "faith_journey_checkins", column: "user_id", order: ["journey_id", "check_date"] },
  { table: "faith_reminder_prefs", column: "user_id", order: ["user_id"] },
  { table: "notification_reminders", column: "user_id", order: ["user_id", "kind"] },
  { table: "notification_prefs", column: "user_id", order: ["user_id"] },
  { table: "notification_devices", column: "user_id" },
  { table: "ai_usage_events", column: "user_id" },
  { table: "coach_memories", column: "user_id" },
  { table: "weekly_reports", column: "user_id" },
  { table: "habit_program_enrollments", column: "user_id" },
  { table: "habit_program_checkins", column: "user_id" },
  // Accountability partners (migration 067): my invites, partnerships I'm in, my own share switches, and the
  // encouragements I sent or received (fixed messages). Never the partner's share switches or anything they shared.
  { table: "accountability_invites", column: "inviter_id" },
  { table: "accountability_partnerships", column: "user_a", orColumn: "user_b" },
  { table: "accountability_shares", column: "user_id", order: ["partnership_id", "user_id"] },
  { table: "accountability_nudges", column: "sender_id", orColumn: "recipient_id" },
  // Friends (migration 091): my username and privacy switches, requests I sent or received, my friendships, members
  // I blocked, reports I sent and my invite links. Never who blocked or reported me.
  { table: "social_profiles", column: "user_id", order: ["user_id"] },
  { table: "friend_requests", column: "sender_id", orColumn: "recipient_id" },
  { table: "friendships", column: "user_a", orColumn: "user_b", order: ["user_a", "user_b"] },
  { table: "user_blocks", column: "blocker_id", order: ["blocker_id", "blocked_id"] },
  { table: "user_reports", column: "reporter_id" },
  { table: "friend_invites", column: "inviter_id" },
  { table: "exercise_targets", column: "user_id" },
  { table: "training_adjustments", column: "user_id" },
  { table: "training_recommendation_decisions", column: "user_id", order: ["user_id", "recommendation_key"] },
  { table: "meal_plan_drafts", column: "user_id", order: ["user_id"] },
  { table: "running_goals", column: "user_id" },
  { table: "legal_acceptances", column: "user_id" },
  { table: "faith_journal_entries", column: "user_id" },
  { table: "discipline_goals", column: "user_id" },
  { table: "discipline_checkins", column: "user_id", order: ["goal_id", "checked_on"] },
  { table: "progress_photos", column: "user_id" },
  { table: "body_scans", column: "user_id" },
  { table: "body_scan_photos", column: "user_id" },
  { table: "sleep_sessions", column: "user_id" },
  { table: "sleep_stages", column: "user_id" },
  { table: "sleep_checkins", column: "user_id", order: ["user_id", "day"] },
  { table: "sleep_import_runs", column: "user_id" },
  { table: "challenge_enrollments", column: "user_id" },
  { table: "challenge_checkins", column: "user_id" },
  { table: "activities", column: "user_id" },
  { table: "supplement_stack", column: "user_id", order: ["user_id", "supplement_id"] },
  { table: "supplement_logs", column: "user_id", order: ["user_id", "supplement_id", "taken_on"] },
  { table: "daily_steps", column: "user_id", order: ["user_id", "day"] },
  { table: "food_favorites", column: "user_id" },
  { table: "recipes", column: "user_id" },
  { table: "recipe_ingredients", column: "user_id" },
  { table: "meal_plan_settings", column: "user_id", order: ["user_id"] },
  { table: "meal_plans", column: "user_id" },
  { table: "meal_plan_entries", column: "user_id" },
  { table: "grocery_lists", column: "user_id", order: ["user_id"] },
  { table: "grocery_items", column: "user_id" },
  { table: "nutrition_day_marks", column: "user_id", order: ["user_id", "day"] },
  { table: "faith_reminders", column: "user_id", order: ["user_id", "kind"] },
  { table: "planned_session_overrides", column: "user_id" },
  { table: "workout_templates", column: "user_id" },
  { table: "workout_template_exercises", column: "user_id" },
  { table: "subscriptions", column: "user_id" },
  { table: "user_entitlements", column: "user_id", order: ["user_id"] },
  { table: "legacy_plan_terms", column: "user_id", order: ["stripe_subscription_id"] },
  { table: "store_subscriptions", column: "user_id" },
  { table: "billing_customers", column: "user_id", order: ["user_id"] },
];

/**
 * User-linked tables deliberately left out of the export, with the reason. They still cascade (or are
 * nulled) on account deletion.
 */
export const NOT_EXPORTED: Record<string, string> = {
  // (program_weeks / program_days / program_exercises have no user column; owned programs' structure is
  // exported as training_program_structure.)
  admin_audit_logs:
    "Administrators' audit trail (actor_id is set to null when that admin is deleted). Not exported row by row: the entries about the member's own account (entity_id is their id) are exported under records_about_you, with the action, any note or reason, and the time, but not which administrator acted.",
  billing_state_versions: "Internal counter used to order billing updates (a number only); the subscriptions it counts are exported.",
  store_sync_state: "Internal timestamp of the last App Store / Google Play sync; the store subscriptions themselves are exported.",
  password_change_events:
    "Security record of when the account's password was changed and whether it was set from a reset email's link (no password or hash). Used only to hold account deletion for 24 hours after a change made any other way. Not data the member provided.",
  member_daily_insert_counts:
    "Internal counter of how many rows the member added today to each logging table (a number per table), used only to keep each account under the daily ceiling; the rows themselves are exported. Not data the member provided.",
  password_reset_link_sessions:
    "Security record of which sign-in sessions a password reset email's link opened (session id and time only), so only those can choose a new password; older rows are removed when a new one is recorded. Not data the member provided.",
  storage_upload_reservations: "Short-lived (15-minute) permission to upload one named photo, used only to enforce photo limits; the photos themselves are exported.",
  ai_returned_requests:
    "Short-lived security record: for about a day after a billed AI request fails and is given back to the member (not counted against their allowance), its kind, time and the app's own cost are kept so the per-minute and photo limits still count it; then it is deleted. Exported under records_about_you (kind, failure and time; not the app's internal cost).",
  biblical_ai_sources:
    "Biblical AI source inventory (licences and approval status); updated_by names the administrator who last changed a source and is set to null when that admin is deleted. Not data the member provided.",
  biblical_ai_source_audit:
    "Administrators' audit trail of source approvals; changed_by is set to null when that admin is deleted. Not data the member provided.",
  ai_budget_settings:
    "The app-wide AI budget settings (one row); updated_by names the administrator who last changed them and is set to null when that admin is deleted. Not data the member provided.",
  ai_budget_settings_audit:
    "Administrators' audit trail of AI budget changes (append-only); changed_by is set to null when that admin is deleted. Not data the member provided.",
  onboarding_drafts:
    "An unfinished first-time questionnaire, kept only until the plan is built and then deleted. A member reaches the export only after that, so there is never a row to export; the answers themselves are exported as the profile and onboarding_answers.",
  ai_live_testers:
    "Staff allow-list of accounts that get answers from the real AI provider while live AI is closed to members: an administrator's note and an optional end date. Not readable by members; deleted with the account. The member's own entry (note, end date, when added; not who added it) is exported under records_about_you.",
  sandbox_testers:
    "Staff allow-list that lets an account's free App Store / Google Play sandbox (test) purchases count: an administrator's note and an optional end date. Not readable by members; deleted with the account. The member's own entry (note, end date, when added; not who added it) is exported under records_about_you.",
  founder_ai_test_approvals:
    "Administrators' record of the dollar caps approved for founder-only live AI testing (append-only); approved_by and revoked_by are set to null when that admin is deleted. Not data the member provided.",
  founder_ai_test_requests:
    "Spend ledger for founder-only live AI testing (staff accounts only): the cost held and charged per request, with no question or answer text. Kept so the approved caps stay accurate; user_id is set to null when the account is deleted. The requests themselves are exported as ai_usage_events.",
  founder_ai_test_tickets:
    "Short-lived (60-second) single-use permission for one founder live AI test request; deleted with the account. Not data the member provided.",
};

export async function exportUserData(supabase: SupabaseClient, userId: string, email: string | undefined) {
  const out: Record<string, unknown> = {
    exported_at: new Date().toISOString(),
    format: "narrow-gate-fitness/export@1",
    account: { id: userId, email },
  };
  for (const { table, column, orColumn, order } of USER_TABLES) {
    const rows: unknown[] = [];
    // Page through large tables, in primary-key order so pages neither overlap nor skip rows.
    for (let from = 0; ; from += 1000) {
      const query = supabase.from(table).select("*");
      let filtered = orColumn ? query.or(`${column}.eq.${userId},${orColumn}.eq.${userId}`) : query.eq(column, userId);
      for (const c of order ?? ["id"]) filtered = filtered.order(c);
      const { data, error } = await filtered.range(from, from + 999);
      if (error) throw error;
      rows.push(...(data ?? []));
      if (!data || data.length < 1000) break;
    }
    // Coaching memories are sealed at rest; the member's export carries them readable.
    out[table] = table === "coach_memories" ? openMemories(rows as { content: string }[], userId) : rows;
  }
  // Programs you built: weeks, days and prescribed exercises live in child tables without a user column.
  const ownedPrograms = ((out.training_programs as { id: string }[]) ?? []).map((p) => p.id);
  if (ownedPrograms.length) {
    const { data, error } = await supabase
      .from("program_weeks")
      .select("*, program_days(*, program_exercises(*))")
      .in("program_id", ownedPrograms)
      .order("week_number");
    if (error) throw error;
    out.training_program_structure = data ?? [];
  } else {
    out.training_program_structure = [];
  }
  out.records_about_you = await recordsAboutYou(supabase, userId);
  try {
    out.progress_photo_files = await progressPhotoLinks(supabase, (out.progress_photos as { storage_path: string }[]) ?? []);
  } catch {
    out.progress_photo_files = { note: "Download links for your progress photo images couldn't be created. Try the export again.", files: [] };
  }
  try {
    out.body_scan_photo_files = await progressPhotoLinks(supabase, (out.body_scan_photos as { storage_path: string }[]) ?? [], BODY_SCAN_BUCKET);
  } catch {
    out.body_scan_photo_files = { note: "Download links for your body scan photos couldn't be created. Try the export again.", files: [] };
  }
  return out;
}

/**
 * What the service holds about the member in tables they cannot read (migration 126, my_records_held): staff audit
 * entries and notes about their account, the staff test lists they are on, AI requests given back to them, and their
 * sign-in history. Returned only for the member whose session this is; staff identities and internal costs are left out.
 */
async function recordsAboutYou(supabase: SupabaseClient, userId: string): Promise<Record<string, unknown>> {
  const { data, error } = await supabase.rpc("my_records_held", { p_user: userId });
  // Said plainly rather than failing the whole export (as for photo links); the member can ask again or contact us.
  if (error) return { note: "The records we keep about your account couldn't be read just now. Try the export again, or contact us to ask for them." };
  return {
    note: "Records the service keeps about your account that you can't see in the app: notes and actions by our staff about your account, staff test lists you are on, AI requests given back to you, and your recent sign-in history (newest 500).",
    ...((data as Record<string, unknown> | null) ?? {}),
  };
}

/**
 * Image files aren't embedded in the JSON export; instead each photo gets a private,
 * time-limited download link (created with the user's own session, so storage policies apply).
 */
async function progressPhotoLinks(supabase: SupabaseClient, rows: { storage_path: string }[], bucket: string = PROGRESS_PHOTO_BUCKET) {
  const expiresAt = new Date(Date.now() + EXPORT_PHOTO_URL_TTL_SECONDS * 1000).toISOString();
  const note = `Image files are not included in this file. Each link below downloads one of your photos and expires at ${expiresAt}. Export again for fresh links.`;
  if (!rows.length) return { note, files: [] };
  const files: { storage_path: string; download_url: string | null }[] = [];
  for (let i = 0; i < rows.length; i += 100) {
    const paths = rows.slice(i, i + 100).map((r) => r.storage_path);
    const { data, error } = await supabase.storage.from(bucket).createSignedUrls(paths, EXPORT_PHOTO_URL_TTL_SECONDS, { download: true });
    if (error) throw error;
    const byPath = new Map((data ?? []).map((d) => [d.path, d.error ? null : d.signedUrl]));
    for (const p of paths) files.push({ storage_path: p, download_url: byPath.get(p) ?? null });
  }
  return { note, expires_at: expiresAt, files };
}

/** Buckets holding per-user objects under "<uid>/...". Storage objects don't cascade with the user. */
export const USER_STORAGE_BUCKETS = ["avatars", PROGRESS_PHOTO_BUCKET, BODY_SCAN_BUCKET] as const;

/**
 * Remove every object under "<userId>/" in a bucket (recursing into sub-folders).
 * Requires a client allowed to list/delete there — the service-role client during account deletion.
 */
export async function removeUserFolder(admin: SupabaseClient, bucket: string, userId: string): Promise<number> {
  let removed = 0;
  const walk = async (prefix: string): Promise<void> => {
    // Removing while paging shifts offsets, so collect first, then delete.
    const files: string[] = [];
    const folders: string[] = [];
    for (let offset = 0; ; offset += 100) {
      const { data, error } = await admin.storage.from(bucket).list(prefix, { limit: 100, offset, sortBy: { column: "name", order: "asc" } });
      // A bucket that was never created holds nothing to delete.
      if (error && /bucket not found/i.test(error.message)) return;
      if (error) throw error;
      for (const item of data ?? []) {
        // Folders come back without an id.
        if (item.id == null) folders.push(`${prefix}/${item.name}`);
        else files.push(`${prefix}/${item.name}`);
      }
      if (!data || data.length < 100) break;
    }
    for (let i = 0; i < files.length; i += 100) {
      const batch = files.slice(i, i + 100);
      const { error } = await admin.storage.from(bucket).remove(batch);
      if (error) throw error;
      removed += batch.length;
    }
    for (const f of folders) await walk(f);
  };
  await walk(userId);
  return removed;
}

/** Delete all of a user's storage objects (avatars, progress photos, body scans). Service-role client only. */
export async function removeUserStorage(admin: SupabaseClient, userId: string): Promise<void> {
  for (const bucket of USER_STORAGE_BUCKETS) await removeUserFolder(admin, bucket, userId);
}
