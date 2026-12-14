# Narrow Gate Fitness: requirements, decisions and designs

Started 13 December 2026. How to read and add to this record: [README.md](./README.md).

This record points to the documents that hold the detail. Where a figure appears it is labelled **MEASURED** (with its
source), **PROJECTED** (a goal or forecast) or **ESTIMATED** (worked out, not measured). Nothing here is legal advice,
and nothing here claims that the app is fully secure, fully accurate or legally compliant.

Words used once and then assumed:

- **Flag:** an on/off setting the server reads before it shows a feature.
- **Preview:** the private demonstration copy of the app the founders test in. Its AI answers are simulated.
- **Simulated:** a scripted stand-in answer, not a real AI answer. **Simulator:** Apple's iPhone emulator on a Mac.
  **Physical device:** a real iPhone or Android phone.
- **Main:** the repository's release branch. Work happens on development branches and reaches `main` only by merge.

---

## 1. Standing requirements and restrictions

These hold until the founder changes them in writing. A new session must follow them without being told again.

| # | Requirement | Where it is enforced or recorded |
|---|---|---|
| R-1 | **No merge into `main`, no public deployment, no store upload and no change to a hosted database without the founder's approval.** No branch is deleted without approval. | `CLAUDE.md` ("Rules that are never negotiable"); `docs/operations/DEPLOY_RUNBOOK.md` |
| R-2 | **Both AI assistants stay off for public members.** The fitness coach is closed to the public by the flag `ai_coach_public` (off); Biblical AI by the flag `biblical_ai` (off). Missing or unreadable means off. Only accounts on the founder-only tester list can reach live AI. | `docs/engineering-handoff/AI_SYSTEMS.md`; `docs/phase-4/ACCEPTANCE-REPORT.md` section 22, decision 4 |
| R-3 | **Payments are off.** No live billing, no store products, no charges. Stripe live mode is refused unless `STRIPE_LIVE_APPROVED=true`, which only the founder may set. | `CLAUDE.md`; `docs/MOBILE_BILLING.md`; `docs/operations/BILLING_GO_LIVE_RUNBOOK.md` |
| R-4 | **Prices never change without the founder's written approval.** Free $0; Pro **$24.99/month** and **$149.99/year**. | `src/lib/domain/plans.ts` (`APPROVED_PRO_PRICE_CENTS`); `docs/MEMBERSHIPS.md` |
| R-5 | **Spending caps are never raised without the founder's approval, and no new expense is taken on without it.** Current caps: the app-wide AI budget is **$100 a month** (fixed); each paid member's AI budget is **$1.90 a month, with $0.30 reserved for advanced study**; the paid-evaluation cap is **$41**. Engineering does not propose raising the $100 cap: the scalable design in section 2 is the answer to growth. | `src/server/services/ai-budget.ts`; `.env.example`; `docs/phase-5/APP-WIDE-AI-BUDGET.md`; `docs/phase-5/BUDGET-CALCULATOR.md` |
| R-6 | **No paid AI evaluation without the founder's approval of that run and a spending cap for it.** Every paid run goes through a protected approval step and a ledger that stops at its cap. | `docs/phase-5/BUDGET-CALCULATOR.md`; `docs/phase-5/PROGRESS.md` (4 and 7 December 2026) |
| R-7 | **2D only.** Exercise demonstrations use one original 2D character. No 3D models. | `docs/EXERCISE_DEMOS_2D.md` |
| R-8 | **The black-and-gold dark identity stays primary.** The gate imagery, the gold-on-black palette, the Latin cross for Faith and the brand are preserved. A light appearance may be evaluated and recommended, but nothing is redesigned without the founder's approval. | `docs/design/DESIGN_SYSTEM.md`; `src/app/globals.css`; `CLAUDE.md` |
| R-9 | **Christ-centred, conservative evangelical theological direction.** Scripture is the final authority; Christ and the gospel are central; where faithful Christians differ, the main views are explained fairly. The app's framework is written in its own words. | `docs/biblical-ai/FRAMEWORK.md` (generated from `src/lib/biblical-ai/framework.ts`); `docs/biblical-ai/PRODUCT_DECISIONS.md` D-17 to D-21 |
| R-10 | **Scripture is the Berean Standard Bible (BSB) text, never typed by hand and never reworded.** Quotations are checked against the BSB files. | `public/bible/bsb/`; `src/data/bsb-passages.json`; `docs/SCRIPTURE.md` |
| R-11 | **Medical boundaries for the fitness AI.** It gives general fitness and nutrition guidance only. Urgent warning signs get a fixed safety notice first; eating-disorder signs, a member under 18, pregnancy, medication, a medical condition and similar cases get careful replies and a referral to a professional. No verse is added to a safety, medical or eating-disorder reply. These texts await a licensed clinician's review. | `docs/phase-4/COACH-SAFETY-SCREEN.md`; `docs/phase-5/SAFETY-ARCHITECTURE.md`; `docs/phase-2/ACCEPTANCE-REPORT.md` section 2 |
| R-12 | **Never fabricate.** No invented studies, statistics, citations, test results, device tests, sandbox purchases or live calls. Every figure is labelled measured, projected or estimated. | `CLAUDE.md` ("Report honestly") |
| R-13 | **Simulated content is labelled as simulated.** The preview's AI answers say they are simulated. Unfinished features are never shown as finished. "Implemented", "simulated", "tested in the Simulator" and "tested on a physical device" are never confused. | `docs/PREVIEW.md`; `docs/phase-5/FOUNDER-TEST-GUIDE.md` |
| R-14 | **Health and faith data are sensitive.** Every AI path checks the member's consents, and the database enforces them too. Member data never goes to a provider without the matching consent. | `CLAUDE.md`; `docs/engineering-handoff/AI_SYSTEMS.md` |
| R-15 | **Never weaken, skip or delete a test to get a pass.** Find the root cause. | `CLAUDE.md` |
| R-16 | **No autonomous agent changes production code, issues refunds, reads sensitive member information or deploys without the founders' authorisation.** (Founder instruction, December 2026.) | This record |
| R-17 | **No Phase 10 work without the founder's approval.** | Section 6 below |
| R-18 | **While an independent review is under way, the snapshot under review is not changed.** (Founder instruction, December 2026.) | This record |
| R-19 | **No secrets** in code, commits, logs, test files or chat. A secret scan (gitleaks) runs in CI on the full history, and staged changes are scanned before committing. | `CLAUDE.md`; `.gitleaks.toml`; `.github/workflows/ci.yml` |
| R-20 | **Quality, biblical faithfulness, member safety, privacy, reliability and sustainability come before speed.** (Founder instruction, December 2026.) | This record |
| R-21 | **A pending web-framework dependency upgrade is not merged while its tests fail.** Reproduce a failure before correcting it. (Founder instruction, December 2026.) | `docs/NEXT16_UPGRADE_EVALUATION.md` |

