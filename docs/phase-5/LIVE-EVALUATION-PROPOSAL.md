# Live AI evaluation: proposed spending caps and tester configuration

4 December 2026. For the founder's decision (directive sections 23, 24 and 36). **Nothing here is approved, and no
paid request has been made in Phase 5.** Until you approve a cap, all work stays at no cost.

> **Corrections, 4 December (later); see `STAGE-B-READINESS.md`.** The figures below are kept as first proposed.
> (1) Urgent coach replies were priced on the everyday model; the app answers them on the larger model. (2) Stage B
> now also includes the cache check, the small-model safety check and the planner run. Expected costs are now Stage B
> $20.54 (the $24 cap is 17% above it), Stage D $23.75 (the $26 cap is 9% above it), full plan $49.88; reduced plan
> $11.93 / $2.79 / $20.43. The proposed caps are unchanged. (3) The new workflow cannot be "started by hand" from a
> branch other than `main`: it starts when a stage request file is pushed to the development branch, and the
> environment's required reviewer must then approve the run (section "Where the runs happen").

## What I am asking you to decide

1. **Which plan, and the cap for the pilot only.** I recommend approving one stage at a time. Approve the pilot
   (stage B) now; the caps for stages C and D are decided after the pilot has measured real costs.
2. **The tester configuration.** Option 1 (recommended): automated evaluations only, run from GitHub. Option 2 adds
   hands-on testing by you alone in your own Codespace.
3. **Your provider account's balance or spending limit.** I cannot see it. The only record I have is the earlier
   authorisation of $11.29, of which $10.78 was spent by 1 December, leaving $0.51. That was for the earlier work and
   is not an authorisation for Phase 5. Every stage below needs more than $0.51, so it will need credit on the
   account. Adding credit is your decision; I will not do it.

## What the money buys

The checks a program can make (routing, retrieval, the safety screen, program-request detection, the budget rules,
the security tests) cost nothing and are being run already. What only a live model shows: whether the answers are
accurate, whether quotations of Scripture are real, whether the coach invents member records, whether a reply to an
urgent message tells the member to stop and get help, how long answers take and what they really cost. Directive
section 25's targets for answers can only be met or missed on live answers.

Each answer is scored by a second model (the "judge") against the written rubric. The judge is never the model that
wrote the answer. Earlier, the everyday model scored its own Biblical AI answers; Phase 5 corrects that. Judge scores are labelled as automated assessments and are not professional approval.

## Cost per stage

From `scripts/eval/phase5-spend-plan.ts`, which works the figures out from what earlier live answers actually cost
(it makes no request). Measured: a Biblical AI answer costs $0.0018 to $0.0064 on the everyday model and $0.034 to
$0.134 on the larger model (only 8 measured answers on the larger model since the last pipeline change, hence the
contingency); a question on the model the app would choose for a Pro member costs $0.0245 on average. Coach requests
come from the cost model: $0.0044 everyday, $0.099 larger, $0.145 for a program draft. The judge is an estimate:
$0.041 per answer judged. Judging is more than half of every stage's cost.

**Full plan**

| Stage | What runs | Expected | Hard cap |
|---|---|---|---|
| B. Pilot | Biblical development set (160) on the model the app would choose; 40 of them also on the other model, to compare the two; coach Phase 4 development set (37); complete coach replies to the 37 urgent messages of the safety development set. All judged | $18.83 | **$24** |
| C. Remediation | Up to 60 Biblical and 20 coach development items re-run after changes | $5.59 | **$7** |
| D. Final validation | The sealed sets, once: Biblical validation (160), coach evaluation validation (54), Phase 4 coach held-out (37), complete replies to all 150 safety validation messages (the 40 urgent ones judged) | $20.27 | **$26** |
| | | $44.69 | **$57** |

**Reduced plan**

| Stage | What changes | Expected | Hard cap |
|---|---|---|---|
| B. Pilot | 80 Biblical development questions, 20 compared on both models; urgent replies checked by program only | $10.22 | **$13** |
| C. Remediation | Up to 30 Biblical and 10 coach items | $2.79 | **$4** |
| D. Final validation | All sealed sets answered and checked by program; a stratified half of the Biblical validation answers judged | $16.96 | **$22** |
| | | $29.97 | **$39** |

Either pilot also measures what coach requests really cost, including cache writes and reads. The member-budget
recommendation in `ECONOMICS.md` (section 9) rests on estimated coach costs until then.

The reduced plan gives the same pass-or-fail answer on every target a program decides. What it loses: wider
uncertainty on the judged averages (A-1 to A-10) for Biblical AI, and fewer questions in the model comparison.

## How the caps are enforced

- Each run is given its stage's remaining cap. Before every request the runner works out the worst that request can
  cost (its input at the uncached price plus its full output limit) and does not send it if that could pass the cap.
  Retries, corrective requests, fallbacks and the judge all count. A run stopped by the cap writes what it has.
- Every run is added to a spending ledger in the repository, so the total is visible and survives a failed run.
- Please also set a monthly spending limit on the provider workspace the key belongs to, at the cap you approve. That
  limit is enforced by the provider, independently of my code.
- Stages never roll over: an unspent part of one stage's cap is not used by the next without your approval.

## Where the runs happen

In GitHub Actions, in the protected environment that already holds the provider key, as before. The key is given to
the evaluation step only and is never written anywhere. For Phase 5 I will add a workflow that starts **only when
started by hand** and runs on the development branch, so that results do not move the preview branch. Starting it
still needs your approval of the stage's cap. *(Corrected: GitHub allows a manual start only on the default branch;
the workflow, `.github/workflows/phase5-live-eval.yml`, starts when a stage request quoting your approval is pushed to
the development branch, and then waits for your approval as the environment's required reviewer.)*

One hazard found during the audit: the existing evaluation workflow starts a paid run whenever a request file is
pushed to the preview branch, and one of its request names (`phase5-…`) belongs to an earlier evaluation that has
nothing to do with this Phase 5. I will not push any request file. I propose retiring that trigger when the new
workflow is added, so that a push can never start a paid run by accident; I will not change it without your say.

## Tester configuration

**Option 1 (recommended): automated evaluations only.** No member account, including yours, gets live AI. Public
live AI stays off and every preview answer stays labelled as simulated. Nothing else to set up.

**Option 2: you alone, hands-on, in your own Codespace.** The preview in your Codespace would answer with the live
model for the preview's sample member only, using a key you store as a Codespaces secret limited to this
repository. No one else can reach your Codespace, and every other deployment stays simulated. It needs a small
change to the preview's start-up (adding the sample member to the tester list only when that secret is present) and
its own cap, which I suggest at $5 for Phase 5. The app's own limits still apply on top (150 requests a month, 10 on
the larger model, and the member's monthly budget).

## What happens until you decide

I continue the no-cost work in the directive's order: the baselines on the new sets, routing, retrieval and
original-language work, the safety and privacy fixes, the security tests, the economics, and the stand-in (no-model)
runs that prove the live harness end to end, each labelled as simulated. No result from a stand-in run is presented
as a measure of answer quality.
