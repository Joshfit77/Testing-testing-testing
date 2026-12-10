# Premium experience pass: acceptance report

Narrow Gate Fitness, 2 December 2026. Written for the owner.

Everything here was done on a working branch and in the private preview. Nothing was merged into `main`, deployed,
published or charged. Payments stay off. Live AI stays off: the preview's AI is simulated and says so. Pricing is
unchanged (Pro $24.99 a month, $149.99 a year).

**How to read it.** *Implemented* means the code is in the branch and covered by the tests named. *Simulated* means
the preview shows a scripted stand-in. *Not verified* means it could not be checked here (a real phone, a real GPS
fix, a live map service). **The app is not declared production-ready because these tests pass**: section 10 lists
what still has to be tested on devices, and section 12 the decisions that are yours.

## 1. The issues identified

From your review of the preview and the audit that followed (`AUDIT-AND-PLAN.md`, 39 findings):

| Area | What was wrong |
|---|---|
| Nutrition | The day's calories, macros and water came after the logging tiles, and the calorie budget was inside a fold. A macro the source didn't list showed as "0 g". Calories were a small grey line on results. A logged entry's values couldn't be corrected. Ingredient analysis was a small link that lost the member's place. |
| Barcode results | A drink without a serving unit was per 100 g in the diary and per 100 ml on its product page. Quick-add and manual entries carried the "Label" badge. A day logged at 0 kcal looked unlogged. |
| Meal photo | A value the model returned that wasn't a number became 0. There was no switch to hold the feature back. |
| Running | A fixed 320×200 drawing instead of a map. No recent activities, monthly figures or totals. "Moving time" counted standing still. No calories or elevation. Saving a run again after deleting it opened a missing page. |
| Faith | The verse of the day appeared twice, the challenge three times and Biblical AI twice. Reading history, practice history and saved studies weren't linked. |
| Biblical AI | Up to 20 full passages were printed open under every answer. The question box was at the bottom of the page. Notices came before the answer. There were no follow-ups. |
| Achievements | Two systems on one very long page; no detail view for achievements; two different percentages for the same next rank; nothing on Home. |
| Training | No active-program block. History, the builder and records were inside a folded menu. Session lengths were understated on 33 of 74 programs. No "where I train" filter. The builder could only build and start. |
| Home | No program progress, running or achievements. |
| Shell | The preview's own bar took about 180 px on a phone. Two sidebar items lit at once on desktop. No loading placeholders. |

## 2. The improvements implemented

**Nutrition and food**
- The first thing on the screen is the day: calories eaten, goal and remaining (in a ring), protein, carbs and fat
  against their targets, and water. Logging tiles and shortcuts (favorites, recipes, planner, saved meals, food
  quality, grocery list) follow, then the meals.
- Calories are the headline on every food: search rows, a typed barcode, the amount step and the product page.
  Sugar, fiber, saturated fat and sodium are shown with the amount.
- A value the source doesn't list reads "not listed", and the day's totals say "at least". A 0 the source lists is
  shown as a listed 0. Quick-add and manual entries keep a blank macro as "not listed" and carry "Your entry".
- **Correct these values** on any logged entry: the member's numbers replace the source's for that entry, which is
  then marked "Corrected by you".
- Drinks are per 100 ml everywhere. A day with food logged at 0 kcal counts as a logged day.
- **What's in it**, inside the scan result and the amount step: the colours, sweeteners, preservatives, emulsifiers,
  stabilisers, flavour enhancers, added sugars, sugar alcohols, caffeine and allergens the product's own data lists.
  Only what is listed is shown; "No ingredient list from the source" is its own state. The full details open in a
  sheet without losing the amount typed. The product page opens with calories and macros per serving and per 100.
- Meal photo: a value that isn't a number is "not estimated" (an empty flagged box, left out of the total, and
  confirm waits until it is filled). The feature is behind its own switch, off by default, on in the preview.

**Running**
- The dashboard opens with the start buttons, then this week and this month (distance, activities, time, average
  pace), records, recent activities and history.
- The route is a map you can pan and zoom, on the recorder and on a finished run, with start, finish and distance
  markers. It follows the runner during a recording. The plain drawing remains underneath as the fallback.
