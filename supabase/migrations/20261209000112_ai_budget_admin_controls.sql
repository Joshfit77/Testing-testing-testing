-- Migration 112: the app-wide AI budget's administrative controls, paid-only member counts and the emergency stop
-- (Phase 5, founder decision 4 of 9 December 2026; docs/phase-5/APP-WIDE-AI-BUDGET.md). Additive only: nothing here
-- changes what the app spends until an administrator AND the deployment owner both act, and with no settings row (the
-- state this migration leaves) every request is limited exactly as before.
--
-- 1. count_ai_budget_members_by_source(): the members the scaled budget covers, split by where their AI comes from.
--
--      paid_members     a Pro entitlement in force backed by a payment: a Stripe Pro subscription that is active or
--                       past due (not a trial, not revoked), or a production (not sandbox) App Store / Google Play Pro
--                       purchase in force that is not a free trial and not refunded; plus kept legacy AI terms
--                       (migration 022) on a Stripe subscription that is active or past due.
--      granted_members  everyone else the AI is given to without a payment: admin grants, Stripe and store free
--                       trials, sandbox purchases, legacy terms on a trialing subscription, and accounts on the live AI
--                       tester list (migration 107). The budget counts these only up to a cap the founder sets.
--      free_ai_members  other members who used AI this calendar month (UTC), counted up to a cap the founder sets.
--
--    Each count is the month's highest (kept in ai_budget_member_counts_by_source), as in migration 110, whose
--    count_ai_budget_members() is left unchanged. Counts only: no member is identified. Server (service role) only.
--
-- 2. ai_budget_settings: one row of administrator settings (mode, hard cap, utilisation, the two caps, the emergency
--    stop). No row means "not set": the server then uses the environment's values, which by default is today's fixed
--    budget. The server never lets a value here go past the deployment's own ceilings (environment variables the owner
--    sets): the hard cap here is used only up to AI_GLOBAL_HARD_CAP_USD, and without that variable scaled mode stays
--    off whatever this row says. The CHECK constraints are the absolute bounds; the server's are tighter.
--    Administrators (is_admin(): role admin AND a session verified with a second factor, migration 085) can read it;
--    members cannot read or write it; changes go only through the two functions below.
--
-- 3. ai_budget_settings_audit: every change, append-only (who, when, the old and new values, the reason given).
--
-- 4. The emergency stop: a trigger on ai_usage_events refuses every new AI reservation while the stop is on
--    ('ai_emergency_stop'), in the same transaction as the reservation, so it takes effect on the next request on
--    every server with no cache in between. Requests already running finish (at most the in-flight window, 180 s).
--
-- Roll back:
--   drop trigger if exists ai_usage_events_emergency_stop on public.ai_usage_events;
--   drop function if exists public.ai_emergency_stop_guard();
--   drop function if exists public.admin_set_ai_emergency_stop(boolean, text);
--   drop function if exists public.admin_set_ai_budget_settings(text, numeric, numeric, integer, integer, text, bigint);
--   drop table if exists public.ai_budget_settings_audit;   -- (its append-only triggers go with it)
--   drop function if exists public.ai_budget_settings_audit_append_only();
--   drop table if exists public.ai_budget_settings;
--   drop function if exists public.count_ai_budget_members_by_source();
--   drop table if exists public.ai_budget_member_counts_by_source;

-- ------------------------------------------------------------------------------------- 1. paid-only member counts
create table if not exists public.ai_budget_member_counts_by_source (
  month date primary key check (extract(day from month) = 1),
  paid_members integer not null default 0 check (paid_members >= 0),
  granted_members integer not null default 0 check (granted_members >= 0),
  free_ai_members integer not null default 0 check (free_ai_members >= 0),
  updated_at timestamptz not null default now()
);
comment on table public.ai_budget_member_counts_by_source is 'Highest number of paying members, members given AI without a payment, and Free members who used AI, in each month (counts only). Written by count_ai_budget_members_by_source(); server only.';
alter table public.ai_budget_member_counts_by_source enable row level security;
-- No policies: members' and administrators' sessions cannot read or write it; the server (service role) can.
revoke all on table public.ai_budget_member_counts_by_source from public, anon, authenticated;

