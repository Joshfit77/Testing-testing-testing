# Failed AI requests: who pays, and how abuse is bounded (operator guide)

Founder approval, 11 December 2026: "Implement failed-request abuse protection, but distinguish genuine technical
failures, provider outages and intentional abuse. Legitimate subscribers should not lose their paid AI allowance
because of a system failure."

Founder decision COACH-2, 11 December 2026: "count estimated provider costs from timed-out requests toward the
internal $1.00 daily safety limit, but do not deduct those failed requests from a legitimate member's paid allowance.
Ensure provider outages do not unfairly lock members out of the service." (Section 3 and open item 5 below.)

Implemented in migrations `20261211000114_ai_failed_request_protection.sql` and
`20261212000115_ai_failure_pause_lift.sql`, with the server code in `src/server/services/ai-coach.ts` (`releaseUsage`,
`withAiRequest`, the coach turn), `src/server/services/ai-budget.ts` (`noteFailureIncidentSignal`), the feature
services, and the admin page `/admin/ai-budget`. The design this extends is in
`LIMITS-TIMEOUT-BILLING-2026-12-11.md` section 2.

Status: implemented and tested on the local stack only. It has **not** been deployed, has not run against real
provider failures, and changes how members are charged. Independent professional review is still advised before
launch (see "Open items").

## 1. The three kinds of failure

Every billed AI request that does not give the member a usable answer is recorded with what went wrong
(`failure_kind`). Each kind belongs to a class (`failure_class`, worked out by the database).

| Class | Kinds | Counted against the member? |
|---|---|---|
| **System**: the app or the provider failed | `timeout`, `unreadable`, `invalid_output`, `provider_error`, `server_died`, `unknown` | **Never.** |
| **Member**: the member's own request can cause it | `refused` (the model declined), `truncated` (cut off at the output limit), `cancelled` (stopped by the member) | Free for the first **10 in any 24 hours**. From the 11th, each counts as one ordinary request. The member is never refused because of it. |
| **None** | `rerouted` (a coach draft answered in chat because of a safety topic, or a Biblical AI study set aside for crisis guidance the small-model check found); `provider_busy` (the provider was overloaded, rate-limited or unreachable for the answer, after only the app's own small safety check was billed); `legacy` (rows given back before migration 114) | Never. None of them is the member's failure, and none counts toward the slow-down below. |

Failures the provider never billed (unreachable, overloaded, an error before any charge) are not recorded at all and
never count, as before. When the small safety check was already billed and the answer then hits an overloaded (529),
rate-limited (429) or unreachable provider, the request is recorded as `provider_busy` so that the check's cost goes
into the app's spend, and nothing else happens: a provider outage never pauses a member (added after the review of
11 December, finding COACH-1).

A crisis message the provider declines gets the app's own fixed crisis reply. That is a full answer, counted as an
ordinary request as before migration 114, never a `refused` failure, and never followed by the note about failed
requests (finding COACH-3).

Exception kept from before: a Biblical AI question the member cancels after it was sent is charged, as it was. That
path (`chargeMember`) was not changed.

A request stopped because its deadline passed (the Biblical AI ask route's 140 s and the study's 170 s, the coach's
165 s) is a `timeout`, the system's, even though the provider library reports it as an abort. Only a stop with no
deadline behind it is a member `cancelled`.

The automatic weekly report is never the member's doing: if the model declines it or it is cut off, it is recorded as
`invalid_output` (system), never one of the member's free failures.

What the member sees when a failure is counted: the error message ends with "This attempt counted toward your monthly
AI requests, because many of your recent requests ended without a full answer." (`FAILURE_COUNTED_NOTE`). A refusal's
own message is kept as written, with the note after it. This applies to the coach, Biblical AI, the Bible study
helper and the other AI features.

A counted failure lets go of its request id. A retry with the same id is answered as a new request, and can never give
the counted one back as "a server that died".

## 2. Provider outages (incidents)

