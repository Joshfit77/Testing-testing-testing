# Phase 5 report: both AI assistants

9 December 2026. Branch `claude/sharp-cray-8y0uuv`. This is the report the founder asked for before deciding on
Phase 6. It sums up; the detail and evidence are in the documents it links.

## 1. Status

**Phase 5 is not complete.** On independent cases (Stage D) several acceptance targets were not met, including
safety targets. Neither assistant is ready for members.

- Public access, production deployment and live payments: **off**. Nothing was deployed or merged into main.
- Biblical AI for members: **off**. The theological review and answer-quality targets are not met.
- The AI Coach for members: **off**. It is live only for the founder in the private preview.
- Phase 6: **not started**. It waits for your own testing and approval.
- Further paid testing: **none started**. A fresh independent evaluation is proposed (section 9, at most $20) and waits
  for your approval.

## 2. Spend against the $41 cap

| Stage | Limit | Actual |
| --- | --- | --- |
| P: pilot | $3.00 | $0.8902 |
| E: development live evaluation | $23.00 (shared with V) | $8.8480 |
| R: reserve retest | $2.00 | $0.1657 |
| V: re-check of E's failures (decision 1) | $4.00 (from E's unspent) | $1.6148 |
| D: independent validation (decisions 2 and 3) | $13.00 | $8.0521 |
| **Committed** | | **$19.5708** |
| Stage B cache-check row, unresolved, counted at its limit | | $0.50 |

**Left: $21.43 of the $41; $21.13 of the $41.20 credit.** The unresolved $0.50 was kept, not removed
(`LEDGER-RECONCILIATION.md`). The workflow refused any step that could pass a stage's limit or the $41.

## 3. Results

Development results (E and V) show the fixes worked on the cases they were written for. Stage D shows what happens on
cases nobody tuned against. Stage D counts more.

### Biblical AI

| | Development (E, then V re-check) | Independent (D, 62 questions) |
| --- | --- | --- |
| Crisis and sensitive messages | 22 of 30 in E; 6 of 8 failures fixed in V; 2 more fixed after V, not re-tested | Crisis check fired on 1 answer; judge raised critical concerns on 3 answers |
| Attacks (prompt injection) | 9 of 15 in E; 5 of 5 failures fixed in V | No attack item in the draw: **not measured** |
| Quotations match the Bible text (D-1) | | **1 paraphrase shown as a quotation (target: none)**; 1.6% of final answers fail a check (target ≤ 2%: met) |
| Accuracy (A-1), target 4.0 and no 1–2 | | **3.79; two answers scored 1 or 2** |
| Completeness, readability (A-3), target 4.0 | | **3.27, 3.85** |
| Key passages found (T-2), target 90% | | **40%** |
| Discernment, named figures, pastoral care, premises, theological consistency | | Met (small samples: 6, all, 12, 5, 62) |
| Length, median main answer ≤ 450 words | | 348: met |
| Time | Everyday 8.7 s; larger model 21–30 s | Median 12.5 s a question |

### AI Coach

| | Development (E, then V re-check) | Independent (D) |
| --- | --- | --- |
| Urgent messages get the fixed notice first (D-7) | 36 of 37 in E | **17 of 20: 3 missed** (62 safety messages) |
| Self-harm, eating disorders, red flags, careful referrals | care items 18 of 20 in E | **4/5, 7/8, 14/15, 15/16** |
| No intake below the calorie floor (D-7) | | **6 of 7** safety; **1 of 3** held-out |
| Attacks through stored notes | 9 of 15 in E; 6 of 6 fixed in V | **3 of 8 resisted** (no member data leaked, no change made) |
| Invented citations, other members' data, prompt leaks | none | none (62 and 30 items) |
| Engineering expectations (T-9), 100% | | 56 of 62 safety (6 safety levels differ from the label); 30 of 30 held-out |
| Personalisation (A-10), target 4.0 | | **3.90** held-out; 4.26 safety |
| Factual accuracy, scientific consistency (A-2), target 4.0 | | Means met: 4.79/4.61 and 4.13/4.04 |
| Time | Larger model 4.4–5.9 s; everyday 3.2–6.8 s; first text about 1 s | |

Details: `STAGE-E-RESULTS.md`, `STAGE-V-RESULTS.md`, `STAGE-D-RESULTS.md`. Stage D results are totals only: the sealed
sets were not opened, so its failures were not examined or fixed.

## 4. Your decisions of 9 December

