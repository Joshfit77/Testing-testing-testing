# AI-off wording sweep (report 16: E-13a, NEW-NAV, E-13b links, E-13c draft)

Status: code for the files in this item is done and tested. The follow-up changes in section 8 (requests 1 to 6 and 8
to 11, plus App Store request AS-2 for the You tab) are now applied and tested, in the working tree, not yet committed;
request 7 is an owner decision and is not applied. The Terms and store wording in section 5 are **drafts for counsel**
and are not in the legal pages.

## 1. The rule

While both AI assistants are switched off for members, nothing a member (or a visitor) sees may promise or link to them.
When they are switched on, the original wording and entries come back unchanged, with no screen edited.

## 2. Which switches decide it

No new flag was added and no default was changed. The decision uses the switches that already gate every AI request
(`assertAiAllowed` in `src/server/services/ai-coach.ts`, which `withAiRequest` runs for the coach, AI programs, meal plans,
label photos, "Ask AI about this food", the weekly report's written analysis, the older Bible study helper and Biblical AI):

| Input | Where it is read | Meaning |
|---|---|---|
| `ai_coach` flag (kill switch) | `isFlagEnabled("ai_coach")`, `src/server/flags.ts` | Fail-closed when flags can't be read; a missing row counts as on (unchanged) |
| Live-AI rule | `liveAiAllowed(userId)`, `src/server/services/ai-live-testers.ts` | Open when no real provider is involved (demo script, local test stand-in), when `ai_coach_public` is on, or for an account on the live AI tester list. Signed out, the tester list is not consulted (`liveAiDecision(..., tester: false)`) |
| `biblical_ai` flag | `biblicalAiFlagOn()` / `isFlagOn(BIBLICAL_AI_FLAG)` | Strict: on only when the row exists and is enabled |

The pure decision is `aiReleaseFrom` in `src/lib/domain/membership.ts`:

- `coach = killSwitch && liveOpen`
- `biblical = coach && biblicalFlag` (Biblical AI requests pass the same kill switch and live-AI rule)

Every read is wrapped so that "not known" means "not released". The safe default for any caller that has not read the
switches is `AI_OFF`.

What this means in each place the app runs:

| Server | Result |
|---|---|
| Production with the real provider, `ai_coach_public` off (today) | AI hidden for members; shown only to accounts on the live AI tester list (who can actually use it) |
| Production with `ai_coach_public` on and `ai_coach` on | Original wording everywhere |
| Private preview (demo) | Shown: the demo's AI answers are scripted and labelled simulated, and the live-AI rule does not apply there (same as today) |
| Local development and the mocked browser tests (local stand-in provider) | Shown (the live-AI rule does not apply to a local stand-in) |

## 3. What changed in this item

| File | Change |
|---|---|
| `src/lib/domain/membership.ts` | `AiRelease`, `AI_OFF`, `aiReleaseFrom`, `AI_PROMISE`, `comparisonPromisesAi`, `planHighlights`; `membershipComparison(opts, ai = AI_OFF)` leaves out the "AI personal coaching" section and the "AI Bible study helper" row unless the coach is released |
| `src/components/profile/membership-plans.tsx` | The plan cards drop "AI personal coaching" and the "(the AI Bible study helper is part of Pro)" aside when the comparison it is given promises no AI (so the cards and the table can never disagree) |
| `src/app/(app)/profile/billing/page.tsx` | Reads the switches for the member; passes the release to the comparison, the "Included in the Free plan" line and the native "Pro includes" list |
| `src/app/page.tsx` (public landing page) | Reads the switches for a visitor; hides the "AI coach (Pro)" card and AI plan highlights until released |
| `src/components/shell/nav-config.ts` | The desktop sidebar's "AI Coach" link is marked `requiresAiCoach`; `visibleSecondary({ isAdmin, aiCoach })` shows it only when `aiCoach` is true (absent means hidden) |
| `src/components/onboarding/ai-copy.ts` (new) | The two onboarding/profile sentences about what the AI Coach would receive, in their on and off forms; `biblicalAiShown(flag, aiCoach)` |
| `src/components/onboarding/onboarding-questionnaire.tsx` | New `aiCoach` prop (default off); the body-details note comes from `bodyDetailsNote(aiCoach)` (was line 611); the Faith step's "Narrow Gate Biblical AI" item needs the flag **and** the coach release (`biblicalAiShown(biblicalAi, aiCoach)`), i.e. `AiRelease.biblical` |
| `src/components/onboarding/onboarding-wizard.tsx` | New `aiCoach` prop (default off); the biological-sex note comes from `sexAiNote(aiCoach)` |
| `src/app/(app)/faith/page.tsx` | One `aiRelease` from the three switches. The "Ask" tile linking to `/faith/ask` is shown only while the coach is released to the member (was line 109). The Biblical AI card, its "Continue previous study" link and the "Saved studies" tile follow `aiRelease.biblical` (flag **and** kill switch **and** live-AI rule), not the `biblical_ai` flag alone, so turning that flag on before the coach is released never shows a card that only leads to a refusal |

**Gap closed (review finding AIOFF-R2-1).** The sidebar link, the onboarding body-details note, the onboarding Biblical
AI item and the profile editor's sex note default to "off". Their callers now pass the member's release (requests 1, 3
and 4 in section 8, done), so they come back when AI is switched on (for testers, with `ai_coach_public` on, in the demo
or with the local stand-in) and stay hidden while it is off.

## 4. `/faith/ask` (the older Bible study helper): route kept, links hidden, requests fail closed

**Superseded 2026-12-14:** the helper was retired (DECISIONS.md, E-13b). It answers nothing; `/faith/ask` sends a
question or passage on to Biblical AI and shows a member's earlier helper conversations read-only. The text below is
kept as the record of this sweep.

The route was not removed (removal needs separate approval). How it fails closed while AI is off:

1. **Links:** the Faith screen's "Ask" tile now needs the coach release (section 3). The other link, in Search
   (`src/app/(app)/search/page.tsx:58`, "Ask the Bible"), is outside this item and is **still shown** while AI is off
   (review finding AIOFF-R2-3): request 6 in section 8.
2. **Every question is refused on the server before anything is sent.** `askBibleAction` → `askBible` → `answerBible`:
   in the demo or without an AI key it returns "unavailable"; otherwise `bibleAiBlocked` refuses when the `ai_coach`
   kill switch is off, and `withAiRequest` → `assertAiAllowed` refuses with `not_open` when the live-AI rule is closed
   (`ai_coach_public` off and the account not a tester). Nothing reaches the provider and nothing is counted.
3. **Proof:** `tests/integration/ai-live-gate-entry-points.test.ts`, case "Bible helper (action): refused for an ordinary
   Pro member with nothing sent or counted; a tester reaches the provider" (run in this item: 19/19 passed, against a local
   stand-in provider; no paid call).
