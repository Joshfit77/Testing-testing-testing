# Master engineering roadmap

Updated 3 December 2026, at the end of Phase 3. This is the one place that says where the work stands, what is
waiting on someone outside engineering, and what has not been started.

**How to read the status words.** *Done*: built, tested and on the development branch. *Built, switched off*: the
code exists and members cannot reach it. *Draft*: written by engineering for someone qualified to review. *Not
done*: nobody has done it. An external review is never marked done here unless the person who did it is named.

## 1. Where the work stands

| Work | Status | Record |
|---|---|---|
| Production consolidation (one code line, security and billing fixes) | Done on its branch; merging to `main` is the founders' decision | `docs/production-consolidation/MASTER_ENGINEERING_REPORT.md` |
| Biblical AI | Built, switched off for members | `docs/biblical-ai/READINESS.md` |
| Private preview (GitHub Codespaces, test data, simulated AI) | Running | `docs/PREVIEW.md` |
| Phase 1: premium application refinement | Done (checkpoint `15d621b1`) | `docs/premium-ux/ACCEPTANCE-REPORT.md` |
| Phase 2: Christian identity, professional onboarding, Faith iconography, and founder approvals A to G | Done on the development branch; not merged, not deployed | `docs/phase-2/ACCEPTANCE-REPORT.md` |
| **Phase 3: realistic 2D exercise demonstrations (anatomical athlete, audit of all 217 exercises, muscle review, player, room for filmed video, measured performance)** | **Done on the development branch; not merged, not deployed. Reviewed by engineering only: no exercise professional has reviewed any of it (section 3, item 11)** | `docs/phase-3/ACCEPTANCE-REPORT.md` |

Nothing has been merged into `main` or deployed to production, and no production database has been changed.

## 2. The founders' decisions of 2 December 2026

| | Decision | What engineering did | What still waits on someone else |
|---|---|---|---|
| A | Meal photo: keep it built, on in the preview, off for members; promise it nowhere while unavailable | Membership screens no longer promise it; the wording returns by itself when the feature is released | Intellectual-property counsel's review (section 3, item 1) |
| B | Maps: OpenFreeMap approved as the first provider | Recorded as the approved provider; provider is one setting; attribution shown in full; third-party requests documented; privacy wording drafted | Counsel's review of the wording, and checks on real phones (items 2 and 7) |
| C | Achievements: permanent once earned | Stored once earned, with safeguards, a tested migration and a backfill | Applying the migration to production (item 9) |
| D | Scripture beside achievements and ranks: accurate and in context | Every caption is now an exact quotation or plainly the app's own words; duplicates and the Faith rank 9 caption corrected | The founders' confirmation of four choices, and a theological reviewer's view of the points left open (item 4) |
| E | Additive analysis: verify, never fabricate, list what needs review | Classes checked against the regulatory lists; every claim tied to a source; the list for a reviewer written | A qualified reviewer (item 5) |
| F | Biblical AI: preserve, keep off, document D-19 to D-21 | Nothing changed; the three decisions set out for the founders | The decisions themselves, the theological review and a live evaluation (item 3) |
| G | Do the in-scope work; record outside dependencies here; mark no outside review as done | This document | Everything in section 3 |

## 3. Waiting on people outside engineering

None of these is done. Each row says what it blocks and what has been prepared.

