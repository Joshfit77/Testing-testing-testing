#!/usr/bin/env bash
# Rehearses the Phase 2 database migrations (103, 104 and 105) on the LOCAL test database, and nothing else.
#
#   bash scripts/ops/rehearse-phase2-migrations.sh
#
# It rebuilds the local Supabase database as it was before Phase 2, adds six made-up members with history, applies
# the three migrations, checks that nothing was lost or assigned, runs the awards backfill, and then runs the
# documented rollback. Every check prints PASS or FAIL; the script ends with a non-zero status on any FAIL.
#
# The database address is fixed to the local Docker stack (127.0.0.1:54322). It cannot be pointed at a hosted
# database: there is no setting for it. It DESTROYS the local database's contents; run `npx supabase db reset`
# afterwards to get the normal local database back. docs/phase-2/DATABASE.md describes what it proves.
set -uo pipefail
cd "$(dirname "$0")/../.."

DB="postgresql://postgres:postgres@127.0.0.1:54322/postgres"
BEFORE=20261201000102
fails=0

q() { psql "$DB" -X -q -At -F '|' -v ON_ERROR_STOP=1 -c "$1"; }
step() { printf '\n== %s\n' "$*"; }
check() { # check "what" "actual" "expected"
  if [ "$2" = "$3" ]; then printf 'PASS  %s\n' "$1"; else printf 'FAIL  %s\n      expected: %s\n      actual:   %s\n' "$1" "$3" "$2"; fails=$((fails + 1)); fi
}
refused() { # refused "what" "sql": the statement must fail
  if psql "$DB" -X -q -At -v ON_ERROR_STOP=1 -c "$2" > /dev/null 2>&1; then printf 'FAIL  %s (it was allowed)\n' "$1"; fails=$((fails + 1)); else printf 'PASS  %s\n' "$1"; fi
}

A=aaaaaaaa-0000-4000-8000-000000000001   # switched faith off, answered "prefer not to say", 12 workouts over 12 days
B=bbbbbbbb-0000-4000-8000-000000000002   # faith on, female, one workout
C=cccccccc-0000-4000-8000-000000000003   # never finished the questions: no answer for sex at all
D=dddddddd-0000-4000-8000-000000000004   # 30 workouts typed in on one afternoon (back-dated)
E=eeeeeeee-0000-4000-8000-000000000005   # faith off, but an old journal-sharing permission and a marked entry on file
F=ffffffff-0000-4000-8000-000000000006   # faith on, sharing a journal entry with the AI Coach by choice

step "1. The database as it was before Phase 2 (migrations up to ${BEFORE})"
npx supabase db reset --local --version "$BEFORE" --no-seed > /tmp/ngf-rehearsal-reset.log 2>&1 || { tail -20 /tmp/ngf-rehearsal-reset.log; echo "FAIL  could not reset the local database"; exit 1; }
check "the database is at the pre-Phase 2 version" "$(q "select max(version) from supabase_migrations.schema_migrations")" "$BEFORE"
check "the new tables are not there yet" "$(q "select count(*) from information_schema.tables where table_schema='public' and table_name in ('onboarding_drafts','member_awards')")" "0"

step "2. Six existing members with history"
psql "$DB" -X -q -v ON_ERROR_STOP=1 <<SQL
insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
select id::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', email, '', now(), now() - interval '90 days', now(), '{"provider":"email","providers":["email"]}', '{}'
from (values ('$A','legacy-a@rehearsal.invalid'), ('$B','legacy-b@rehearsal.invalid'), ('$C','legacy-c@rehearsal.invalid'), ('$D','legacy-d@rehearsal.invalid'), ('$E','legacy-e@rehearsal.invalid'), ('$F','legacy-f@rehearsal.invalid')) as u(id, email);

update public.profiles set faith_enabled = false, sex = 'unspecified', onboarding_completed_at = now() - interval '80 days', display_name = 'Legacy A' where id = '$A';
update public.profiles set faith_enabled = true,  sex = 'female',      onboarding_completed_at = now() - interval '80 days', display_name = 'Legacy B' where id = '$B';
update public.profiles set faith_enabled = false, sex = null,                                                                display_name = 'Legacy C' where id = '$C';
update public.profiles set faith_enabled = true,  sex = 'male',        onboarding_completed_at = now() - interval '2 days',  display_name = 'Legacy D' where id = '$D';

