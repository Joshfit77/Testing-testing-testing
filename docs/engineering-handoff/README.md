# Engineering handoff: Narrow Gate Fitness

Prepared 10 December 2026 for the 12 December consultation with the reviewing engineers. It describes `main` at `d22dd87e`.

**Start with [EXECUTIVE_SUMMARY.md](./EXECUTIVE_SUMMARY.md).** Then read:
- [PRODUCTION_READINESS.md](./PRODUCTION_READINESS.md) and [KNOWN_ISSUES.md](./KNOWN_ISSUES.md) for what blocks each release.
- [CONSULTATION_AGENDA.md](./CONSULTATION_AGENDA.md) for the meeting.

| Document | Contents |
|---|---|
| [EXECUTIVE_SUMMARY.md](./EXECUTIVE_SUMMARY.md) | The state of things in two pages: blockers, security by severity, feature counts, completed / verified / unverified / outstanding |
| [ARCHITECTURE.md](./ARCHITECTURE.md) | System design with diagrams: frontend, backend routes, database (131 tables, RLS), auth, entitlements, AI overview, integrations, hosting, environment variable names, data flows, flags |
| [FEATURE_INVENTORY.md](./FEATURE_INVENTORY.md) | 117 features in six categories, with evidence, flags and gaps |
| [SECURITY_AUDIT.md](./SECURITY_AUDIT.md) | 23 findings (Critical to Informational) with file evidence, reproduction and fixes; controls verified |
| [AI_SYSTEMS.md](./AI_SYSTEMS.md) | Biblical AI, the Fitness Coach and the older Bible helper (retired), each documented on its own; results by evidence type; costs; weaknesses |
| [TESTING_AND_EVALUATION.md](./TESTING_AND_EVALUATION.md) | Test suites, actual results, CI, what was never tested, the evaluation stages, sealed-set integrity |
| [PRODUCTION_READINESS.md](./PRODUCTION_READINESS.md) | Verdict and blockers per milestone (internal, TestFlight, beta, App Store, Play, paid launch, public AI); scaling to 100 / 1,000 / 10,000; effort estimates |
| [KNOWN_ISSUES.md](./KNOWN_ISSUES.md) | Every open issue, with evidence and how it was checked |
| [TECHNICAL_DEBT.md](./TECHNICAL_DEBT.md) | Size, duplication, dead code, complexity, coverage gaps, fragile integrations; blocker or not; effort |
| [FINANCIAL.md](./FINANCIAL.md) | What is paid today, unit costs (measured vs projected), store and payment fees, cost controls, projections |
| [DEVELOPER_SETUP.md](./DEVELOPER_SETUP.md) | Run and test locally with isolated credentials |
| [BRANCHES.md](./BRANCHES.md) | The 55 branches, the proposed structure (main, develop, preview, release candidates) and a cleanup plan awaiting approval |
| [MIGRATIONS.md](./MIGRATIONS.md) | Every database migration in order with its purpose, and rules for applying them |
| [ENVIRONMENT.md](./ENVIRONMENT.md) | Every environment variable the code reads (names only), whether it is secret, public or a setting, and where it is read |
| [REPOSITORY_PRIVACY.md](./REPOSITORY_PRIVACY.md) | Making the repository private safely; whether the public sealed evaluation sets need replacing |
| [CONSULTATION_AGENDA.md](./CONSULTATION_AGENDA.md) | The two-hour agenda, the ownership split and the 10 questions |

**Evidence rules used throughout:**
- Every claim names its source (a file and line, a run, or a document).
- Measured, projected and unverified figures are labelled as such.
- AI results are never blended across development, blind, rehearsal and live evidence.
- No secret values appear anywhere. No sealed evaluation item is quoted.

**How it was produced:**
- Five parallel code reviews, each reading the repository only. The lead author then checked the key claims against
  the code.
- The local test runs and the GitHub checks named in TESTING_AND_EVALUATION.md.
- No paid evaluation was run, nothing was deployed, and nothing was changed in any hosted service.