System-class failures never count, incident or not. An incident changes only the member class: while an
administrator's declaration is in force, a refused, cut-off or cancelled request is given back too and does not use one
of the 10 free failures. Those rows are flagged `during_incident`, and afterwards they are left out of the 10, the
20-photos-a-day limit and the daily slow-down counts.

**The per-member bounds stay on during an incident:** the per-minute limit counts every request given back, and the
hourly slow-down (below) counts incident failures too. A declared incident lifts what members are charged and the two
daily slow-down bounds, never the per-minute limit or the hourly bound that stop one account from spending the app's
budget.

**Declaring one.** On `/admin/ai-budget`, the "Provider incident (failed requests)" section: 1 to 72 hours (0 ends
it), a reason, and a ticked confirmation. An administrator signed in with their authenticator is required. The
database function `admin_set_ai_failure_incident` checks this again and writes the audit record (action
`failure_incident`) in the same transaction. The change appears in the page's audit table.

**The automatic signal** (`ai_failure_incident()` returning `automatic`) is shown on the same page as "The last 15
minutes look like a provider incident". **It changes nothing by itself.** It fires when, in the last 15 minutes:

- billed system-class failures reach 20, with **one member counting at most twice** (so at least 10 members), and
- they make up at least 20% of the app's AI requests in that window.

Why it only reports: the review on 11 December found that if an automatic signal lifted the limits, a few accounts
working together could produce it, keep it going with their own failures, and then fail requests without any
per-member bound until the app-wide daily budget ran out, pausing AI for everyone. An administrator checks the
provider's status page and declares an incident if it is real.

**The signal in the server log (migration 115).** So that an operator does not have to be looking at the page, every
billed failure of the system's kind outside a declared incident checks the signal after its own row is recorded
(inside `release_ai_usage`; so the failure that reaches the threshold is the one that reports it). When it reads
`automatic`, the server logs `ai.failure_incident_signal` (level error, totals only, `changes_limits: false`), at most
once every 15 minutes on each server. Set an alert rule on that event to page the operator. It changes no limit and
lifts no pause: only an administrator's declaration or lift does. Nothing is reported while an incident is declared
(it already is), or for the member's own kind of failure (it cannot add to the signal). A retried request whose
earlier attempt's server died reports it the same way: `claim_ai_request` gives that attempt back as `server_died` and
passes the signal on, and the server logs it. One exception: the `server_died` rows written by the stale-hold cleanup
inside `reserve_ai_usage` do not report it (that cleanup runs inside any member's reservation and returns nothing
for it). They still count toward the signal, and the next billed failure of the system's kind reports it.

## 3. Abuse through system failures (slow-down)

Requests built to fail in the system's way (for example, coach plan drafts that keep failing the app's checks, or
inputs crafted to produce unreadable output) would otherwise be free without limit. So one member with any of:

- **10 system-class failures in the last hour** (incident or not),
- **30 in 24 hours**, while no incident is declared,
- **$1.00 of given-back system-class charges in 24 hours**, while no incident is declared (the costly kinds, such as
  larger-model plan drafts at about $0.10 each, reach this before the count does),

has their new AI requests paused (`ai_failures_slow_down`). The hourly bound applies in every incident. **Declaring an
incident lifts the two daily bounds at once**, including a pause already in force because of them: an operator who
sees members paused by a provider outage can release them (finding BAD-2). The automatic incident signal does not do
this. **The automatic weekly report is never paused by the slow-down** (finding BAD-3).
Nothing is charged. The member sees: "Several of your recent AI requests couldn't be completed, so new ones are paused
for a little while. None of them counted against your allowance. Please try again later." The server logs
`ai.failures_slow_down` for an operator.

