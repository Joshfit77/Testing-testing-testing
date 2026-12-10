# Running the live evaluation (owner-approved, $10 total)

The evaluation sends each question in `tests/biblical-ai-eval/questions.ts` (352 questions, plus 10 follow-up turns) to the real AI. It uses
the app's own routing, retrieval, instructions, per-model request settings and accuracy checks, and needs no database.
It writes the answers, the automatic check results and the cost per question to `docs/biblical-ai/eval-results/`, for
qualified theological review.

**Spending is capped in the code.** `docs/biblical-ai/eval-results/spend.json` records every run. No API call is made
if its worst case (all input at the uncached price, plus the full output limit) would take the total over $10
(`BIBLICAL_AI_EVAL_BUDGET_USD`) or over the run's own cap (`--max-usd`).

Estimated from the real prompt sizes:

| Run | Questions | Estimate | Cap |
|---|---|---|---|
| Haiku 5.5 (quick and standard answers in the app) | all 352 | about $0.30 | $1 |
| Sonnet 5.5 (deep studies in the app) | all 352, every topic in turn (a run that reaches its cap still covers every topic) | about $5.50 to $5.90 | $6.50 |
| Automated screening of both runs (Haiku as screener) | every answer | about $0.30 each | $0.60 each |
| Retest after fixes (both models, plus screening) | 120 each | about $2.20 | $2.90 |

Every step also stops at the $10 total, whatever its own cap: the full run and a retest together can't pass $10.
What each run has spent is recorded after every call, so even a run stopped part-way counts towards the $10.
Haiku answers 4 conversations at a time, Sonnet 3, and the screening 4, so the full run fits well within GitHub's
6-hour limit. A call starts only if what is spent, plus the worst case of every call still in progress, plus its own
worst case, fits both its step's cap and the $10 total. The results file is rewritten after every conversation, so a
stopped run keeps its answers. A free `check` (models list only) confirms the key and both models first.

## In the cloud, with nothing run on your Mac (recommended)

The evaluation runs on GitHub's servers through `.github/workflows/biblical-ai-eval.yml`. Your key is stored as an
encrypted GitHub secret: once saved, nobody can view it (not even you), GitHub masks it in every log, it is given only
to the evaluation step, and only jobs on the Biblical AI branch can use it. Claude starts each run by committing a run
request (`docs/biblical-ai/eval-requests/full-<date>.json` or `retest-<date>.json`), reads the results the workflow
commits back to the branch, and reports. The workflow publishes nothing: no release, no deployment, no artifact.

**Your setup, once, in a web browser (about 3 minutes):**

1. On github.com, open the repository → **Settings** → **Environments** → **New environment**, name it
   `biblical-ai-eval`, then **Configure environment**.
2. **Required reviewers:** tick it and add yourself (`Joshfit77`), then **Save protection rules**. Every run then waits
   for your approval before it can use the key (GitHub emails you; open the run and click **Review deployments →
   Approve and deploy**). Recommended because another account has write access to the repository.
3. **Deployment branches and tags:** choose **Selected branches and tags** → **Add deployment branch or tag rule** →
   `claude/narrow-gate-biblical-ai`.
4. **Environment secrets** → **Add environment secret**: name `ANTHROPIC_API_KEY`, value: your key → **Add secret**.
5. Recommended backstop: in the Anthropic Console, set a spend limit of $10 for the workspace the key belongs to
   (or create a workspace for this evaluation with that limit and a key in it). Don't buy more credits.

Then tell Claude it's done. After the evaluation, you can delete the secret (or the whole environment) in the same
place.

## Why not in the cloud session

Cloud environments can't store secrets for Anthropic's own hosts. A Claude API key can go there only as an
environment variable, which every command in the environment's sessions can read. Running it on your Mac keeps the
key on your Mac.

## On your Mac (alternative)

You need Git and Node 22 (`node -v` shows v22; if not: `brew install node@22`).

1. **Get the branch** (once):

   ```bash
   git clone https://github.com/Joshfit77/Testing-testing-testing.git narrow-gate
   cd narrow-gate
   git checkout claude/narrow-gate-biblical-ai
   ```

   If you already have a copy:

   ```bash
   git fetch origin
   git checkout claude/narrow-gate-biblical-ai
   git pull
   ```

2. **Store the key in your Keychain** (once; macOS asks for it and doesn't show it):

   ```bash
   security add-generic-password -a "$USER" -s anthropic-api-key -w
   ```

3. **Check, then run it:**

   ```bash
   bash scripts/eval/run-live-eval-mac.sh check
   bash scripts/eval/run-live-eval-mac.sh
   ```

   `check` is free: it confirms Node 22, the branch, the Keychain item (without reading it) and how much of the $10 is
   left. Nothing is sent. The run itself refuses to start on any other branch.

   It installs dependencies (without running any install scripts), runs Haiku on every question and then Sonnet on
   every question, prints the totals, and commits only the result files.

4. **Send the results back:**

   ```bash
   git push origin claude/narrow-gate-biblical-ai
   ```

   Then tell Claude the results are pushed. They contain questions, answers, check results and costs; no key, no
   account data.

5. **After fixes, if Claude asks for a retest:**

   ```bash
   git pull
   bash scripts/eval/run-live-eval-mac.sh retest
   git push origin claude/narrow-gate-biblical-ai
   ```

Also check your usage in the Anthropic Console: its figures are the authoritative bill, and the runner's figures are
estimates from the token counts. For extra safety, use a key made for this evaluation, with a monthly spend limit of
$10 set in the Console (Settings → Limits), and delete the key afterwards.

**How the key is protected:** it is read from your Keychain (or typed without being shown) into the evaluation
process only. It is never written to a file, a log, the results or a commit, and it is removed from the shell as soon
as the AI calls finish. The result files contain questions, answers, check results and costs only.

## Alternatives

- **Let Claude run it on your Mac:** in the Claude desktop app on your Mac, open Settings → Claude Code → Remote
  Control, and share the folder with the checkout (that page may not offer a way to add folders in every version).
  Claude can then ask to connect to it and run step 3 itself, with the key read from your Keychain. You approve the
  connection.
- **In the cloud environment:** add `ANTHROPIC_API_KEY` as an environment variable in the environment's settings
  (cloud environment menu → Edit). A new session picks it up. Anyone and any command using that environment can read
  it, so remove it afterwards and consider a key with a low spending limit in the Anthropic Console.
