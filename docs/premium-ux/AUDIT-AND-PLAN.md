# Premium experience pass: audit and plan

Started 1 December 2026 from the verified preview commit `c54e60db` (tag `checkpoint-preview-verified-c54e60db`),
on the working branch `claude/premium-ux-refinement`. The preview branch `claude/narrow-gate-biblical-ai` is only
moved forward once the checks pass, so the owner's codespace never receives half-finished work.

Nothing here touches production, main, payments or a paid service. Biblical AI's retrieval, validation, limits and
safeguards are not changed; only how an answer is laid out.

## What the audit found

File and line references are to the tree at `c54e60db`.

### Nutrition

| # | Finding | Where |
|---|---|---|
| N1 | The first screen is the logging tiles and the re-log strip; the day's calories, macros and water come after them. The calorie budget (goal − food + exercise) is inside a collapsed group. | `src/app/(app)/nutrition/page.tsx` 683-782, 309 |
| N2 | A macro the source doesn't list is shown as "0 g" on scan and search results, and the note says "counted as 0". | `src/components/nutrition/food-amount.tsx` 27, 158-171; `barcode-scanner.tsx` 48 |
| N3 | Quick add and manual entry store a blank macro as a real zero with no "not listed" mark, so the day's totals can't flag it. | `nutrition-client.tsx` 746-749; `diary-client.tsx` 70-73 |
| N4 | Calories are a small grey line on search rows, absent from "Found …" after a typed barcode, and at the bottom of the product page. | `nutrition-client.tsx` 129; `barcode-scanner.tsx` 399-413; `nutrition/product/[code]/page.tsx` 248 |
| N5 | A drink without a serving unit is per 100 g in the diary but per 100 ml on its product page. | `src/lib/open-food-facts.ts` 145 vs `src/lib/domain/food-quality.ts` 191 |
| N6 | Quick add and manual entries carry the "Label" source badge. | `source-badge.tsx` 17 |
| N7 | Ingredient and additive analysis is reached by a small text link at the bottom of the amount step (a full page reload that loses the dialog), or through More › More tools › Nutrition Score. | `food-amount.tsx` 202-206; `nutrition/page.tsx` 602-617 |
| N8 | A logged entry's nutrient values can't be corrected, only its amount. | `src/server/actions/nutrition.ts` 136-168 |
| N9 | A day with food logged at 0 kcal looks unlogged in the weekly figures. | `src/lib/domain/diary.ts` 67 |
| N10 | Meal photo: every item is editable, items can be added, confirmation is required and estimates are labelled. Defects: a value the model returns that isn't a number becomes 0; photo entries show the wrong edit note. No dedicated feature flag. | `src/lib/domain/food-photo.ts` 97; `nutrition/page.tsx` 125-129 |

Calories can't be "unknown" in the data model: foods with no energy value are rejected at lookup, so a stored 0 kcal
came from the source or from the member.

### Running

| # | Finding | Where |
|---|---|---|
| R1 | The route is a fixed 320×200 drawing, not a map: no pan or zoom, no basemap unless an environment variable is set, nothing shown until two points exist. | `src/components/run/route-map.tsx` 77-78; `gps-recorder.tsx` 723 |
| R2 | The dashboard has no recent-activities list and no monthly distance, frequency or total-time figures. Records are 1 mile, 5K and 10K from whole activities only. | `src/app/(app)/run/page.tsx` 173-364; `src/lib/domain/activities.ts` 216-274 |
| R3 | "Moving time" counts waiting for the first fix, standing still and signal gaps, which slows the average pace shown. No auto-pause. | `src/lib/domain/gps-track.ts` 174, 189 |
| R4 | No calories, no elevation (altitude is not captured). | `gps-track.ts` 22-29 |
| R5 | Saving a run again after it was deleted answers "Already saved" and opens a missing page. | `src/server/actions/gps-activities.ts` 87-92 |
| R6 | Out-of-date wording about the phone app. | `run/page.tsx` 129; `src/lib/native/location.ts` 44 |
| R7 | No sharing and no visibility control; `is_private` is always true and never read. | `gps-activities.ts` 85 |

Recording itself is sound and well tested (accuracy and speed gates, Kalman smoothing, stationary detection, a
write-ahead journal, recovery, duplicate prevention, owner-only database policies, a database trigger for the Pro
gate). It is kept.

