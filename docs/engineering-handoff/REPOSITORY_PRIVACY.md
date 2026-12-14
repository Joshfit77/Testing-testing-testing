# Making the repository private, and what it means for the sealed evaluation sets

Written 10 December 2026. Nothing here has been changed: only the owner (`Joshfit77`) can change visibility. This
updates `docs/security/MAKE_REPOSITORY_PRIVATE.md` (24 November) with what changed since: `main` is now the current
app, a GitHub Pages site and Dependabot are active, and the Stage F sealed sets were pushed today.

## 1. Facts checked today

| Fact | Value | How checked |
| --- | --- | --- |
| Visibility | Public | GitHub API, 10 December |
| Forks / stars / watchers | 0 / 0 / 0 | GitHub API, 10 December |
| GitHub Pages | On, deployed from branch `claude/cool-gauss-hhzt4p` (a separate website, last deployed 9 October), **not** from `main` | GitHub deployments API |
| Collaborators | `Joshfit77` (owner), `desourich-creator` (write), as recorded on 24 November | Not re-checked: the API refused this request from this session |
| Workflows that start on a push to `main` | CI, iOS checks (Mac runners), Android test APK, BSB text and food database (only when their own files change) | `.github/workflows/*.yml` |
| Scheduled workflow | Billing reconciliation, every 30 minutes, **dormant** unless the `BILLING_RECONCILE_URL` variable is set | `.github/workflows/billing-reconcile.yml` |
| Dependabot | Active on `main` since the merge (version-update runs started 10 December) | Actions run list |
| Codespaces preview | Runs in the codespace owner's own account; the preview address is private to that owner | `.devcontainer/devcontainer.json`, `docs/PREVIEW.md` |

## 2. What changes when the repository becomes private

| Area | Effect | What to do |
| --- | --- | --- |
| Collaborators | Keep their access unchanged | Confirm `desourich-creator` is John; add the reviewing engineers as collaborators (write) only if they need to push branches, otherwise share read access another way (e.g. a temporary collaborator invite you remove after the review) |
| Codespaces preview | Keeps working for anyone with access; codespace usage is billed to the person who creates the codespace on either visibility | Nothing, beyond giving reviewers access if they should open the preview |
| GitHub Actions | Minutes become billed against the account's monthly allowance; Mac runners count at a multiple. The iOS checks run on every push to `main` that touches app code (~34 Mac minutes per run, as measured in November) | Set an Actions budget with "stop usage at limit" before switching (Settings → Billing → Budgets). Re-check current prices on GitHub's billing pages on the day |
| Branch rules and the `testflight` environment | On GitHub Free these protections are not available for private repositories; GitHub Pro keeps them | Buy GitHub Pro the same day, or accept losing them |
| GitHub Pages (the separate website on `claude/cool-gauss-hhzt4p`) | On GitHub Free a private repository cannot publish Pages, so that site goes offline; on Pro it can stay published (and stays public) | Decide whether that site is still needed. If so, move it to its own repository first or use Pro |
| `android-latest` test APK download | Only signed-in people with access can download it | Tell testers to sign in |
| Claude Code sessions | Keep working while the Claude GitHub App has access to the repository | Nothing |
| Dependabot alerts and version updates | Keep working | Nothing |
| Secret scanning alerts | May need a paid add-on for a private personal repository | The repository's own gitleaks scan in CI keeps running |
| Stars/watchers | Removed (there are none) | Nothing |
| Existing copies | Making it private does not recall copies already cloned. There are 0 forks; clones cannot be counted | Record the dates things were public (section 4) |

## 3. Steps, in order

1. Decide on GitHub Pro (recommended, so branch rules and the protected `testflight` environment survive).
2. Settings → Billing → Budgets: set an Actions budget and tick "Stop usage when budget limit is reached".
3. Decide what happens to the Pages website on `claude/cool-gauss-hhzt4p` (keep on Pro, move, or let it go offline).
4. Settings → Collaborators: confirm the list; decide how the reviewing engineers get access.
5. Settings → General → Danger Zone → Change visibility → Make private → type the repository name.
6. Afterwards, check:
   - Settings → Rules: the ruleset still shows Active, and the `testflight` environment still has its branch rule and secrets.
   - John, signed in, can open the repository.
   - Actions: run CI by hand on `main` and confirm it is green.
   - A Claude Code session can still open the repository.
   - The codespace preview still starts.
7. Tell your attorney from which date the legal, trademark and patent documents were public (the repository was
   created 29 September 2026).

## 4. Do the publicly readable sealed evaluation sets need replacing?

**What is exposed.** The sealed sets are stored as plain gzip files. "Sealed" means their content is fixed by a
SHA-256 hash, which tests check, so nobody can change them unnoticed. It does **not** mean encrypted: anyone who
downloads a public file can decompress and read it.

The Stage F sets (`tests/fixtures/stage-f/`, 10 sets, 321 items) have been public since about 14:25 UTC on
10 December 2026, when they were pushed. Earlier stages' sealed sets have been public since 4 December (27 sealed
files in total).

**Assessment: replacing the Stage F sets is not required to keep the evaluation valid, on four conditions.** The
risks to a held-out evaluation are:

| Risk | Applies here? | Why |
| --- | --- | --- |
| The model under test has seen the questions | No, if Stage F runs soon | The models' training data predates 10 December 2026, and neither assistant can browse the web (no web tools in `src/`). A model trained later on public GitHub could see them, so the sets should not be reused for a future model |
| The developers tuned the app against the questions | Controlled by process, not by secrecy | The rules forbid opening them. The hash tests prove the files are unchanged. No one has read them to tune since they were sealed; the authors self-reviewed their labels |
| An outsider games the result | No | There is no leaderboard or incentive; 0 forks and 0 stars |
| The judge model sees them | No | Same reasons as the model under test |

**Conditions for keeping them:**
- Run Stage F before any model or provider change.
- Make the repository private before or soon after the run.
- Disclose the exposure in the Stage F report.
- Treat the sets as single-use: once Stage F runs they become development material anyway.

**Recommendation for future evaluations:** keep sealed sets out of any public repository. Options are a private
repository, or files encrypted with a key held as an Actions secret and decrypted only inside the paid workflow.
That way the safeguard is real secrecy and not only process.

**If you prefer strict hygiene anyway:** the alternative is to commission fresh Stage F sets before the run. That
means new author agents, new hash seals, and a repeat of the free stand-in rehearsal. It costs time, not API money.
It also delays Stage F, and it gains little while the conditions above hold.
