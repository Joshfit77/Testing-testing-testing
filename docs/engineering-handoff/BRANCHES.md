# Branch inventory and proposed structure

Taken on 12 December 2026 from the 55 branches on GitHub (`git for-each-ref` after a full fetch), and re-checked at the
end of Phase 6 (`git ls-remote`): the same 55 branches, none added or removed. "Ahead / behind" counts commits against
`main` (`f6b6c91a`). Nothing here has been deleted, renamed, merged or force-pushed: every change below is
a **proposal** and needs the owner's approval first.

## Rules that stay in force

- Rollback points: `136950aa` (the start of Phase 6) and `2327d1d1` (the verified Phase 6 checkpoint). Both are
  ancestors of the development and preview branches, so both are preserved. The proposed tags below make them
  permanent.
- No force-push, no history rewrite, no branch deletion and no merge into `main` without the owner's explicit approval.
- The preview branch only moves forward (fast-forward), and only after CI and the iOS checks pass on the commit.
- Dependabot pull requests are not merged (owner's rule).
- Repository visibility, ownership and collaborator permissions are not changed without approval.

## Branches in use now

| Branch | Head | Role | Ahead / behind `main` |
|---|---|---|---|
| `main` | `f6b6c91a` | Default branch. Last updated by pull request 22 (engineering handoff) | 0 / 0 |
| `claude/sharp-cray-8y0uuv` | moves with each push (`git log` is the record) | Development and integration: Phase 6 work is committed here | +49 or more / -2 |
| `claude/narrow-gate-biblical-ai` | the last commit that passed CI and the iOS checks | Codespaces preview; moved by fast-forward only after CI and iOS checks | +49 or more / -2 |

The development branch is "2 behind" only by `main`'s two merge commits (pull requests 14 and 22). Merging `main` into it
produces exactly the development branch's own tree (checked with `git merge-tree`), so those commits carry nothing it
lacks.

## Proposed structure

| Purpose | Proposed name | How it is used |
|---|---|---|
| Production reference | `main` | Changes arrive only through a reviewed pull request the owner approves |
| Development | `develop` | Created at the current development head; replaces `claude/sharp-cray-8y0uuv` as the integration branch. The old name stays until the owner approves deleting it |
| Preview | `preview` | Created at the current preview head; Codespaces is pointed at it. Fast-forward only, after CI and iOS checks |
| Phase 6 | `phase/6-design` | Optional marker branch (or tag) at the end of Phase 6, so the phase can be compared or reverted as one unit |
| Security fixes | `security/<topic>` | Short-lived, branched from `develop`, merged back by pull request |
| Infrastructure | `infra/<topic>` | Short-lived (scheduler, staging, workflows), branched from `develop` |
| Release candidates | `release/rc-YYYY-MM-DD` plus a tag `vX.Y.Z-rcN` | Cut from `develop` when a TestFlight build is made; only fixes go onto it |
| Rollback points | tags `rollback/<name>` | `rollback/phase6-start` at `136950aa`, `rollback/phase6-checkpoint` at `2327d1d1` |

Creating `develop`, `preview` and the tags adds references only; nothing is lost. The Codespaces preview and the CI
workflows that name `claude/narrow-gate-biblical-ai` or `claude/sharp-cray-8y0uuv` must be updated in the same change.

## Cleanup plan (needs approval; nothing done yet)

Safe order: (1) tag each branch to be removed as `archive/<branch>` so every commit stays reachable; (2) close the stale
pull requests listed below with a note; (3) delete the branch; (4) after 30 days without a problem, decide whether to keep
the archive tags.

### A. Fully merged into `main` (36 branches): safe to delete after approval

Every commit on these branches is already in `main`, so deleting them loses nothing even without an archive tag.

| Branch | Head | Last commit | Ahead / behind |
|---|---|---|---|
| `claude/premium-ux-refinement` | `15d621b1` | 2026-12-02 | +0 / -233 |
| `release/narrow-gate-production-consolidation` | `1197f96f` | 2026-11-27 | +0 / -369 |
| `claude/release-hardening` | `c275a808` | 2026-11-24 | +0 / -419 |
| `claude/rc-testflight-1` | `c275a808` | 2026-11-24 | +0 / -419 |
| `claude/testflight-audit-fixes` | `f870918c` | 2026-11-23 | +0 / -427 |
| `claude/testflight-final-prep` | `8420339e` | 2026-11-23 | +0 / -425 |
| `claude/exercise-priorities` | `c02ef0cf` | 2026-11-20 | +0 / -475 |
| `claude/legal-remediation` | `93e8d5d5` | 2026-11-17 | +0 / -481 |
| `claude/friends-challenges` | `fcb18ee8` | 2026-11-16 | +0 / -486 |
| `claude/pro-premium` | `fcdd1290` | 2026-11-15 | +0 / -505 |
| `release/testflight-rc-2026-11-15` | `56500ff4` | 2026-11-15 | +0 / -502 |
| `claude/finalization-qa` | `b24358bf` | 2026-11-12 | +0 / -612 |
| `claude/rc-verification` | `96be8d0f` | 2026-11-12 | +0 / -586 |
| `claude/premium-2d-exercise-animations` | `04e164f0` | 2026-11-10 | +0 / -621 |
| `release/rc-2026-11-04` | `6c0832f0` | 2026-11-09 | +0 / -674 |
| `claude/faith-discipleship` | `6c0832f0` | 2026-11-09 | +0 / -674 |
| `claude/badge-progress` | `eceaf0a5` | 2026-11-09 | +0 / -669 |
| `claude/first-time-ux` | `6b2ea6f2` | 2026-11-09 | +0 / -632 |
| `security/payment-hardening-prelaunch` | `cb831d2a` | 2026-11-03 | +0 / -816 |
| `claude/exercise-demo-25d` | `03f815a8` | 2026-11-01 | +0 / -864 |
| `claude/anatomical-3d-exercises` | `bb5aac2b` | 2026-10-29 | +0 / -909 |
| `claude/3d-in-workout` | `abe39271` | 2026-10-29 | +0 / -904 |
| `claude/workout-experience` | `17822f70` | 2026-10-28 | +0 / -967 |
| `claude/ios-ci-reliability` | `0288fe8b` | 2026-10-26 | +0 / -995 |
| `claude/free-pro-membership` | `3a08f8f0` | 2026-10-26 | +0 / -974 |
| `claude/interactive-demo` | `d35187ca` | 2026-10-26 | +0 / -971 |
| `claude/launch-audit` | `13917124` | 2026-10-25 | +0 / -995 |
| `claude/testflight-prep` | `c541d635` | 2026-10-25 | +0 / -1005 |
| `claude/android-hardening` | `f6a15aa5` | 2026-10-25 | +0 / -1003 |
| `claude/nine-features` | `1bfb5780` | 2026-10-23 | +0 / -1073 |
| `claude/security-nasb-deletion` | `d8626f9b` | 2026-10-22 | +0 / -1119 |
| `claude/badges-27` | `cc6d36c0` | 2026-10-22 | +0 / -1108 |
| `claude/stage1-memberships` | `acf545fd` | 2026-10-22 | +0 / -1106 |
| `claude/badges-polish` | `e1a4a303` | 2026-10-22 | +0 / -1106 |
| `claude/stage2-store-billing` | `56dd0670` | 2026-10-22 | +0 / -1105 |
| `claude/app-cleanup` | `5bf988f6` | 2026-10-22 | +0 / -1089 |

### B. Not merged: review each before deleting

| Branch | Head | Last commit | Ahead / behind | What it holds | Recommendation |
|---|---|---|---|---|---|
| `claude/rc-offline-fix` | `8ea238fe` | 2026-11-16 | +1 / -502 | App fix (service worker) | Already in the development branch by another commit (`public/sw.js` is `ngf-v3` with no Home pictures). Archive and delete |
| `claude/3d-athlete-prototype` | `d2e07da4` | 2026-11-10 | +2 / -1172 | Experiment (3D athlete) | The app is 2D only, permanently. Archive and delete |
| `bsb-bible-data` | `e23d754c` | 2026-11-03 | +1 / -1172 | Data import (BSB text) | The app carries the BSB text by later commits. Archive and delete |
| `claude/privacy-policy` | `9549175b` | 2026-10-27 | +2 / -1143 | Draft privacy policy and terms | Superseded by the legal remediation work now in main. Archive and delete after a legal-review owner confirms |
| `claude/production-readiness` | `2e6db044` | 2026-10-27 | +12 / -1143 | Docs and a test timeout (12 commits) | Superseded by later readiness docs. Archive; delete after review |
| `claude/animated-opening-demo` | `8225cc7b` | 2026-10-24 | +2 / -1030 | Legal research notes (trademark, patents) | Not app code. Archive; move the notes to private storage if still wanted |
| `claude/claude-ltp8ut` | `245ff939` | 2026-10-18 | +1 / -1143 | Unrelated website (The Recipe Therapist) | A different project. Move to its own private repository, then delete here |
| `claude/cool-gauss-hhzt4p` | `848154bb` | 2026-10-09 | +56 / -1171 | Unrelated website (Foods and Remedies, 56 commits) | A different project. Move to its own private repository, then delete here |
| `claude/new-session-rv5wiw` | `5ec5233f` | 2026-09-29 | +2 / -1171 | Unrelated website (Narrow Gate Designs) | A different project. Move to its own private repository, then delete here |

### C. Dependabot (7 branches, open pull requests 15 to 21)

Not merged, by the owner's rule. Recommended: take the safe updates in one tested dependency pass on `develop`
(`actions/setup-node`, `actions/setup-java`, `@supabase/supabase-js`, `lucide-react`), then close these pull requests. The
major upgrades (`next` 16, `@testing-library/jest-dom` 8, `@capacitor/barcode-scanner` 4) each need their own evaluation
(`docs/NEXT16_UPGRADE_EVALUATION.md` covers Next 16).

| Branch | Head | Last commit |
|---|---|---|
| `dependabot/npm_and_yarn/testing-library/jest-dom-8.0.0` | `5468bf76` | 2026-12-10 |
| `dependabot/npm_and_yarn/supabase/supabase-js-2.120.0` | `eae80f9a` | 2026-12-10 |
| `dependabot/npm_and_yarn/next-16.5.1` | `e6bc5679` | 2026-12-10 |
| `dependabot/npm_and_yarn/lucide-react-1.88.0` | `c1262710` | 2026-12-10 |
| `dependabot/npm_and_yarn/capacitor/barcode-scanner-4.0.0` | `82f00216` | 2026-12-10 |
| `dependabot/github_actions/actions/setup-node-7.2.0` | `4aef9db3` | 2026-12-10 |
| `dependabot/github_actions/actions/setup-java-6.3.0` | `80cadd11` | 2026-12-10 |

### D. Stale pull requests

Pull requests 3 to 10 and 12 have head branches that are already fully in `main`, and they target old base branches.
Recommended: close each with a note that the work reached `main` through the consolidation (pull requests 14 and 22).
Pull request 8 is a draft for the 3D model; the app is 2D only.

## Approval checklist (the plan is final; each step waits for the owner)

Each step adds or removes references only. No commit is rewritten, and nothing in steps 1 to 3 can lose work.

1. **Tags (adds only).** Create `rollback/phase6-start` (`136950aa`) and `rollback/phase6-checkpoint` (`2327d1d1`), and
   an `archive/<branch>` tag at the head of every branch in tables A and B.
2. **New names (adds only).** Create `develop` at the development head and `preview` at the preview head. In the same
   change, point `.devcontainer`, `docs/PREVIEW.md` and the workflows that name the old branches at the new ones, and
   confirm one green CI run and one iOS check on `develop`.
3. **Move the unrelated projects.** Copy the three website branches in table B to their own private repositories (or
   download them as archives) before anything else is removed.
4. **Close pull requests** 3 to 10 and 12 with a note (table D). Dependabot pull requests stay open until the dependency
   pass described in table C.
5. **Delete, after approval only:** table A (36 branches, all fully in `main`), then table B once step 3 is done and a
   reviewer agrees. The old `claude/` names for development and preview go last, after the new names have run for a
   while.
6. **After 30 days** without a problem, decide whether to keep the `archive/` tags.

None of these steps was carried out in Phase 6.

## What was not checked

- Branch protection on `main` could not be read with this session's GitHub access (HTTP 403). The owner should confirm
  in Settings, Branches that `main` requires a pull request and passing checks.
- Codespaces configuration outside the repository (which branch a running codespace follows) was not inspected.

