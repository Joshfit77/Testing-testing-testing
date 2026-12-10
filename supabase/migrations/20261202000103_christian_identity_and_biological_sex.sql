-- Phase 2 (founder decisions, 2 December 2026).
--
-- 1. Narrow Gate Fitness is a Christian app for every member. The "faith-inspired coaching and reminders" switch
--    (profiles.faith_enabled, off by default) is retired: the app no longer reads it, members can no longer change
--    it, and every account holds true. Members keep full control of their notifications (which reminders, when, how
--    often and in which wording); that lives in the reminder settings, not in this column.
--
--    An account that had it off was not sharing prayer-journal entries with the AI Coach. So that switching it on
--    cannot start that sharing, such an account's journal-sharing permission is withdrawn here (it can be given again
--    in Profile). Nothing else about any account's permissions changes.
--
--    The previous value of each account is not kept: the setting no longer exists, and a table of who had it off
--    would be personal data kept for no purpose. To undo this with the old values, restore them from the backup
--    taken before the migration (docs/phase-2/DATABASE.md).
--
-- 2. Biological sex is Male or Female for every new answer. Accounts that answered "prefer not to say" (stored as
--    'unspecified') or never answered keep exactly what they have: nothing is assigned for them, and the app asks
--    them where a calculation depends on it. The database refuses a new 'unspecified' so the rule does not depend on
--    the app alone.
--
-- 3. The unused 'faith_section' feature flag is removed: nothing read it, and it described Faith as optional.
--
-- Rollback (docs/phase-2/DATABASE.md):
--   drop trigger if exists profiles_sex_no_new_unspecified on public.profiles;
--   drop function if exists public.refuse_new_unspecified_sex();
--   grant update (faith_enabled) on public.profiles to authenticated;
--   alter table public.profiles alter column faith_enabled set default false;
--   -- and, only if the old per-account values are wanted back, restore profiles.faith_enabled from the backup.

-- ---------------------------------------------------------------------------------------------------- 1. identity
alter table public.profiles alter column faith_enabled set default true;
-- An account that had the setting off was not sharing prayer-journal entries with the AI Coach, whatever its journal
-- permission said (the app required the setting as well). Switching the setting on for it must not start that
-- sharing. So its journal permission is withdrawn first: the consent trigger (migration 089) then clears the "share
-- with the AI Coach" mark on its entries, and the member can give the permission again in Profile. Accounts that had
-- the setting on are not touched.
update public.profiles set journal_ai_consent_at = null where faith_enabled is distinct from true and journal_ai_consent_at is not null;
-- false -> true only: the consent trigger acts on true -> false, so this changes no permission.
update public.profiles set faith_enabled = true where faith_enabled is distinct from true;
revoke update (faith_enabled) on public.profiles from authenticated;
comment on column public.profiles.faith_enabled is
  'Retired in Phase 2 (migration 103): always true, not writable by members, read by nothing in the app. Kept because the journal-sharing policy (migration 089) still names it.';

-- ----------------------------------------------------------------------------------------------- 2. biological sex
create or replace function public.refuse_new_unspecified_sex()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  -- An existing 'unspecified' may stay through any other change to the row; it may not be newly written.
  if new.sex = 'unspecified' then
    if tg_op = 'INSERT' then
      raise exception 'Biological sex is Male or Female' using errcode = '23514';
    end if;
    if old.sex is distinct from new.sex then
      raise exception 'Biological sex is Male or Female' using errcode = '23514';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public.refuse_new_unspecified_sex() from public, anon, authenticated;

drop trigger if exists profiles_sex_no_new_unspecified on public.profiles;
create trigger profiles_sex_no_new_unspecified
  before insert or update of sex on public.profiles
  for each row execute function public.refuse_new_unspecified_sex();

comment on column public.profiles.sex is
  'Biological sex: male or female for every answer since Phase 2 (migration 103). ''unspecified'' and null remain only on accounts that had them before; they are never assigned a value.';

-- --------------------------------------------------------------------------------------------- 3. unused flag
delete from public.feature_flags where key = 'faith_section';