---

## 2. Approved decisions log

"Founder" means approved by the founder in writing. "Engineering" means engineering's choice, open to the founder's
overrule. Dates are when the decision was made.

### Memberships, prices and payments

| Date | Decision | Who approved | Where it is implemented | Detail |
|---|---|---|---|---|
| 2026-10-26 | Two memberships for new customers: Free and Pro All Access. Legacy Plus kept only for existing subscriptions | Founder | `src/lib/domain/plans.ts`, `src/lib/domain/membership.ts` | `docs/MEMBERSHIPS.md` |
| 2026-11-27 | Pro **$24.99/month**, **$149.99/year** (replaced earlier price points; history in the detail document). Existing subscribers keep their price | Founder | `src/lib/domain/plans.ts` (`APPROVED_PRO_PRICE_CENTS`) | `docs/MEMBERSHIPS.md`; `docs/pro/PRICING_UPDATE_2026-11-27.md` |
| December 2026 | **Payments direction:** Apple In-App Purchase through RevenueCat for the iPhone launch; Google Play Billing through RevenueCat later; Stripe kept for possible future web subscriptions. Existing payment code is kept. Payments stay off | Founder | Store billing: `src/server/services/store-billing.ts`, `src/lib/billing/revenuecat.ts`, webhook `src/app/api/revenuecat/webhook/route.ts`; Stripe: `src/server/services/billing.ts` | `docs/MOBILE_BILLING.md`; Phase 7 in section 6 |
| December 2026 | Payments work (Phase 7) is deferred until after Phase 9 and the independent review | Founder | Nothing switched on | Section 6 |

**What was checked about Apple's rules (13 December 2026).** Against the text of Apple's App Review Guidelines marked
"Last Updated October 16, 2026": section **3.1.1** (In-App Purchase: unlocking features or subscriptions inside the
app must use in-app purchase), **3.1.2** (Subscriptions), **3.1.3(b)** (Multiplatform Services: a subscription bought
elsewhere may be used in the app under conditions) and **4.2** (Minimum Functionality: an app must be more than a
repackaged website). **Not verified:** rules that apply only in particular countries or storefronts (for example, links
to outside purchase in some regions), Google Play's current billing policy text, and RevenueCat's current terms and
fees. These must be checked from the official sources before Phase 7 starts.

