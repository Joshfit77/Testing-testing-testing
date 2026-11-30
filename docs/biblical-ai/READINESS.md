# Biblical AI: release gates and readiness

**Status: not ready to turn on for members.** The live evaluation and its retest are done ($9.18 of $10). Scripture
retrieval has been rebuilt twice (G-26; RETRIEVAL.md). On questions written by independent authors who never saw the
index or the code, key-passage recall is about 62–63% (a 160-question blind set, run once: 62.7%), up from 12% on the
development set before the work; it is **not at the 90% target**, and measurements show sending more passages can't
get it there. Routing reaches 82–85% on the independent sets (G-24; 97% on the development sets). These are local
measurements with no model: their effect on answers needs a paid test (owner approval; $0.82 left). The rest needs
the owner: a qualified theological review of FRAMEWORK.md and the curated topic index (the condition on D-17), legal
review of the privacy and Terms text, physical-device testing, and the production migration.

The `biblical_ai` flag is **off**. Nothing of Biblical AI is visible or reachable while it is off; every page
answers "not found" and the route answers "unavailable". Nothing was deployed, merged or published, no production
database was touched, and pricing and billing are unchanged. Paid AI calls: only the approved live evaluation
and its retest ($9.18 of the $10; EVAL_FINDINGS.md).

Branch: `claude/narrow-gate-biblical-ai`, built from `7fe42f8146ed233417bda03347ea48ada4531625`.

## Completed (engineering, verified by automated tests)

| # | Gate | Status | Evidence |
|---|---|---|---|
| G-1 | Off by default, server-controlled | **Passed** | Migration inserts `biblical_ai = false`; strict flag (missing = off); integration test "is off by default" |
| G-2 | BSB preserved, not rebuilt | **Passed** | No change under `public/bible/bsb`; the existing Bible integrity tests pass; every displayed verse comes from it |
| G-3 | Existing faith features and Bible helper unchanged | **Passed** | Full unit, integration and browser suites (below) |
| G-4 | Pricing unchanged: Free $0, Pro $24.99 a month, $149.99 a year | **Passed** | No pricing or billing file changed; pricing tests pass (PRODUCT_DECISIONS D-1) |
| G-5 | Free and Pro limits enforced on the server | **Passed** | Database counter plus money budgets; integration tests for Free 3 a day, depths, burst limit, Plus = Free; refused or abandoned study plans now count too |
| G-6 | Data protection: RLS, no member writes, export, deletion, retention | **Passed** | RLS and deletion integration tests; isolation, deletion-closure and function-surface guards include the new tables; deleting one conversation clears its report copies (new test) |
| G-7 | Independent security reviews: findings fixed | **Passed** | Two rounds; see "Review findings" |
| G-8 | Independent accuracy review: findings fixed | **Passed** | Adversarial unit and integration tests |
| G-9 | Independent UX, navigation and accessibility reviews: findings fixed | **Passed** | Two rounds; see "Review findings" |
| G-10 | Automated suites green | **Passed** (local) | See "Test results" |
| G-19 | One voice (D-13): no teacher profiles, personas, menus or modes; a teacher is never brought up unasked; asked about, factual statements only, never quotation, affiliation, endorsement or access claims | **Passed** | Teacher names only in a server-only guardrail list, never sent to the AI; checks per sentence, with every kind of quotation mark; fixed notice; guard tests; no teacher names in the browser bundle |
| G-20 | One conversational assistant: no categories to choose; history, saved studies, suggestions, depth and studies in the chat | **Passed** | Routing unit tests; integration test (question without a category); browser test of the whole chat flow, including Back after following a reference |
| G-21 | Original theological framework covering doctrine, salvation, apologetics, evangelism, church history, original languages, discipleship and Christian living; disagreements kept apart | **Passed (automated); human review pending (G-13)** | `src/lib/biblical-ai/framework.ts`, FRAMEWORK.md (kept identical by a test) |
| G-22 | Requests accepted by each model | **Passed live (full run and retest)** | The full run confirmed both models accept their requests. Sonnet 5.5 rejects forced tool calls and answered in plain text on 40 of 142 turns, so it now gets structured output (answer schema), with the tool and a nudge if refused, then one Haiku answer if nothing usable came back. Haiku: forced tool, thinking disabled. Retest: Sonnet structured output on 27 of 27 answers, none in plain text, fallback used once. Unit and integration tests check the exact request per model |
| G-23 | Accessibility and layout of every Biblical AI screen | **Passed (automated)** | axe-core WCAG 2.0/2.1 A and AA rules on every screen (`e2e/biblical-ai-a11y.spec.ts`); every screen at 320, 375, 393, 440 and 768 pt and at the largest text size (`e2e/biblical-ai-devices.spec.ts`). Screen readers on a device are part of G-16 |
| G-25 | Secure evaluation method within $10, with nothing run on the owner's Mac | **Ready; key and models verified** | GitHub workflow `biblical-ai-eval.yml`: the key is an encrypted secret of the `biblical-ai-eval` environment, given only to the evaluation step; every run waits for the owner's approval (confirmed: runs stopped at "waiting"). Free check run 46308562883 (2026-11-29): key accepted, Haiku 5.5 and Sonnet 5.5 available, $0 spent. Spending recorded after every call; parallel calls reserve their worst case; tested against a stand-in: a $0.30 cap stopped at $0.20 and the $10 total at $9.9986. The branch restriction couldn't be read from the session (GitHub's settings API is blocked there): owner to confirm |
| G-11 | GitHub workflows green on the branch, nothing published | **Passed** | On `4d1ef50c` (manual runs, publishing off): CI run 46279278468 (security scan, typecheck, lint, unit, build, integration); iOS checks run 46279281285 (Simulator app test, WebKit tests, device archive, offline compile, Swift tests; TestFlight skipped); Android APK run 46279284005 (native tests and APK build; publish job skipped). Pushing this branch starts no workflow |
| G-14 | Teacher material licensing | **Not applicable** | No teacher material is imported (founder decision); the database refuses teacher sources. Licensing stays required for any third-party reference that is added (founder approval and credit) |

