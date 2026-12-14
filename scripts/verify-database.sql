-- Read-only checks to run against a database after `supabase db push` (staging first), e.g.:
--   psql "$STAGING_DB_URL" -X -v ON_ERROR_STOP=1 -f scripts/verify-database.sql
-- or locally: npm run db:verify. How to run it against a hosted database, what each block proves and what it cannot
-- prove: docs/operations/DATABASE_VERIFICATION.md.
--
-- It changes nothing: everything runs inside one READ ONLY transaction (Postgres itself refuses any write in it) that
-- is rolled back at the end. It reads the catalog, the migration history, pg_cron's job table and a few named feature
-- flags and settings; it never reads a member's data: the only member-related reads are two counts (profiles whose
-- retired faith setting is false, migration 103's check; and how many live AI testers have access, information only).
--
-- Result: a short summary per block and a PASS line. Any missing or wrong object makes it end with
--   ERROR:  db:verify FAILED: ...   (each failed check listed)
-- and, with ON_ERROR_STOP=1, a non-zero exit status. A WARNING is not a pass of that check: it says what could not be
-- verified here (for example pg_cron not installed) and why. A block with a warning is summarised as NOT VERIFIED (n),
-- and the PASS line then says how many checks were NOT verified; -v strict=1 turns every warning into a failure.
--
-- psql variables (all optional):
--   -v member_ai=off|on|any   what the member-facing AI switches must be (default off: both assistants closed to
--                             members, as src/server/services/readiness.ts expects by default).
--   -v verbose=1              also list every individual check.
--   -v strict=1               a WARNING (a check that could not be verified) fails the run instead of passing it.
--   -v verify_inject='...'    extra expectation lines in the format below, separated by ';' or newlines. Used by
--                             tests/integration/verify-database.test.ts to prove each kind of check fails when its
--                             object is missing; never needed in normal use.
\set ON_ERROR_STOP 1
\set QUIET on
\pset footer off
\if :{?member_ai}
\else
  \set member_ai off
\endif
\if :{?verify_inject}
\else
  \set verify_inject ''
\endif
\if :{?strict}
\else
  \set strict 0
\endif

begin transaction isolation level repeatable read, read only;
-- Never wait behind a migration or a long lock on a live database: give up instead.
set local lock_timeout = '5s';
set local statement_timeout = '120s';

select pg_catalog.set_config('verify.results', '', false) is not null as ok,
       pg_catalog.set_config('verify.spec', '', false) is not null as ok2,
       pg_catalog.set_config('verify.inject', :'verify_inject', false) is not null as ok3,
       pg_catalog.set_config('verify.member_ai', :'member_ai', false) is not null as ok4,
       pg_catalog.set_config('verify.strict', :'strict', false) is not null as ok5
\gset verify_init_

-- =====================================================================================================================
-- Block 1: base checks (migrations 001-105). Each is a yes/no question with the reason it fails.
-- =====================================================================================================================
select pg_catalog.set_config('verify.results', pg_catalog.current_setting('verify.results') || coalesce(string_agg(
         format(E'%s\t%s\t%s\t%s\n', 'base (001-105)', check_name,
                case when coalesce(passed, false) then 'ok' else 'FAILED' end,
                case when coalesce(passed, false) then '' else coalesce(detail, '') end), '' order by check_name), ''), false) is not null as ok
