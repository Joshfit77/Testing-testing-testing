-- Migration 125: at most 5,000 new rows a day per member in each logging table.
--
-- Members write their own logs (water, weight, measurements, meals, workouts, runs, journal, Bible notes...) straight to
-- their tables, and one request can carry thousands of rows. Row-level security keeps every row in the member's own
-- account, but nothing bounded how fast one account could grow. Each member may now add at most 5,000 rows a day (UTC)
-- to each table listed below. That is far above anything the app or a person does: a long workout is under 100 sets, a
-- busy food day under 100 items, and no member import or sync writes to these tables. A request that would pass the
-- ceiling is refused as a whole ('daily_insert_limit'), so nothing from it is kept.
--
-- Not covered, because a health import or a sync fills them in bulk and they are bounded elsewhere: sleep_sessions and
-- sleep_stages (sleep import, limited by their own triggers), daily_steps (one row per day, a bounded step sync), and
-- tables written only by the server.
--
-- How: one statement-level trigger per table (after insert, with the inserted rows as a transition table) adds the
-- statement's rows to the member's count for that table and day in public.member_daily_insert_counts (one row per
-- member and table, reset when the day changes), and refuses when the count passes the ceiling. It counts only writes
-- made as a member (the request's role is authenticated or anon); the server (service role), migrations and
-- maintenance are not counted. The count does not depend on any column a member writes (such as created_at).
--
-- Nothing existing is changed or removed: no rows are touched, and the counts start at zero.
--
-- Rollback:
--   do $$ declare t text; begin
--     foreach t in array array['water_entries','weight_entries','measurement_entries','meals','meal_items',
--       'workout_sessions','workout_exercises','workout_sets','activities','personal_records','faith_journal_entries',
--       'supplement_logs','recovery_checkins','sleep_checkins','discipline_checkins','bible_highlights','bible_notes',
--       'bible_bookmarks','bible_reading_history','scripture_memory','challenge_checkins','habit_program_checkins',
--       'grocery_items','food_favorites','recipes','recipe_ingredients','nutrition_day_marks','ai_message_feedback'] loop
--       execute format('drop trigger if exists member_daily_insert_ceiling on public.%I', t);
--     end loop; end $$;
--   drop function if exists public.member_daily_insert_ceiling();
--   drop table if exists public.member_daily_insert_counts;

create table if not exists public.member_daily_insert_counts (
  user_id uuid not null references auth.users (id) on delete cascade,
  table_name text not null,
  day date not null,
  inserted integer not null default 0,
  primary key (user_id, table_name)
);

alter table public.member_daily_insert_counts enable row level security;
-- No policies: members neither read nor write the counts. The trigger below writes them as the table owner.
revoke all on table public.member_daily_insert_counts from public, anon, authenticated;
grant select, insert, update, delete on table public.member_daily_insert_counts to service_role;

create or replace function public.member_daily_insert_ceiling()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ceiling constant integer := 5000;
  v_day date := (now() at time zone 'utc')::date;
  v_over boolean;
begin
  -- Only writes made as a member. Inside this function current_user is its owner, but the request's role setting is
  -- still the member's (PostgREST sets it per request); the service role, migrations and maintenance are not counted.
  if coalesce(current_setting('role', true), '') not in ('authenticated', 'anon') then
    return null;
  end if;
  with added as (
    select n.user_id, count(*)::integer as k from new_rows n where n.user_id is not null group by n.user_id
  ), counted as (
    insert into public.member_daily_insert_counts as c (user_id, table_name, day, inserted)
    select a.user_id, tg_table_name, v_day, a.k from added a
    on conflict (user_id, table_name) do update
      set inserted = case when c.day = excluded.day then c.inserted + excluded.inserted else excluded.inserted end,
          day = excluded.day
    returning c.inserted
  )
  select coalesce(bool_or(counted.inserted > v_ceiling), false) into v_over from counted;
  if v_over then
    raise exception 'daily_insert_limit: at most % new rows a day in %', v_ceiling, tg_table_name using errcode = 'P0001';
  end if;
  return null;
end;
$$;
revoke all on function public.member_daily_insert_ceiling() from public, anon, authenticated;

do $$
declare
  t text;
begin
  foreach t in array array[
    'water_entries', 'weight_entries', 'measurement_entries', 'meals', 'meal_items',
    'workout_sessions', 'workout_exercises', 'workout_sets', 'activities', 'personal_records',
    'faith_journal_entries', 'supplement_logs', 'recovery_checkins', 'sleep_checkins', 'discipline_checkins',
    'bible_highlights', 'bible_notes', 'bible_bookmarks', 'bible_reading_history', 'scripture_memory',
    'challenge_checkins', 'habit_program_checkins', 'grocery_items', 'food_favorites', 'recipes',
    'recipe_ingredients', 'nutrition_day_marks', 'ai_message_feedback'
  ] loop
    if to_regclass(format('public.%I', t)) is not null then
      execute format('drop trigger if exists member_daily_insert_ceiling on public.%I', t);
      execute format(
        'create trigger member_daily_insert_ceiling after insert on public.%I referencing new table as new_rows '
        'for each statement execute function public.member_daily_insert_ceiling()', t);
    end if;
  end loop;
end;
$$;

comment on table public.member_daily_insert_counts is
  'Rows each member added today (UTC) to each logging table, for the 5,000-a-day ceiling (migration 125). Service role only.';