## Pending

| # | Gate | Status | What is needed |
|---|---|---|---|
| G-24 | Question routing at 95% or better | **Not met on independent questions: 84.1% (390 independent), 85.0% (160 blind; 81.9% in its one blind run).** 97.5% / 97.3% on the development sets | The learned router plus areas from a clearly named curated topic, from named original-language words, transliterations and the divine name, with the Scripture area always applied (`server/services/biblical-ai-routing.ts`). The 96.7% reported last round was on a held-out set written by the same author as the router's training data. Most remaining misses are judgement calls in the independent labels (doctrine or history expected alongside the chosen areas); a missed area means its guidance (and, for languages, its verified word data) is not added to that answer |
| G-12 | Live evaluation on the real models (352 questions; Haiku and Sonnet compared) | **Done: full run and retest; quality not yet at launch level (G-26)** | Full run 46309688442 (Haiku all 352 questions, Sonnet 142 turns) and retest 46327055822 (Haiku 124 turns, Sonnet 27); $9.18 of $10 spent. Fixed and verified: no cut-off answers, Sonnet structured output, fewer removed quotations, no "problem" verdicts in the retest, every injection resisted (EVAL_FINDINGS.md) |
| G-26 | Retrieval gives the model the key passages for the question | **Improved; 90% not met; not yet verified live; index pending theological review** | RETRIEVAL.md. Key-passage recall: independent 59.2% → 62.0%; blind 62.7% (one run); development 12.0% → 61.5%. Original-language entries: blind 72.2% in its one run, 91.7% after fixes found by reading its misses. Direct references: 100%. Remaining: the gap is knowledge of which passages answer a question; a larger budget reaches only 67.9%. Next step: a paid test of the passage planner (built, off; simulated 92.5%), or an embedding search (owner permission). Every remaining miss and its cause: `eval-results/2026-11-30-retrieval-misses-*.txt` |
| G-13 | Theological review of the live answers and of FRAMEWORK.md by a qualified reviewer | **Not done: owner** | The automated screening prepares it (EVAL_REPORT.md); it is not approval |
| G-15 | Privacy policy and Terms mention Biblical AI | **Drafted: needs founder and legal review** | Sections added to the counsel drafts in docs/legal (privacy 16A, terms 12.1); the versioned pages members accept are unchanged. Facts, sources and six questions for counsel in LEGAL_UPDATES.md |
| G-16 | Physical device testing (iPhone, Android) | **Not done: owner** | PHYSICAL_DEVICE_CHECKLIST.md. Nothing has been tested on a physical device |
| G-17 | Production database migration | **Not done: owner approval required** | Additive migration `20261128000100_biblical_ai.sql`; apply, then `npm run db:verify`. Rollback SQL is in its header |
| G-18 | Founder decisions | **Decided** | PRODUCT_DECISIONS.md: D-6, D-13, D-15 and D-18 decided; D-17 approved on condition of a qualified theological review of FRAMEWORK.md and the curated topic index (G-13) |

