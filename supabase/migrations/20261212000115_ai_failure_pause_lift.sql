-- Migration 115: failed AI requests: an administrator can lift one member's pause; the automatic incident signal is
-- reported to the server.
--
-- Founder decision (COACH-2), 11 December 2026: "count estimated provider costs from timed-out requests toward the
-- internal $1.00 daily safety limit, but do not deduct those failed requests from a legitimate member's paid
-- allowance. Ensure provider outages do not unfairly lock members out of the service." Operator guide:
-- docs/phase-5/FAILED-REQUEST-PROTECTION.md. Migration 114 already does the first two (a time-out is the system's
-- failure: always given back, its estimated cost recorded and counted toward the $1.00-a-day bound and the app's
-- spend); tests/integration/ai-failure-pause-lift.test.ts proves both. This migration adds:
--
-- 1. admin_lift_ai_failure_pause(p_user, p_reason): an administrator (is_admin(): role admin and a session verified
--    with an authenticator, aal2) sets aside one member's failures of the system's kind recorded so far, so the
--    slow-down (reserve_ai_usage: 10 in an hour; 30 or $1.00 in a day) stops counting them and the member can use AI
--    again at once. Their cost stays in the app's spend, and they still count toward the automatic incident signal.
--    Failures after the lift count as usual, the hourly bound included. A reason (5 to 500 characters) is required;
--    the action is written to admin_audit_logs (action 'ai_failure_pause.lift', entity_id the member) in the same
--    transaction, as the other member-level administrator actions are. It takes the member's metering lock, so it
--    never interleaves with that member's reservations and give-backs. Members can't use it (is_admin() inside;
--    revoked from anon). Nothing automatic calls it: the review of 11 December found that a signal a few accounts can
--    raise must never lift per-member bounds by itself.
-- 2. ai_returned_requests.pause_lifted: set by the lift; reserve_ai_usage's slow-down leaves those rows out (all three
--    counts). The rows still expire within 25 hours.
-- 3. release_ai_usage returns one more row, ('incident_signal', 'automatic'), when a billed failure of the system's kind
--    outside a declared incident finds ai_failure_incident() = 'automatic' (this failure included). The server logs it
--    (ai.failure_incident_signal, at most once per 15 minutes per server) so an alert can ask an operator to check the
--    provider and declare an incident. It changes no limit. Callers that look only for 'alert', 'given_back' and
--    'counted' rows (migration 114's server code, claim_ai_request) ignore it. The declared-incident check is now read
--    directly from the settings row (what ai_failure_incident() reads first), so the full automatic check runs only
--    for the system's failures outside a declared incident, after their row is recorded.
--    One exception: the 'server_died' rows that reserve_ai_usage's stale-hold cleanup writes do not report the signal
--    (that cleanup runs inside any member's reservation and returns no rows for it). They still count toward the
--    signal, and the next billed failure of the system's kind reports it.
-- 4. admin_find_member_by_email(p_email): the lift form's email lookup, done in the database (any number of accounts;
--    the auth admin API was paged and stopped after a fixed number of pages). Server only (service role, after the
--    server action's administrator check); revoked from anon and authenticated. Null when there is no such account.
-- 5. claim_ai_request: as in 114, but a dead earlier attempt that it gives back passes the 'incident_signal' row on
--    (and one closed before its server died checks the signal too), so the server logs it as for release_ai_usage.
--
-- Roll back (restores migration 114's behaviour; deploy with the previous server code, or keep this code: it only
-- reads the extra row when present and the lift form then reports that the change could not be saved):
--   drop function if exists public.admin_lift_ai_failure_pause(uuid, text);
--   drop function if exists public.admin_find_member_by_email(text);
--   re-run release_ai_usage, reserve_ai_usage and claim_ai_request from migration 114;
--   alter table public.ai_returned_requests drop column if exists pause_lifted;
--   (the admin_audit_logs 'ai_failure_pause.lift' rows stay: they are the record of what was done)

-- ---------------------------------------------------------------------------------------------- 1. set-aside flag
alter table public.ai_returned_requests
  add column if not exists pause_lifted boolean not null default false;
comment on column public.ai_returned_requests.pause_lifted is 'Set by an administrator lifting this member''s slow-down (admin_lift_ai_failure_pause, migration 115): left out of the slow-down counts in reserve_ai_usage. Still in the app''s spend and the automatic incident signal.';

-- --------------------------------------------------------------------------------------------------- 2. the lift
-- Returns how many of the member's failures were set aside (0 when none were recorded: the lift is still audited).
create or replace function public.admin_lift_ai_failure_pause(p_user uuid, p_reason text)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_count integer;
begin
  if v_actor is null or not public.is_admin() then
    raise exception 'ai_budget_not_admin' using errcode = '42501';
  end if;
  if p_reason is null or char_length(btrim(p_reason)) not between 5 and 500 then
    raise exception 'ai_budget_reason_required' using errcode = '22023';
  end if;
  if p_user is null or not exists (select 1 from auth.users u where u.id = p_user) then
    raise exception 'ai_budget_unknown_member' using errcode = '22023';
  end if;

  -- The lock reserve_ai_usage and release_ai_usage take for this member.
  perform pg_advisory_xact_lock(hashtextextended('ai_usage:' || p_user::text, 0));
  update public.ai_returned_requests r
     set pause_lifted = true
   where r.user_id = p_user and r.failure_class = 'system' and not r.pause_lifted;
  get diagnostics v_count = row_count;

  insert into public.admin_audit_logs (actor_id, action, entity_type, entity_id, details)
    values (v_actor, 'ai_failure_pause.lift', 'ai_failure_pause', p_user::text,
            jsonb_build_object('reason', btrim(p_reason), 'failures_set_aside', v_count));
  return v_count;
end;
$$;
revoke all on function public.admin_lift_ai_failure_pause(uuid, text) from public, anon;
grant execute on function public.admin_lift_ai_failure_pause(uuid, text) to authenticated;

-- ------------------------------------------------------------------------------------------- 3. release_ai_usage
-- As in 114, plus the 'incident_signal' row (see the header). Same arguments, so the server code of 114 keeps working.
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
  v_signal text;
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
  -- (Migration 115: read directly, as ai_failure_incident() reads it first.)
  v_incident := v_charge > 0 and v_failure <> 'rerouted'
    and exists (select 1 from public.ai_budget_settings s where s.id and s.failure_incident_until > now());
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
    -- Migration 115: a billed failure of the system's kind outside a declared incident may complete the automatic
    -- signal (this row included). Reported to the server, which logs it for an operator; it changes nothing here.
    if not v_incident and v_failure not in ('refused', 'truncated', 'cancelled', 'rerouted', 'provider_busy') then
      v_signal := public.ai_failure_incident();
    end if;
  end if;
  return query
    select 'alert'::text, m.period, m.threshold, m.spent_micros, m.budget_micros from (
      select 'month'::text as period, mm.threshold, mm.spent_micros, mm.budget_micros
        from public.ai_budget_settle(date_trunc('month', v_created at time zone 'utc')::date, v_reserved, v_charge) mm
      union all
      select d.period, d.threshold, d.spent_micros, d.budget_micros
        from public.ai_budget_day_settle((v_created at time zone 'utc')::date, v_reserved, v_charge) d
    ) m;
  if v_signal = 'automatic' then
    return query select 'incident_signal'::text, 'automatic'::text, null::integer, null::bigint, null::bigint;
  end if;
  return query select v_outcome, null::text, null::integer, null::bigint, null::bigint;
end;
$$;
revoke all on function public.release_ai_usage(uuid, bigint, text) from public, anon, authenticated;
grant execute on function public.release_ai_usage(uuid, bigint, text) to service_role;

-- ------------------------------------------------------------------------------------------- 4. reserve_ai_usage
-- As in 114; the slow-down leaves out failures an administrator set aside (pause_lifted).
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
    where r.user_id = p_user_id and r.created_at >= now() - interval '24 hours' and r.failure_class = 'system'
      -- Migration 115: failures an administrator set aside when lifting this member's pause count toward none of the three.
      and not r.pause_lifted;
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

-- ------------------------------------------------------------------------------------- 5. finding the member to lift
-- The lift form takes an email address. Looked up in the database (any number of accounts) rather than by paging
-- through the auth admin API, which stops after a fixed number of pages. Server only (service role), like that API:
-- the server action checks the administrator first (requireAdmin: role admin and aal2), and the lift itself is then
-- made with the administrator's own session and checked again. Members and visitors can't call it, so it adds nothing
-- to what they can reach. Returns null when there is no such account. The email is only used to find the id.
create or replace function public.admin_find_member_by_email(p_email text)
returns uuid
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_id uuid;
begin
  if char_length(v_email) not between 3 and 320 then
    return null;
  end if;
  select u.id into v_id from auth.users u
    where lower(u.email) = v_email
    order by (u.email = v_email) desc, u.created_at
    limit 1;
  return v_id;
end;
$$;
revoke all on function public.admin_find_member_by_email(text) from public, anon, authenticated;
grant execute on function public.admin_find_member_by_email(text) to service_role;

-- ------------------------------------------------------------------------------------------- 6. claim_ai_request
-- As in 114, except that a dead earlier attempt given back here also reports the automatic incident signal (the
-- 'incident_signal' row from release_ai_usage is passed on, and one closed before its server died checks it the same
-- way), so the server logs it as it does for release_ai_usage. Same arguments and outcomes otherwise.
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
      -- Migration 115: the incident signal row is passed on too.
      return query select r.outcome, r.period, r.threshold, r.spent_micros, r.budget_micros
        from public.release_ai_usage(v_old.id, v_old.reserved_micros, 'server_died') r
        where r.outcome in ('alert', 'incident_signal');
    elsif v_old.failure_kind is not null then
      -- A failed request counted against the member (migration 114): it stays counted; only its claim is let go.
      update public.ai_usage_events e set request_id = null where e.id = v_old.id;
    else
      -- Closed by the stale cleanup, or recorded just before its server died: its cost is already in the app's spend.
      delete from public.ai_usage_events e where e.id = v_old.id;
      if coalesce(v_old.cost_micros, 0) > 0 then
        insert into public.ai_returned_requests (user_id, kind, charge_micros, created_at, failure_kind)
          values (v_old.user_id, v_old.kind, v_old.cost_micros, v_old.created_at, 'server_died');
        -- Migration 115: as release_ai_usage does for a billed system failure outside a declared incident.
        if public.ai_failure_incident() = 'automatic' then
          return query select 'incident_signal'::text, 'automatic'::text, null::integer, null::bigint, null::bigint;
        end if;
      end if;
    end if;
  end if;

  update public.ai_usage_events e set request_id = p_request_id where e.id = p_usage_id;
  return query select 'claimed'::text, null::text, null::integer, null::bigint, null::bigint;
end;
$$;
revoke all on function public.claim_ai_request(uuid, uuid, uuid, integer) from public, anon, authenticated;
grant execute on function public.claim_ai_request(uuid, uuid, uuid, integer) to service_role;
