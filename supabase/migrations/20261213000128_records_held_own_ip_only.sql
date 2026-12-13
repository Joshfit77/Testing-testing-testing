-- Migration 128: the data export's sign-in history shows an IP address only for what the member did themselves.
--
-- my_records_held (migration 126) lists sign-in history events about the member, including events a staff member
-- caused (for example an administrator changing the account). Those events recorded the staff member's IP address,
-- not the member's. This version returns ip_address only when the event's actor is the member, and null otherwise;
-- the action and time are still listed. Everything else is unchanged.
--
-- Read-only; nothing is stored or changed. Safe to run more than once (create or replace).
--
-- Rollback (back to migration 126's version, which listed every event's IP address):
--   re-run the create or replace function block from 20261213000126_member_records_held.sql.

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
        -- The address is the member's own only when they made the request; a staff member's address stays out.
        select x.payload ->> 'action' as action, x.created_at,
               case when x.payload ->> 'actor_id' = v_uid::text then nullif(x.ip_address, '') end as ip_address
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
  'The calling member''s own records held in tables members cannot read (staff audit entries and notes about them, staff test lists, AI requests given back, sign-in history), for the data export. Nothing for any other id; no staff identities, staff IP addresses or internal costs.';