**Time-outs (founder decision COACH-2, 11 December 2026).** A request stopped by its deadline is the system's
failure. It is never deducted from the member's monthly allowance, neither the request count nor the money budget,
however many of the 10 free member-class failures that day are already used and whether or not an incident is
declared. Its estimated cost (the provider may have billed it) is recorded, goes into the app-wide daily and monthly
spend, and counts toward the member's $1.00-a-day bound above. This was already how migration 114 worked; the
integration tests listed in section 7 now prove it.

**Lifting one member's pause (migration 115).** On `/admin/ai-budget`, the section "Lift one member's pause (failed
requests)", next to the incident section: the member's email address or user id, a reason (5 to 500 characters) and a
ticked confirmation. An administrator signed in with their authenticator is required. An email address is looked up
in the database by the server after that check (`admin_find_member_by_email`, server only: members, administrators'
own sessions and visitors cannot call it; it finds any account however many there are); a user id goes straight to
the lift, which refuses an unknown one. The database function
`admin_lift_ai_failure_pause` checks this again (the same `is_admin()` check as `admin_set_ai_failure_incident`: role
admin and an aal2 session), takes the member's metering lock, sets that member's failures of the system's kind
recorded so far aside (`ai_returned_requests.pause_lifted`), and writes the admin audit log entry (action
`ai_failure_pause.lift`, the member's id, the reason and how many failures were set aside) in the same transaction.
The member can use AI again at once. What does not change: nothing is charged or given back, the app-wide spend keeps
the failures' cost, they still count toward the automatic incident signal, and failures **after** the lift count as
usual, the hourly bound of 10 included (incident or not). The section lists the last 10 lifts. Members cannot call
the function (it refuses anyone but an administrator, and visitors cannot reach it at all). Nothing calls it
automatically: the review's finding that an automatic signal must never lift per-member bounds still holds.

What this bounds: one account can cost the app at most about $1 a day in given-back system failures outside an
incident (plus what is in flight), and 10 an hour during one. Several accounts working together multiply that. At the
default fixed budget (about $6.45 a day) six or seven such accounts could still use up a day's app-wide budget. That is
a budget-size question as much as a limit question; the thresholds are reasoned, not measured (see "Open items").

Honest trade-off: a legitimate member whose requests alone hit an app defect, or a slow provider that no one has
declared an incident for, would also be paused. Their allowance is not touched, but they lose access for up to an
hour, or until their 24-hour figures drop, unless an administrator lifts the pause. An operator who sees
`ai.failures_slow_down` should look for a defect first, then lift the pause for members it caught. The log event does
not name the member; the member's request to support does. Each lift costs the app at most another $1 that day (and
10 an hour) for that member, so lift only when the failures were not misuse.

## 4. Other changes in the same migration

- **A server that dies mid-request.** Its hold is now given back to the member and recorded as `server_died`, instead
  of being charged at its estimate. The estimate still goes into the app's spend, so the app-wide budget stays honest.
- **Photo limit.** The 20-photos-a-day limit now counts only member-class failures outside a declared incident.
  Before, every billed photo failure counted.
- **Per-minute limit.** Every billed request given back counts, as under migration 108, during an incident too.
- **Rows from before the migration** are marked `legacy` and count toward none of the new limits. They expire within
  25 hours.
- **Race safety.** The decision to give a request back or count it is made inside `release_ai_usage`, under the
  member's lock. Two failures finishing together cannot both be free past the limit. This is tested.

## 5. Settings

| Setting | Where | Default | Range |
|---|---|---|---|
| Free member-class failures a day | `ai_budget_settings.free_failed_requests_per_day` | 10 | 0 to 1000 (database only, no page control) |
| Manual incident | `/admin/ai-budget` (writes `ai_budget_settings.failure_incident_until`) | none | 1 to 72 hours |
| Automatic incident signal (report only) | `ai_failure_incident()` in migration 114 | 20 failures, at most 2 per member, 20%, 15 minutes | changing them needs a migration |
| Slow-down thresholds | `reserve_ai_usage` in migrations 114 and 115 | 10 an hour; 30 or $1.00 a day | changing them needs a migration |
| Lift one member's pause | `/admin/ai-budget` (calls `admin_lift_ai_failure_pause`, migration 115) | none | one member at a time, audited |
| Incident signal log | `ai.failure_incident_signal` (`noteFailureIncidentSignal` in `ai-budget.ts`) | at most once per 15 minutes per server | changing it needs a code change |

