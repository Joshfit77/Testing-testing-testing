# Executive summary: Narrow Gate Fitness engineering handoff (prepared 10 December 2026 for 12 December)

**For:** Todd and Jon (reviewing engineers), the founder, Joshua and John.
**Code reviewed:** `main` = `d22dd87ee7db3a1426777d4159ca3a2e2d86b93e`. That is the merge commit of pull request 14,
merged with the founder's approval on 10 December. Its tree is identical to the approved source `2fa01260`, all
1,137 development commits are preserved, and no branch was deleted or rewritten.
**Method:**
- Five parallel code reviews (architecture, feature inventory, security, AI systems, code quality and costs). The lead
  author checked their key claims against the code.
- A full local test run.
- The GitHub checks on `main`.
- No paid evaluation was run, nothing was deployed, and no production data exists to change.

## The short version

1. **A large, well-tested codebase that has never run anywhere real.**
   - The app has a substantial set of features: training, running, nutrition, health, Faith, two AI assistants, and
     Free/Pro billing.
   - It is backed by 8,891 unit and 928 integration tests that pass, plus a browser suite.
   - But there is no hosted deployment, no test on a real phone, and no transaction with a real payment provider.
     Everything "verified" is verified locally.
2. **Security engineering is careful for a pre-launch app.**
   - The review found no Critical or High code issue: RLS is on all 131 tables, every definer function pins
     `search_path`, admin needs a second factor, and the billing webhooks re-read the provider.
   - The two High items are operational: the repository is public, and there are no backups.
   - This is a static review by one reviewer. It is **not** a penetration test and not proof of security.
3. **Neither AI assistant is ready for members, and both are switched off.**
   - On independent sealed cases (Stage D), Biblical AI found 40% of key passages against a 90% target.
   - The coach put the urgent notice first in 17 of 20 urgent messages.
   - The fixes since then are unmeasured live. The final evaluation (Stage F) is built and rehearsed but **not run**;
     it needs the founder's approval ($17.90 expected, $19.80 at most).
   - A third AI path, the older Bible "Ask" helper, had weaker safety than the two assistants; it was retired on 14
     December 2026 and its questions now go to Biblical AI (KI-04, closed).
4. **The shortest route to a paid launch is with AI off.** That is estimated at about 8.5 to 12.5 engineer-weeks plus
   external reviews ([PRODUCTION_READINESS.md](./PRODUCTION_READINESS.md) §4). Public AI needs Stage F, further fixes
   and professional review on top.
5. **Costs are small today and modelled, not measured, at scale.**
   - Nothing is paid except AI evaluation credit: $20.83 committed under the $41 authorization, plus about $13.03 for
     Stage B before it.
   - The live $100 app-wide AI budget would pause AI for everyone at about 130 Pro members ([FINANCIAL.md](./FINANCIAL.md)).

## Launch blockers (top 10, in order)

| # | Blocker | Where |
|---|---|---|
| 1 | No hosted staging or production environment; the native apps have no server to load | KI-01, R-1/R-2 |
| 2 | No device testing at all | KI-02, R-4/R-10 |
| 3 | No backups and no restore drill | KI-10 |
| 4 | Payments never exercised against a real provider; store products not configured | KI-11 |
| 5 | Nothing calls the scheduled jobs; the weekly report job stops at 500 members | KI-08, KI-09 |
| 6 | Browser suite not in CI (CI job added 11 December 2026, not yet run on GitHub); error alerting not wired | KI-15, SEC-12 |
| 7 | CAPTCHA off while sign-ups are unlimited | SEC-03 |
| 8 | Legal review of the privacy policy and terms (health data) not done | R-11 |
| 9 | For AI: below target on independent cases; Stage F not run; the older helper; Free allowance contradiction; no Biblical per-request ceiling; the $100 budget | KI-03 to KI-07 |
| 10 | No professional review (clinical, crisis, theological, legal, penetration test) | KI-12 |

## Security findings by severity

0 Critical · 2 High (operational) · 4 Medium · 7 Low · 10 Informational. The detail is in
[SECURITY_AUDIT.md](./SECURITY_AUDIT.md).

- **High:** the repository is public (SEC-01); no hosted backups or restore drill (SEC-02).
- **Medium:**
  - CAPTCHA off, with Supabase Auth reachable directly (SEC-03).
  - Free AI allowance plus unlimited sign-ups could drain the shared AI budget once AI opens (SEC-04).
  - Session cookie readable by scripts; accepted, and the strict CSP limits the risk (SEC-05).
  - No second factor for members (SEC-06).