- A finished run shows splits with pace and the best one marked, how much of the time was not moving, an estimated
  calorie figure (only when a body weight is on record), climb (only when the device's altitude was reliable),
  notes, edit and delete, and **Share stats**: distance, time, pace and date, with no route, start point or map.
- Moving time counts only movement, which also corrects average pace. Optional auto-pause (off by default).
  GPS signal states are named in words. Saving a run again after deleting it puts it back.

**Faith and Biblical AI**
- Faith opens with the verse of the day, once, with its reflection folded into the same card. Then the three daily
  actions, one Biblical AI card, and ten named places with where the member stands under each (last chapter read,
  the reading plan's day, journal entries, chosen practices). The 40-day challenge is one compact card; its 40
  squares open with a tap.
- Biblical AI: the direct answer comes first, with copy, save, bookmark, share and report beside it. Scripture
  follows, three passages shown and long ones folded; context, application, languages, history and sources are
  folded sections. Follow-up questions are offered. The question box stays within reach above the tab bar and grows
  as you type. The identity line is unchanged: "Narrow Gate Biblical AI. Rooted in Scripture. Centered on Christ."
  Nothing in retrieval, validation, limits or safeguards changed.

**Achievements**
- One collection: recently earned and next up at the top, each rank ladder as a three-column grid, and the 20
  achievements as a grid with a detail view (requirement, progress, date earned). One percentage for a next rank
  wherever it appears. Reachable from Home, You, My Progress, Search and the workout summary.

**Training**
- Train shows today's workout, then the active program on its own card (week, day, % complete, sessions logged, the
  next three sessions, pause), then a tile each for the program library, Build my program, the exercise library,
  workout history, personal records, running and the calendar.
- The library has a "Where I train" filter (gym, home, outdoors). Session length is the real range of a program's
  days, and the session-length filter is judged on the longest session. Three programs' equipment lists were
  corrected. The builder's review step can save a program for later without replacing the active one.

**Home, navigation and consistency**
- Home's workout card shows program progress; compact rows follow for running this week, achievements (latest and
  next) and habits today. All three can be reordered or hidden.
- On desktop exactly one sidebar item is lit. A tapped tab lights at once, and if the next screen takes more than
  180 ms a placeholder of it is shown.
- Headings on the dashboards use four named styles; small labels use one. Touch targets fixed where they were under
  44 px. The preview's own bar is about 110 px tall on a phone instead of about 180.

## 3. Features preserved

- Biblical AI's engine: retrieval, validation, safeguards, limits, Quick / Standard / Deep, Haiku-first routing and
  the spending caps. It stays off for public members.
- The Berean Standard Bible text, red letters, the reader and the offline Bible.
- Member data: no table was dropped or reshaped. One migration adds a single feature-flag row. History, prayer
  journals and awards read as before.
- Free and Pro boundaries: unchanged. Free logs runs by hand and keeps its history; live GPS, the builder and the
  full library stay Pro. The database gates were not touched.
- The preview: automatic start, sample-member entry, database recovery, safe updates, the Free/Pro switch, sample
  data, simulated AI, payments off, private access.
- The black and gold identity, the gate imagery, and every Faith feature.

## 4. Files modified

190 files changed since the verified preview commit `c54e60db` (45 added, 145 modified), about 10,600 lines added
and 1,300 removed, not counting this report and its pictures. The full list is `git diff --stat c54e60db..HEAD`.

