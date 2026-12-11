-- Migration 118: scheduled jobs (E-06).
--
-- 1. public.job_runs: one row per run of a scheduled job, whoever ran it (pg_cron here, or the host's scheduler calling
--    a CRON_SECRET route). Service role only; holds counts, never member data. Kept 90 days.
-- 2. public.run_expire_old_sessions: the session-expiry job (migration 090) run by pg_cron itself, daily, so it no longer
--    waits for a host scheduler and needs no secret in the database. It records each run, success or failure.
-- 3. public.job_freshness: the last run of each named job, for the readiness check's advisory "jobs" check (a job that
--    failed or has not run in time is reported, alert J4 in docs/operations/ALERT_RULES.md).
--
-- The weekly report, AI retention and billing reconciliation stay on their CRON_SECRET routes (they run app code); they
-- record their runs here too. Calling them from the database would mean storing CRON_SECRET in it, a decision left to
-- the owner.
--
-- Rollback:
--   select cron.unschedule('expire-old-sessions');   -- where pg_cron is installed
--   drop function if exists public.job_freshness(text[]);
--   drop function if exists public.run_expire_old_sessions(integer);
--   drop function if exists public.record_job_run(text, boolean, jsonb);
--   drop table if exists public.job_runs;

create table if not exists public.job_runs (
  id bigint generated always as identity primary key,
  job text not null check (job ~ '^[a-z0-9-]{1,40}$'),
  finished_at timestamptz not null default now(),
  ok boolean not null,
  detail jsonb not null default '{}'::jsonb check (pg_column_size(detail) <= 2048)
);
create index if not exists job_runs_job_finished_idx on public.job_runs (job, finished_at desc);
alter table public.job_runs enable row level security;
revoke all on public.job_runs from public, anon, authenticated;
grant select, insert, delete on public.job_runs to service_role;
comment on table public.job_runs is 'One row per scheduled-job run (pg_cron or a CRON_SECRET route): ok and counts only. Service role only; kept 90 days.';

-- Records one run. The routes call it through the service role after their work; pg_cron jobs call it from SQL.
create or replace function public.record_job_run(p_job text, p_ok boolean, p_detail jsonb default '{}'::jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.job_runs (job, ok, detail) values (p_job, p_ok, coalesce(p_detail, '{}'::jsonb));
  -- Retention: a cheap indexed delete per job, so the table never grows past about 90 days of runs.
  delete from public.job_runs where job = p_job and finished_at < now() - interval '90 days';
end;
$$;
revoke all on function public.record_job_run(text, boolean, jsonb) from public, anon, authenticated;
grant execute on function public.record_job_run(text, boolean, jsonb) to service_role;

-- The session-expiry job with its run record. A failure is recorded (and its SQLSTATE kept) instead of raised, so the
-- record survives; job_freshness then reports the job as failing.
create or replace function public.run_expire_old_sessions(p_max_age_days integer default 30)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ended integer;
begin
  begin
    v_ended := public.expire_old_sessions(p_max_age_days);
  exception when others then
    perform public.record_job_run('expire-old-sessions', false, jsonb_build_object('sqlstate', sqlstate, 'days', p_max_age_days));
    return null;
  end;
  perform public.record_job_run('expire-old-sessions', true, jsonb_build_object('ended', v_ended, 'days', p_max_age_days));
  return v_ended;
end;
$$;
revoke all on function public.run_expire_old_sessions(integer) from public, anon, authenticated;
grant execute on function public.run_expire_old_sessions(integer) to service_role;

-- For each named job: seconds since its last successful run, whether its latest run succeeded, and how many runs are
-- recorded at all. At most 20 names.
create or replace function public.job_freshness(p_jobs text[])
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_job text;
  v_out jsonb := '{}'::jsonb;
  v_last_ok timestamptz;
  v_latest_ok boolean;
  v_runs bigint;
begin
  if coalesce(cardinality(p_jobs), 0) > 20 then
    raise exception 'too many jobs' using errcode = '22023';
  end if;
  foreach v_job in array coalesce(p_jobs, '{}'::text[]) loop
    select max(finished_at) filter (where ok), count(*) into v_last_ok, v_runs from public.job_runs where job = v_job;
    select ok into v_latest_ok from public.job_runs where job = v_job order by finished_at desc, id desc limit 1;
    v_out := v_out || jsonb_build_object(v_job, jsonb_build_object(
      'runs', v_runs,
      'latest_ok', v_latest_ok,
      'last_ok_age_seconds', case when v_last_ok is null then null else floor(extract(epoch from now() - v_last_ok)) end
    ));
    v_latest_ok := null;
  end loop;
  return v_out;
end;
$$;
revoke all on function public.job_freshness(text[]) from public, anon, authenticated;
grant execute on function public.job_freshness(text[]) to service_role;

-- Daily at 03:17 UTC, 30 days (SESSION_MAX_AGE_DAYS's default). If the deployment sets another SESSION_MAX_AGE_DAYS,
-- change the job to match: select cron.alter_job((select jobid from cron.job where jobname = 'expire-old-sessions'),
-- command => 'select public.run_expire_old_sessions(<days>)');
do $$
begin
  create extension if not exists pg_cron;
  perform cron.schedule('expire-old-sessions', '17 3 * * *', 'select public.run_expire_old_sessions(30)');
exception when others then
  raise notice 'pg_cron is not available here (%); call /api/maintenance/sessions from the host scheduler instead.', sqlerrm;
end;
$$;
