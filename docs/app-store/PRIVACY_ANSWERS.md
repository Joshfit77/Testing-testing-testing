# App Store privacy answers ("nutrition label") (DRAFT)

**Status: draft for E-21a, derived from the code on 11 December 2026. Not legal advice and not approved.** Counsel and
the founder decide the final answers (E-21b); the founder enters them in App Store Connect → App Privacy. Items marked
**COUNSEL** are judgment calls the code cannot settle.

Scope: the iOS app **at launch with AI off** (the AI Coach, Biblical AI, Meal photo, Friends & Challenges and
accountability partners switched off on the server; see `REVIEW_NOTES.md`, section 4). Section 4 lists what changes
when any of them is switched on.

Sources: `docs/legal-remediation/PRIVACY_DATA_FLOW_AUDIT.md` (what can reach the AI provider),
`docs/legal-audit-2026-11-16/06_PRIVACY_DATA_FLOW_MAP.md` (full map), the privacy manifest
`ios/App/App/PrivacyInfo.xcprivacy`, the Privacy Policy draft `src/app/legal/privacy/page.tsx`, and the migrations and
code named in each row.

## 1. Headline answers

| Question | Draft answer | Evidence |
|---|---|---|
| Do you or your third-party partners collect data from this app? | **Yes** | Accounts, logs and photos are stored on the database and storage provider (Supabase) |
| Is any data used to track users (linked with other companies' data for advertising, or shared with data brokers)? | **No** | No advertising or analytics SDK in `package.json`; `NSPrivacyTracking` is false and `NSPrivacyTrackingDomains` is empty in `PrivacyInfo.xcprivacy`; the Privacy Policy draft says no data is sold or shared for advertising |
| Is any data used for third-party advertising or the developer's own advertising or marketing? | **No** | The app sends no marketing email (only sign-in and password emails: `src/server/actions/auth.ts`); no ad SDK |
| Linked to the user's identity? | **Yes** for everything stored with the account (every row is keyed by the account id) | Row-level security on `user_id` throughout `supabase/migrations/` |

Apple treats data handled by a service provider on your behalf (database host, payment processors) as collected by
you, so it is declared even though the provider, not the developer, holds it. **COUNSEL** to confirm this reading for
each processor listed in the Privacy Policy draft.

## 2. Data type by data type

Legend: **Collected** = leaves the device and is kept longer than needed to answer one request. **Linked** = tied to
the account. **Tracking** is No everywhere (section 1). Purposes use Apple's names: App Functionality (AF),
Analytics (AN), Product Personalization (PP), Other (OT).

### Contact info

| Data type | Collected | Linked | Purposes | What and where (evidence) | Notes |
|---|---|---|---|---|---|
| Name | Yes | Yes | AF | Display name, optional, 60 characters (`profiles.display_name`, `supabase/migrations/20261016000001_core_schema.sql`) | A display name may not be a real name; declaring it is the safe answer. Matches `PrivacyInfo.xcprivacy` |
| Email address | Yes | Yes | AF | Sign-in, confirmation and password reset (Supabase Auth; `src/server/actions/auth.ts`) | Matches the manifest |
| Phone number | No | | | No phone field in the app | |
| Physical address | No | | | | |
| Other contact info | No | | | | |

### Health and fitness

| Data type | Collected | Linked | Purposes | What and where (evidence) | Notes |
|---|---|---|---|---|---|
| Health | Yes | Yes | AF | Apple Health import (read only, only if the member connects it): steps, sleep sessions and stages, overnight heart rate, heart-rate variability, respiratory rate (`Info.plist` `NSHealthShareUsageDescription`; migrations `20261024000036_sleep_imports.sql`, `20261024000041_sleep_vitals.sql`, `20261017000006_supplements_and_steps.sql`). Optional wellness notes and recovery check-ins after explicit consent (`recovery_checkins`, `wellness_consent_at`). Bodyweight and body measurements (`weight_entries`, `measurement_entries`). Sex, birth year and height in the profile (`profiles`) | **COUNSEL:** whether weight, measurements, sex, age and height belong under Health, Fitness or "Other Data"; declaring them under Health is the conservative choice. HealthKit data must never be used for advertising (it is not) |
| Fitness | Yes | Yes | AF | Workouts, sets and personal records (`workout_sessions`, `workout_sets`, `personal_records`), programs, food diary and water (`meals`, `meal_items`, `water_entries`), runs and walks (`20261024000029_gps_running.sql`), typed-in steps, sleep logged by hand (`20261024000034_sleep.sql`) | **COUNSEL:** whether the food diary is "Fitness" or "Health"; Apple has no separate nutrition type. Product Personalization (PP) may also apply: the starter plan, calorie and macro targets are computed from these answers. Apple's definition of PP is about tailoring what the user sees; listing it is harmless if in doubt |

### Financial info

| Data type | Collected | Linked | Purposes | What and where (evidence) | Notes |
|---|---|---|---|---|---|
| Payment info | No | | | In the iOS app every purchase goes through Apple; the app never sees card details. Web purchases are on Stripe's hosted checkout, outside the iOS app (`docs/MOBILE_BILLING.md`) | **COUNSEL:** confirm "No" given web checkout is hidden and refused inside the native app (`APP_STORE_COMPLIANCE_CHECKLIST.md`, A11/A13) |
| Credit info | No | | | | |
| Other financial info | No | | | | |

### Location

| Data type | Collected | Linked | Purposes | What and where (evidence) | Notes |
|---|---|---|---|---|---|
| Precise location | Yes | Yes | AF | GPS route of a run or walk the member records (Pro), saved to the account; read only during a recording (`Info.plist` location strings; `20261024000029_gps_running.sql`; `RunJournalPlugin.swift` keeps an unsaved recording on the phone) | Matches the manifest. Deleting a run deletes its route (`20261025000043_deleted_activities_no_route.sql`) |
| Coarse location | No | | | The app stores a time zone, not a location. IP addresses are not stored: rate limits keep only a keyed hash (`hashKey` in `src/server/rate-limit.ts`) | **COUNSEL:** the hosting provider, Supabase Auth and Cloudflare Turnstile see IP addresses in their own logs; confirm none of that needs declaring as coarse location. Map tiles for the run map are fetched from OpenFreeMap (`src/lib/domain/map-style.ts`), which receives the device's IP address and the map area being viewed; confirm whether that is "collection by a third-party partner" |

### Sensitive info

| Data type | Collected | Linked | Purposes | What and where (evidence) | Notes |
|---|---|---|---|---|---|
| Sensitive info (Apple lists religious or philosophical beliefs, among others) | **Proposed: Yes** | Yes | AF | Prayer journal entries (`faith_journal_entries`), Bible reading history, highlights and notes, faith practices and reading plans (`20261103000053_faith_discipleship.sql`) reveal the member's religious practice | **COUNSEL (important):** a Christian app's faith records can reveal religious belief. Declaring Sensitive Info is the conservative answer; the alternative is to declare them only as Other User Content. Decide together with the Privacy Policy's treatment of special-category data |

### Contacts

| Data type | Collected | Notes |
|---|---|---|
| Contacts | No | The app never reads the address book. Friends (off) uses usernames, not contacts |

### User content

| Data type | Collected | Linked | Purposes | What and where (evidence) | Notes |
|---|---|---|---|---|---|
| Emails or text messages | No | | | No messaging between members at launch (Friends off) | |
| Photos or videos | Yes | Yes | AF | Progress photos (`20261017000002_progress_photos.sql`) and Body Scan photos (`20261024000031_body_scans.sql`, Pro, with consent) in private storage; optional avatar (`profiles.avatar_path`) | Meal photos are not stored and Meal photo is off. No AI analyses progress or Body Scan photos (`PRIVACY_DATA_FLOW_AUDIT.md`). Matches the manifest |
| Audio data | No | | | | |
| Gameplay content | No | | | | |
| Customer support | No | | | There is no in-app support form; support is by email outside the app | Revisit if an in-app form or the coach-feedback feature (flag `coach_feedback`, off) is switched on |
| Other user content | Yes | Yes | AF | Prayer journal text, Bible notes, workout notes, custom programs and templates, recipes and meal plans, goals | Matches the manifest (whose comment also mentions AI coach messages; with AI off none are created) |

### Browsing and search history

| Data type | Collected | Notes |
|---|---|---|
| Browsing history | No | The app shows only its own site; it records no browsing outside it |
| Search history | **Proposed: No** | Food searches and barcodes are sent to Open Food Facts and USDA FoodData Central to look a food up (`src/app/legal/privacy/page.tsx`), and no search history table exists. **COUNSEL:** whether sending the query to those services is "collection by a third-party partner"; foods the member logs are stored, but as fitness data, not as search history |

### Identifiers

| Data type | Collected | Linked | Purposes | What and where (evidence) | Notes |
|---|---|---|---|---|---|
| User ID | Yes | Yes | AF | The account id; it is also the member's RevenueCat app user id (`docs/MOBILE_BILLING.md`, "How it works" 4) | Matches the manifest |
| Device ID | **Proposed: Yes** (conservative) | Yes | AF | **First-party per-install id:** the native app creates a random id once per installation and keeps it on the phone (`deviceKey()` in `src/lib/native-notifications.ts`, not a hardware or advertising id), and sends it with each reminder sync (`src/lib/native-notifications.ts`, sync call). The server stores it as `notification_devices.device_key` together with `user_id`, platform, time zone and notification permission (`supabase/migrations/20261103000055_notifications.sql`; read and written in `src/server/actions/notifications.ts`), so the member's phones can be told apart for reminders. A per-install id like this is commonly treated like the vendor identifier (IDFV), so the conservative draft answer is Yes / Linked / App Functionality; **COUNSEL** confirms. **Third parties:** the app itself reads no advertising identifier. The RevenueCat SDK (`@revenuecat/purchases-capacitor` 13.7.3) may collect device identifiers for purchase attribution | **VERIFY** against RevenueCat's current published App Store privacy guidance and the privacy manifest shipped inside its SDK, then answer. Cloudflare Turnstile (bot check on sign-in forms, `src/components/auth/captcha-field.tsx`) reads browser signals: **COUNSEL** whether that is a device identifier for this purpose (it would be App Functionality, security) |

### Purchases

| Data type | Collected | Linked | Purposes | What and where (evidence) | Notes |
|---|---|---|---|---|---|
| Purchase history | Yes | Yes | AF | Subscription state per product from RevenueCat and Stripe (`20261022000023_store_subscriptions.sql`, `subscriptions`, `user_entitlements`) | Matches the manifest. **VERIFY** whether RevenueCat's own guidance also asks for Analytics as a purpose |

### Usage data

| Data type | Collected | Linked | Purposes | What and where (evidence) | Notes |
|---|---|---|---|---|---|
| Product interaction | Yes | Yes | AN | First-workout milestones (started, first set, finished, discarded; timestamps only) in `activation_events` (`20261103000051_activation_events.sql`), first-party only | Matches the manifest |
| Advertising data | No | | | | |
| Other usage data | No | | | | |

### Diagnostics

| Data type | Collected | Linked | Purposes | What and where (evidence) | Notes |
|---|---|---|---|---|---|
| Crash data / Other diagnostic data | **Depends on a setting** | **Proposed: No** | AF | When `ERROR_REPORTING` / `NEXT_PUBLIC_ERROR_REPORTING` are on, browser errors are sent to `/api/client-errors` and written to the server log, with emails, ids, tokens and query strings removed (`docs/ERROR_MONITORING.md`, `src/lib/error-redact.ts`) | If the owner switches error reporting on for launch, declare "Other Diagnostic Data" (or "Crash Data"), not linked, App Functionality. If a third-party log service is connected, list it as a processor. **VERIFY** the setting before answering |
| Performance data | No | | | | |

### Surroundings, body and other data

| Data type | Collected | Notes |
|---|---|---|
| Environment scanning, hands, head | No | No AR or body-tracking APIs. Body Scan is photos plus optional tape measurements, not body tracking |
| Other data types | See notes | Sex, birth year and height could be declared here instead of under Health (**COUNSEL**, see Health row) |

## 3. Things that must stay consistent

1. **The privacy manifest** (`ios/App/App/PrivacyInfo.xcprivacy`) declares Email, Name, Fitness, Health, Other User
   Content, Purchase History, User ID, Precise Location, Photos or Videos and Product Interaction. The answers above
   add a proposed **Sensitive Info** and **Device ID** (the per-install reminder id) and possibly **Diagnostics**. If counsel accepts any of them,
   the manifest must be updated to match in the same build (dd-reports E-21a: "privacy manifest after counsel"; the
   change belongs to whoever owns that file).
2. **The Privacy Policy** (`src/app/legal/privacy/page.tsx`) must describe the same data and processors. It still says
   the AI coach receives certain data; that is true only once AI is switched on, and the wording is counsel's (P1).
3. **The Google Play Data safety form** asks similar questions with different categories; reuse these findings, do not
   copy the answers blindly.

## 4. What changes when a switched-off feature is turned on

| Feature switched on | Change to these answers |
|---|---|
| AI Coach, AI plans, AI meal plans, nutrition-label reading, weekly report written by AI | Coach messages become Other User Content; data is sent to the AI provider (a processor) only after the member's consent (`PRIVACY_DATA_FLOW_AUDIT.md`). Purposes stay App Functionality. **COUNSEL** on provider retention terms (P9) |
| Biblical AI | Questions and passages sent to the AI provider; Other User Content (and possibly Sensitive Info) |
| Meal photo | Photos sent to the AI provider for one estimate and not stored by the app; **COUNSEL** whether this is "collected" under Apple's definition |
| Friends & Challenges, accountability partners | Data shared with other members; usernames; possibly Emails or Text Messages if messaging is added; Customer Support if reporting is added; age rating changes too (`AGE_RATING.md`) |
| Coach feedback | New feedback data (Other User Content or Customer Support) |

## 5. Open items for counsel and the founder

| # | Item |
|---|---|
| P-1 | Sensitive Info for faith records: declare or not (section 2) |
| P-2 | Category for weight, measurements, sex, age, height and the food diary (Health, Fitness or Other Data) |
| P-3 | Third parties that see the device's IP address or browser signals: OpenFreeMap tiles, Cloudflare Turnstile, the hosting provider, Supabase Auth logs |
| P-4 | Device ID: confirm the conservative Yes / Linked / App Functionality for the app's own per-install reminder id (`notification_devices.device_key`), then add what the RevenueCat SDK collects (Device ID, Purchase History purposes) after verifying it against RevenueCat's current documentation |
| P-5 | Diagnostics: depends on whether error reporting is switched on at launch |
| P-6 | Food search queries sent to Open Food Facts and USDA |
| P-7 | Update `PrivacyInfo.xcprivacy` and the Privacy Policy to match the final answers |
