-- Migration 134: founder-only live AI testing, with its own approved spending caps (docs/phase-5/FOUNDER-LIVE-TESTING.md).
--
-- Ships inert. Nothing here can make a request reach the AI provider by itself: the server also needs its own ceiling
-- (FOUNDER_AI_TEST_MAX_USD, unset = $0.00) and a provider key, and an administrator must record an approval here.
--
-- 1. founder_ai_test_approvals: the founder's approval of a total cap and a daily cap in whole cents, with an end date
--    and a sentence that quotes both amounts. Written only by admin_approve_founder_ai_test (is_admin(): role admin and
--    a session verified with an authenticator, aal2). An approval covers only the administrator who made it: nobody
--    else gets a ticket or a reservation under it. Bounds are checked by the table itself: at most $25.00 in all,
--    $10.00 a day and 90 days, the daily cap no more than the total and at least the largest single hold ($0.65). A new
--    approval supersedes the previous one; admin_revoke_founder_ai_test stops it at once. Approving and revoking take the
--    founder testing lock, so at most one approval is ever in force. Rows are kept: an update may only fill in revocation
--    or supersession once (or clear a deleted account), and deletes are refused. There is no row limit: each row is a
--    deliberate approval by an administrator with a second factor, quoting its amounts, and is audited.
-- 2. founder_ai_test_requests: one row per founder test request, money and routing only (no text). The total cap is
--    lifetime (every row ever made counts, so a new approval never adds money silently); the daily cap counts the rows
--    made in the current UTC day. Open rows count at their hold, settled rows at what they cost.
-- 3. founder_ai_test_tickets: single-use, 60-second tickets. The server asks for one with the caller's own session
--    (founder_ai_test_ticket, which checks the caller from their JWT: signed in, is_admin() with aal2, on the live AI
--    tester list and not a demo account, and an approval in force), then hands it to reserve_founder_ai_test (service
--    role only), which consumes it. A member can never get a ticket (the function checks is_admin() first); the founder
--    gets one only for themselves. Expired tickets are removed on every call, and a caller holding 200 gets no more.
-- 4. reserve_founder_ai_test: under one lock, refuses unless the deployment ceiling is above $0.00, the requester is
--    still on the live AI tester list (so removal from it takes effect at the next reservation, not only at the next
--    ticket) and an approval is in force, takes the hold for the request from founder_ai_test_hold (decided here, not by the server), refuses when
--    the committed total or today's committed amount plus the hold would pass its cap (the lower of the approval and the
--    deployment ceiling), then reserves through reserve_ai_usage with the app-wide budgets the server passes, so the
--    spend counts inside the app-wide monthly and daily budgets and the emergency stop refuses it in the same
--    transaction. Member figures for this account are worked out here so the member allowance never decides for the
--    founder path (and is never changed for anyone else).
-- 5. Settlement cannot be skipped: when the usage row is closed (finalize_ai_usage, or release_ai_usage's "counted"),
--    a trigger settles the founder row at the recorded cost; release_founder_ai_test settles at the charge on a failure,
--    and at no less than the hold when what was billed can't be known (cut off, cancelled, unreadable); a usage row
--    deleted while still open (stale-hold cleanup after a server died) settles at its hold; so does a failure released
--    with no kind given. A request that settles above its hold is still recorded in full, and stops whatever approval is
--    in force at that moment, even when it is not the one the request was reserved under (founder_ai_test_stop_if_over,
--    always audited). The server settles founder requests through finalize_founder_ai_test and release_founder_ai_test,
--    which take the locks in the order reservations take them (founder testing lock, the account's lock, the app-wide
--    budget lock, then the usage row), so a settlement never deadlocks with the clean-up of stale holds that every
--    reservation runs. A request still open when that clean-up reaches it (more than twice the in-flight time after it
--    was reserved) is closed there at its hold, and what it then reports is not recorded, so an over-run is not seen.
-- 6. ai_usage_events.founder_test marks the usage rows of founder test requests.
--
-- Roll back (the server code before this migration ignores all of it):
--   drop trigger if exists ai_usage_events_founder_settle on public.ai_usage_events;
--   drop trigger if exists ai_usage_events_founder_delete on public.ai_usage_events;
--   drop function if exists public.founder_ai_test_settle_on_update();
--   drop function if exists public.founder_ai_test_settle_on_delete();
--   drop function if exists public.reserve_founder_ai_test(uuid, uuid, text, text, text, integer, bigint, integer, integer, integer, bigint, text, bigint);
--   drop function if exists public.release_founder_ai_test(uuid, bigint, text);
--   drop function if exists public.finalize_founder_ai_test(uuid, text, integer, integer, bigint, integer, integer, bigint);
--   drop function if exists public.founder_ai_test_stop_if_over(uuid);
--   drop function if exists public.founder_ai_test_ticket();
--   drop function if exists public.founder_ai_test_status();
--   drop function if exists public.founder_ai_test_totals();
--   drop function if exists public.founder_ai_test_hold(text, text);
--   drop function if exists public.founder_ai_test_ineligible_reason();
--   drop function if exists public.founder_ai_test_usd(bigint);
--   drop function if exists public.admin_approve_founder_ai_test(numeric, numeric, date, text);
--   drop function if exists public.admin_revoke_founder_ai_test(text);
--   drop table if exists public.founder_ai_test_tickets;
--   drop table if exists public.founder_ai_test_requests;
--   drop table if exists public.founder_ai_test_approvals;
--   drop function if exists public.founder_ai_test_approvals_append_only();
--   drop function if exists public.founder_ai_test_requests_guard();
--   alter table public.ai_usage_events drop column if exists founder_test;

-- ------------------------------------------------------------------------------------------------ 1. approvals
create table public.founder_ai_test_approvals (
  id uuid primary key default gen_random_uuid(),
  approved_by uuid references auth.users (id) on delete set null,
  approved_at timestamptz not null default now(),
  total_cap_micros bigint not null check (total_cap_micros between 650000 and 25000000),
  daily_cap_micros bigint not null check (daily_cap_micros between 650000 and 10000000),
  expires_at timestamptz not null,
  statement text not null check (char_length(statement) between 20 and 500),
  revoked_at timestamptz,
  revoked_by uuid references auth.users (id) on delete set null,
  revoke_reason text check (revoke_reason is null or char_length(revoke_reason) between 5 and 500),
  superseded_at timestamptz,
  constraint founder_ai_test_approvals_daily_within_total check (daily_cap_micros <= total_cap_micros),
  constraint founder_ai_test_approvals_expiry check (expires_at > approved_at and expires_at <= approved_at + interval '90 days')
);
comment on table public.founder_ai_test_approvals is 'Founder approvals of a total and a daily cap for founder-only live AI testing (migration 134). Append-only; written by admin_approve_founder_ai_test and admin_revoke_founder_ai_test.';
alter table public.founder_ai_test_approvals enable row level security;
revoke all on table public.founder_ai_test_approvals from public, anon, authenticated;
grant select on table public.founder_ai_test_approvals to authenticated;
create policy founder_ai_test_approvals_admin_read on public.founder_ai_test_approvals for select to authenticated using ((select public.is_admin()));

create or replace function public.founder_ai_test_approvals_append_only()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'founder_ai_test_approvals is append-only' using errcode = '42501';
  end if;
  if new.id <> old.id or new.approved_at <> old.approved_at or new.total_cap_micros <> old.total_cap_micros
     or new.daily_cap_micros <> old.daily_cap_micros or new.expires_at <> old.expires_at or new.statement <> old.statement
     or (new.approved_by is distinct from old.approved_by and new.approved_by is not null)
     or (old.revoked_at is not null and new.revoked_at is distinct from old.revoked_at)
     or (old.revoked_at is not null and new.revoke_reason is distinct from old.revoke_reason)
     or (new.revoked_by is distinct from old.revoked_by and new.revoked_by is not null and old.revoked_at is not null)
     or (old.superseded_at is not null and new.superseded_at is distinct from old.superseded_at) then
    raise exception 'founder_ai_test_approvals is append-only' using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke all on function public.founder_ai_test_approvals_append_only() from public, anon, authenticated;
create trigger founder_ai_test_approvals_append_only before update or delete on public.founder_ai_test_approvals
  for each row execute function public.founder_ai_test_approvals_append_only();

-- ------------------------------------------------------------------------------------------------ 2. requests
create table public.founder_ai_test_requests (
  id uuid primary key default gen_random_uuid(),
  approval_id uuid not null references public.founder_ai_test_approvals (id),
  -- Kept when the account is deleted: the money record stays, without the account.
  user_id uuid references auth.users (id) on delete set null,
  usage_id uuid unique,
  assistant text not null check (assistant in ('coach', 'biblical')),
  kind text not null check (kind in ('chat', 'plan', 'bible_study')),
  tier text not null check (tier in ('fast', 'smart')),
  model text check (model is null or char_length(model) <= 100),
  held_micros bigint not null check (held_micros >= 0),
  settled_micros bigint check (settled_micros is null or settled_micros >= 0),
  status text not null default 'held' check (status in ('held', 'settled')),
  failure_kind text check (failure_kind is null or char_length(failure_kind) <= 40),
  latency_ms integer check (latency_ms is null or latency_ms >= 0),
  answer_source text check (answer_source is null or answer_source in ('live', 'simulated', 'stand_in')),
  created_at timestamptz not null default now(),
  settled_at timestamptz,
  constraint founder_ai_test_requests_settled check ((status = 'held') = (settled_micros is null))
);
comment on table public.founder_ai_test_requests is 'One row per founder live AI test request: money and routing only, no text (migration 134).';
create index founder_ai_test_requests_created_idx on public.founder_ai_test_requests (created_at);
create index founder_ai_test_requests_user_idx on public.founder_ai_test_requests (user_id);
create index founder_ai_test_requests_approval_idx on public.founder_ai_test_requests (approval_id);
alter table public.founder_ai_test_requests enable row level security;
revoke all on table public.founder_ai_test_requests from public, anon, authenticated;
grant select on table public.founder_ai_test_requests to authenticated;
create policy founder_ai_test_requests_admin_read on public.founder_ai_test_requests for select to authenticated using ((select public.is_admin()));

-- Rows are kept: settlement fills them in once; a deleted account clears the user id; nothing else changes them.
create or replace function public.founder_ai_test_requests_guard()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'founder_ai_test_requests rows are kept' using errcode = '42501';
  end if;
  if new.id <> old.id or new.approval_id <> old.approval_id or new.usage_id is distinct from old.usage_id
     or new.assistant <> old.assistant or new.kind <> old.kind or new.tier <> old.tier or new.held_micros <> old.held_micros
     or new.created_at <> old.created_at
     or (new.user_id is distinct from old.user_id and new.user_id is not null)
     or (old.status = 'settled' and (new.status <> 'settled' or new.settled_micros <> old.settled_micros)) then
    raise exception 'founder_ai_test_requests rows are kept' using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke all on function public.founder_ai_test_requests_guard() from public, anon, authenticated;
create trigger founder_ai_test_requests_guard before update or delete on public.founder_ai_test_requests
  for each row execute function public.founder_ai_test_requests_guard();

-- ------------------------------------------------------------------------------------------------ 3. tickets
create table public.founder_ai_test_tickets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create index founder_ai_test_tickets_user_idx on public.founder_ai_test_tickets (user_id);
alter table public.founder_ai_test_tickets enable row level security;
-- No policies: only the functions below read or write it.
revoke all on table public.founder_ai_test_tickets from public, anon, authenticated;

-- ------------------------------------------------------------------------------------------------ 4. usage mark
alter table public.ai_usage_events add column if not exists founder_test boolean not null default false;

-- ------------------------------------------------------------------------------------------------ 5. helpers
create or replace function public.founder_ai_test_usd(p_micros bigint)
returns text
language sql
immutable
set search_path = public
as $$
  select '$' || to_char(p_micros / 1000000.0, 'FM999990.00');
$$;
revoke all on function public.founder_ai_test_usd(bigint) from public, anon, authenticated;
grant execute on function public.founder_ai_test_usd(bigint) to service_role;

-- What one founder test request holds while it runs: at least the estimated worst case of its route
-- (docs/phase-5/ECONOMICS.md section 2.3, with the 1-hour cache settings): everyday model $0.03 (worst $0.022), a
-- program draft $0.30 (worst $0.284), the larger model $0.65 (worst $0.595). tests/unit/founder-ai-test.test.ts keeps
-- these at or above the worst cases.
create or replace function public.founder_ai_test_hold(p_kind text, p_tier text)
returns bigint
language sql
immutable
set search_path = public
as $$
  select case when p_kind = 'plan' then 300000::bigint when p_tier = 'fast' then 30000::bigint else 650000::bigint end;
$$;
revoke all on function public.founder_ai_test_hold(text, text) from public, anon, authenticated;
grant execute on function public.founder_ai_test_hold(text, text) to service_role;

-- Why the caller (from their own JWT) may not use founder testing, or null when they may. Internal.
create or replace function public.founder_ai_test_ineligible_reason()
returns text
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    return 'signed_out';
  end if;
  if not public.is_admin() then
    return 'not_admin';
  end if;
  if not exists (select 1 from public.ai_live_testers t where t.user_id = v_uid and (t.expires_at is null or t.expires_at > now())) then
    return 'not_tester';
  end if;
  if exists (select 1 from auth.users u where u.id = v_uid and coalesce(u.raw_app_meta_data ->> 'demo', '') = 'true') then
    return 'demo_account';
  end if;
  return null;
end;
$$;
revoke all on function public.founder_ai_test_ineligible_reason() from public, anon, authenticated;

-- The approval in force and what founder testing has committed: in all (every row ever) and in the current UTC day.
create or replace function public.founder_ai_test_totals()
returns table (approval_id uuid, total_cap_micros bigint, daily_cap_micros bigint, expires_at timestamptz, total_micros bigint, day_micros bigint, day_requests integer)
language sql
stable
security definer
set search_path = public
as $$
  select a.id, a.total_cap_micros, a.daily_cap_micros, a.expires_at,
         coalesce((select sum(coalesce(r.settled_micros, r.held_micros)) from public.founder_ai_test_requests r), 0)::bigint,
         coalesce((select sum(coalesce(r.settled_micros, r.held_micros)) from public.founder_ai_test_requests r
                   where r.created_at >= (date_trunc('day', now() at time zone 'utc') at time zone 'utc')), 0)::bigint,
         (select count(*) from public.founder_ai_test_requests r
           where r.created_at >= (date_trunc('day', now() at time zone 'utc') at time zone 'utc'))::integer
  from (select 1) one
  left join lateral (
    select x.* from public.founder_ai_test_approvals x
    where x.revoked_at is null and x.superseded_at is null and x.expires_at > now()
    order by x.approved_at desc limit 1
  ) a on true;
$$;
revoke all on function public.founder_ai_test_totals() from public, anon, authenticated;
grant execute on function public.founder_ai_test_totals() to service_role;

-- ------------------------------------------------------------------------------------------------ 6. caller-facing
-- For screens: whether the caller may use founder testing and, only then, the approval and the totals. An approval
-- someone else made is "not_approved" for the caller, with no figures.
create or replace function public.founder_ai_test_status()
returns table (eligible boolean, reason text, approval_id uuid, total_cap_micros bigint, daily_cap_micros bigint, expires_at timestamptz, total_micros bigint, day_micros bigint)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_reason text := public.founder_ai_test_ineligible_reason();
  t record;
begin
  if v_reason is not null then
    return query select false, v_reason, null::uuid, null::bigint, null::bigint, null::timestamptz, null::bigint, null::bigint;
    return;
  end if;
  select * into t from public.founder_ai_test_totals();
  if t.approval_id is null or not exists (select 1 from public.founder_ai_test_approvals a where a.id = t.approval_id and a.approved_by = auth.uid()) then
    return query select true, 'not_approved'::text, null::uuid, null::bigint, null::bigint, null::timestamptz, null::bigint, null::bigint;
    return;
  end if;
  return query select true, 'ready'::text,
    t.approval_id, t.total_cap_micros, t.daily_cap_micros, t.expires_at, t.total_micros, t.day_micros;
end;
$$;
revoke all on function public.founder_ai_test_status() from public, anon;
grant execute on function public.founder_ai_test_status() to authenticated;

-- A single-use ticket for one founder test reservation, for the caller only. Refused (and nothing written) for anyone
-- who is not an administrator (checked first, here, whatever founder_ai_test_ineligible_reason says), who is not
-- otherwise eligible, and while no approval the caller made is in force. Rows stay bounded: expired tickets are removed
-- on every call, and a caller holding 200 tickets (the daily request limit, so more could never all be used) gets no
-- more until some are used or expire. Only the administrator whose approval is in force gets tickets at all.
create or replace function public.founder_ai_test_ticket()
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_reason text := public.founder_ai_test_ineligible_reason();
  v_uid uuid := auth.uid();
  v_id uuid;
begin
  if not public.is_admin() then
    raise exception 'founder_test_not_eligible: %', coalesce(v_reason, 'not_admin') using errcode = '42501';
  end if;
  if v_reason is not null then
    raise exception 'founder_test_not_eligible: %', v_reason using errcode = '42501';
  end if;
  if not exists (select 1 from public.founder_ai_test_approvals a where a.revoked_at is null and a.superseded_at is null and a.expires_at > now() and a.approved_by = v_uid) then
    raise exception 'founder_test_not_approved' using errcode = 'P0001';
  end if;
  -- One caller's tickets are counted and added one call at a time, so a burst can't pass the bound.
  perform pg_advisory_xact_lock(hashtextextended('founder_ai_test_ticket:' || v_uid::text, 0));
  delete from public.founder_ai_test_tickets t where t.expires_at < now() - interval '1 minute';
  if (select count(*) from public.founder_ai_test_tickets t where t.user_id = v_uid) >= 200 then
    raise exception 'founder_test_ticket_limit' using errcode = 'P0001';
  end if;
  insert into public.founder_ai_test_tickets (user_id, expires_at) values (v_uid, now() + interval '60 seconds') returning id into v_id;
  return v_id;
end;
$$;
revoke all on function public.founder_ai_test_ticket() from public, anon;
grant execute on function public.founder_ai_test_ticket() to authenticated;

-- ------------------------------------------------------------------------------------------------ 7. reservation
create or replace function public.reserve_founder_ai_test(
  p_ticket uuid,
  p_user uuid,
  p_assistant text,
  p_kind text,
  p_tier text,
  p_per_minute integer,
  p_global_budget_micros bigint,
  p_max_inflight_user integer,
  p_max_inflight_global integer,
  p_inflight_seconds integer,
  p_global_daily_budget_micros bigint,
  p_route_reason text,
  p_deployment_ceiling_micros bigint
)
returns table (usage_id uuid, model_tier text, request_id uuid, held_micros bigint, downgrade_reason text)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ticket_user uuid;
  v_ticket_expires timestamptz;
  t record;
  v_ceiling bigint := coalesce(p_deployment_ceiling_micros, 0);
  v_total_cap bigint;
  v_day_cap bigint;
  v_hold bigint;
  v_month timestamptz := date_trunc('month', now() at time zone 'utc') at time zone 'utc';
  v_total integer;
  v_plans integer;
  v_smart integer;
  v_spent bigint;
  r record;
  v_request uuid;
begin
  if p_assistant is null or p_assistant not in ('coach', 'biblical')
     or (p_assistant = 'coach' and p_kind not in ('chat', 'plan'))
     or (p_assistant = 'biblical' and p_kind <> 'bible_study')
     or p_tier not in ('fast', 'smart') then
    raise exception 'founder_test_assistant' using errcode = 'P0001';
  end if;
  delete from public.founder_ai_test_tickets k where k.id = p_ticket returning k.user_id, k.expires_at into v_ticket_user, v_ticket_expires;
  if v_ticket_user is null or v_ticket_user <> p_user or v_ticket_expires < now() then
    raise exception 'founder_test_ticket' using errcode = 'P0001';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('founder_ai_test', 0));
  -- The member lock reserve_ai_usage takes next (re-entrant), taken first so the member figures read below can't move.
  perform pg_advisory_xact_lock(hashtextextended('ai_usage:' || p_user::text, 0));

  if v_ceiling <= 0 then
    raise exception 'founder_test_inert' using errcode = 'P0001';
  end if;
  select * into t from public.founder_ai_test_totals();
  -- The approval in force must be the requester's own (a ticket taken before someone else's approval replaced it fails).
  if t.approval_id is null or not exists (select 1 from public.founder_ai_test_approvals a where a.id = t.approval_id and a.approved_by = p_user) then
    raise exception 'founder_test_not_approved' using errcode = 'P0001';
  end if;
  -- Still on the live AI tester list: a ticket taken before removal from it is refused here, not only the next ticket.
  if not exists (select 1 from public.ai_live_testers lt where lt.user_id = p_user and (lt.expires_at is null or lt.expires_at > now())) then
    raise exception 'founder_test_not_eligible: not_tester' using errcode = '42501';
  end if;
  v_total_cap := least(t.total_cap_micros, v_ceiling);
  v_day_cap := least(t.daily_cap_micros, v_ceiling);
  v_hold := public.founder_ai_test_hold(p_kind, p_tier);
  if t.total_micros + v_hold > v_total_cap then
    raise exception 'founder_test_total_cap' using errcode = 'P0001';
  end if;
  if t.day_micros + v_hold > v_day_cap then
    raise exception 'founder_test_daily_cap' using errcode = 'P0001';
  end if;
  if t.day_requests >= 200 then
    raise exception 'founder_test_daily_count' using errcode = 'P0001';
  end if;

  -- This account's own figures this month, read as reserve_ai_usage reads them, so its member allowance leaves exactly
  -- room for this request: the founder caps above decide, not the plan.
  select count(*) filter (where e.kind <> 'weekly_report'), count(*) filter (where e.kind = 'plan'), count(*) filter (where e.model_tier = 'smart'),
         coalesce(sum(case when e.finalized_at is null then e.reserved_micros else e.cost_micros end), 0)
    into v_total, v_plans, v_smart, v_spent
    from public.ai_usage_events e where e.user_id = p_user and e.created_at >= v_month;

  select * into r from public.reserve_ai_usage(
    p_user, p_kind, p_tier, v_total + 1, v_plans + 1, v_smart + 1, p_per_minute, v_hold, v_spent + v_hold,
    p_global_budget_micros, p_max_inflight_user, p_max_inflight_global, p_inflight_seconds,
    public.founder_ai_test_hold(p_kind, 'fast'), p_global_daily_budget_micros, p_route_reason);

  update public.ai_usage_events e set founder_test = true where e.id = r.usage_id;
  insert into public.founder_ai_test_requests (approval_id, user_id, usage_id, assistant, kind, tier, held_micros)
    values (t.approval_id, p_user, r.usage_id, p_assistant, p_kind, r.model_tier, public.founder_ai_test_hold(p_kind, r.model_tier))
    returning id into v_request;

  usage_id := r.usage_id;
  model_tier := r.model_tier;
  request_id := v_request;
  held_micros := public.founder_ai_test_hold(p_kind, r.model_tier);
  downgrade_reason := r.downgrade_reason;
  return next;