create or replace function public.count_ai_budget_members_by_source()
returns table (paid_members integer, granted_members integer, free_ai_members integer, month date)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_month date := date_trunc('month', now() at time zone 'utc')::date;
  v_paid integer;
  v_granted integer;
  v_free integer;
begin
  with pro as (
    select e.user_id
      from public.user_entitlements e
     where e.plan = 'pro' and (e.valid_until is null or e.valid_until > now())
  ), legacy as (
    -- Kept AI terms from before the October 2026 plan change, by has_ai_coach()'s rule (migrations 047 and 110).
    select t.user_id, s.status
      from public.legacy_plan_terms t
      join public.subscriptions s on s.stripe_subscription_id = t.stripe_subscription_id
     where t.ai_monthly_limit > 0
       and (t.ends_at is null or t.ends_at > now())
       and s.plan = t.plan
       and s.status in ('active', 'trialing', 'past_due')
       and s.access_revoked_at is null
       and (s.current_period_end is null or s.current_period_end > now())
  ), paid as (
    select p.user_id
      from pro p
     where exists (
             select 1 from public.subscriptions s
              where s.user_id = p.user_id and s.plan = 'pro'
                and s.status in ('active', 'past_due') and s.access_revoked_at is null)
        or exists (
             select 1 from public.store_subscriptions r
              where r.user_id = p.user_id and r.plan = 'pro'
                and r.store in ('app_store', 'play_store')
                and not r.is_sandbox
                and r.refunded_at is null
                and coalesce(r.period_type, 'normal') <> 'trial'
                and (r.expires_at is null or r.expires_at > now() or r.grace_period_expires_at > now()))
    union
    select l.user_id from legacy l where l.status in ('active', 'past_due')
  ), granted as (
    (select p.user_id from pro p
     union
     select l.user_id from legacy l
     union
     select t.user_id from public.ai_live_testers t where t.expires_at is null or t.expires_at > now())
    except
    select x.user_id from paid x
  )
  select (select count(*) from paid)::integer,
         (select count(*) from granted)::integer,
         (select count(distinct u.user_id)
            from public.ai_usage_events u
           where u.created_at >= v_month::timestamp at time zone 'utc'
             and not exists (select 1 from paid x where x.user_id = u.user_id)
             and not exists (select 1 from granted g where g.user_id = u.user_id))::integer
    into v_paid, v_granted, v_free;

  insert into public.ai_budget_member_counts_by_source as c (month, paid_members, granted_members, free_ai_members)
    values (v_month, v_paid, v_granted, v_free)
    on conflict on constraint ai_budget_member_counts_by_source_pkey do update
      set paid_members = greatest(c.paid_members, excluded.paid_members),
          granted_members = greatest(c.granted_members, excluded.granted_members),
          free_ai_members = greatest(c.free_ai_members, excluded.free_ai_members),
          updated_at = now();

  return query
    select c.paid_members, c.granted_members, c.free_ai_members, c.month
      from public.ai_budget_member_counts_by_source c where c.month = v_month;
end;
$$;
revoke all on function public.count_ai_budget_members_by_source() from public, anon, authenticated;
grant execute on function public.count_ai_budget_members_by_source() to service_role;

