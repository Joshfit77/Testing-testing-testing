-- Migration 108: billed requests given back to the member still count toward the per-minute and photo limits.
--
-- Phase 5, directive section 32 (limits audit, finding G1). A request the provider answered and billed but that failed
-- for the member (a refusal, an answer cut off at its output limit, structured output that could not be read, a request
-- cut off after it was sent) is given back to the member: it is not counted against their monthly requests or their
-- money budget, and its cost goes into the app's own spend figures (migration 068). That stays as it is.
--
-- release_ai_usage did this by deleting the request's row, which also took it out of the per-minute limit and the
-- 20-photos-a-day limit, both of which count rows. One member could therefore repeat billed failures with nothing but
-- the in-flight limit to slow them, and only the app-wide daily budget would stop them, pausing AI for every member.
-- A billed request given back is now kept for a day in ai_returned_requests, and those two limits (and only those)
-- count it. Requests given back with no charge (the provider was never reached, or billed nothing) are not kept.
-- Records older than 25 hours are deleted by reserve_ai_usage, at most 100 at a time, whenever any member's AI request
-- is reserved, so none is kept much longer than a day while the AI features are in use.
--
-- reserve_ai_usage is migration 081's, with the two counts extended; release_ai_usage is 081's, plus the record.
--
-- Roll back:
--   re-run the reserve_ai_usage and release_ai_usage definitions from migration 081, then
--   drop table if exists public.ai_returned_requests;

create table if not exists public.ai_returned_requests (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  kind text not null,
  charge_micros bigint not null check (charge_micros > 0),
  -- When the request was sent (its usage row's created_at), so the limits see it where it happened.
  created_at timestamptz not null default now()
);
create index if not exists ai_returned_requests_user_created_idx on public.ai_returned_requests (user_id, created_at);
-- For the cleanup of old records in reserve_ai_usage.
create index if not exists ai_returned_requests_created_idx on public.ai_returned_requests (created_at);
comment on table public.ai_returned_requests is 'Billed AI requests given back to the member (not counted against their allowance or budget); kept a day so the per-minute and photo limits still count them. Server only.';

-- Server only: members can neither read nor write it.
alter table public.ai_returned_requests enable row level security;
revoke all on table public.ai_returned_requests from public, anon, authenticated;

-- ------------------------------------------------------------------------------------------------- reserve_ai_usage
-- As in 081; the per-minute and food-photo counts include billed requests given back.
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
begin
  perform pg_advisory_xact_lock(hashtextextended('ai_usage:' || p_user_id::text, 0));

  -- Requests counted against the allowance: everything the member starts (not the automatic weekly report).
  select count(*) filter (where e.kind <> 'weekly_report'), count(*) filter (where e.kind = 'plan'), count(*) filter (where e.model_tier = 'smart'),
         coalesce(sum(case when e.finalized_at is null then e.reserved_micros else e.cost_micros end), 0)
    into v_total, v_plans, v_smart, v_user_spent
    from public.ai_usage_events e where e.user_id = p_user_id and e.created_at >= v_month;
  -- Billed requests given back to the member (migration 108) count toward the per-minute limit too.
  select count(*) into v_recent from public.ai_usage_events e where e.user_id = p_user_id and e.created_at >= now() - interval '60 seconds';
  v_recent := v_recent + (select count(*) from public.ai_returned_requests r where r.user_id = p_user_id and r.created_at >= now() - interval '60 seconds');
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
    select count(*) from public.ai_returned_requests r
    where r.user_id = p_user_id and r.kind = 'food_photo' and r.created_at >= now() - interval '24 hours'
  ) >= 20 then
    raise exception 'ai_quota_photo' using errcode = 'P0001';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('ai_budget:global', 0));
  -- Records of billed requests given back are needed for 24 hours (the photo limit); older ones go, a few at a time.
  delete from public.ai_returned_requests r
    where r.id in (select x.id from public.ai_returned_requests x where x.created_at < now() - interval '25 hours' limit 100);
  -- Close holds left by servers that died (charged at their estimate), in their month and their day.
  with stale as (
    update public.ai_usage_events e set finalized_at = now(), cost_micros = e.reserved_micros
      where e.finalized_at is null and e.created_at < now() - make_interval(secs => p_inflight_seconds * 2)
      returning e.reserved_micros as held, date_trunc('month', e.created_at at time zone 'utc')::date as m, (e.created_at at time zone 'utc')::date as d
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

-- ------------------------------------------------------------------------------------------------- release_ai_usage
-- As in 081 (same arguments and result), plus: a request given back with a charge is recorded for the limits above,
-- and this member's records older than a day are cleared.
create or replace function public.release_ai_usage(p_usage_id uuid, p_charge_micros bigint default 0)
returns table (period text, threshold integer, spent_micros bigint, budget_micros bigint)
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
begin
  delete from public.ai_usage_events e where e.id = p_usage_id and e.finalized_at is null
    returning e.reserved_micros, e.created_at, e.user_id, e.kind into v_reserved, v_created, v_user, v_kind;
  if not found then
    return;
  end if;
  if v_charge > 0 then
    insert into public.ai_returned_requests (user_id, kind, charge_micros, created_at) values (v_user, v_kind, v_charge, v_created);
  end if;
  return query
    select 'month'::text, m.threshold, m.spent_micros, m.budget_micros
      from public.ai_budget_settle(date_trunc('month', v_created at time zone 'utc')::date, v_reserved, v_charge) m
    union all
    select d.period, d.threshold, d.spent_micros, d.budget_micros
      from public.ai_budget_day_settle((v_created at time zone 'utc')::date, v_reserved, v_charge) d;
end;
$$;
revoke all on function public.release_ai_usage(uuid, bigint) from public, anon, authenticated;
grant execute on function public.release_ai_usage(uuid, bigint) to service_role;