-- E and F both hold the AI permission and the journal-sharing permission, and one entry marked for the AI Coach.
-- F has faith on, so that entry is shared today. E has faith off, so it is not (a state older accounts can be in:
-- the mark and the permission were given before the setting was switched off, and before the database enforced it).
update public.profiles set faith_enabled = true, sex = 'female', onboarding_completed_at = now() - interval '70 days', display_name = 'Legacy E', ai_data_consent_at = now() - interval '60 days', journal_ai_consent_at = now() - interval '60 days' where id = '$E';
update public.profiles set faith_enabled = true, sex = 'male',   onboarding_completed_at = now() - interval '70 days', display_name = 'Legacy F', ai_data_consent_at = now() - interval '60 days', journal_ai_consent_at = now() - interval '60 days' where id = '$F';
insert into public.faith_journal_entries (user_id, entry_date, body, share_with_coach, created_at) values
  ('$E', current_date - 20, 'An entry E once marked for the coach', true, now() - interval '20 days'),
  ('$F', current_date - 20, 'An entry F shares with the coach', true, now() - interval '20 days');
-- Put E into the old state directly (the trigger that would now clear the permission is switched off for this one statement).
alter table public.profiles disable trigger profiles_ai_subconsents;
update public.profiles set faith_enabled = false where id = '$E';
alter table public.profiles enable trigger profiles_ai_subconsents;

-- A: 12 workouts on 12 different days, each written on its own day; 8 days of food; weight; a journal; a daily practice.
insert into public.workout_sessions (user_id, client_id, name, status, started_at, ended_at, total_volume_kg, created_at)
select '$A', gen_random_uuid(), 'Session ' || n, 'completed', now() - (n || ' days')::interval, now() - (n || ' days')::interval + interval '50 minutes', 4000, now() - (n || ' days')::interval + interval '1 hour' from generate_series(1, 12) n;
with m as (insert into public.meals (user_id, eaten_on, meal_type, status, created_at) select '$A', current_date - n, 'lunch', 'logged', now() - (n || ' days')::interval from generate_series(1, 8) n returning id, user_id)
insert into public.meal_items (meal_id, user_id, name, servings, calories) select id, user_id, 'Chicken and rice', 1, 600 from m;
insert into public.weight_entries (user_id, recorded_on, weight_kg, created_at) select '$A', current_date - n, 82 - n * 0.1, now() - (n || ' days')::interval from generate_series(1, 5) n;
insert into public.faith_journal_entries (user_id, entry_date, body, created_at) select '$A', current_date - n, 'A private entry, day ' || n, now() - (n || ' days')::interval from generate_series(1, 3) n;
with g as (insert into public.discipline_goals (user_id, title) values ('$A', 'Morning prayer') returning id)
insert into public.discipline_checkins (goal_id, user_id, checked_on) select g.id, '$A', current_date - n from g, generate_series(4, 9) n;

-- B: one workout.
insert into public.workout_sessions (user_id, client_id, name, status, started_at, ended_at, total_volume_kg, created_at)
values ('$B', gen_random_uuid(), 'First', 'completed', now() - interval '3 days', now() - interval '3 days' + interval '40 minutes', 2000, now() - interval '3 days');

-- D: 30 workouts dated across 30 days, all written yesterday afternoon.
insert into public.workout_sessions (user_id, client_id, name, status, started_at, ended_at, total_volume_kg, created_at)
select '$D', gen_random_uuid(), 'Typed in ' || n, 'completed', now() - (n || ' days')::interval, now() - (n || ' days')::interval + interval '45 minutes', 3000, now() - interval '1 day' from generate_series(2, 31) n;
SQL
history() { q "select (select count(*) from public.workout_sessions) || '/' || (select count(*) from public.meals) || '/' || (select count(*) from public.meal_items) || '/' || (select count(*) from public.weight_entries) || '/' || (select count(*) from public.faith_journal_entries) || '/' || (select count(*) from public.discipline_checkins) || '/' || (select count(*) from public.profiles)"; }
fingerprint() { q "select md5(string_agg(t, ',' order by t)) from (select id::text || started_at::text || total_volume_kg::text || name as t from public.workout_sessions union all select id::text || body from public.faith_journal_entries union all select id::text || weight_kg::text || recorded_on::text from public.weight_entries union all select goal_id::text || checked_on::text from public.discipline_checkins union all select id::text || name || calories::text from public.meal_items) x"; }
HISTORY_BEFORE="$(history)"; PRINT_BEFORE="$(fingerprint)"
check "the made-up history is in place (workouts/meals/items/weights/journal/check-ins/profiles)" "$HISTORY_BEFORE" "43/8/8/5/5/6/6"
check "before: E (faith off) and F (faith on) each hold the journal-sharing permission and one marked entry" "$(q "select string_agg(p.display_name || '=' || (p.journal_ai_consent_at is not null)::text || '/' || (select count(*) from public.faith_journal_entries e where e.user_id = p.id and e.share_with_coach), ',' order by p.display_name) from public.profiles p where p.id in ('$E', '$F')")" "Legacy E=true/1,Legacy F=true/1"
CREATED_BEFORE="$(q "select md5(string_agg(id::text || created_at::text, ',' order by id)) from public.workout_sessions")"

