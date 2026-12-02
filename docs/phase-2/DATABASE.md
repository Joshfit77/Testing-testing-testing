# Phase 2: database changes, how to apply them, and how to undo them

2 December 2026. **Nothing here has been run on a production or hosted database.** Everything was run on the local
test database only (a throwaway Postgres in Docker). Applying it to production is the founders' decision.

## The three migrations

| File | What it does | Kind |
|---|---|---|
| `20261202000103_christian_identity_and_biological_sex.sql` | Retires the faith on/off setting: every account is set to on, and members can no longer change the column. An account that had it off first has its journal-sharing permission withdrawn, so that switching the setting on cannot start sharing prayer-journal entries with the AI Coach (see below). Refuses a *new* answer of "unspecified" for biological sex; existing answers, and accounts with no answer, are left exactly as they are. Removes one unused feature flag. | Changes a default, updates two columns, adds one trigger, removes one right |
| `20261202000104_onboarding_drafts.sql` | New table `onboarding_drafts`: an unfinished first-time questionnaire, one row per member, private to the member, at most 4 KB, deleted when the plan is built. | Adds a table |
| `20261202000105_member_awards.sql` | New table `member_awards`: an award once earned, recorded once. Members can read their own and cannot write. Adds `discipline_checkins.created_at`, and a trigger on eight history tables so a member cannot choose the time a record was written. | Adds a table, a column and triggers |

**Journal sharing.** Until now a prayer-journal entry reached the AI Coach only if the member had faith content on,
had given the AI permission, had given the separate journal permission, and had marked that entry. The first of the
four conditions no longer exists. An older account could hold the journal permission and a marked entry while having
faith content off, and so not be sharing anything. For those accounts only, the migration withdraws the journal
permission and clears the marks (the entries themselves are untouched). The member can give the permission again
under Profile. Accounts that had faith content on are not changed.

No column is dropped and no table is removed. No workout, meal, run, journal, prayer, photo or achievement row is
touched, apart from the new `created_at` on practice check-ins, which is filled with each check-in's own day.

## Order of release

**Release the app first, then run the migrations straight after.**

- The new app works on the old database. It never writes the retired setting, never sends "unspecified", keeps the
  questionnaire in the browser tab when the drafts table is missing, and works out awards from history when the
  awards table or the new column is missing (`tests/unit/awards-rollout.test.ts`, and the missing-table paths in
  `src/server/actions/onboarding.ts` and `src/server/services/awards.ts`).
- The **old** app does not work fully on the new database: saving the profile or finishing onboarding would be
  refused, because it tries to write the retired setting. So the migrations must not run while the old app is
  still serving members.

Then run the awards backfill (below). Until it runs, each member's awards are recorded the next time they open Home
or Badges, so nothing is lost by running it later.

## Before applying to a hosted database

1. Take a backup, or confirm point-in-time recovery is on. This is the only way to get back each account's old
   faith setting; the migration does not keep it, because a list of who had switched faith content off would be
   personal data kept for no purpose.
2. Apply to **staging** first with `supabase db push`, then run `npm run db:verify`.
3. Run the rehearsal script against a copy if in doubt (it only ever targets the local database; see below).

## The awards backfill

```
npx tsx --conditions=react-server scripts/backfill-awards.ts --dry-run   # counts only, writes nothing
npx tsx --conditions=react-server scripts/backfill-awards.ts             # records
```

It needs `NEXT_PUBLIC_SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` for the database it should run against. It is
safe to run twice and to stop half-way. It prints counts only: no member IDs, names or award details.

**What it records.** For each member, the awards their history has earned under the evidence rule: at most three
qualifying events are counted for any one day on which the server wrote them. A year of workouts typed in on one
afternoon therefore makes only the first few permanent; the rest still show as earned from history, as they always
did, and become permanent as real days pass. Progress, counts and streaks are never stored: they are always worked
out from current history.

## Rollback

Run as one transaction. It removes the Phase 2 database changes and leaves every member's history alone.

