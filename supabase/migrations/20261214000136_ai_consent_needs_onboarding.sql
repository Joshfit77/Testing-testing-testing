-- Migration 136: a member turns on AI data sharing only after finishing onboarding, with an age on file.
--
-- Every AI feature refuses a member who hasn't finished setting up their profile (onboarding completed and a birth
-- year), checked by the app next to the AI data consent (src/lib/ai/onboarding-gate.ts). Members hold a column grant
-- to update profiles.ai_data_consent_at (migration 021), and the app's own action checks the profile first, but a
-- request made outside the app could still record consent before onboarding.
--
-- This trigger refuses a member's own write that turns AI data sharing on (ai_data_consent_at from null to a value)
-- unless the row, as written, has onboarding_completed_at and a birth year. It applies only to writes made as the
-- signed-in member (the `authenticated` role, and `anon`, which has no grant); the service role, the demo seed and
-- maintenance scripts are unchanged, as in migration 121. Turning sharing off (to null) is always allowed, and a
-- consent already on is untouched: the check runs only when sharing is turned on.
--
-- Rollback:
--   drop trigger if exists profiles_ai_consent_needs_onboarding on public.profiles;
--   drop function if exists public.ai_consent_needs_onboarding();

create or replace function public.ai_consent_needs_onboarding()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user not in ('authenticated', 'anon')
     or new.ai_data_consent_at is null
     or old.ai_data_consent_at is not null then
    return new;
  end if;
  if new.onboarding_completed_at is null or new.birth_year is null then
    raise exception 'AI data sharing needs a finished profile (onboarding and an age)' using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function public.ai_consent_needs_onboarding() from public, anon, authenticated;

drop trigger if exists profiles_ai_consent_needs_onboarding on public.profiles;
create trigger profiles_ai_consent_needs_onboarding
  before update of ai_data_consent_at on public.profiles
  for each row execute function public.ai_consent_needs_onboarding();

comment on function public.ai_consent_needs_onboarding() is
  'Refuses a member''s own update that turns on profiles.ai_data_consent_at before onboarding is finished with a birth year (migration 136).';