step "3. Apply the Phase 2 migrations"
npx supabase migration up --local > /tmp/ngf-rehearsal-up.log 2>&1 || { tail -30 /tmp/ngf-rehearsal-up.log; echo "FAIL  the migrations did not apply"; exit 1; }
check "the database is at the Phase 2 version" "$(q "select max(version) from supabase_migrations.schema_migrations")" "20261202000105"

step "4. Nothing lost, nothing assigned"
check "every row of history is still there" "$(history)" "$HISTORY_BEFORE"
check "and unchanged, value for value" "$(fingerprint)" "$PRINT_BEFORE"
check "the time each workout was written is unchanged" "$(q "select md5(string_agg(id::text || created_at::text, ',' order by id)) from public.workout_sessions")" "$CREATED_BEFORE"
check "Christian identity is on for every account" "$(q "select count(*) filter (where faith_enabled) || ' of ' || count(*) from public.profiles")" "6 of 6"
check "E had faith off: switching it on did not start sharing the journal (permission withdrawn, mark cleared, entry kept)" "$(q "select (p.journal_ai_consent_at is null)::text || '/' || (select count(*) from public.faith_journal_entries e where e.user_id = p.id and e.share_with_coach) || '/' || (select count(*) from public.faith_journal_entries e where e.user_id = p.id) || '/' || (p.ai_data_consent_at is not null)::text from public.profiles p where p.id = '$E'")" "true/0/1/true"
check "F had faith on and chose to share: nothing about F's sharing changed" "$(q "select (p.journal_ai_consent_at is not null)::text || '/' || (select count(*) from public.faith_journal_entries e where e.user_id = p.id and e.share_with_coach) from public.profiles p where p.id = '$F'")" "true/1"
check "no biological sex was assigned: A keeps 'unspecified', C keeps no answer, B and D keep theirs" "$(q "select string_agg(display_name || '=' || coalesce(sex, 'null'), ',' order by display_name) from public.profiles")" "Legacy A=unspecified,Legacy B=female,Legacy C=null,Legacy D=male,Legacy E=female,Legacy F=male"
check "onboarding is not repeated for anyone who had finished it" "$(q "select count(*) from public.profiles where onboarding_completed_at is not null")" "5"
check "existing practice check-ins are dated by their own day" "$(q "select count(*) from public.discipline_checkins where created_at::date = checked_on")" "6"
check "no award was invented by the migration" "$(q "select count(*) from public.member_awards")" "0"
check "no unfinished questionnaire was invented" "$(q "select count(*) from public.onboarding_drafts")" "0"

step "5. The new rules hold in the database itself"
check "a member can no longer change the retired faith setting" "$(q "select has_column_privilege('authenticated', 'public.profiles', 'faith_enabled', 'UPDATE')")" "f"
check "a member can still change their own name and sex" "$(q "select has_column_privilege('authenticated', 'public.profiles', 'display_name', 'UPDATE')::text || '/' || has_column_privilege('authenticated', 'public.profiles', 'sex', 'UPDATE')::text")" "true/true"
refused "a new answer of 'unspecified' is refused" "update public.profiles set sex = 'unspecified' where id = '$B'"
refused "an account with no answer cannot be set to 'unspecified' either" "update public.profiles set sex = 'unspecified' where id = '$C'"
q "update public.profiles set display_name = 'Legacy A2' where id = '$A'" > /dev/null
check "an account that already holds 'unspecified' can still save its other details" "$(q "select display_name || '=' || sex from public.profiles where id = '$A'")" "Legacy A2=unspecified"
q "update public.profiles set display_name = 'Legacy A' where id = '$A'" > /dev/null
check "members cannot write awards, and signed-out visitors cannot read them (insert/update/delete/anonymous read)" "$(q "select concat_ws('/', has_table_privilege('authenticated', 'public.member_awards', 'INSERT'), has_table_privilege('authenticated', 'public.member_awards', 'UPDATE'), has_table_privilege('authenticated', 'public.member_awards', 'DELETE'), has_table_privilege('anon', 'public.member_awards', 'SELECT'))")" "f/f/f/f"
check "row level security is on for both new tables" "$(q "select string_agg(relname || '=' || relrowsecurity, ',' order by relname) from pg_class where relname in ('member_awards', 'onboarding_drafts') and relnamespace = 'public'::regnamespace")" "member_awards=true,onboarding_drafts=true"