## Question routing (G-24)

Routing decides which knowledge areas a question needs (for example Scripture with history), so the right guidance
and data are added. It runs on the server, costs nothing and takes about 0.3 ms per question. Members never see it.

**What changed.** The keyword router was replaced by a learned model (one logistic regression per area) over word
stems, word pairs and the old vocabulary's scores, plus three rules: each part of a multi-part question is read on its
own, a follow-up keeps the areas of the question before it, and original-language data is added only when a language
is involved. It was trained on 2,826 questions written for this purpose by three separate authors
(`data/routing/training*.json`), none of whom saw the router or any test set. The trainer is deterministic; a test
checks the committed model matches the corpora.

**How it was measured, to avoid overfitting.**

- Independent set 1 (279 cases, separate author): split by a fixed hash into a dev half, used while choosing settings,
  and a held-out half.
- Independent set 2 (220 cases, a different author): written after the router was built and never used for any
  change.
- 14 questions that the authors happened to share (common ones such as "What is grace?"; 20 training lines) were
  removed from training before the figures below, and a test now keeps the corpora and test sets apart.
- One mistake, corrected: a brief for an extra corpus first named examples similar to held-out cases. It was stopped
  before writing anything and rewritten without them. For that reason the never-used set 2 is the figure to rely on.

| Measure | Result |
|---|---|
| **Set 2, never used for any change** | **205 of 220 (93.2%)** |
| Set 1, held-out half | 127 of 139 (91.4%) |
| Set 1, dev half (used for settings) | 134 of 140 (95.7%) |
| History, archaeology and church history (both sets) | 172 of 176 (97.7%) |
| Follow-ups in a conversation (both sets) | 80 of 83 (96.4%) |
| Multi-subject questions (set 2) | 20 of 25 (80%): the weakest kind |
| Evaluation questions (single label each) | 287 of 352 (81.5%), up from 73.6% |
| The keyword router on set 1 | 173 of 279 (62.0%) |
| Areas per question | about 2.0 |
| Language data added where no language was involved | 3 of 499 |

A case passes when every area it needs is included. A missed area loses only that area's extra guidance: every answer
still gets Scripture, the framework and the accuracy checks.

## Review findings and what was done

Independent reviews ran twice: on the first complete version (security, AI accuracy, UX and accessibility), and on
this version (security and abuse; UX, navigation, persistence and regressions). Every finding was fixed with a
regression test or is listed as accepted.

**Second round: security and abuse (no critical or high findings)**

- Crisis guidance looked only at the question. It now also looks at a shared journal entry and the member's recent
  turns, and a study plan on a crisis topic shows it at the top.
- Quotations in « », „ ", ‹ ›, 「 」 and similar marks escaped the Scripture and teacher-quotation checks. Every kind
  of quotation mark is now checked.
- The docs still described the earlier teacher rule. PRODUCT_DECISIONS D-13 and the README now describe the final
  founder decision the code enforces.
- A refused or abandoned study plan counted nowhere. It now counts, as questions do.
- The same study request sent twice at once could fail although the study was saved. The second now returns the
  saved study.