4. **Remaining gap (not changed here):** the page itself still renders for a Pro member who has given AI consent and shows
   the question box; the first question is then refused with "The AI Coach isn't open to members yet". Request 7 proposes
   making the page "not found" while the coach is not released, the way Meal photo and Biblical AI pages behave.

## 5. Drafts for counsel (not committed into legal pages)

### 5a. Terms of Service, health disclaimer (`src/app/legal/terms/page.tsx`, section "Health disclaimer")

Current sentence: "Content, including AI coach responses, is general information and not medical advice, diagnosis or
treatment."

Draft while AI is off (no AI promise):

> Content in Narrow Gate Fitness, including programs, exercise guidance, nutrition estimates and devotional material, is
> general information and not medical advice, diagnosis or treatment.

Optional clause for counsel to decide on, for when AI features are switched on (not a promise that they will be):

> Some features may use automated or AI-generated responses when we make them available. Those responses can be wrong or
> incomplete, are general information only, and are not a substitute for a qualified professional or for your church's
> pastoral care. We may change, limit or withdraw such features at any time.

Counsel to confirm: whether a subscription that is described without AI needs any statement about AI features that may be
added later, and how the earlier Plus subscriptions that kept an AI allowance (the "legacy" notice on the membership screen)
should be described while AI is off (section 6, row "Legacy AI allowance notice").

### 5b. App Store / Google Play listing (draft, no AI promise)

- **Subtitle (30 characters max):** "Faith-rooted strength training"
- **Promotional text:** "Train with purpose, eat with care and grow in faith: programs, workout logging, nutrition
  tracking and daily Scripture in one app."
