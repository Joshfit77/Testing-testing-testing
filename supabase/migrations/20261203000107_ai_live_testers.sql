-- Phase 4: live AI for named testers only, and how long each AI request took.
--
-- Rollback:
--   drop function if exists public.is_ai_live_tester(uuid);
--   drop table if exists public.ai_live_testers;
--   alter table public.ai_usage_events drop column if exists latency_ms, drop column if exists answer_source;
--   delete from public.feature_flags where key = 'ai_coach_public';
--
-- Until the founder opens the AI to members, a request that would go to the real, paid AI provider is allowed only
-- for an account on this list (checked on the server in assertAiAllowed, src/server/services/ai-coach.ts). The
-- `ai_coach_public` flag is strict: missing or unreadable means closed. Turning it on opens live AI to every member
-- whose plan includes it, with every existing limit still in force.
--   - Keyed by the account's user id, never by email.
--   - Written only by administrators (admin Live AI page) or the service role. Members can't read or write it, so
--     nobody can put themselves on it.
--   - Simulated answers (the demo) and local test stand-ins aren't live AI and aren't affected.

create table public.ai_live_testers (
  user_id uuid primary key references auth.users (id) on delete cascade,
  -- Who this is and why (e.g. "Founder", "Isolated test account for the Phase 5 evaluation"). Shown to admins.
  note text not null check (char_length(note) between 1 and 200),
  added_by uuid references auth.users (id) on delete set null,
  -- Optional end of the access. Null: until removed.
  expires_at timestamptz,
  created_at timestamptz not null default now()
);

alter table public.ai_live_testers enable row level security;
-- No policies: only the service role (server code) reads or writes it.
revoke all on public.ai_live_testers from anon, authenticated;

create or replace function public.is_ai_live_tester(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.ai_live_testers t where t.user_id = p_user_id and (t.expires_at is null or t.expires_at > now()));
$$;
revoke execute on function public.is_ai_live_tester(uuid) from anon, authenticated, public;

-- Per request: how long it took (from just before the provider was first called to the recorded answer, every tool
-- round included), and what answered: the real provider ('live'), the demo's scripted stand-in ('simulated') or a
-- local test stand-in ('stand_in'). Null for requests recorded before this migration.
alter table public.ai_usage_events
  add column if not exists latency_ms integer check (latency_ms >= 0),
  add column if not exists answer_source text check (answer_source in ('live', 'simulated', 'stand_in'));

insert into public.feature_flags (key, enabled, description)
values ('ai_coach_public', false, 'Live AI for members. Off: only accounts on the live AI tester list (admin Live AI page) get answers from the real AI provider; everyone else is told the AI Coach is not open yet. Simulated preview answers are not affected.')
on conflict (key) do nothing;
