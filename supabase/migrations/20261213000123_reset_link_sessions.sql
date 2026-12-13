-- Migration 123: remember which sign-in sessions were opened by a password reset email's link.
--
-- The app lets a member choose a new password only from a session an emailed link opened in the last 30 minutes, and
-- a password set that way can be used to delete the account straight away (migration 120). The auth server marks
-- every emailed-link session the same way (reset, sign-up confirmation and sign-in links alike), so it can't tell the
-- app which kind of link opened a session. The app now records the session itself when a reset link is redeemed
-- (/auth/confirm with type=recovery, or the code exchange for a reset), and only such a session may set a password.
--
-- public.password_reset_link_sessions: one row per session (the access token's session_id) opened by a reset link.
-- Service role only: no member grants or policies. Rows go with the account (on delete cascade); a member's rows older
-- than a day are removed when a new one is recorded. Nothing existing is changed.
--
-- Rollback:
--   drop function if exists public.record_reset_link_session(uuid, uuid);
--   drop function if exists public.reset_link_session_open(uuid, uuid, integer);
--   drop table if exists public.password_reset_link_sessions;

create table if not exists public.password_reset_link_sessions (
  session_id uuid primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  opened_at timestamptz not null default now()
);
create index if not exists password_reset_link_sessions_user_idx on public.password_reset_link_sessions (user_id, opened_at desc);

alter table public.password_reset_link_sessions enable row level security;
-- No policies: members neither read nor write these rows.
revoke all on table public.password_reset_link_sessions from public, anon, authenticated;
grant select, insert, update, delete on table public.password_reset_link_sessions to service_role;

create or replace function public.record_reset_link_session(p_user_id uuid, p_session_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_user_id is null or p_session_id is null then
    return;
  end if;
  delete from public.password_reset_link_sessions where user_id = p_user_id and opened_at < now() - interval '1 day';
  insert into public.password_reset_link_sessions (session_id, user_id) values (p_session_id, p_user_id)
  on conflict (session_id) do update set opened_at = now() where public.password_reset_link_sessions.user_id = excluded.user_id;
end;
$$;
revoke all on function public.record_reset_link_session(uuid, uuid) from public, anon, authenticated;
grant execute on function public.record_reset_link_session(uuid, uuid) to service_role;

-- True when this session of this member was opened by a reset link within the last p_minutes minutes.
create or replace function public.reset_link_session_open(p_user_id uuid, p_session_id uuid, p_minutes integer default 30)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.password_reset_link_sessions s
    where s.session_id = p_session_id and s.user_id = p_user_id
      and s.opened_at > now() - make_interval(mins => p_minutes)
  )
$$;
revoke all on function public.reset_link_session_open(uuid, uuid, integer) from public, anon, authenticated;
grant execute on function public.reset_link_session_open(uuid, uuid, integer) to service_role;

comment on table public.password_reset_link_sessions is
  'Sessions opened by a password reset email link (migration 123); only these may set a new password in the app. Service role only.';
