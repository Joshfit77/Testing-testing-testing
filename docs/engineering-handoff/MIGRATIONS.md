# Database migration inventory

107 migrations in `supabase/migrations/`, applied in file-name order. The description is the first comment line of each file. Generated from the files; re-generate after adding a migration.

- A fresh database is built with `npx supabase db reset` (local only) and checked by the integration tests and `scripts/verify-*` where present.
- Production has not been created yet. Apply migrations to staging first and keep a backup before applying them anywhere with real data.
- Never edit a migration that has been applied to a shared database; add a new one.
- `20261212000118_scheduled_jobs` moves scheduled jobs to the database scheduler (pg_cron); it needs the extension enabled on the hosted project.

| # | Migration | Description |
|---|---|---|
| 1 | `20261016000001_core_schema` | Narrow Gate Fitness — core schema |
| 2 | `20261016000002_rls_policies` | Narrow Gate Fitness — Row Level Security |
| 3 | `20261016000003_storage` | Storage buckets |
| 4 | `20261017000001_custom_programs` | Custom program builder (/train/build): users can save private programs with source = 'custom'. |
| 5 | `20261017000002_progress_photos` | Progress photos (private) |
| 6 | `20261017000003_challenges` | Narrow Gate Fitness — faith & fitness challenges ("40 Days Through the Narrow Gate"). |
| 7 | `20261017000004_food_barcode` | Barcode scanning: products looked up on Open Food Facts are cached per user in public.foods |
| 8 | `20261017000005_sex_and_diet_type` | Onboarding now asks for sex (used only for calorie estimates) and a diet style. |
| 9 | `20261017000006_supplements_and_steps` | Narrow Gate Fitness — supplement stack, supplement check-offs and daily steps. |
| 10 | `20261017000007_onboarding_plan` | Onboarding now builds a calorie budget (MyFitnessPal / MyNetDiary style) alongside the starter program: |
| 11 | `20261019000008_food_amounts` | MyFitnessPal-style amounts for logged food: the exact weight eaten, the unit and quantity picked |
| 12 | `20261020000009_ui_prefs` | Display and Faith preferences shown in Profile & Settings (SPEC §1, §12). |
| 13 | `20261020000010_activities` | Narrow Gate Fitness — runs and walks ("activities"). |
| 14 | `20261020000011_food_favorites` | Food favorites (SPEC §8 "Favorites and recent foods"). |
| 15 | `20261021000012_recipes_planner_grocery` | Narrow Gate Fitness — Stage 2A nutrition: recipes, meal planner, grocery list and day marks (SPEC §8). |
| 16 | `20261021000013_training_templates` | Narrow Gate Fitness — Stage 2B training (SPEC §5, §6). |
| 17 | `20261021000020_faith_calendar` | Narrow Gate Fitness — Stage 2C: prayer journal, daily practices, faith reminders, secondary goal and |
| 18 | `20261022000021_memberships_stage1` | Narrow Gate Fitness — AI model routing (memberships stage 1). |
| 19 | `20261022000022_legacy_plan_terms` | Narrow Gate Fitness — keep existing subscribers' AI allowance through the October 2026 plan change. |
| 20 | `20261022000023_store_subscriptions` | Narrow Gate Fitness — App Store / Google Play subscriptions through RevenueCat (stage 2). |
| 21 | `20261023000024_plan_enforcement` | Narrow Gate Fitness — enforce paid features in the database as well as in the server actions. |
| 22 | `20261023000025_ai_usage_reservation` | Narrow Gate Fitness — make the AI coach's limits exact and impossible to sidestep. |
| 23 | `20261024000026_coach_memory` | Narrow Gate Fitness — long-term AI coaching memory (Pro). |
| 24 | `20261024000027_adaptive_training` | Narrow Gate Fitness — adaptive training and recovery (Pro). |
| 25 | `20261024000028_ai_meal_plans` | Narrow Gate Fitness — personalized AI meal plans (Pro), and the AI usage kinds for the later AI food feature |
| 26 | `20261024000029_gps_running` | Narrow Gate Fitness — live GPS runs and walks, running goals (basic tracking is free). |
| 27 | `20261024000030_strength_ranks` | Strength ranks on the muscle map (Plus and Pro) compare each lift with a men's or a women's table. The member  |
| 28 | `20261024000031_body_scans` | Body Scan (Pro): guided front, side and optional rear photos with optional measurements, kept apart from the |
| 29 | `20261024000032_food_photos` | AI food-photo recognition (Pro). A meal photo is sent to the AI provider only after the member's separate, |
| 30 | `20261024000033_food_quality` | Food Quality Scanner. Product data is read from Open Food Facts when a product is opened and is never copied i |
| 31 | `20261024000034_sleep` | Sleep & Recovery, Stage B1: nights and naps a member logs by hand or with the in-app timer, and (Stage B4) rec |
| 32 | `20261024000035_sleep_checkins` | Sleep & Recovery, Stage B5: brief, optional morning and daily check-ins. One row per member and day; every fie |
| 33 | `20261024000036_sleep_imports` | Sleep & Recovery, Stage B4: a record of each health-platform import (Apple Health / Health Connect), so a memb |
| 34 | `20261024000037_sleep_schedule` | Sleep & Recovery, Stages C1–C3: the wake time a member chooses to keep (the windows hang off it; null means  |
| 35 | `20261024000038_sleep_alarm` | Sleep & Recovery, Stage D2: the member's alarm settings (wake time, window, fixed or smart, sound, days, snooz |
| 36 | `20261024000039_sleep_hardening` | Sleep & Recovery hardening after review: bounds on the profile's sleep JSON and tip list, a per-session cap on |
| 37 | `20261024000040_review_hardening` | Hardening after the launch-readiness review: an idempotency key for food logging, bounds on two unbounded |
| 38 | `20261024000041_sleep_vitals` | Sleep & Recovery: wearable-recorded detail on imported sessions. The recording device's name, and the overnigh |
| 39 | `20261025000042_plan_of_private` | plan_of(uuid) takes any user id and runs as its definer, and it was callable by every signed-in member through |
| 40 | `20261025000043_deleted_activities_no_route` | Runs and walks deleted before 2026-10-25 kept their GPS route, splits and signal summary in the soft-deleted r |
| 41 | `20261026000044_free_pro_memberships` | Narrow Gate Fitness — Free and Pro All Access (owner decision of 2026-10-26). |
| 42 | `20261026000045_legal_acceptances` | Narrow Gate Fitness — evidence of what each member agreed to, and when. |
| 43 | `20261101000046_billing_integrity` | Narrow Gate Fitness — billing integrity under concurrency, retries and out-of-order delivery; shared rate li |
| 44 | `20261101000047_program_builder_enforcement` | Narrow Gate Fitness — close the remaining ways to get the paid program builder through the database API, and |
| 45 | `20261102000048_low_findings_hardening` | Narrow Gate Fitness — the remaining Low findings of the 2026-11-01 security review |
| 46 | `20261102000049_ai_reply_length` | Narrow Gate Fitness — AI coach replies are saved whole (AI audit 2026-11-01, D3). |
| 47 | `20261102000050_coach_feedback` | Narrow Gate Fitness — optional feedback on AI coach replies, for the TestFlight beta. |
| 48 | `20261103000051_activation_events` | First-workout activation, measured on the server (launch-critical item 1). |
| 49 | `20261103000052_sandbox_testers` | Sandbox tester allow-list (launch-critical item 4). |
| 50 | `20261103000053_faith_discipleship` | Narrow Gate Fitness — Faith & Discipleship: Bible reader data, reading journeys with the daily Bible-and-pra |
| 51 | `20261103000054_bible_display_prefs` | Bible reader display preferences (Faith is free: no plan check anywhere). |
| 52 | `20261103000055_notifications` | -------------------------------------------------------------------------------------------------------------- |
| 53 | `20261103000056_activation_report_exclusions` | -------------------------------------------------------------------------------------------------------------- |
| 54 | `20261106000057_layout_prefs` | Dashboard layout preferences: which Home modules a member hides or reorders, and which Faith sections they hid |
| 55 | `20261112000058_water_entries_client_id` | ROLLBACK (run in this order; loses no pre-existing data — every row written before this migration has |
| 56 | `20261112000059_foods_basis` | ROLLBACK (loses no pre-existing data — every row written before this migration has basis null, and the colum |
| 57 | `20261112000060_workout_finish_claim` | ROLLBACK (loses no workout data; only the in-flight claim markers go): |
| 58 | `20261112000061_faith_journey_timezone` | ROLLBACK (no reading history is lost; the journeys go back to following the profile's time zone): |
| 59 | `20261112000062_workout_drop_sets` | ROLLBACK (drops only the drop-set marker; every set, its reps and weight stay): |
| 60 | `20261113000063_weekly_reports` | ROLLBACK (removes the weekly reports and nothing else; workouts, food, runs, sleep and weight are untouched): |
| 61 | `20261113000064_habit_programs` | ROLLBACK (removes habit-program enrollments and check-ins only; workouts, food, journal and Bible data untouch |
| 62 | `20261113000065_program_enrollment_grandfather` | ROLLBACK (restores the earlier rule: published program at the member's tier, own program, or admin): |
| 63 | `20261113000066_ai_cost_controls` | ROLLBACK (restores request-count metering only; member data, conversations and usage history are untouched): |
| 64 | `20261113000067_accountability_partners` | ROLLBACK (removes accountability partners only; workouts, programs, food, sleep, journal and every other table |
| 65 | `20261113000068_ai_allowance_rules` | ROLLBACK (member data and usage history are untouched): |
| 66 | `20261113000069_memory_sealing_and_coach_style` | ROLLBACK (no member data is lost; sealed memories stay readable only with MEMORY_ENCRYPTION_KEY): |
| 67 | `20261114000070_program_library_cleanup` | Program library clean-up (docs/programs/PROGRAM_LIBRARY_AUDIT.md), 2026-11-14. |
| 68 | `20261115000075_activation_second_workout_day30` | -------------------------------------------------------------------------------------------------------------- |
| 69 | `20261116000079_health_ai_share_consent` | ROLLBACK: |
| 70 | `20261117000080_journal_ai_share_consent` | ROLLBACK: |
| 71 | `20261119000081_ai_daily_budget_and_cost_tracking` | ROLLBACK (member data, conversations and usage history are untouched; roll back the app code first, it calls t |
| 72 | `20261120000082_retire_exercises` | ROLLBACK: |
| 73 | `20261120000083_admins_cannot_read_private_programs` | Admins manage the shared program library (programs with no owner). They no longer read, or link their own rows |
| 74 | `20261121000084_workout_draft_revision` | The revision of a workout's in-progress copy on the account (findings F-29 and F-30, security assessment 2026- |
| 75 | `20261121000085_admin_requires_mfa` | Administrators act only from a session verified with a second factor (finding F-8, security assessment 2026-11 |
| 76 | `20261124000086_progress_photo_quota` | Progress photos: a per-member upload limit, enforced by the database itself (a direct API call can't skip it). |
| 77 | `20261124000087_discipline_checkins_user_index` | Faith discipline check-ins are read by member (src/server/services/faith.ts: user_id and a date range; |
| 78 | `20261125000088_body_scan_photo_quota` | Body Scan photos: a per-member upload limit on the private "body-scans" bucket, enforced by the database itsel |
| 79 | `20261126000089_consent_enforcement_and_fk_indexes` | Consents enforced by the database itself, and indexes for foreign keys that deletions follow. |
| 80 | `20261126000090_security_review_hardening` | Independent security review, 2026-11-25 (findings N-1, N-2, N-4, N-5). All small, all reversible. |
| 81 | `20261126000091_friends_foundation` | ROLLBACK (removes Friends only; accounts, workouts, accountability partners and every other table untouched): |
| 82 | `20261126000092_friends_hardening` | ROLLBACK (restores migration 091's versions; no member data is lost except administrators' notes, of which non |
| 83 | `20261126000093_friends_privacy_defaults_and_search_path` | ROLLBACK (restores the state after migration 092; no member data is touched in either direction): |
| 84 | `20261126000094_rls_policy_initplans` | Row-level-security policies evaluate their permission helpers once per statement, not once per row. |
| 85 | `20261126000095_billing_reconcile_indexes` | Indexes for the billing repairs added in the production consolidation (O-09, O-10). |
| 86 | `20261127000096_billing_reconcile_volume` | Billing at volume: reconciliation state, the store rotation chosen in SQL, and concurrent restores (production |
| 87 | `20261127000097_storage_upload_reservations` | Photo upload limits that hold under simultaneous uploads without storage triggers, and no more overwriting. |
| 88 | `20261127000098_store_snapshot_lock_order` | Store billing: no deadlock when two accounts restore one purchase at once, and a rotation failing members can' |
| 89 | `20261127000099_strict_photo_byte_limit` | Photo byte limits enforced exactly: stored bytes plus the new file may not pass the limit. |
| 90 | `20261128000100_biblical_ai` | Narrow Gate Biblical AI (behind the strict feature flag `biblical_ai`, off by default). |
| 91 | `20261201000102_meal_photo_flag` | Meal photo behind its own strict feature flag (`meal_photo`, off by default). |
| 92 | `20261202000103_christian_identity_and_biological_sex` | Phase 2 (founder decisions, 2 December 2026). |
| 93 | `20261202000104_onboarding_drafts` | Phase 2: an unfinished first-time questionnaire is kept on the account, so a member who closes the app, change |
| 94 | `20261202000105_member_awards` | Phase 2 (founder decision C): awards that were legitimately earned are permanent. |
| 95 | `20261202000106_exercise_media_metadata` | Phase 3: what the exercise media table needs so professionally filmed videos can replace or supplement the 2D |
| 96 | `20261203000107_ai_live_testers` | Phase 4: live AI for named testers only, and how long each AI request took. |
| 97 | `20261204000108_ai_returned_requests_limits` | Migration 108: billed requests given back to the member still count toward the per-minute and photo limits. |
| 98 | `20261204000109_ai_request_claims` | Migration 109: one request id, one charge (Phase 5 limits audit, G2(b) and G2(c)). |
| 99 | `20261204000110_ai_budget_member_counts` | Migration 110: how many members the app-wide AI budget has to cover this month (Phase 5, scalable app-wide bud |
| 100 | `20261206000111_nutrition_goals_fat_limit` | Migration 111: a saved fat target can be as large as the app's own calorie budget needs (Phase 5, QC-3). |
| 101 | `20261209000112_ai_budget_admin_controls` | Migration 112: the app-wide AI budget's administrative controls, paid-only member counts and the emergency sto |
| 102 | `20261211000113_biblical_ai_planner_timeout_rollback` | Biblical AI: a switch that puts the passage planner's time limit back to 15 seconds without a redeploy. |
| 103 | `20261211000114_ai_failed_request_protection` | Migration 114: failed AI requests: system failures never cost a member, outages never count, abuse is bounded. |
| 104 | `20261212000115_ai_failure_pause_lift` | Migration 115: failed AI requests: an administrator can lift one member's pause; the automatic incident signal |
| 105 | `20261212000116_readiness_check` | Migration 116: readiness_check() for the database-aware readiness route GET /api/health/ready (E-09a). |
| 106 | `20261212000117_defence_in_depth_grants` | Migration 117: defence-in-depth privileges for visitors (DD-S16, DD-S17, SEC-14). |
| 107 | `20261212000118_scheduled_jobs` | Migration 118: scheduled jobs (E-06). |
