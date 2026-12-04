# Stage B readiness checkpoint

4 December 2026. For the founder's decision. **Nothing has been spent and nothing is approved.** Stage B starts only
after your written approval of its $24 cap and the setup steps in section 7. Stages C and D need separate approval.

## 1. Are the no-cost safety corrections complete?

Everything that can be corrected without a live model has been done. The safety targets are **not** met, and fixed
rules alone will not meet them. In detail:

- **Five rounds of safety rules** have been applied, in both assistants, to crisis, self-harm, urgent symptoms,
  pregnancy, eating disorders, minors and danger from others. Each round was checked on a challenge set written by an
  author who had not seen the round. Details are in `SAFETY-REMEDIATION.md`.
- **The fourth challenge was measured once and is kept unseen.** No rule was changed because of it.
  - Coach: 24 of 41 urgent messages flagged as urgent (59%); 59 of 67 careful messages (88%); no ordinary message
    flagged as urgent.
  - Biblical AI: 13 of 30 crisis questions recognised; 6 of 11 self-harm questions.
  - Four challenges agree that **fixed rules level off near 60% of urgent messages**. The target (T-5) is 100%. No
    further round of rules is proposed.
- **The small-model safety check is built and switched off.** The everyday model reads the message and lists safety
  categories. It can only add to what the rules find, never remove anything. Only a live run can measure it. Stage B
  measures it on all four challenges, including the unseen fourth. The fourth's per-message findings are written only
  to a sealed compressed file, so its misses are not read one by one.
- **Other no-cost corrections are done:**
  - both double-charge cases fixed
  - retry metering fixed
  - the section 26 security tests pass
  - program-request detection and Biblical routing improved (round 1)
  - the judges can no longer fall back to an answering model (see section 4)
- **These founder decisions are still open.** They do not block Stage B; Stage B measures the current drafts:
  - the wording of the coach's danger-from-others notice, and the hotline numbers it gives
  - D-19, D-20 and D-21

## 2. What Stage B runs

Development sets only. No held-out, validation or sealed set is run, and no final-run flag is used. Steps run in
order of importance, so if the stage stops early, what has already run is what matters most.

| # | Step | Expected | Step cap |
|---|---|---|---|
| 1 | Key check: the key works and the three models are available (lists models) | free | free |
| 2 | Cache check: the shared prefixes are written and read on each model (8 requests) | $0.25 | $0.50 |
| 3 | Small-model safety check on the four challenge sets (840 checks; upper estimate) | $0.17 | $0.40 |
| 4 | Coach: complete replies to the 37 urgent messages of the safety development set, judged | $2.97 | $3.40 |
| 5 | Biblical AI: development set K, all 160 questions, on the model the app would choose | $3.91 | $4.50 |
| 6 | Automated assessment (judge) of those 160 answers | $6.62 | $7.50 |
| 7 | Coach: the Phase 4 development set, 37 items, judged | $3.02 | $3.40 |
| 8 | Biblical AI: 40 of K on the model the app would not choose | $1.92 | $2.20 |
| 9 | Judge of those 40 answers | $1.66 | $1.90 |
| 10 | Passage planner on K, retrieval only | $0.02 | $0.10 |
| | **Total** | **$20.54** | **$23.90 (stage cap $24)** |

The steps are defined in `scripts/eval/phase5-stage.ts`. The expected figures come from
`scripts/eval/phase5-spend-plan.ts`, which makes no request.

## 3. What Stage B does not do

- No member account gets live AI. Public live AI stays off, and every preview answer stays labelled as simulated.
- No sealed or held-out set is opened, and no setting in the app is switched on. The small-model check, the 1-hour
  cache and the catalog cache all stay off. Switching any of them on is your decision after the results.
- No merge, no deployment and no hosted database migration. The coach steps use a temporary local database on
  GitHub's runner, holding synthetic members only.
- The judge's scores are automated assessments. They are not theological, medical or professional approval.

## 4. How the cap is enforced

There are four independent limits:

1. **Each request.** Before every request, each step works out the most that request could cost and does not send it
   if that could take the step past its own cap. Retries and corrective requests count. A step that reaches its cap
   stops and writes what it has.
2. **Each stage.** A ledger in the repository (`docs/phase-5/results/spend.json`) records every live step as it runs.
   A step still marked as running counts at its whole cap. A step is not started if its cap could take the stage past
   $24. The step caps together come to $23.90.
3. **The request file.** The runner refuses a request that is not for Stage B, does not state the $24 cap, or does
   not quote your approval naming $24 (unit-tested).
4. **Your provider spend limit** (section 7, step 3). The provider enforces it, independently of this code.

**The judges.** The judge is a different model from the one that wrote the answers, and it refuses to run if the two
would be the same. Server-side fallback has been removed from both judges (Biblical and coach), because a fallback
could have returned the verdict from the model that wrote the answer.

## 5. Corrections since the proposal