```sql
begin;
-- 105
drop table public.member_awards;
drop trigger if exists workout_sessions_server_created_at on public.workout_sessions;
drop trigger if exists personal_records_server_created_at on public.personal_records;
drop trigger if exists meals_server_created_at on public.meals;
drop trigger if exists weight_entries_server_created_at on public.weight_entries;
drop trigger if exists progress_photos_server_created_at on public.progress_photos;
drop trigger if exists challenge_checkins_server_created_at on public.challenge_checkins;
drop trigger if exists discipline_checkins_server_created_at on public.discipline_checkins;
drop trigger if exists faith_journal_entries_server_created_at on public.faith_journal_entries;
drop function public.keep_server_created_at();
alter table public.discipline_checkins drop column created_at;
-- 104
drop table public.onboarding_drafts;
-- 103
drop trigger if exists profiles_sex_no_new_unspecified on public.profiles;
drop function if exists public.refuse_new_unspecified_sex();
grant update (faith_enabled) on public.profiles to authenticated;
alter table public.profiles alter column faith_enabled set default false;
delete from supabase_migrations.schema_migrations where version in ('20261202000103', '20261202000104', '20261202000105');
commit;
```

What a rollback loses: the record of awards (they go back to being worked out from history, so a member who deleted
the history behind an award loses that award), and any unfinished questionnaires. What it does not restore: each
account's old faith setting (restore `profiles.faith_enabled` from the backup if it is wanted). The app must be
rolled back to the Phase 1 version **before** the database, for the same reason as the order of release.

## What was tested, and where

All on the local test database. Nothing was run anywhere else.

**The rehearsal** (`bash scripts/ops/rehearse-phase2-migrations.sh`, run 2 December 2026: 39 checks, all passed).
It rebuilds the database as it was before Phase 2, adds six made-up members with history, applies the three
migrations, and checks:

| Check | Result |
|---|---|
| Every row of history is still there and unchanged, value for value (43 workouts, 8 meals with items, 5 weigh-ins, 5 journal entries, 6 practice check-ins) | Passed |
| The time each workout was written is unchanged | Passed |
| Christian identity is on for all six accounts, including the three that had it off | Passed |
| An account with faith off, an old journal-sharing permission and a marked entry: the permission is withdrawn, the mark is cleared, the entry is kept, the general AI permission is kept | Passed |
| An account with faith on that chose to share a journal entry: nothing about its sharing changed | Passed |
| No biological sex was assigned: "unspecified" stays, no answer stays no answer, Male and Female stay | Passed |
| Nobody who had finished onboarding is sent through it again | Passed |
| A member can no longer change the retired setting; can still change name and sex | Passed |
| A new "unspecified" is refused by the database; an account already holding it can still save its other details | Passed |
| Members cannot write awards; signed-out visitors cannot read them; row level security is on for both new tables | Passed |
| The migration itself invents no award and no draft | Passed |
| Backfill: a dry run writes nothing; the real run records 16 awards for 5 members; a second run adds nothing | Passed |
| 12 workouts on 12 days earn the first two Fitness ranks; 30 workouts typed in on one afternoon make only the first permanent | Passed |
| An award stays when every workout behind it is deleted | Passed |
| Deleting the account removes its awards, profile and history | Passed |
| The rollback above runs, removes both tables, leaves history alone, and restores the old rights | Passed |
| The migrations apply again after a rollback | Passed |

**A fresh database.** `npx supabase db reset` builds the whole schema from nothing with all 94 migration files (numbered up to 105) and the
seed. Run 2 December 2026: completed without error.

**The automated suites** against that fresh database: results are in `docs/phase-2/ACCEPTANCE-REPORT.md`. The tests
that cover these three migrations directly are `tests/integration/phase2-identity-and-sex.test.ts`,
`tests/integration/onboarding-continuity.test.ts`, `tests/integration/member-awards.test.ts`,
`tests/integration/account-deletion-closure.test.ts` and `tests/integration/cross-user-isolation.test.ts`.

## Not tested

- A hosted or production database, and a database of production size (the backfill reads each member's history in
  pages; its time on a large database was not measured).
- The old app version running against the new database: the incompatibility above is known from reading the code,
  not from a run.
