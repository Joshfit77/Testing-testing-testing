-- Migration 131: a saved workout keeps its client id, and first-workout activation records get the daily ceiling.
--
-- Activation records (migration 051) are written by triggers on workout_sessions: at most one row per member, event
-- and workout, where the workout is named by its client id (workout_client_id). The app sets a workout's client id when
-- the workout is first saved and never changes it: every later backup, finish, retry and discard finds the workout by
-- it, and the admin first-workout report links records back to workouts by it. The database did not hold it fixed,
-- though. Members may update their own workouts, so changing a workout's client id together with its status recorded
-- the same workout again as a new one each time, and one workout could add any number of activation records.
--
--   * A workout's client id can no longer change once the workout is saved. A row-level BEFORE UPDATE OF client_id
--     trigger refuses a different value ('workout_client_id_fixed'); writing the same value again, as the finish does,
--     is fine. It applies to every writer, the server included: nothing in the app changes the id. Each workout then
--     has at most four activation records (one per event), and new workouts already have the daily ceiling (5,000 a
--     day, migration 125).
--   * activation_events gets the daily insert ceiling too, counted against the member making the request (migration
--     129's member_daily_insert_ceiling_by_requester): 20,000 a day, four records for each of the 5,000 workouts a
--     member may add in a day. The app writes a handful a day. Records written by the server (an account deletion,
--     a backfill) are not counted. A request past the ceiling is refused as a whole ('daily_insert_limit').
--
-- Nothing existing is changed or removed: no rows are touched (records already written stay), and the count starts
-- at zero.
--
-- Rollback:
--   drop trigger if exists workout_sessions_client_id_fixed on public.workout_sessions;
--   drop function if exists public.workout_sessions_client_id_fixed();
--   drop trigger if exists member_daily_insert_ceiling on public.activation_events;

create or replace function public.workout_sessions_client_id_fixed()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.client_id is distinct from old.client_id then
    raise exception 'workout_client_id_fixed: a saved workout keeps its client id' using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function public.workout_sessions_client_id_fixed() from public, anon, authenticated;

drop trigger if exists workout_sessions_client_id_fixed on public.workout_sessions;
create trigger workout_sessions_client_id_fixed
  before update of client_id on public.workout_sessions
  for each row execute function public.workout_sessions_client_id_fixed();

drop trigger if exists member_daily_insert_ceiling on public.activation_events;
create trigger member_daily_insert_ceiling
  after insert on public.activation_events
  referencing new table as new_rows
  for each statement execute function public.member_daily_insert_ceiling_by_requester('20000');
