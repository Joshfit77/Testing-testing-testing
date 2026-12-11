# App Store listing text (DRAFT)

**Status: draft for E-21a. Not approved.** The founder chooses the wording and counsel signs it off (E-21b) before
anything is entered in App Store Connect. Nothing here has been submitted.

Ground rules this draft follows (check them again before submitting):

- It describes only what a member gets **at launch with both AI assistants switched off**. The AI Coach, AI plans,
  AI meal plans, nutrition-label reading, Meal photo and Biblical AI are not mentioned anywhere. If any of them is
  released later, the listing is updated in the same release (see `REVIEW_NOTES.md`, "Features switched on the server").
- Prices are the approved US prices only: Pro All Access **$24.99 a month** or **$149.99 a year**
  (`APPROVED_PRO_PRICE_CENTS` in `src/lib/domain/plans.ts`). The store shows each country's local price.
- No ratings, reviews, testimonials, member counts or results are claimed, because none exist yet. No medical or
  weight-loss outcome is promised.
- No competitor names, no third-party trademarks in the keywords. "Apple Health" is used only to describe the
  optional, read-only connection the app actually makes (counsel to confirm the wording; Apple's marketing guidelines
  set how it may be written).
- Character counts below are Unicode characters counted by script (code points, the way the field limit is applied
  to plain text). App Store Connect shows its own counter: trust that if the two differ.

Feature evidence: `docs/MEMBERSHIPS.md` (what each plan includes), `src/lib/domain/membership.ts` (the comparison the
app shows, with AI rows removed while AI is off), `src/lib/domain/plans.ts` (plan highlights).

---

## 1. App name (limit 30)