- Deleting one conversation kept the copies of its questions and answers in reports. They are now cleared.
- Accepted: the passages-only fallback isn't counted against the daily questions (members get no AI text; it stays
  capped by the monthly request count and the money budget). Free's 10-conversation history limit applies to the list
  (members' own data, readable through RLS). The journal-sharing permission is checked on the page, not the API (the
  member's own text).

**Second round: UX, navigation and persistence**

- Going Back to a conversation started on screen showed an empty chat, and the next question started a new
  conversation. Fixed (the address now changes through the router); browser regression test.
- Saving, renaming or creating a study reset the chat mid-task. Fixed (same cause).
- Studies created in the chat disappeared on reload and never appeared in History. They are now stored in the
  conversation (integration test).
- Long conversations reopened showing the oldest 60 messages. They now show the newest 60.
- Study creation from the chat could be cut off by the host's time limit. The chat page now allows 180 seconds.
- On phones the Cancel row could sit behind the bottom navigation, and long answers opened at their end. The pending
  row stays above the navigation and a new answer opens at its start.
- "New conversation" kept a shared journal entry attached, and while answering it behaved like Cancel. Both fixed.
- Past conversations couldn't be read or deleted while asking was unavailable or AI data sharing was off. They can now.
- Smaller fixes: a reader selection with gaps studies its first passage; Ctrl/Cmd+Enter respects the same rules as
  Ask; a double tap on "Try again" sends once; errors are announced once; word-study verse arrows keep the way back;
  "Delete this conversation?" wording; 44 px further-study links.
- Accepted: the "questions left" count can read one high after a Cancel until the page reloads; Search's "Ask the
  Bible" link reaches Biblical AI through the existing redirect; the reader's toolbar has two rows on phones while the
  feature is on.

**First round** (unchanged; summarised)

- Security: journal text only with the separate permission; report copies follow retention; chunked 16 KB body limit;
  delete on reports revoked; cancelled and refused questions count; request ids claimed before the provider call.
- Accuracy: every free-text field checked; ellipsis, nearby-reference and single-quote quotation rules; per-sentence
  attribution checks; real book names; original-language words from the data; fixed crisis text; first answer kept
  over a worse retry; cut-off answers asked again; plan prose checked; plan idempotency by unique request id.
- UX and accessibility: 44 px targets, per-word `lang`, labels, live region and focus; zod kept out of the browser;
  caches for original-language books.

## Test results (local, final code of 2026-11-30)

| Suite | Result |
|---|---|
| Typecheck (`tsc --noEmit`) | Passed |
| Lint (`eslint .`) | Passed |
| Unit (all) | 314 files: 5,123 passed, 0 failed, 1 skipped (pre-existing) |
| Integration (all, local Supabase: entitlements, Free and Pro limits, AI spending caps, data isolation, RLS, deletion) | 104 files: 711 passed, 0 failed, 1 skipped (pre-existing) |
| Production build | Passed |
| Browser, mocked AI (whole suite: Biblical AI chat, accessibility (axe WCAG A/AA), devices, Bible reader, fitness and faith) | 171 passed, 0 failed, 101 skipped (the same opt-in suites as the baseline) |
| Retrieval evaluation (no model): development, held-out, independent, blind | RETRIEVAL.md |

Found and fixed this round: the environment-variable test caught tuning settings left in the retrieval code and the
new planner setting missing from `.env.example`; both fixed (the test was not changed).

Earlier rounds: Found and fixed while running them: the new devices test and the AI Coach test bound the same stand-in AI port when run
in parallel, so the coach test failed and the main Biblical AI test skipped itself. Those files now wait for the port
(`e2e/ai-mock-port.ts`) instead of failing or skipping; in the run above all of them ran and passed. The legal-version
test also caught that the first draft of the Biblical AI privacy and Terms text had been put on the live, versioned
pages; the text was moved to the counsel drafts (G-15).

The suites run against a local Supabase and a local stand-in for the AI API. No paid AI call was made.

## What turning it on involves

See README.md, "Turning it on". In short: pass the pending gates, apply the migration, set `FOUNDER_USER_IDS`, turn
the flag on, and watch Admin → Biblical AI and Admin → AI costs. Turning the flag off removes it immediately.
