# Production readiness (10 December 2026)

This page says, for each release milestone, whether the app is ready and what blocks it. There are no percentage
scores. A milestone is **ready** only when every blocker listed for it is closed and checked. The issue IDs refer to
[KNOWN_ISSUES.md](./KNOWN_ISSUES.md) (`KI-nn`) and [SECURITY_AUDIT.md](./SECURITY_AUDIT.md) (`SEC-nn`).

**State of the code:** `main` = `d22dd87e` (merged 10 December; the same tree as the approved source `2fa01260`).
- Local checks on that tree:
  - Type check: pass
  - Lint: 0 errors, 0 warnings
  - Unit tests: 8,891 passed, 1 skipped
  - Integration tests: 928 passed, 1 skipped
  - Production build: pass
  - Secret scan: clean
- GitHub checks on `main`: CI, the Android build and the food database passed. In the iOS run, 4 of 5 jobs passed;
  the Simulator launch never got a macOS runner (infrastructure, KI-29). The BSB Scripture text workflow failed because
  the publisher's file no longer matches the pinned checksum (KI-14); nothing was published. The results are in
  [TESTING_AND_EVALUATION.md](./TESTING_AND_EVALUATION.md).

**State of the product:**
- Nothing is deployed.
- Payments are not live.
- Both AI assistants are off for members.
- Phase 6 has not started.

## 1. Verdict by milestone

