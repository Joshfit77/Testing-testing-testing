-- Read-only checks to run against a database after `supabase db push` (staging first), e.g.:
--   psql "$STAGING_DB_URL" -X -v ON_ERROR_STOP=1 -f scripts/verify-database.sql
-- Every line of the result should say ok. It changes nothing.
\pset footer off
select check_name, case when passed then 'ok' else 'FAILED: ' || detail end as result
from (
  select 'migrations applied' as check_name,
         (select count(*) from supabase_migrations.schema_migrations) >= 94 as passed,
         (select count(*)::text || ' applied; expected at least 94 (through 105)' from supabase_migrations.schema_migrations) as detail
  union all
  select 'row-level security on every public table',
         not exists (select 1 from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and not c.relrowsecurity),
         (select string_agg(relname, ', ') from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and not c.relrowsecurity)
  union all
  select 'progress photo quota trigger (O-16)',
         exists (select 1 from pg_trigger where tgname = 'progress_photos_quota' and tgrelid = 'storage.objects'::regclass),
         'missing: the storage policy still limits uploads, but not under simultaneous uploads; grant TRIGGER on storage.objects to postgres and re-run migration 086''s trigger block'
  union all
  select 'body scan photo quota trigger (O-16)',
         exists (select 1 from pg_trigger where tgname = 'body_scan_photos_quota' and tgrelid = 'storage.objects'::regclass),
         'missing: as above, migration 088'
  union all
  select 'storage insert policies call the quota checks',
         (select count(*) from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname in ('progress_photos_owner_insert', 'body_scans_owner_insert')) = 2,
         'one of the storage insert policies is missing'
  union all
  -- With reservations (097) the limits hold under simultaneous uploads even where the triggers above are missing.
  select 'photo uploads need a reservation (097)',
         (select count(*) from pg_policies where schemaname = 'storage' and tablename = 'objects'
            and policyname in ('progress_photos_owner_insert', 'body_scans_owner_insert')
            and with_check like '%has_upload_reservation(bucket_id, name)%') = 2,
         'a photo insert policy does not require a reservation: re-run migration 097'
  union all
  select 'photo byte limits count the new file (099)',
         pg_get_functiondef('public.enforce_progress_photo_quota()'::regprocedure) like '%v_size%'
           and pg_get_functiondef('public.enforce_body_scan_photo_quota()'::regprocedure) like '%v_size%'
           and exists (select 1 from pg_proc where proname = 'reserve_storage_upload' and pronargs = 3),
         'the quota functions or the sized reservation are from before migration 099'
  union all
  select 'stored photos cannot be replaced (097)',
         not exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and cmd in ('UPDATE', 'ALL')
            and (coalesce(qual, '') || coalesce(with_check, '')) ~ '(progress-photos|body-scans)'),
         'an UPDATE policy on a photo bucket lets members replace files past the byte limit'
  union all
  select 'policies evaluate helpers once per statement (094)',
         not exists (
           select 1 from pg_policies where schemaname = 'public'
             and (coalesce(qual, '') || ' ' || coalesce(with_check, '')) ~ '(?<!SELECT )(?<![[:alnum:]_.])((?:auth\.)?(?:uid|is_admin|has_ai_coach|can_log_sleep|can_add_body_scan|accountability_can_invite|friends_can_invite))\(\)'),
         'a policy calls a permission helper per row'
  union all
  select 'admin rights need a second factor',
         pg_get_functiondef('public.is_admin()'::regprocedure) like '%aal2%',
         'is_admin() does not require aal2'
  union all
  select 'the retired faith setting cannot be changed by members (103)',
         not has_column_privilege('authenticated', 'public.profiles', 'faith_enabled', 'UPDATE')
           and not exists (select 1 from public.profiles where faith_enabled is distinct from true),
         'members can still write profiles.faith_enabled, or an account holds false: re-run migration 103'
  union all
  select 'a new "unspecified" biological sex is refused (103)',
         exists (select 1 from pg_trigger where tgname = 'profiles_sex_no_new_unspecified' and tgrelid = 'public.profiles'::regclass and not tgisinternal),
         'the trigger that refuses a new unspecified sex is missing: re-run migration 103'
  union all
  select 'unfinished questionnaires are private to their member (104)',
         (select relrowsecurity from pg_class where oid = 'public.onboarding_drafts'::regclass)
           and not has_table_privilege('anon', 'public.onboarding_drafts', 'SELECT'),
         'onboarding_drafts is missing row level security or is readable when signed out'
  union all
  select 'awards are written by the server only (105)',
         (select relrowsecurity from pg_class where oid = 'public.member_awards'::regclass)
           and not has_table_privilege('authenticated', 'public.member_awards', 'INSERT')
           and not has_table_privilege('authenticated', 'public.member_awards', 'UPDATE')
           and not has_table_privilege('authenticated', 'public.member_awards', 'DELETE')
           and not has_table_privilege('anon', 'public.member_awards', 'SELECT')
           and not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'member_awards' and cmd <> 'SELECT'),
         'members can write member_awards, or it is readable when signed out'
  union all
  select 'members cannot choose when a record was written (105)',
         (select count(*) from pg_trigger where tgname like '%\_server\_created\_at' and not tgisinternal) = 8,
         'one of the eight server_created_at triggers is missing: re-run migration 105'
  union all
  select 'billing tables not writable by members',
         not exists (select 1 from pg_policies where schemaname = 'public' and cmd <> 'SELECT'
           and tablename in ('billing_customers','store_subscriptions','subscriptions','user_entitlements','stripe_events','revenuecat_events')),
         'a member-facing write policy exists on a billing table'
) checks
order by 1;
