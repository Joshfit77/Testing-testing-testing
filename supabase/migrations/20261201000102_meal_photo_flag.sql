-- Meal photo behind its own strict feature flag (`meal_photo`, off by default).
--
-- Why: meal photo (a Pro member photographs a meal, an AI estimates what is on the plate, the member corrects and
-- confirms before anything is logged) is kept out of release until the intellectual-property questions around
-- photo-based food logging have been reviewed by counsel (docs/premium-ux/MEAL-PHOTO-IP-REVIEW.md). While the flag is
-- off its entry points are hidden, its screen is "not found", and the analysis route and the save action refuse.
-- The private preview turns it on in its own test database only (scripts/preview/lib.sh).
--
-- Nothing else changes: no table, column, policy or function. The Pro gate, the two consents, the AI kill switch
-- (`ai_coach`), the monthly allowance and the 20-a-day photo cap all still apply when the flag is on. Reading a
-- food LABEL from a photo (/nutrition/label) is a different feature and is not behind this flag.
--
-- The flags table is readable by everyone and writable only by an administrator (policies from migration 001), so
-- no new policy is needed.
--
-- Rollback (restores the behaviour before this migration: a missing strict flag means off, so also remove the
-- checks in src/server/meal-photo.ts if the feature should be on without a flag):
--   delete from public.feature_flags where key = 'meal_photo';

insert into public.feature_flags (key, enabled, description)
values ('meal_photo', false, 'Meal photo: estimate a meal from a photo for the member to correct and confirm (Pro). Off until the intellectual-property review is complete (docs/premium-ux/MEAL-PHOTO-IP-REVIEW.md).')
on conflict (key) do nothing;
