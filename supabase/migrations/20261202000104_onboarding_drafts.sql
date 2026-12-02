-- Phase 2: an unfinished first-time questionnaire is kept on the account, so a member who closes the app, changes
-- device or loses their session picks it up where they left it. Until now the answers lived only in the browser tab
-- (session storage) and were lost when it closed.
--
-- One row per member, written at each step and deleted when the plan is built. It holds what the form holds
-- (src/lib/domain/onboarding.ts: onboardingDraftSchema), validated by the server action before it is written and
-- capped in size here. `completing_at` is the lock that makes "Build my plan" run once: a second tap or a second tab
-- finds it set and waits instead of building a second program.
--
-- Rollback: drop table public.onboarding_drafts;  (the questionnaire falls back to the browser tab's copy)

create table if not exists public.onboarding_drafts (
  user_id uuid primary key references auth.users(id) on delete cascade,
  answers jsonb not null default '{}'::jsonb,
  completing_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint onboarding_drafts_answers_object check (jsonb_typeof(answers) = 'object'),
  constraint onboarding_drafts_answers_size check (pg_column_size(answers) <= 4096)
);
comment on table public.onboarding_drafts is
  'An unfinished first-time questionnaire (Phase 2, migration 104): one row per member, deleted when the plan is built. Private to the member.';

create trigger onboarding_drafts_updated_at before update on public.onboarding_drafts
  for each row execute function public.set_updated_at();

alter table public.onboarding_drafts enable row level security;

create policy onboarding_drafts_select_own on public.onboarding_drafts
  for select to authenticated using (user_id = (select auth.uid()));
create policy onboarding_drafts_insert_own on public.onboarding_drafts
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy onboarding_drafts_update_own on public.onboarding_drafts
  for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy onboarding_drafts_delete_own on public.onboarding_drafts
  for delete to authenticated using (user_id = (select auth.uid()));

revoke all on public.onboarding_drafts from public, anon;
grant select, insert, update, delete on public.onboarding_drafts to authenticated;