end;
$$;
revoke all on function public.reserve_founder_ai_test(uuid, uuid, text, text, text, integer, bigint, integer, integer, integer, bigint, text, bigint) from public, anon, authenticated;
grant execute on function public.reserve_founder_ai_test(uuid, uuid, text, text, text, integer, bigint, integer, integer, integer, bigint, text, bigint) to service_role;

-- ------------------------------------------------------------------------------------------------ 8. settlement
-- A request that cost more than it held stops founder testing at once (the holds are sized so this should never happen;
-- if it does, the caps can no longer be trusted to bound the next request). The cost is still recorded in full. Whatever
-- approval is in force when the request settles is revoked, with no administrator named, even when it is not the one
-- the request was reserved under (the founder may have approved new caps while it ran). It takes the founder testing
-- lock, as approving, revoking and reserving do, so no reservation passes under an approval it is stopping. The audit
-- log always records it: the approval stopped, or none when nothing was in force. Nothing more starts until a new
-- approval. Called only from the settlement functions below.
create or replace function public.founder_ai_test_stop_if_over(p_usage_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_approval uuid;
  v_held bigint;
  v_settled bigint;
  v_stopped uuid[];
begin
  select f.approval_id, f.held_micros, f.settled_micros into v_approval, v_held, v_settled
    from public.founder_ai_test_requests f
    where f.usage_id = p_usage_id and f.status = 'settled';
  if v_approval is null or v_settled <= v_held then
    return;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('founder_ai_test', 0));
  with stopped as (
    update public.founder_ai_test_approvals a
      set revoked_at = now(), revoke_reason = 'Stopped automatically: a request cost more than it held'
      where a.revoked_at is null and a.superseded_at is null
      returning a.id
  )
  select coalesce(array_agg(stopped.id), '{}'::uuid[]) into v_stopped from stopped;
  insert into public.admin_audit_logs (actor_id, action, entity_type, entity_id, details)
    values (null, 'founder_ai_test.auto_stop', 'founder_ai_test_approval', v_stopped[1]::text,
            jsonb_build_object('held_micros', v_held, 'settled_micros', v_settled, 'reserved_under', v_approval,
                               'stopped', cardinality(v_stopped), 'stopped_ids', to_jsonb(v_stopped)));