### AI money and limits

| Date | Decision | Who approved | Where it is implemented | Detail |
|---|---|---|---|---|
| 2026-12-03 | Live AI testing is founder-only, with a tester list and a spending cap presented before any paid request | Founder | Live-AI tester gate (migration 107, local and test databases only) | `docs/phase-4/ACCEPTANCE-REPORT.md` section 22 |
| 2026-12-04 | Stage B paid evaluation authorised with a maximum of $24; the old evaluation workflow's automatic trigger retired; every future paid run needs its own approval | Founder | Evaluation ledger and protected workflow | `docs/phase-5/PROGRESS.md` (4 December, evening) |
| 2026-12-07 | Up to **$41** more for the rest of Phase 5's evaluations (the evaluation cap) | Founder | Evaluation ledger caps | `docs/phase-5/PROGRESS.md` (7 December); `docs/phase-5/BUDGET-CALCULATOR.md` |
| 2026-12-09 | Paid member AI budget **$1.90 a month** (was $1.40), **with $0.30 reserved for advanced study** (the hold taken before a deep study runs) | Founder | `AI_MEMBER_MONTHLY_BUDGET_USD`; `BIBLE_STUDY_LARGER_HOLD_MICROS` | `docs/phase-5/ECONOMICS-UPDATE-2026-12-09.md` sections 1 and 7 |
| 2026-12-09 | Build a **scalable app-wide AI budget** with admin controls, hard limits and an emergency stop, but **activate no higher spending limit**. Today the fixed **$100 a month** applies | Founder | `src/server/services/ai-budget.ts`; admin page `src/app/(app)/admin/ai-budget/page.tsx`; migration 112 (test database only) | `docs/phase-5/APP-WIDE-AI-BUDGET.md` |
| 2026-12-10 | Biblical AI passage planner on by default in local development and evaluation runs only; off in production builds | Founder | `BIBLICAL_AI_PASSAGE_PLANNER` | `docs/biblical-ai/RETRIEVAL.md` |
| 2026-12-14 | **Founder live AI testing built and off.** A separate founder-only way to try the AI Coach and Biblical AI with real answers before members get them: administrator with two-step sign-in, on the tester list, not a demo account, and holding an approval it made itself. Its own hard total, daily cap, end date and per-request holds, inside the app-wide AI budget; the emergency stop and **Stop now** cover it. Members, prices and every member or app-wide limit are unchanged. The deployment ceiling `FOUNDER_AI_TEST_MAX_USD` is **0 (off)** and there is no approval, so it answers nothing live; no live request has been made through it | Engineering (built under the 2026-12-03 founder-only decision; using it needs the pending approval below) | `src/server/services/founder-ai-test.ts`; `src/lib/ai/founder-test.ts`; admin page `src/app/(app)/admin/ai-live/page.tsx`; `supabase/migrations/20261214000134_founder_ai_testing.sql` | `docs/phase-5/FOUNDER-LIVE-TESTING.md` |

**Why the $100 cap is not raised.** The fixed $100 covers about 52 Pro members at the full $1.90 allowance
(ESTIMATED: $100 ÷ $1.90). That is far below the goal of about **1,000 paying subscribers by the end of 2027**
(PROJECTED goal, not a measurement). The answer is the scalable budget already built: when switched on, the monthly
limit grows with the number of paying members, but never above a hard cap the founder sets in the deployment, and
never below the fixed $100. Each member's own $1.90 limit, the shared allowances, the per-request ceilings, the
separation of paid, trial, admin and test accounts, the server-side checks and the emergency stop all stay in force.
Switching it on, and choosing the hard cap, is **PENDING FOUNDER DECISION**. How it behaves with real members at scale
is not yet measured (it has run only on test databases).

### Biblical AI

The full list, D-1 to D-23, is in `docs/biblical-ai/PRODUCT_DECISIONS.md`. The main ones:

