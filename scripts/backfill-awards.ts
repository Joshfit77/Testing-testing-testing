/**
 * Records every member's already-earned awards after migration 105 (permanent awards, Phase 2).
 *
 *   npx tsx --conditions=react-server scripts/backfill-awards.ts            # record
 *   npx tsx --conditions=react-server scripts/backfill-awards.ts --dry-run  # count only, write nothing
 *
 * Needs NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY for the database it should run against. It is safe to
 * run more than once and to stop half-way (an award that is already recorded is left alone). It prints counts only:
 * no member IDs, names or award details. Not part of any deployment step: the owner runs it once per database, after
 * the migration (docs/phase-2/DATABASE.md). Without it, each member's awards are recorded the next time they open
 * Home or Badges.
 */
import { backfillMemberAwards } from "../src/server/services/awards";

async function main() {
  const dryRun = process.argv.includes("--dry-run");
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
    console.error("backfill-awards: set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY for the database to run against.");
    process.exit(2);
  }
  const started = Date.now();
  const r = await backfillMemberAwards({ dryRun, log: (line) => console.log(`backfill-awards: ${line}`) });
  console.log(
    `backfill-awards${dryRun ? " (dry run)" : ""}: ${r.members} members read, ${r.awardsRecorded} awards ${dryRun ? "would be recorded" : "recorded"} for ${r.membersAwarded} members, ${r.failed} failed, in ${Math.round((Date.now() - started) / 1000)} s`,
  );
  process.exit(r.failed ? 1 : 0);
}

void main();
