-- Migration 114: failed AI requests: system failures never cost a member, outages never count, abuse is bounded.
--
-- Founder approval, 11 December 2026: "Implement failed-request abuse protection, but distinguish genuine technical
-- failures, provider outages and intentional abuse. Legitimate subscribers should not lose their paid AI allowance
-- because of a system failure." Design: docs/phase-5/LIMITS-TIMEOUT-BILLING-2026-12-11.md section 2 (10 a day, counted
-- past it but never refused, unbilled failures never counted, an operator setting for provider incidents), extended as
-- below. Operator guide: docs/phase-5/FAILED-REQUEST-PROTECTION.md.
--
-- Every billed request that fails for the member is now recorded with what went wrong (failure_kind):
--   - The system's failures: timeout, unreadable (the reply could not be read), invalid_output (no usable answer or a
--     draft that failed the app's checks), provider_error (the provider failed after billing earlier rounds),
--     server_died, unknown. Never counted against the member's allowance. (Before this migration, coach drafts that
--     failed the checks, Biblical AI answers and studies with nothing usable, and holds left by a server that died were
--     charged to the member.)
--   - Failures the member's own request can cause: refused (the model declined), truncated (cut off at the output
--     limit), cancelled (stopped by the member). Given back, as before, for the first 10 in any 24 hours (the setting
--     free_failed_requests_per_day); from the 11th each one counts as an ordinary request (never refused).
--   - rerouted: a coach draft answered in chat because of a safety topic. Not a failure; never counted.
--   - provider_busy: the provider was overloaded, rate-limited or unreachable for the answer after only the app's own
--     small safety check had been billed. Recorded so the check's cost is kept, but never counted and never part of
--     the slow-down: an outage must not pause a member.
-- During a provider incident declared by an administrator (admin_set_ai_failure_incident, audited), failures the
-- member's request can cause are given back too and don't count toward the 10, the 20-photos limit, or the daily
-- slow-down counts below. The per-minute limit and the hourly slow-down still count them: a declared incident lifts
-- what members are charged, never the per-member bounds. ai_failure_incident() also reports a possible incident
-- detected automatically (in the last 15 minutes, at least 20 billed failures of the system's kind, at most 2 counted
-- per member so at least 10 members, making up at least 20% of the app's AI requests), for the admin page only: it
-- changes nothing by itself, since a few accounts working together could otherwise switch the bounds off.
-- Abuse through the system's kind of failure (requests built to fail) is bounded instead by a slow-down that pauses
-- that member's new requests (error ai_failures_slow_down; the server logs it for an operator), with nothing counted
-- against them: 10 in the last hour (any, incident or not), or, while no incident is declared, 30 in a day or $1.00 of
-- given-back charges in a day (the costly kinds, such as larger-model plan drafts, reach the money bound first).
-- Declaring an incident lifts the two daily bounds at once, including a pause already in force (an administrator's
-- lever for a real outage); the hourly bound stays. The automatic weekly report is never paused by the slow-down.
-- An automatic weekly report that the model declines or cuts off is the app's failure, never the member's.
-- Rows recorded before this migration (refusals, cut-off answers and cancels given back under migration 108) are
-- marked 'legacy' and count toward none of the new limits; they expire within 25 hours.
-- Failures the provider never billed (unreachable, overloaded, an error before any charge) are still not recorded;
-- once the small safety check was billed, an overloaded, rate-limited or unreachable provider is provider_busy.
--
-- Roll back (restores migration 108's behaviour):
--   drop function if exists public.release_ai_usage(uuid, bigint, text);
--   re-run release_ai_usage, reserve_ai_usage from migration 108 and claim_ai_request from migration 109;
--   drop function if exists public.admin_set_ai_failure_incident(integer, text);
--   drop function if exists public.ai_failure_incident();
--   alter table public.ai_returned_requests drop column if exists failure_class, drop column if exists failure_kind,
--     drop column if exists during_incident;
--   alter table public.ai_usage_events drop column if exists failure_kind;
--   alter table public.ai_budget_settings drop column if exists failure_incident_until,
--     drop column if exists free_failed_requests_per_day;
--   (the audit table's 'failure_incident' rows stay; its action check then needs 'failure_incident' kept)

-- ------------------------------------------------------------------------------------------------ 1. failure kinds
-- Rows already there were given back under migration 108 (mostly refusals, cut-off answers and cancels): 'legacy',
-- counted by none of the new limits. New rows always say what went wrong ('unknown' only if a caller doesn't).
alter table public.ai_returned_requests
  add column if not exists failure_kind text not null default 'legacy'
    check (failure_kind in ('timeout', 'unreadable', 'invalid_output', 'provider_error', 'server_died', 'unknown', 'refused', 'truncated', 'cancelled', 'rerouted', 'provider_busy', 'legacy')),
  add column if not exists during_incident boolean not null default false;
alter table public.ai_returned_requests alter column failure_kind set default 'unknown';
alter table public.ai_returned_requests
  add column if not exists failure_class text generated always as (
    case when failure_kind in ('refused', 'truncated', 'cancelled') then 'member' when failure_kind in ('rerouted', 'provider_busy', 'legacy') then 'none' else 'system' end
  ) stored;
comment on column public.ai_returned_requests.failure_kind is 'What went wrong (migration 114). refused/truncated/cancelled: the member''s request can cause it (class member); rerouted: not a failure, provider_busy: the provider was overloaded, rate-limited or unreachable after only the app''s small safety check was billed, legacy: given back before migration 114 (class none); the rest: the system''s (class system).';
comment on column public.ai_returned_requests.during_incident is 'Recorded during a provider incident declared by an administrator (migration 114): not counted toward the free failures, the 20 photos or the daily slow-down counts (still counted by the per-minute limit and the hourly slow-down).';

-- A failed request counted against the member (past the 10 a day) keeps its kind on its usage row.
alter table public.ai_usage_events
  add column if not exists failure_kind text
    check (failure_kind in ('refused', 'truncated', 'cancelled'));
comment on column public.ai_usage_events.failure_kind is 'Set when a failed request was counted against the member (migration 114: more than free_failed_requests_per_day failures their request could cause in 24 hours). Null for every ordinary request.';

-- ------------------------------------------------------------------------------------------------ 2. settings
alter table public.ai_budget_settings
  add column if not exists failure_incident_until timestamptz,
  add column if not exists free_failed_requests_per_day integer not null default 10
    check (free_failed_requests_per_day between 0 and 1000);
comment on column public.ai_budget_settings.failure_incident_until is 'A provider incident declared by an administrator lasts until this time (migration 114): failures are not charged to members and not counted toward the free failures, the 20 photos or the daily slow-down (the per-minute limit and the hourly slow-down still count them). Null: none declared.';
comment on column public.ai_budget_settings.free_failed_requests_per_day is 'Failures a member''s own request can cause (refused, truncated, cancelled) given back free in any 24 hours before each further one counts as an ordinary request (migration 114). Default 10.';

alter table public.ai_budget_settings_audit drop constraint if exists ai_budget_settings_audit_action_check;
alter table public.ai_budget_settings_audit add constraint ai_budget_settings_audit_action_check
  check (action in ('settings', 'emergency_stop', 'failure_incident'));

-- ------------------------------------------------------------------------------------------------ 3. incidents
-- 'manual' while an administrator's declaration lasts; 'automatic' when the last 15 minutes look like a provider
-- incident; null otherwise. Only 'manual' changes how failures are counted; 'automatic' is shown on the admin page, so
-- an administrator can check the provider and declare one. One member's failures count at most twice toward the 20,
-- so a few accounts can't make the signal by themselves.
create or replace function public.ai_failure_incident()
returns text
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_failures integer;
  v_members integer;
  v_requests integer;
begin
  if exists (select 1 from public.ai_budget_settings s where s.id and s.failure_incident_until > now()) then
    return 'manual';
  end if;
  select coalesce(sum(least(m.n, 2)), 0), count(*) into v_failures, v_members
    from (select count(*) as n from public.ai_returned_requests r
           where r.created_at >= now() - interval '15 minutes' and r.failure_class = 'system'
           group by r.user_id) m;
  if v_failures < 20 or v_members < 5 then
    return null;
  end if;
  select count(*) into v_requests from public.ai_usage_events e where e.created_at >= now() - interval '15 minutes';
  if v_failures * 100 >= (v_failures + v_requests) * 20 then
    return 'automatic';
  end if;
  return null;
end;
$$;
revoke all on function public.ai_failure_incident() from public, anon, authenticated;
grant execute on function public.ai_failure_incident() to service_role;

-- Declare a provider incident for p_hours (1 to 72), or end one (0). Administrators only, with a reason; audited.
create or replace function public.admin_set_ai_failure_incident(p_hours integer, p_reason text)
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
  if p_hours is null or p_hours < 0 or p_hours > 72 then
    raise exception 'ai_budget_invalid_incident' using errcode = '22023';
  end if;
  if p_reason is null or char_length(btrim(p_reason)) not between 5 and 500 then
    raise exception 'ai_budget_reason_required' using errcode = '22023';
  end if;

  insert into public.ai_budget_settings (id) values (true) on conflict (id) do nothing returning true into v_created;
  select * into v_old from public.ai_budget_settings where id for update;
  update public.ai_budget_settings
     set failure_incident_until = case when p_hours = 0 then null else now() + make_interval(hours => p_hours) end,
         version = version + 1, updated_at = now(), updated_by = v_actor
   where id
   returning * into v_new;

  insert into public.ai_budget_settings_audit (changed_by, action, old_values, new_values, reason)
    values (v_actor, 'failure_incident', case when coalesce(v_created, false) then null else to_jsonb(v_old) - 'id' end, to_jsonb(v_new) - 'id', btrim(p_reason));
  return v_new.version;
end;
$$;
revoke all on function public.admin_set_ai_failure_incident(integer, text) from public, anon;
grant execute on function public.admin_set_ai_failure_incident(integer, text) to authenticated;

-- ------------------------------------------------------------------------------------------------ 4. release_ai_usage
-- As in 108, plus what went wrong (p_failure_kind; null reads as 'unknown', the system's) and the decision to give the
-- request back or count it, made here under the member's lock so two failures finishing together can't both be free
-- past the limit. The lock order is the reserve's: the member, then (inside the settle functions) the app. A counted
-- request lets go of its request id (migration 109), so a retry with the same id can never give it back as one whose
-- server died. The automatic weekly report is never the member's doing: a refusal or cut-off there is recorded as the
-- system's (invalid_output).
-- Returns the budget alerts the charge crossed (outcome 'alert'), then one row: 'given_back' or 'counted'. Nothing when
-- the hold was already closed.
drop function if exists public.release_ai_usage(uuid, bigint);
create or replace function public.release_ai_usage(p_usage_id uuid, p_charge_micros bigint default 0, p_failure_kind text default null)
returns table (outcome text, period text, threshold integer, spent_micros bigint, budget_micros bigint)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_reserved bigint;
  v_created timestamptz;
  v_user uuid;
  v_kind text;
  v_charge bigint := greatest(coalesce(p_charge_micros, 0), 0);
  v_failure text := coalesce(p_failure_kind, 'unknown');
  v_member_caused boolean;
  v_incident boolean;
  v_free integer;
  v_outcome text := 'given_back';
begin
  if v_failure not in ('timeout', 'unreadable', 'invalid_output', 'provider_error', 'server_died', 'unknown', 'refused', 'truncated', 'cancelled', 'rerouted', 'provider_busy') then
    raise exception 'release_ai_usage: unknown failure kind %', v_failure using errcode = '22023';
  end if;
  select e.user_id, e.kind into v_user, v_kind from public.ai_usage_events e where e.id = p_usage_id and e.finalized_at is null;
  if not found then
    return;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('ai_usage:' || v_user::text, 0));

  if v_kind = 'weekly_report' and v_failure in ('refused', 'truncated', 'cancelled') then
    v_failure := 'invalid_output';
  end if;
  v_member_caused := v_failure in ('refused', 'truncated', 'cancelled');
  -- Only an administrator's declaration: an automatic signal could be raised by a few accounts working together.
  v_incident := v_charge > 0 and v_failure <> 'rerouted' and coalesce(public.ai_failure_incident() = 'manual', false);
  if v_charge > 0 and v_member_caused and not v_incident then
    select s.free_failed_requests_per_day into v_free from public.ai_budget_settings s where s.id;
    if (select count(*) from public.ai_returned_requests r
          where r.user_id = v_user and r.created_at >= now() - interval '24 hours'
            and r.failure_class = 'member' and not r.during_incident) >= coalesce(v_free, 10) then
      v_outcome := 'counted';
    end if;
  end if;

  if v_outcome = 'counted' then
    -- Counted as an ordinary request: closed at what the provider billed, as finalize_ai_usage closes one.
    update public.ai_usage_events e set cost_micros = v_charge, finalized_at = now(), failure_kind = v_failure, request_id = null
      where e.id = p_usage_id and e.finalized_at is null
      returning e.reserved_micros, e.created_at into v_reserved, v_created;
  else
    delete from public.ai_usage_events e where e.id = p_usage_id and e.finalized_at is null
      returning e.reserved_micros, e.created_at, e.kind into v_reserved, v_created, v_kind;
  end if;
  if not found then
    return;
  end if;
  if v_outcome = 'given_back' and v_charge > 0 then
    insert into public.ai_returned_requests (user_id, kind, charge_micros, created_at, failure_kind, during_incident)
      values (v_user, v_kind, v_charge, v_created, v_failure, v_incident);
  end if;
  return query
    select 'alert'::text, m.period, m.threshold, m.spent_micros, m.budget_micros from (
      select 'month'::text as period, mm.threshold, mm.spent_micros, mm.budget_micros
        from public.ai_budget_settle(date_trunc('month', v_created at time zone 'utc')::date, v_reserved, v_charge) mm
      union all
      select d.period, d.threshold, d.spent_micros, d.budget_micros
        from public.ai_budget_day_settle((v_created at time zone 'utc')::date, v_reserved, v_charge) d
    ) m;
  return query select v_outcome, null::text, null::integer, null::bigint, null::bigint;
end;
$$;
revoke all on function public.release_ai_usage(uuid, bigint, text) from public, anon, authenticated;
grant execute on function public.release_ai_usage(uuid, bigint, text) to service_role;

-- ------------------------------------------------------------------------------------------------ 5. reserve_ai_usage
-- As in 108, with: the 20-photos count only photos the member's request caused to fail (outside a declared incident);
-- the slow-down above; and holds left by a server that died are given back. The per-minute count includes every
-- request given back, incident or not.
create or replace function public.reserve_ai_usage(
  p_user_id uuid,
  p_kind text,
  p_tier text,
  p_chat_limit integer,
  p_plan_limit integer,
  p_smart_limit integer,
  p_per_minute integer,
  p_estimate_micros bigint,
  p_user_budget_micros bigint,
  p_global_budget_micros bigint,
  p_max_inflight_user integer,
  p_max_inflight_global integer,
  p_inflight_seconds integer,
  p_fast_estimate_micros bigint default 3400,
  p_global_daily_budget_micros bigint default null,
  p_route_reason text default null
)
returns table (usage_id uuid, model_tier text, user_spent_micros bigint, global_percent integer, downgrade_reason text)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_month timestamptz := date_trunc('month', now() at time zone 'utc') at time zone 'utc';
  v_month_date date := date_trunc('month', now() at time zone 'utc')::date;
  v_day date := (now() at time zone 'utc')::date;
  v_daily bigint := coalesce(p_global_daily_budget_micros, public.ai_default_daily_budget(p_global_budget_micros));
  v_total integer;
  v_plans integer;
  v_smart integer;
  v_recent integer;
  v_user_spent bigint;
  v_inflight_user integer;
  v_inflight_global integer;
  v_global_spent bigint;
  v_global_reserved bigint;
  v_day_spent bigint;
  v_day_reserved bigint;
  v_tier text := p_tier;
  v_estimate bigint := greatest(p_estimate_micros, 0);
  v_fast bigint := greatest(p_fast_estimate_micros, 0);
  v_counts boolean := p_kind <> 'weekly_report';
  v_left_after integer;
  v_reason text := null;
  v_sys_hour integer;
  v_sys_day integer;
  v_sys_day_micros bigint;
  v_declared boolean;
begin
  perform pg_advisory_xact_lock(hashtextextended('ai_usage:' || p_user_id::text, 0));

  -- Requests counted against the allowance: everything the member starts (not the automatic weekly report).
  select count(*) filter (where e.kind <> 'weekly_report'), count(*) filter (where e.kind = 'plan'), count(*) filter (where e.model_tier = 'smart'),
         coalesce(sum(case when e.finalized_at is null then e.reserved_micros else e.cost_micros end), 0)
    into v_total, v_plans, v_smart, v_user_spent
    from public.ai_usage_events e where e.user_id = p_user_id and e.created_at >= v_month;
  -- Billed requests given back to the member (migration 108) count toward the per-minute limit too, during a declared
  -- incident as well (migration 114).
  select count(*) into v_recent from public.ai_usage_events e where e.user_id = p_user_id and e.created_at >= now() - interval '60 seconds';
  v_recent := v_recent + (select count(*) from public.ai_returned_requests r
    where r.user_id = p_user_id and r.created_at >= now() - interval '60 seconds');
  select count(*) into v_inflight_user from public.ai_usage_events e
    where e.user_id = p_user_id and e.finalized_at is null and e.created_at >= now() - make_interval(secs => p_inflight_seconds);

  if v_inflight_user >= p_max_inflight_user then
    raise exception 'ai_in_flight' using errcode = 'P0001';
  end if;
  if v_recent >= p_per_minute then
    raise exception 'ai_rate_limited' using errcode = 'P0001';
  end if;
  if v_counts and v_total >= p_chat_limit then
    raise exception 'ai_quota' using errcode = 'P0001';
  end if;
  if p_kind = 'plan' and (v_plans >= p_plan_limit or v_smart >= p_smart_limit) then
    raise exception 'ai_quota_plan' using errcode = 'P0001';
  end if;
  if p_kind = 'food_photo' and (
    select count(*) from public.ai_usage_events e
    where e.user_id = p_user_id and e.kind = 'food_photo' and e.created_at >= now() - interval '24 hours'
  ) + (
    -- Migration 114: a photo the system failed on doesn't use one of the 20; one the member's request caused still does.
    select count(*) from public.ai_returned_requests r
    where r.user_id = p_user_id and r.kind = 'food_photo' and r.created_at >= now() - interval '24 hours'
      and r.failure_class = 'member' and not r.during_incident
  ) >= 20 then
    raise exception 'ai_quota_photo' using errcode = 'P0001';
  end if;

  -- Migration 114: many billed failures of the system's kind for this member, or a costly run of them, pause new
  -- requests for a while (never counted against the allowance). Either an app defect that only this member's requests
  -- reach (an operator should look: logged by the server as ai.failures_slow_down), or requests built to fail. The
  -- hourly count includes a declared incident's failures (retrying during an outage doesn't help, and a pause costs the
  -- member nothing); the daily ones don't, and a declared incident lifts the daily bounds. The automatic weekly report is
  -- never paused (its own failures are the app's, bounded by the weekly job). A detected incident changes nothing.
  select count(*) filter (where r.created_at >= now() - interval '1 hour'),
         count(*) filter (where not r.during_incident),
         coalesce(sum(r.charge_micros) filter (where not r.during_incident), 0)
    into v_sys_hour, v_sys_day, v_sys_day_micros
    from public.ai_returned_requests r
    where r.user_id = p_user_id and r.created_at >= now() - interval '24 hours' and r.failure_class = 'system';
  -- A declared incident lifts the daily bounds, including a pause already in force; the hourly one stays.
  v_declared := exists (select 1 from public.ai_budget_settings s where s.id and s.failure_incident_until > now());
  if p_kind <> 'weekly_report'
     and (v_sys_hour >= 10 or (not v_declared and (v_sys_day >= 30 or v_sys_day_micros >= 1000000))) then
    raise exception 'ai_failures_slow_down' using errcode = 'P0001';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('ai_budget:global', 0));
  -- Records of billed requests given back are needed for 24 hours (the photo limit); older ones go, a few at a time.
  delete from public.ai_returned_requests r
    where r.id in (select x.id from public.ai_returned_requests x where x.created_at < now() - interval '25 hours' limit 100);
  -- Close holds left by servers that died, in their month and their day. Migration 114: given back to the member (a
  -- server dying is never the member's doing), with the estimate counted in the app's spend and recorded as a
  -- 'server_died' failure (it was charged to the member at its estimate before).
  with stale as (
    delete from public.ai_usage_events e
      where e.finalized_at is null and e.created_at < now() - make_interval(secs => p_inflight_seconds * 2)
      returning e.user_id, e.kind, e.created_at, e.reserved_micros as held, date_trunc('month', e.created_at at time zone 'utc')::date as m, (e.created_at at time zone 'utc')::date as d
  ), recorded as (
    insert into public.ai_returned_requests (user_id, kind, charge_micros, created_at, failure_kind)
      select stale.user_id, stale.kind, stale.held, stale.created_at, 'server_died' from stale where stale.held > 0
  ), by_month as (
    update public.ai_budget_months bm
      set spent_micros = bm.spent_micros + s.total, reserved_micros = greatest(0, bm.reserved_micros - s.total), updated_at = now()
      from (select stale.m, sum(stale.held)::bigint as total from stale group by stale.m) s
      where bm.month = s.m
  )
  update public.ai_budget_days bd
    set spent_micros = bd.spent_micros + s.total, reserved_micros = greatest(0, bd.reserved_micros - s.total), updated_at = now()
    from (select stale.d, sum(stale.held)::bigint as total from stale group by stale.d) s
    where bd.day = s.d;

  insert into public.ai_budget_months (month, budget_micros) values (v_month_date, p_global_budget_micros)
    on conflict (month) do update set budget_micros = excluded.budget_micros, updated_at = now();
  select spent_micros, reserved_micros into v_global_spent, v_global_reserved from public.ai_budget_months where month = v_month_date;
  insert into public.ai_budget_days (day, budget_micros) values (v_day, v_daily)
    on conflict (day) do update set budget_micros = excluded.budget_micros, updated_at = now();
  select spent_micros, reserved_micros into v_day_spent, v_day_reserved from public.ai_budget_days where day = v_day;

  -- The larger model: within the advanced share, while the member's budget still covers every standard request they
  -- have left after this one, and while the app has room this month and today.
  if v_tier = 'smart' then
    v_left_after := greatest(0, p_chat_limit - v_total - 1);
    if v_smart >= p_smart_limit then
      v_reason := 'advanced_used';
    elsif v_user_spent + v_estimate + v_left_after::bigint * v_fast > p_user_budget_micros then
      v_reason := 'member_budget';
    elsif (v_global_spent + v_global_reserved + v_estimate) * 100 >= p_global_budget_micros * 90 then
      v_reason := 'global_budget';
    elsif (v_day_spent + v_day_reserved + v_estimate) * 100 >= v_daily * 90 then
      v_reason := 'global_daily_budget';
    end if;
    if v_reason is not null then
      if p_kind = 'plan' then
        raise exception 'ai_quota_plan_%', v_reason using errcode = 'P0001';
      end if;
      v_tier := 'fast';
      v_estimate := v_fast;
    end if;
  end if;

  if v_user_spent + v_estimate > p_user_budget_micros then
    raise exception 'ai_budget_user' using errcode = 'P0001';
  end if;
  if v_global_spent + v_global_reserved + v_estimate > p_global_budget_micros then
    raise exception 'ai_budget_global' using errcode = 'P0001';
  end if;
  if v_day_spent + v_day_reserved + v_estimate > v_daily then
    raise exception 'ai_budget_global_daily' using errcode = 'P0001';
  end if;
  select count(*) into v_inflight_global from public.ai_usage_events e
    where e.finalized_at is null and e.created_at >= now() - make_interval(secs => p_inflight_seconds);
  if v_inflight_global >= p_max_inflight_global then
    raise exception 'ai_busy' using errcode = 'P0001';
  end if;

  insert into public.ai_usage_events (user_id, kind, model_tier, reserved_micros, route_reason, downgrade_reason)
    values (p_user_id, p_kind, v_tier, v_estimate, p_route_reason, v_reason)
    returning id into usage_id;
  update public.ai_budget_months set reserved_micros = reserved_micros + v_estimate, updated_at = now() where month = v_month_date;
  update public.ai_budget_days set reserved_micros = reserved_micros + v_estimate, updated_at = now() where day = v_day;

  model_tier := v_tier;
  user_spent_micros := v_user_spent + v_estimate;
  global_percent := case when p_global_budget_micros > 0
    then floor((v_global_spent + v_global_reserved + v_estimate) * 100.0 / p_global_budget_micros)::integer else 100 end;
  downgrade_reason := v_reason;
  return next;
end;
$$;
revoke all on function public.reserve_ai_usage(uuid, text, text, integer, integer, integer, integer, bigint, bigint, bigint, integer, integer, integer, bigint, bigint, text) from public, anon, authenticated;
grant execute on function public.reserve_ai_usage(uuid, text, text, integer, integer, integer, integer, bigint, bigint, bigint, integer, integer, integer, bigint, bigint, text) to service_role;

-- ------------------------------------------------------------------------------------------------ 6. claim_ai_request
-- As in 109; an earlier attempt whose server died is recorded as 'server_died', and only the give-back's budget alerts
-- are passed on. A failed request that was counted against the member keeps its count.
create or replace function public.claim_ai_request(p_usage_id uuid, p_user_id uuid, p_request_id uuid, p_stale_seconds integer)
returns table (outcome text, period text, threshold integer, spent_micros bigint, budget_micros bigint)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_old public.ai_usage_events%rowtype;
begin
  if p_usage_id is null or p_user_id is null or p_request_id is null or coalesce(p_stale_seconds, 0) < 60 then
    raise exception 'claim_ai_request: invalid arguments' using errcode = '22023';
  end if;
  -- The same lock reserve_ai_usage takes for this member, so claims, holds and give-backs for one member never interleave.
  perform pg_advisory_xact_lock(hashtextextended('ai_usage:' || p_user_id::text, 0));

  -- This attempt's own hold: the member's, and still open.
  perform 1 from public.ai_usage_events e where e.id = p_usage_id and e.user_id = p_user_id and e.finalized_at is null;
  if not found then
    raise exception 'claim_ai_request: no open hold' using errcode = 'P0002';
  end if;

  select * into v_old from public.ai_usage_events e
    where e.user_id = p_user_id and e.request_id = p_request_id and e.id <> p_usage_id
    for update;
  if found then
    if v_old.created_at > now() - make_interval(secs => p_stale_seconds) then
      return query select 'in_progress'::text, null::text, null::integer, null::bigint, null::bigint;
      return;
    end if;
    if v_old.finalized_at is null then
      -- Still open (its server died before the stale cleanup closed it): given back, its cost counted at the estimate.
      return query select 'alert'::text, r.period, r.threshold, r.spent_micros, r.budget_micros
        from public.release_ai_usage(v_old.id, v_old.reserved_micros, 'server_died') r where r.outcome = 'alert';
    elsif v_old.failure_kind is not null then
      -- A failed request counted against the member (migration 114): it stays counted; only its claim is let go.
      update public.ai_usage_events e set request_id = null where e.id = v_old.id;
    else
      -- Closed by the stale cleanup, or recorded just before its server died: its cost is already in the app's spend.
      delete from public.ai_usage_events e where e.id = v_old.id;
      if coalesce(v_old.cost_micros, 0) > 0 then
        insert into public.ai_returned_requests (user_id, kind, charge_micros, created_at, failure_kind)
          values (v_old.user_id, v_old.kind, v_old.cost_micros, v_old.created_at, 'server_died');
      end if;
    end if;
  end if;

  update public.ai_usage_events e set request_id = p_request_id where e.id = p_usage_id;
  return query select 'claimed'::text, null::text, null::integer, null::bigint, null::bigint;
end;
$$;
revoke all on function public.claim_ai_request(uuid, uuid, uuid, integer) from public, anon, authenticated;
grant execute on function public.claim_ai_request(uuid, uuid, uuid, integer) to service_role;