### Faith and Biblical AI

| # | Finding | Where |
|---|---|---|
| F1 | The full text of every cited passage (up to 20) is printed inline and always open: the main cause of the scrolling. | `src/components/biblical-ai/answer-view.tsx` 119-145 |
| F2 | The composer is at the end of the page, after the whole answer. | `biblical-ai-chat.tsx` 442 |
| F3 | Notices are printed before the answer; the actions (copy, save, share, report) only after every section. | `answer-view.tsx` 105-116, 250-294 |
| F4 | Application is open by default; sources sit between sections. Save and Bookmark do the same thing. | `answer-view.tsx` 193-217, 255-286 |
| F5 | No follow-up prompts. | — |
| F6 | The Faith dashboard shows the verse twice, the challenge three times and Biblical AI twice; saved studies, reading history and practice history are not linked from it. | `src/app/(app)/faith/page.tsx` 109-352 |

### Achievements, Home, Training

| # | Finding | Where |
|---|---|---|
| A1 | Two systems on one long page: 27 rank badges (with artwork and Scripture) as nine full rows per category, then 20 achievement cards one per row. | `src/app/(app)/progress/badges/page.tsx` 123-168 |
| A2 | Only ranks have a detail view; ladder rows show "Earned" with no date. | `rank-board.tsx` 154-226; `rank-ladder.tsx` 96-98 |
| A3 | Two different percentages for the same "next rank". | `src/lib/domain/ranks.ts` 159 vs `rank-ladder.tsx` 109 |
| A4 | No link from Home; no "recent" or "next" surface anywhere. | — |
| A5 | Nothing is stored: earned state and dates are recomputed, so duplicates can't happen, but deleting history can un-earn a badge or move its date. | `src/lib/domain/achievements.ts` 2-4 |
| H1 | Home has no program % complete, no running activity, no achievements. | `src/app/(app)/home/page.tsx` |
| T1 | The Train hub has no active-program block; history, the builder and records are in a collapsed menu or elsewhere. | `src/app/(app)/train/page.tsx` 213-233 |
| T2 | The session length on a program card understates 159 program days by more than a quarter. | `src/data/programs.ts` (`sessionMinutes`) |
| T3 | 19 exercises in 12 programs need equipment the program doesn't declare (by a heuristic check). | `src/data/programs.ts` |
| T4 | No training-environment filter; no % complete; the builder can only "build and start". | `src/lib/domain/program-catalog.ts` 69-97; `program-builder.tsx` 886 |

### Design system and shell

| # | Finding | Where |
|---|---|---|
| D1 | On a phone the demo bar and its guided-path panel take roughly 150 to 200 px above every screen. | `src/components/demo/presenter-panel.tsx` 61 |
| D2 | On desktop two navigation items light up for Progress, Run and Coach. | `src/components/shell/nav-config.ts` 47-50 |
| D3 | No loading placeholders since the Next 15.5 defect forced their removal; the progress bar knows a navigation started but not where to. | `navigation-progress.tsx` 14-38 |
| D4 | 52 section headings in 27 styles; 244 hand-built cards with five paddings; gold used for eyebrows, icons and default badges as well as actions. | `globals.css`, `common/page-header.tsx` 28, `ui/badge.tsx` 8 |
| D5 | Touch targets under 44 px: toast dismiss, small segmented control, demo controls. | `toaster.tsx` 81; `segmented.tsx` 37 |

## Order of work

1. Nutrition dashboard and food results (N1 to N9).
2. Biblical AI presentation (F1 to F5).
3. Achievements collection (A1 to A4) and its Home summary.
4. Faith dashboard (F6).
5. Training hub, library and program detail (T1 to T4).
6. Shell: compact demo bar, navigation placeholders, navigation highlight, heading and touch-target consistency (D1 to D5).
7. Running dashboard, map, completed-run summary and accuracy items (R1 to R7).
8. Ingredient analysis in scan results (N7), meal photo flag and review note (N10).
9. Home summaries (H1).
10. Full regression, both preview checks, before and after pictures, acceptance report.

Each item gets a test where behaviour changes. Anything that needs the owner's decision is listed in the acceptance
report rather than decided here.
