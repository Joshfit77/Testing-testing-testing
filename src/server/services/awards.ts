import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { computeAchievements, type AchievementStats, type BadgeState } from "@/lib/domain/achievements";
import { AWARD_RULE_VERSION, awardsToRecord, earnedAwards, evidencedStats, withStoredBadges, withStoredRanks, type AwardEvidence, type AwardKind, type StoredAward } from "@/lib/domain/awards";
import { allRankProgress, type CategoryProgress } from "@/lib/domain/ranks";
import { getServiceSupabase } from "@/lib/supabase/server";
import { logError } from "@/server/log";
import { getAchievementData } from "@/server/services/achievements";

/** The awards table is newer than the code that may run against it during a rollout: its absence is not an error. */
const tableMissing = (error: { code?: string } | null | undefined) => error?.code === "42P01" || error?.code === "PGRST205";

/** A member's recorded awards. Read with the member's own session (row level security: their own rows only). */
export async function loadStoredAwards(supabase: SupabaseClient, userId: string): Promise<StoredAward[]> {
  const { data, error } = await supabase.from("member_awards").select("award_id, kind, level, milestone, earned_on").eq("user_id", userId);
  if (error) {
    if (!tableMissing(error)) logError("awards.load", error);
    return [];
  }
  return (data ?? []).map((r) => ({ awardId: r.award_id as string, kind: r.kind as AwardKind, level: (r.level as number | null) ?? null, milestone: r.milestone as string, earnedOn: r.earned_on as string }));
}

/**
 * Record awards the evidenced history has earned and that are not recorded yet. Written with the service role,
 * because members cannot write the table: what is recorded is only ever what this calculation produced from the
 * member's own history. A row that already exists is left alone (the first date is kept). Returns what was added.
 */
export async function recordNewAwards(userId: string, stats: AchievementStats, evidence: AwardEvidence, stored: StoredAward[], today: string): Promise<StoredAward[]> {
  const fresh = awardsToRecord(earnedAwards(evidencedStats(stats, evidence), today), stored);
  if (!fresh.length) return [];
  const { error } = await getServiceSupabase()
    .from("member_awards")
    .upsert(
      fresh.map((a) => ({ user_id: userId, award_id: a.awardId, kind: a.kind, level: a.level, milestone: a.milestone.slice(0, 120), earned_on: a.earnedOn, rule_version: AWARD_RULE_VERSION })),
      { onConflict: "user_id,award_id", ignoreDuplicates: true },
    );
  if (error) {
    if (!tableMissing(error)) logError("awards.record", error);
    return [];
  }
  return fresh;
}

export interface MemberAwards {
  stats: AchievementStats;
  /** Badges and ranks as shown: earned from history now, or recorded earlier. */
  badges: BadgeState[];
  ranks: CategoryProgress[];
}

/**
 * Everything the award screens need. Works out progress from history (as before), records any award the evidenced
 * history has newly earned, and shows recorded awards as earned even where the history behind them has since been
 * deleted. Recording is best effort: a failure there never hides the awards themselves.
 */
export async function getMemberAwards(supabase: SupabaseClient, userId: string, tz: string, today: string): Promise<MemberAwards> {
  const [{ stats, evidence }, stored] = await Promise.all([getAchievementData(supabase, userId, tz), loadStoredAwards(supabase, userId)]);
  let recorded = stored;
  try {
    recorded = [...stored, ...(await recordNewAwards(userId, stats, evidence, stored, today))];
  } catch (err) {
    logError("awards.sync", err);
  }
  return {
    stats,
    badges: withStoredBadges(computeAchievements(stats, today), recorded),
    ranks: withStoredRanks(allRankProgress({ workoutDates: stats.workouts.map((w) => w.date), foodDays: stats.foodDays, faithDays: stats.faithDays }), recorded),
  };
}

export interface BackfillResult {
  members: number;
  /** Members who had at least one award recorded in this run. */
  membersAwarded: number;
  awardsRecorded: number;
  failed: number;
}

/**
 * Record, for every member, the awards their evidenced history has already earned (the one-time step after migration
 * 105, so nobody has to open a screen first to keep what they earned). Safe to run again and to stop half-way: a row
 * that exists is left alone. Uses the service role; run it from scripts/backfill-awards.ts, never from a request.
 * With `dryRun` nothing is written and the counts say what would be.
 */
export async function backfillMemberAwards(opts: { dryRun?: boolean; pageSize?: number; onlyUserIds?: string[]; log?: (line: string) => void } = {}): Promise<BackfillResult> {
  const service = getServiceSupabase();
  const pageSize = opts.pageSize ?? 200;
  const result: BackfillResult = { members: 0, membersAwarded: 0, awardsRecorded: 0, failed: 0 };
  for (let from = 0; ; from += pageSize) {
    let query = service.from("profiles").select("id, timezone").order("id").range(from, from + pageSize - 1);
    if (opts.onlyUserIds) query = query.in("id", opts.onlyUserIds);
    const { data, error } = await query;
    if (error) throw error;
    for (const p of data ?? []) {
      result.members++;
      const userId = p.id as string;
      const tz = (p.timezone as string | null) || "UTC";
      try {
        const today = new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(new Date());
        const [{ stats, evidence }, stored] = await Promise.all([getAchievementData(service, userId, tz), loadStoredAwards(service, userId)]);
        const fresh = opts.dryRun ? awardsToRecord(earnedAwards(evidencedStats(stats, evidence), today), stored) : await recordNewAwards(userId, stats, evidence, stored, today);
        if (fresh.length) {
          result.membersAwarded++;
          result.awardsRecorded += fresh.length;
        }
      } catch (err) {
        result.failed++;
        logError("awards.backfill", err);
        opts.log?.(`failed for one member (${err instanceof Error ? err.message : "unknown error"})`);
      }
    }
    if (!data || data.length < pageSize) break;
  }
  return result;
}