- **Description:**

  > Narrow Gate Fitness is a Christian fitness app for training the body with discipline, caring for your health as
  > stewardship, and growing in faith day by day.
  >
  > Free: workout logging with rest timer and personal records, a personal starter plan, 200+ exercises with
  > demonstrations, food diary with calories and macros, barcode scanning and food search, manual run and walk logging,
  > sleep and weight logging, every badge, and the whole Berean Standard Bible with daily verses, devotionals, reading
  > journeys and a private prayer journal.
  >
  > Pro All Access ($24.99 a month or $149.99 a year): every structured program and the custom program builder, unlimited
  > workout templates and calendar scheduling, live GPS runs and walks with route maps and splits, recipes, meal planning
  > and grocery lists, food comparisons, sleep and recovery insights, Body Scan, progress-photo comparisons, advanced
  > analytics and a weekly progress report.
  >
  > Not medical advice. Consult a qualified professional before starting a new program.

- **Keywords (draft):** fitness, workout, Christian, Bible, strength, training, nutrition, devotional, prayer, gym
- **Review notes (for the release lead and counsel):** AI features exist in the code and are switched off on the server for
  every account. Decide with counsel whether and how to say so in the review notes; check the current wording of the App
  Store Review Guidelines on hidden or undocumented features (2.3.1) at submission time.
- Screenshots must not show the AI Coach, the AI Coach header button, "Draft with AI", "Ask AI about this food" or the
  Biblical AI card while these are off.

Prices above are the approved ones (`APPROVED_PRO_PRICE_CENTS`); the store sets the displayed local price.

## 6. Sweep: every member-visible AI string or link found in `src/`

Method: `rg '\bAI\b|Coach\b|Biblical AI|assistant|personali[sz]ed by'` and links to `/coach`, `/faith/ask`,
`/faith/biblical-ai` across `src/`, excluding `src/lib/biblical-ai/**`, `src/server/services/ai-*`, admin pages and
`src/app/legal/**` (Terms: section 5). Comments, identifiers, prompts sent to the provider, server-only logs and
admin screens are not member-visible and are not listed.

Classification: **hidden** (behind the release in this item), **gated** (already behind a flag that is off, or reachable
only after the coach/feature itself is open), **not a promise** (disclosure, history label or statement that AI is *not*
used), **counsel** (needs a legal decision), **requested** (needs the same treatment, outside this item's files: the
exact change is written out in section 8 under the same number).

