-- Migration 132: password change records keep at most 20 rows a day per account.
--
-- The trigger on auth.users records each password change in public.password_change_events (migration 120), whoever
-- made it. A member can change their own password through the auth server as often as they like, and each change added
-- a row, so one account could grow the table without end. Members cannot read or write the table themselves; only the
-- trigger, the app's reset-link marking and the account-deletion hold use it, and both of those read only the account's
-- newest row (when it was made, and whether the app marked it as set from a reset email's link).
--
--   * record_password_change() still adds one row per change, up to 20 a day per account (UTC days, counted from the
--     account's rows made since midnight UTC). A later change the same day updates the account's newest row instead:
--     its time becomes now, the reset-link mark is cleared (via_reset_link false, confirmed_at null), and the new
--     later_changes column counts it. So the newest row always describes the latest change, exactly as a new row would:
--     a change made outside the reset link holds account deletion for 24 hours, and the app's marking of a reset-link
--     change (confirm_password_change_by_reset_link) finds it as before. No change is refused: refusing one would stop a
--     member from setting a new password, including from a reset email's link.
--   * The row count is read on the (user_id, changed_at desc, id desc) index, and the auth server's update of the
--     account row holds that row's lock, so two changes for one account take turns.
--   * password_change_events.later_changes (integer, not null, default 0): how many further changes that day were folded
--     into the row. The app ships no reader of it; it keeps the number of changes visible to staff.
--
-- Nothing existing is changed or removed: rows already recorded stay as they are (today's count includes them), and the
-- new column is 0 on every existing row.
--
-- Rollback (restores migration 120's function; rows and the column can stay):
--   create or replace function public.record_password_change() returns trigger language plpgsql security definer
--     set search_path = '' as $f$ begin insert into public.password_change_events (user_id) values (new.id); return null; end; $f$;
--   revoke all on function public.record_password_change() from public, anon, authenticated;
--   alter table public.password_change_events drop column if exists later_changes;

alter table public.password_change_events add column if not exists later_changes integer not null default 0;

create or replace function public.record_password_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_today integer;
  v_latest bigint;
begin
  select count(*)::integer into v_today
  from public.password_change_events e
  where e.user_id = new.id
    and e.changed_at >= (pg_catalog.date_trunc('day', pg_catalog.now() at time zone 'utc') at time zone 'utc');
  if v_today < 20 then
    insert into public.password_change_events (user_id) values (new.id);
    return null;
  end if;
  -- The day's 20 rows are recorded: the newest row takes this change.
  select e.id into v_latest
  from public.password_change_events e
  where e.user_id = new.id
  order by e.changed_at desc, e.id desc
  limit 1;
  update public.password_change_events e
  set changed_at = pg_catalog.now(), via_reset_link = false, confirmed_at = null, later_changes = e.later_changes + 1
  where e.id = v_latest;
  return null;
end;
$$;
revoke all on function public.record_password_change() from public, anon, authenticated;

comment on column public.password_change_events.later_changes is
  'Further password changes the same day folded into this row once the account had 20 rows that day (migration 132).';
comment on table public.password_change_events is
  'One row per password change, at most 20 a day per account; later changes that day update the newest row and count in later_changes (trigger on auth.users, migrations 120 and 132). via_reset_link is set by the app for changes made from a reset email link. Service role only.';