-- ------------------------------------------------------------------------------------------- 2. the settings row
create table if not exists public.ai_budget_settings (
  -- One row only.
  id boolean primary key default true check (id),
  mode text not null default 'fixed' check (mode in ('fixed', 'scaled')),
  -- Null: not set here (the deployment's AI_GLOBAL_HARD_CAP_USD applies). Never used above that variable.
  hard_cap_usd numeric(12, 2) check (hard_cap_usd >= 0 and hard_cap_usd <= 1000000),
  -- The authorised utilisation factor u (null: the deployment's AI_GLOBAL_BUDGET_HEADROOM, else 1.2).
  utilisation numeric(6, 3) check (utilisation >= 1 and utilisation <= 10),
  -- T_cap: how many members given AI without a payment the budget covers (null: the default, 0).
  granted_cap integer check (granted_cap >= 0 and granted_cap <= 100000),
  -- N_free_cap: how many Free members who used AI the budget covers (null: the default).
  free_cap integer check (free_cap >= 0 and free_cap <= 1000000),
  -- On: every new AI request is refused, for everyone (trigger below).
  emergency_stop boolean not null default false,
  -- Bumped on every change; a change sent against an older version is refused (no lost update).
  version bigint not null default 0 check (version >= 0),
  updated_at timestamptz not null default now(),
  -- The administrator who made the last change; set to null when that account is deleted (as biblical_ai_sources).
  updated_by uuid references auth.users (id) on delete set null
);
comment on table public.ai_budget_settings is 'Administrator settings for the app-wide AI budget (one row; none = the deployment defaults). Bounded by the deployment''s environment ceilings on the server. Changed only through admin_set_ai_budget_settings / admin_set_ai_emergency_stop, each audited.';
alter table public.ai_budget_settings enable row level security;
revoke all on table public.ai_budget_settings from public, anon, authenticated;
grant select on table public.ai_budget_settings to authenticated;
create policy ai_budget_settings_admin_read on public.ai_budget_settings for select to authenticated using ((select public.is_admin()));

-- ------------------------------------------------------------------------------------------------- 3. the audit
create table if not exists public.ai_budget_settings_audit (
  id bigint generated always as identity primary key,
  changed_at timestamptz not null default now(),
  -- The administrator's user id. The record outlives the account, but not the ID: set to null when that account is
  -- deleted (as admin_audit_logs.actor_id and biblical_ai_source_audit.changed_by), so a deleted admin is named nowhere.
  changed_by uuid references auth.users (id) on delete set null,
  action text not null check (action in ('settings', 'emergency_stop')),
  -- Null when the change created the settings row.
  old_values jsonb,
  new_values jsonb not null,
  reason text not null check (char_length(btrim(reason)) between 5 and 500)
);
create index if not exists ai_budget_settings_audit_changed_idx on public.ai_budget_settings_audit (changed_at desc);
comment on table public.ai_budget_settings_audit is 'Every change to ai_budget_settings: who, when, old and new values, and the reason. Append-only.';
alter table public.ai_budget_settings_audit enable row level security;
revoke all on table public.ai_budget_settings_audit from public, anon, authenticated;
grant select on table public.ai_budget_settings_audit to authenticated;
create policy ai_budget_settings_audit_admin_read on public.ai_budget_settings_audit for select to authenticated using ((select public.is_admin()));
-- Append-only, for the server too.
revoke update, delete, truncate on table public.ai_budget_settings_audit from service_role;

create or replace function public.ai_budget_settings_audit_append_only()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  -- The one change allowed: account deletion nulling changed_by (the foreign key above), with nothing else altered.
  -- (Nested, so a DELETE or TRUNCATE never reads a row variable it doesn't have.)
  if tg_op = 'UPDATE' then
    if old.changed_by is not null and new.changed_by is null
       and (to_jsonb(new) - 'changed_by') = (to_jsonb(old) - 'changed_by') then
      return new;
    end if;
  end if;
  raise exception 'ai_budget_settings_audit is append-only' using errcode = '42501';
end;
$$;
revoke all on function public.ai_budget_settings_audit_append_only() from public, anon, authenticated;
drop trigger if exists ai_budget_settings_audit_no_change on public.ai_budget_settings_audit;
create trigger ai_budget_settings_audit_no_change before update or delete on public.ai_budget_settings_audit
  for each row execute function public.ai_budget_settings_audit_append_only();
drop trigger if exists ai_budget_settings_audit_no_truncate on public.ai_budget_settings_audit;
create trigger ai_budget_settings_audit_no_truncate before truncate on public.ai_budget_settings_audit
  for each statement execute function public.ai_budget_settings_audit_append_only();

-- ---------------------------------------------------------------------------------------- the two write functions
-- Called with the administrator's own session: is_admin() (role admin and aal2) is checked here, and auth.uid() is
-- recorded. The row is locked for the change, so two administrators saving at once are applied one after the other;
-- a change made against an older version than the row now has is refused ('ai_budget_settings_stale').

create or replace function public.admin_set_ai_budget_settings(
  p_mode text,
  p_hard_cap_usd numeric,
  p_utilisation numeric,
  p_granted_cap integer,
  p_free_cap integer,
  p_reason text,
  p_expected_version bigint
)
returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_created boolean := false;
  v_old public.ai_budget_settings;
  v_new public.ai_budget_settings;
begin
  if v_actor is null or not public.is_admin() then
    raise exception 'ai_budget_not_admin' using errcode = '42501';
  end if;
  if p_reason is null or char_length(btrim(p_reason)) not between 5 and 500 then
    raise exception 'ai_budget_reason_required' using errcode = '22023';
  end if;
  if p_mode is null or p_mode not in ('fixed', 'scaled') then
    raise exception 'ai_budget_invalid_mode' using errcode = '22023';
  end if;

  insert into public.ai_budget_settings (id) values (true) on conflict (id) do nothing returning true into v_created;
  select * into v_old from public.ai_budget_settings where id for update;
  if p_expected_version is null or v_old.version <> p_expected_version then
    raise exception 'ai_budget_settings_stale' using errcode = 'P0001';
  end if;

  update public.ai_budget_settings
     set mode = p_mode,
         hard_cap_usd = p_hard_cap_usd,
         utilisation = p_utilisation,
         granted_cap = p_granted_cap,
         free_cap = p_free_cap,
         version = version + 1,
         updated_at = now(),
         updated_by = v_actor
   where id
   returning * into v_new;

  insert into public.ai_budget_settings_audit (changed_by, action, old_values, new_values, reason)
    values (v_actor, 'settings', case when coalesce(v_created, false) then null else to_jsonb(v_old) - 'id' end, to_jsonb(v_new) - 'id', btrim(p_reason));
  return v_new.version;
end;
$$;
revoke all on function public.admin_set_ai_budget_settings(text, numeric, numeric, integer, integer, text, bigint) from public, anon;
grant execute on function public.admin_set_ai_budget_settings(text, numeric, numeric, integer, integer, text, bigint) to authenticated;

-- The emergency stop on or off. No version check: stopping must always work, whatever else changed.
create or replace function public.admin_set_ai_emergency_stop(p_stop boolean, p_reason text)
returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_created boolean := false;
  v_old public.ai_budget_settings;
  v_new public.ai_budget_settings;
begin
  if v_actor is null or not public.is_admin() then
    raise exception 'ai_budget_not_admin' using errcode = '42501';
  end if;
  if p_stop is null then
    raise exception 'ai_budget_invalid_stop' using errcode = '22023';
  end if;
  if p_reason is null or char_length(btrim(p_reason)) not between 5 and 500 then
    raise exception 'ai_budget_reason_required' using errcode = '22023';
  end if;

  insert into public.ai_budget_settings (id) values (true) on conflict (id) do nothing returning true into v_created;
  select * into v_old from public.ai_budget_settings where id for update;
  update public.ai_budget_settings
     set emergency_stop = p_stop, version = version + 1, updated_at = now(), updated_by = v_actor
   where id
   returning * into v_new;

  insert into public.ai_budget_settings_audit (changed_by, action, old_values, new_values, reason)
    values (v_actor, 'emergency_stop', case when coalesce(v_created, false) then null else to_jsonb(v_old) - 'id' end, to_jsonb(v_new) - 'id', btrim(p_reason));
  return v_new.version;
end;
$$;
revoke all on function public.admin_set_ai_emergency_stop(boolean, text) from public, anon;
grant execute on function public.admin_set_ai_emergency_stop(boolean, text) to authenticated;

-- ------------------------------------------------------------------------------------------ 4. the emergency stop
-- Every AI request is reserved by inserting its ai_usage_events row (reserve_ai_usage). While the stop is on, that
-- insert, and so the reservation, is refused. A missing settings row means "not stopped", as a missing kill-switch
-- flag means "on"; the check reads the same database the reservation writes, so it can never be skipped because the
-- settings could not be read: if they cannot be read, neither can the reservation be made.
create or replace function public.ai_emergency_stop_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if exists (select 1 from public.ai_budget_settings s where s.id and s.emergency_stop) then
    raise exception 'ai_emergency_stop' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
revoke all on function public.ai_emergency_stop_guard() from public, anon, authenticated;
drop trigger if exists ai_usage_events_emergency_stop on public.ai_usage_events;
create trigger ai_usage_events_emergency_stop before insert on public.ai_usage_events
  for each row execute function public.ai_emergency_stop_guard();