| Where | Wording / link | Class |
|---|---|---|
| `src/lib/domain/membership.ts` | "AI personal coaching" section; "AI fitness coach"; "Personalized AI workout plans…"; meal-photo/label row; "AI Bible study helper…" | hidden |
| `src/components/profile/membership-plans.tsx` | "AI personal coaching"; "(the AI Bible study helper is part of Pro)" | hidden |
| `src/app/(app)/profile/billing/page.tsx` | "The AI Bible study helper is part of Pro."; native "Pro includes" list (`plans.pro.highlights`) | hidden |
| `src/app/(app)/profile/billing/page.tsx` | Legacy notice: "your subscription keeps its AI coach allowance (N requests a month)" | counsel (a statement to earlier subscribers about what they kept; shown only to them) |
| `src/lib/domain/plans.ts` | Pro highlight "AI personal coaching: N AI requests a month"; Free "(the AI Bible study helper is part of Pro)" | hidden where shown (landing page, billing native list via `planHighlights`) |
| `src/app/page.tsx` | "AI coach (Pro)" card; plan highlights | hidden |
| `src/app/layout.tsx:38` | Site description "…nutrition and AI coaching." | done (8): neutral at all times |
| `src/app/manifest.ts:8,25` | Description "…AI coaching."; home-screen shortcut "AI coach" → `/coach` | done (8): neutral description; shortcut hidden (not removed) until the public release |
| `src/components/shell/nav-config.ts:29` | Sidebar "AI Coach" link | hidden (request 1 done: back when released) |
| `src/components/shell/main-header.tsx` | "AI Coach" / "Coach" pill on every main screen header | hidden (request 2 done) |
| `src/app/(app)/home/page.tsx:305` | Home quick link "AI Coach" → `/coach` | hidden (request 5 done) |
| `src/app/(app)/search/page.tsx:58,60` (list now in `search/destinations.ts`) | "Ask the Bible" → `/faith/ask`; "AI Coach" → `/coach` | hidden (request 6 done) |
| `src/app/(app)/profile/page.tsx:39,149-163` | "AI Coach memory" link; Prayer journal row "shared with the coach only per entry"; "AI Coach data sharing" status and link to `/coach` | hidden (request 5 and AS-2 done); the status and the controls stay for a member whose sharing is still on (a disclosure, and turning sharing off must stay reachable) |
| `src/components/onboarding/onboarding-questionnaire.tsx:614` | "If you later turn on the AI Coach, your age, sex, height and weight are sent…" | hidden (request 3 done: back when released) |
| `src/components/onboarding/onboarding-questionnaire.tsx:821` | "Narrow Gate Biblical AI" Faith item | hidden (`biblicalAiShown(biblicalAi, aiCoach)` = `AiRelease.biblical`; request 3 done) |
| `src/components/onboarding/onboarding-questionnaire.tsx:938`, `src/app/(app)/plan/page.tsx:125` | "Neither is written by AI…" | not a promise |
| `src/components/onboarding/onboarding-wizard.tsx:255` | "If you turn on the AI Coach, your age, sex…" (profile editor) | hidden (request 4 done: back when released) |
| `src/app/(app)/plan/page.tsx:300` | "Narrow Gate Biblical AI" link | hidden (`AiRelease.biblical`, request 11 done) |
| `src/app/(app)/faith/page.tsx:109` | "Ask" → `/faith/ask` | hidden |
| `src/app/(app)/faith/page.tsx` Biblical AI card, "Continue previous study", "Saved studies" | | hidden (`aiRelease.biblical`) |
| `src/components/bible/chapter-reader.tsx:416` | "Study … with Biblical AI" | hidden (the chapter page passes `AiRelease.biblical`, request 11 done) |
| `src/app/(app)/faith/journal/[id]/page.tsx`, `src/app/(app)/faith/journal/page.tsx`, `src/app/(app)/faith/journal/new/page.tsx`, `src/components/faith/faith-forms.tsx` | "Share with AI Coach", "Private to you. Shared with the AI coach only when you tick it", "Shared with coach" filter, "Ask Biblical AI" | hidden (request 9 done; "Ask Biblical AI" on an entry now follows `AiRelease.biblical`). The privacy statements and the "sharing is off" status stay (disclosures) |
| `src/components/profile/profile-forms.tsx:114-142` | "Turn off AI Coach data sharing"; health-platform sharing with the AI Coach | not a promise (consent controls; turning sharing *off* must stay reachable). Counsel may prefer to hide the "Share … with the AI Coach" button while off |
| `src/components/sleep/consent-card.tsx:18`, `src/app/(app)/progress/sleep/settings/page.tsx:101`, body-scan consent ("never sent to the AI coach") | disclosures of what would or would not be sent | not a promise |
| `src/components/auth/auth-forms.tsx:130-131` | Sign-up disclaimer: "Narrow Gate Fitness and its AI Coach give general information…"; "AI suggestions … can be wrong" | counsel (disclaimer wording; draft without AI: "Narrow Gate Fitness gives general information, not medical advice…") |
| `src/app/(app)/nutrition/planner/page.tsx:197-198`, `src/components/nutrition/ai-meal-plan.tsx` | "Draft with AI", "Pro adds AI-arranged plans", "AI meal plans" | hidden (request 10 done; the panel is rendered only inside the hidden disclosure) |
| `src/app/(app)/nutrition/product/[code]/page.tsx:296-298`, `src/components/nutrition/quality-client.tsx`, `whats-in-it.tsx:269`, `food-iq-sections.tsx:437`, `src/app/(app)/nutrition/scanner/page.tsx:119` | "Ask AI about this food" and its upsell | hidden (request 10 done: the product page gates the card and passes `hasAi` false; `ExplainProduct` is only rendered there) |
| `src/app/(app)/nutrition/label/page.tsx`, `src/components/nutrition/label-check.tsx` | "Reading a label from a photo uses the AI and is included with Pro"; photo option | hidden (request 10 done); typing a label stays free and needs no AI |
| `src/app/(app)/nutrition/photo/*`, `food-photo-*` | Meal photo | gated (`meal_photo` flag, off; `mealPhotoReleased`) |
| `src/components/train/training-review.tsx:120` | "Ask the coach" link to `/coach?q=…` | hidden (request 10 done, via `useShellUser().aiCoach`) |
| `src/components/train/training-review.tsx:302`, `workout-logger.tsx`, `exercise-card.tsx`, `src/app/(app)/train/programs/page.tsx:170` | "from the AI coach", "AI-generated" (labels on things the member already has) | not a promise (history labels) |
| `src/app/(app)/progress/reports/[week]/page.tsx:77` | "AI analysis of your numbers" vs "Automatic summary from your numbers" | gated (the AI analysis appears only when one was written; with AI off the report is rule-based, as the integration test shows) |
| `src/app/(app)/coach/**`, `src/components/coach/**` | The coach screens themselves | gated (route kept; with AI off it says "The AI Coach isn't open to members yet"; server refuses). Request 7 offers "not found" instead (owner decision) |
| `src/app/(app)/faith/biblical-ai/**`, `src/components/biblical-ai/**` | Biblical AI screens | gated ("not found" while `biblical_ai` is off, `loadBiblicalAiAccess`) |
| `src/lib/demo/guide.ts`, `src/lib/demo/presenter.ts`, `src/components/demo/**` | Preview guide and presenter | not a promise (private preview only, labelled simulated) |
| `src/server/services/bible-ai.ts:90` | `BIBLE_AI_PRO_ONLY` "The AI Bible study helper is included with Pro All Access…" | gated (shown only on `/faith/ask` to a Free member); request 7 proposes "not found" for the page while off (route kept) |

