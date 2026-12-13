-- Migration 119: a member's birth year must make them 18 or older.
--
-- The app is for adults. Sign-up, onboarding and the training preferences forms already refuse an age under 18, but
-- members hold a column grant to update profiles.birth_year directly, and the only database check was 1900-2100. This
-- trigger refuses a NEW birth year that makes the member under 18 (this year minus the birth year, in UTC, as the app
-- counts it), whoever writes it.
--
-- Existing rows are untouched: the trigger runs only when birth_year is inserted or changed to a different value, so an
-- account that already holds an under-18 year keeps it through every other change to the row (and the coach treats
-- that account as under 18). A null birth year (unknown age) stays allowed.
--
-- Rollback:
--   drop trigger if exists profiles_birth_year_adult on public.profiles;
--   drop function if exists public.refuse_under_18_birth_year();

create or replace function public.refuse_under_18_birth_year()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.birth_year is not null
     and (tg_op = 'INSERT' or old.birth_year is distinct from new.birth_year)
     and new.birth_year > extract(year from (now() at time zone 'utc'))::integer - 18 then
    raise exception 'A birth year must make the member 18 or older' using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function public.refuse_under_18_birth_year() from public, anon, authenticated;

drop trigger if exists profiles_birth_year_adult on public.profiles;
create trigger profiles_birth_year_adult
  before insert or update of birth_year on public.profiles
  for each row execute function public.refuse_under_18_birth_year();

comment on function public.refuse_under_18_birth_year() is
  'Refuses a new profiles.birth_year that makes the member under 18 (migration 119). Existing values are left as they are.';
