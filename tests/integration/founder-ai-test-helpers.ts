import { spawnSync } from "node:child_process";
import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Shared by the founder live AI testing suites (migration 134). The approval and request tables keep their rows by
 * design (triggers refuse deletes), so a suite removes only the rows it made, with psql as the database owner and
 * triggers off for that one transaction (session_replication_role), and puts back any approval it superseded.
 * TEST_DB_URL, default: the local Supabase CLI database. Test databases only.
 */
export const DB_URL = process.env.TEST_DB_URL ?? "postgresql://postgres:postgres@127.0.0.1:54322/postgres";

export function sql(query: string): string[][] {
  const r = spawnSync("psql", [DB_URL, "-X", "-q", "-At", "-F", "\t", "-v", "ON_ERROR_STOP=1", "-c", query], { encoding: "utf8" });
  if (r.error || r.status !== 0) throw new Error(`psql failed: ${r.error?.message ?? r.stderr}`);
  return r.stdout.split("\n").filter(Boolean).map((l) => l.split("\t"));
}

/** Runs statements with triggers off (owner only), in one transaction. */
export function sqlNoTriggers(statements: string): void {
  sql(`begin; set local session_replication_role = replica; ${statements}; commit;`);
}

const uuidList = (ids: string[]) => (ids.length ? ids.map((i) => `'${i.replace(/[^0-9a-f-]/gi, "")}'::uuid`).join(",") : "null");

/** Today's date plus `days`, as YYYY-MM-DD (UTC). */
export function dayFromNow(days: number): string {
  return new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
}

export function usd(micros: number): string {
  return `$${(micros / 1_000_000).toFixed(2)}`;
}

/** The approval sentence the database requires: it must quote both amounts. */
export function approvalStatement(totalUsd: number, dailyUsd: number): string {
  return `I approve up to ${usd(totalUsd * 1_000_000)} in all and ${usd(dailyUsd * 1_000_000)} a day for founder live AI testing`;
}

/**
 * Tracks what a suite changes in the founder tables and undoes it: approvals its own users made (and their requests and
 * usage rows) are removed, approvals that were in force before are put back in force, tickets of its users are removed.
 * Other suites may use the same database at the same moment, so an approval made by anyone else is never touched; when
 * one of ours had superseded it, it is put back in force. `owners` names the suite's users (restore's list counts too).
 */
export function founderTestState(owners: () => string[] = () => []) {
  const before = sql(`select id from public.founder_ai_test_approvals where revoked_at is null and superseded_at is null`).map((r) => r[0]!);
  const existing = new Set(sql(`select id from public.founder_ai_test_approvals`).map((r) => r[0]!));
  const [startedAt] = sql(`select now()`)[0]!;
  const made = (userIds: string[] = []) => {
    const mine = [...new Set([...owners(), ...userIds])];
    if (!mine.length) return [];
    return sql(`select id from public.founder_ai_test_approvals where approved_by in (${uuidList(mine)})`).map((r) => r[0]!).filter((id) => !existing.has(id));
  };
  return {
    /** Approvals in force when the suite started (normally none). */
    before,
    /** Removes this suite's founder requests (and their usage rows), keeping its approvals. */
    wipeRequests(): void {
      const ids = made();
      if (!ids.length) return;
      sqlNoTriggers(
        `delete from public.ai_usage_events where id in (select usage_id from public.founder_ai_test_requests where approval_id in (${uuidList(ids)})); ` +
          `delete from public.founder_ai_test_requests where approval_id in (${uuidList(ids)})`,
      );
    },
    /**
     * Undoes everything: requests, usage rows, approvals and audit rows this suite made; then, when nothing is in force,
     * the latest approval someone else made that was superseded while the suite ran (or one in force before it) is put
     * back in force.
     */
    restore(userIds: string[] = []): void {
      const ids = made(userIds);
      sqlNoTriggers(
        [
          ids.length ? `delete from public.ai_usage_events where id in (select usage_id from public.founder_ai_test_requests where approval_id in (${uuidList(ids)}))` : "",
          ids.length ? `delete from public.founder_ai_test_requests where approval_id in (${uuidList(ids)})` : "",
          ids.length ? `delete from public.admin_audit_logs where entity_type = 'founder_ai_test_approval' and (entity_id in (${ids.map((i) => `'${i}'`).join(",")}) or actor_id in (${uuidList(userIds)}) or details ->> 'reserved_under' in (${ids.map((i) => `'${i}'`).join(",")}))` : "",
          ids.length ? `delete from public.founder_ai_test_approvals where id in (${uuidList(ids)})` : "",
          before.length ? `update public.founder_ai_test_approvals set superseded_at = null, revoked_at = null, revoked_by = null, revoke_reason = null where id in (${uuidList(before)}) and not exists (select 1 from public.founder_ai_test_approvals x where x.revoked_at is null and x.superseded_at is null and x.expires_at > now())` : "",
          `update public.founder_ai_test_approvals set superseded_at = null where id = (select a.id from public.founder_ai_test_approvals a where a.superseded_at >= '${startedAt}'::timestamptz and a.revoked_at is null and a.expires_at > now() order by a.approved_at desc limit 1) and not exists (select 1 from public.founder_ai_test_approvals x where x.revoked_at is null and x.superseded_at is null and x.expires_at > now())`,
          userIds.length ? `delete from public.founder_ai_test_tickets where user_id in (${uuidList(userIds)})` : "",
        ]
          .filter(Boolean)
          .join("; "),
      );
    },
  };
}

/** Approve founder testing as `admin` (an aal2 administrator's own client), as the admin page does. */
export async function approve(admin: SupabaseClient, totalUsd: number, dailyUsd: number, expiresOn = dayFromNow(30), statement = approvalStatement(totalUsd, dailyUsd)) {
  return admin.rpc("admin_approve_founder_ai_test", { p_total_usd: totalUsd, p_daily_usd: dailyUsd, p_expires_on: expiresOn, p_statement: statement });
}

/** What founder testing has committed: in all and in the current UTC day, from the request table itself. */
export function committed(): { total: number; day: number } {
  const [row] = sql(
    `select coalesce(sum(coalesce(settled_micros, held_micros)), 0), coalesce(sum(coalesce(settled_micros, held_micros)) filter (where created_at >= date_trunc('day', now() at time zone 'utc') at time zone 'utc'), 0) from public.founder_ai_test_requests`,
  );
  return { total: Number(row![0]), day: Number(row![1]) };
}