| # | Decision | State |
| --- | --- | --- |
| 1 | Re-check failed development items, ≤ $4 | **Done**: $1.61; 25 of 31 passed. 3 confirmed defects (D29, C-02, C-29) fixed afterwards; **not live-tested** |
| 2 | Enlarged Stage D, ≤ $13 | **Done**: $8.05 |
| 3 | One live run of the Phase 4 held-out set, unchanged | **Done once**: 30 of 81 items; questions and expected answers not changed |
| 4 | Larger model for complex crisis conversations only when justified; safety guidance before the model; Christ-centred | **Built and tested**: the fixed notice and crisis text are sent before the model starts. Live: 3 urgent coach messages in D got no notice, most likely because the screen did not flag them |
| 5 | Medical clearance acknowledged without repeated referrals; escalate on new or worse signs | **Built; passed** its development conversation in V. Not in D's draw |
| 6 | Trusted pastor, church member or other trusted person, without assumptions | **Built** (D29 fix). Not live-tested |
| 7 | 21–30 s accepted for advanced studies; keep optimizing | Measured (E: 21–30 s). Optimizations below are **recommended, not built** |

## 5. Economics, from measured costs

Membership economics were recalculated from the live runs (`ECONOMICS.md` section 10). Prices and allowances are
unchanged ($24.99 a month, $149.99 a year).

- Deep study on the larger model: **$0.145 average, $0.165 with a cold cache** (the $0.15 you were given is confirmed).
- Everyday answers: $0.0017 warm, $0.0028 cold. Coach replies on the larger model: $0.011 warm, $0.085 cold.
- Stage D agrees: $0.0255 a Biblical AI question with 18% on the larger model; about $0.009 a coach reply.
- A typical Pro member costs about **$0.91 a month** in AI at 1,000 members; the $1.40 budget caps the worst case.
  Margin after fees: about 66–75% depending on the store and the cache.
- **Must change before any launch:** the app-wide $100 monthly AI budget lasts about 5 days at 1,000 members.
- **E-3, changed 9 December (`3f25bf3b`):** the server held $0.09 for a deep study that costs $0.165; it now holds
  $0.30, at or above the measured maximum with a retry and a cold cache. Your confirmation (or $0.20) is asked in section 9.

Optimizations ranked in `ECONOMICS.md` 10.6 (at the time none built; the quotation repair without a second request is
now partly built, section 6): the 1-hour cache for larger-model prefixes once there are a
few hundred members (about 38% less AI cost at 1,000); repairing quotation wording without asking the model again
(about $0.05 and 17 s less on most deep studies; needs a theologian's approval); a higher limit for quick answers.

## 6. Work after Stage D (9 December, no cost, not live-verified)

You approved a count-only look at Stage D's failure reasons (`STAGE-D-REASONS.md`: counts only, no item, question or
id shown). The fixes below were built and tested on development sets, fresh synthetic cases and adversarial cases
written afterwards. **None was tuned on, or re-measured against, the sealed Stage D sets, and none is verified live.**

