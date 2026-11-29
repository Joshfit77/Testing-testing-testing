# Biblical AI: release gates and readiness

**Status: not ready to turn on for members.** The engineering work is complete and tested with the flag off. Turning
it on needs the owner actions below: the approved live evaluation (to be run on the owner's Mac; RUN_LIVE_EVAL.md), a
theological review of its answers and of the framework, privacy text, device testing and the product decisions.
Teacher licensing is **no longer a launch requirement**: no teacher material is used (founder decision, 2026-11-29).

The `biblical_ai` flag is **off**. Nothing of Biblical AI is visible or reachable while it is off; every page
answers "not found" and the route answers "unavailable".

Branch: `claude/narrow-gate-biblical-ai`, built from `7fe42f8146ed233417bda03347ea48ada4531625`.

## Gates

| # | Gate | Status | Evidence / what is needed |
|---|---|---|---|
| G-1 | Off by default, server-controlled | **Passed** | Migration inserts `biblical_ai = false`; strict flag (missing = off); integration test "is off by default" |
| G-2 | BSB preserved, not rebuilt | **Passed** | No change under `public/bible/bsb`; the existing Bible integrity tests pass; every displayed verse comes from it |
| G-3 | Existing faith features and Bible helper unchanged | **Passed** | Full unit, integration and browser suites (below); `/faith/ask` untouched |
| G-4 | Pricing unchanged: Free $0, Pro $24.99 a month, $149.99 a year | **Passed** | No pricing file changed; pricing tests pass. Section 26's $19.99/$149 was not applied (PRODUCT_DECISIONS D-1) |
| G-5 | Free and Pro limits enforced on the server | **Passed** | Database counter plus money budgets; integration tests for Free 3 a day, depths, burst limit, Plus = Free |
| G-6 | Data protection: RLS, no member writes, export, deletion, retention | **Passed** | RLS and deletion integration tests; isolation, deletion-closure and function-surface guards include the new tables |
| G-7 | Independent security review findings fixed | **Passed** | See "Review findings" below |
| G-8 | Independent accuracy review findings fixed | **Passed** | 10 adversarial unit tests; 9 new integration tests |
| G-9 | Independent UX and accessibility review findings fixed | **Passed** | Touch targets of 44 px, per-word `lang`, labels, live region, focus; see below |
| G-10 | Automated suites green | **Passed** (local) | See "Test results" |
| G-11 | GitHub workflows green on the branch, nothing published | **Passed** | On `aa7bfb04` (manual runs, publishing off): CI run 46193360581, iOS checks run 46193363110, Android build run 46193365739. Pushing this branch starts no workflow; only `main`, release branches or a manual run with "publish" ticked can publish |
| G-12 | Live evaluation on the real models (341 questions; Haiku and Sonnet compared) | **Approved, not yet run: needs the key on the owner's Mac** | Owner approved up to $10 (2026-11-29). Cloud environments can't hold secrets for Anthropic's hosts, so it runs on the owner's Mac: `bash scripts/eval/run-live-eval-mac.sh` (RUN_LIVE_EVAL.md). Estimated $0.30 Haiku and $5.50 Sonnet for every question. The spend ledger (`eval-results/spend.json`) refuses any call that could pass $10 |
| G-13 | Theological review of the live answers and of the framework (FRAMEWORK.md) by a qualified reviewer | **Not done: owner** | Review the evaluation output against each question's `expect` and `avoid` notes, and FRAMEWORK.md point by point; fix and retest until the agreed pass rate |
| G-14 | Teacher material licensing | **Not applicable** | No teacher's sermons, books, articles, transcripts, photographs, biographies or other materials are imported (founder decision, 2026-11-29). The database refuses teacher sources (integration test). A licensed third-party reference would need a founder's approval; none is planned |
| G-19 | One voice: no teacher profiles, personas, menus or modes; no teacher named, quoted, imitated or credited with a view | **Passed** | Teacher names only in a server-only guardrail list; never sent to the AI; checks remove any naming or attribution even when asked; fixed note for teacher or persona questions; guard tests; no teacher names in the browser bundle (checked after build) |
| G-20 | One conversational assistant: no categories to choose; automatic routing across every knowledge area; history, saved studies, suggestions, depth and studies in the chat | **Passed** | Routing unit tests; integration test (question without a category routed to languages and history); browser test of the whole chat flow |
| G-21 | Original theological framework covering doctrine, salvation, apologetics, evangelism, church history, original languages, discipleship and Christian living; disagreements kept apart | **Passed (automated); review pending (G-13)** | `src/lib/biblical-ai/framework.ts`, FRAMEWORK.md (kept identical by a test); `tests/unit/biblical-ai-framework.test.ts` |
| G-22 | Requests accepted by each model | **Passed (stand-in); live confirmation in G-12** | Sonnet 5.5 rejects forced tool calls and the app forced one for deep studies (found 2026-11-29 from the current API reference, fixed before any live call): deep studies now offer the tool, with thinking off between tools and one nudge if the model answers in text. Haiku runs with thinking disabled. Unit and integration tests check the exact request per model |
| G-23 | Accessibility of every Biblical AI screen | **Passed (automated)** | axe-core WCAG 2.0/2.1 A and AA rules on consent, empty chat, answer, study offer, history, saved studies and word study (`e2e/biblical-ai-a11y.spec.ts`), with no violations. Screen-reader testing on a device is part of G-16 |
| G-15 | Privacy policy and Terms mention Biblical AI | **Not done: owner** | Questions sent to the AI provider, optional journal sharing, inaccuracy reports, retention (D-11, D-12) |
| G-16 | Physical device testing (iPhone, Android) | **Not done: owner** | Not tested on a physical device. The web build and the Capacitor checks run in CI only |
| G-17 | Production database migration | **Not done: owner** | Additive migration `20261128000100_biblical_ai.sql`; apply, then `npm run db:verify`. Rollback SQL is in its header |
| G-18 | Founder decisions | **Pending: owner** | PRODUCT_DECISIONS.md D-1 to D-18 |

## Review findings and what was done

Three independent reviews (security, AI accuracy, UX and accessibility) ran against the first complete version. Every
finding was either fixed with a regression test or is listed here as accepted.

**Security**

- Journal text could be attached without the separate journal permission. It is now attached only with it; otherwise
  the member is told how to turn it on.
- Copies of questions and answers in inaccuracy reports outlived the conversations. They now follow the retention
  setting and are cleared by "Delete all history".
- The 16 KB body limit trusted Content-Length. The body is now read in chunks and refused past 16 KB.
- Teachers were named in the instructions and shown as a "Verified commentary" section, and the teacher list was in a
  module that reaches the browser. Changed per the founder's clarifications: one assistant in its own voice, and no
  teacher material at all (G-14, G-19).
- Members could delete reports to hide them from review. Delete on reports is revoked; truncate, trigger and
  references privileges are revoked on every new table.
- Cancelling or provoking refusals could spend the AI budget without counting. A question already sent counts
  (`cancelled`).
- Two requests with the same id could both be paid for. The request is claimed in the database before the
  provider call; a parallel duplicate gets "already being answered".

**Accuracy**

- Only the main answer was checked. Every free-text field is now checked.
- Ellipses could stitch a passage into another meaning. Each part needs three words or more, and an ellipsis may skip
  at most 20 words.
- A quotation was accepted if it matched any passage. It must now match the reference cited in its sentence.
- Single-quoted and over-long quotations went unchecked. Both are now checked or removed.
- Attribution was checked loosely. It is now checked per sentence against the authors of cited documents, includes
  possessive and "view" forms, and blocks well-known teachers outside the approved eleven. "Comfort" as a word is no
  longer taken for Ray Comfort.
- Real books such as "Song of Solomon" and "II Kings" were flagged, and ranges past a chapter's end were accepted.
  Both fixed.
- The model's spelling of Hebrew and Greek was shown. The word now comes from the data, and STEP prefix codes are
  refused.
- The model wrote its own crisis text. It is now fixed server text (988 and the local emergency number), also shown
  when the question itself mentions suicide, self-harm, abuse or danger.
- A worse or refused second attempt replaced a usable first. The first is now kept.
- An answer cut off at the output limit failed. It is now asked again with more room.
- The passages-only fallback counted as a question. It no longer does.
- A passage cut to the retrieval cap kept its full label. The label now shows the verses actually sent.
- Study plans had no prose checks. They now get the same checks.
- Plan idempotency was a JSON lookup. It is now a unique `request_id` column.
- A plan request could outlive its page. It is now stopped at 170 seconds and not counted.

**UX and accessibility**

- Raised to 44 px: answer section links, word-study links, source links and the saved-study filters.
- `lang` is set per word on the word-study page, so Aramaic words in Daniel and Ezra are marked as Aramaic.
- The reader's selection toolbar wraps to three columns on narrow screens.
- Toggles whose label changes no longer also carry `aria-pressed`.
- Evidence labels moved out of the validation module, so zod isn't sent to the browser.
- The Faith page's last-study query runs in parallel with the others.
- Original-language books are kept in a 12-book cache, least recently used dropped first. Each lexicon loads only
  when its language is needed.

**Accepted, not changed**

- Biblical AI conversations are capped at 60 messages on screen. Older messages stay saved; a member starts a new
  study for a long thread.
- Retrieval is lexical: references, distinctive words, cross references. It has no embeddings. Its quality on the
  320 questions is measured by a unit test; answer quality needs G-12.

## Test results (local, this branch)

| Suite | Result |
|---|---|
| Typecheck (`tsc --noEmit`) | Passed |
| Lint (`eslint .`) | Passed |
| Unit (all) | 308 files: 5,057 passed, 1 skipped (pre-existing) |
| Integration (all, local Supabase) | 103 files: 705 passed, 1 skipped (pre-existing) |
| Production build | Passed. No teacher name appears anywhere in the browser bundle (`.next/static`) |
| Browser, mocked AI (all) | 169 passed, 101 skipped (the same skips as the baseline), none failed |

`e2e/fast-logging.spec.ts` ("skip exercise from the card…") timed out once in an earlier full run on this branch. It
covers workout logging, which this branch doesn't change. It passed 3 of 3 times alone and passed in this full run. It
is noted as intermittent under load; the test was not changed.

The suites run against a local Supabase and a local stand-in for the AI API. No paid AI call was made.

## What turning it on involves

See README.md, "Turning it on". In short: pass G-11 to G-18, apply the migration, set `FOUNDER_USER_IDS`, turn the
flag on, and watch Admin → Biblical AI and Admin → AI costs. Turning the flag off removes it immediately.
