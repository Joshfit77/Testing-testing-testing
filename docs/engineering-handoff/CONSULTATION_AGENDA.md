# Two-hour consultation: the reviewing engineers with the founder, Joshua and John

**Goal:** leave with a decided launch route, a named owner for each launch blocker, and a clear split between work that
needs professional engineers and work the team can keep doing with Claude Code.

**Before the meeting (about 45 minutes):**
1. [EXECUTIVE_SUMMARY.md](./EXECUTIVE_SUMMARY.md)
2. [PRODUCTION_READINESS.md](./PRODUCTION_READINESS.md)
3. [SECURITY_AUDIT.md](./SECURITY_AUDIT.md) §2
4. [AI_SYSTEMS.md](./AI_SYSTEMS.md): the results tables (1.11, 2.11) and Part 3
5. [KNOWN_ISSUES.md](./KNOWN_ISSUES.md)

To see the app, use the private Codespaces preview. Local setup is in [DEVELOPER_SETUP.md](./DEVELOPER_SETUP.md).

## Agenda (priority order; if time runs short, cut from the bottom)

| Time | Block | Lead | What should come out of it |
|---|---|---|---|
| 0:00–0:10 | **Where things stand.** A walk through the executive summary: what is real, what is local only, what is off. | Founder | Shared picture; correct anything wrong in the documents |
| 0:10–0:35 | **Launch route and production architecture.** Launch with AI off or on (Q1). Hosting and the Supabase plan, staging and production separation, the native shells loading a hosted site (`CAP_SERVER_URL`), backups, the scheduler, alerting, the order of R-1 to R-12. | Reviewing engineers | A decided route; hosting choice; who builds staging |
| 0:35–0:55 | **Security.** The SEC-01 to SEC-06 decisions: make the repository private now, CAPTCHA, the member second factor, cookie handling. Whether to commission a penetration test and when. Spot-check RLS live with `scripts/verify-database.sql` against a hosted database. | Reviewing engineers | Accept, fix or defer for each Medium; a pen-test decision |
| 0:55–1:15 | **App Store and Google Play readiness.** Device testing plan (R-10). In-app purchase via RevenueCat at the approved prices. Health data declarations. Review-guideline risks for health, AI and faith content. Apple and Google accounts and signing. | Reviewing engineers | A device-test owner and date; the store checklist owner |
| 1:15–1:35 | **AI reliability and cost.** What Stage D showed; whether Stage F is worth running now; the older helper (KI-04); the Free allowance (KI-05); the Biblical per-request ceiling (KI-07); the app-wide budget (KI-06). Professional reviewers needed (clinical, crisis, theological). | Founder / reviewing engineers | A recommendation on Stage F; a list of reviewers to approach |
| 1:35–1:50 | **Maintainability and ownership.** The split below; the `answer.ts` size; migration squashing before the first production migration; the Dependabot policy; code review rules for AI-written changes. | Reviewing engineers | Agreed split and review rules |
| 1:50–2:00 | **Decisions and next steps.** Read back the decisions, owners and dates. | Founder | A written action list |

## Who should own what

### Needs professional engineers (or their review)
- **Production infrastructure.** Hosting, staging and production environments, secrets, backups and restore, the
  scheduler, alerting, and the first production migration (R-1, R-5, R-7, R-8, R-21).
- **Security sign-off.** RLS checked live, auth configuration in Supabase, the penetration test, the response to its
  findings, and the incident process.
- **Payments go-live.** Live Stripe, store products, RevenueCat, webhooks and reconciliation, and refund handling. A
  mistake here costs money or trust directly.
- **Native release engineering.** Signing, TestFlight and Play tracks, device testing of GPS, Health and the run
  journal, and store submissions.
- **Scaling work.** The batched weekly job, connection pooling, query review, and load testing with writes.
- **Review of AI safety code paths** before public AI: crisis detection, the calorie guard, prompt-injection fencing,
  Scripture verification. This code is complex and mostly AI-written, and it needs a human engineer's review alongside
  the clinical and theological review.

### Joshua and John can maintain with Claude Code (with review rules)
- Content and copy, exercise library entries, program templates, and Faith content (each with its subject-matter
  check).
- UI changes within the existing design system, accessibility fixes and small features behind flags.
- Documentation, test additions, and the known-issue fixes rated S in [TECHNICAL_DEBT.md](./TECHNICAL_DEBT.md):
  removing the older helper, unifying the crisis texts, deleting retired code, correcting stale documents.
- Dependency updates from Dependabot, merged only with CI green.
- Running the existing test suites and the no-cost evaluation tools.

**Suggested rules for AI-written changes:**
1. Changes go through pull requests, never straight to `main`.
2. CI must be green, and the browser suite must pass once it is in CI.
3. A professional engineer reviews anything touching auth, RLS or migrations, billing, AI safety, or native code.
4. No paid evaluation, flag change or deployment without the founder's written approval, as now.

## The 10 highest-value questions

1. **Should we launch with both AI assistants off and add them later**, given that neither meets its targets on
   independent cases? What would you need to see before switching AI on for paying members?
2. **Which hosting setup should run this in production**, and how much of the cost-at-scale gap (two infrastructure
   bases differ by more than 10× at 10,000 members) does that choice settle?
3. **Is the security model sound enough to ship after the listed fixes?** In particular: RLS on 131 tables with
   generated policies, scripts able to read the session cookie, admin second factor in the database, and no member
   second factor. What would you require from a penetration test?
4. **What is the minimum device-testing plan** that gives confidence in GPS background recording, the native run
   journal, Health data and purchases before TestFlight external testing?
5. **Are the billing design and its reconciliation right?** That is: provider re-reads, write-once events and the
   reconciliation job. What must be tested in Stripe test mode and the store sandboxes before going live?
6. **Should the migration history (101 files, some functions redefined several times) be squashed** before the first
   production migration, and how?
7. **Is the Stage F evaluation worth its $17.90 now**, before the remaining fixes, given that it is single-use and its
   sealed sets are publicly readable? Or should the fixes and professional reviews come first?
8. **Which parts of this codebase would you not trust without a rewrite or deep review?** Candidates: `answer.ts` at
   5,210 lines, the crisis detection rules, and the duplicated offline edition.
9. **What should the team's ongoing engineering arrangement be**: retained review hours, a part-time engineer, or a
   contractor per milestone? What does that cost compared with the effort estimates here?
10. **What is missing from this handoff** that you would expect to see before taking responsibility for any part of it?