| Date | Decision | Who approved | Where it is implemented | Detail |
|---|---|---|---|---|
| 2026-11-29 | **D-6:** no teacher material imported (no sermons, books, transcripts, photographs or biographies) | Founder | Database refuses teacher sources | `docs/biblical-ai/PRODUCT_DECISIONS.md` D-6 |
| 2026-11-29 | **D-13:** one assistant in its own voice; no teacher personas, profiles or modes; a teacher is never named or credited with a view unless the member asks | Founder | `src/lib/biblical-ai/answer.ts` | D-13 |
| 2026-11-28/29 | **D-15:** one chat with no categories; questions routed automatically | Founder | `src/lib/biblical-ai/` | D-15 |
| 2026-11-30 | **D-17:** the theological framework approved **on condition** of a qualified theologian's review of it and of the topic index. Biblical AI stays off until that review is done | Founder (conditional) | `src/lib/biblical-ai/framework.ts` → `docs/biblical-ai/FRAMEWORK.md` | D-17; `docs/biblical-ai/TOPIC_INDEX_REVIEW.md` |
| 2026-11-30 | **D-18:** church history may be described as a matter of record, never quoted | Founder | `src/lib/biblical-ai/prompt.ts` | D-18 |
| 2026-12-04 | **D-19:** marriage, sexuality and gender positions and the five safety and care requirements, subject to a theologian's review before public release | Founder | `framework.ts`, `prompt.ts` | D-19; `docs/biblical-ai/FOUNDER-DECISIONS-D19-D21.md` |
| 2026-12-04 | **D-20:** "modern" teacher means living or died in 1900 or later | Founder | `src/lib/biblical-ai/answer.ts` | D-20 |
| 2026-12-04 | **D-21:** creation and final-judgement positions, subject to a theologian's review before public release | Founder | `framework.ts`, `prompt.ts` | D-21 |
| 2026-12-12 | **D-22:** during an acute crisis, a study request shows crisis guidance first and no study is made | Founder (instruction) | `src/lib/biblical-ai/answer.ts`, `src/server/services/biblical-ai.ts` | D-22 |
| 2026-12-13 | **D-23:** deep questions and studies are confirmed on screen; the server still applies every limit | Accepted as designed (the document does not name who accepted it) | `src/server/services/biblical-ai.ts` | D-23 |
| 2026-11-27 | **D-1:** pricing unchanged at $24.99 / $149.99 for Biblical AI | Founder | `src/lib/domain/plans.ts` | D-1 |

### Product, identity and content

