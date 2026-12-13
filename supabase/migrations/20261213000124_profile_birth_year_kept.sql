-- Migration 124: a member can't clear a birth year once one is stored.
--
-- Onboarding needs an age (migration 121) and a new birth year must make the member 18 or older (migration 119), but
-- members hold a column grant to update profiles.birth_year and could set it back to null afterwards. The coach's rules
-- for under-18s read an unknown age as an adult, so clearing it would side-step them. This trigger refuses a member's
-- own write that changes a stored birth year to null. Gating on onboarding_completed_at alone would not be enough:
-- members can write that column too.
--
-- Existing rows are untouched: a profile that never had a birth year keeps working (every other change, and adding a
-- birth year, is accepted), and the server (service role) can still clear one.
--
-- Rollback:
--   drop trigger if exists profiles_birth_year_kept on public.profiles;
--   drop function if exists public.refuse_member_clearing_birth_year();

create or replace function public.refuse_member_clearing_birth_year()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user in ('authenticated', 'anon')
     and old.birth_year is not null
     and new.birth_year is null then
    raise exception 'A stored birth year can be changed but not removed' using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function public.refuse_member_clearing_birth_year() from public, anon, authenticated;

drop trigger if exists profiles_birth_year_kept on public.profiles;
create trigger profiles_birth_year_kept
  before update of birth_year on public.profiles
  for each row execute function public.refuse_member_clearing_birth_year();

comment on function public.refuse_member_clearing_birth_year() is
  'Refuses a member''s own update that clears a stored profiles.birth_year (migration 124). The service role may still clear it.';
