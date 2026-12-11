-- Biblical AI: a switch that puts the passage planner's time limit back to 15 seconds without a redeploy.
--
-- Rollback:
--   delete from public.feature_flags where key = 'biblical_ai_planner_timeout_rollback';
--
-- The planner (the small request that suggests Bible passages before the answer) now stops after 6 seconds instead
-- of 15 (src/server/services/biblical-ai.ts, PLANNER_TIMEOUT_MS; evidence in
-- docs/phase-5/LIMITS-TIMEOUT-BILLING-2026-12-11.md). If that shorter limit causes trouble in production, an
-- administrator turns this flag on from the admin Feature flags page and the very next question uses 15 seconds
-- again. The flag is read on every request; a missing or unreadable flag keeps the 6-second limit.
-- It changes nothing else: the planner is still switched by BIBLICAL_AI_PASSAGE_PLANNER, and every cost limit stays.

insert into public.feature_flags (key, enabled, description)
values (
  'biblical_ai_planner_timeout_rollback',
  false,
  'Biblical AI: on puts the passage planner''s time limit back to 15 seconds (the old limit). Off: 6 seconds.'
)
on conflict (key) do nothing;