The name also has to clear the trademark search (`docs/legal-remediation/LEGAL_BLOCKERS_REMAINING.md`, P2) and must
match `CFBundleDisplayName` closely enough that App Review sees the same app (`ios/App/App/Info.plist`: "Narrow Gate
Fitness").

Option A (recommended: it is the name already shown on the home screen):

```text
Narrow Gate Fitness
```

Characters: 19 of 30 (within limit)

Option B:

```text
Narrow Gate: Faith & Fitness
```

Characters: 28 of 30 (within limit)

Option C:

```text
Narrow Gate Fitness & Faith
```

Characters: 27 of 30 (within limit)

## 2. Subtitle (limit 30)

Option A:

```text
Christian workouts & Scripture
```

Characters: 30 of 30 (within limit)

Option B:

```text
Train, eat well, read the Word
```

Characters: 30 of 30 (within limit)

Option C:

```text
Faith-filled fitness tracker
```

Characters: 28 of 30 (within limit)

## 3. Promotional text (limit 170; can be changed without a new build)

```text
Train with purpose. Log workouts, follow a plan, track food, sleep and runs, and keep a daily rhythm of Scripture and prayer, all in one app built for Christians.
```

Characters: 162 of 170 (within limit)

## 4. Description (limit 4000)

The subscription paragraph at the end follows the pattern Apple expects for auto-renewable subscriptions (title,
length, price, how renewal and cancellation work, and links to the Terms of Use and Privacy Policy). The two links are
placeholders until the final legal pages are published at their permanent addresses
(`LEGAL_BLOCKERS_REMAINING.md`, P1). If the standard Apple EULA is not used, the Terms link must also be entered in the
App Store Connect "License Agreement" field.

```text
Narrow Gate Fitness is a fitness app for Christians who want to train their body and keep their faith at the centre of each day. Log your workouts, follow a plan, track your food, sleep and runs, and read Scripture, all in one place.

"Enter through the narrow gate." Matthew 7:13 (BSB)

TRAIN
- Log workouts quickly: sets, reps, weight, rest timers, exercise swaps and personal records
- A library of 200+ exercises, each with an animated demonstration and form guide
- A starter plan built from your answers when you join, plus your own workouts
- Workout history and progress you can look back on

EAT
- Food diary with calories, protein, carbs and fat
- Barcode scanning, food search, manual entry and saved meals
- Water tracking and daily targets

SLEEP AND RECOVER
- Log your sleep and set a sleep goal
- Optionally connect Apple Health (read only) to bring in steps and the nights your watch or ring recorded

RUN AND WALK
- Log runs and walks with distance, time, pace and totals

GROW IN FAITH
- Read the Bible (Berean Standard Bible), with bookmarks, highlights and notes
- Reading plans, daily devotionals and a verse of the day
- A private prayer journal
- Scripture memory, guided studies and a 40-day challenge
- Every Faith feature is free

TRACK PROGRESS
- Bodyweight, measurements and progress photos, stored privately for you only
- Badges for Fitness, Food and Faith milestones

PRO ALL ACCESS
Everything above is free. Pro All Access adds:
- Every structured program: strength, hypertrophy, powerlifting, running, mobility, combat sports, calisthenics and more, with week-by-week progression
- Habit programs, including faith-and-fitness and a 90-day journey
- A custom program builder and a training calendar you can schedule and reschedule
- Strength progression, advanced workout analytics and deload guidance
- Live GPS recording of runs and walks with route maps, pace and splits
- Recipes, meal planning, grocery lists and food comparisons
- Sleep quality breakdowns, trends, sleep debt and schedule insights
- Progress-photo comparisons, Body Scan and a weekly progress report

YOUR DATA
Your journal, photos and routes are private to your account. The app reads Apple Health only if you connect it and never writes to it. Location is used only while you are recording a run or walk. You can export your data or delete your account at any time from the app.

Narrow Gate Fitness gives general fitness and nutrition information. It is not a medical service and does not diagnose or treat any condition. Talk to a doctor before starting a new exercise or nutrition program.

SUBSCRIPTION
Pro All Access is an auto-renewable subscription, available monthly ($24.99 per month) or yearly ($149.99 per year). Prices are in US dollars; the price in your country is shown in the app before you buy. Payment is charged to your Apple Account when you confirm the purchase. The subscription renews automatically at the same price and length unless it is cancelled at least 24 hours before the end of the current period, and your account is charged for renewal within the 24 hours before the period ends. You can manage or cancel your subscription in your Apple Account settings after purchase. Deleting the app does not cancel a subscription.

Terms of Use: [TERMS URL, to be confirmed]
Privacy Policy: [PRIVACY URL, to be confirmed]
```

Characters: 3350 of 4000 (within limit)

Points for the founder and counsel to check in the description:

- "200+ exercises": the in-app comparison says "200+"; `docs/MEMBERSHIPS.md` says 218. Recount from
  `src/data/exercises` on the release build before submitting.
- "Water tracking and daily targets", "Reading plans, daily devotionals and a verse of the day", "Badges": confirm
  each on the release build (they are on the Free side of `membership.ts` and in the demo seed).
- "Weekly progress report": with AI off it is the rule-based report (`ruleBasedAnalysis`,
  `src/server/services/weekly-reports.ts`); it makes no AI claim. Confirm it is switched on in production.
- "A starter plan built from your answers": deterministic (Free row in `membership.ts`), not AI. Confirm.
- The not-medical-advice sentence mirrors the Privacy Policy draft; counsel to confirm the exact wording.
- Apple Health: counsel to confirm the wording against Apple's guidelines for naming HealthKit features.

## 5. Keywords (limit 100, comma-separated, no spaces)

Words already in the app name and subtitle are indexed anyway, so they are not repeated here. No competitor or
third-party names.

```text
christian,workout,bible,gym,strength,training,prayer,devotional,calorie,macro,running,sleep,gospel
```

Characters: 98 of 100 (within limit)

## 6. What's New (first release)

```text
Welcome to Narrow Gate Fitness. This first release brings workout logging, programs, a food diary, sleep and run tracking, and a Faith section with the Bible, reading plans and a prayer journal.
```

Characters: 194 of 4000 (within limit)

## 7. Other App Store Connect fields (to be filled by the founder)

| Field | Draft value | Status |
|---|---|---|
| Primary category | Health & Fitness | Proposed |
| Secondary category | Lifestyle (alternative: Books is not appropriate; the Bible is one part of the app) | Proposed; founder decides |
| Support URL | `[SUPPORT URL]` with an answered support address | **Blocker**: no support address exists yet (`LEGAL_BLOCKERS_REMAINING.md`, T1) |
| Marketing URL | `[OPTIONAL]` | Optional |
| Privacy Policy URL | `[PRIVACY URL]` (the in-app page is `/legal/privacy`, still a draft with placeholders) | **Blocker** until counsel finalises it (P1) |
| Copyright | `[YEAR] [LEGAL OWNER NAME]` | Founder (entity question in `INVESTOR_IP_OWNERSHIP_CHECKLIST.md`) |
| Subscription group display name | Pro All Access | Proposed; matches `src/lib/domain/plans.ts` |
| Subscription display names | Pro All Access (Monthly), Pro All Access (Yearly) | Proposed |
| Subscription description (per product, short) | See section 7a | Proposed; no AI promise |
| Product IDs | `ngf_pro_monthly`, `ngf_pro_yearly` | Fixed by the code (`docs/MOBILE_BILLING.md`) |

### 7a. Subscription description (same text for the monthly and the yearly product)

App Store Connect limits a subscription's localized description to 55 characters (limit as recalled when drafting; check
the current limit on the subscription's localization page when entering it). It names only Pro features that are live
with AI off (`src/lib/domain/plans.ts`, Pro highlights).

```text
Every program, live GPS runs, meal plans and insights.
```

Characters: 54 of 55 (within limit)
