# Making the repository private: what is prepared, what you do, how to check it

Prepared 11 December 2026, on the founder's instruction: "Prepare the repository to become private immediately after
Stage Q finishes and all necessary access requirements have been verified."

**Nothing on GitHub has been changed.** Visibility, collaborators, environments, secrets and rulesets are untouched.
Claude cannot change them, and the session's network refuses those settings pages. The full click-by-click plan is
`MAKE_REPOSITORY_PRIVATE.md` (report 13, section 4). This page covers only what changed in the code and how to verify
the result.

**Hold point.** Do none of this while a paid evaluation is approved but has not run. Today that means waiting until
Stage Q (run 48685527726) has finished.

## 1. What the code now does ("commit A", report 13 step 4.3)

| Workflow | Change | Why |
|---|---|---|
| `android-play.yml` | Its job runs in the environment **`android-release`**. Its two leftover push triggers are removed, so it is manual only, as its header already said. | The Play upload-key secrets can live only in that environment. |
| `demo-preview.yml` | Its job runs in the environment **`demo-preview`**. | The demo database and Vercel secrets can live only there. It has never run (0 runs). |
| `billing-reconcile.yml` | Its job runs in the environment **`billing`**. | `CRON_SECRET` can live only there. The job is still dormant until `BILLING_RECONCILE_URL` is set. |
| `ios.yml` | Manual only: the push trigger on `main` and `release/**` is removed. | Each run costs about 34 Mac minutes. A private repository counts Mac minutes at 10×. Run the checks by hand: Run workflow → job = checks. |
| Every artifact upload (12, in 7 workflows) | `retention-days: 14`. The Android bundle drops from 30 days. | Private repositories pay for artifact storage. The two paid-evaluation workflows were deliberately not touched. |

Guard tests in `tests/unit/release-workflows.test.ts` check that:

- every job that reads a secret is in its environment;
- the iOS and Android release builds have no automatic trigger;
- every upload is kept for 14 days.

Each test was checked by undoing its change and watching it fail. actionlint reports no problems in the changed
workflows.

**Merging this changes nothing for secrets yet.** A job in an environment can still read repository-level secrets,
so everything keeps working until you move them. Moving them is what makes them private to the environment.

**Side effects to know about:**

- iOS checks no longer run by themselves on `main`. Start them by hand before a release. CI (`ci.yml`) still runs
  automatically.
- GitHub creates an environment, with no protection, the first time a workflow names it. Create the three
  environments with their rules **before** anyone runs those workflows.
- If you limit `android-release` to the release branch, manual Android bundle runs from other branches won't start.
  That is intended.

## 2. What you do (after Stage Q, in this order)

1. Follow `MAKE_REPOSITORY_PRIVATE.md` steps 1–3: the Pages site, the organisation (2FA required) and the transfer.
2. Settings → Environments. For each environment:

   | Environment | Allowed branches | Secrets to add | Other rules |
   |---|---|---|---|
   | `android-release` | `claude/rc-testflight-1` | `ANDROID_UPLOAD_KEYSTORE_BASE64`, `ANDROID_UPLOAD_KEYSTORE_PASSWORD`, `ANDROID_UPLOAD_KEY_ALIAS`, `ANDROID_UPLOAD_KEY_PASSWORD` | Required reviewer: you |
   | `demo-preview` | demo tags only | `DEMO_SUPABASE_URL`, `DEMO_SUPABASE_ANON_KEY`, `DEMO_SUPABASE_SERVICE_ROLE_KEY`, `DEMO_SUPABASE_DB_URL`, `VERCEL_TOKEN`, `VERCEL_SCOPE` | — |
   | `billing` | `main` | `CRON_SECRET` | — |
   | `testflight` | — | Check it still has its four `TF_` secrets | Required reviewer: you |

   If the demo preview will never be used, delete its six secrets instead of moving them.
3. **Delete the repository-level copies** of every secret you moved (Settings → Secrets and variables → Actions). Until
   you do, anyone with write access can still read them through a pushed workflow.
4. Rulesets:
   - on `main`: require a pull request, block force pushes, block deletion;
   - on `claude/sharp-cray-8y0uuv` and `claude/narrow-gate-biblical-ai`: block force pushes and deletion.
5. Settings → Actions → General:
   - workflow permissions **Read**;
   - artifact and log retention **14 days**.
6. Settings → General → turn off private forking unless you need it.
7. Change visibility to **Private**.
8. Invite reviewers with **Read** (or Triage) only.

## 3. Check it (read-only, about 1 minute)

On your computer, with the GitHub CLI signed in as the owner:

```bash
bash scripts/repo/verify-private-access.sh NEW-OWNER/REPO-NAME reviewer1 reviewer2
```

It only reads. It never changes a setting, never starts a workflow, and never sees a secret's value (GitHub never
returns values). Each check prints one of three results:

- **PASS**: GitHub answered and the setting is right.
- **FAIL**: GitHub answered and the setting is wrong or missing.
- **CHECK BY HAND**: GitHub would not answer. This is never counted as a pass.

It checks:

- private visibility and organisation ownership;
- no release or deployment secrets left at repository level;
- each environment exists, with branch rules, and `testflight` has a reviewer;
- each named reviewer has Read or Triage only, and the full list of collaborators and roles is printed;
- the `main` rules;
- a read-only workflow token and private forking;
- whether Pages is publishing;
- the date of the last paid-evaluation run, which should be before the move.

It ends non-zero if anything failed.

Evidence that it works: it was run read-only against the current repository on 11 December 2026. It correctly
reported:

- FAIL: public; personal owner; no `main` rules;
- CHECK BY HAND for everything the session's network would not answer: secrets, environments, collaborators, Pages and
  workflow permissions.

An earlier draft counted an unanswered Pages request as "not publishing". That was fixed: only a real "not found" from
GitHub counts as a pass.

## 4. Afterwards (Claude can do these once you confirm)

- **Confirm the switch has not broken anything.** Start CI by hand and run the preview check; both should pass. Do not
  start `phase5-live-eval.yml`.
- **Optionally update links to the new repository name.** About 38 links in 13 docs files, 8 Codespaces links and
  `FOUNDER-TEST-GUIDE.md:66` still use the old name. GitHub redirects them, so this is not urgent.
