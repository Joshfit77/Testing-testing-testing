-- Migration 116: readiness_check() for the database-aware readiness route GET /api/health/ready (E-09a).
--
-- /api/health stays a liveness check (the process answers). The readiness route asks the database, in one short call
-- through the service role, whether this deployment can serve members: the database answers, the schema has the
-- functions and columns the deployed code expects (markers named by the caller, src/server/services/readiness.ts), the
-- scheduled database job (pg_cron 'faith-journeys-settle', migration 053) is present, active and ran recently (reported
-- to operators; it does not make the deployment unready on its own), and the
-- member-facing AI switches are in the state the deployment expects. It reads catalog entries, the migration history,
-- pg_cron's own bookkeeping and named feature flags only: never a member row. It answers with counts, booleans and
-- ages in seconds; the route turns those into pass/fail and shows details only to a caller holding READINESS_TOKEN.
--
-- Security: security definer (it reads the cron schema and the migration history, which the service role may not),
-- search_path empty, every name qualified. Callable by the service role only (revoked from public, anon and
-- authenticated), so it is not part of the public API surface (tests/integration/api-function-surface.test.ts). The
-- caller's marker lists are capped at 50 entries each and only tested for existence.
--
-- Roll back:
--   drop function if exists public.readiness_check(text[], text[], text, text[]);
--   (the readiness route then answers not ready, which is safe: /api/health is unaffected)

create or replace function public.readiness_check(
  p_functions text[] default '{}',
  p_columns text[] default '{}',
  p_cron_job text default null,
  p_flags text[] default '{}'
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
set lock_timeout = '1s'
as $$
declare
  v_name text;
  v_missing_functions integer := 0;
  v_missing_columns integer := 0;
  v_latest text;
  v_cron jsonb := jsonb_build_object('available', false);
  v_jobid bigint;
  v_active boolean;
  v_status text;
  v_last timestamptz;
  v_flags jsonb := '{}'::jsonb;
begin
  if coalesce(cardinality(p_functions), 0) > 50 or coalesce(cardinality(p_columns), 0) > 50 or coalesce(cardinality(p_flags), 0) > 50 then
    raise exception 'too many readiness markers' using errcode = '22023';
  end if;

  -- 1. Schema markers: functions by signature ('public.name(argtypes)'), columns as 'table.column' in public.
  foreach v_name in array coalesce(p_functions, '{}'::text[]) loop
    if pg_catalog.to_regprocedure(v_name) is null then
      v_missing_functions := v_missing_functions + 1;
    end if;
  end loop;
  foreach v_name in array coalesce(p_columns, '{}'::text[]) loop
    if not exists (
      select 1
      from pg_catalog.pg_attribute a
      join pg_catalog.pg_class c on c.oid = a.attrelid
      join pg_catalog.pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public'
        and c.relname = pg_catalog.split_part(v_name, '.', 1)
        and a.attname = pg_catalog.split_part(v_name, '.', 2)
        and a.attnum > 0
        and not a.attisdropped
    ) then
      v_missing_columns := v_missing_columns + 1;
    end if;
  end loop;

  -- The newest migration the Supabase CLI recorded (absent where migrations were applied by hand): informational.
  if pg_catalog.to_regclass('supabase_migrations.schema_migrations') is not null then
    execute 'select max(version)::text from supabase_migrations.schema_migrations' into v_latest;
  end if;

  -- 2. The scheduled database job (pg_cron, where the extension is installed).
  if p_cron_job is not null and pg_catalog.to_regclass('cron.job') is not null then
    execute 'select jobid, active from cron.job where jobname = $1 order by jobid limit 1' into v_jobid, v_active using p_cron_job;
    if v_jobid is null then
      v_cron := jsonb_build_object('available', true, 'present', false);
    else
      if pg_catalog.to_regclass('cron.job_run_details') is not null then
        -- runid only grows, so its index finds the newest run without scanning the history.
        execute 'select status, coalesce(end_time, start_time) from cron.job_run_details where jobid = $1 order by runid desc limit 1'
          into v_status, v_last using v_jobid;
      end if;
      v_cron := jsonb_build_object(
        'available', true,
        'present', true,
        'active', coalesce(v_active, false),
        'last_status', v_status,
        'last_run_age_seconds', case when v_last is null then null else greatest(0, floor(extract(epoch from (pg_catalog.now() - v_last))))::bigint end,
        -- How long the database server has been up: the caller allows "no run recorded yet" only within a grace period,
        -- so a job pg_cron never runs (for example, scheduled from another database, or run logging off) does not pass forever.
        'server_uptime_seconds', greatest(0, floor(extract(epoch from (pg_catalog.now() - pg_catalog.pg_postmaster_start_time()))))::bigint
      );
    end if;
  end if;

  -- 3. Named feature flags (global switches, no member data). A flag with no row is simply absent from the answer.
  if coalesce(cardinality(p_flags), 0) > 0 then
    select coalesce(jsonb_object_agg(f.key, f.enabled), '{}'::jsonb) into v_flags
    from public.feature_flags f
    where f.key = any(p_flags);
  end if;

  return jsonb_build_object(
    'database', true,
    'missing_functions', v_missing_functions,
    'missing_columns', v_missing_columns,
    'latest_recorded_migration', v_latest,
    'cron', v_cron,
    'flags', v_flags
  );
end;
$$;

revoke all on function public.readiness_check(text[], text[], text, text[]) from public, anon, authenticated;
grant execute on function public.readiness_check(text[], text[], text, text[]) to service_role;

comment on function public.readiness_check(text[], text[], text, text[]) is
  'Readiness probe for GET /api/health/ready (migration 116): schema markers, pg_cron job state, named feature flags. Counts and booleans only; service role only.';