- **Low:** 7 dev-only dependency advisories, with the production tree clean (SEC-07); four more configuration and
  mobile items.

## Feature completeness

117 features were assessed ([FEATURE_INVENTORY.md](./FEATURE_INVENTORY.md)):

| Category | Count |
|---|---|
| Functional and verified (local automated tests only) | 61 |
| Implemented, not fully tested (mostly: never on a phone or a real provider) | 44 |
| Partially implemented | 1 |
| Placeholder or simulated | 3 |
| Broken or below its own targets | 3 |
| Planned | 5 |

Not present at all: Sign in with Apple or other OAuth, writing data to Health, remote push, email beyond sign-up and
password reset, translations, third-party error monitoring or analytics.

## Completed, verified, unverified and outstanding

| | Items |
|---|---|
| **Completed and verified (by an actual run on 10 December)** | The merge into `main` (tree identical, 1,137 commits preserved, 48 branches intact). On `main`: type check, lint, 8,891 unit tests, 928 integration tests, production build, secret scan. On `main`, GitHub CI, the Android build, the food database and 4 of the 5 iOS jobs passed. Dependency audit: production tree clean. The browser suite: 180 passed, 125 skipped by design (opt-in suites, listed with reasons), 1 failed. The failure was a timing flaw in one GPS test, not an app defect; the test was corrected with its assertions unchanged and then passed 45 of 45 and 20 of 20 under load, and still fails when the fault it guards against is planted ([TESTING_AND_EVALUATION.md](./TESTING_AND_EVALUATION.md) §1a, KI-28). |
| **Completed, verified only by code reading** | RLS on every table; admin second factor; webhook re-reads; AI gates and kill switches; KI-04 to KI-09 (each confirmed in the source). |
| **Unverified** | Anything hosted, on a device or with a real provider. The iOS Simulator launch on the current code: GitHub never supplied a macOS runner, on the first attempt or the re-run (infrastructure, KI-29); it last passed on 29 November. The Bible text refresh: the publisher's file changed and the pinned checksum refused it (KI-14). What GitHub Pages publishes from the old branch. Repository variables, secrets and environments (the API refused access). Infrastructure cost at scale (two bases differ by more than 10×). |
| **Outstanding (needs a decision or approval)** | Stage F (paid). Making the repository private. Launching with or without AI. The Free Biblical AI allowance. The app-wide AI budget. Professional reviews. Phase 6, which has **not** started and waits for the founder's explicit approval. |

## Documents in this handoff

| Document | What it answers |
|---|---|
| [ARCHITECTURE.md](./ARCHITECTURE.md) | How the system fits together: frontend, backend, the 131-table schema, auth, entitlements, AI, integrations, hosting, environment variables (names only), data flows, flags |
| [FEATURE_INVENTORY.md](./FEATURE_INVENTORY.md) | Every feature, its category, its evidence and its gaps |
| [SECURITY_AUDIT.md](./SECURITY_AUDIT.md) | 23 findings with evidence and fixes; the 28 controls checked |
| [AI_SYSTEMS.md](./AI_SYSTEMS.md) | Both assistants, and the older helper, documented separately: design, safety, results by evidence type, costs, weaknesses |
| [TESTING_AND_EVALUATION.md](./TESTING_AND_EVALUATION.md) | Test suites and results, CI, what has never been tested, the evaluation stages and sealed-set integrity |
| [PRODUCTION_READINESS.md](./PRODUCTION_READINESS.md) | A verdict and blockers per milestone; scaling; effort estimates |
| [KNOWN_ISSUES.md](./KNOWN_ISSUES.md) | Every open issue in one list |
| [TECHNICAL_DEBT.md](./TECHNICAL_DEBT.md) | Code quality, duplication, dead code, coverage gaps, fragile integrations |
| [FINANCIAL.md](./FINANCIAL.md) | Costs: what is paid, unit costs, fees, cost controls, projections at 100 / 1,000 / 10,000 |
| [DEVELOPER_SETUP.md](./DEVELOPER_SETUP.md) | Exact commands to run and test locally with isolated credentials |
| [REPOSITORY_PRIVACY.md](./REPOSITORY_PRIVACY.md) | How to make the repository private without breaking anything; whether the sealed sets must be replaced |
| [CONSULTATION_AGENDA.md](./CONSULTATION_AGENDA.md) | The two-hour session and the 10 key questions |

**What this handoff does not claim:** that the app is secure, that either assistant is accurate or safe, or that
anything works on a phone or a hosted server. Each document labels its evidence.
