# Founder live testing: how it works, and the approval it needs

Status 2026-12-13: **built, off, and never used.** No live (paid) AI request has been made through it. It answers
nothing live until the founder does all three of the steps in "Turning it on" below. Until then every AI request it
covers is refused outside the demo, and simulated (and labelled so) inside it.

## What it is

A separate way for the founder, and only the founder, to try the AI Coach and Biblical AI with real answers before
either is open to members. It has its own spending limits, kept apart from every member's budget, and it still counts
inside the app-wide AI budget. Members, pricing, payments and every member or app-wide spending limit are unchanged.

## Who can use it (checked by the database and the server, never by the browser)

All of these, on every request:

- the account is on the live AI tester list (`ai_live_testers`), and the list alone no longer opens live AI;
- the account is an administrator signed in with its second step (admin two-step sign-in), the same check as every
  admin screen;
- the account is not a demo account (the preview's sample member is one, so its replies always stay simulated);
- an approval made by this same account is in force (below) and has not reached its total, its daily cap or its end
  date. An approval covers only the administrator who made it: another administrator on the list gets nothing from it,
  and an approval they make replaces it (recorded in the admin audit log).

A member, a Free or Pro account, a signed-out request, a demo account, or anything a browser sends (a cookie, a
header, a query parameter) cannot reach a live answer this way. The public switches (`ai_coach_public`,
`biblical_ai`) stay off and are not needed.

## Spending limits

| Limit | What it does |
|---|---|
| The deployment's ceiling, `FOUNDER_AI_TEST_MAX_USD` | Server setting, $0 (off) unless set to a plain amount from 0 to 25. An approval above it can't be used. |
| The approved total | Hard cap for the whole approval. Reaching it stops founder testing until a new approval. |
| The approved daily cap | Hard cap per UTC day (a calendar day, not a rolling 24 hours: up to two days' caps can be spent either side of midnight UTC, still within the total). Reaching it stops founder testing until midnight UTC. |
| Each request's ceiling | Reserved before the request is sent, in one database step, so two requests at once can't both pass the last cents (`tests/integration/founder-ai-test-db.test.ts` sends 30 at once against a $2.00 approval and exactly 3 pass). A request is built not to spend more than it holds: coach chat and Biblical AI answers stop at their own ceilings, and a Biblical study plan sends a second attempt only with the room its hold has left. |
| Settlement | After the answer, the reservation is replaced by what the answer actually cost. When that can't be known (a request cut off by a time-out or a cancel, a reply the app couldn't read, a lost connection), the whole reservation counts, because the provider may have billed all of it. If a request ever costs more than its reservation, the full cost is still recorded and the approval stops at once (the admin page shows "Stopped automatically", and the audit log records it); nothing more runs until you approve again. |
| The standard models | Each request's reservation (its hold) is priced for the app's standard models. If the deployment names another model (`COACH_MODEL_FAST`, `COACH_MODEL_SMART`), founder testing turns itself off, because one request could then cost more than its hold. |
| The emergency stop | The existing AI emergency stop still stops everything, founder testing included. |
| **Stop now** | On the admin Live AI page. Ends the approval at once, with a reason, recorded in the admin audit log. It stops both assistants together; there is no separate stop for one assistant (the AI Coach kill switch and the emergency stop also cover both). |

Each founder answer shows a label, **Live**, **Test stand-in** or **Simulated**, with what it cost, and the running
totals against the approved total and today's cap. If a live answer fails, crisis guidance is still shown.

Founder answers go through the same code as members' answers would: the same crisis screens, checks of each answer,
and Scripture quotation checks.

## Turning it on (founder only, in this order)

1. Approve the amounts below in writing.
2. Add your own AI provider key as a private secret where the app runs (never in the repository), and set
   `FOUNDER_AI_TEST_MAX_USD` to at most the approved total.
3. Signed in with its second step as the same administrator account you will test with, open **Admin, Live AI**, find **Founder live
   testing**, and enter the total, the daily cap, the end date and a sentence quoting both amounts. The database
   refuses amounts outside $0.65 to $25.00 total and $0.65 to $10.00 a day, a daily cap above the total, or an end date
   more than 90 days away.

## Approval request

| Item | Requested |
|---|---|
| Total for founder live testing | **$10.00** |
| Daily cap | **$3.00** |
| Length | **30 days** from approval |
| Suggested first approval | **$2.00** total (then a new approval for the rest once the first answers look right) |
| Deployment ceiling (`FOUNDER_AI_TEST_MAX_USD`) | 10 (or 2 for the starter approval) |

Nothing above is approved yet. The ceiling stays 0 until it is.

## What is not built yet

- **A founder account in the private preview.** The preview signs you in as the sample member, which is a demo account,
  so its answers stay simulated even with a key and an approval. A separate, non-demo founder account for the preview
  (with its own sign-in and password file) is not built; it needs its own review because it adds a sign-in route.
- **An end-to-end browser test** of the founder path (not run here: no app build in this round).
- **Stored readouts.** The per-answer cost and totals are shown while the screen is open; the admin page shows the
  stored totals.
- Founder testing records are not included in the "records held about you" export.
- The tester list alone no longer opens other AI features (photos, meal plans, weekly reports) for testers outside the
  demo; those are refused until members get them.