| Milestone | Verdict | Blockers |
|---|---|---|
| Internal testing (the team, in the private web preview) | **Ready, web only.** The Codespaces preview runs the app with sample data. AI answers are simulated and labelled, except for accounts on the live-tester list. | None for the web preview. Make the repository private before inviting anyone else ([REPOSITORY_PRIVACY.md](./REPOSITORY_PRIVACY.md)). |
| TestFlight (internal testers) | **Not ready** | R-1 to R-4 |
| External beta (TestFlight external or Play closed testing, real people's data) | **Not ready** | R-1 to R-12 |
| App Store submission | **Not ready** | R-1 to R-16 |
| Google Play submission | **Not ready** | R-1 to R-12, R-17 to R-19 |
| Public paid launch | **Not ready** | all of the above, R-20 to R-26 |
| Public AI access (separate from launch) | **Not ready** | R-27 to R-32 |

The app can be launched **without** the AI assistants: they are behind flags that fail closed. That is the shortest
route to a paid launch, and it removes the largest risk. Whether the founder wants that is a decision
([CONSULTATION_AGENDA.md](./CONSULTATION_AGENDA.md) question 1).

## 2. Blockers

### For TestFlight
| ID | Blocker | Evidence | Effort |
|---|---|---|---|
| R-1 | A hosted staging deployment: hosting, a Supabase project with all 101 migrations, environment variables and the storage buckets. | KI-01; `docs/STAGING_ENVIRONMENT.md`, [ARCHITECTURE.md](./ARCHITECTURE.md) §9 | 3–5 days |
| R-2 | The native shells pointed at staging: set `CAP_SERVER_URL`, then build and sign. | KI-01 | 1 day |
| R-3 | Apple Developer Program enrolment, signing certificates and profiles, and the `testflight` environment secrets. These could not be checked from here (403 on environments and secrets). | `.github/workflows/ios.yml` | 1–2 days, plus Apple's waits |
| R-4 | A first on-device smoke test on one iPhone, following `docs/device-testing/DEVICE_TEST_SCRIPT.md`. | KI-02 | 2–3 days |
| R-4a | The iOS workflow's Simulator launch passing on `main`. It has not run on the current code because GitHub supplied no macOS runner (twice). | KI-29 | under an hour, once a runner is available |

### For any beta with real people's data
| ID | Blocker | Evidence | Effort |
|---|---|---|---|
| R-5 | Hosted backups and one restore drill | KI-10, SEC-02 | 1–2 days |
| R-6 | CAPTCHA switched on (the code exists) | SEC-03 | 0.5 day |
| R-7 | A scheduler for the weekly-report and maintenance routes | KI-09 | 0.5–1 day |
| R-8 | Error alerting: today errors are only written to the log | SEC-12 | 1–2 days |
| R-9 | The browser suite in CI | KI-15 | 2–3 days |
| R-10 | The device test script completed on at least one iPhone and one Android phone, including GPS, Health and camera | KI-02 | 1–2 weeks |
| R-11 | A privacy policy and terms reviewed by a lawyer, covering health data and the Christian content. The drafts carry `[ATTORNEY REVIEW]` notes. | `docs/legal/PRIVACY_POLICY_DRAFT.md`, `TERMS_OF_SERVICE_DRAFT.md`, `LEGAL_REVIEW_CHECKLIST_2026-11-23.md` | external |
| R-12 | Account deletion and data export checked on the hosted environment, not only locally | [FEATURE_INVENTORY.md](./FEATURE_INVENTORY.md) §9 | 1 day |

### For the App Store
| ID | Blocker | Evidence | Effort |
|---|---|---|---|
| R-13 | The Pro products created in App Store Connect at **$24.99 a month and $149.99 a year**, mapped in RevenueCat, and one sandbox purchase, renewal and cancellation done on a device. | KI-11, KI-22 | 2–4 days |
| R-14 | App Privacy answers and HealthKit usage descriptions that match what the app actually reads. Access is read-only: steps, sleep, heart rate, HRV and respiratory rate. | [FEATURE_INVENTORY.md](./FEATURE_INVENTORY.md) §5 | 1 day |
| R-15 | Whether the iOS WebView's data is backed up, checked on a device | KI-21, SEC-10 | 0.5 day |
| R-16 | A check of the current App Review Guidelines on health and medical claims, AI-generated content and subscriptions (Apple's rules change; check the live guidelines, not these notes) | — | 1 day |

### For Google Play
| ID | Blocker | Evidence | Effort |
|---|---|---|---|
| R-17 | The Health Connect permissions declaration and the Data safety form | [FEATURE_INVENTORY.md](./FEATURE_INVENTORY.md) §5 | 1 day |
| R-18 | Play Billing products at the approved prices, mapped in RevenueCat, with a test purchase | KI-11 | 2–3 days |
| R-19 | Play Console's current testing requirements for this account type, checked before the first production release (Google has required a closed test with a minimum number of testers for some new personal accounts; confirm in the Console). | — | external wait |

### For a public paid launch
| ID | Blocker | Evidence | Effort |
|---|---|---|---|
| R-20 | Live payments approved by the founder: the live Stripe key with `STRIPE_LIVE_APPROVED`, webhooks registered, and store server notifications pointed at production | SEC-13, `docs/production-consolidation/PAYMENT_VERIFICATION.md` | 2–3 days |
| R-21 | A production environment separate from staging, plus a rollback and incident plan rehearsed once | `docs/operations/RELEASE_ROLLBACK_AND_INCIDENTS.md` | 3–5 days |
| R-22 | A load test on staging that includes writes. The 10 December local test read data only. | [TECHNICAL_DEBT.md](./TECHNICAL_DEBT.md) item 14 | 2–3 days |
| R-23 | A penetration test of the hosted app | SEC summary | external |
| R-24 | The dependency advisories reviewed (dev only today) and Dependabot updates triaged | KI-16, KI-17 | 1 day |
| R-25 | Signed-out rate limits keyed on a trusted client address | SEC-11 | 0.5 day |
| R-26 | Repository made private, or an explicit decision to keep it public | KI-13 | 0.5 day |

### For public AI access (in addition)
| ID | Blocker | Evidence | Effort |
|---|---|---|---|
| R-27 | Stage F run with the founder's approval ($17.90 expected, $19.80 at most) and its targets met. Neither assistant meets its targets on independent cases today. | KI-03, [AI_SYSTEMS.md](./AI_SYSTEMS.md) | run: 1 day; fixes: unknown until the results |
| R-28 | ~~The older Bible "Ask" helper removed, or given the model safety check~~ Done 14 December 2026: retired, questions go to Biblical AI | KI-04 | done |
| R-29 | The Free plan's Biblical AI allowance decided and made consistent | KI-05 | 0.5 day after the decision |
| R-30 | A per-request cost ceiling for Biblical AI | KI-07 | 1 day |
| R-31 | The app-wide AI budget set for the expected membership: scaled mode and a hard cap | KI-06 | 0.5 day plus a founder decision |
| R-32 | Professional review: a clinician and a crisis-services professional for every emergency, crisis and calorie text, and a theologian for the Biblical AI | KI-12 | external |

## 3. Scaling

All of the figures here are **projections** from [FINANCIAL.md](./FINANCIAL.md) §9 and the economics documents. No
hosted load has ever been measured.

| Paying members | What breaks or must change first | Projected monthly operating cost (expected AI, infrastructure basis A) |
|---|---|---|
| 100 | The $100 app-wide AI budget is used up at about 130 members at expected use (52 at full allowance): set scaled mode first (KI-06). Backups and alerting must exist. Everything else fits a single small hosted database. | about $251 (stress case about $351) |
| 1,000 | The weekly report job stops reaching members past the 500th Pro member (KI-08). The AI budget must be scaled. Signed-out rate limits need a trusted address (SEC-11). A support process and an on-call person are needed. | about $1,779 (stress about $2,994) |
| 10,000 | The weekly job must be batched and parallel. Database connection pooling and query review are needed: pages, actions and services each query the database directly ([TECHNICAL_DEBT.md](./TECHNICAL_DEBT.md) §5). AI spend of about $4,600 to $18,800 a month needs the hard cap. Monitoring and alerting become essential. | about $14,714 (stress about $28,923) |

**The largest unresolved assumption is the cost of infrastructure.** Basis A ($1 a member plus fixed plans) gives
$10,113 a month at 10,000 members; a bottom-up list-price basis gives $204 to $878. Store fees (15% or 30%) and
refunds come on top of every figure above.

## 4. Remediation effort

These are **estimates, not measurements.** Assumptions:
- One experienced full-stack engineer who knows Next.js, Supabase and Capacitor.
- Tests are written with each change.
- No product redesign.
- Apple and Google review waits, and the time of lawyers, clinicians, theologians and penetration testers, are not
  included.

| Goal | Engineering effort | Plus external |
|---|---|---|
| TestFlight build for the team (R-1 to R-4) | 1.5–2.5 weeks | Apple enrolment and processing |
| External beta (R-5 to R-12) | +3–4 weeks | legal review of the privacy policy and terms |
| Store submissions without AI (R-13 to R-19) | +2–3 weeks | store review cycles |
| Paid launch without AI (R-20 to R-26) | +2–3 weeks | penetration test |
| **Subtotal: paid launch with AI off** | **about 8.5–12.5 engineer-weeks** | |
| Public AI (R-27 to R-32) | +1–2 weeks, plus whatever Stage F finds | professional reviews; possibly further paid evaluation |

Debt that does not block launch (the `answer.ts` size, duplicated crisis texts, retired code, data-access patterns)
is costed separately in [TECHNICAL_DEBT.md](./TECHNICAL_DEBT.md) §10.