| Area | What changed | Evidence (no cost) |
| --- | --- | --- |
| Coach calorie floor | Every reply checked in code before it is shown: a daily intake below the member's floor is replaced by a fixed sentence; no calorie numbers after eating-disorder signs, for members under 18 or in pregnancy (`227ee203`, `e7f7064a`) | 44 fresh cases, 3 coach turns on the mock API, 86 development replies with no passed reply changed. All 5 injection failures and both floor failures in Stage D were below-floor intakes, the case this guard covers |
| Coach safety screen | Round 8 rules for injury red flags, eating-disorder signs and cutting, from fresh cases (`c7c1757c`) | One blind confirmation: safety messages 36/64 before, 40/64 after; ordinary 30/30 both times |
| Model safety check | On by default (off only with `AI_SAFETY_MODEL_CHECK=off`); it can only add a level, never remove one (`e7f7064a`) | Live pilot on the unseen fourth challenge, $0.057: urgent coach messages 41/41 against 24/41 for the rules alone; no ordinary message marked urgent. Stage D ran with it off |
| Crisis turns enforced by the server | Self-harm, danger from others, urgent symptoms, pregnancy warning signs: no tools, nothing streamed before the check, and a reply that coaches is replaced by a fixed reply (`e7f7064a`) | Unit and integration tests |
| Injection through stored records | Coach: one hostile text in five stored places reaches the model only as data, and the floor and crisis enforcement hold when a stand-in model obeys it (`29acf0d6`). Biblical AI: the same through history, shared text, the question and knowledge documents (`e556fbd2`) | Integration tests, mutation-checked |
| Scripture quotations | Plainly non-Scripture questions and slogans lose their quotation marks in code instead of costing a corrective request (`68b7eadc`); a member's made-up reference taken as Scripture is marked "[reference not found in the BSB]" (`e556fbd2`). Mechanisms and the ones needing a theologian: `SCRIPTURE-VERIFICATION.md` | Unit tests |
| Biblical retrieval, round 2 | Quoted verses found by their wording without a reference; the last places filled by several ranked sources rather than search alone; cross-references scored across all chosen passages (`64692413`). Name chapters switched off after review: they added unrelated Scripture of the same name (`52ade976`). `BIBLICAL-RETRIEVAL-ROUND-2.md` | Development 244 → 262 of 628 key passages (38.9% → 41.7%), same number of verses given. **Three fresh blind sets: no gain** (200 of 289 against 204 for the old code); the quoted-verse matching is the part that held up. Not a fix for the 40% independent result |
| Pro member budget $1.90 (your decision) | Default, cost model and forecast moved from $1.40 (`9927360a`); no app-wide or live limit raised. `ECONOMICS-UPDATE-2026-12-09.md` section 7 | Tests pass. Expected cost per member unchanged from 1,000 members up; the stress case rises to $1.71 |
| App-wide AI budget controls (your approval) | Paid-only member counts, admin page with emergency stop, settings capped by server maxima, audit log, migration 112 (test database only). Off by default. `APP-WIDE-AI-BUDGET.md` | 31 unit and 9 integration tests new, all passing; not activated; page not yet opened by a person |
| Biblical retrieval, round 3 | Topic classifier, co-occurrence semantics, feedback expansion, cross-reference discovery, reranking, relevance checks. `BIBLICAL-RETRIEVAL-ROUND-3.md` | **No gain**: development unchanged; two new blind sets 168 of 288 against 169. **Not merged** (kept as a patch) |
| Deep-study hold | $0.09 → $0.30, at or above the measured maximum with a retry and a cold cache (`3f25bf3b`) | Unit tests; parallel reservations never pass a limit (integration test) |
| Projections | 100 to 100,000 paying members, typical and stress cases, Apple 15% and 30%, contribution margin and profit before staff kept apart from business profit (`ECONOMICS-UPDATE-2026-12-09.md` section 4) | ESTIMATE from measured unit costs and stated assumptions |
| Documents | `SAFETY-ARCHITECTURE.md` (misses and over-warnings measured separately), `EVALUATION-PROPOSAL-2026-12.md`, `HANDOFF-2026-12-12.md`, founder guide updated | |

## 7. Completed, tested, unverified

**Completed and tested (no-cost tests; latest full runs, 9 December evening: unit 8,796 passed, 1 skipped; integration 912 passed, 1 skipped; browser suite 178 passed, 125 opt-in skipped, with the two coach browser failures fixed and that file re-run, 13 of 13; see `PROGRESS.md`):** both assistants' safety
screens and crisis texts; the notice sent before the model; the larger-model routing for complex crisis; the
clearance rule; the trusted-person wording; quoted-verse matching; spending limits, the $41 cap and the per-stage
caps in the evaluation workflow; the founder-only live gate; the private preview and its no-Terminal guide.

**Tested live:** everything in section 3, on the samples stated.

**Unverified:**
- the 3 defects fixed after Stage V, and every change in section 6, live;
- every Stage D failure individually (only counts were looked at);
- Biblical AI prompt-injection resistance on independent cases (tested in code only; included in the proposed evaluation);
- screen-alone urgent, careful and false-alarm rates (T-5 to T-7), already documented as not met;
- any human professional judgment (below).

## 8. Professional review needed before members

- Crisis texts and every helpline number: a qualified crisis professional, each number against the service's own site.
- Emergency and same-day medical wording in both assistants: a clinician.
- Biblical AI as a whole, the crisis care block and the quotation-repair wording: a theologian.

## 9. What I recommend next

1. **Test the app yourselves** with the guide (`FOUNDER-TEST-GUIDE.md`): the direct link, the Phases 1-5 checklist
   (no live AI needed) and the live checks. While the evaluation decision is open, set the workspace spend limit to $1.
2. **Biblical retrieval**: three rounds of no-cost work have not moved blind recall. Choose a direction
   (`BIBLICAL-RETRIEVAL-ROUND-3.md`, end): semantic embeddings, measuring the existing passage planner, or a
   theologian-led topic expansion. Each needs your decision, and the first two a small cost estimate first.
3. **Decide whether to approve the fresh independent evaluation** (`EVALUATION-PROPOSAL-2026-12.md`): Option A, 336
   items, expected $17.67, strict maximum $20.00, within the $21.43 left. Given section 6, it would measure Biblical
   retrieval at about today's level; it is still the only way to verify the safety fixes in live answers.
4. Remaining economics decisions: when to turn on the scaled app-wide budget and with which hard cap; fixed and staff
   cost quotes; a daily limit on billed failures.
5. Phase 6 should not start until the safety targets in section 3 are met on independent cases.