from (
  select 'migrations applied' as check_name,
         (select count(*) from supabase_migrations.schema_migrations) >= 125 as passed,
         (select count(*)::text || ' applied; expected at least 125 (through 136)' from supabase_migrations.schema_migrations) as detail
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
  select 'a new birth year under 18 is refused (119)',
         exists (select 1 from pg_trigger where tgname = 'profiles_birth_year_adult' and tgrelid = 'public.profiles'::regclass and not tgisinternal),
         'the trigger that refuses a new birth year under 18 is missing: re-run migration 119'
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
\gset verify_base_

-- =====================================================================================================================
-- Blocks 2+: one block per migration from 106 on. Each block only lists what must be true; the checker after the last
-- block evaluates every line the same way. One line per expectation:
--
--   <block> | <kind> | <target> | <expectation>
--
-- Kinds (targets are schema-qualified; functions by their exact argument types, as in to_regprocedure):
--   table           schema.table                     exists (an ordinary or partitioned table)
--   rls             schema.table                     row level security is enabled
--   column          schema.table.column              exists; optional "<type>" then any of "not null", "nullable",
--                                                    "generated" (e.g. "timestamp with time zone not null")
--   default         schema.table.column              its default (or generation) expression contains each text
--   constraint      schema.table.constraint          exists; its definition contains each text
--   index           schema.index                     exists; its definition contains each text
--   function        schema.fn(argtypes)              exists; optional attributes: security_definer, security_invoker,
--                                                    stable, volatile, immutable, search_path=<value>
--   function_absent schema.fn(argtypes)              does NOT exist (an old signature a later migration dropped)
--   returns         schema.fn(argtypes)              its result type contains each text
--   body            schema.fn(argtypes)              its source contains each text, IN THIS ORDER
--   body_match      schema.fn(argtypes)              its source, comments ignored, matches each regular expression
--                                                    (Postgres syntax, case-sensitive), IN THIS ORDER; for a number or
--                                                    a name that must not be widened, e.g. "v_open >= 5 then" (not 50)
--                                                    or "pg_advisory_xact_lock\(" (not _shared)
--   guard_first     schema.fn(argtypes)              "<guard> && <texts that follow it>": the guard text and then the
--                                                    texts, in order, all come BEFORE the first write in the body
--                                                    (insert into / update .. set / delete from / merge into /
--                                                    truncate, comments ignored); the guard must be present
--   execute         schema.fn(argtypes)              each listed role may execute it ("public" = every role)
--   no_execute      schema.fn(argtypes)              none of the listed roles may execute it, directly or by membership
--   grant           schema.table                     "roles: PRIVS" each role holds each privilege
--   no_grant        schema.table                     "roles: PRIVS" no listed role holds any listed privilege
--   policy          schema.table.policy              "CMD to role[,role]" then texts its USING/WITH CHECK contain
--   policy_count    schema.table                     exactly this many policies (0: server-only table)
--   no_write_policy schema.table                     no policy other than SELECT
--   trigger         schema.table.trigger             enabled, calls this function, definition contains each text
--   flag_present    feature flag key                 a row exists in public.feature_flags (values: member AI block)
--   migration       version                          recorded in supabase_migrations.schema_migrations; WARNING,
--                                                    not FAILED, when not (it may have been applied by hand)
--   cron_job        pg_cron job name                 see the pg_cron block below
-- "&&" separates several texts. Later migrations replace earlier functions, so each block checks the CURRENT shape:
-- a function redefined by a later migration is checked in the newest migration's block.
-- =====================================================================================================================

-- ---------------------------------------------------------------------------------- Migration 106: exercise media
select pg_catalog.set_config('verify.spec', pg_catalog.current_setting('verify.spec') || $spec$
106 | migration       | 20261202000106
106 | rls             | public.exercise_media
106 | column          | public.exercise_media.source              | text
106 | column          | public.exercise_media.angle               | text
106 | column          | public.exercise_media.placement           | text
106 | column          | public.exercise_media.version             | integer not null
106 | default         | public.exercise_media.version             | 1
106 | column          | public.exercise_media.supersedes_id       | uuid
106 | column          | public.exercise_media.is_published        | boolean not null
106 | default         | public.exercise_media.is_published        | true
106 | column          | public.exercise_media.retired_at          | timestamp with time zone
106 | column          | public.exercise_media.poster_path         | text
106 | column          | public.exercise_media.captions_path       | text
106 | column          | public.exercise_media.duration_ms         | integer
106 | column          | public.exercise_media.width               | integer
106 | column          | public.exercise_media.height              | integer
106 | column          | public.exercise_media.license_url         | text
106 | column          | public.exercise_media.rights_holder       | text
106 | column          | public.exercise_media.license_expires_on  | date
106 | column          | public.exercise_media.review_status       | text not null
106 | default         | public.exercise_media.review_status       | 'unreviewed'
106 | column          | public.exercise_media.reviewed_by         | text
106 | column          | public.exercise_media.reviewer_credential | text
106 | column          | public.exercise_media.reviewed_at         | timestamp with time zone
106 | column          | public.exercise_media.updated_at          | timestamp with time zone not null
106 | constraint      | public.exercise_media.exercise_media_supersedes_id_fkey   | REFERENCES exercise_media(id) && ON DELETE SET NULL
106 | constraint      | public.exercise_media.exercise_media_source_check         | 'filmed' && 'rendered' && 'illustration' && 'external'
106 | constraint      | public.exercise_media.exercise_media_angle_check          | 'side' && 'three_quarter' && 'overhead'
106 | constraint      | public.exercise_media.exercise_media_placement_check      | 'primary' && 'supplement'
106 | constraint      | public.exercise_media.exercise_media_version_check        | version >= 1
106 | constraint      | public.exercise_media.exercise_media_supersedes_check     | supersedes_id <> id
106 | constraint      | public.exercise_media.exercise_media_size_check           | duration_ms > 0 && width > 0 && height > 0
106 | constraint      | public.exercise_media.exercise_media_license_url_check    | '^https://'
106 | constraint      | public.exercise_media.exercise_media_text_lengths_check   | rights_holder && reviewed_by && reviewer_credential
106 | constraint      | public.exercise_media.exercise_media_review_status_check  | 'unreviewed' && 'in_review' && 'reviewed'
106 | constraint      | public.exercise_media.exercise_media_review_complete_check | reviewed_by IS NOT NULL && reviewer_credential IS NOT NULL && reviewed_at IS NOT NULL
106 | index           | public.exercise_media_current_idx         | (exercise_id, is_published, version DESC)
106 | trigger         | public.exercise_media.exercise_media_updated_at | public.set_updated_at() && BEFORE UPDATE
106 | policy          | public.exercise_media.exercise_media_admin_write | ALL to authenticated && SELECT is_admin()
$spec$, false) is not null as ok \gset verify_spec_

-- ---------------------------------------------------------------------------------- Migration 107: live AI testers
select pg_catalog.set_config('verify.spec', pg_catalog.current_setting('verify.spec') || $spec$
107 | migration       | 20261203000107
107 | table           | public.ai_live_testers
107 | rls             | public.ai_live_testers
107 | policy_count    | public.ai_live_testers | 0
107 | no_grant        | public.ai_live_testers | public,anon,authenticated: SELECT,INSERT,UPDATE,DELETE,TRUNCATE
107 | column          | public.ai_live_testers.user_id    | uuid not null
107 | column          | public.ai_live_testers.note       | text not null
107 | column          | public.ai_live_testers.added_by   | uuid
107 | column          | public.ai_live_testers.expires_at | timestamp with time zone
107 | column          | public.ai_live_testers.created_at | timestamp with time zone not null
107 | constraint      | public.ai_live_testers.ai_live_testers_pkey         | PRIMARY KEY (user_id)
107 | constraint      | public.ai_live_testers.ai_live_testers_user_id_fkey | REFERENCES auth.users(id) && ON DELETE CASCADE
107 | constraint      | public.ai_live_testers.ai_live_testers_note_check   | char_length(note)
107 | function        | public.is_ai_live_tester(uuid) | security_definer stable search_path=public
107 | returns         | public.is_ai_live_tester(uuid) | boolean
107 | no_execute      | public.is_ai_live_tester(uuid) | public,anon,authenticated
107 | column          | public.ai_usage_events.latency_ms    | integer
107 | column          | public.ai_usage_events.answer_source | text
107 | constraint      | public.ai_usage_events.ai_usage_events_latency_ms_check    | latency_ms >= 0
107 | constraint      | public.ai_usage_events.ai_usage_events_answer_source_check | 'live' && 'simulated' && 'stand_in'
107 | flag_present    | ai_coach_public
$spec$, false) is not null as ok \gset verify_spec_

-- ------------------------------------------------------------------------- Migration 108: billed requests given back
-- reserve_ai_usage and release_ai_usage are checked in block 114, which replaced both.
select pg_catalog.set_config('verify.spec', pg_catalog.current_setting('verify.spec') || $spec$
108 | migration       | 20261204000108
108 | table           | public.ai_returned_requests
108 | rls             | public.ai_returned_requests
108 | policy_count    | public.ai_returned_requests | 0
108 | no_grant        | public.ai_returned_requests | public,anon,authenticated: SELECT,INSERT,UPDATE,DELETE,TRUNCATE
108 | column          | public.ai_returned_requests.id            | bigint not null
108 | column          | public.ai_returned_requests.user_id       | uuid not null
108 | column          | public.ai_returned_requests.kind          | text not null
108 | column          | public.ai_returned_requests.charge_micros | bigint not null
108 | column          | public.ai_returned_requests.created_at    | timestamp with time zone not null
108 | constraint      | public.ai_returned_requests.ai_returned_requests_charge_micros_check | charge_micros > 0
108 | constraint      | public.ai_returned_requests.ai_returned_requests_user_id_fkey        | REFERENCES auth.users(id) && ON DELETE CASCADE
108 | index           | public.ai_returned_requests_user_created_idx | (user_id, created_at)
108 | index           | public.ai_returned_requests_created_idx      | (created_at)
$spec$, false) is not null as ok \gset verify_spec_

-- ----------------------------------------------------------------------------- Migration 109: one request id, one charge
-- claim_ai_request's current body is migration 114's; its signature, rights and lock are checked here.
select pg_catalog.set_config('verify.spec', pg_catalog.current_setting('verify.spec') || $spec$
109 | migration       | 20261204000109
109 | column          | public.ai_usage_events.request_id | uuid nullable
109 | index           | public.ai_usage_events_user_request_idx | UNIQUE && (user_id, request_id) && WHERE (request_id IS NOT NULL)
109 | function        | public.claim_ai_request(uuid,uuid,uuid,integer) | security_definer search_path=public
109 | returns         | public.claim_ai_request(uuid,uuid,uuid,integer) | TABLE(outcome text, period text, threshold integer, spent_micros bigint, budget_micros bigint)
109 | body            | public.claim_ai_request(uuid,uuid,uuid,integer) | pg_advisory_xact_lock(hashtextextended('ai_usage:' && 'in_progress' && 'claimed'
109 | no_execute      | public.claim_ai_request(uuid,uuid,uuid,integer) | public,anon,authenticated
109 | execute         | public.claim_ai_request(uuid,uuid,uuid,integer) | service_role
$spec$, false) is not null as ok \gset verify_spec_

-- ------------------------------------------------------------------------------- Migration 110: AI budget member counts
select pg_catalog.set_config('verify.spec', pg_catalog.current_setting('verify.spec') || $spec$
110 | migration       | 20261204000110
110 | table           | public.ai_budget_member_counts
110 | rls             | public.ai_budget_member_counts
110 | policy_count    | public.ai_budget_member_counts | 0
110 | no_grant        | public.ai_budget_member_counts | public,anon,authenticated: SELECT,INSERT,UPDATE,DELETE,TRUNCATE
110 | column          | public.ai_budget_member_counts.month           | date not null
110 | column          | public.ai_budget_member_counts.ai_plan_members | integer not null
110 | column          | public.ai_budget_member_counts.free_ai_members | integer not null
110 | constraint      | public.ai_budget_member_counts.ai_budget_member_counts_pkey        | PRIMARY KEY (month)
110 | constraint      | public.ai_budget_member_counts.ai_budget_member_counts_month_check | EXTRACT(day FROM month)
110 | function        | public.count_ai_budget_members() | security_definer search_path=public
110 | returns         | public.count_ai_budget_members() | TABLE(ai_plan_members integer, free_ai_members integer, month date)
110 | no_execute      | public.count_ai_budget_members() | public,anon,authenticated
110 | execute         | public.count_ai_budget_members() | service_role
$spec$, false) is not null as ok \gset verify_spec_

-- ------------------------------------------------------------------------------- Migration 111: fat target up to 900 g
select pg_catalog.set_config('verify.spec', pg_catalog.current_setting('verify.spec') || $spec$
111 | migration       | 20261206000111
111 | constraint      | public.nutrition_goals.nutrition_goals_fat_g_check | fat_g >= 0 && fat_g <= 900
$spec$, false) is not null as ok \gset verify_spec_

-- ------------------------------------------------------------------- Migration 112: AI budget admin controls and the stop
-- Administrators' functions are callable by the authenticated role by design; what keeps members out is the
-- is_admin() check (role admin AND a second factor, base block) at the top of each body: guard_first proves the guard
-- and its raise come before the first write statement in the body.
select pg_catalog.set_config('verify.spec', pg_catalog.current_setting('verify.spec') || $spec$
112 | migration       | 20261209000112
112 | table           | public.ai_budget_member_counts_by_source
112 | rls             | public.ai_budget_member_counts_by_source
112 | policy_count    | public.ai_budget_member_counts_by_source | 0
112 | no_grant        | public.ai_budget_member_counts_by_source | public,anon,authenticated: SELECT,INSERT,UPDATE,DELETE,TRUNCATE
112 | column          | public.ai_budget_member_counts_by_source.paid_members    | integer not null
112 | column          | public.ai_budget_member_counts_by_source.granted_members | integer not null
112 | column          | public.ai_budget_member_counts_by_source.free_ai_members | integer not null
112 | function        | public.count_ai_budget_members_by_source() | security_definer search_path=public
112 | body            | public.count_ai_budget_members_by_source() | is_sandbox && ai_live_testers
112 | no_execute      | public.count_ai_budget_members_by_source() | public,anon,authenticated
112 | execute         | public.count_ai_budget_members_by_source() | service_role
112 | table           | public.ai_budget_settings
112 | rls             | public.ai_budget_settings
112 | column          | public.ai_budget_settings.id             | boolean not null
112 | default         | public.ai_budget_settings.id             | true
112 | column          | public.ai_budget_settings.mode           | text not null
112 | default         | public.ai_budget_settings.mode           | 'fixed'
112 | column          | public.ai_budget_settings.hard_cap_usd   | numeric(12,2)
112 | column          | public.ai_budget_settings.utilisation    | numeric(6,3)
112 | column          | public.ai_budget_settings.granted_cap    | integer
112 | column          | public.ai_budget_settings.free_cap       | integer
112 | column          | public.ai_budget_settings.emergency_stop | boolean not null
112 | default         | public.ai_budget_settings.emergency_stop | false
112 | column          | public.ai_budget_settings.version        | bigint not null
112 | column          | public.ai_budget_settings.updated_by     | uuid
112 | constraint      | public.ai_budget_settings.ai_budget_settings_id_check          | CHECK (id)
112 | constraint      | public.ai_budget_settings.ai_budget_settings_mode_check        | 'fixed' && 'scaled'
112 | constraint      | public.ai_budget_settings.ai_budget_settings_hard_cap_usd_check | hard_cap_usd <= (1000000)
112 | constraint      | public.ai_budget_settings.ai_budget_settings_utilisation_check | utilisation >= (1) && utilisation <= (10)
112 | constraint      | public.ai_budget_settings.ai_budget_settings_version_check     | version >= 0
112 | constraint      | public.ai_budget_settings.ai_budget_settings_updated_by_fkey   | REFERENCES auth.users(id) && ON DELETE SET NULL
112 | grant           | public.ai_budget_settings | authenticated: SELECT
112 | no_grant        | public.ai_budget_settings | public,anon: SELECT,INSERT,UPDATE,DELETE,TRUNCATE
112 | no_grant        | public.ai_budget_settings | authenticated: INSERT,UPDATE,DELETE,TRUNCATE
112 | policy          | public.ai_budget_settings.ai_budget_settings_admin_read | SELECT to authenticated && SELECT is_admin()
112 | no_write_policy | public.ai_budget_settings
112 | table           | public.ai_budget_settings_audit
112 | rls             | public.ai_budget_settings_audit
112 | column          | public.ai_budget_settings_audit.changed_at | timestamp with time zone not null
112 | column          | public.ai_budget_settings_audit.changed_by | uuid
112 | column          | public.ai_budget_settings_audit.action     | text not null
112 | column          | public.ai_budget_settings_audit.old_values | jsonb nullable
112 | column          | public.ai_budget_settings_audit.new_values | jsonb not null
112 | column          | public.ai_budget_settings_audit.reason     | text not null
112 | constraint      | public.ai_budget_settings_audit.ai_budget_settings_audit_reason_check     | char_length(btrim(reason))
112 | constraint      | public.ai_budget_settings_audit.ai_budget_settings_audit_changed_by_fkey | REFERENCES auth.users(id) && ON DELETE SET NULL
112 | index           | public.ai_budget_settings_audit_changed_idx | (changed_at DESC)
112 | grant           | public.ai_budget_settings_audit | authenticated: SELECT
112 | no_grant        | public.ai_budget_settings_audit | public,anon: SELECT,INSERT,UPDATE,DELETE,TRUNCATE
112 | no_grant        | public.ai_budget_settings_audit | authenticated: INSERT,UPDATE,DELETE,TRUNCATE
112 | no_grant        | public.ai_budget_settings_audit | service_role: UPDATE,DELETE,TRUNCATE
112 | policy          | public.ai_budget_settings_audit.ai_budget_settings_audit_admin_read | SELECT to authenticated && SELECT is_admin()
112 | no_write_policy | public.ai_budget_settings_audit
112 | function        | public.ai_budget_settings_audit_append_only() | search_path=public
112 | no_execute      | public.ai_budget_settings_audit_append_only() | public,anon,authenticated
112 | trigger         | public.ai_budget_settings_audit.ai_budget_settings_audit_no_change   | public.ai_budget_settings_audit_append_only() && BEFORE DELETE OR UPDATE && FOR EACH ROW
112 | trigger         | public.ai_budget_settings_audit.ai_budget_settings_audit_no_truncate | public.ai_budget_settings_audit_append_only() && BEFORE TRUNCATE
112 | function        | public.admin_set_ai_budget_settings(text,numeric,numeric,integer,integer,text,bigint) | security_definer search_path=public
112 | no_execute      | public.admin_set_ai_budget_settings(text,numeric,numeric,integer,integer,text,bigint) | public,anon
112 | execute         | public.admin_set_ai_budget_settings(text,numeric,numeric,integer,integer,text,bigint) | authenticated
112 | body            | public.admin_set_ai_budget_settings(text,numeric,numeric,integer,integer,text,bigint) | v_actor uuid := auth.uid() && if v_actor is null or not public.is_admin() then && raise exception 'ai_budget_not_admin' && insert into public.ai_budget_settings (id) && ai_budget_settings_stale && update public.ai_budget_settings && insert into public.ai_budget_settings_audit
112 | guard_first     | public.admin_set_ai_budget_settings(text,numeric,numeric,integer,integer,text,bigint) | if v_actor is null or not public.is_admin() then && raise exception 'ai_budget_not_admin'
112 | function        | public.admin_set_ai_emergency_stop(boolean,text) | security_definer search_path=public
112 | no_execute      | public.admin_set_ai_emergency_stop(boolean,text) | public,anon
112 | execute         | public.admin_set_ai_emergency_stop(boolean,text) | authenticated
112 | body            | public.admin_set_ai_emergency_stop(boolean,text) | v_actor uuid := auth.uid() && if v_actor is null or not public.is_admin() then && raise exception 'ai_budget_not_admin' && insert into public.ai_budget_settings (id) && update public.ai_budget_settings && insert into public.ai_budget_settings_audit
112 | guard_first     | public.admin_set_ai_emergency_stop(boolean,text) | if v_actor is null or not public.is_admin() then && raise exception 'ai_budget_not_admin'
112 | function        | public.ai_emergency_stop_guard() | security_definer search_path=public
112 | body            | public.ai_emergency_stop_guard() | s.emergency_stop && raise exception 'ai_emergency_stop'
112 | no_execute      | public.ai_emergency_stop_guard() | public,anon,authenticated
112 | trigger         | public.ai_usage_events.ai_usage_events_emergency_stop | public.ai_emergency_stop_guard() && BEFORE INSERT && FOR EACH ROW
$spec$, false) is not null as ok \gset verify_spec_

-- -------------------------------------------------------------- Migration 113: Biblical AI planner time-limit rollback
select pg_catalog.set_config('verify.spec', pg_catalog.current_setting('verify.spec') || $spec$
113 | migration       | 20261211000113
113 | flag_present    | biblical_ai_planner_timeout_rollback
$spec$, false) is not null as ok \gset verify_spec_

-- ------------------------------------------------------------------------ Migration 114: failed-request protection
select pg_catalog.set_config('verify.spec', pg_catalog.current_setting('verify.spec') || $spec$
114 | migration       | 20261211000114
114 | column          | public.ai_returned_requests.failure_kind    | text not null
114 | default         | public.ai_returned_requests.failure_kind    | 'unknown'
114 | constraint      | public.ai_returned_requests.ai_returned_requests_failure_kind_check | 'timeout' && 'server_died' && 'refused' && 'rerouted' && 'provider_busy' && 'legacy'
114 | column          | public.ai_returned_requests.during_incident | boolean not null
114 | default         | public.ai_returned_requests.during_incident | false
114 | column          | public.ai_returned_requests.failure_class   | text generated
114 | default         | public.ai_returned_requests.failure_class   | 'member' && 'none' && 'system'
114 | column          | public.ai_usage_events.failure_kind         | text nullable
114 | constraint      | public.ai_usage_events.ai_usage_events_failure_kind_check | 'refused' && 'truncated' && 'cancelled'
114 | column          | public.ai_budget_settings.failure_incident_until       | timestamp with time zone nullable
114 | column          | public.ai_budget_settings.free_failed_requests_per_day | integer not null
114 | default         | public.ai_budget_settings.free_failed_requests_per_day | 10
114 | constraint      | public.ai_budget_settings.ai_budget_settings_free_failed_requests_per_day_check | free_failed_requests_per_day >= 0 && free_failed_requests_per_day <= 1000
114 | constraint      | public.ai_budget_settings_audit.ai_budget_settings_audit_action_check | 'settings' && 'emergency_stop' && 'failure_incident'
114 | function        | public.ai_failure_incident() | security_definer stable search_path=public
114 | returns         | public.ai_failure_incident() | text
114 | no_execute      | public.ai_failure_incident() | public,anon,authenticated
114 | execute         | public.ai_failure_incident() | service_role
114 | function        | public.admin_set_ai_failure_incident(integer,text) | security_definer search_path=public
114 | no_execute      | public.admin_set_ai_failure_incident(integer,text) | public,anon
114 | execute         | public.admin_set_ai_failure_incident(integer,text) | authenticated
114 | body            | public.admin_set_ai_failure_incident(integer,text) | v_actor uuid := auth.uid() && if v_actor is null or not public.is_admin() then && raise exception 'ai_budget_not_admin' && p_hours > 72 && insert into public.ai_budget_settings (id) && update public.ai_budget_settings && insert into public.ai_budget_settings_audit
114 | guard_first     | public.admin_set_ai_failure_incident(integer,text) | if v_actor is null or not public.is_admin() then && raise exception 'ai_budget_not_admin'
114 | function_absent | public.release_ai_usage(uuid,bigint)
114 | function        | public.release_ai_usage(uuid,bigint,text) | security_definer search_path=public
114 | returns         | public.release_ai_usage(uuid,bigint,text) | TABLE(outcome text, period text, threshold integer, spent_micros bigint, budget_micros bigint)
114 | body            | public.release_ai_usage(uuid,bigint,text) | pg_advisory_xact_lock(hashtextextended('ai_usage:' && free_failed_requests_per_day && insert into public.ai_returned_requests
114 | no_execute      | public.release_ai_usage(uuid,bigint,text) | public,anon,authenticated
114 | execute         | public.release_ai_usage(uuid,bigint,text) | service_role
114 | function        | public.reserve_ai_usage(uuid,text,text,integer,integer,integer,integer,bigint,bigint,bigint,integer,integer,integer,bigint,bigint,text) | security_definer search_path=public
114 | body            | public.reserve_ai_usage(uuid,text,text,integer,integer,integer,integer,bigint,bigint,bigint,integer,integer,integer,bigint,bigint,text) | pg_advisory_xact_lock(hashtextextended('ai_usage:' && ai_returned_requests && ai_failures_slow_down && 'server_died' && insert into public.ai_usage_events
114 | no_execute      | public.reserve_ai_usage(uuid,text,text,integer,integer,integer,integer,bigint,bigint,bigint,integer,integer,integer,bigint,bigint,text) | public,anon,authenticated
114 | execute         | public.reserve_ai_usage(uuid,text,text,integer,integer,integer,integer,bigint,bigint,bigint,integer,integer,integer,bigint,bigint,text) | service_role
114 | body            | public.claim_ai_request(uuid,uuid,uuid,integer) | 'server_died' && v_old.failure_kind is not null
$spec$, false) is not null as ok \gset verify_spec_

-- ------------------------------------------------------------------------- Migration 115: lift one member's failed-request pause; incident signal reported
-- admin_lift_ai_failure_pause is callable by the authenticated role by design (as in 112 and 114); is_admin() at the
-- top of its body keeps members out, and guard_first proves that check comes before its first write.
select pg_catalog.set_config('verify.spec', pg_catalog.current_setting('verify.spec') || $spec$
115 | migration       | 20261212000115
115 | column          | public.ai_returned_requests.pause_lifted | boolean not null
115 | default         | public.ai_returned_requests.pause_lifted | false
115 | function        | public.admin_lift_ai_failure_pause(uuid,text) | security_definer search_path=public
115 | returns         | public.admin_lift_ai_failure_pause(uuid,text) | integer
115 | no_execute      | public.admin_lift_ai_failure_pause(uuid,text) | public,anon
115 | execute         | public.admin_lift_ai_failure_pause(uuid,text) | authenticated
115 | body            | public.admin_lift_ai_failure_pause(uuid,text) | is_admin() && pg_advisory_xact_lock(hashtextextended('ai_usage:' && insert into public.admin_audit_logs
115 | guard_first     | public.admin_lift_ai_failure_pause(uuid,text) | if v_actor is null or not public.is_admin() then && raise exception 'ai_budget_not_admin'
115 | function        | public.admin_find_member_by_email(text) | security_definer stable search_path=public
115 | returns         | public.admin_find_member_by_email(text) | uuid
115 | no_execute      | public.admin_find_member_by_email(text) | public,anon,authenticated
115 | execute         | public.admin_find_member_by_email(text) | service_role
115 | body            | public.release_ai_usage(uuid,bigint,text) | 'incident_signal'
115 | body            | public.reserve_ai_usage(uuid,text,text,integer,integer,integer,integer,bigint,bigint,bigint,integer,integer,integer,bigint,bigint,text) | not r.pause_lifted
115 | body            | public.claim_ai_request(uuid,uuid,uuid,integer) | 'incident_signal'
$spec$, false) is not null as ok \gset verify_spec_

-- ------------------------------------------------------------------------------- Migration 116: readiness_check() for /api/health/ready
-- Service role only: not callable by members or visitors. search_path is empty (every name in the body is qualified),
-- stored by Postgres as search_path="". The body line follows the function's steps in order: the marker cap, schema
-- markers, the migration history, the pg_cron job and its last run (with the server uptime grace period), the named
-- feature flags, then the counts it answers with. Not checked here: its lock_timeout setting and its comment.
select pg_catalog.set_config('verify.spec', pg_catalog.current_setting('verify.spec') || $spec$
116 | migration       | 20261212000116
116 | function        | public.readiness_check(text[],text[],text,text[]) | security_definer stable search_path=""
116 | returns         | public.readiness_check(text[],text[],text,text[]) | jsonb
116 | no_execute      | public.readiness_check(text[],text[],text,text[]) | public,anon,authenticated
116 | execute         | public.readiness_check(text[],text[],text,text[]) | service_role
116 | body            | public.readiness_check(text[],text[],text,text[]) | 'too many readiness markers' && pg_catalog.to_regprocedure(v_name) && pg_catalog.pg_attribute && supabase_migrations.schema_migrations && from cron.job where jobname && from cron.job_run_details && 'server_uptime_seconds' && from public.feature_flags f && 'missing_functions' && 'missing_columns' && 'cron' && 'flags'
$spec$, false) is not null as ok \gset verify_spec_

-- ------------------------------------------------------------------------------- Migration 117: visitor privileges (DD-S16, DD-S17, SEC-14)
-- Visitors (anon) hold no writes on member tables and cannot read feature flags; trigger functions are not callable by
-- any API role; has_plan, can_edit_program and is_own_coach_reply are member-only. Representative tables are listed;
-- tests/integration/visitor-privileges.test.ts checks the same through the API.
select pg_catalog.set_config('verify.spec', pg_catalog.current_setting('verify.spec') || $spec$
117 | migration       | 20261212000117
117 | no_grant        | public.feature_flags | anon: SELECT,INSERT,UPDATE,DELETE
117 | grant           | public.feature_flags | authenticated: SELECT
117 | no_grant        | public.profiles | anon: INSERT,UPDATE,DELETE
117 | no_grant        | public.workout_sessions | anon: INSERT,UPDATE,DELETE
117 | no_grant        | public.workout_sets | anon: INSERT,UPDATE,DELETE
117 | no_grant        | public.faith_journal_entries | anon: INSERT,UPDATE,DELETE
117 | no_execute      | public.handle_new_user() | public,anon,authenticated
117 | no_execute      | public.enforce_wellness_consent() | public,anon,authenticated
117 | no_execute      | public.enforce_coach_memory_limit() | public,anon,authenticated
117 | no_execute      | public.has_plan(text) | public,anon
117 | execute         | public.has_plan(text) | authenticated
117 | no_execute      | public.can_edit_program(uuid) | public,anon
117 | no_execute      | public.is_own_coach_reply(uuid) | public,anon
117 | execute         | public.is_admin() | anon,authenticated
$spec$, false) is not null as ok \gset verify_spec_

-- ------------------------------------------------------------------------------- Migration 118: scheduled jobs (E-06)
-- job_runs is service-role only; the session job runs from pg_cron (its cron line is in the pg_cron block below).
select pg_catalog.set_config('verify.spec', pg_catalog.current_setting('verify.spec') || $spec$
118 | migration       | 20261212000118
118 | table           | public.job_runs
118 | rls             | public.job_runs
118 | no_grant        | public.job_runs | anon: SELECT,INSERT,UPDATE,DELETE
118 | no_grant        | public.job_runs | authenticated: SELECT,INSERT,UPDATE,DELETE
118 | no_execute      | public.record_job_run(text,boolean,jsonb) | public,anon,authenticated
118 | execute         | public.record_job_run(text,boolean,jsonb) | service_role
118 | no_execute      | public.run_expire_old_sessions(integer) | public,anon,authenticated
118 | no_execute      | public.job_freshness(text[]) | public,anon,authenticated
118 | execute         | public.job_freshness(text[]) | service_role
118 | body            | public.run_expire_old_sessions(integer) | public.expire_old_sessions(p_max_age_days) && 'expire-old-sessions', false && 'expire-old-sessions', true
$spec$, false) is not null as ok \gset verify_spec_

-- ----------------------------------------------------------------- Migration 119: a new birth year under 18 is refused
-- A trigger function: not callable by any API role. Existing birth years are left as they are.
select pg_catalog.set_config('verify.spec', pg_catalog.current_setting('verify.spec') || $spec$
119 | migration       | 20261213000119
119 | function        | public.refuse_under_18_birth_year() | security_invoker volatile search_path=""
119 | no_execute      | public.refuse_under_18_birth_year() | public,anon,authenticated
119 | body            | public.refuse_under_18_birth_year() | new.birth_year is not null && old.birth_year is distinct from new.birth_year && new.birth_year > extract(year from (now() at time zone 'utc'))::integer - 18 && errcode = '23514'
119 | trigger         | public.profiles.profiles_birth_year_adult | public.refuse_under_18_birth_year() && BEFORE INSERT OR UPDATE OF birth_year && FOR EACH ROW
$spec$, false) is not null as ok \gset verify_spec_

-- ---------------------------------------- Migration 120: password changes recorded; a 24-hour hold on account deletion
-- password_change_events is service-role only (no policies). The trigger on auth.users records every password change;
-- the app marks reset-link changes, and password_change_hold_until() answers the account-deletion hold.
select pg_catalog.set_config('verify.spec', pg_catalog.current_setting('verify.spec') || $spec$
120 | migration       | 20261213000120
120 | table           | public.password_change_events
120 | rls             | public.password_change_events
120 | policy_count    | public.password_change_events | 0
120 | no_grant        | public.password_change_events | public,anon,authenticated: SELECT,INSERT,UPDATE,DELETE,TRUNCATE
120 | grant           | public.password_change_events | service_role: SELECT,INSERT,UPDATE,DELETE
120 | column          | public.password_change_events.id | bigint not null
120 | column          | public.password_change_events.user_id | uuid not null
120 | column          | public.password_change_events.changed_at | timestamp with time zone not null
120 | default         | public.password_change_events.changed_at | now()
120 | column          | public.password_change_events.via_reset_link | boolean not null
120 | default         | public.password_change_events.via_reset_link | false
120 | column          | public.password_change_events.confirmed_at | timestamp with time zone nullable
120 | constraint      | public.password_change_events.password_change_events_user_id_fkey | REFERENCES auth.users(id) && ON DELETE CASCADE
120 | index           | public.password_change_events_user_idx | (user_id, changed_at DESC, id DESC)
120 | function        | public.record_password_change() | security_definer volatile search_path=""
120 | no_execute      | public.record_password_change() | public,anon,authenticated
120 | body            | public.record_password_change() | insert into public.password_change_events (user_id) values (new.id)
120 | trigger         | auth.users.on_auth_user_password_changed | public.record_password_change() && AFTER UPDATE OF encrypted_password && IS DISTINCT FROM
120 | function        | public.confirm_password_change_by_reset_link(uuid) | security_definer volatile search_path=""
120 | returns         | public.confirm_password_change_by_reset_link(uuid) | boolean
120 | no_execute      | public.confirm_password_change_by_reset_link(uuid) | public,anon,authenticated
120 | execute         | public.confirm_password_change_by_reset_link(uuid) | service_role
120 | body            | public.confirm_password_change_by_reset_link(uuid) | e.changed_at > now() - interval '5 minutes' && set via_reset_link = true, confirmed_at = now()
120 | function        | public.password_change_hold_until(uuid,integer) | security_definer stable search_path=""
120 | returns         | public.password_change_hold_until(uuid,integer) | timestamp with time zone
120 | no_execute      | public.password_change_hold_until(uuid,integer) | public,anon,authenticated
120 | execute         | public.password_change_hold_until(uuid,integer) | service_role
120 | body            | public.password_change_hold_until(uuid,integer) | not latest.via_reset_link && make_interval(hours => p_hours) && order by e.changed_at desc, e.id desc
$spec$, false) is not null as ok \gset verify_spec_

-- ------------------------------------------------------------- Migration 121: onboarding needs the sign-up acceptances
-- A trigger function that runs as the member (security invoker), so it sees only the member's own acceptances.
select pg_catalog.set_config('verify.spec', pg_catalog.current_setting('verify.spec') || $spec$
121 | migration       | 20261213000121
121 | function        | public.onboarding_requires_acceptances() | security_invoker volatile search_path=""
121 | no_execute      | public.onboarding_requires_acceptances() | public,anon,authenticated
121 | body            | public.onboarding_requires_acceptances() | current_user <> 'authenticated' && old.onboarding_completed_at is not null && 'terms', 'privacy', 'risk_acknowledgment' && < 3 && new.birth_year is null
121 | trigger         | public.profiles.profiles_onboarding_requires_acceptances | public.onboarding_requires_acceptances() && BEFORE UPDATE OF onboarding_completed_at && FOR EACH ROW
$spec$, false) is not null as ok \gset verify_spec_

-- ---------------------------------------------- Migration 122: coach conversations and questions written by the server
-- Members keep reading, renaming and deleting their own rows; the three policies left are SELECT, UPDATE and DELETE,
-- so no INSERT policy remains (policy_count), and neither API role holds INSERT.
select pg_catalog.set_config('verify.spec', pg_catalog.current_setting('verify.spec') || $spec$
122 | migration       | 20261213000122
122 | no_grant        | public.ai_conversations | anon,authenticated: INSERT
122 | no_grant        | public.ai_messages | anon,authenticated: INSERT
122 | policy_count    | public.ai_conversations | 3
122 | policy          | public.ai_conversations.ai_conversations_select_own | SELECT to authenticated && user_id = ( SELECT auth.uid() AS uid)
122 | policy          | public.ai_conversations.ai_conversations_update_own | UPDATE to authenticated && user_id = ( SELECT auth.uid() AS uid)
122 | policy          | public.ai_conversations.ai_conversations_delete_own | DELETE to authenticated && user_id = ( SELECT auth.uid() AS uid)
122 | policy_count    | public.ai_messages | 3
122 | policy          | public.ai_messages.ai_messages_select_own | SELECT to authenticated && user_id = ( SELECT auth.uid() AS uid)
122 | policy          | public.ai_messages.ai_messages_update_own | UPDATE to authenticated && user_id = ( SELECT auth.uid() AS uid)
122 | policy          | public.ai_messages.ai_messages_delete_own | DELETE to authenticated && user_id = ( SELECT auth.uid() AS uid)
$spec$, false) is not null as ok \gset verify_spec_

-- ------------------------------------------------------------- Migration 123: sessions opened by a password reset link
-- password_reset_link_sessions is service-role only (no policies); only a session recorded here may set a password.
select pg_catalog.set_config('verify.spec', pg_catalog.current_setting('verify.spec') || $spec$
123 | migration       | 20261213000123
123 | table           | public.password_reset_link_sessions
123 | rls             | public.password_reset_link_sessions
123 | policy_count    | public.password_reset_link_sessions | 0
123 | no_grant        | public.password_reset_link_sessions | public,anon,authenticated: SELECT,INSERT,UPDATE,DELETE,TRUNCATE
123 | grant           | public.password_reset_link_sessions | service_role: SELECT,INSERT,UPDATE,DELETE
123 | column          | public.password_reset_link_sessions.session_id | uuid not null
123 | column          | public.password_reset_link_sessions.user_id | uuid not null
123 | column          | public.password_reset_link_sessions.opened_at | timestamp with time zone not null
123 | default         | public.password_reset_link_sessions.opened_at | now()
123 | constraint      | public.password_reset_link_sessions.password_reset_link_sessions_pkey | PRIMARY KEY (session_id)
123 | constraint      | public.password_reset_link_sessions.password_reset_link_sessions_user_id_fkey | REFERENCES auth.users(id) && ON DELETE CASCADE
123 | index           | public.password_reset_link_sessions_user_idx | (user_id, opened_at DESC)
123 | function        | public.record_reset_link_session(uuid,uuid) | security_definer volatile search_path=""
123 | returns         | public.record_reset_link_session(uuid,uuid) | void
123 | no_execute      | public.record_reset_link_session(uuid,uuid) | public,anon,authenticated
123 | execute         | public.record_reset_link_session(uuid,uuid) | service_role
123 | body            | public.record_reset_link_session(uuid,uuid) | opened_at < now() - interval '1 day' && insert into public.password_reset_link_sessions && where public.password_reset_link_sessions.user_id = excluded.user_id
123 | function        | public.reset_link_session_open(uuid,uuid,integer) | security_definer stable search_path=""
123 | returns         | public.reset_link_session_open(uuid,uuid,integer) | boolean
123 | no_execute      | public.reset_link_session_open(uuid,uuid,integer) | public,anon,authenticated
123 | execute         | public.reset_link_session_open(uuid,uuid,integer) | service_role
123 | body            | public.reset_link_session_open(uuid,uuid,integer) | s.session_id = p_session_id and s.user_id = p_user_id && make_interval(mins => p_minutes)
$spec$, false) is not null as ok \gset verify_spec_

-- -------------------------------------------------------------------------- Migration 124: a stored birth year is kept
-- A member's own update may change a birth year but not clear it; the service role still may.
select pg_catalog.set_config('verify.spec', pg_catalog.current_setting('verify.spec') || $spec$
124 | migration       | 20261213000124
124 | function        | public.refuse_member_clearing_birth_year() | security_invoker volatile search_path=""
124 | no_execute      | public.refuse_member_clearing_birth_year() | public,anon,authenticated
124 | body            | public.refuse_member_clearing_birth_year() | current_user in ('authenticated', 'anon') && old.birth_year is not null && new.birth_year is null
124 | trigger         | public.profiles.profiles_birth_year_kept | public.refuse_member_clearing_birth_year() && BEFORE UPDATE OF birth_year && FOR EACH ROW
$spec$, false) is not null as ok \gset verify_spec_

-- --------------------------------------------------------------- Migration 125: daily insert ceiling on logging tables
-- The counts table is service-role only. One statement-level trigger per logging table, counted against the user_id
-- of the new rows, for requests made as a member only (5,000 rows a day per table).
select pg_catalog.set_config('verify.spec', pg_catalog.current_setting('verify.spec') || $spec$
125 | migration       | 20261213000125
125 | table           | public.member_daily_insert_counts
125 | rls             | public.member_daily_insert_counts
125 | policy_count    | public.member_daily_insert_counts | 0
125 | no_grant        | public.member_daily_insert_counts | public,anon,authenticated: SELECT,INSERT,UPDATE,DELETE,TRUNCATE
125 | grant           | public.member_daily_insert_counts | service_role: SELECT,INSERT,UPDATE,DELETE
125 | column          | public.member_daily_insert_counts.user_id | uuid not null
125 | column          | public.member_daily_insert_counts.table_name | text not null
125 | column          | public.member_daily_insert_counts.day | date not null
125 | column          | public.member_daily_insert_counts.inserted | integer not null
125 | constraint      | public.member_daily_insert_counts.member_daily_insert_counts_pkey | PRIMARY KEY (user_id, table_name)
125 | constraint      | public.member_daily_insert_counts.member_daily_insert_counts_user_id_fkey | REFERENCES auth.users(id) && ON DELETE CASCADE
125 | function        | public.member_daily_insert_ceiling() | security_definer volatile search_path=""
125 | no_execute      | public.member_daily_insert_ceiling() | public,anon,authenticated
125 | body            | public.member_daily_insert_ceiling() | v_ceiling constant integer := 5000 && current_setting('role', true), '') not in ('authenticated', 'anon') && from new_rows n && insert into public.member_daily_insert_counts && raise exception 'daily_insert_limit
125 | trigger         | public.water_entries.member_daily_insert_ceiling | public.member_daily_insert_ceiling() && AFTER INSERT && REFERENCING NEW TABLE AS new_rows && FOR EACH STATEMENT
125 | trigger         | public.weight_entries.member_daily_insert_ceiling | public.member_daily_insert_ceiling() && AFTER INSERT && REFERENCING NEW TABLE AS new_rows && FOR EACH STATEMENT
125 | trigger         | public.measurement_entries.member_daily_insert_ceiling | public.member_daily_insert_ceiling() && AFTER INSERT && REFERENCING NEW TABLE AS new_rows && FOR EACH STATEMENT
125 | trigger         | public.meals.member_daily_insert_ceiling | public.member_daily_insert_ceiling() && AFTER INSERT && REFERENCING NEW TABLE AS new_rows && FOR EACH STATEMENT
125 | trigger         | public.meal_items.member_daily_insert_ceiling | public.member_daily_insert_ceiling() && AFTER INSERT && REFERENCING NEW TABLE AS new_rows && FOR EACH STATEMENT
125 | trigger         | public.workout_sessions.member_daily_insert_ceiling | public.member_daily_insert_ceiling() && AFTER INSERT && REFERENCING NEW TABLE AS new_rows && FOR EACH STATEMENT
125 | trigger         | public.workout_exercises.member_daily_insert_ceiling | public.member_daily_insert_ceiling() && AFTER INSERT && REFERENCING NEW TABLE AS new_rows && FOR EACH STATEMENT
125 | trigger         | public.workout_sets.member_daily_insert_ceiling | public.member_daily_insert_ceiling() && AFTER INSERT && REFERENCING NEW TABLE AS new_rows && FOR EACH STATEMENT
125 | trigger         | public.activities.member_daily_insert_ceiling | public.member_daily_insert_ceiling() && AFTER INSERT && REFERENCING NEW TABLE AS new_rows && FOR EACH STATEMENT
125 | trigger         | public.personal_records.member_daily_insert_ceiling | public.member_daily_insert_ceiling() && AFTER INSERT && REFERENCING NEW TABLE AS new_rows && FOR EACH STATEMENT
125 | trigger         | public.faith_journal_entries.member_daily_insert_ceiling | public.member_daily_insert_ceiling() && AFTER INSERT && REFERENCING NEW TABLE AS new_rows && FOR EACH STATEMENT
125 | trigger         | public.supplement_logs.member_daily_insert_ceiling | public.member_daily_insert_ceiling() && AFTER INSERT && REFERENCING NEW TABLE AS new_rows && FOR EACH STATEMENT
125 | trigger         | public.recovery_checkins.member_daily_insert_ceiling | public.member_daily_insert_ceiling() && AFTER INSERT && REFERENCING NEW TABLE AS new_rows && FOR EACH STATEMENT
125 | trigger         | public.sleep_checkins.member_daily_insert_ceiling | public.member_daily_insert_ceiling() && AFTER INSERT && REFERENCING NEW TABLE AS new_rows && FOR EACH STATEMENT
125 | trigger         | public.discipline_checkins.member_daily_insert_ceiling | public.member_daily_insert_ceiling() && AFTER INSERT && REFERENCING NEW TABLE AS new_rows && FOR EACH STATEMENT
125 | trigger         | public.bible_highlights.member_daily_insert_ceiling | public.member_daily_insert_ceiling() && AFTER INSERT && REFERENCING NEW TABLE AS new_rows && FOR EACH STATEMENT
125 | trigger         | public.bible_notes.member_daily_insert_ceiling | public.member_daily_insert_ceiling() && AFTER INSERT && REFERENCING NEW TABLE AS new_rows && FOR EACH STATEMENT
125 | trigger         | public.bible_bookmarks.member_daily_insert_ceiling | public.member_daily_insert_ceiling() && AFTER INSERT && REFERENCING NEW TABLE AS new_rows && FOR EACH STATEMENT
125 | trigger         | public.bible_reading_history.member_daily_insert_ceiling | public.member_daily_insert_ceiling() && AFTER INSERT && REFERENCING NEW TABLE AS new_rows && FOR EACH STATEMENT
125 | trigger         | public.scripture_memory.member_daily_insert_ceiling | public.member_daily_insert_ceiling() && AFTER INSERT && REFERENCING NEW TABLE AS new_rows && FOR EACH STATEMENT
125 | trigger         | public.challenge_checkins.member_daily_insert_ceiling | public.member_daily_insert_ceiling() && AFTER INSERT && REFERENCING NEW TABLE AS new_rows && FOR EACH STATEMENT
125 | trigger         | public.habit_program_checkins.member_daily_insert_ceiling | public.member_daily_insert_ceiling() && AFTER INSERT && REFERENCING NEW TABLE AS new_rows && FOR EACH STATEMENT
125 | trigger         | public.grocery_items.member_daily_insert_ceiling | public.member_daily_insert_ceiling() && AFTER INSERT && REFERENCING NEW TABLE AS new_rows && FOR EACH STATEMENT
125 | trigger         | public.food_favorites.member_daily_insert_ceiling | public.member_daily_insert_ceiling() && AFTER INSERT && REFERENCING NEW TABLE AS new_rows && FOR EACH STATEMENT
125 | trigger         | public.recipes.member_daily_insert_ceiling | public.member_daily_insert_ceiling() && AFTER INSERT && REFERENCING NEW TABLE AS new_rows && FOR EACH STATEMENT
125 | trigger         | public.recipe_ingredients.member_daily_insert_ceiling | public.member_daily_insert_ceiling() && AFTER INSERT && REFERENCING NEW TABLE AS new_rows && FOR EACH STATEMENT
125 | trigger         | public.nutrition_day_marks.member_daily_insert_ceiling | public.member_daily_insert_ceiling() && AFTER INSERT && REFERENCING NEW TABLE AS new_rows && FOR EACH STATEMENT
125 | trigger         | public.ai_message_feedback.member_daily_insert_ceiling | public.member_daily_insert_ceiling() && AFTER INSERT && REFERENCING NEW TABLE AS new_rows && FOR EACH STATEMENT
$spec$, false) is not null as ok \gset verify_spec_

-- ----------------------------------------------------- Migration 126: records held about a member, for the data export
-- Callable by members only, and only for their own id. The sign-in addresses part is checked in block 128, which
-- replaced the function.
select pg_catalog.set_config('verify.spec', pg_catalog.current_setting('verify.spec') || $spec$
126 | migration       | 20261213000126
126 | function        | public.my_records_held(uuid) | security_definer stable search_path=""
126 | returns         | public.my_records_held(uuid) | jsonb
126 | no_execute      | public.my_records_held(uuid) | public,anon
126 | execute         | public.my_records_held(uuid) | authenticated
126 | body            | public.my_records_held(uuid) | v_uid uuid := auth.uid() && if v_uid is null or p_user is distinct from v_uid then && return '{}'::jsonb && 'staff_audit_entries' && 'sandbox_tester' && 'ai_live_tester' && 'ai_requests_given_back' && from auth.audit_log_entries x && limit 500 && exception when insufficient_privilege or undefined_table then
$spec$, false) is not null as ok \gset verify_spec_

-- -------------------------------------------------------------------------------- Migration 127: privacy draft version
-- Data only: one row in legal_document_versions, which this script does not read (tests/unit/legal-versions-db.test.ts
-- checks the migration against the app's current version). Only the migration record is checked here.
select pg_catalog.set_config('verify.spec', pg_catalog.current_setting('verify.spec') || $spec$
127 | migration       | 20261213000127
$spec$, false) is not null as ok \gset verify_spec_

-- ---------------------------------------- Migration 128: the data export shows only the member's own sign-in addresses
select pg_catalog.set_config('verify.spec', pg_catalog.current_setting('verify.spec') || $spec$
128 | migration       | 20261213000128
128 | body            | public.my_records_held(uuid) | case when x.payload ->> 'actor_id' = v_uid::text then nullif(x.ip_address, '') end as ip_address
$spec$, false) is not null as ok \gset verify_spec_

-- --------------------- Migration 129: daily insert ceiling on the remaining member-writable tables; step days in range
-- The ceiling is counted against the member making the request; each trigger passes its own ceiling. The step-day
-- range applies to every writer and only to new or moved days.
select pg_catalog.set_config('verify.spec', pg_catalog.current_setting('verify.spec') || $spec$
129 | migration       | 20261213000129
129 | function        | public.member_daily_insert_ceiling_by_requester() | security_definer volatile search_path=""
129 | no_execute      | public.member_daily_insert_ceiling_by_requester() | public,anon,authenticated
129 | body            | public.member_daily_insert_ceiling_by_requester() | coalesce(nullif(tg_argv[0], '')::integer, 5000) && current_setting('role', true), '') not in ('authenticated', 'anon') && v_uid := auth.uid() && from new_rows && insert into public.member_daily_insert_counts && raise exception 'daily_insert_limit
129 | trigger         | public.bible_study_progress.member_daily_insert_ceiling | public.member_daily_insert_ceiling_by_requester() && AFTER INSERT && REFERENCING NEW TABLE AS new_rows && FOR EACH STATEMENT && ('5000')
129 | trigger         | public.body_scan_photos.member_daily_insert_ceiling | public.member_daily_insert_ceiling_by_requester() && AFTER INSERT && REFERENCING NEW TABLE AS new_rows && FOR EACH STATEMENT && ('5000')
129 | trigger         | public.challenge_enrollments.member_daily_insert_ceiling | public.member_daily_insert_ceiling_by_requester() && AFTER INSERT && REFERENCING NEW TABLE AS new_rows && FOR EACH STATEMENT && ('5000')
129 | trigger         | public.daily_steps.member_daily_insert_ceiling | public.member_daily_insert_ceiling_by_requester() && AFTER INSERT && REFERENCING NEW TABLE AS new_rows && FOR EACH STATEMENT && ('5000')
129 | trigger         | public.discipline_goals.member_daily_insert_ceiling | public.member_daily_insert_ceiling_by_requester() && AFTER INSERT && REFERENCING NEW TABLE AS new_rows && FOR EACH STATEMENT && ('5000')
129 | trigger         | public.exercise_targets.member_daily_insert_ceiling | public.member_daily_insert_ceiling_by_requester() && AFTER INSERT && REFERENCING NEW TABLE AS new_rows && FOR EACH STATEMENT && ('5000')
129 | trigger         | public.faith_daily_goals.member_daily_insert_ceiling | public.member_daily_insert_ceiling_by_requester() && AFTER INSERT && REFERENCING NEW TABLE AS new_rows && FOR EACH STATEMENT && ('5000')
129 | trigger         | public.faith_reminders.member_daily_insert_ceiling | public.member_daily_insert_ceiling_by_requester() && AFTER INSERT && REFERENCING NEW TABLE AS new_rows && FOR EACH STATEMENT && ('5000')
129 | trigger         | public.fitness_goals.member_daily_insert_ceiling | public.member_daily_insert_ceiling_by_requester() && AFTER INSERT && REFERENCING NEW TABLE AS new_rows && FOR EACH STATEMENT && ('5000')
129 | trigger         | public.foods.member_daily_insert_ceiling | public.member_daily_insert_ceiling_by_requester() && AFTER INSERT && REFERENCING NEW TABLE AS new_rows && FOR EACH STATEMENT && ('5000')
129 | trigger         | public.habit_program_enrollments.member_daily_insert_ceiling | public.member_daily_insert_ceiling_by_requester() && AFTER INSERT && REFERENCING NEW TABLE AS new_rows && FOR EACH STATEMENT && ('5000')
129 | trigger         | public.meal_plan_entries.member_daily_insert_ceiling | public.member_daily_insert_ceiling_by_requester() && AFTER INSERT && REFERENCING NEW TABLE AS new_rows && FOR EACH STATEMENT && ('20000')
129 | trigger         | public.meal_plans.member_daily_insert_ceiling | public.member_daily_insert_ceiling_by_requester() && AFTER INSERT && REFERENCING NEW TABLE AS new_rows && FOR EACH STATEMENT && ('5000')
129 | trigger         | public.notification_reminders.member_daily_insert_ceiling | public.member_daily_insert_ceiling_by_requester() && AFTER INSERT && REFERENCING NEW TABLE AS new_rows && FOR EACH STATEMENT && ('5000')
129 | trigger         | public.planned_session_overrides.member_daily_insert_ceiling | public.member_daily_insert_ceiling_by_requester() && AFTER INSERT && REFERENCING NEW TABLE AS new_rows && FOR EACH STATEMENT && ('5000')
129 | trigger         | public.program_days.member_daily_insert_ceiling | public.member_daily_insert_ceiling_by_requester() && AFTER INSERT && REFERENCING NEW TABLE AS new_rows && FOR EACH STATEMENT && ('10000')
129 | trigger         | public.program_exercises.member_daily_insert_ceiling | public.member_daily_insert_ceiling_by_requester() && AFTER INSERT && REFERENCING NEW TABLE AS new_rows && FOR EACH STATEMENT && ('50000')
129 | trigger         | public.program_weeks.member_daily_insert_ceiling | public.member_daily_insert_ceiling_by_requester() && AFTER INSERT && REFERENCING NEW TABLE AS new_rows && FOR EACH STATEMENT && ('5000')
129 | trigger         | public.progress_photos.member_daily_insert_ceiling | public.member_daily_insert_ceiling_by_requester() && AFTER INSERT && REFERENCING NEW TABLE AS new_rows && FOR EACH STATEMENT && ('5000')
129 | trigger         | public.running_goals.member_daily_insert_ceiling | public.member_daily_insert_ceiling_by_requester() && AFTER INSERT && REFERENCING NEW TABLE AS new_rows && FOR EACH STATEMENT && ('5000')
129 | trigger         | public.sleep_import_runs.member_daily_insert_ceiling | public.member_daily_insert_ceiling_by_requester() && AFTER INSERT && REFERENCING NEW TABLE AS new_rows && FOR EACH STATEMENT && ('5000')
129 | trigger         | public.supplement_stack.member_daily_insert_ceiling | public.member_daily_insert_ceiling_by_requester() && AFTER INSERT && REFERENCING NEW TABLE AS new_rows && FOR EACH STATEMENT && ('5000')
129 | trigger         | public.training_adjustments.member_daily_insert_ceiling | public.member_daily_insert_ceiling_by_requester() && AFTER INSERT && REFERENCING NEW TABLE AS new_rows && FOR EACH STATEMENT && ('5000')
129 | trigger         | public.training_programs.member_daily_insert_ceiling | public.member_daily_insert_ceiling_by_requester() && AFTER INSERT && REFERENCING NEW TABLE AS new_rows && FOR EACH STATEMENT && ('5000')
129 | trigger         | public.training_recommendation_decisions.member_daily_insert_ceiling | public.member_daily_insert_ceiling_by_requester() && AFTER INSERT && REFERENCING NEW TABLE AS new_rows && FOR EACH STATEMENT && ('5000')
129 | trigger         | public.user_programs.member_daily_insert_ceiling | public.member_daily_insert_ceiling_by_requester() && AFTER INSERT && REFERENCING NEW TABLE AS new_rows && FOR EACH STATEMENT && ('5000')
129 | trigger         | public.workout_template_exercises.member_daily_insert_ceiling | public.member_daily_insert_ceiling_by_requester() && AFTER INSERT && REFERENCING NEW TABLE AS new_rows && FOR EACH STATEMENT && ('5000')
129 | trigger         | public.workout_templates.member_daily_insert_ceiling | public.member_daily_insert_ceiling_by_requester() && AFTER INSERT && REFERENCING NEW TABLE AS new_rows && FOR EACH STATEMENT && ('5000')
129 | function        | public.daily_steps_day_range() | security_invoker volatile search_path=""
129 | no_execute      | public.daily_steps_day_range() | public,anon,authenticated
129 | body            | public.daily_steps_day_range() | new.day is not distinct from old.day && interval '2 years' && v_today + 2 && errcode = '23514'
129 | trigger         | public.daily_steps.daily_steps_day_range | public.daily_steps_day_range() && BEFORE INSERT OR UPDATE OF day && FOR EACH ROW
$spec$, false) is not null as ok \gset verify_spec_

-- ------------------------ Migration 130: open invites stay at five; invites, journeys and blocks get the daily ceiling
-- The open-invite limit is a row-level trigger, so rows added earlier in the same statement are counted. The ceiling
-- on journeys, attempts and blocks counts rows that member-callable server functions write for the member. The
-- body_match line pins what a substring check would let widen: the limit of exactly 5, the exclusive (not _shared)
-- per-member lock, and the count of that member's own open invites.
select pg_catalog.set_config('verify.spec', pg_catalog.current_setting('verify.spec') || $spec$
130 | migration       | 20261213000130
130 | function        | public.member_open_invite_limit() | security_definer volatile search_path=""
130 | no_execute      | public.member_open_invite_limit() | public,anon,authenticated
130 | body            | public.member_open_invite_limit() | new.used_at is not null or new.expires_at <= now() && pg_advisory_xact_lock && from public.accountability_invites i && from public.friend_invites i && v_open >= 5 && raise exception 'invite_limit
130 | body_match      | public.member_open_invite_limit() | \mif new\.used_at is not null or new\.expires_at <= now\(\) then\s+return new; && \mperform pg_catalog\.pg_advisory_xact_lock\(pg_catalog\.hashtextextended\('open_invites:' \|\| tg_table_name \|\| ':' \|\| new\.inviter_id::text, 0\)\); && \mfrom public\.accountability_invites i\s+where i\.inviter_id = new\.inviter_id and i\.used_at is null and i\.expires_at > now\(\); && \mfrom public\.friend_invites i\s+where i\.inviter_id = new\.inviter_id and i\.used_at is null and i\.expires_at > now\(\); && \mif v_open >= 5 then\s+raise exception 'invite_limit: at most 5 open invites'
130 | trigger         | public.accountability_invites.accountability_invites_open_limit | public.member_open_invite_limit() && BEFORE INSERT && FOR EACH ROW
130 | trigger         | public.friend_invites.friend_invites_open_limit | public.member_open_invite_limit() && BEFORE INSERT && FOR EACH ROW
130 | trigger         | public.accountability_invites.member_daily_insert_ceiling | public.member_daily_insert_ceiling_by_requester() && AFTER INSERT && REFERENCING NEW TABLE AS new_rows && FOR EACH STATEMENT && ('500')
130 | trigger         | public.friend_invites.member_daily_insert_ceiling | public.member_daily_insert_ceiling_by_requester() && AFTER INSERT && REFERENCING NEW TABLE AS new_rows && FOR EACH STATEMENT && ('500')
130 | trigger         | public.faith_journeys.member_daily_insert_ceiling | public.member_daily_insert_ceiling_by_requester() && AFTER INSERT && REFERENCING NEW TABLE AS new_rows && FOR EACH STATEMENT && ('500')
130 | trigger         | public.faith_journey_attempts.member_daily_insert_ceiling | public.member_daily_insert_ceiling_by_requester() && AFTER INSERT && REFERENCING NEW TABLE AS new_rows && FOR EACH STATEMENT && ('5000')
130 | trigger         | public.user_blocks.member_daily_insert_ceiling | public.member_daily_insert_ceiling_by_requester() && AFTER INSERT && REFERENCING NEW TABLE AS new_rows && FOR EACH STATEMENT && ('1000')
$spec$, false) is not null as ok \gset verify_spec_

-- ---------------- Migration 131: a saved workout keeps its client id; first-workout activation records get the ceiling
-- Activation records are keyed on the workout's client id, so a fixed id holds them at one per event and workout. The
-- body_match line pins the refusal of any different value (not only of null), and the trigger fires on every update
-- that names client_id, for every writer.
select pg_catalog.set_config('verify.spec', pg_catalog.current_setting('verify.spec') || $spec$
131 | migration       | 20261213000131
131 | function        | public.workout_sessions_client_id_fixed() | security_invoker volatile search_path=""
131 | no_execute      | public.workout_sessions_client_id_fixed() | public,anon,authenticated
131 | body            | public.workout_sessions_client_id_fixed() | new.client_id is distinct from old.client_id && raise exception 'workout_client_id_fixed && return new
131 | body_match      | public.workout_sessions_client_id_fixed() | \mif new\.client_id is distinct from old\.client_id then\s+raise exception 'workout_client_id_fixed: && \mend if;\s+return new;
131 | trigger         | public.workout_sessions.workout_sessions_client_id_fixed | public.workout_sessions_client_id_fixed() && BEFORE UPDATE OF client_id ON public.workout_sessions && FOR EACH ROW
131 | trigger         | public.activation_events.member_daily_insert_ceiling | public.member_daily_insert_ceiling_by_requester() && AFTER INSERT && REFERENCING NEW TABLE AS new_rows && FOR EACH STATEMENT && ('20000')
$spec$, false) is not null as ok \gset verify_spec_

-- ------------------------------------------- Migration 132: password change records keep at most 20 rows a day each
-- record_password_change() still adds the row (block 120's body line), up to 20 a day per account; a later change that
-- day updates the account's newest row, clearing its reset-link mark, so the deletion hold still reads the latest change.
-- The body_match lines pin the limit of exactly 20, the UTC day, and that the newest row (the hold's ordering) is the
-- one updated.
select pg_catalog.set_config('verify.spec', pg_catalog.current_setting('verify.spec') || $spec$
132 | migration       | 20261213000132
132 | column          | public.password_change_events.later_changes | integer not null
132 | default         | public.password_change_events.later_changes | 0
132 | function        | public.record_password_change() | security_definer volatile search_path=""
132 | no_execute      | public.record_password_change() | public,anon,authenticated
132 | body            | public.record_password_change() | insert into public.password_change_events (user_id) values (new.id) && set changed_at = pg_catalog.now(), via_reset_link = false, confirmed_at = null, later_changes = e.later_changes + 1 && where e.id = v_latest
132 | body_match      | public.record_password_change() | \mselect count\(\*\)::integer into v_today\s+from public\.password_change_events e\s+where e\.user_id = new\.id\s+and e\.changed_at >= \(pg_catalog\.date_trunc\('day', pg_catalog\.now\(\) at time zone 'utc'\) at time zone 'utc'\);\s+if v_today < 20 then\s+insert into public\.password_change_events \(user_id\) values \(new\.id\);\s+return null; && \morder by e\.changed_at desc, e\.id desc\s+limit 1;
132 | trigger         | auth.users.on_auth_user_password_changed | public.record_password_change() && AFTER UPDATE OF encrypted_password && IS DISTINCT FROM
$spec$, false) is not null as ok \gset verify_spec_

-- ---------------------------------------- Migration 133: finishing a workout reads only that workout's own sets
-- activation_on_workout_write() keeps its security definer, search_path and revoked execute (migrations 051 and 117).
-- The body_match lines pin the per-exercise lookup: the exercise query names only this workout (no by-member index can
-- look cheaper), the sets query names only that exercise, and the loop stops at the first completed set.
select pg_catalog.set_config('verify.spec', pg_catalog.current_setting('verify.spec') || $spec$
133 | migration       | 20261213000133
133 | function        | public.activation_on_workout_write() | security_definer volatile search_path=public
133 | no_execute      | public.activation_on_workout_write() | public,anon,authenticated
133 | body            | public.activation_on_workout_write() | 'workout_started' && 'set_completed' && 'workout_completed'
133 | body_match      | public.activation_on_workout_write() | \mfor v_exercise, v_owner in select e\.id, e\.user_id from public\.workout_exercises e where e\.session_id = new\.id loop\s+if v_owner = new\.user_id\s+and exists \(select 1 from public\.workout_sets s\s+where s\.workout_exercise_id = v_exercise and s\.completed\) then\s+v_has_set := true;\s+exit; && \mif v_has_set then\s+perform public\.activation_record\(new\.user_id, 'set_completed'
133 | trigger         | public.workout_sessions.workout_sessions_activation_write | public.activation_on_workout_write() && AFTER INSERT OR UPDATE OF status, draft ON public.workout_sessions && FOR EACH ROW
$spec$, false) is not null as ok \gset verify_spec_

-- ------------------------------------------- Migration 134: founder-only live AI testing with approved spending caps
-- Approvals and the money-only request ledger: readable by administrators only, never written by a session; tickets
-- are unreadable; the reservation, release, totals and hold are server-only; the ticket and status functions identify
-- the caller from their JWT; the ticket, approve and revoke functions check is_admin() first, approving and revoking
-- take the founder testing lock (one approval in force), and a caller holds at most 200 tickets. The holds and the cap
-- checks are pinned by body lines; the settlement triggers fire only for founder rows. A reservation re-checks the tester
-- list; a failure with no kind given is settled at no less than its hold; an over-run takes the same lock, stops
-- whatever approval is in force (not only the one it was reserved under) and is always audited. The two settlement
-- functions the server uses take the founder testing lock, the account's lock and the app-wide budget lock before the
-- usage row (the order reservations take them), so settling can't deadlock with a reservation's stale-hold clean-up.
select pg_catalog.set_config('verify.spec', pg_catalog.current_setting('verify.spec') || $spec$
134 | migration       | 20261214000134
134 | table           | public.founder_ai_test_approvals
134 | rls             | public.founder_ai_test_approvals
134 | policy_count    | public.founder_ai_test_approvals | 1
134 | policy          | public.founder_ai_test_approvals.founder_ai_test_approvals_admin_read | SELECT to authenticated && SELECT is_admin()
134 | no_write_policy | public.founder_ai_test_approvals
134 | no_grant        | public.founder_ai_test_approvals | public,anon: SELECT,INSERT,UPDATE,DELETE,TRUNCATE
134 | no_grant        | public.founder_ai_test_approvals | authenticated: INSERT,UPDATE,DELETE,TRUNCATE
134 | constraint      | public.founder_ai_test_approvals.founder_ai_test_approvals_total_cap_micros_check | 650000 && 25000000
134 | constraint      | public.founder_ai_test_approvals.founder_ai_test_approvals_daily_cap_micros_check | 650000 && 10000000
134 | constraint      | public.founder_ai_test_approvals.founder_ai_test_approvals_daily_within_total | daily_cap_micros <= total_cap_micros
134 | constraint      | public.founder_ai_test_approvals.founder_ai_test_approvals_expiry | expires_at > approved_at && '90 days'
134 | trigger         | public.founder_ai_test_approvals.founder_ai_test_approvals_append_only | public.founder_ai_test_approvals_append_only() && BEFORE DELETE OR UPDATE
134 | table           | public.founder_ai_test_requests
134 | rls             | public.founder_ai_test_requests
134 | policy_count    | public.founder_ai_test_requests | 1
134 | policy          | public.founder_ai_test_requests.founder_ai_test_requests_admin_read | SELECT to authenticated && SELECT is_admin()
134 | no_write_policy | public.founder_ai_test_requests
134 | no_grant        | public.founder_ai_test_requests | public,anon: SELECT,INSERT,UPDATE,DELETE,TRUNCATE
134 | no_grant        | public.founder_ai_test_requests | authenticated: INSERT,UPDATE,DELETE,TRUNCATE
134 | column          | public.founder_ai_test_requests.held_micros | bigint not null
134 | constraint      | public.founder_ai_test_requests.founder_ai_test_requests_user_id_fkey | REFERENCES auth.users(id) && ON DELETE SET NULL
134 | trigger         | public.founder_ai_test_requests.founder_ai_test_requests_guard | public.founder_ai_test_requests_guard() && BEFORE DELETE OR UPDATE
134 | table           | public.founder_ai_test_tickets
134 | rls             | public.founder_ai_test_tickets
134 | policy_count    | public.founder_ai_test_tickets | 0
134 | no_grant        | public.founder_ai_test_tickets | public,anon,authenticated: SELECT,INSERT,UPDATE,DELETE,TRUNCATE
134 | column          | public.ai_usage_events.founder_test | boolean not null
134 | default         | public.ai_usage_events.founder_test | false
134 | function        | public.reserve_founder_ai_test(uuid,uuid,text,text,text,integer,bigint,integer,integer,integer,bigint,text,bigint) | security_definer search_path=public
134 | no_execute      | public.reserve_founder_ai_test(uuid,uuid,text,text,text,integer,bigint,integer,integer,integer,bigint,text,bigint) | public,anon,authenticated
134 | execute         | public.reserve_founder_ai_test(uuid,uuid,text,text,text,integer,bigint,integer,integer,integer,bigint,text,bigint) | service_role
134 | body            | public.reserve_founder_ai_test(uuid,uuid,text,text,text,integer,bigint,integer,integer,integer,bigint,text,bigint) | founder_test_assistant && delete from public.founder_ai_test_tickets && pg_advisory_xact_lock(hashtextextended('founder_ai_test', 0)) && founder_test_inert && founder_test_not_approved && public.ai_live_testers && founder_test_not_eligible: not_tester && founder_test_total_cap && founder_test_daily_cap && public.reserve_ai_usage( && set founder_test = true
134 | function        | public.release_founder_ai_test(uuid,bigint,text) | security_definer search_path=public
134 | no_execute      | public.release_founder_ai_test(uuid,bigint,text) | public,anon,authenticated
134 | execute         | public.release_founder_ai_test(uuid,bigint,text) | service_role
134 | body_match      | public.release_founder_ai_test(uuid,bigint,text) | \mperform pg_advisory_xact_lock\(hashtextextended\('founder_ai_test', 0\)\);\s+select e\.user_id into v_user from public\.ai_usage_events e where e\.id = p_usage_id and e\.finalized_at is null;\s+if v_user is not null then\s+perform pg_advisory_xact_lock\(hashtextextended\('ai_usage:' \|\| v_user::text, 0\)\);\s+perform pg_advisory_xact_lock\(hashtextextended\('ai_budget:global', 0\)\);\s+perform 1 from public\.ai_usage_events e where e\.id = p_usage_id and e\.finalized_at is null for update; && \mif v_held is not null and coalesce\(p_failure_kind, 'unknown'\) in \('timeout', 'cancelled', 'unreadable', 'unknown', 'server_died'\) then\s+v_charge := greatest\(v_charge, v_held\); && \mperform public\.founder_ai_test_stop_if_over\(p_usage_id\);
134 | function        | public.finalize_founder_ai_test(uuid,text,integer,integer,bigint,integer,integer,bigint) | security_definer search_path=public
134 | no_execute      | public.finalize_founder_ai_test(uuid,text,integer,integer,bigint,integer,integer,bigint) | public,anon,authenticated
134 | execute         | public.finalize_founder_ai_test(uuid,text,integer,integer,bigint,integer,integer,bigint) | service_role
134 | body_match      | public.finalize_founder_ai_test(uuid,text,integer,integer,bigint,integer,integer,bigint) | \mperform pg_advisory_xact_lock\(hashtextextended\('founder_ai_test', 0\)\);\s+select e\.user_id into v_user from public\.ai_usage_events e where e\.id = p_usage_id and e\.finalized_at is null;\s+if v_user is null then\s+return;\s+end if;\s+perform pg_advisory_xact_lock\(hashtextextended\('ai_usage:' \|\| v_user::text, 0\)\);\s+perform pg_advisory_xact_lock\(hashtextextended\('ai_budget:global', 0\)\);\s+perform 1 from public\.ai_usage_events e where e\.id = p_usage_id and e\.finalized_at is null for update; && \mreturn query select \* from public\.finalize_ai_usage\(p_usage_id, p_model, p_input_tokens, p_output_tokens, p_cost_micros,\s+p_cache_read_tokens, p_cache_write_tokens, p_no_cache_cost_micros\);
134 | function        | public.founder_ai_test_stop_if_over(uuid) | security_definer search_path=public
134 | no_execute      | public.founder_ai_test_stop_if_over(uuid) | public,anon,authenticated
134 | body_match      | public.founder_ai_test_stop_if_over(uuid) | \mif v_approval is null or v_settled <= v_held then\s+return; && \mperform pg_advisory_xact_lock\(hashtextextended\('founder_ai_test', 0\)\); && \mset revoked_at = now\(\), revoke_reason = 'Stopped automatically: a request cost more than it held'\s+where a\.revoked_at is null and a\.superseded_at is null\s+returning && \)\s+select coalesce\(array_agg\(stopped\.id\), '\{\}'::uuid\[\]\) into v_stopped from stopped;\s+insert into public\.admin_audit_logs && 'founder_ai_test\.auto_stop'
134 | function        | public.founder_ai_test_totals() | security_definer search_path=public
134 | no_execute      | public.founder_ai_test_totals() | public,anon,authenticated
134 | no_execute      | public.founder_ai_test_hold(text,text) | public,anon,authenticated
134 | body            | public.founder_ai_test_hold(text,text) | 300000 && 30000 && 650000
134 | no_execute      | public.founder_ai_test_ineligible_reason() | public,anon,authenticated
134 | body            | public.founder_ai_test_ineligible_reason() | auth.uid() && public.is_admin() && public.ai_live_testers && raw_app_meta_data ->> 'demo'
134 | function        | public.founder_ai_test_ticket() | security_definer search_path=public
134 | no_execute      | public.founder_ai_test_ticket() | public,anon
134 | guard_first     | public.founder_ai_test_ticket() | if not public.is_admin() then && raise exception
134 | body_match      | public.founder_ai_test_ticket() | pg_advisory_xact_lock\(hashtextextended\('founder_ai_test_ticket:' && where t\.user_id = v_uid\) >= 200 then\s+raise exception 'founder_test_ticket_limit'
134 | function        | public.founder_ai_test_status() | security_definer search_path=public
134 | no_execute      | public.founder_ai_test_status() | public,anon
134 | function        | public.admin_approve_founder_ai_test(numeric,numeric,date,text) | security_definer search_path=public
134 | no_execute      | public.admin_approve_founder_ai_test(numeric,numeric,date,text) | public,anon
134 | guard_first     | public.admin_approve_founder_ai_test(numeric,numeric,date,text) | if not public.is_admin() then && raise exception && pg_advisory_xact_lock(hashtextextended('founder_ai_test', 0))
134 | function        | public.admin_revoke_founder_ai_test(text) | security_definer search_path=public
134 | no_execute      | public.admin_revoke_founder_ai_test(text) | public,anon
134 | guard_first     | public.admin_revoke_founder_ai_test(text) | if not public.is_admin() then && raise exception && pg_advisory_xact_lock(hashtextextended('founder_ai_test', 0))
134 | trigger         | public.ai_usage_events.ai_usage_events_founder_settle | public.founder_ai_test_settle_on_update() && AFTER UPDATE && founder_test
134 | trigger         | public.ai_usage_events.ai_usage_events_founder_delete | public.founder_ai_test_settle_on_delete() && BEFORE DELETE && founder_test
$spec$, false) is not null as ok \gset verify_spec_

-- -------------------------------------------------------- Migration 135: privacy draft version (outside services)
-- Data only: one row in legal_document_versions, which this script does not read (tests/unit/legal-versions-db.test.ts
-- checks the migration against the app's current version). Only the migration record is checked here.
select pg_catalog.set_config('verify.spec', pg_catalog.current_setting('verify.spec') || $spec$
135 | migration       | 20261214000135
$spec$, false) is not null as ok \gset verify_spec_

-- --------------------------------------------------------------- Migration 136: AI data sharing needs onboarding first
-- A member's own update that turns AI data sharing on needs onboarding finished and a birth year; turning it off is
-- always allowed, and the service role is unaffected.
select pg_catalog.set_config('verify.spec', pg_catalog.current_setting('verify.spec') || $spec$
136 | migration       | 20261214000136
136 | function        | public.ai_consent_needs_onboarding() | security_invoker volatile search_path=""
136 | no_execute      | public.ai_consent_needs_onboarding() | public,anon,authenticated
136 | body            | public.ai_consent_needs_onboarding() | current_user not in ('authenticated', 'anon') && new.ai_data_consent_at is null && old.ai_data_consent_at is not null && new.onboarding_completed_at is null or new.birth_year is null
136 | trigger         | public.profiles.profiles_ai_consent_needs_onboarding | public.ai_consent_needs_onboarding() && BEFORE UPDATE OF ai_data_consent_at && FOR EACH ROW
$spec$, false) is not null as ok \gset verify_spec_

-- ---------------------------------------------------------------------------------------------------------------------
-- PLACEHOLDER: migration 137 (and later) go here, one block each, in the same form:
--
--   -- ------------------------------------------------------------------------- Migration 137: <what it does>
--   select pg_catalog.set_config('verify.spec', pg_catalog.current_setting('verify.spec') || $spec$
--   137 | migration       | 2026MMDD000137
--   137 | column          | public.<table>.<column> | <type> not null
--   137 | function        | public.<fn>(<argtypes>) | security_definer search_path=public
--   137 | no_execute      | public.<fn>(<argtypes>) | public,anon,authenticated
--   137 | guard_first     | public.<admin fn>(<argtypes>) | if v_actor is null or not public.is_admin() then && raise exception
--   $spec$, false) is not null as ok \gset verify_spec_
--
-- A new pg_cron job goes in the pg_cron block below, and a new member-facing AI switch in the member AI block.
-- ---------------------------------------------------------------------------------------------------------------------

-- =====================================================================================================================
-- pg_cron: the scheduled database jobs. Expectation: "<schedule> && <text the command contains> && <function it calls,
-- by signature> [&& <oldest acceptable last run, default 45 minutes> [&& no run yet is fine]]". The last option is for a
-- daily job: on a database younger than its schedule, no run recorded is not a warning (a failed or old run still is).
-- Not installed: a WARNING, never a pass: the job is NOT verified (migration 053 tolerates a database without pg_cron;
-- journeys then settle on page load and check-in only). Installed: the job must exist, be active, run in this
-- database on this schedule and call this function, or it FAILS. A failed or stale last run, or no run recorded at
-- all, is a WARNING: the job exists but it is not shown to run (operational state, which GET /api/health/ready and
-- the alert rules watch).
-- =====================================================================================================================
select pg_catalog.set_config('verify.spec', pg_catalog.current_setting('verify.spec') || $spec$
pg_cron | cron_job | faith-journeys-settle | */15 * * * * && select public.faith_journeys_settle_due() && public.faith_journeys_settle_due(timestamp with time zone) && 45 minutes
pg_cron | cron_job | expire-old-sessions | 17 3 * * * && select public.run_expire_old_sessions(30) && public.run_expire_old_sessions(integer) && 26 hours && no run yet is fine
$spec$, false) is not null as ok \gset verify_spec_

-- =====================================================================================================================
-- The checker: evaluates every line above (and any -v verify_inject lines) the same way. Reads the catalog only.
-- =====================================================================================================================
do $verify$
declare
  r record;
  v_block text;
  v_kind text;
  v_target text;
  v_expect text;
  v_status text;
  v_why text;
  v_parts text[];
  v_relid oid;
  v_fn oid;
  v_text text;
  v_type text;
  v_notnull boolean;
  v_generated text;
  v_enabled "char";
  v_cmd text;
  v_roles text[];
  v_privs text[];
  v_needles text[];
  v_head text;
  v_item text;
  v_role text;
  v_priv text;
  v_pos integer;
  v_from integer;
  v_count integer;
  v_proc record;
  v_jobid bigint;
  v_active boolean;
  v_last timestamptz;
  v_out text := '';
begin
  for r in
    select s.line, s.n from regexp_split_to_table(current_setting('verify.spec'), E'\n') with ordinality as s(line, n)
    union all
    select i.line, 1000000 + i.n from regexp_split_to_table(current_setting('verify.inject'), E'[\n;]') with ordinality as i(line, n)
    order by 2
  loop
    continue when btrim(r.line) = '' or btrim(r.line) like '#%';
    v_block := btrim(split_part(r.line, '|', 1));
    v_kind := btrim(split_part(r.line, '|', 2));
    v_target := btrim(split_part(r.line, '|', 3));
    v_expect := btrim(coalesce(substring(r.line from '^[^|]*\|[^|]*\|[^|]*\|(.*)$'), ''));
    v_status := 'ok';
    v_why := null;
    -- Texts after the first "&&"-separated segment (or all of them, for kinds without a leading segment).
    v_needles := case when v_expect = '' then '{}'::text[] else regexp_split_to_array(v_expect, '\s*&&\s*') end;
    begin
      if v_block = '' or v_kind = '' or v_target = '' then
        v_status := 'FAILED'; v_why := 'unreadable expectation line: ' || btrim(r.line);
      elsif v_kind in ('table', 'rls', 'policy_count', 'no_write_policy', 'grant', 'no_grant') then
        v_relid := to_regclass(v_target);
        if v_relid is null or (select c.relkind from pg_class c where c.oid = v_relid) not in ('r', 'p') then
          v_status := 'FAILED'; v_why := 'table missing';
        elsif v_kind = 'rls' then
          if not (select c.relrowsecurity from pg_class c where c.oid = v_relid) then
            v_status := 'FAILED'; v_why := 'row level security is not enabled';
          end if;
        elsif v_kind in ('policy_count', 'no_write_policy') then
          v_parts := parse_ident(v_target);
          select count(*), count(*) filter (where p.cmd <> 'SELECT') into v_count, v_pos
            from pg_policies p where p.schemaname = v_parts[1] and p.tablename = v_parts[2];
          if v_kind = 'policy_count' and v_count <> v_expect::integer then
            v_status := 'FAILED'; v_why := format('%s policies; expected %s', v_count, v_expect);
          elsif v_kind = 'no_write_policy' and v_pos > 0 then
            v_status := 'FAILED'; v_why := format('%s policies allow writes', v_pos);
          end if;
        elsif v_kind in ('grant', 'no_grant') then
          v_roles := regexp_split_to_array(btrim(split_part(v_expect, ':', 1)), '\s*,\s*');
          v_privs := regexp_split_to_array(btrim(split_part(v_expect, ':', 2)), '\s*,\s*');
          if array_length(v_roles, 1) is null or array_length(v_privs, 1) is null or v_privs = '{""}' then
            v_status := 'FAILED'; v_why := 'expectation must be "roles: PRIVILEGES"';
          else
            foreach v_role in array v_roles loop
              foreach v_priv in array v_privs loop
                if has_table_privilege(v_role, v_relid, v_priv) is distinct from (v_kind = 'grant') then
                  v_status := 'FAILED';
                  v_why := concat_ws('; ', v_why, format('%s %s %s', v_role, case when v_kind = 'grant' then 'lacks' else 'holds' end, v_priv));
                end if;
              end loop;
            end loop;
          end if;
        end if;
      elsif v_kind in ('column', 'default') then
        v_parts := parse_ident(v_target);
        if array_length(v_parts, 1) <> 3 then
          v_status := 'FAILED'; v_why := 'target must be schema.table.column';
        else
          v_relid := to_regclass(quote_ident(v_parts[1]) || '.' || quote_ident(v_parts[2]));
          select format_type(a.atttypid, a.atttypmod), a.attnotnull, a.attgenerated, pg_get_expr(d.adbin, d.adrelid)
            into v_type, v_notnull, v_generated, v_text
            from pg_attribute a left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
            where a.attrelid = v_relid and a.attname = v_parts[3] and a.attnum > 0 and not a.attisdropped;
          if not found then
            v_status := 'FAILED'; v_why := case when v_relid is null then 'table missing' else 'column missing' end;
          elsif v_kind = 'column' and v_expect <> '' then
            v_head := btrim(regexp_replace(v_expect, '\s+(not null|nullable|generated)(\s.*)?$', ''));
            if v_type <> v_head then
              v_status := 'FAILED'; v_why := format('type is %s', v_type);
            elsif v_expect ~ '\mnot null\M' and not v_notnull then
              v_status := 'FAILED'; v_why := 'accepts null';
            elsif v_expect ~ '\mnullable\M' and v_notnull then
              v_status := 'FAILED'; v_why := 'is not null';
            elsif v_expect ~ '\mgenerated\M' and v_generated <> 's' then
              v_status := 'FAILED'; v_why := 'is not a generated column';
            end if;
          elsif v_kind = 'default' then
            foreach v_item in array v_needles loop
              if strpos(coalesce(v_text, ''), v_item) = 0 then
                v_status := 'FAILED'; v_why := format('default is %s', coalesce(v_text, 'none'));
              end if;
            end loop;
          end if;
        end if;
      elsif v_kind = 'constraint' then
        v_parts := parse_ident(v_target);
        v_relid := to_regclass(quote_ident(v_parts[1]) || '.' || quote_ident(v_parts[2]));
        select pg_get_constraintdef(c.oid) into v_text from pg_constraint c where c.conrelid = v_relid and c.conname = v_parts[3];
        if not found then
          v_status := 'FAILED'; v_why := case when v_relid is null then 'table missing' else 'constraint missing' end;
        else
          foreach v_item in array v_needles loop
            if strpos(v_text, v_item) = 0 then
              v_status := 'FAILED'; v_why := concat_ws('; ', v_why, format('definition lacks %s', v_item));
            end if;
          end loop;
        end if;
      elsif v_kind = 'index' then
        v_relid := to_regclass(v_target);
        if v_relid is null or (select c.relkind from pg_class c where c.oid = v_relid) not in ('i', 'I') then
          v_status := 'FAILED'; v_why := 'index missing';
        else
          v_text := pg_get_indexdef(v_relid);
          foreach v_item in array v_needles loop
            if strpos(v_text, v_item) = 0 then
              v_status := 'FAILED'; v_why := concat_ws('; ', v_why, format('definition lacks %s', v_item));
            end if;
          end loop;
        end if;
      elsif v_kind = 'function_absent' then
        if to_regprocedure(v_target) is not null then
          v_status := 'FAILED'; v_why := 'still exists (a later migration drops it)';
        end if;
      elsif v_kind in ('function', 'returns', 'body', 'body_match', 'guard_first', 'execute', 'no_execute') then
        v_fn := to_regprocedure(v_target);
        if v_fn is null then
          v_status := 'FAILED'; v_why := 'function missing (or its argument types differ)';
        elsif v_kind = 'function' then
          select p.prosecdef, p.provolatile, coalesce(p.proconfig, '{}'::text[]) as config into v_proc from pg_proc p where p.oid = v_fn;
          foreach v_item in array regexp_split_to_array(v_expect, '\s+') loop
            continue when v_item = '';
            if (v_item = 'security_definer' and not v_proc.prosecdef)
               or (v_item = 'security_invoker' and v_proc.prosecdef)
               or (v_item = 'stable' and v_proc.provolatile <> 's')
               or (v_item = 'volatile' and v_proc.provolatile <> 'v')
               or (v_item = 'immutable' and v_proc.provolatile <> 'i')
               or (v_item like 'search_path=%' and not v_item = any (v_proc.config)) then
              v_status := 'FAILED'; v_why := concat_ws('; ', v_why, 'not ' || v_item);
            elsif v_item not in ('security_definer', 'security_invoker', 'stable', 'volatile', 'immutable') and v_item not like 'search_path=%' then
              v_status := 'FAILED'; v_why := concat_ws('; ', v_why, 'unknown attribute ' || v_item);
            end if;
          end loop;
        elsif v_kind = 'returns' then
          v_text := pg_get_function_result(v_fn);
          foreach v_item in array v_needles loop
            if strpos(v_text, v_item) = 0 then
              v_status := 'FAILED'; v_why := format('returns %s', v_text);
            end if;
          end loop;
        elsif v_kind = 'guard_first' then
          -- Comments removed, so a commented-out guard does not count and a commented-out write does not fail it.
          select regexp_replace(regexp_replace(p.prosrc, '/\*.*?\*/', ' ', 'g'), '--[^\n]*', '', 'g') into v_text
            from pg_proc p where p.oid = v_fn;
          v_count := regexp_instr(v_text,
            '\m(insert\s+into|update\s+(only\s+)?[[:alnum:]_."]+(\s+(as\s+)?[[:alnum:]_]+)?\s+set|delete\s+from|merge\s+into|truncate)\M',
            1, 1, 0, 'i');
          v_from := 1;
          if array_length(v_needles, 1) is null then
            v_status := 'FAILED'; v_why := 'expectation must name the guard text';
          end if;
          foreach v_item in array coalesce(v_needles, '{}'::text[]) loop
            v_pos := strpos(substr(v_text, v_from), v_item);
            if v_pos = 0 then
              v_status := 'FAILED'; v_why := format('guard missing (in this order): %s', v_item);
              exit;
            end if;
            v_from := v_from + v_pos - 1 + length(v_item);
            if v_count > 0 and v_count < v_from then
              v_status := 'FAILED';
              v_why := format('a write comes before %s: %s', v_item, left(regexp_replace(substr(v_text, v_count), '\s+', ' ', 'g'), 60));
              exit;
            end if;
          end loop;
        elsif v_kind = 'body' then
          select p.prosrc into v_text from pg_proc p where p.oid = v_fn;
          v_from := 1;
          foreach v_item in array v_needles loop
            v_pos := strpos(substr(v_text, v_from), v_item);
            if v_pos = 0 then
              v_status := 'FAILED'; v_why := format('body lacks (in this order): %s', v_item);
              exit;
            end if;
            v_from := v_from + v_pos - 1 + length(v_item);
          end loop;
        elsif v_kind = 'body_match' then
          -- Comments removed, so a pattern inside a comment does not count.
          select regexp_replace(regexp_replace(p.prosrc, '/\*.*?\*/', ' ', 'g'), '--[^\n]*', '', 'g') into v_text
            from pg_proc p where p.oid = v_fn;
          v_from := 1;
          if array_length(v_needles, 1) is null then
            v_status := 'FAILED'; v_why := 'expectation must name a pattern';
          end if;
          foreach v_item in array coalesce(v_needles, '{}'::text[]) loop
            -- The position just after the match, so the next pattern is looked for after it.
            v_pos := regexp_instr(v_text, v_item, v_from, 1, 1);
            if v_pos = 0 then
              v_status := 'FAILED'; v_why := format('body does not match (in this order): %s', v_item);
              exit;
            end if;
            v_from := v_pos;
          end loop;
        else
          foreach v_role in array regexp_split_to_array(v_expect, '\s*,\s*') loop
            if has_function_privilege(v_role, v_fn, 'EXECUTE') is distinct from (v_kind = 'execute') then
              v_status := 'FAILED';
              v_why := concat_ws('; ', v_why, format('%s %s execute it', v_role, case when v_kind = 'execute' then 'cannot' else 'can' end));
            end if;
          end loop;
        end if;
      elsif v_kind = 'policy' then
        v_parts := parse_ident(v_target);
        v_head := v_needles[1];
        v_cmd := upper(split_part(v_head, ' ', 1));
        v_roles := regexp_split_to_array(btrim(substring(v_head from '\mto\M\s+(.*)$')), '\s*,\s*');
        select p.cmd, p.roles::text[], coalesce(p.qual, '') || ' ' || coalesce(p.with_check, '') into v_text, v_privs, v_type
          from pg_policies p where p.schemaname = v_parts[1] and p.tablename = v_parts[2] and p.policyname = v_parts[3];
        if not found then
          v_status := 'FAILED'; v_why := 'policy missing';
        elsif v_text <> v_cmd then
          v_status := 'FAILED'; v_why := format('policy is for %s', v_text);
        elsif not (v_privs @> v_roles and v_privs <@ v_roles) then
          v_status := 'FAILED'; v_why := format('policy applies to %s', array_to_string(v_privs, ','));
        else
          foreach v_item in array v_needles[2:] loop
            if strpos(v_type, v_item) = 0 then
              v_status := 'FAILED'; v_why := concat_ws('; ', v_why, format('condition lacks %s', v_item));
            end if;
          end loop;
        end if;
      elsif v_kind = 'trigger' then
        v_parts := parse_ident(v_target);
        v_relid := to_regclass(quote_ident(v_parts[1]) || '.' || quote_ident(v_parts[2]));
        select t.tgfoid, t.tgenabled, pg_get_triggerdef(t.oid) into v_fn, v_enabled, v_text
          from pg_trigger t where t.tgrelid = v_relid and t.tgname = v_parts[3] and not t.tgisinternal;
        if not found then
          v_status := 'FAILED'; v_why := case when v_relid is null then 'table missing' else 'trigger missing' end;
        elsif v_enabled = 'D' then
          v_status := 'FAILED'; v_why := 'trigger is disabled';
        elsif v_fn is distinct from to_regprocedure(v_needles[1]) then
          v_status := 'FAILED'; v_why := format('calls %s', v_fn::regprocedure);
        else
          foreach v_item in array v_needles[2:] loop
            if strpos(v_text, v_item) = 0 then
              v_status := 'FAILED'; v_why := concat_ws('; ', v_why, format('definition lacks %s', v_item));
            end if;
          end loop;
        end if;
      elsif v_kind = 'flag_present' then
        if not exists (select 1 from public.feature_flags f where f.key = v_target) then
          v_status := 'FAILED'; v_why := 'feature flag row missing';
        end if;
      elsif v_kind = 'cron_job' then
        if not exists (select 1 from pg_extension where extname = 'pg_cron') or to_regclass('cron.job') is null then
          v_status := 'WARNING'; v_why := 'pg_cron is not installed in this database: job NOT verified (it does not run here)';
        else
          v_jobid := null;
          execute 'select jobid, schedule, command, active, database from cron.job where jobname = $1 order by jobid limit 1'
            into v_jobid, v_head, v_text, v_active, v_type using v_target;
          if v_jobid is null then
            v_status := 'FAILED'; v_why := 'job missing (its migration''s cron.schedule did not run here)';
          elsif v_head <> v_needles[1] then
            v_status := 'FAILED'; v_why := format('schedule is %s', v_head);
          elsif strpos(v_text, v_needles[2]) = 0 then
            v_status := 'FAILED'; v_why := format('command is %s', v_text);
          elsif v_needles[3] is not null and to_regprocedure(v_needles[3]) is null then
            v_status := 'FAILED'; v_why := format('the function it calls, %s, is missing', v_needles[3]);
          elsif not v_active then
            v_status := 'FAILED'; v_why := 'job is not active';
          elsif v_type <> current_database() then
            v_status := 'FAILED'; v_why := format('job runs in database %s, not this one', v_type);
          elsif to_regclass('cron.job_run_details') is not null then
            v_item := null; v_last := null;
            execute 'select status, coalesce(end_time, start_time) from cron.job_run_details where jobid = $1 order by runid desc limit 1'
              into v_item, v_last using v_jobid;
            if v_item = 'failed' then
              v_status := 'WARNING'; v_why := format('last run failed (%s)', v_last);
            elsif v_last is not null and v_last < now() - coalesce(v_needles[4], '45 minutes')::interval then
              v_status := 'WARNING'; v_why := format('last run was %s ago', date_trunc('second', now() - v_last));
            elsif v_last is null and coalesce(v_needles[5], '') = 'no run yet is fine' then
              null;  -- a daily job on a database younger than a day: nothing to show yet (job_runs and readiness watch it)
            elsif v_last is null then
              v_status := 'WARNING'; v_why := 'no run recorded yet: the job exists, but it is NOT shown to run';
            end if;
          end if;
        end if;
      elsif v_kind = 'migration' then
        if to_regclass('supabase_migrations.schema_migrations') is null then
          v_status := 'WARNING'; v_why := 'no migration history table here: object checks only';
        else
          execute 'select count(*) from supabase_migrations.schema_migrations where version = $1' into v_count using v_target;
          if v_count = 0 then
            v_status := 'WARNING'; v_why := 'not recorded in the migration history (applied by hand?): its objects are checked below';
          end if;
        end if;
      else
        v_status := 'FAILED'; v_why := format('unknown check kind "%s"', v_kind);
      end if;
    exception when others then
      v_status := 'FAILED'; v_why := 'could not check: ' || sqlerrm;
    end;
    v_out := v_out || format(E'%s\t%s\t%s\t%s\n', v_block,
      v_kind || ' ' || v_target || case when v_expect <> '' then ' [' || v_expect || ']' else '' end,
      v_status, coalesce(v_why, ''));
  end loop;
  perform set_config('verify.results', current_setting('verify.results') || v_out, false);
end;
$verify$;

-- =====================================================================================================================
-- Member AI: the member-facing AI switches (read only; never changed here). With member_ai=off (the default) neither
-- assistant may be open to members: ai_coach_public (live AI coach for members, migration 107) and biblical_ai
-- (migration 100) must not be on. The app treats a missing row of either as off. member_ai=on requires both on and the
-- master switch ai_coach not off; member_ai=any skips the check (a WARNING). The other lines are information only.
-- =====================================================================================================================
do $ai$
declare
  v_expect text := lower(btrim(current_setting('verify.member_ai')));
  v_out text := '';
  v_key text;
  v_on boolean;
  v_master boolean;
  v_testers integer;
  v_stop boolean;
  v_incident timestamptz;
begin
  select f.enabled into v_master from public.feature_flags f where f.key = 'ai_coach';
  if v_expect not in ('off', 'on', 'any') then
    v_out := format(E'%s\t%s\t%s\t%s\n', 'member AI', 'member_ai setting', 'FAILED', 'member_ai must be off, on or any; got ' || v_expect);
  else
    foreach v_key in array array['ai_coach_public', 'biblical_ai'] loop
      v_on := null;
      select f.enabled into v_on from public.feature_flags f where f.key = v_key;
      v_out := v_out || format(E'%s\t%s\t%s\t%s\n', 'member AI', format('flag %s (member_ai=%s)', v_key, v_expect),
        case
          when v_expect = 'any' then 'WARNING'
          when v_expect = 'off' and v_on is true then 'FAILED'
          when v_expect = 'on' and (v_on is not true or v_master is false) then 'FAILED'
          else 'ok'
        end,
        case
          when v_expect = 'any' then 'not checked (member_ai=any)'
          when v_expect = 'off' and v_on is true then 'is ON: this assistant is open to members'
          when v_expect = 'on' and v_on is not true then format('is %s', coalesce(v_on::text, 'missing (off)'))
          when v_expect = 'on' and v_master is false then 'the master switch ai_coach is off'
          when v_on is null then 'no row (the app treats it as off)'
          else ''
        end);
    end loop;
  end if;

  -- Information only (counts and switches, never who).
  begin
    select count(*) into v_testers from public.ai_live_testers t where t.expires_at is null or t.expires_at > now();
  exception when others then
    v_testers := null;
  end;
  begin
    select s.emergency_stop, s.failure_incident_until into v_stop, v_incident from public.ai_budget_settings s where s.id;
  exception when others then
    v_stop := null;
  end;
  v_out := v_out || format(E'%s\t%s\t%s\t%s\n', 'member AI', 'other AI switches', 'info',
    format('ai_coach (master) %s; meal_photo %s; live AI testers with access: %s; emergency stop %s; declared incident %s',
      coalesce(v_master::text, 'missing (on)'),
      coalesce((select f.enabled::text from public.feature_flags f where f.key = 'meal_photo'), 'missing'),
      coalesce(v_testers::text, 'not readable'),
      coalesce(v_stop::text, 'not set (off)'),
      case when v_incident > now() then 'until ' || v_incident::text else 'none' end));
  perform set_config('verify.results', current_setting('verify.results') || v_out, false);
end;
$ai$;

-- =====================================================================================================================
-- Report: a short summary per block (every check with -v verbose=1), warnings, then PASS or the error.
-- =====================================================================================================================
\if :{?verbose}
select p.section as block, p.check_name as "check", p.status as result, p.detail
from regexp_split_to_table(current_setting('verify.results'), E'\n') with ordinality as t(line, n),
     lateral (select split_part(t.line, E'\t', 1) as section, split_part(t.line, E'\t', 2) as check_name,
                     split_part(t.line, E'\t', 3) as status, split_part(t.line, E'\t', 4) as detail) p
where t.line <> '' order by t.n;
\endif

select p.section as block,
       count(*) filter (where p.status <> 'info') as checks,
       case when count(*) filter (where p.status = 'FAILED') > 0 then 'FAILED (' || count(*) filter (where p.status = 'FAILED') || ')'
            when count(*) filter (where p.status = 'WARNING') > 0 then 'NOT VERIFIED (' || count(*) filter (where p.status = 'WARNING') || ')'
            else 'ok' end as result
from regexp_split_to_table(current_setting('verify.results'), E'\n') with ordinality as t(line, n),
     lateral (select split_part(t.line, E'\t', 1) as section, split_part(t.line, E'\t', 3) as status) p
where t.line <> ''
group by p.section
order by min(t.n);

select count(*) filter (where p.status in ('WARNING', 'info')) > 0 as has_notes
from regexp_split_to_table(current_setting('verify.results'), E'\n') as t(line),
     lateral (select split_part(t.line, E'\t', 3) as status) p
where t.line <> ''
\gset verify_
\if :verify_has_notes
select p.section as block, p.status as note, p.check_name as "check", p.detail
from regexp_split_to_table(current_setting('verify.results'), E'\n') with ordinality as t(line, n),
     lateral (select split_part(t.line, E'\t', 1) as section, split_part(t.line, E'\t', 2) as check_name,
                     split_part(t.line, E'\t', 3) as status, split_part(t.line, E'\t', 4) as detail) p
where t.line <> '' and p.status in ('WARNING', 'info') order by t.n;
\endif

do $report$
declare
  v_failed text;
  v_count integer;
  v_total integer;
  v_unverified text;
  v_warnings integer;
  v_strict boolean := lower(btrim(current_setting('verify.strict'))) in ('1', 'on', 'true', 'yes');
begin
  select string_agg(format('  [%s] %s: %s', split_part(t.line, E'\t', 1), split_part(t.line, E'\t', 2), split_part(t.line, E'\t', 4)), E'\n' order by t.n)
           filter (where split_part(t.line, E'\t', 3) = 'FAILED'),
         count(*) filter (where split_part(t.line, E'\t', 3) = 'FAILED'),
         count(*) filter (where split_part(t.line, E'\t', 3) <> 'info'),
         string_agg(format('  [%s] %s: NOT VERIFIED: %s', split_part(t.line, E'\t', 1), split_part(t.line, E'\t', 2), split_part(t.line, E'\t', 4)), E'\n' order by t.n)
           filter (where split_part(t.line, E'\t', 3) = 'WARNING'),
         count(*) filter (where split_part(t.line, E'\t', 3) = 'WARNING')
    into v_failed, v_count, v_total, v_unverified, v_warnings
    from regexp_split_to_table(current_setting('verify.results'), E'\n') with ordinality as t(line, n)
    where t.line <> '';
  if v_count > 0 then
    raise exception 'db:verify FAILED: % of % checks failed (nothing was changed):%', v_count, v_total, E'\n' || v_failed
      using errcode = 'P0001';
  end if;
  if v_strict and v_warnings > 0 then
    raise exception 'db:verify FAILED (strict): % of % checks could NOT be verified (nothing was changed):%', v_warnings, v_total, E'\n' || v_unverified
      using errcode = 'P0001';
  end if;
end;
$report$;

-- Only reached when nothing failed. Unverified checks (warnings) are counted in the PASS line, never as passes.
select case when count(*) filter (where split_part(t.line, E'\t', 3) = 'WARNING') = 0
         then format('PASS: %s checks ok. Read only: nothing was changed.',
                     count(*) filter (where split_part(t.line, E'\t', 3) = 'ok'))
         else format('PASS: %s checks ok, %s check(s) NOT verified (see the WARNING notes above; -v strict=1 fails them). Read only: nothing was changed.',
                     count(*) filter (where split_part(t.line, E'\t', 3) = 'ok'),
                     count(*) filter (where split_part(t.line, E'\t', 3) = 'WARNING'))
       end as db_verify
from regexp_split_to_table(current_setting('verify.results'), E'\n') as t(line)
where t.line <> '';

rollback;