| # | What is needed | Who | Blocks | Prepared by engineering | Status |
|---|---|---|---|---|---|
| 1 | Freedom-to-operate review of Meal photo | A patent attorney | Releasing Meal photo to members | `docs/premium-ux/MEAL-PHOTO-IP-REVIEW.md` (a research aid, not an opinion) | **Not done** |
| 2 | Review of privacy-policy wording: map requests to OpenFreeMap, biological sex, awards that stay earned, unfinished questionnaires, and whether the policy should still mention meal photos | Privacy counsel | Switching the street map on in production; publishing a new policy version | `docs/phase-2/PRIVACY-DISCLOSURES-DRAFT.md` (draft, with questions) | **Not done** |
| 3 | Biblical AI: decisions D-19, D-20, D-21; review of the framework, the topic index and live answers; Biblical AI in the privacy policy and Terms | The founders with a qualified theologian; counsel for the policy | Switching Biblical AI on for members | `docs/biblical-ai/FOUNDER-DECISIONS-D19-D21.md`, `docs/biblical-ai/READINESS.md` | **Not done** |
| 4 | Confirmation of the rank Scripture choices (three replaced passages, the new Faith rank 9 caption) and a view on seven points left open | The founders; a theological reviewer | Nothing in the preview; it should be settled before public release | `docs/phase-2/SCRIPTURE-REVIEW.md` | **Not done** |
| 5 | Review of additive classes and of the 22 health statements covering 48 additives; review of the Food IQ method | A food scientist, registered dietitian or regulatory-affairs specialist | Showing the Food IQ rating in production; confidence in the ingredient notes | `docs/phase-2/ADDITIVE-REVIEW.md`, `docs/FOOD_IQ_METHOD.md`, `docs/ADDITIVE_EVIDENCE_SOURCES.md` | **Not done** |
| 6 | Approval to spend on a live AI evaluation | The founders | A live check of the coach's revised instructions (Phase 2) and of Biblical AI's final wording. All AI in the preview is simulated | `docs/LIVE_AI_TEST_PLAN.md`, `docs/biblical-ai/RUN_LIVE_EVAL.md` | **Not authorised** |
| 7 | Testing on real phones | Someone with an iPhone and an Android phone and the installed app | Production release; the street map in production; any statement about how smoothly the exercise demonstrations play, or what they cost in battery, on a phone | Checklists: `docs/premium-ux/MAP-PROVIDERS.md` (map), `docs/production-consolidation/IPHONE_DEVICE_TESTING.md`, `docs/production-consolidation/ANDROID_DEVICE_TESTING.md`; Phase 2 additions in its acceptance report; for the demonstrations, what was measured without a phone and what was not is in `docs/animation/PERFORMANCE.md` | **Not done** |
| 8 | Accounts and services: Apple Developer, Google Play, production Supabase, hosting, RevenueCat, Stripe, an AI provider key | The founders | Any release | `docs/production-consolidation/FOUNDER_ACTION_ITEMS.md` | See that document |
| 9 | Approval to change the production database (three Phase 2 migrations and the awards backfill, after the earlier ones; one Phase 3 migration that makes room for reviewed exercise media) | The founders | Releasing Phase 2; adding filmed or licensed exercise media in production (the Phase 3 demonstrations themselves need no database change) | `docs/phase-2/DATABASE.md` (order of release, backup, rollback, rehearsal results); `docs/animation/EXERCISE_MEDIA_ARCHITECTURE.md` | **Not run on any hosted database** |
| 10 | OpenFreeMap has no contract and no uptime promise | Nobody to ask; a risk to watch | Nothing: the route is drawn without it | Exit route (self-hosted map file) in `docs/premium-ux/MAP-PROVIDERS.md` | Accepted by decision B |
| 11 | Review of the exercise demonstrations and the muscle lists: all 217 animations (technique as drawn, the limits stated under 18 of them, the 12 corrected) and the 45 exercises whose muscle lists changed | A qualified exercise professional: a certified strength and conditioning coach, physiotherapist or exercise scientist | Describing the exercise library, or any part of it, as professionally reviewed or validated. The app says under each demonstration that no qualified coach has reviewed it, and that wording stays until this is done | `docs/animation/PHASE3_EXERCISE_INVENTORY.md` (every exercise, verdict and finding), `docs/animation/PHASE3_MUSCLE_REVIEW.md` (every change, its source, and what to check first) | **Not done: 0 of 217 reviewed by a qualified person** |
| 12 | A decision on whether cardio, conditioning and mobility sets should keep counting toward weekly muscle volume in the training review and the muscle map | The founders | Nothing in the preview. Until it is decided the count errs slightly toward over-counting | `docs/animation/PHASE3_MUSCLE_REVIEW.md`, "A side effect to decide on: weekly set counting" (engineering recommends counting strength sets only) | **Not decided** |
| 13 | A go-ahead to move the preview branch (`claude/narrow-gate-biblical-ai`) forward to Phase 3. Work in this phase was allowed onto the development branch only | The founders | The existing codespace showing Phase 3: until then it shows Phase 2. Phase 3 can already be opened in a codespace made from the development branch | `docs/phase-3/ACCEPTANCE-REPORT.md`, section 15 | **Waiting** |
| 14 | A go-ahead to allow two made-up test values in the secret scan's allowlist (a test of the preview's waiting page, written on 1 December, uses them to check that no key is ever shown) | The founders | Nothing in the app or the preview. One job of the CI check on GitHub stays red until then | `docs/phase-3/ACCEPTANCE-REPORT.md`, section 9, "On GitHub" | **Waiting** |

## 4. Not started

Each of these needs the founders' authorisation before any work begins. They are named here as the founders named
them; no scope has been written.

| Phase | Depends on, as known today |
|---|---|
| Advanced Fitness AI | Item 6 (a live evaluation costs money) |
| Membership redesign | Items 1 and 5 affect what a membership may promise |
| Payment integration (RevenueCat and Stripe) | Item 8 |
| Production release | Items 2, 7, 8 and 9 at the least; item 3 only if Biblical AI is to be part of it |

## 5. Standing rules

- No merge into `main`, no production deployment and no production database change without the founders' approval.
- No paid service, paid AI run or new subscription without the founders' approval.
- The preview holds test data only. Its AI answers are simulated and say so.
- Pro stays at $24.99 a month and $149.99 a year.