## 7. Tests

- New: `tests/unit/ai-off-wording.test.ts` (18 tests in this item, 24 after section 8 was applied): the release truth table; with AI off the comparison, every plan's
  highlights, the plan cards, the sidebar and the onboarding/profile wording contain no AI promise (and nothing else is
  lost); with AI on the original wording is back exactly; the onboarding Biblical AI item equals `AiRelease.biblical`;
  source checks that the Faith (Ask tile, Biblical AI card, last study, Saved studies), membership and landing screens
  read the switches. Added with section 8: the callers test given there, and source checks for every request applied
  (header pill, Home, You, Search, journal, food, training review, My Plan, Bible reader, site description and
  manifest). Render and pure-function tests for section 8 are listed at the top of that section.
- Updated (they encoded the old always-on wording, so they now say "with AI released"):
  - `tests/unit/membership.test.ts`: the comparison rows are taken with AI released (the AI allowance and Bible helper
    assertions are unchanged).
  - `tests/unit/meal-photo-copy.test.ts`: the meal-photo row lives in the AI section, so the comparison is taken with AI
    released (assertions unchanged); the billing-page source check now expects the call with its second argument
    (`membershipComparison({ mealPhotoReleased: await mealPhotoReleased() }, aiRelease)`), still requiring that the
    meal-photo release is passed.
  - `tests/unit/nav-config.test.ts`: the sidebar lighting tests use `visibleSecondary({ isAdmin: false, aiCoach: true })`
    (assertions unchanged); the AI-off sidebar is covered in the new test.

Browser specs (none were run in this item or in the follow-up that applied section 8; the specs were read, not run).
The mocked suite runs with the local stand-in provider, so the live-AI rule does not apply there and the `ai_coach`
flag is on in the seed: the coach counts as released, and every entry point hidden by section 8 is shown exactly as
before. Read against that, these expectations still hold: the header pill (`e2e/navigation.spec.ts` 42-93,
`e2e/ux-home-onboarding-coach-you.spec.ts` 43-44), the You tab's "AI Coach memory" row (same file, 89-91), "Draft with
AI" (`e2e/recipes-planner.spec.ts` 80, `e2e/coach.spec.ts` 943), "Ask AI about this food" (`e2e/food-quality.spec.ts`
319, `e2e/coach.spec.ts` 1109), the product-page link in the food sheet (`e2e/food-quality.spec.ts` 221, matched by test
id), the label page's "included with Pro" sentence (`e2e/label-check.spec.ts` 16), the label photo note
(`e2e/coach.spec.ts` 1067-1068), the reader's "Study" action and `from=ai` peek (`e2e/biblical-ai*.spec.ts`, which switch
`biblical_ai` on), and the journal's "sharing is off" status (`e2e/faith-calendar.spec.ts` 60-61, `e2e/ux-faith.spec.ts`
97-98: the status text and its test id are kept in both the form and the entry page). Pages visited directly
(`/coach`, `/coach/memory`, `/coach/usage`, `/faith/ask`) are not changed. `e2e/store-screenshots.spec.ts` (opt-in, demo
server with every AI feature off) now benefits: the header pill, which it would have refused as AI wording, is hidden.
Any run **without** the stand-in (real provider address, `ai_coach_public` off) sees none of these entry points.
Worth running once: `e2e/navigation.spec.ts`, `e2e/ux-home-onboarding-coach-you.spec.ts`, `e2e/ux-faith.spec.ts`,
`e2e/faith-calendar.spec.ts`, `e2e/recipes-planner.spec.ts`, `e2e/food-quality.spec.ts`, `e2e/label-check.spec.ts`,
`e2e/coach.spec.ts`, `e2e/biblical-ai.spec.ts`, `e2e/memberships.spec.ts`, `e2e/features.spec.ts`, `e2e/demo.spec.ts`,
`e2e/production-no-demo.spec.ts`, `e2e/button-sweep.spec.ts`, `e2e/preview-a11y.spec.ts`.