| Date | Decision | Who approved | Where it is implemented | Detail |
|---|---|---|---|---|
| 2026-11-04 | **2D only:** no 3D exercise models; one original 2D character for every exercise. 3D removed from the app, kept in git history | Founder | `src/lib/exercise-motion/` | `docs/EXERCISE_DEMOS_2D.md` |
| 2026-12-02 | Faith is part of the app for every member (the on/off switch removed); members are never required to do anything spiritual to use fitness features | Founder (Phase 2 directive) | Onboarding, profile, coach | `docs/phase-2/ACCEPTANCE-REPORT.md` section 2 |
| 2026-12-02 | Latin cross icon for Faith everywhere | Founder (Phase 2 directive) | `src/components/icons/latin-cross.tsx` | `docs/phase-2/ACCEPTANCE-REPORT.md` section 2 |
| 2026-12-02 | Biological sex asked as Male or Female, with the reason shown; existing answers kept, nothing assigned | Founder (Phase 2 directive) | Onboarding, settings, database check | `docs/phase-2/ACCEPTANCE-REPORT.md` section 2 |
| 2026-12-02 | Approvals A to G: meal photo stays off for members; OpenFreeMap as the first map provider; permanent achievements; Scripture accuracy on ranks; additive data checked; Biblical AI unchanged; roadmap | Founder | See detail | `docs/phase-2/ACCEPTANCE-REPORT.md` section 3; `docs/premium-ux/MAP-PROVIDERS.md` |
| 2026-12-03 | Weekly muscle volume counts strength and core sets only | Founder (core counting is engineering's reading, open to overrule) | Weekly volume calculation | `docs/phase-3/ACCEPTANCE-REPORT.md` section 17 |
| 2026-12-03 | Creatine is a supplement, not a steroid; medical and supplement protections kept | Founder | Coach safety screen | `docs/phase-4/ACCEPTANCE-REPORT.md` section 22, decision 6 |
| 2026-12-03 | Migration 107 on local and test databases only, never hosted | Founder | `supabase/migrations/20261203000107_ai_live_testers.sql` | `docs/phase-4/ACCEPTANCE-REPORT.md` section 22, decision 5 |
| 2026-12-04 | Correct safety problems first; finish every no-cost fix before any paid evaluation; automated evaluations only; public AI stays off | Founder | Safety rules and checks | `docs/phase-5/PROGRESS.md` (4 December) |
| 2026-12-12 | Phase 6 colour palette (design tokens) | Founder (Phase 6) | `src/app/globals.css` | `docs/design/DESIGN_SYSTEM.md` |
| 2026-12-14 | **Older Bible "Ask" helper retired (E-13b).** It no longer answers anything: every Bible question goes to Biblical AI, with its Scripture checks, crisis protections, consent, live-AI rule and spending limits. `/faith/ask` and its links carry the question or passage on to Biblical AI; a member's earlier helper conversations stay readable to them (read-only) and deletable by them, under the same owner-only access, retention, data download and account deletion. No member data deleted and no database change | Founder | `src/app/(app)/faith/ask/page.tsx`, `src/server/services/bible-helper-history.ts`; checks in `tests/unit/biblical-ai-entry-points.test.ts`, `tests/integration/bible-helper-retired.test.ts` | `docs/engineering-handoff/KNOWN_ISSUES.md` KI-04; `docs/engineering-handoff/AI_SYSTEMS.md` |

### Pending founder decisions

| Raised | Question | What the code does meanwhile | Detail |
|---|---|---|---|
| December 2026 | ~~**Retire the older Bible "Ask" helper (`/faith/ask`) and its links, or bring it up to Biblical AI's standard** (tracked as E-13b)~~ **Replaced by 2026-12-14 entry** (retired; see Product, identity and content) | Retired: answers nothing; history read-only | `docs/engineering-handoff/KNOWN_ISSUES.md` KI-04; `docs/legal-remediation/AI_OFF_WORDING_SWEEP.md` |
| 2026-12-14 | Approve, in writing, the tap-to-open door's exact behaviour (timing, how long it waits, accessibility, reduced motion) as `docs/OPENING.md` describes it | Built: the gate waits for a tap on the door | `docs/OPENING.md`; section 3 |
| 2026-12-09 | When to switch on the scalable app-wide AI budget, and its hard cap | Fixed $100 a month | `docs/phase-5/APP-WIDE-AI-BUDGET.md`; `docs/phase-5/ECONOMICS-UPDATE-2026-12-09.md` sections 6 and 7 |
| 2026-12-14 | **PENDING FOUNDER DECISION: approve the spending caps for founder live AI testing.** Requested: **$10.00** total, **$3.00** a day, for **30 days**, with a suggested first approval of **$2.00**; the deployment ceiling then set to at most the approved total. Nothing is approved yet | Ceiling 0 and no approval: founder testing answers nothing live, and the preview's answers stay simulated | `docs/phase-5/FOUNDER-LIVE-TESTING.md` ("Approval request") |
| November 2026 | Whether Free members get Biblical AI (D-2 gives Free 3 a day, settable to 0; an earlier decision says Free has no generative AI) | Biblical AI off for all members | `docs/biblical-ai/PRODUCT_DECISIONS.md` D-2; `docs/engineering-handoff/KNOWN_ISSUES.md` KI-05 |
| November 2026 | Routing measured below its 95% target (D-15, readiness gate G-24) | Biblical AI off | `docs/biblical-ai/READINESS.md` |
| 2026-12-02 | Confirm the three replaced rank passages and the Faith rank 9 caption | Replacements in place | `docs/phase-2/ACCEPTANCE-REPORT.md` section 3, D; `docs/MASTER-ENGINEERING-ROADMAP.md` |
| 2026-12-10 | Making the repository private | Repository is public | `docs/engineering-handoff/REPOSITORY_PRIVACY.md` |
| 2026-12-09 | The next paid evaluation of both assistants (and its cap) | No paid run | `docs/phase-5/PHASE-5-REPORT.md` |
| November 2026 | Retention of Biblical AI conversations (D-11) and privacy and terms wording (D-12) | Drafts only | `docs/biblical-ai/PRODUCT_DECISIONS.md` D-11, D-12 |

---

## 3. Approved designs and where they live

| Design | Status | Where it lives |
|---|---|---|
| **The opening (the Narrow Gate door, Matthew 7:13–14)** | **Tap-to-open door built at the founder's request; its exact behaviour is awaiting the founder's written approval.** Since 14 December 2026 (commits `1d53549d` and `d5adcade`) the gate waits with its door shut until the member taps the door or **Enter Narrow Gate**, and `docs/OPENING.md` describes that door as built: its timing, how long it waits, accessibility and reduced motion. No written approval of that exact behaviour is recorded yet (pending decisions, above). The last approved behaviour is the automatic opening (one cinematic gate, the BSB verse, **Enter Narrow Gate**, Skip, reduced-motion handling, no sound), recoverable from git with `docs/OPENING.md` as it was at commit `07ff1f5d`. The door must not be replaced by a generic static loading screen | `docs/OPENING.md`; `src/lib/opening.ts`; `src/components/common/gate-geometry.json`; `public/opening/`; `scripts/opening/render_gate.py`; tests `tests/unit/opening.test.ts`, `e2e/opening-gate.spec.ts` |
| **Native launch screen** | Plain black (`#090909`), handing straight to the opening, so there is only one gate | `docs/OPENING.md` ("The native launch screen"); `scripts/native/blank-splash.mjs` |
| **Design tokens and palette** (Phase 6, 12 December 2026) | Black-and-gold dark identity; colours with measured contrast ratios | `src/app/globals.css`; `docs/design/DESIGN_SYSTEM.md` |
| **Shared components** | Buttons, cards and other building blocks every screen uses | `src/components/ui/`; `docs/design/DESIGN_SYSTEM.md` |
| **Home backgrounds** | | `docs/design/HOME_BACKGROUNDS.md` |
| **Faith icon** | Latin cross, one gold outline | `src/components/icons/latin-cross.tsx` |
| **The 2D athlete** | One original black-and-gold figure drawn in code; working muscles glow gold | `src/lib/exercise-motion/athlete.ts`; `docs/EXERCISE_DEMOS_2D.md`; `docs/EXERCISE_ANIMATION_2D.md` |
| **Badges and ranks** | Badge art and rank Scripture captions | `docs/BADGE_ART_SPEC.md`; `docs/BADGES.md`; `docs/phase-2/SCRIPTURE-REVIEW.md` |
| **Onboarding** | A welcome and eight short steps ending in a review, then an honest plan summary | `docs/phase-2/ACCEPTANCE-REPORT.md` section 2 |
| **Memberships screen** | Free and Pro comparison | `src/lib/domain/membership.ts`; `docs/MEMBERSHIPS.md` |
| **Maps** | OpenFreeMap through MapLibre, full attribution; the app draws the route itself when the map can't load | `docs/premium-ux/MAP-PROVIDERS.md` |

Changing any approved design needs the founder's approval. Earlier versions stay recoverable from git.

---

## 4. Known limitations

Stated plainly so no one mistakes the app's state. Security weaknesses that are still open are tracked privately and
are not described here. The fuller public list is `docs/engineering-handoff/KNOWN_ISSUES.md`.

| Area | Limitation | Evidence |
|---|---|---|
| Biblical AI | **Passage retrieval is below its 90% target on every set measured so far**, including development sets. MEASURED: with the passage planner, 84–87% of key passages on the development, independent and blind E sets, and lower on others (for example 78.6% on set F); about 52–62% on those three sets without it; 91 of 227 (40%) on the last independent sealed check (9 December 2026, planner off). Retrieval is not the same as answer quality: answer accuracy averaged 3.79 against a 4.0 target in that check (MEASURED, AI-judged) | `docs/biblical-ai/RETRIEVAL.md`; `docs/phase-5/PROGRESS.md` (9 December, evening: set F); `docs/phase-5/STAGE-D-RESULTS.md` |
| Biblical AI | The answer keys and scores so far were written and judged by AI agents, not by theologians or pastors | `docs/biblical-ai/RETRIEVAL.md` (sets "written by a separate agent"); `docs/phase-5/results/BASELINE.md` (labels are not a clinician's or a theologian's); `docs/phase-5/STAGE-D-RESULTS.md` (judge model) |
| Fitness AI | In the same independent check the urgent safety notice came first for 17 of 20 urgent messages (MEASURED, target: all). Corrections since then are not yet re-measured live | `docs/phase-5/STAGE-D-RESULTS.md` |
| Both assistants | The crisis keyword rules catch only part of real-world wording and are not relied on alone; a second, AI-based check and clinical review are required before members get access | `docs/phase-5/SAFETY-REMEDIATION.md`; `docs/biblical-ai/PRODUCT_DECISIONS.md` D-22 |
| Older Bible helper | Retired on 2026-12-14: it answers nothing, and its address sends questions to Biblical AI. Members' earlier conversations with it are kept, read-only | Section 2, 2026-12-14 entry |
| Devices | **No physical-device testing yet.** Phone-only features have run in the iOS Simulator or not at all (GPS in the background, Apple Health, camera scanning, reminders, in-app purchase) | `docs/engineering-handoff/KNOWN_ISSUES.md` KI-02; `docs/production-consolidation/IPHONE_DEVICE_TESTING.md` |
| Hosting | Nothing is deployed for members. **No hosted backup and no hosted restore has ever been rehearsed**; the restore procedure has been rehearsed only on a local copy | `docs/engineering-handoff/KNOWN_ISSUES.md` KI-01, KI-10; `docs/operations/BACKUP_AND_RESTORE.md` |
| Payments | Built, tested only against local stand-ins; no store sandbox or Stripe test purchase recorded; not active | `docs/engineering-handoff/KNOWN_ISSUES.md` KI-11; `docs/MOBILE_BILLING.md` |
| Legal | **The Terms of Service and Privacy Policy are drafts awaiting counsel.** The minimum age and its enforcement are for counsel to confirm. Nothing has legal approval | `docs/LEGAL_REQUIREMENTS.md`; `docs/legal/TERMS_OF_SERVICE_DRAFT.md`; `docs/legal/PRIVACY_POLICY_DRAFT.md` |
| Professional reviews | None done yet: clinical, crisis services, theological, security penetration test, legal, exercise science (0 of 217 exercise demonstrations reviewed) | `docs/engineering-handoff/KNOWN_ISSUES.md` KI-12; `docs/engineering-handoff/FEATURE_INVENTORY.md` |
| AI budget | The fixed $100 a month would stop AI for everyone at roughly 52 Pro members using their full allowance (ESTIMATED); the scalable budget is built but off | Section 2 |
| Weekly report | On `main`, the weekly report job reaches only the first 500 eligible members. The fix is on the development branch (10 December 2026) and not yet merged. On both, nothing schedules the job yet, so members get reports on demand only | `docs/engineering-handoff/KNOWN_ISSUES.md` KI-08, KI-09 |
| Preview | The preview's AI answers are simulated, so it cannot show how the live assistants answer | `docs/PREVIEW.md` |
| Repository | The repository is public | `docs/engineering-handoff/REPOSITORY_PRIVACY.md` |
| Database outages | A server-side database read is given up after 8 seconds, and a failed read of the member's profile or of the main data of Home, Nutrition, Progress, Plan, Train and Coach now shows the "try again" page instead of an empty page (or onboarding). **Not yet covered:** secondary sections of those pages and the Faith pages (they can still show as empty during an outage), the member's plan (read as Free during an outage), other pages whose loaders throw their read error (the error page, a 500, after about 8 s), a friendly message in most server actions, database functions that only read but are called with POST (no time limit), and sign-in and file storage requests. The 8-second limit also applies to maintenance jobs and exports, with no way to lengthen it. Measured locally only, against a stand-in database that never answers (about 8.1 s to the "try again" page) | `docs/operations/RELEASE_ROLLBACK_AND_INCIDENTS.md` section 5 |
| Server memory | Fixed on the development branch, not yet merged or deployed: under continuous traffic the server kept most finished page renders until requests paused (about 95-110 KB per request) and ran out of a 1 GB heap in about 8 minutes. Now flat for 30 minutes at about 200-210 MB of live heap (29,384 requests, 0 errors). Measured locally only, on a busy shared machine, with a load mix that had no AI routes or AI-backed actions; not measured on hosted infrastructure. Keep the heap cap, restart on crash and an RSS alert | `docs/operations/RELEASE_ROLLBACK_AND_INCIDENTS.md` ("Server memory under sustained load"); `src/lib/abort-reason-stacks.ts` |

---

## 5. Rejected approaches and why

Only approaches the documents record as rejected or retired. Each stays recoverable from git unless noted.

| Date | Approach | Why it was turned down | Detail |
|---|---|---|---|
| 2026-11-04 | 3D exercise models (an anatomical 3D figure and its tooling) | Founder chose one original 2D character: lighter and more reliable on iPhone, consistent across exercises; the third-party 3D model is no longer shipped | `docs/EXERCISE_DEMOS_2D.md` section 1 |
| 2026-11-04 | 2.5D pre-rendered clips as the main demonstrations | Superseded by the 2D character; the clip pipeline stays only for future professional video and shows nothing until a clip is approved | `docs/EXERCISE_DEMOS_25D.md` |
| 2026-11-04 | Upgrading the web framework on the release candidate | Recommended "upgrade later, on its own branch"; not merged | `docs/NEXT16_UPGRADE_EVALUATION.md` |
| 2026-11-28/29 | Six study-area category cards in Biblical AI | Replaced by one chat with automatic routing (founder decision) | `docs/biblical-ai/PRODUCT_DECISIONS.md` D-15 |
| 2026-11-29 | Importing teachers' material; teacher personas, profiles or modes | Founder decided against: one assistant in its own voice, teaching from Scripture and the app's framework | D-6, D-13 |
| 2026-11-30 | Neural embedding search for Bible passages | Benchmarked: at most 0.3 points better with the planner, but a large native dependency and model on the server. Not retained; no embedding code remains | `docs/biblical-ai/EMBEDDINGS.md` |
| 2026-12-02 | An earlier AI-suggested wording for marriage, sexuality and gender | Not adopted, because doctrine is the founders' decision with a theologian, not engineering's | `docs/biblical-ai/FOUNDER-DECISIONS-D19-D21.md` (D-19) |
| 2026-12-02 | A switch to turn Faith off | Removed: Faith is part of the app for every member | `docs/phase-2/ACCEPTANCE-REPORT.md` section 2 |
| 2026-12-02 | "Prefer not to say" for biological sex in new answers | Removed (it is used for calorie estimates); existing answers kept and handled with a cautious midpoint estimate | `docs/phase-2/ACCEPTANCE-REPORT.md` section 2 |
| December 2026 | Fixed keyword rules as the only crisis safeguard | Four independent challenges showed them levelling off well below target; a second, AI-based check was added and clinical review is required | `docs/phase-5/PROGRESS.md` (4 December); `docs/phase-5/SAFETY-REMEDIATION.md` |
| December 2026 | Biblical retrieval "round 3" changes | No gain on blind sets (168 of 288 key passages against 169 before, MEASURED); not merged, kept as a patch | `docs/phase-5/BIBLICAL-RETRIEVAL-ROUND-3.md`; `docs/phase-5/retrieval-round-3-not-merged.patch` |
| December 2026 | Running the Biblical AI safety check at the same time as the answer | A crisis found by the check changes the answer's instructions, so a parallel answer would be paid for and thrown away | `docs/phase-5/HANDOFF-2026-12-12.md` section 9 |
| 2026-12-13 | A "confirmed" field sent with deep questions and studies | Would not add protection, since any client can send it; the server's own limits are what protect members (D-23) | `docs/biblical-ai/PRODUCT_DECISIONS.md` D-23 |
| December 2026 | A generic static loading screen in place of the Narrow Gate door | Founder requirement: the door experience stays | Section 3 |

---

## 6. Phase status

As of 13 December 2026.

| Phase | Subject | Status | Record |
|---|---|---|---|
| 1 | Premium experience pass | **Complete** | `docs/premium-ux/ACCEPTANCE-REPORT.md` |
| 2 | Christian identity, onboarding, Faith iconography, founder approvals A to G | **Complete** | `docs/phase-2/ACCEPTANCE-REPORT.md` |
| 3 | 2D exercise demonstrations | **Complete** | `docs/phase-3/ACCEPTANCE-REPORT.md` |
| 4 | The fitness AI coach | **Complete** | `docs/phase-4/ACCEPTANCE-REPORT.md` |
| 5 | Both AI assistants: evaluation, safety, costs | **Complete** | `docs/phase-5/PHASE-5-REPORT.md`; `docs/phase-5/HANDOFF-2026-12-12.md` |
| 6 | Design system and screens, with engineering items | **Complete** | `docs/design/DESIGN_SYSTEM.md`; git history of the development branch |
| 7 | Payments | **Deferred** until after Phase 9 and the independent review. Payments stay off | `docs/MOBILE_BILLING.md` |
| 8 | Functionality and reliability audit and fixes | **Complete** | `docs/biblical-ai/PRODUCT_DECISIONS.md` (D-22); git history |
| 9 | Security, AI security, privacy, performance and load, outage handling, backup restore, independent verification, full regression, and reconciling an independent review's findings (kept privately) | **In progress** | `docs/operations/`; this record |
| 10 | Not defined here | **Not started**, and not to be started without the founder's approval | — |

A new session should start by reading `CLAUDE.md`, then this record, then
`docs/production-consolidation/MASTER_ENGINEERING_REPORT.md` and `docs/engineering-handoff/KNOWN_ISSUES.md`.