## 6. Rolling back

The migration's header lists the exact statements. In short: drop the three-argument `release_ai_usage`, re-run
`release_ai_usage` and `reserve_ai_usage` from migration 108 and `claim_ai_request` from migration 109, then drop the
new functions and columns. The server code passes `p_failure_kind`, so it must be rolled back together with the
database (the previous commit). There is no flag: this is a billing rule, and two rules running side by side would be
riskier than one.

Migration 115 rolls back on its own, leaving migration 114 in force (its header lists the same):

```sql
drop function if exists public.admin_lift_ai_failure_pause(uuid, text);
drop function if exists public.admin_find_member_by_email(text);
-- re-run release_ai_usage, reserve_ai_usage and claim_ai_request from migration 114
alter table public.ai_returned_requests drop column if exists pause_lifted;
```

The admin audit log's `ai_failure_pause.lift` rows stay as the record of what was done. The server code of this
change keeps working against migration 114 (it only reads the extra `incident_signal` row when it is there); the lift
form then reports that the change could not be saved.

## 7. Evidence

All of this was run on the local Supabase stack. It is not production evidence.

- `tests/integration/ai-failed-request-protection.test.ts`, 18 tests:
  - system kinds given back;
  - 10 free member failures, then counted;
  - mixed failures;
  - the hourly slow-down, and the $1.00-a-day slow-down;
  - photo rules;
  - a declared incident through the admin function, with its audit record;
  - the per-minute limit and the hourly slow-down still on during a declared incident;
  - the automatic signal: reported only, members' failures still counted, one member counted at most twice;
  - the weekly report's refusals and cut-offs recorded as the system's;
  - `legacy` rows counted nowhere;
  - a counted failure lets go of its request id (no "server died" give-back on retry);
  - a dead server given back;
  - concurrent releases at the limit (exactly one counted);
  - `rerouted` and an unknown kind rejected;
  - members cannot call the functions;
  - `provider_busy` rows: class none, never counted, never part of the slow-down, never using the 10 free failures;
  - the slow-down never stops the automatic weekly report;
  - declaring an incident lifts a daily pause already in force, while the hourly bound stays.
  Against the migration as it was before the review fixes, the last three fail (checked).
- `tests/integration/coach-provider-limits.test.ts`: an overloaded (529) and a rate-limited (429) provider after the
  safety check are recorded as `provider_busy` and not counted; a declined crisis message gets the fixed crisis reply,
  counted as an answer, never as `refused`. Against the coach code before the review fixes, all three fail (checked).
- `tests/integration/bible-ai-helper.test.ts`: a question's recorded cost includes its safety check. Against the code
  before the review fix it records 100 micro-dollars instead of 175 (checked).
- `tests/unit/weekly-report-job.test.ts`: the weekly job's deadline plus one provider deadline stays inside the route's
  300 s; a failed page check no longer stops the run; a run that ends exactly at the allowance is not reported as
  stopped early. Against the code before the review fixes, these three fail (checked).
- `tests/integration/biblical-ai.test.ts`: a study stopped by its deadline is recorded as `timeout` and not counted,
  even with the day's 10 free failures used. Removing the fix makes this test fail (checked).
- `tests/integration/bible-ai-helper.test.ts`: a declined question counted past the free ones says so. Removing the fix
  makes this test fail (checked).
- Updated for the new rules:
  - `tests/integration/ai-budget.test.ts`: a dead server is given back;
  - `tests/integration/ai-request-claims.test.ts`: given back once, never twice;
  - `tests/integration/ai-returned-requests.test.ts`: only member-class photo failures count.
