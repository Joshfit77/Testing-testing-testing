-- Migration 121: a member finishes onboarding only with the sign-up acceptances and an age.
--
-- Sign-up asks the member to accept the Terms, the Privacy Policy and the health & AI notice (recorded in
-- legal_acceptances), and onboarding asks their age (18 or over; stored as profiles.birth_year, which migration 119
-- keeps adult). Both were checked only by the app. Members hold a column grant to update
-- profiles.onboarding_completed_at, so a request made outside the app could mark onboarding complete without either.
--
-- This trigger refuses a member's own write that sets onboarding_completed_at for the first time (from null) unless
-- the member has a record of accepting all three documents (any version) and a birth year. It applies only to writes
-- made as the signed-in member (the `authenticated` role); the service role, the demo seed and maintenance scripts
-- are unchanged. Members who already finished onboarding are untouched: the check runs only on the first completion.
-- The app's own onboarding writes the birth year before, or with, the completion, so it passes.
--
-- Rollback:
--   drop trigger if exists profiles_onboarding_requires_acceptances on public.profiles;
--   drop function if exists public.onboarding_requires_acceptances();

create or replace function public.onboarding_requires_acceptances()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user <> 'authenticated'
     or new.onboarding_completed_at is null
     or old.onboarding_completed_at is not null then
    return new;
  end if;
  -- Runs as the member: legal_acceptances_select_own shows them only their own rows, which is all that is needed.
  if (
    select count(distinct a.document)
    from public.legal_acceptances a
    where a.user_id = new.id and a.document in ('terms', 'privacy', 'risk_acknowledgment')
  ) < 3 then
    raise exception 'Onboarding needs the accepted Terms, Privacy Policy and health and AI notice' using errcode = '23514';
  end if;
  if new.birth_year is null then
    raise exception 'Onboarding needs an age' using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function public.onboarding_requires_acceptances() from public, anon, authenticated;

drop trigger if exists profiles_onboarding_requires_acceptances on public.profiles;
create trigger profiles_onboarding_requires_acceptances
  before update of onboarding_completed_at on public.profiles
  for each row execute function public.onboarding_requires_acceptances();

comment on function public.onboarding_requires_acceptances() is
  'Refuses a member''s first completion of onboarding without the three sign-up acceptances and a birth year (migration 121).';
