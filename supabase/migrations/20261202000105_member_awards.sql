-- Phase 2 (founder decision C): awards that were legitimately earned are permanent.
--
-- Badges and ranks were worked out from a member's history every time they were shown and never stored, so deleting
-- the workout that completed "10 workouts" took the badge away. This table records each award once, when the server's
-- own calculation from the member's history first finds it earned; it then stays unlocked whatever happens to the
-- history. Progress, streaks and counts are still worked out from history each time (src/lib/domain/awards.ts).
--
-- Safeguards:
--   - members can read their own rows and nothing else; they cannot insert, change or delete one (no policy, no
--     grant). Rows are written by the server with the service role after it has done the calculation;
--   - one row per member and award (the primary key): a retry or a second device cannot award twice;
--   - rule_version says which version of the award rules recorded the row, so a mistake found later can be reviewed;
--   - deleted with the account (cascade), and included in the member's data export.
--
-- Existing members: nothing is copied in this migration, because the calculation lives in the app. Their awards are
-- recorded the first time they open Home or Badges after the release, or all at once with
-- `npx tsx scripts/backfill-awards.ts` (docs/phase-2/DATABASE.md).
--
-- Rollback: drop table public.member_awards;  (awards go back to being worked out from history only). The
-- created_at triggers and the new discipline_checkins.created_at column can stay (they change nothing the app does);
-- to remove them too: drop the eight *_server_created_at triggers, drop function public.keep_server_created_at(), and
-- alter table public.discipline_checkins drop column created_at.

create table if not exists public.member_awards (
  user_id uuid not null references auth.users(id) on delete cascade,
  award_id text not null check (award_id ~ '^(rank|badge):[a-z0-9:_-]{1,60}$'),
  kind text not null check (kind in ('rank', 'achievement')),
  level smallint check (level between 1 and 9),
  milestone text not null check (char_length(milestone) between 1 and 120),
  earned_on date not null,
  rule_version smallint not null default 1 check (rule_version >= 1),
  recorded_at timestamptz not null default now(),
  primary key (user_id, award_id)
);
comment on table public.member_awards is
  'Awards a member has earned, recorded once and kept (Phase 2, migration 105). Written only by the server (service role); members read their own.';

alter table public.member_awards enable row level security;

create policy member_awards_select_own on public.member_awards
  for select to authenticated using (user_id = (select auth.uid()));

revoke all on public.member_awards from public, anon, authenticated;
grant select on public.member_awards to authenticated;

-- ------------------------------------------------------------------------------------------------- the evidence
-- The evidence rule (src/lib/domain/awards.ts) counts activity by the day the server wrote the row, so that a year of
-- back-dated entries made in one afternoon is not made permanent. That only means something if a member cannot choose
-- that day.

-- 1. Daily practice check-ins had no record of when they were written. Existing rows are taken at their word (the day
--    they are for): they predate the rule, and existing members must keep what they earned.
alter table public.discipline_checkins add column if not exists created_at timestamptz;
update public.discipline_checkins set created_at = checked_on::timestamptz where created_at is null;
alter table public.discipline_checkins alter column created_at set default now();
alter table public.discipline_checkins alter column created_at set not null;

-- 2. On the tables the awards are worked out from, a member's own request cannot set or change created_at: an insert
--    is stamped with the server's time and an update keeps the time it had. The app never set it (it relied on the
--    default), so nothing the app does changes. The service role (seeding, imports, support) is not restricted.
create or replace function public.keep_server_created_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (select auth.role()) = 'authenticated' then
    if tg_op = 'INSERT' then
      new.created_at := now();
    else
      new.created_at := old.created_at;
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public.keep_server_created_at() from public, anon, authenticated;

do $$
declare
  t text;
begin
  foreach t in array array['workout_sessions', 'personal_records', 'meals', 'weight_entries', 'progress_photos', 'challenge_checkins', 'discipline_checkins', 'faith_journal_entries']
  loop
    execute format('drop trigger if exists %I on public.%I', t || '_server_created_at', t);
    execute format('create trigger %I before insert or update on public.%I for each row execute function public.keep_server_created_at()', t || '_server_created_at', t);
  end loop;
end;
$$;