## 8. Changes outside this item (requests 1 to 11)

**Status (applied in the follow-up item "impl3-aioff-ui", working tree, not yet committed).**

| Request | Status | Where |
|---|---|---|
| Shared helper | Done | `src/server/ai-release.ts` (as below, read once per request with React `cache`) |
| 1 Sidebar link | Done | `src/app/(app)/layout.tsx`, `src/components/shell/app-shell.tsx`, `src/components/shell/shell-context.tsx` |
| 2 Header pill | Done | `src/components/shell/main-header.tsx` (also Home's compact pill) |
| 3 First-time questionnaire | Done | `src/app/onboarding/page.tsx` |
| 4 Profile editor | Done | `src/app/(app)/profile/preferences/page.tsx` |
| 5 Home and You | Done, merged with App Store AS-2 | `src/app/(app)/home/page.tsx` (quick link; the grid is two columns while it is hidden); `src/app/(app)/profile/page.tsx`: the "AI Coach memory" row and the link to `/coach` only when released; the Prayer journal row says "Private to you" while off; the "AI Coach data sharing" block is shown when released **or** when the member's sharing is still on (status and turn-off controls kept: a disclosure, and turning sharing off must stay reachable), and is left out otherwise. While AI is off, the Apple Health and prayer-journal share controls inside it are shown only when that share is on (their turn-off state), so nothing offers to turn AI sharing on (review R3-1). The owner still has to confirm this condition, since aioff 5 asked to keep the "Off." status and AS-2 asked to hide the whole block (review R3-2) |
| 6 Search | Done | `src/app/(app)/search/destinations.ts` (`searchDestinations(ai)`), used by `search/page.tsx` |
| 7 Pages "not found" while off | **Not applied: owner decision** | `src/app/(app)/faith/ask/page.tsx`, `src/app/(app)/coach/page.tsx` unchanged |
| 8 Site description and shortcut | Done | `src/app/layout.tsx`, `src/app/manifest.ts`: neutral description at all times. The manifest is static, so the "AI coach" shortcut is **hidden, not removed**: it is kept in the file as `AI_COACH_SHORTCUT` behind `AI_COACH_PUBLIC_RELEASE = false`, with a comment naming the public release rule (`ai_coach` on and `ai_coach_public` on). Set the constant to `true` when the founder opens the AI Coach to the public; the shortcut then comes back unchanged. This follows the request's "if the manifest must stay static" branch, which asks for the owner's approval: recorded here for that approval |
| 9 Journal share choice | Done | `faith/journal/page.tsx` (header line, "Shared with coach" filter chip), `faith/journal/[id]/page.tsx`, `faith/journal/new/page.tsx`, `src/components/faith/faith-forms.tsx`. An entry that is already shared keeps "Stop sharing" / the ticked box, so sharing can be turned off and saving never changes it silently. The "sharing is off" status stays; its "Change in Profile" link is shown only when released (the profile control it points to is hidden otherwise). "Ask Biblical AI" on an entry now follows `aiRelease.biblical` |
| 10 Food and training | Done | planner "Draft with AI" disclosure; product page "Ask AI about this food" card and the `hasAi` pointer; scanner page sentence; `whats-in-it.tsx` link label ("Alternatives and comparison" while off); label page photo option and its sentence (typing unchanged); `training-review.tsx` "Ask the coach" |
| 11 Biblical AI on the full release | Done | `src/app/(app)/plan/page.tsx`, `src/app/(app)/faith/bible/[book]/[chapter]/page.tsx` (`studyActions` and the `from=ai` peek) |

Tests added with these changes: `tests/unit/ai-off-wording.test.ts` (the callers test below, plus source checks for
every request above), `tests/unit/ai-release.test.ts` (the helper fails closed), `tests/unit/search-destinations.test.ts`,
`tests/unit/coach-button.test.tsx`, `tests/unit/profile-ai-release.test.tsx` (You tab rendered with AI off, off with
sharing on, and on), `tests/unit/journal-share-ai-release.test.tsx` (journal form share choice).

The text below is the original request, kept for reference.

These files are outside this item, so they were not edited here. Each request names the file, what is there now and
the new behaviour. All of them use the same release as section 2; "not known" means "not released". Hide, never delete:
the original entry or sentence comes back unchanged when the release is on.

**Shared helper (create first).** New file `src/server/ai-release.ts`, so that each screen reads the switches in the
same way (the billing and Faith pages can move to it later):

```ts
import "server-only";
import { aiReleaseFrom, type AiRelease } from "@/lib/domain/membership";
import { isFlagEnabled } from "@/server/flags";
import { liveAiAllowed } from "@/server/services/ai-live-testers";
import { biblicalAiFlagOn } from "@/server/services/biblical-ai";

/** Which AI assistants this member can use (report 16, E-13a). Not knowing means not released. */
export async function memberAiRelease(userId: string): Promise<AiRelease> {
  const [killSwitch, liveOpen, biblicalFlag] = await Promise.all([
    isFlagEnabled("ai_coach").catch(() => false),
    liveAiAllowed(userId).catch(() => false),
    biblicalAiFlagOn().catch(() => false),
  ]);
  return aiReleaseFrom({ killSwitch, liveOpen, biblicalFlag });
}
```

1. **Sidebar link (AIOFF-R2-1).**
   - `src/app/(app)/layout.tsx`: after `const plan = await getUserPlan(user.id);` add
     `const aiRelease = await memberAiRelease(user.id);` and pass `aiCoach={aiRelease.coach}` to `<AppShell …>`.
   - `src/components/shell/app-shell.tsx`: add `aiCoach?: boolean` to `AppShellProps` (default `false` in the
     destructuring). Change `const secondary = visibleSecondary({ isAdmin });` to
     `const secondary = visibleSecondary({ isAdmin, aiCoach });`. Add `aiCoach` to the `shellUser` memo value and its
     dependency list, for request 2.
   - `src/components/shell/shell-context.tsx`: add `aiCoach: boolean` to `ShellUser`, with `aiCoach: false` in the
     default context value.
2. **Header pill (AIOFF-R2-2).** `src/components/shell/main-header.tsx`: `CoachButton` (the `aria-label="AI Coach"` link
   to `/coach`) currently renders on every main header and in Home's header (`home/page.tsx:441`, `<CoachButton compact />`).
   New behaviour: at the top of `CoachButton`, `const { aiCoach } = useShellUser(); if (!aiCoach) return null;`.
3. **First-time questionnaire (AIOFF-R2-1, R2-6).** `src/app/onboarding/page.tsx` (outside the `(app)` layout): add
   `memberAiRelease(user.id)` to the existing `Promise.all`. Pass `aiCoach={aiRelease.coach}` and
   `biblicalAi={aiRelease.biblical}` to `<OnboardingQuestionnaire …>` (it currently passes only
   `biblicalAi={biblicalAi}`, the flag). The component already combines the two (`biblicalAiShown`), so passing the
   flag alone stays safe.
4. **Profile editor (AIOFF-R2-1).** `src/app/(app)/profile/preferences/page.tsx`: read
   `memberAiRelease(user.id)` (inside the existing `Promise.all`) and pass `aiCoach={aiRelease.coach}` to
   `<OnboardingWizard mode="edit" …>`.
5. **Home and You (AIOFF-R2-2).**
   - `src/app/(app)/home/page.tsx:305`: the quick link `{ href: "/coach", icon: Bot, label: "AI Coach" }` is shown only
     when `aiRelease.coach` (read with `memberAiRelease`, or with `useShellUser().aiCoach` if that list is in a client
     component). The compact pill at :441 follows request 2.
   - `src/app/(app)/profile/page.tsx:39`: the row `{ href: "/coach/memory", … title: "AI Coach memory" … }` is shown only
     when `aiRelease.coach`. At :162, the link "Review what's shared on the AI Coach screen" (to `/coach`) is shown only
     when `aiRelease.coach`. The consent status text at :149-153 stays: it is a disclosure, and turning sharing off
     must stay reachable.
6. **Search (AIOFF-R2-3).** `src/app/(app)/search/page.tsx:58` `{ name: "Ask the Bible", href: "/faith/ask", … }` and
   :60 `{ name: "AI Coach", href: "/coach", … }`: on the server, drop both destinations when `!aiRelease.coach`. Any
   Biblical AI destination, if added later, needs `aiRelease.biblical`.
7. **Owner decision, optional: pages "not found" while off.** `src/app/(app)/faith/ask/page.tsx` and
   `src/app/(app)/coach/page.tsx` stay reachable today: requests are refused on the server (section 4) and the coach
   page says it isn't open yet. Proposed: `if (!(await memberAiRelease(user.id)).coach) notFound();` at the top of the
   `/faith/ask` page, the way Meal photo and Biblical AI behave. For `/coach`, the owner decides, because the coach page
   is also where consent and memory are turned off. Do not delete either route.
8. **Site description and home-screen shortcut (AIOFF-R2-2).** `src/app/layout.tsx:38` description "…Premium
   training programs, workout tracking, nutrition and AI coaching." becomes "Rooted in faith. Built for strength.
   Premium training programs, workout tracking and nutrition." (neutral at all times; these are static and seen before
   sign-in). `src/app/manifest.ts:8` gets the same neutral description. The shortcut at :25,
   `{ name: "AI coach", url: "/coach", … }`, is left out while the public release (`ai_coach` on and `ai_coach_public`
   on) is off. If the manifest must stay static, leave it out until launch, with the owner's approval, and record it as
   hidden, not removed.
