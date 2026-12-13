-- Migration 133: finishing a workout no longer reads every set the member has ever logged.
--
-- First-workout activation records (migration 051) are written by the workout_sessions_activation_write trigger. When
-- a workout becomes completed, activation_on_workout_write() checks whether it has a completed set, so a workout logged
-- entirely offline still records its first set. That check was one query joining the member's sets to this workout's
-- exercises. When the planner's row estimates for the member were stale (a member who has just logged many workouts),
-- it chose to read every set the member owns and match them against this workout's exercises, so each finish, and each
-- workout saved already finished, took longer the more the member had logged. Measured on the local database in a
-- rolled-back transaction: 100 finishes took 75 ms with no history and 404 ms after 1,100 earlier workouts (3,300
-- sets); 100 workouts saved already finished took 36 ms rising to 177 ms. A batch of imported history then ran past
-- the 8-second statement limit.
--
--   * The check now walks this workout's own exercises (workout_exercises_session_idx) and looks up each one's
--     completed sets by workout_sets_exercise_idx, stopping at the first. Neither query names the member, so no
--     by-member index can look like the cheaper start. The old query required the set to be the member's; the new
--     one requires the exercise to be the member's (compared in the loop). Row security (migration 002) lets a member
--     add or change a set only with their own id and only under their own exercise, so for every row a member can
--     write the two checks agree. Same measurements after: 19 to 33 ms per 100 finishes and 16 to 35 ms per 100
--     saved-finished workouts, flat with history.
--   * The records written are unchanged: the same events, sources, times and conflict handling, in the same cases
--     (the same 1,200 of each event on the measurement above, before and after).
--
-- Only the function body changes. The trigger, its events, the function's owner, security definer, search_path and
-- grants (execute revoked from API roles in migration 117; create or replace keeps them, and it is revoked again
-- below) are unchanged. No rows are touched.
--
-- Rollback: re-run the create or replace from migration 20261103000051_activation_events.sql (the function only).

create or replace function public.activation_on_workout_write()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_exercise uuid;
  v_owner uuid;
  v_has_set boolean := false;
begin
  if tg_op = 'INSERT' then
    perform public.activation_record(new.user_id, 'workout_started', new.client_id, public.activation_clamp_start(new.started_at), case when new.draft is not null then 'sync' else 'finish' end);
  end if;
  if new.status = 'in_progress' and public.activation_has_completed_set(new.draft)
     and (tg_op = 'INSERT' or not public.activation_has_completed_set(old.draft)) then
    perform public.activation_record(new.user_id, 'set_completed', new.client_id, now(), 'sync');
  end if;
  if new.status = 'completed' and (tg_op = 'INSERT' or old.status is distinct from 'completed') then
    -- Finished without the server ever seeing a completed set (a workout logged entirely offline): the first set is
    -- known only to have happened by the finish. One lookup per exercise of this workout (workout_exercises_session_idx),
    -- each by workout_sets_exercise_idx. A single join here let the planner read every set the member owns when its row
    -- estimates for the member were stale, so finishing a workout grew slower with the member's history. The owner is
    -- compared in the loop, not in either query, so no by-member index is ever the cheaper-looking start; row security
    -- lets a member write sets only with their own id under their own exercises (migration 002).
    for v_exercise, v_owner in select e.id, e.user_id from public.workout_exercises e where e.session_id = new.id loop
      if v_owner = new.user_id
         and exists (select 1 from public.workout_sets s
                     where s.workout_exercise_id = v_exercise and s.completed) then
        v_has_set := true;
        exit;
      end if;
    end loop;
    if v_has_set then
      perform public.activation_record(new.user_id, 'set_completed', new.client_id, least(coalesce(new.ended_at, now()), now()), 'finish');
    end if;
    perform public.activation_record(new.user_id, 'workout_completed', new.client_id, least(coalesce(new.ended_at, now()), now()), 'finish');
  end if;
  return null;
end;
$$;
revoke execute on function public.activation_on_workout_write() from public, anon, authenticated;
