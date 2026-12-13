-- Migration 130: open invites stay at five even within one request; invites, reading journeys and blocks get the
-- daily insert ceiling.
--
-- Open invites. A member may hold at most five unused, unexpired invite codes for accountability partners and five
-- invite links for friends (accountability_can_invite() and friends_can_invite(), migrations 067 and 091). Those
-- checks sit in the tables' insert policies, and a policy is evaluated against the state of the table when the
-- statement started: one statement that inserted many rows at once passed the check for every row. A row-level
-- BEFORE INSERT trigger on each table now counts the inviter's open invites again for every new open invite, after
-- taking a per-member lock (so two requests at once take turns), and refuses the row when five are already open
-- ('invite_limit'). Rows added earlier in the same statement are counted. It applies to every writer, the server
-- included. Members have INSERT on two columns of these tables (inviter_id, code), so they can add rows directly.
--
-- Daily ceiling (migration 129's member_daily_insert_ceiling_by_requester, counted against the member making the
-- request, so rows written for them by a server function they call are counted too):
--   accountability_invites    500 a day   (the app makes one per tap, and at most five are open at once)
--   friend_invites            500 a day   (as above)
--   faith_journeys            500 a day   (faith_journey_enroll adds one per journey started; each start ends the
--                                          previous journey, so a member starts a handful at most)
--   faith_journey_attempts  5,000 a day   (one when a journey starts, one more each time a missed day restarts it;
--                                          settling after a long absence adds several in one request)
--   user_blocks             1,000 a day   (block_user adds one per account blocked)
-- The scheduled settling job (pg_cron) and the server are not counted. A request past the ceiling is refused as a
-- whole ('daily_insert_limit'). Counts share public.member_daily_insert_counts with migrations 125 and 129.
--
-- Nothing existing is changed or removed: no rows are touched, and the new counts start at zero.
--
-- Rollback:
--   drop trigger if exists accountability_invites_open_limit on public.accountability_invites;
--   drop trigger if exists friend_invites_open_limit on public.friend_invites;
--   drop function if exists public.member_open_invite_limit();
--   do $$ declare t text; begin
--     foreach t in array array['accountability_invites','friend_invites','faith_journeys','faith_journey_attempts',
--       'user_blocks'] loop
--       execute format('drop trigger if exists member_daily_insert_ceiling on public.%I', t);
--     end loop; end $$;

create or replace function public.member_open_invite_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_open integer;
begin
  -- Only a new open invite counts towards the limit.
  if new.used_at is not null or new.expires_at <= now() then
    return new;
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('open_invites:' || tg_table_name || ':' || new.inviter_id::text, 0));
  if tg_table_name = 'accountability_invites' then
    select count(*)::integer into v_open from public.accountability_invites i
    where i.inviter_id = new.inviter_id and i.used_at is null and i.expires_at > now();
  elsif tg_table_name = 'friend_invites' then
    select count(*)::integer into v_open from public.friend_invites i
    where i.inviter_id = new.inviter_id and i.used_at is null and i.expires_at > now();
  else
    raise exception 'member_open_invite_limit: not an invite table: %', tg_table_name;
  end if;
  if v_open >= 5 then
    raise exception 'invite_limit: at most 5 open invites' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
revoke all on function public.member_open_invite_limit() from public, anon, authenticated;

drop trigger if exists accountability_invites_open_limit on public.accountability_invites;
create trigger accountability_invites_open_limit before insert on public.accountability_invites
  for each row execute function public.member_open_invite_limit();
drop trigger if exists friend_invites_open_limit on public.friend_invites;
create trigger friend_invites_open_limit before insert on public.friend_invites
  for each row execute function public.member_open_invite_limit();

do $$
declare
  r record;
begin
  for r in
    select * from (values
      ('accountability_invites', 500), ('friend_invites', 500), ('faith_journeys', 500),
      ('faith_journey_attempts', 5000), ('user_blocks', 1000)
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

comment on function public.member_open_invite_limit() is
  'At most 5 open invites per member, counted again for every new row (migration 130).';