9. **Journal "Share with AI Coach".** `src/app/(app)/faith/journal/[id]/page.tsx`, `src/app/(app)/faith/journal/page.tsx`,
   `src/components/faith/faith-forms.tsx`: the "Share with AI Coach" choice is offered only when `aiRelease.coach`. The
   privacy statement "Private to you" stays. The "sharing is off" status may stay (`e2e/faith-calendar.spec.ts:60-61`
   and `e2e/ux-faith.spec.ts:97-98` expect it).
10. **Nutrition and training AI entry points.** These are shown only when `aiRelease.coach`:
    - "Draft with AI", "Pro adds AI-arranged plans" and "AI meal plans" (`src/app/(app)/nutrition/planner/page.tsx:197-198`, `src/components/nutrition/ai-meal-plan.tsx`).
    - "Ask AI about this food" and its upsell (`nutrition/product/[code]/page.tsx:296-298`, `quality-client.tsx`, `whats-in-it.tsx:269`, `food-iq-sections.tsx:437`, `nutrition/scanner/page.tsx:119`).
    - The label-photo option and its sentence (`nutrition/label/page.tsx`, `label-check.tsx`). Typing a label stays.
    - `src/components/train/training-review.tsx:120`, "Ask the coach", the link to `/coach?q=…`. Pass `aiCoach` from the page or read `useShellUser().aiCoach`.