step "6. The awards backfill for existing members"
eval "$(npx supabase status -o env 2>/dev/null | grep -E '^(API_URL|SERVICE_ROLE_KEY)=')"
export NEXT_PUBLIC_SUPABASE_URL="${API_URL:-http://127.0.0.1:54321}" SUPABASE_SERVICE_ROLE_KEY="${SERVICE_ROLE_KEY:-}"
# PostgREST keeps its own picture of the tables: tell it they changed, as a hosted project does after a migration.
q "notify pgrst, 'reload schema'" > /dev/null; sleep 3
npx tsx --conditions=react-server scripts/backfill-awards.ts --dry-run 2>&1 | tail -1
check "a dry run writes nothing" "$(q "select count(*) from public.member_awards")" "0"
npx tsx --conditions=react-server scripts/backfill-awards.ts 2>&1 | tail -1
AWARDS_AFTER="$(q "select count(*) from public.member_awards")"
check "A (12 workouts on 12 days) has the first-workout and ten-workout ranks" "$(q "select string_agg(award_id, ',' order by award_id) from public.member_awards where user_id = '$A' and award_id like 'rank:fitness:%'")" "rank:fitness:1,rank:fitness:2"
check "A's food and faith ranks are recorded too" "$(q "select count(*) filter (where award_id like 'rank:food:%') || '/' || count(*) filter (where award_id like 'rank:faith:%') from public.member_awards where user_id = '$A'")" "2/2"
check "B (one workout) has the first rank only" "$(q "select string_agg(award_id, ',' order by award_id) from public.member_awards where user_id = '$B' and award_id like 'rank:%'")" "rank:fitness:1"
check "C (no history) has none" "$(q "select count(*) from public.member_awards where user_id = '$C'")" "0"
check "D (30 workouts typed in on one afternoon): only what the evidence supports is made permanent" "$(q "select string_agg(award_id, ',' order by award_id) from public.member_awards where user_id = '$D' and award_id like 'rank:%'")" "rank:fitness:1"
check "every award has a date, a milestone in words and the rule version" "$(q "select count(*) from public.member_awards where earned_on is null or milestone = '' or rule_version <> 1")" "0"
npx tsx --conditions=react-server scripts/backfill-awards.ts 2>&1 | tail -1
check "running it again adds nothing and changes nothing" "$(q "select count(*) from public.member_awards")" "$AWARDS_AFTER"

step "7. An award stays when the history behind it is deleted; it goes with the account"
q "delete from public.workout_sessions where user_id = '$A'" > /dev/null
check "A deleted every workout and keeps both fitness ranks" "$(q "select count(*) from public.member_awards where user_id = '$A' and award_id like 'rank:fitness:%'")" "2"
q "delete from auth.users where id = '$B'" > /dev/null
check "B deleted the account: awards, profile and history are gone" "$(q "select (select count(*) from public.member_awards where user_id = '$B') + (select count(*) from public.profiles where id = '$B') + (select count(*) from public.workout_sessions where user_id = '$B')")" "0"

step "8. The documented rollback"
REMAINING="$(q "select (select count(*) from public.meals) || '/' || (select count(*) from public.weight_entries) || '/' || (select count(*) from public.faith_journal_entries) || '/' || (select count(*) from public.discipline_checkins) || '/' || (select count(*) from public.profiles)")"
psql "$DB" -X -q -v ON_ERROR_STOP=1 > /tmp/ngf-rehearsal-rollback.log 2>&1 <<'SQL' || { cat /tmp/ngf-rehearsal-rollback.log; echo "FAIL  the rollback statements did not run"; fails=$((fails + 1)); }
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
SQL
check "the rollback removed both new tables" "$(q "select count(*) from information_schema.tables where table_schema='public' and table_name in ('onboarding_drafts','member_awards')")" "0"
check "and left the members' history alone" "$(q "select (select count(*) from public.meals) || '/' || (select count(*) from public.weight_entries) || '/' || (select count(*) from public.faith_journal_entries) || '/' || (select count(*) from public.discipline_checkins) || '/' || (select count(*) from public.profiles)")" "$REMAINING"
check "the old setting can be changed by members again" "$(q "select has_column_privilege('authenticated', 'public.profiles', 'faith_enabled', 'UPDATE')")" "t"
q "update public.profiles set sex = 'unspecified' where id = '$D'" > /dev/null 2>&1
check "and 'unspecified' is accepted again" "$(q "select sex from public.profiles where id = '$D'")" "unspecified"

step "9. The migrations apply again after a rollback"
npx supabase migration up --local > /tmp/ngf-rehearsal-up2.log 2>&1 || { tail -30 /tmp/ngf-rehearsal-up2.log; echo "FAIL  the migrations did not re-apply"; fails=$((fails + 1)); }
check "back at the Phase 2 version" "$(q "select max(version) from supabase_migrations.schema_migrations")" "20261202000105"
check "the account set to 'unspecified' during the rollback keeps it" "$(q "select sex from public.profiles where id = '$D'")" "unspecified"

printf '\n'
if [ "$fails" -eq 0 ]; then echo "Rehearsal passed: every check."; else echo "Rehearsal FAILED: $fails check(s)."; fi
echo "The local database now holds rehearsal data. Run: npx supabase db reset"
exit "$((fails > 0))"