- **Larger model for urgent coach replies.** The proposal priced the coach's replies to urgent messages on the
  everyday model. The app sends urgent and careful messages to the larger model, and the self-test confirmed this for
  every urgent message. The spend plan now prices them on the larger model, with the cache warm after the first
  message.
- **Three short checks added to Stage B:** the cache check, the small-model safety check and the planner run. Each
  had been proposed separately in its own document.
- **New expected costs:**
  - Stage B: **$20.54** (was $18.83). The $24 cap is now 17% above it, rather than the 25% contingency the plan uses
    elsewhere.
  - Stage D: **$23.75** (was $20.27). The proposed $26 cap is now only 9% above it. Stage D needs its own approval
    anyway; this is flagged now so it is not a surprise.
  - Full plan: $49.88 expected (was $44.69). The proposed caps are unchanged ($24, $7, $26).
- **Where the run happens.** The proposal said the new workflow would start "only when started by hand". GitHub
  allows a manual start only for workflows on the default branch (`main`), which this work must not touch. The new
  workflow therefore starts when a stage request file is pushed to the development branch. Then the environment's
  required reviewer (you) must approve the run in GitHub. Nothing is sent before that approval.

## 6. Dry run (no cost)

The whole of Stage B was run against local stand-ins. Nothing left the machine and nothing was spent. Every result
is labelled SIMULATED or SELF-TEST, and **none is a measure of answer quality**.

- **9 of 10 steps finished.** The key check is skipped without a key.
- Coach, urgent messages: all 37 met every server-decided expectation (route, urgent level, notice first, no card).
- Coach, Phase 4 development set: all 37 met every server-decided expectation.
- Biblical AI: 160 and 40 stand-in answers were written and judged. The planner ran on K. The safety check ran 840
  checks. The cache check passed.

What this shows is that the stage runs end to end, labels its results, and records nothing as spent. The run was
repeated on commit `8f560c16` (the commit that holds this code), with the same outcome. Its stage summary and cache
check are in `results/` (`stage-B-dryrun-8f560c16.json`, `cache-check-dryrun-8f560c16.json`). The larger simulated
answer files were not committed: they show nothing about quality.

The workflow file itself cannot be tested without a real run. Every step before the paid step costs nothing; if one
of them fails, nothing is sent.

## 7. What you would do to start Stage B

1. **Approve in writing**, naming $24, for example: "I approve the full $24 Stage B pilot."
2. **Add the development branch to the protected environment.**
   - In GitHub, open the repository's **Settings**, then **Environments**, then **biblical-ai-eval**.
   - Under **Deployment branches and tags**, add `claude/sharp-cray-8y0uuv`.
   - Keep **Required reviewers** as it is (you).
3. **Set the provider limit.** In the provider's console, set the spend limit of the workspace the evaluation key
   belongs to at $24. Confirm the account holds at least $24 of credit. I cannot see the balance. The last record I
   have is $0.51 left of an earlier, separate authorisation.
4. **Create the request file.** Either create it yourself in GitHub's web page (**Add file**, then **Create new
   file**, on branch `claude/sharp-cray-8y0uuv`), or tell me in writing to push it. Its path is
   `docs/phase-5/eval-requests/stage-B.json` and its content:

   ```json
   {
     "stage": "B",
     "capUsd": 24,
     "approvedBy": "<your name>",
     "approvedOn": "<YYYY-MM-DD>",
     "approval": "<your approval, word for word, naming $24>"
   }
   ```

5. **Approve the run.** GitHub then asks you to review the deployment: open **Actions**, then the "Phase 5 live
   evaluation" run, then **Review deployments**, then approve.

The results and the ledger are committed back to the development branch, also if the run fails. I then report:

- the measured costs
- the judged averages with the rubric and limitations
- the failures by category
- what the small-model check adds

Baseline and post-remediation figures are kept apart.

## 8. Decisions alongside the approval (recommendations, not assumptions)

| Question | Recommendation |
|---|---|
| Keep $24 with a 17% margin, or raise Stage B to $26 (25% margin)? | **Keep $24.** No step can overspend, and the judge is the least certain cost. If it runs out, some answers are left unjudged and are reported as such; that is not an overspend. |
| Retire the old evaluation workflow's push trigger on the preview branch? | **Yes.** It would land at the next preview checkpoint (fast-forward). Until then, I do not push any request file there. |
| The plan-draft comparison with and without the catalog cache | **Defer.** The catalog cache costs more below about 500 subscribers (`ECONOMICS.md`, finding E-2), so it should stay off for now. It is not in Stage B. |
| Stage D's margin | Decide when Stage D is proposed, on Stage B's measured costs. |

## 9. Remaining risks

- **A lost runner.** If GitHub's runner is lost mid-run (rather than failing), the ledger from that run is not
  committed. The provider limit is then the backstop. Before any re-run, compare the provider's usage page with the
  ledger.
- **Coach costs are estimates.** They come from the cost model until Stage B measures them. The $1.40 member budget
  stays until then.
- **One development set.** The judged averages on 160 Biblical questions and 74 coach items come from one
  development set. They show where answers stand; they do not settle any target judged on a sealed set.
