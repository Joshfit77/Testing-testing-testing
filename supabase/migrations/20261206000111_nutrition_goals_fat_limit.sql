-- Migration 111: a saved fat target can be as large as the app's own calorie budget needs (Phase 5, QC-3).
--
-- The calorie budget reaches up to 8,000 kcal (nutrition_goals.calories). On the keto, carnivore and low-carb diet
-- styles fat fills what protein and the style's fixed carbs leave, so at high budgets it needs more than the 400 g this
-- table allowed: 436 g for a 150 kg athlete gaining 0.5 kg a week on keto (4,980 kcal), and up to 662 g for the
-- heaviest members the sign-up form accepts. The app cut fat to 400 g to make the row fit, and the saved targets added
-- up to less than their calories (up to 2,360 kcal less). 900 g lets fat carry the whole of the largest calorie target
-- (8,000 ÷ 9 = 889 g), the same limit as MACRO_TARGET_MAX in src/lib/domain/diets.ts, the targets form and the coach.
--
-- Widening a check never invalidates a saved row, and nothing else reads the old limit.
--
-- Roll back (only once no saved row is above 400 g):
--   alter table public.nutrition_goals drop constraint nutrition_goals_fat_g_check;
--   alter table public.nutrition_goals add constraint nutrition_goals_fat_g_check check (fat_g between 0 and 400);

alter table public.nutrition_goals drop constraint if exists nutrition_goals_fat_g_check;
alter table public.nutrition_goals add constraint nutrition_goals_fat_g_check check (fat_g between 0 and 900);
