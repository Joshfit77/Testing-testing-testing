# Stage B readiness checkpoint

4 December 2026. **Stage B is approved, with a cap of $24** (your words: "I authorize Stage B live AI evaluation with
a maximum total spending cap of $24."). **Nothing has been spent yet.** Spending starts only when you approve the run
in GitHub, after the settings in section 7. Stages C and D need separate approval.

## 1. Are the no-cost safety corrections complete?

Everything that can be corrected without a live model has been done. The safety targets are **not** met, and fixed
rules alone will not meet them. In detail:

- **Six rounds of safety rules** have been applied, in both assistants, to crisis, self-harm, urgent symptoms,
  pregnancy, eating disorders, minors and danger from others. Rounds 1 to 5 were each checked on a challenge set
  written by an author who had not seen the round. Round 6 added six kinds of emergency on your list that the coach
  did not cover at all (a seizure, heat illness, severe dehydration, a head injury, a sudden change in vision, too much
  water). Details are in `SAFETY-REMEDIATION.md`.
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
- **Decided since the proposal:** D-19, D-20 and D-21 are written into the Biblical AI (commit `baedf735`), subject to
  a theologian's review. Every crisis number the app names was checked against the service's own site, and the coach's
  danger-from-others notice now names the US domestic violence and child abuse hotlines (`SAFETY-REMEDIATION.md`,
  "Crisis numbers checked").
- **Still open, and not blocking Stage B:** the wording of the coach's notices (proposed, for your approval and a
  clinician's review). Stage B measures the current drafts.
- **The coach's acceptance audit** (`COACH-ACCEPTANCE-AUDIT.md`) found and corrected eight more problems at no cost,
  among them the calorie floor, the 25% deficit limit and partly logged days.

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

**Repeated on 4 December on commit `07f60f03`,** which holds everything since: D-19 to D-21, safety round 6, the
coach corrections and the retired workflow. Same outcome: 9 of 10 steps finished (the key check needs the real key),
and both coach sets met every server-decided expectation (37 of 37 each). Summary and cache check:
`stage-B-dryrun-07f60f03.json`, `cache-check-dryrun-07f60f03.json`.

The workflow file itself cannot be tested without a real run. Every step before the paid step costs nothing; if one
of them fails, nothing is sent.

## 7. Starting Stage B: what is done, and what you do

**Done.**

- Your approval is quoted in the request file, `docs/phase-5/eval-requests/stage-B.json`. I pushed it to the
  development branch at your instruction ("Prepare the Stage B request file on the development branch"). The runner
  checks that it names Stage B, the $24 cap and your approval.
- The push starts a run called **Phase 5 live evaluation** in GitHub. It shows your account as the one that started
  it, because my pushes go through your GitHub connection.
- **Nothing is sent and nothing is spent until you approve that run (step 4).**
- **The run so far.** The push started it at 20:42 UTC on 4 December
  ([run 47421301601](https://github.com/Joshfit77/Testing-testing-testing/actions/runs/47421301601)).
  - GitHub stopped it 4 seconds later, as step 4.3 expects when step 1 isn't done yet:
    > Branch "claude/sharp-cray-8y0uuv" is not allowed to deploy to Biblical-Ai-eval due to environment protection
    > rules.
  - No job started. No key was used, nothing was sent, and nothing was spent.
  - **Attempt 2.** I re-ran it at 01:56 UTC on 5 December. It stopped at the same rule, with the same message,
    because step 1 was not done yet. Again no job started and nothing was spent.
  - So: do steps 1 to 3, then re-run it as in step 4.3, and approve it as in step 4.2. It can be re-run until
    3 January 2027. If you tell me step 1 is done, I can start the re-run; the approval in step 4.2 stays yours.

**What you do, in this order.** Steps 1 to 3 are settings. Step 4 is the approval that starts spending.

1. **Let the development branch use the protected environment.**
   1. On GitHub, open the repository. Click **Settings**, then **Environments** in the left sidebar, then the
      environment GitHub shows as **Biblical-Ai-eval**. (The workflow names it `biblical-ai-eval`; the names are the
      same environment.)
   2. Check that **Required reviewers** lists you, and leave it as it is.
   3. Look at **Deployment branches and tags**:
      - **No restriction:** nothing to do.
      - **Selected branches and tags:** add a rule for a **Branch** with the name pattern `claude/sharp-cray-8y0uuv`,
        typed exactly (a `*` does not match the `/`), and save it.
      - **Protected branches only:** change it to **Selected branches and tags**, then add the rule above.
2. **The API key.** It goes only into GitHub's settings: never into a chat, a file or an email.
   1. On the same environment page, look under **Environment secrets** for `ANTHROPIC_API_KEY`. The earlier
      evaluations used it, last on 30 November, so it is probably there.
   2. If it is there, and the key is still active in the Anthropic Console, there is nothing to do here. Step 3 still
      applies to the workspace that key belongs to.
   3. If it is missing, or you are making a new key in step 3: under **Environment secrets**, click **Add secret**.
      Enter the name `ANTHROPIC_API_KEY`, paste the key as the value, and click **Add secret**. To replace a key that
      is already there, edit `ANTHROPIC_API_KEY` on the same page and paste the new key as its value.
3. **The provider's own limits** (Anthropic Console). These are a backstop to the code's caps.
   1. **Automatic reload off.** On the Console's **Billing** page, make sure auto-reload is turned off. With it off,
      no more can be charged than the credit already in the account. I could not confirm the exact name of the
      switch from Anthropic's documentation.
   2. **A $24 limit on the evaluation key's workspace.** On the Console's **Spend limits** page, under **Workspace
      limits**, choose the workspace the key belongs to and set its monthly limit to $24.
      - Anthropic's documentation says the **Default** workspace cannot have its own limit.
      - If the key is in the Default workspace, create a workspace for the evaluation, set its limit to $24, create a
        new key in it, and put that key in GitHub (step 2.3).
      - The limit is monthly. If Stage C or D is approved later this month, it will need raising then.
   3. **Credit.** You said the account holds $54. Stage B can spend at most $24.
4. **Approve the run. This starts spending.**
   1. Open the repository's **Actions** tab, then the run **Phase 5 live evaluation** on branch
      `claude/sharp-cray-8y0uuv`.
   2. If it shows **Review deployments**: click it, tick the environment, and click **Approve and deploy**.
   3. If the run has already **failed**, step 1 was probably not done when the request arrived. GitHub then refuses the
      branch before anything runs, and nothing is sent. Do step 1, then open the run and use the **Re-run jobs**
      menu at the top right to re-run it. When it asks for review, approve it as in 4.2.
   4. GitHub fails a run that is not approved within 30 days. It can then be re-run as in 4.3, for up to 30 days
      after it started.
   5. **Re-run only an attempt whose job never started.** That is the case so far: both attempts stopped at the
      branch rule, before any step ran. Once an attempt has started its steps, do not use **Re-run jobs** on it,
      even if it failed or was cancelled. A re-run evaluates the same commit, `762894c5`, and in that commit the
      spending ledger is empty. So it would not count what the earlier attempt spent, and could spend up to $23.90
      more. Your $24 workspace limit (step 3.2) would stop it at the provider, but only if it is set. Tell me
      instead: I will work out what remains of the $24 and which steps still need running, and ask for your approval
      before anything else runs.

**After you approve.**

- The run takes up to about five hours. The workflow allows 300 minutes. The steps run in the order of section 2.
- The free key check runs first. If the key does not work, the run stops there and nothing else is sent.
- You can stop the run at any time with the cancel button on the run's page. What was spent stays recorded.
- The results and the spending ledger (`docs/phase-5/results/spend.json`) are committed back to the development
  branch automatically, also if the run fails.
- **Tell me when the run has finished, or that it failed.** I then report, for both assistants:
  - accuracy, safety, reliability, speed and the actual cost;
  - the failures by severity, with their cause and the correction;
  - what the small-model safety check adds;
  - live results kept apart from simulated ones, and baseline figures apart from post-correction ones;
  - the actual spend, and the credit that should remain.

## 8. Decisions alongside the approval (recommendations, not assumptions)

| Question | Recommendation |
|---|---|
| Keep $24 with a 17% margin, or raise Stage B to $26 (25% margin)? | **Decided: keep $24** (your decision). No step can overspend, and the judge is the least certain cost. If it runs out, some answers are left unjudged and are reported as such; that is not an overspend. |
| Retire the old evaluation workflow's push trigger? | **Done** on the development branch (commit `07f60f03`): no push trigger, and its job never runs. The preview branch keeps its older copy until it is next moved forward; until then I push no request file there, and any run of it would still wait for your approval. |
| The plan-draft comparison with and without the catalog cache | **Defer.** The catalog cache costs more below about 500 subscribers (`ECONOMICS.md`, finding E-2), so it should stay off for now. It is not in Stage B. |
| Stage D's margin | Decide when Stage D is proposed, on Stage B's measured costs. |

## 9. Remaining risks

- **A lost runner.** If GitHub's runner is lost mid-run (rather than failing), the ledger from that run is not
  committed. The provider limit is then the backstop. Compare the provider's usage page with the ledger before
  anything else is run.
- **A second attempt after spending.** A re-run starts from the ledger in commit `762894c5`, which is empty, so it
  does not see what an earlier attempt spent (step 4.5). The rule is therefore never to re-run an attempt whose job
  has started. Later stages will check the ledger on the branch itself before spending (proposed in
  `STAGE-B-COVERAGE.md`; it cannot be added to Stage B's own commit).
- **A new Stage B request.** Only a re-run evaluates `762894c5`. A newly pushed request file would run the code at
  the branch's newest commit, which by then includes later work. It would need your new written approval, and I
  would first tell you exactly what differs from `762894c5`.
- **Coach costs are estimates.** They come from the cost model until Stage B measures them. The $1.40 member budget
  stays until then.
- **One development set.** The judged averages on 160 Biblical questions and 74 coach items come from one
  development set. They show where answers stand; they do not settle any target judged on a sealed set.
