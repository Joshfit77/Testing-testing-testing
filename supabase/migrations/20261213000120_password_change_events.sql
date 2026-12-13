-- Migration 120: record every password change, so a password not set through the reset email's link can't be used
-- to delete the account straight away.
--
-- The app lets a member choose a new password only from a session that a reset email's link opened in the last 30
-- minutes (updatePasswordAction). A password can also be changed outside the app (through the auth server itself),
-- and Profile > Delete account checks only the password. So a password changed outside the reset link can't be used
-- to delete the account for 24 hours.
--
-- 1. public.password_change_events: one row per change of auth.users.encrypted_password, written by a trigger in the
--    same transaction as the change, whoever made it. Service role only: no member grants or policies.
-- 2. The app marks the change it just made from a reset link (confirm_password_change_by_reset_link, service role).
-- 3. password_change_hold_until(user): when the latest change was not made through the reset link, the time 24 hours
--    after it; null otherwise. deleteAccountAction refuses deletion until then. A later change through the reset link
--    lifts the hold (the member has shown they hold the inbox).
--
-- Rows go with the account (on delete cascade). Nothing existing is changed.
--
-- Rollback:
--   drop trigger if exists on_auth_user_password_changed on auth.users;
--   drop function if exists public.record_password_change();
--   drop function if exists public.confirm_password_change_by_reset_link(uuid);
--   drop function if exists public.password_change_hold_until(uuid, integer);
--   drop table if exists public.password_change_events;

create table if not exists public.password_change_events (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  changed_at timestamptz not null default now(),
  via_reset_link boolean not null default false,
  confirmed_at timestamptz
);
create index if not exists password_change_events_user_idx on public.password_change_events (user_id, changed_at desc, id desc);

alter table public.password_change_events enable row level security;
-- No policies: members neither read nor write these rows. The server reads them with the service role.
revoke all on table public.password_change_events from public, anon, authenticated;
grant select, insert, update, delete on table public.password_change_events to service_role;

create or replace function public.record_password_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.password_change_events (user_id) values (new.id);
  return null;
end;
$$;
revoke all on function public.record_password_change() from public, anon, authenticated;

drop trigger if exists on_auth_user_password_changed on auth.users;
create trigger on_auth_user_password_changed
  after update of encrypted_password on auth.users
  for each row
  when (old.encrypted_password is distinct from new.encrypted_password)
  execute function public.record_password_change();

-- The app calls this right after it set a new password from a reset-link session: the change it just made is the
-- member's latest one, recorded moments ago.
create or replace function public.confirm_password_change_by_reset_link(p_user_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id bigint;
begin
  select e.id into v_id
  from public.password_change_events e
  where e.user_id = p_user_id and e.changed_at > now() - interval '5 minutes'
  order by e.changed_at desc, e.id desc
  limit 1;
  if v_id is null then
    return false;
  end if;
  update public.password_change_events set via_reset_link = true, confirmed_at = now() where id = v_id;
  return true;
end;
$$;
revoke all on function public.confirm_password_change_by_reset_link(uuid) from public, anon, authenticated;
grant execute on function public.confirm_password_change_by_reset_link(uuid) to service_role;

create or replace function public.password_change_hold_until(p_user_id uuid, p_hours integer default 24)
returns timestamptz
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when not latest.via_reset_link and latest.changed_at + make_interval(hours => p_hours) > now()
      then latest.changed_at + make_interval(hours => p_hours)
  end
  from (
    select e.changed_at, e.via_reset_link
    from public.password_change_events e
    where e.user_id = p_user_id
    order by e.changed_at desc, e.id desc
    limit 1
  ) latest
$$;
revoke all on function public.password_change_hold_until(uuid, integer) from public, anon, authenticated;
grant execute on function public.password_change_hold_until(uuid, integer) to service_role;

comment on table public.password_change_events is
  'One row per password change (trigger on auth.users, migration 120). via_reset_link is set by the app for changes made from a reset email link. Service role only.';
