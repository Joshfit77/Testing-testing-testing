# Bringing `main` up to date: consolidation audit (10 December 2026)

**Status: merged on 10 December 2026 with the founder's approval.** Pull request 14 was merged with a merge commit,
`d22dd87ee7db3a1426777d4159ca3a2e2d86b93e`. Its parents are the old `main` (`aad49a15`) and the approved source
(`2fa01260`). After the merge `main` has the same tree as the source, all 1,137 commits are in its history, and no
branch was deleted or rewritten. Nothing was deployed and no flag changed. The sections below are the audit as it was
written before the merge.

## 1. Summary

| Question | Answer |
| --- | --- |
| Most current, most complete branch | `claude/sharp-cray-8y0uuv` (development) and `claude/narrow-gate-biblical-ai` (private preview). They point at the same commit and move together. The proposed source is the commit this document is committed in. |
| How far `main` is behind | `main` is `aad49a15` (17 October 2026). The source holds every one of its commits and adds 1,135 more (before this document's own commit). `main` has nothing the source lacks. |
| Merge conflicts | None possible: `main` is an ancestor of the source, so the merge is a fast-forward. |
| Work only on other branches | Nothing the app needs. 39 of the 48 remote branches are fully contained in the source. The other 9 were checked commit by commit (section 3). |
| Open pull requests | 11 (#3–#13). Every head commit is already contained in the source. |
| Uncommitted or unpushed work | Stage F evaluation preparations and this documentation, committed with this document. One local stash and one local-only branch are described in section 4. |
| Secrets | gitleaks found no leaks in the 1,086 commits between `main` and the source, nor in the full history (1,194 commits). |

## 2. Branch ancestry

- `main` → `aad49a15`, 2026-10-17, "last updated" date GitHub shows.
- `claude/narrow-gate-biblical-ai` = `claude/sharp-cray-8y0uuv` → `a4322c87` before this commit (2026-12-10).
- `git merge-base origin/main a4322c87` = `aad49a15`, so `main` is a strict ancestor (`git rev-list --count a4322c87..origin/main` = 0).
- The source contains the earlier integration branches named in `BRANCH_CONSOLIDATION_REPORT.md`: `release/narrow-gate-production-consolidation`, `claude/rc-testflight-1`, `claude/legal-remediation`, `claude/rc-verification`, `claude/free-pro-membership`, `claude/friends-challenges` and the rest.

### What the source contains that `main` lacks (checked against the code, not commit messages)

| Area | Present in the source |
| --- | --- |
| Security | Admin MFA (aal2 in `is_admin`), session maximum age and Secure cookies, account-swap guard, shared rate limiter (`src/server/rate-limit.ts`), stored-record prompt-injection defences, billing tables unwritable by members |
| Production | Native GPS run journal (iOS and Android), outage-aware Stripe replay, trigger-free storage quotas, workout drafts and conflict merge, account deletion completion, 101 migrations |
| Membership | Free / Plus / Pro (Pro $24.99 a month, $149.99 a year), Stripe and RevenueCat (live payments **not** activated), entitlement checks server-side |
| Fitness AI Coach | One coach with 13 read and 9 proposal tools, program generation with deterministic checks, safety screen, app-wide AI budget, founder-only live gate (`ai_coach_public` off) |
| Biblical AI | Offline BSB Bible, hybrid retrieval, quotation verification, crisis handling. Behind the `biblical_ai` flag, **off** for members |
| Faith | Always-on Christian identity (migration `20261202000103` retired the on/off toggle), Faith tab, achievements with verified Scripture |
| Experience | Redesigned onboarding, nutrition dashboard and Food IQ, achievements collection, running map and splits, 217 exercise demonstrations |

## 3. Branches with commits not in the source

Each was compared patch by patch (`git cherry`). None holds app code the source lacks.

| Branch | Unique commits | Finding | Action |
| --- | --- | --- | --- |
| `bsb-bible-data` | 1 | Raw BSB source text; the app bundles its own processed Bible | Keep the branch; no merge |
| `claude/3d-athlete-prototype` | 2 | Standalone 3D experiment; the founder chose 2D permanently | Keep; no merge |
| `claude/animated-opening-demo` | 2 | Two IP drafts (`docs/TECHNOLOGY_PATENT_LANDSCAPE.md`, `docs/IP_PRELAUNCH_RISK_REGISTER.md`) superseded by `docs/launch-audit/FINAL_PATENT_REVIEW.md`, `FINAL_TRADEMARK_REVIEW.md` and `docs/legal-audit-2026-11-16/` | Keep; no merge |
| `claude/claude-ltp8ut` | 1 | A separate website (another project) | Keep; no merge |
| `claude/new-session-rv5wiw` | 2 | A separate website (another project) | Keep; no merge |
| `claude/cool-gauss-hhzt4p` | 55 | A separate website with no common ancestor | Keep; no merge |
| `claude/privacy-policy` | 2 | Older legal text with outdated prices; superseded | Keep; no merge |
| `claude/production-readiness` | 12 | Superseded: RevenueCat, consent records and shared rate limits are all in the source in later form | Keep; no merge |
| `claude/rc-offline-fix` | 1 | Service-worker change already in the source | Keep; no merge |

No branch is deleted.

## 4. Local-only work (this workspace, not on GitHub)

| Item | Finding |
| --- | --- |
| Branch `wt/bible3` (4 commits) | Biblical retrieval round 3, deliberately not merged (no measured gain). Already preserved in the repository as `docs/phase-5/retrieval-round-3-not-merged.patch` with `BIBLICAL-RETRIEVAL-ROUND-3.md`. Pushing the branch itself would need the founder's permission. |
| Branches `premium-ux-final`, `premium-ux-food`, `premium-ux-run`, `wt/bible`, `wt/econ`, `wt/budget` | Contained in the source (or patch-equivalent). |
| `stash@{0}` (20 November 2026) | Exercise-motion experiments, superseded by the P3 animation rebuild. |
| Local `claude/narrow-gate-biblical-ai`, `claude/rc-testflight-1` | Behind their GitHub copies, with no local-only commits. |

## 5. Test results on the proposed source

Run in a fresh checkout of the source with local Supabase; no paid AI service was called (API keys removed from the environment, provider address pointed at a refusing port).

| Check | Result |
| --- | --- |
| Typecheck (`tsc --noEmit`) | Pass |
| Lint (`eslint .`) | Pass: 0 errors, 0 warnings |
| Unit tests (Vitest, jsdom) | 469 files; 8,891 passed, 1 skipped, 0 failed |
| Integration tests (real local Supabase database) | 140 files; 928 passed, 1 skipped, 0 failed |
| Production build (`next build`) | Pass, including the React hydration-fix check |
| Secrets (gitleaks) | No leaks: `main..source` and full history |
| End-to-end (Playwright) | Not run here; not part of `ci.yml` (see `IMPLEMENTATION_STATUS.md`, verification) |
| Stage F rehearsal (no cost, stand-in provider) | 14 of 15 steps run (the free "key" step is skipped by design in stand-in mode), 0 errors, all coach gates pass |

## 6. Risks

1. **The repository is public.** Anyone can read it today, including the evaluation sets (sealed by hash, but readable). Consider making it private before sharing more widely; that is a GitHub setting, not a code change.
2. **Eleven older open pull requests** (#3–#13) are fully contained. Once `main` moves, GitHub will mark #11 and #13 (which target `main`) as merged; the others target older branches. Closing the rest is the founder's call.
3. **No branch protection on `main`** could be confirmed (the GitHub API refused the check to this integration). A fast-forward needs nothing special, but protection rules, if any, apply.
4. **Timing-sensitive unit test.** `preview-simulated-biblical-ai.test.ts` once exceeded its 5-second limit under heavy CPU load and passed when re-run alone.
5. **Not launched.** Live payments, public AI access and the Biblical AI stay off; merging changes no flag and deploys nothing.
6. **Open founder decision.** Biblical AI Free-tier limits in its config versus `src/lib/plans.ts` (limitation 8 in `IMPLEMENTATION_STATUS.md`). Not a merge blocker: the feature is off.
7. **Phase 5 is not complete.** The final paid evaluation (Stage F) is prepared but not approved or run.

## 7. Proposed merge strategy (for approval)

1. Open a pull request from `claude/sharp-cray-8y0uuv` into `main` (done: pull request 14, merged 10 December as `d22dd87e`). CI (`ci.yml`) runs on it.
2. After the founder approves: merge with **"Create a merge commit"**, or fast-forward `main` to the source. Do **not** squash or rebase: both would rewrite 1,135 commits into new ones and lose the history.
3. Delete no branch, including the source branch; leave the preview branch where it is.
4. After the merge: confirm `main` equals (or has as its first parent) the source commit, CI is green on `main`, and the README renders on the repository page.
5. Nothing is deployed and no flag changes; production deploy and payment activation remain separate approvals.