| Area | Files | What |
|---|---|---|
| `src/components` | 39 | Nutrition (amount step, scanner, What's in it), run (map, recorder, sharing), Biblical AI answer and chat, badges, shell (navigation, placeholder), demo bar |
| `src/app` | 27 | Home, Train, Programs, Faith, Run, a finished run, Nutrition, product page, Badges, the test guide, two API routes |
| `src/lib` | 25 | Food basis and contents, Open Food Facts reading, GPS track (moving time, altitude), run dashboard and summary, program catalogue and progress, achievement highlights, layout preferences, map style, security headers |
| `src/server` | 11 | Nutrition, custom-program and GPS actions; training, progress and Open Food Facts services; the meal-photo switch; sample data |
| `tests/unit`, `tests/integration` | 41 | 21 new test files and additions to 20 |
| `e2e` | 21 | Browser tests updated for the new layouts; an accessibility check for the changed screens; the screenshot set |
| `supabase` | 3 | One migration (the `meal_photo` flag row), the regenerated seed (three equipment lists) and the bundled setup file |
| `docs` | 12 | This report and the notes it cites, device checklists, the preview guide |
| Other | 11 | `package.json` and its lock file (MapLibre GL JS), `.env.example`, the program catalogue's data, the middleware (the map host in the security policy), a food-photo evaluation script, three preview scripts (one new: the build check, section 6) and the two GitHub preview checks |

New files worth knowing: `src/lib/food-contents.ts`, `src/components/nutrition/whats-in-it.tsx`,
`src/components/run/run-map-gl.tsx`, `src/lib/domain/run-dashboard.ts`, `src/lib/domain/program-progress.ts`,
`src/lib/domain/achievement-highlights.ts`, `src/components/achievements/achievement-collection.tsx`,
`src/server/meal-photo.ts`, `supabase/migrations/20261201000102_meal_photo_flag.sql`.

## 5. Before and after screenshots

Five sheets are in `docs/premium-ux/images/` (and were sent with this report):

| File | What it shows |
|---|---|
| `before-after-phone-1.jpg` | Nutrition, Faith, Train and Run on a phone, before and after |
| `before-after-phone-2.jpg` | Home, Badges, the program library and Biblical AI on a phone, before and after |
| `before-after-laptop-1.jpg`, `before-after-laptop-2.jpg` | The same eight screens on a laptop |
| `new-screens-phone.jpg` | A finished run, the recorder, "What's in it", the product page, a program's page and a Biblical AI answer |

"Before" is the verified preview of 1 December (commit `c54e60db`); "after" is this branch, taken from the preview
running here. Each picture is the first screen as it opens, without scrolling. The full set (33 screens at each size)
is attached to the GitHub check as `preview-pictures`. The two food pictures on the last sheet were taken
from the development build with a live Open Food Facts record (Red Bull, 9002490100070).

![Phone, before and after: Nutrition, Faith, Train, Run](images/before-after-phone-1.jpg)

![Phone, before and after: Home, Badges, Program library, Biblical AI](images/before-after-phone-2.jpg)

![Laptop, before and after: Nutrition, Faith, Train, Run](images/before-after-laptop-1.jpg)

![Laptop, before and after: Home, Badges, Program library, Biblical AI](images/before-after-laptop-2.jpg)

![New screens on a phone](images/new-screens-phone.jpg)

## 6. Test results

| Check | Result |
|---|---|
| Typecheck and lint | Pass |
| Unit tests | 341 files, **5,421 passed**, 1 skipped (5,189 before this pass) |
| Integration tests against the real local database | 105 files, **721 passed**, 1 skipped (713 before) |
| Production build | Pass |
| Browser suite: production build, phone size, AI and food stand-ins | **172 passed**, 0 failed, on the final code after a database reset (171 before). 117 more are opt-in suites that this run does not include (device matrix, demo, preview, button sweep) |
| Preview tour, run here | 20 of 20: every screen and the main journeys at phone and laptop size (Chromium); run again, with the same result, on the preview that rebuilt itself in the build-check drill below |
| Accessibility (axe, WCAG 2.1 A and AA) | The 15 changed screens pass at phone and laptop size. The check found three problems first, all fixed: rank badges whose spoken name left out part of what is on screen, hidden rows on Customize set too faint to read, and the profile button's spoken name |
| GitHub: Preview in the codespace container | **Success** on the final code, commit `c1efc954`. A fresh container built from the Codespace configuration started by itself; its build passed the new build check; tours passed at phone size (Chromium and iPhone WebKit) and laptop size; the container was killed and came back; a copy one version behind, and the copy sent on 1 December, updated themselves without touching edited files. One earlier run failed because the build it made was faulty (below); the same commit run again passed |
| GitHub: Preview check | **Success** on commit `c1efc954`: the build check, the tour in Chromium and iPhone WebKit, the accessibility check at phone and laptop size, the recovery drill (the app and the test database were stopped and came back by themselves) and the demo's own suite. An earlier run failed in the demo suite for the time-of-day reason below |

Three things found by the tests and dealt with, none in the app's behaviour:
- The new meal-photo browser test posted without the browser's Origin header, so the app's cross-site protection
  refused it (403) before the feature switch could answer. The test now sends what a browser sends.
- The demo suite expected the sample reading journey to say "Day 21". The first GitHub run loaded the sample member
  at 23:56 in their time zone and tested at 00:04, when the journey had correctly moved to day 22. The test no longer
  depends on the time of day.
- One GitHub run built the app without an error, and the build was faulty all the same: the diets screen answered
  every request with an error, because the build tool (Next.js) had left that screen's picker out of the list of
  parts it writes for the screen. The same commit run again passed, and four clean builds here were sound, so the
  fault was in that one build and not in the code. What went wrong inside the build tool was not found. A codespace
  that got such a build would have kept it until the next update, so the preview now checks every build before
  using it and makes a faulty one again from a clean folder, once (`scripts/preview/check-build.mjs`, six tests).
  In a drill here the first build was made faulty on purpose: the check caught it, the preview built again by
  itself and the diets screen answered. Both GitHub checks now repeat the build check.

Not run: anything on a physical phone (section 10), a live AI call, a real payment, a hosted database.

Tests whose expectations were changed on purpose, because the layout they describe changed: the Train hub's tile
list and Pause button, the Faith screen's tiles and folded challenge days, the nutrition screen's order, the food
quality order, and the badge collection. No test was removed or skipped to get a pass. Two coverage changes follow
from the meal-photo switch. The screen is no longer in the largest-text and device-matrix sweeps, because it doesn't
exist while its switch is off; the same checks now run inside the meal-photo journey with the switch on. And the
demo suite's meal-photo test and the Free-plan lock test for it run only in the preview, where the switch is on;
elsewhere a new test checks that the feature is hidden and refused.

## 7. Security findings

Reviewed: every server action, route and policy touched in this pass.

| Item | Finding |
|---|---|
| Correct a logged entry | Signed-in member only; the entry is read and written by id **and** owner; values are bounded; saved-meal templates are refused. |
| Save a built program for later | Same Pro check and hourly limit as building; the program is private to its owner. |
| Meal-photo switch | With it off the screen is "not found", the analysis route answers 404 before anything is read, and the save action refuses. With it on, the Pro gate, both consents, the kill switch and the caps apply as before. |
| Map background | The Content-Security-Policy gains one `connect-src` origin, and only when a valid https style address is configured. Unset, the policy is unchanged. |
| Sharing a run | Text only, built on the device from distance, time, pace and date. No link, no public page, no route. |
| Saving a deleted run again | Only the member's own row, only while it is still deleted; the plan gate runs as on a new save. |
| Home and Train reads | Through the member's own session, so row-level security applies. |
| Preview-only behaviour | Still behind `DEMO_MODE`; nothing demo-only was added to a production path. |
| Not done | No penetration test, no dependency audit beyond the one added library (MapLibre GL JS 5.24.1, BSD-3-Clause). |

## 8. Performance findings

- **Home** reads the achievement facts only while the Achievements row is shown: about 17 ms here for the sample
  member (nine narrow queries in parallel, about 230 rows), growing with history. Habits add two small queries.
- **The map library** is its own chunk, fetched only on the recorder and a finished run, and only in a browser with
  WebGL. Other screens don't load it.
- **Barcode lookups**: the scan, the re-check on logging and the product page share one cached answer, so there are
  fewer calls to Open Food Facts than before. Search rows never fetch.
- **Navigation**: nothing streams (the Next.js 15.5 limitation stands); the placeholder is drawn by the shell.
- Not measured here: load on a real phone, on a slow network, or against a hosted database.

## 9. Intellectual property and licensing

- **Meal photo**: `MEAL-PHOTO-IP-REVIEW.md` lists the patents, applications and trademarks that appear relevant, the
  licences of the data and model used, and an end-to-end technical description from the code. It is a research aid
  for a patent attorney. **It is not a clearance**, and most claims could not be read in full from here.
- **Maps**: MapLibre GL JS is BSD-3-Clause. OpenFreeMap is free, key-less and allows commercial use, with no uptime
  guarantee; its attribution is shown whenever a background is on (`MAP-PROVIDERS.md`).
- **Food data**: Open Food Facts (ODbL, attribution required) and USDA FoodData Central (public domain), as before.

## 10. What must be tested on real devices

None of the following was run on a phone. Rows were added to the iPhone and Android checklists
(`docs/production-consolidation/`).

- Recording a run outdoors: distance and pace against a known route, moving time, auto-pause, the signal states,
  recording with the screen locked, and what the phone reports for altitude.
- The map inside the app's web view (WebGL), and the street-map background on a real connection.
- The barcode scanner with the phone's camera, and "What's in it" on real products.
- The Biblical AI question box with the on-screen keyboard open, on iPhone and Android.
- The share sheet for a run's stats.
- Touch targets, safe areas and the largest text size on the changed screens.

## 11. Remaining limitations

- **Awards are worked out, not stored**, so deleting history can take one back (`ACHIEVEMENTS-AUDIT.md`).
- **Session length** on a program card comes from the catalogue's own day estimates; later weeks of programs that
  add sets week by week can run longer.
- **Equipment lists**: exercises that use a bench or a box as a support are not listed as needing one.
- **Additives without a reviewed description** show their E number and a class taken from the E-number ranges of
  the EU additives regulation. A reviewer should confirm those ranges (`docs/FOOD_IQ_METHOD.md`).
- **Caffeine** shows only when the ingredient list names it or the data gives an amount; it is not inferred.
- **Design consistency** is applied to the dashboards, not yet to every screen (`DESIGN-SYSTEM.md`).
- **The loading placeholder** is one generic shape. Route-level loading screens stay off until the app moves to a
  Next.js release without the refresh defect.
- **Elevation** is the device's own altitude, shown only when most readings were rated within 10 m.
- **The build check** (section 6) reads each screen's own part of the build. A component kept in a part shared
  between screens cannot be tied to one screen from the files, so the same kind of fault there would pass the check;
  the tours on GitHub would still catch it. The check runs when the preview starts. A hosted production build
  should run it after building as well (one command: `node scripts/preview/check-build.mjs .next --strict`).
- **The street-map background was not seen from here**: the development environment cannot reach the map host. What
  was checked is the route line, pan and zoom, following the runner, and that the plain drawing takes over when the
  background, the library or WebGL is unavailable.

## 12. Decisions that are yours

1. **Meal photo** stays behind its switch until counsel has reviewed the note. Until then the plan comparison should
   not promise meal-photo analysis to members: three lines of plan copy still mention it
   (`src/lib/domain/membership.ts`, `src/lib/domain/ai-allowance.ts`, the AI usage screen). They were left as they
   are because plan copy is yours to change.
2. **Map background for production**: approve OpenFreeMap (with a privacy-policy line, since a member's device asks
   a third party for map tiles of the area on screen), choose a paid provider, or ship without a background.
3. **Store awards once earned?** (`ACHIEVEMENTS-AUDIT.md`)
4. **Two content points on ranks**: Romans 8:37 is cited on two ranks; and the caption of Faith rank 9, "The
   righteous grow like a cedar in Lebanon."
5. **Biblical AI's theological review** and D-19 to D-21 are unchanged and still open.
6. **Billing (RevenueCat, Stripe), production deployment and release were not started.**

## 13. Branch and commit

- Working branch: **`claude/premium-ux-refinement`**, pushed to GitHub. The code that the checks above ran on is
  commit `c1efc954`; the commit after it only brings this report up to date.
- Preview branch: `claude/narrow-gate-biblical-ai` is moved forward to the same commit, so the Codespace takes it.
- Starting point, kept as a checkpoint: `c54e60db` (the preview verified on 1 December).
- `main` is untouched. There is no pull request.

## 14. The preview

Open it the same way as before, with no Terminal:

1. **If you already have the codespace:** go to <https://github.com/codespaces>, open the codespace's **...** menu,
   choose **Stop codespace**, then open it again. It takes the new version by itself and rebuilds (about five
   minutes, shown on the waiting page). Nothing you edited is overwritten. If the waiting page says "building it
   again from a clean start", the first build did not pass its check and is being made again; that adds a few
   minutes and needs nothing from you.
2. **If you don't, or it opens on the old version:** open
   <https://codespaces.new/Joshfit77/Testing-testing-testing/tree/claude/narrow-gate-biblical-ai?quickstart=1> and
   choose **Create new codespace**.
3. The app opens on Home as the sample member. Tap **Test guide** in the bar at the top: it now begins with **New
   in this update**, a list of the changed screens with what to look for on each.

The version running is shown at the bottom of the Test guide. Free and Pro switch from the bar; **Reset demo** puts
the sample member back. Payments are off, AI replies are simulated and labelled, and the preview is private to your
GitHub account. Details: `docs/PREVIEW.md`.
