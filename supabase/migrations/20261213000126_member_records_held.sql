-- Migration 126: a member's data export includes what the service holds about them, not only what they entered.
--
-- Some records about a member live in tables members cannot read: administrators' audit entries about their account
-- (admin_audit_logs.entity_id, with any note or reason in details), the staff test lists they are on
-- (sandbox_testers, ai_live_testers: note, end date, when added), AI requests given back to them for about a day
-- (ai_returned_requests), and their sign-in history kept by Supabase Auth (auth.audit_log_entries). A data-access
-- request covers these too, so the export (src/server/services/account.ts) reads them through this function.
--
-- my_records_held(p_user) returns only the calling member's own records, and nothing when p_user is not the caller
-- (so an export run with one member's session for another id gets nothing about either). It leaves out staff
-- identities (actor_id, added_by) and the app's internal cost (charge_micros), and returns at most the newest 500
-- sign-in events (action, time, IP address; not the raw payload). If the auth audit table cannot be read, sign-in
-- events are null and the rest is still returned.
--
-- Read-only; nothing is stored or changed.
--
-- Rollback:
--   drop function if exists public.my_records_held(uuid);

create or replace function public.my_records_held(p_user uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_out jsonb;
  v_sign_ins jsonb;
begin
  if v_uid is null or p_user is distinct from v_uid then
    return '{}'::jsonb;
  end if;

  v_out := jsonb_build_object(
    'staff_audit_entries', coalesce((
      select jsonb_agg(jsonb_build_object('action', a.action, 'entity_type', a.entity_type, 'details', a.details, 'created_at', a.created_at) order by a.created_at)
        from public.admin_audit_logs a
       where a.entity_id = v_uid::text), '[]'::jsonb),
    'sandbox_tester', (
      select jsonb_build_object('note', s.note, 'expires_at', s.expires_at, 'created_at', s.created_at)
        from public.sandbox_testers s where s.user_id = v_uid),
    'ai_live_tester', (
      select jsonb_build_object('note', l.note, 'expires_at', l.expires_at, 'created_at', l.created_at)
        from public.ai_live_testers l where l.user_id = v_uid),
    'ai_requests_given_back', coalesce((
      select jsonb_agg(jsonb_build_object('kind', r.kind, 'failure_kind', r.failure_kind, 'created_at', r.created_at) order by r.created_at)
        from public.ai_returned_requests r where r.user_id = v_uid), '[]'::jsonb)
  );

  begin
    select coalesce(jsonb_agg(jsonb_build_object('action', e.action, 'created_at', e.created_at, 'ip_address', e.ip_address) order by e.created_at), '[]'::jsonb)
      into v_sign_ins
      from (
        select x.payload ->> 'action' as action, x.created_at, nullif(x.ip_address, '') as ip_address
          from auth.audit_log_entries x
         where x.payload ->> 'actor_id' = v_uid::text
            or x.payload -> 'traits' ->> 'user_id' = v_uid::text
         order by x.created_at desc
         limit 500
      ) e;
  exception when insufficient_privilege or undefined_table then
    v_sign_ins := null;
  end;

  return v_out || jsonb_build_object('sign_in_events', v_sign_ins);
end;
$$;

revoke all on function public.my_records_held(uuid) from public, anon;
grant execute on function public.my_records_held(uuid) to authenticated;

comment on function public.my_records_held(uuid) is
  'The calling member''s own records held in tables members cannot read (staff audit entries and notes about them, staff test lists, AI requests given back, sign-in history), for the data export. Nothing for any other id; no staff identities or internal costs.';
