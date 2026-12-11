-- Migration 117: defence-in-depth privileges for visitors (DD-S16, DD-S17, SEC-14).
--
-- Nothing here changes what a signed-in member can do. Row-level security already denies every write by a signed-out
-- visitor (the `anon` role has select-only policies, all on catalogue tables), so these revokes remove privileges that
-- RLS was the only thing standing behind:
--
-- 1. SEC-14: `anon` keeps Supabase's default INSERT, UPDATE and DELETE on public tables. Revoked on every table in
--    `public`, and for tables created later by the migration owner. `authenticated` is unchanged (members write
--    through RLS policies), and so is `service_role`.
-- 2. DD-S17: feature flags were readable by visitors (`feature_flags_read` for anon, authenticated), which named
--    features that have not launched. The policy now covers signed-in members only, and `anon` loses SELECT. The
--    server reads the flags with the service role (src/server/flags.ts), so signed-out pages, API routes and
--    scheduled jobs see the same flags as before.
-- 3. DD-S16: security-definer functions kept PostgreSQL's default PUBLIC execute. Trigger functions are revoked from
--    PUBLIC, anon and authenticated (a trigger fires without an EXECUTE check, and calling one directly only errors).
--    has_plan, can_edit_program and is_own_coach_reply are revoked from PUBLIC and anon (members still call them
--    through policies). Five helpers stay callable by anon because the catalogue read policies that visitors pass
--    through call them: is_admin, can_view_program, can_use_program, program_of_week and program_of_day. Each one only
--    answers about the caller (is_admin is false for a visitor) or about published catalogue rows.
--
-- Checked by scripts/verify-database.sql (block 117) and tests/integration/visitor-privileges.test.ts.
--
-- Roll back (restores the previous, wider privileges):
--   grant insert, update, delete on all tables in schema public to anon;
--   alter default privileges in schema public grant insert, update, delete on tables to anon;
--   drop policy if exists feature_flags_read on public.feature_flags;
--   create policy feature_flags_read on public.feature_flags for select to anon, authenticated using (true);
--   grant select on public.feature_flags to anon;
--   grant execute on function <each function below> to public;

-- 1. SEC-14: no writes for visitors.
revoke insert, update, delete on all tables in schema public from anon;
alter default privileges in schema public revoke insert, update, delete on tables from anon;

-- 2. DD-S17: flags for signed-in members (and the service role, which bypasses RLS).
drop policy if exists feature_flags_read on public.feature_flags;
create policy feature_flags_read on public.feature_flags for select to authenticated using (true);
revoke select on public.feature_flags from anon;

-- 3. DD-S16: execute on security-definer functions.
revoke execute on function public.enforce_wellness_consent() from public, anon, authenticated;
revoke execute on function public.handle_new_user() from public, anon, authenticated;
revoke execute on function public.enforce_free_template_limit() from public, anon, authenticated;
revoke execute on function public.enforce_coach_memory_limit() from public, anon, authenticated;
revoke execute on function public.enforce_running_goal_limit() from public, anon, authenticated;
revoke execute on function public.body_scan_limit() from public, anon, authenticated;
revoke execute on function public.sleep_session_limit() from public, anon, authenticated;
revoke execute on function public.activation_on_workout_write() from public, anon, authenticated;
revoke execute on function public.activation_on_workout_delete() from public, anon, authenticated;
revoke execute on function public.faith_journey_timezone_default() from public, anon, authenticated;

revoke execute on function public.has_plan(text) from public, anon;
revoke execute on function public.can_edit_program(uuid) from public, anon;
revoke execute on function public.is_own_coach_reply(uuid) from public, anon;
grant execute on function public.has_plan(text) to authenticated;
grant execute on function public.can_edit_program(uuid) to authenticated;
grant execute on function public.is_own_coach_reply(uuid) to authenticated;

-- The five catalogue helpers keep anon (see 3 above); PUBLIC is narrowed to the named roles.
revoke execute on function public.is_admin() from public;
revoke execute on function public.can_view_program(uuid) from public;
revoke execute on function public.can_use_program(uuid) from public;
revoke execute on function public.program_of_week(uuid) from public;
revoke execute on function public.program_of_day(uuid) from public;
grant execute on function public.is_admin() to anon, authenticated;
grant execute on function public.can_view_program(uuid) to anon, authenticated;
grant execute on function public.can_use_program(uuid) to anon, authenticated;
grant execute on function public.program_of_week(uuid) to anon, authenticated;
grant execute on function public.program_of_day(uuid) to anon, authenticated;
