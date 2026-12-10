-- Migration 110: how many members the app-wide AI budget has to cover this month (Phase 5, scalable app-wide budget).
--
-- The app-wide monthly AI budget is passed by the server on every request (reserve_ai_usage). By default it is a fixed
-- figure (AI_GLOBAL_MONTHLY_BUDGET_USD). With AI_GLOBAL_BUDGET_MODE=scaled the server instead works it out from the
-- number of members it has to cover, so subscriber growth does not stop the AI for everyone part-way through a month,
-- and never above an absolute ceiling the owner sets (AI_GLOBAL_HARD_CAP_USD); src/server/services/ai-budget.ts.
--
-- count_ai_budget_members() gives the server that number, as two counts:
--
--   ai_plan_members  members whose plan includes the AI coach now, by the same rule as has_ai_coach() (migration 047):
--                    a Pro entitlement in force, or kept AI terms from before the October 2026 plan change
--                    (legacy_plan_terms) whose subscription is still active on the same plan.
--   free_ai_members  other members who have used AI this calendar month (UTC): Free members asking Biblical AI
--                    questions under their own small money budget, once that is open to them. Counted from usage, not
--                    from sign-ups, so free accounts that never use AI add nothing.
--
-- Each count is the highest seen this month (kept in ai_budget_member_counts), so a member who cancels mid-month does
-- not shrink the budget below what members have already been allowed to spend. Counts only: no member is identified.
-- Only the server can call the function or read the table.
--
-- Roll back:
--   drop function if exists public.count_ai_budget_members();
--   drop table if exists public.ai_budget_member_counts;

create table if not exists public.ai_budget_member_counts (
  month date primary key check (extract(day from month) = 1),
  ai_plan_members integer not null default 0 check (ai_plan_members >= 0),
  free_ai_members integer not null default 0 check (free_ai_members >= 0),
  updated_at timestamptz not null default now()
);
comment on table public.ai_budget_member_counts is 'Highest number of members the app-wide AI budget had to cover in each month (counts only). Written by count_ai_budget_members(); server only.';
alter table public.ai_budget_member_counts enable row level security;
-- No policies: members and administrators' sessions cannot read or write it; the server (service role) can.
revoke all on table public.ai_budget_member_counts from public, anon, authenticated;

create or replace function public.count_ai_budget_members()
returns table (ai_plan_members integer, free_ai_members integer, month date)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_month date := date_trunc('month', now() at time zone 'utc')::date;
  v_paid integer;
  v_free integer;
begin
  with paid as (
    select e.user_id
      from public.user_entitlements e
     where e.plan = 'pro' and (e.valid_until is null or e.valid_until > now())
    union
    select t.user_id
      from public.legacy_plan_terms t
      join public.subscriptions s on s.stripe_subscription_id = t.stripe_subscription_id
     where t.ai_monthly_limit > 0
       and (t.ends_at is null or t.ends_at > now())
       and s.plan = t.plan
       and s.status in ('active', 'trialing', 'past_due')
       and s.access_revoked_at is null
       and (s.current_period_end is null or s.current_period_end > now())
  )
  select (select count(*) from paid)::integer,
         (select count(distinct u.user_id)
            from public.ai_usage_events u
           where u.created_at >= v_month::timestamp at time zone 'utc'
             and not exists (select 1 from paid p where p.user_id = u.user_id))::integer
    into v_paid, v_free;

  insert into public.ai_budget_member_counts as c (month, ai_plan_members, free_ai_members)
    values (v_month, v_paid, v_free)
    on conflict on constraint ai_budget_member_counts_pkey do update
      set ai_plan_members = greatest(c.ai_plan_members, excluded.ai_plan_members),
          free_ai_members = greatest(c.free_ai_members, excluded.free_ai_members),
          updated_at = now();

  return query select c.ai_plan_members, c.free_ai_members, c.month from public.ai_budget_member_counts c where c.month = v_month;
end;
$$;
revoke all on function public.count_ai_budget_members() from public, anon, authenticated;
grant execute on function public.count_ai_budget_members() to service_role;