- `tests/unit/ai-budget-admin-controls.test.ts`: the incident form's input checks.
- `tests/integration/ai-failure-pause-lift.test.ts`, 10 tests (migration 115 and founder decision COACH-2):
  - a `timeout` is never deducted from the member's monthly allowance (requests or money), after the 10 free
    member-class failures are used and outside an incident;
  - a `timeout`'s estimated cost goes into the app-wide daily and monthly spend and reaches the $1.00-a-day bound;
  - only an administrator with an authenticator can lift a pause (a member, a password-only admin, the service role
    without a signed-in admin, and a visitor are refused; a short reason and an unknown member are refused);
  - a lift sets that member's failures aside, writes the audit entry in the same call, leaves other members paused,
    and the hourly bound pauses the member again after 10 new failures;
  - a lift releases a daily pause (30 or $1.50 earlier that day), leaves member-class failures counted, and a lift with
    nothing to set aside is still audited;
  - during a declared incident, a lift still leaves the hourly bound in force for later failures;
  - the automatic signal is reported by a billed system failure (not by a member-class one, an unbilled one, or during
    a declared incident) and changes no limit;
  - the failure that reaches the threshold is the one that reports it;
  - the lift form's email lookup finds an account by email in any letter case and returns nothing for an unknown one,
    from the server only (a member, an administrator's own session, a password-only admin and a visitor are refused);
  - a retried request whose earlier attempt's server died reports the signal through `claim_ai_request`.
  The lift and signal tests cannot pass against migration 114 (the functions and the reported row do not exist there);
  they were not run against all of it on the shared local database. The `claim_ai_request` test was run once against
  migration 114's `claim_ai_request` and failed (the signal row was dropped), then passed with migration 115's.
- `tests/unit/ai-failure-pause-lift.test.ts`: the lift form's input checks (account, reason, confirmation), the server
  action (no lookup or change on bad input or for a non-administrator; an email looked up in the database, not by
  paging the auth admin API, and the lift made with the administrator's own session; a user id passed straight on; an
  unknown email or user id; a failed lookup; the database's refusal of the lift), the signal logged at most once per 15 minutes with totals only, the
  coach's give-back and claim paths calling it, and the form's place next to the incident section.
- Not covered by an automated test: the coach's safety-check path recording a deadline as `timeout` (finding F3 below).
  It mirrors the main catch, which is tested; it was checked by reading the code.

### Independent review, 11 December 2026

An adversarial review (three code and database reviewers, each finding checked by a separate verifier) found:

| Finding | Verdict | What changed |
|---|---|---|
| A deadline in Biblical AI was recorded as the member's cancel (counted past 10, and the message said "wasn't counted") | Confirmed | Deadline aborts are `timeout` |
| The Bible study helper never said when a failure was counted | Confirmed | It adds the note |
| The coach's safety-check path recorded a deadline as a cancel | Confirmed | Recorded as `timeout` |
| A counted failure kept its request id; a retry could give it back as "server died" | Confirmed | The id is let go; `claim_ai_request` keeps counted rows counted |
| A few accounts could start the automatic incident, keep it going, and switch every per-member bound off | Confirmed (rated blocker by one reviewer) | The automatic signal only reports; per-minute and hourly bounds stay on in every incident; one member counts at most twice |
| Rows from before the migration read as system failures | Confirmed | Marked `legacy` |
| Weekly-report failures used the member's free failures | Confirmed | Recorded as the system's |
| Plan drafts blocked by the app's checks are free and outside the plan quota | Not confirmed as a defect (matches the approved design), but the cost exposure was real | Added the $1.00-a-day slow-down |
| Old server code would treat the new outcome row as a budget alert during a deploy | Not a defect in the change (code and database ship together) | Deploy note below |

### Second review, 11 December 2026 (regression review of this round)

An adversarial regression review of this round's changes (coach, Biblical AI, Bible helper, weekly report) found:

| Finding | Verdict | What changed |
|---|---|---|
| COACH-1: an overloaded, rate-limited or unreachable provider after the safety check was recorded as `provider_error` (system), so a provider outage could pause members for up to an hour | Confirmed (major) | New kind `provider_busy` (class none) |
| COACH-2: the $1.00-a-day bound counts estimated charges for time-outs, and a pause could not be lifted | Plausible | A declared incident now lifts the daily bounds. Whether time-out estimates should count is an open decision (item 5 below) |
| COACH-3: a declined crisis message was recorded as a member `refused` failure, and could carry the counted note | Confirmed | Counted as an answer; no note in crisis replies |
| COACH-4: a cut-off forced by the per-request cost ceiling is classed as the member's | Not confirmed | The ceiling only shortens very long answers the member asked for; left as designed |
| COACH-5: a stale comment on the slow-down | Confirmed | Corrected |
| BIB-1: the Bible helper dropped its safety check's cost | Confirmed | The larger of the two figures is recorded |
| BIB-2: the planner flag was read on every question | Confirmed | Read once per question |
| BIB-3: a stale timeout comment | Confirmed | Corrected |
| NWG-1: the weekly job's 240 s deadline plus one provider request could pass the route's 300 s limit | Confirmed | 150 s, derived from the route limit |
| NWG-2: a failed page check stopped the whole weekly run | Confirmed | Logged; the run continues |
| NWG-3: a run that ended exactly at the allowance was reported as stopped early | Confirmed | Fixed |
| BAD-2: declaring an incident did not lift a pause already in force | Plausible | Fixed (daily bounds) |
| BAD-3: the slow-down could stop the automatic weekly report | Confirmed | The weekly report is exempt |
| BAD-4: refused or cut-off coach turns lose operator token counts | Not confirmed | No change |

Deploy note: deploy the server code and migration 114 together. Old code against the new database sends spurious
budget alerts; new code against the old database fails on the new argument.

## 8. Open items (not done)

1. **Not tested against real provider failures.** Every failure here was simulated on the local stack. The kind each
   real failure is given (for example, whether a provider error after earlier billed rounds arrives as
   `provider_error`) should be confirmed in TestFlight logs.
2. **Per-member slow-down lift: done** (migration 115, section 3). An administrator lifts one member's pause from
   `/admin/ai-budget`, audited. It is never automatic.
3. **Threshold tuning.** The automatic signal (20, at most 2 per member, 20%, 15 minutes) and the slow-down (10 an hour;
   30 or $1.00 a day) are reasoned defaults, not measured. They should be reviewed against real traffic after launch,
   together with the size of the app-wide daily budget, which several coordinated accounts can still use up.
4. **Independent review.** This changes charges. A professional should review `release_ai_usage` and the
   `reserve_ai_usage` slow-down before launch. Estimate: about 2 hours, as part of the billing review.
5. **Decided (founder decision COACH-2, 11 December 2026): time-out estimates count toward the $1.00-a-day bound;
   time-outs never count against the member's paid allowance.** A request cut off by a time-out is recorded at its
   expected cost, because the provider may have billed it, and that estimate counts toward the member's $1.00-a-day
   bound and the app-wide spend. It is never deducted from the member's monthly requests or money budget. So that a
   slow provider does not unfairly lock members out, an operator has three levers: the `ai.failure_incident_signal`
   log event (to be told), declaring an incident (lifts the daily bounds for everyone), and lifting one member's
   pause (section 3). None is automatic. Tested in `tests/integration/ai-failure-pause-lift.test.ts`.

Still open after migration 115: the thresholds (item 3) are reasoned, not measured; no real provider failure or real
time-out has been observed through this code (item 1); the alert rule on `ai.failure_incident_signal` has to be set
up in the log service when the app is deployed (nothing here sets it up); and a paused member is found only when they
contact support, because the log event does not name them.