end;
$$;
revoke all on function public.founder_ai_test_stop_if_over(uuid) from public, anon, authenticated;

-- A failed founder request: settled at what the provider billed, then released as any request (release_ai_usage), with
-- the same charge so the app-wide figures agree. When what was billed can't be known (cut off by a time-out or a
-- cancel, a reply the app couldn't read, an unknown failure, a server that died, or no kind given at all, which
-- release_ai_usage records as unknown), it is settled at no less than its hold: the provider may have billed the whole
-- request, and the founder caps never count less than that.
--
-- Lock order. A reservation takes the founder testing lock, then the account's lock, then the app-wide budget lock, and
-- then its clean-up deletes stale holds (any account's), each delete settling that hold's founder row. A settlement that
-- held the usage row or the founder row first and then waited for one of those locks could deadlock with a reservation
-- whose clean-up reached the same request. So this takes them in the reservation's order before touching either row.
create or replace function public.release_founder_ai_test(p_usage_id uuid, p_charge_micros bigint default 0, p_failure_kind text default null)
returns table (outcome text, period text, threshold integer, spent_micros bigint, budget_micros bigint)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_charge bigint := greatest(coalesce(p_charge_micros, 0), 0);
  v_held bigint;
  v_user uuid;
begin
  perform pg_advisory_xact_lock(hashtextextended('founder_ai_test', 0));
  select e.user_id into v_user from public.ai_usage_events e where e.id = p_usage_id and e.finalized_at is null;
  if v_user is not null then
    perform pg_advisory_xact_lock(hashtextextended('ai_usage:' || v_user::text, 0));
    perform pg_advisory_xact_lock(hashtextextended('ai_budget:global', 0));
    perform 1 from public.ai_usage_events e where e.id = p_usage_id and e.finalized_at is null for update;
  end if;
  select f.held_micros into v_held from public.founder_ai_test_requests f
    where f.usage_id = p_usage_id and f.status = 'held'
      and exists (select 1 from public.ai_usage_events e where e.id = p_usage_id and e.finalized_at is null);
  if v_held is not null and coalesce(p_failure_kind, 'unknown') in ('timeout', 'cancelled', 'unreadable', 'unknown', 'server_died') then
    v_charge := greatest(v_charge, v_held);
  end if;
  update public.founder_ai_test_requests f
    set settled_micros = v_charge, status = 'settled', settled_at = now(), failure_kind = coalesce(p_failure_kind, 'unknown')
    where f.usage_id = p_usage_id and f.status = 'held'
      and exists (select 1 from public.ai_usage_events e where e.id = p_usage_id and e.finalized_at is null);
  if found then
    perform public.founder_ai_test_stop_if_over(p_usage_id);
  end if;
  return query select * from public.release_ai_usage(p_usage_id, v_charge, p_failure_kind);
end;
$$;
revoke all on function public.release_founder_ai_test(uuid, bigint, text) from public, anon, authenticated;
grant execute on function public.release_founder_ai_test(uuid, bigint, text) to service_role;

-- An answered founder request (or one charged without a result): finalize_ai_usage, after the same locks in the same
-- order as release_founder_ai_test, for the same reason. finalize_ai_usage itself is unchanged (members' requests); its
-- trigger settles the founder row and stops founder testing on an over-run, under locks already held.
create or replace function public.finalize_founder_ai_test(
  p_usage_id uuid,
  p_model text,
  p_input_tokens integer,
  p_output_tokens integer,
  p_cost_micros bigint,
  p_cache_read_tokens integer default 0,
  p_cache_write_tokens integer default 0,
  p_no_cache_cost_micros bigint default null
)
returns table (period text, threshold integer, spent_micros bigint, budget_micros bigint)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid;
begin
  perform pg_advisory_xact_lock(hashtextextended('founder_ai_test', 0));
  select e.user_id into v_user from public.ai_usage_events e where e.id = p_usage_id and e.finalized_at is null;
  if v_user is null then
    -- Already closed (settled, released, or closed by the clean-up at its hold): nothing to record.
    return;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('ai_usage:' || v_user::text, 0));
  perform pg_advisory_xact_lock(hashtextextended('ai_budget:global', 0));
  perform 1 from public.ai_usage_events e where e.id = p_usage_id and e.finalized_at is null for update;
  return query select * from public.finalize_ai_usage(p_usage_id, p_model, p_input_tokens, p_output_tokens, p_cost_micros,
    p_cache_read_tokens, p_cache_write_tokens, p_no_cache_cost_micros);
end;
$$;
revoke all on function public.finalize_founder_ai_test(uuid, text, integer, integer, bigint, integer, integer, bigint) from public, anon, authenticated;
grant execute on function public.finalize_founder_ai_test(uuid, text, integer, integer, bigint, integer, integer, bigint) to service_role;

create or replace function public.founder_ai_test_settle_on_update()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if old.finalized_at is null and new.finalized_at is not null then
    update public.founder_ai_test_requests f
      set settled_micros = greatest(coalesce(new.cost_micros, 0), 0), status = 'settled', settled_at = now(), model = new.model, failure_kind = new.failure_kind
      where f.usage_id = new.id and f.status = 'held';
    if found then
      perform public.founder_ai_test_stop_if_over(new.id);
    end if;
  end if;
  if new.latency_ms is distinct from old.latency_ms or new.answer_source is distinct from old.answer_source or new.model is distinct from old.model then
    update public.founder_ai_test_requests f
      set latency_ms = new.latency_ms, answer_source = new.answer_source, model = coalesce(new.model, f.model)
      where f.usage_id = new.id;
  end if;
  return null;
end;
$$;
revoke all on function public.founder_ai_test_settle_on_update() from public, anon, authenticated;
create trigger ai_usage_events_founder_settle after update on public.ai_usage_events
  for each row when (new.founder_test) execute function public.founder_ai_test_settle_on_update();

-- A founder usage row removed while still open (stale-hold cleanup, a dead attempt given back, a plain release): settled
-- at its hold, so the founder caps never count less than was held.
create or replace function public.founder_ai_test_settle_on_delete()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.founder_ai_test_requests f
    set settled_micros = f.held_micros, status = 'settled', settled_at = now(), failure_kind = coalesce(old.failure_kind, 'released')
    where f.usage_id = old.id and f.status = 'held';
  return old;
end;
$$;
revoke all on function public.founder_ai_test_settle_on_delete() from public, anon, authenticated;
create trigger ai_usage_events_founder_delete before delete on public.ai_usage_events
  for each row when (old.founder_test) execute function public.founder_ai_test_settle_on_delete();

-- ------------------------------------------------------------------------------------------------ 9. administrators
create or replace function public.admin_approve_founder_ai_test(p_total_usd numeric, p_daily_usd numeric, p_expires_on date, p_statement text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_total bigint;
  v_daily bigint;
  v_expires timestamptz;
  v_statement text := btrim(coalesce(p_statement, ''));
  v_id uuid;
begin
  if not public.is_admin() then
    raise exception 'founder_test_admin_only' using errcode = '42501';
  end if;
  -- Approvals, revocations and reservations take turns, so two approvals made at the same moment can't both stay in
  -- force (each supersedes whatever the one before it left in force).
  perform pg_advisory_xact_lock(hashtextextended('founder_ai_test', 0));
  if p_total_usd is null or p_daily_usd is null or p_expires_on is null then
    raise exception 'founder_test_approval_incomplete' using errcode = '22023';
  end if;
  -- Whole cents only: the statement quotes the amounts in cents, so nothing between two cents is approved unquoted.
  if p_total_usd <> round(p_total_usd, 2) or p_daily_usd <> round(p_daily_usd, 2) then
    raise exception 'founder_test_amount' using errcode = '22023';
  end if;
  v_total := round(p_total_usd * 1000000);
  v_daily := round(p_daily_usd * 1000000);
  v_expires := (p_expires_on::timestamp + interval '1 day') at time zone 'utc';
  if position(public.founder_ai_test_usd(v_total) in v_statement) = 0 or position(public.founder_ai_test_usd(v_daily) in v_statement) = 0 then
    raise exception 'founder_test_statement' using errcode = '22023';
  end if;
  update public.founder_ai_test_approvals a set superseded_at = now() where a.revoked_at is null and a.superseded_at is null;
  insert into public.founder_ai_test_approvals (approved_by, total_cap_micros, daily_cap_micros, expires_at, statement)
    values (auth.uid(), v_total, v_daily, v_expires, v_statement)
    returning id into v_id;
  insert into public.admin_audit_logs (actor_id, action, entity_type, entity_id, details)
    values (auth.uid(), 'founder_ai_test.approve', 'founder_ai_test_approval', v_id::text,
            jsonb_build_object('total_cap_micros', v_total, 'daily_cap_micros', v_daily, 'expires_at', v_expires, 'statement', v_statement));
  return v_id;
end;
$$;
revoke all on function public.admin_approve_founder_ai_test(numeric, numeric, date, text) from public, anon;
grant execute on function public.admin_approve_founder_ai_test(numeric, numeric, date, text) to authenticated;

create or replace function public.admin_revoke_founder_ai_test(p_reason text)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_reason text := btrim(coalesce(p_reason, ''));
  v_count integer;
begin
  if not public.is_admin() then
    raise exception 'founder_test_admin_only' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('founder_ai_test', 0));
  if char_length(v_reason) not between 5 and 500 then
    raise exception 'founder_test_reason' using errcode = '22023';
  end if;
  update public.founder_ai_test_approvals a set revoked_at = now(), revoked_by = auth.uid(), revoke_reason = v_reason
    where a.revoked_at is null and a.superseded_at is null;
  get diagnostics v_count = row_count;
  insert into public.admin_audit_logs (actor_id, action, entity_type, entity_id, details)
    values (auth.uid(), 'founder_ai_test.revoke', 'founder_ai_test_approval', null, jsonb_build_object('reason', v_reason, 'revoked', v_count));
  return v_count;
end;
$$;
revoke all on function public.admin_revoke_founder_ai_test(text) from public, anon;
grant execute on function public.admin_revoke_founder_ai_test(text) to authenticated;
