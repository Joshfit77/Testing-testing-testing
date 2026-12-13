-- Migration 129: the daily insert ceiling on every remaining table members add rows to, and a sane range for step days.
--
-- Migration 125 limited how many rows a member may add each day (UTC) to 28 logging tables. Members can add rows
-- directly to more tables than those: custom foods, step counts, reminders, goals, saved programs and their weeks,
-- days and exercises, meal plans, templates, training decisions and so on. Nothing bounded how fast one account could
-- grow them. This migration gives each of them the same kind of ceiling, set far above anything the app or a person does:
--
--   program_exercises       50,000 a day  (the largest program the builder makes has 1,080 exercise rows: 24 weeks x 6
--                                          days; the coach's programs are smaller. That is over 40 such programs a day)
--   program_days            10,000 a day  (largest program: 144 days)
--   meal_plan_entries       20,000 a day  (a plan is at most 14 days of a few meals; regenerating it adds new rows)
--   every other table        5,000 a day  (the app adds one row, or a handful, per action: a goal, a reminder, a
--                                          food, a template, a program, a week of a program, a decision, a photo...)
--
-- Who is counted: the member making the request (auth.uid()), not a column of the new rows, because program weeks,
-- days and exercises have no owner column and row-level security already keeps every new row in the member's own
-- account. As in migration 125, only requests made as a member are counted (role authenticated or anon); the server
-- (service role), migrations and maintenance are not. Starter programs made at sign-up are written by the server.
-- A request that would pass the ceiling is refused as a whole ('daily_insert_limit'), so nothing from it is kept. The
-- counts share public.member_daily_insert_counts with migration 125 (one row per member and table).
--
-- Not given the ceiling, because something else already bounds them (an integration test checks each reason against
-- the database, and fails for any new member-writable table that has neither the ceiling nor a reason):
--   * only staff can write them: exercises, exercise_alternatives, exercise_media, program_categories, content_items,
--     feature_flags;
--   * members have no insert right on the table: accountability_invites, friend_invites;
--   * one row per member (the primary key is user_id): bible_reading_state, faith_reminder_prefs, grocery_lists,
--     meal_plan_settings, notification_prefs, nutrition_goals, onboarding_answers, onboarding_drafts;
--   * a total-count limit of their own: body_scans (200), coach_memories (100), notification_devices (keeps 10),
--     sleep_sessions (4,000) and sleep_stages (1,000 per session; a sleep import adds up to 200 sessions of up to 500
--     stages in one request, so a daily ceiling would have to sit above any useful value).
--
-- Step days. Migration 125's header described daily_steps as "one row per day, bounded". That was not accurate: the
-- key is one row per member and day, but any date was accepted, so a member could add a row for every day of any
-- century. New and moved step days must now fall from two years before today (UTC) to two days after it. The app only
-- writes up to a year back (by hand) or the last month (a sync), and at most one day ahead of the member's own date,
-- which in the furthest-ahead time zones is two days ahead of UTC. This is a trigger on new writes, not a CHECK
-- constraint, because a range that moves with today would turn older rows invalid as time passes (and a restore of
-- the database would reject them). Existing rows are never checked or changed: a row whose day stays the same can
-- still be updated. The server is held to the same range. With one row per member and day, a member holds at most
-- about 733 step rows.
--
-- Nothing existing is changed or removed: no rows are touched, and the new counts start at zero.
--
-- Rollback:
--   do $$ declare t text; begin
--     foreach t in array array['bible_study_progress','body_scan_photos','challenge_enrollments','daily_steps',
--       'discipline_goals','exercise_targets','faith_daily_goals','faith_reminders','fitness_goals','foods',
--       'habit_program_enrollments','meal_plan_entries','meal_plans','notification_reminders','planned_session_overrides',
--       'program_days','program_exercises','program_weeks','progress_photos','running_goals','sleep_import_runs',
--       'supplement_stack','training_adjustments','training_programs','training_recommendation_decisions','user_programs',
--       'workout_template_exercises','workout_templates'] loop
--       execute format('drop trigger if exists member_daily_insert_ceiling on public.%I', t);
--     end loop; end $$;
--   drop function if exists public.member_daily_insert_ceiling_by_requester();
--   drop trigger if exists daily_steps_day_range on public.daily_steps;
--   drop function if exists public.daily_steps_day_range();

create or replace function public.member_daily_insert_ceiling_by_requester()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ceiling integer := coalesce(nullif(tg_argv[0], '')::integer, 5000);
  v_day date := (now() at time zone 'utc')::date;
  v_uid uuid;
  v_added integer;
  v_total integer;
begin
  -- Only writes made as a member. Inside this function current_user is its owner, but the request's role setting is
  -- still the member's (PostgREST sets it per request); the service role, migrations and maintenance are not counted.
  if coalesce(current_setting('role', true), '') not in ('authenticated', 'anon') then
    return null;
  end if;
  v_uid := auth.uid();
  if v_uid is null then
    return null;
  end if;
  select count(*)::integer into v_added from new_rows;
  if v_added = 0 then
    return null;
  end if;
  insert into public.member_daily_insert_counts as c (user_id, table_name, day, inserted)
  values (v_uid, tg_table_name, v_day, v_added)
  on conflict (user_id, table_name) do update
    set inserted = case when c.day = excluded.day then c.inserted + excluded.inserted else excluded.inserted end,
        day = excluded.day
  returning c.inserted into v_total;
  if v_total > v_ceiling then
    raise exception 'daily_insert_limit: at most % new rows a day in %', v_ceiling, tg_table_name using errcode = 'P0001';
  end if;
  return null;
end;
$$;
revoke all on function public.member_daily_insert_ceiling_by_requester() from public, anon, authenticated;

do $$
declare
  r record;
begin
  for r in
    select * from (values
      ('bible_study_progress', 5000), ('body_scan_photos', 5000), ('challenge_enrollments', 5000), ('daily_steps', 5000),
      ('discipline_goals', 5000), ('exercise_targets', 5000), ('faith_daily_goals', 5000), ('faith_reminders', 5000),
      ('fitness_goals', 5000), ('foods', 5000), ('habit_program_enrollments', 5000), ('meal_plan_entries', 20000),
      ('meal_plans', 5000), ('notification_reminders', 5000), ('planned_session_overrides', 5000),
      ('program_days', 10000), ('program_exercises', 50000), ('program_weeks', 5000), ('progress_photos', 5000),
      ('running_goals', 5000), ('sleep_import_runs', 5000), ('supplement_stack', 5000), ('training_adjustments', 5000),
      ('training_programs', 5000), ('training_recommendation_decisions', 5000), ('user_programs', 5000),
      ('workout_template_exercises', 5000), ('workout_templates', 5000)
    ) as v(table_name, ceiling)
  loop
    if to_regclass(format('public.%I', r.table_name)) is not null then
      execute format('drop trigger if exists member_daily_insert_ceiling on public.%I', r.table_name);
      execute format(
        'create trigger member_daily_insert_ceiling after insert on public.%I referencing new table as new_rows '
        'for each statement execute function public.member_daily_insert_ceiling_by_requester(%L)', r.table_name, r.ceiling::text);
    end if;
  end loop;
end;
$$;

create or replace function public.daily_steps_day_range()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_today date := (now() at time zone 'utc')::date;
begin
  if tg_op = 'UPDATE' and new.day is not distinct from old.day then
    return new;
  end if;
  if new.day < (v_today - interval '2 years')::date or new.day > v_today + 2 then
    raise exception 'daily_steps_day_range: a step day must be from % to %', (v_today - interval '2 years')::date, v_today + 2
      using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function public.daily_steps_day_range() from public, anon, authenticated;

drop trigger if exists daily_steps_day_range on public.daily_steps;
create trigger daily_steps_day_range before insert or update of day on public.daily_steps
  for each row execute function public.daily_steps_day_range();

comment on function public.member_daily_insert_ceiling_by_requester() is
  'Daily insert ceiling counted against the requesting member (migration 129); the ceiling is the trigger argument.';
comment on function public.daily_steps_day_range() is
  'New or moved step days must be from two years before today (UTC) to two days after it (migration 129).';