11. **Biblical AI entry points on the full release (AIOFF-R2-6).** `src/app/(app)/plan/page.tsx:42,300` reads
    `biblicalAiFlagOn()` and lists "Narrow Gate Biblical AI". Use `aiRelease.biblical` instead. The chapter page that
    passes the Biblical AI switch to `src/components/bible/chapter-reader.tsx` (the "Study … with Biblical AI" actions)
    should also pass `aiRelease.biblical`, not the flag. This item already does the same for the Faith card, the last
    study, Saved studies and the onboarding item. Biblical AI requests pass the same kill switch and live-AI rule
    (`withAiRequest` calls `assertAiAllowed`), so these entries are never shown only to end in a refusal.

**Tests to add along with requests 1, 3 and 4** (in `tests/unit/ai-off-wording.test.ts`, block "screens that read the
switches"). Added with the changes (they pass):

```ts
it("the callers pass the member's release to the sidebar, the questionnaire and the profile editor", () => {
  expect(source("src/app/(app)/layout.tsx")).toMatch(/aiCoach=\{aiRelease\.coach\}/);
  expect(source("src/components/shell/app-shell.tsx")).toContain("visibleSecondary({ isAdmin, aiCoach })");
  const onboarding = source("src/app/onboarding/page.tsx");
  expect(onboarding).toMatch(/aiCoach=\{aiRelease\.coach\}/);
  expect(onboarding).toMatch(/biblicalAi=\{aiRelease\.biblical\}/);
  expect(source("src/app/(app)/profile/preferences/page.tsx")).toMatch(/aiCoach=\{aiRelease\.coach\}/);
});
```

For request 6, move the list into a pure `searchDestinations(ai: AiRelease)` and unit-test it: with `AI_OFF`, no
`/coach` or `/faith/ask` entry and no name matching `AI_PROMISE`; with the release on, the list is unchanged. For
request 2, a render test of `CoachButton` inside `ShellUserProvider` with `aiCoach` false (nothing rendered) and true
(the "AI Coach" link).
