# Phase 2 acceptance report

**Christian identity, professional onboarding and Faith iconography, with founder approvals A to G.**
2 December 2026.

## 1. Outcome

Phase 2 is complete on the development branch and in the private preview. Nothing was merged into `main`, nothing
was deployed, no production database was touched, and nothing was spent.

- Faith is part of the app for every member. The switch that turned it off is gone.
- The Faith icon is a traditional Latin cross.
- Biological sex is Male or Female. Existing accounts keep what they had; nothing was assigned for anyone.
- Onboarding is a welcome and eight short steps, the last a review of every answer, then an honest plan summary.
  It survives a reload, a closed tab, another device and a second tap.
- The preview shows which build is running.
- Founder approvals A to G are implemented as far as engineering can take them. What waits on counsel, a
  theologian, a food scientist, real phones or the founders is listed in section 12 and in
  `docs/MASTER-ENGINEERING-ROADMAP.md`. None of it is marked done.

Five things to know before reading on:

1. **A privacy gap was found and closed during the security review.** Retiring the faith setting would have begun
   sharing marked prayer-journal entries with the AI Coach for older accounts that had faith content off but still
   held the journal permission. The database change now withdraws that permission for those accounts first
   (section 9).
2. **A build defect was found and fixed that reaches beyond this phase.** A rebuild that reused its cache after a
   change which only added style classes shipped the old stylesheet, with no error. That is what a codespace does
   each time it updates itself. The build cache is now keyed to the app's source (section 9). If a screen in your
   codespace ever looked slightly wrong after an update, this is the likely cause.
3. **Sixteen rank captions or passages changed**, three of them to a different passage. They were chosen by
   engineering against the Bible text and need the founders' confirmation (section 3, D).
4. **The AI coach's revised instructions have not been tried on a live model.** No paid AI run is authorised. They
   are covered by tests of the instructions themselves, not of answers (section 11).
5. **The first run of the GitHub checks on the finished work failed, and was put right.** One browser test matched
   a word in the new version indicator instead of what it was looking for. The test was corrected, a second and
   older gap in the preview's start-up was closed while reproducing it, and both checks were run again (section 8).

## 2. What changed, by section of the directive

### Christian identity (section 2)

| Before | Now |
|---|---|
| A switch at sign-up and in settings, "Faith-inspired coaching and reminders", off by default | No switch. Removed from onboarding, the profile, the database's writable columns, the coach's context and every screen |
| The AI coach had two sets of instructions, faith on and faith off | One set. It answers the training or nutrition question first, on the evidence. At most one verse, never the same twice, never in a safety, medical or eating-disorder reply, never unrelated. No guilt, fear or pressure; nothing earns God's love, favour or salvation; no promise of health or success; spiritual practices are never a condition of help; it does not ask about private struggles |
| The verse of the day on Home could be hidden | Always part of Home. It can be moved, not hidden. The separate Faith shortcut card can still be hidden |
| Reminder wording style was offered only with faith on | Always offered. Which reminders a member gets, when and how often is unchanged and entirely theirs |

Members are never required to do anything spiritual to use the fitness features: no screen, plan, workout or
nutrition tool is conditional on Faith activity (`tests/unit/christian-identity.test.tsx`).

Biblical AI's framework and safeguards were not touched, and it stays off for members.

### Faith iconography (section 3)

- A new Latin cross icon (`src/components/icons/latin-cross.tsx`): a longer stem, a shorter crossbar above the
  middle, one even gold outline, drawn to stay clear at tab-bar size. Active and inactive states follow the tab bar's
  existing colours.
- Used for Faith in the phone tab bar, the desktop sidebar, "Faith today" on Home, the welcome page, the onboarding
  welcome and Faith step, and the plan summary. A test fails the build if the old plus-shaped cross is imported
  anywhere.
- **Audit of other icons on the Faith screens.** Bible: an open book. Prayer and prayer journal: hands holding a
  heart, and a notebook. Studies: a graduation cap. Reading journeys: a route. Biblical AI: sparkles. The plus signs
  that remain are "add" buttons. None of these reads as a medical or unrelated symbol, so none was changed.
- The company logo and the narrow-gate artwork were not changed.

### Biological sex (section 4)

- Two answers, Male and Female, with the reason shown where it is asked: it is used for calorie estimates.
- "Prefer not to say" is no longer offered, in onboarding or in settings. The server refuses it, and so does the
  database.
- **Existing accounts.** An account that answered "Prefer not to say", or never answered, keeps exactly that.
  Nothing is assigned. Its calorie estimate is shown as the midpoint of the two formulas with the range between
  them, with a note that links to where the answer can be given. The lowest calorie target for such an account is the
  more cautious 1,500 (it was 1,200).
- It is not shown to anyone else, not in the friends features and not in the public API.

### Onboarding (sections 5 to 7)

| Step | What it does |
|---|---|
| Welcome | One sentence on what the app is; discipline, stewardship, faith; a verse |
| 1. About you | Name, biological sex, age, height, weight |
| 2. Goals | Main goal and an optional second. The app says how two goals fit together, and says so plainly when they pull against each other |
| 3. Experience | Four levels, each described by what it means in practice |
| 4. Where you train | Four places that match the exercise library; equipment can be adjusted |
| 5. Your week | Days and session length, with a summary of what that plan will really be |
| 6. Nutrition | Activity, an optional goal weight and pace, diet style and food restrictions; the estimate is shown as an estimate |
| 7. Faith | What the app offers. It asks nothing and requires nothing. Biblical AI is mentioned only if it is actually available |
| 8. Review | Every answer, each with an Edit that comes straight back |

Then the plan summary: goal, training and nutrition, a line saying plainly that neither is written by AI, one clear
next step, progress tools and Faith resources. Free and Pro are unchanged, and no pricing was added.

Behaviour: progress is saved on the account at every step; the browser's Back and Forward move between steps; a
second tap or a second tab cannot build two plans; saved answers from another account on the same device are thrown
away, not shown. Existing members are not sent through onboarding again.

### Preview version indicator (section 13)

A small chip, "Phase 2 · commit", in the bar at the top of every preview screen, and near the top of the welcome,
sign-in, create-account and onboarding screens. It opens to the phase, the branch, the exact commit and the build
time; the Test guide shows them in full. The values are written into the app when it is built, so they describe the
build that is running, not the newest commit on GitHub. It cannot appear in production: a build that is not a demo
build carries no stamp, the reader returns nothing unless the server is running as the demo, and every screen that
shows it is inside the demo check. Checked on a real build (section 8).

## 3. Founder approvals (section 14)

| | What was done | Evidence |
|---|---|---|
| **A. Meal photo** | Still built, on in the preview, off for members. The Free/Pro comparison, the AI usage screen and what a Free member is told about Pro no longer promise it; they name nutrition-label reading, which is released. The wording returns by itself when the feature is switched on in production. The preview has the feature on for testing and still reads as unreleased | `src/lib/domain/meal-photo-copy.ts`, `tests/unit/meal-photo-copy.test.ts` |
| **B. Maps** | OpenFreeMap recorded as the approved first provider, through MapLibre. The route is still drawn by the app when the map cannot load. The provider is one setting; nothing else names it. Attribution shown in full. Production stays off until counsel has reviewed the privacy wording and the map has been checked on real phones. No paid service | `docs/premium-ux/MAP-PROVIDERS.md`, `docs/phase-2/PRIVACY-DISCLOSURES-DRAFT.md`, `tests/unit/map-style.test.ts` |
| **C. Permanent achievements** | An award is recorded once (member, award, level, milestone, date). It stays if the history behind it is deleted and goes when the account is deleted. Members cannot write the record. A year of workouts typed in on one afternoon cannot be made permanent at once. Streaks and progress are still worked out from history. A backfill records existing members' awards | `docs/phase-2/DATABASE.md`, `tests/integration/member-awards.test.ts` |
| **D. Scripture accuracy** | Every rank caption is now either the exact Bible wording of its passage, shown in quotation marks, or plainly the app's own words, and the screen says which. Romans 8:37 is on one rank only. The Faith rank 9 caption is now "Planted, and still growing." Six passages were lengthened to read in their own sense. The note that Faith ranks measure taking part, and nothing else, now also shows at the moment a rank is earned. Artwork untouched | `docs/phase-2/SCRIPTURE-REVIEW.md`, `tests/unit/rank-scripture.test.tsx` |
| **E. Additives** | The class shown for each of the 95 described additives checked against the regulatory lists; every health statement tied to a named source; nothing shown for an additive the app has not reviewed. One name made more exact. The 22 statements needing a qualified reviewer are listed. The membership redesign was not started | `docs/phase-2/ADDITIVE-REVIEW.md`, `tests/unit/additive-classes.test.ts` |
| **F. Biblical AI** | Nothing changed. One assistant. Off for members. D-19, D-20 and D-21 set out for the founders and a theologian, with no position proposed | `docs/biblical-ai/FOUNDER-DECISIONS-D19-D21.md` |
| **G. Scope and roadmap** | In-scope work done. Outside dependencies recorded, none marked done | `docs/MASTER-ENGINEERING-ROADMAP.md` |

**D needs your confirmation.** Three ranks moved to a different passage: Endurance from James 1:12 to Hebrews
12:1–2 (James promises "the crown of life", which beside a count of workouts could read as a reward for exercise);
Overcomer from Romans 8:37 to 1 Corinthians 15:57 (the duplicate); Spark from Proverbs 23:20–21 to 1 Corinthians
10:31 (a warning about gluttons, shown on someone's first day of logging food). Each is one line to change back.

## 4. Decisions engineering made that are yours to overrule

1. The verse of the day can be moved on Home but not hidden; the Faith shortcut card can still be hidden.
2. If a member asks the coach not to add verses, it does not press the point.
3. An account with no biological sex on file gets a midpoint calorie estimate and the more cautious 1,500 floor.
4. The three replacement passages and the new Faith rank 9 caption (above).
5. Permanent awards count at most three qualifying events for any one day on which the server recorded them.
6. Membership wording in the preview reads as the public would see it today, although Meal photo is on there.
7. Consent wording and the privacy policy still mention meal photos: consent has to name them before the feature is
   ever switched on, and they promise nothing. The question is put to counsel.
8. An account that had faith content off has its journal-sharing permission withdrawn rather than left in place.
9. Development continued on `claude/sharp-cray-8y0uuv`; `claude/premium-ux-refinement` stays at the Phase 1
   checkpoint.
10. The build cache is keyed to the app's source, so any change to the source is a full build (about three minutes
    here) and never a partly cached one.
11. The existing test-only setting that relaxes sign-in limits now also raises the limit on new demo accounts, so
    the automated checks do not trip it. It is unset in a founder's codespace and ignored on a production deployment.
12. The preview builds its own app again if the build it finds on disk is not the one it made.

## 5. Before and after

Pictures were taken of the same journey before the first change (at the Phase 1 checkpoint) and after the last
(commit `935ed15a`; no screen has changed since), at phone and laptop size. The "before" pictures of the rank details and the membership screen
come from the Phase 1 build run against the same test database.

| Sheet | Shows |
|---|---|
| `1-onboarding-phone.jpg` | The first screen after signing up, biological sex, goals, experience, where you train, and the step before the plan is built |
| `2-plan-and-faith-phone.jpg` | The new Faith step, the nutrition step, the plan summary, training preferences, the Faith tab's icon, notifications |
| `3-ranks-membership-version-phone.jpg` | Cedar, Overcomer and Conqueror; the membership comparison; what uses an AI request; the version indicator |
| `4-onboarding-laptop.jpg` | The journey at laptop width |
| `5-faith-icon-laptop.jpg` | The sidebar's Faith icon and training preferences at laptop width |

![Phone: the first-time journey, before and after](images/1-onboarding-phone.jpg)

![Phone: the plan, Faith, preferences and notifications, before and after](images/2-plan-and-faith-phone.jpg)

![Phone: rank Scripture, membership wording and the version indicator, before and after](images/3-ranks-membership-version-phone.jpg)

![Laptop: the first-time journey, before and after](images/4-onboarding-laptop.jpg)

![Laptop: the Faith icon and training preferences, before and after](images/5-faith-icon-laptop.jpg)

## 6. Previous work is preserved

- The working branch starts from the Phase 1 checkpoint `15d621b1` and contains it. All 48 remote branches were
  checked at the start: 39 are wholly contained in that checkpoint, and the other 9 hold nothing that belongs in the
  app (each is accounted for in `docs/production-consolidation/BRANCH_CONSOLIDATION_REPORT.md`). Nothing needed to be
  brought in.
- No branch was deleted. `main` is untouched. A local tag, `checkpoint/phase1-15d621b1`, and the branch
  `claude/premium-ux-refinement` both still point at the checkpoint.
- Every earlier test still runs (section 8): the Phase 1 screens, the security and privacy suites, the
  data-preservation suites, and Biblical AI's own tests. Five browser tests that described behaviour this phase
  deliberately changed were rewritten to the new behaviour; none was removed or skipped to get a pass.
- Biblical AI: no file under its code or documents differs from the checkpoint, apart from the new decision paper
  and a pointer to it.

## 7. Database

Three migrations. Full detail, the order of release, the backfill and the rollback are in
`docs/phase-2/DATABASE.md`.

| Migration | In one line |
|---|---|
| 103 | Faith on for every account; members can no longer change that column; a new "unspecified" sex is refused; accounts that had faith off have their journal-sharing permission withdrawn |
| 104 | Unfinished onboarding answers, one private row per member |
| 105 | Awards once earned; the time a record was written can no longer be chosen by a member |

No column is dropped, no table is removed, and no workout, meal, run, journal, prayer or photo is touched.

**Not run on any production or hosted database.** The order of release matters: the app first, then the migrations
(the new app runs on the old database; the old app does not run fully on the new one).

## 8. Test results

Everything in these tables was run, on the commit named. What was not run is in section 11.

### In the development environment

The last commit that changed the app itself is `935ed15a`. The commit after it, `bef7e1a7`, changed one browser test,
the preview's start-up script, one GitHub check and a document. Each row names the commit it ran on.

| Check | Commit | Result |
|---|---|---|
| Type check | `bef7e1a7` | No errors |
| Lint | `bef7e1a7` | No errors |
| Unit tests | `bef7e1a7` | 351 files, 5,556 tests passed, 1 skipped |
| Integration tests, against a test database built from nothing | `935ed15a` | 108 files passed, 1 skipped; 753 tests passed, 1 skipped |
| Database verification script | `935ed15a` | 16 of 16 checks ok |
| Migration rehearsal: a pre-Phase 2 database with six made-up members, the three migrations, the backfill, the rollback, and the migrations again | `dd879832` (the migrations have not changed since) | 39 of 39 checks passed |
| Production build, and the check that every screen's parts are in it | `935ed15a` | Built; 129 screens read, 166 browser components, every one in its screen's list |
| Browser tests against that production build (Chromium at phone size) | `935ed15a` | 173 passed, 119 skipped, none failed |
| Preview started from nothing, as a codespace starts it | `0b2beb72` | Ready in 3 min 28 s: database rebuilt, sample member loaded, app built and checked |
| Preview started on the final code, then restarted | `bef7e1a7` | Built and ready in 2 min 14 s; the restart took 6 s and kept the same build |
| Preview started over a production build made by hand | `bef7e1a7` (before it was committed) | It built its own again; before the fix it served the other build |
| Preview tour: every screen and the main journeys (Chromium at phone size) | `bef7e1a7` | 11 of 11 passed |
| The demo's own suite (Chromium, phone and laptop size) | `bef7e1a7` | 20 passed, 1 skipped |
| Accessibility (section 10) | `bef7e1a7` | 4 of 4 passed, no violations |

**The first full browser run found five failures** (168 passed, 5 failed, 119 skipped, on `00d50fe7`). One was a
defect in the app: at 200% text on a small phone the onboarding welcome, Goals and "Where you train" steps were
wider than the screen. Fixed, and the test now checks every step. Four were tests still describing the behaviour
before this phase (faith instructions absent from the coach by default, no verse after a workout, a verse that
could be hidden, the old first button). They were rewritten. A sixth test had a timing race and was made to wait.

**An earlier unit run** had two failures, both tests timing out at their five-second limit while the test database
was starting on the same four-core machine. Neither file was touched in this phase. The figure above is from a run
with nothing else running.

**Skipped tests.** In the unit suite, one: a check of the Home background photograph files, which waits for the
final photographs and was skipped before this phase too. In the integration suite, one: it calls the live Open Food
Facts service and is opt-in. In the browser suite, 119: they are the opt-in sets (the demo's own suite, the tap-every-control sweep,
the device matrix, live AI, and tests that need the private preview), which run elsewhere or need something this run
does not have. The demo's own suite and the preview's tests are in the rows above; the one skipped there is a test
of the app outside the preview.

### On GitHub

**First run, on `935ed15a`: one of the two checks failed.** In "Preview check", the demo's own suite failed one test
at both sizes, in Chromium and in WebKit (36 passed, 4 failed). The test opens the Run screen and looks for a
distance. It searched for the letters "mi" or "km" anywhere and took the first match, which had become the word
"Commit" inside the new version indicator, closed and so not visible. Nothing was wrong on the Run screen. The test
now looks for a number followed by the unit as a whole word. I had not run this suite locally before pushing, and
should have: the other checks I ran did not include it. Everything else in that check passed (start-up, build check,
tour in Chromium and WebKit, accessibility, recovery drill), and "Preview in the codespace container" passed.

**Second run, on `bef7e1a7`** (runs
[46947391159](https://github.com/Joshfit77/Testing-testing-testing/actions/runs/46947391159) and
[46947390971](https://github.com/Joshfit77/Testing-testing-testing/actions/runs/46947390971)). GitHub started these
about a quarter of an hour after the push. Two runs I had started by hand in the meantime were cancelled automatically when they
began, which is how the checks are set up; they show as cancelled on the Actions page and are not failures.

| Check | Result |
|---|---|
| Preview check: start-up, build check, tour in Chromium and in WebKit at iPhone size, accessibility at phone and laptop size, recovery drill, the demo's own suite in Chromium and WebKit | **Passed.** Tour 22 of 22 (11 in each browser); accessibility 4 of 4; recovery drill passed; the demo's own suite 40 passed, 2 skipped (the one test of the app outside the preview, once in each browser) |
| Preview in the real Codespaces container: fresh start, restart (now proving the build was kept), an older copy updating itself and showing the new commit in the version indicator, the copy of 1 December | **Passed.** Tour 22 of 22 at phone size (Chromium and WebKit) and 11 of 11 at laptop size; back about 50 s after the restart, with the same build; the copy that was behind took the new version, left the owner's edits alone and showed the new commit in its indicator; the 1 December copy step passed |

### The version indicator, on real builds

| What was checked | Result |
|---|---|
| The commit is written into the build | Present in the server code; in no file sent to the browser |
| The running app shows the build's own commit, branch and time | Yes, and it matched the checkout on each of six rebuilds (`792f6489` at 15:08, `0b2beb72` at 17:08, `9638ca80` at 17:16, `8ded3d06` at 17:42, `935ed15a` at 17:49 and `bef7e1a7` at 18:45 UTC) |
| The same demo build started without demo mode | Shows nothing |
| A production build (not a demo build) | Contains no commit and no build time |

### What the new tests cover

| Area | Where |
|---|---|
| Faith cannot be switched off anywhere; no feature depends on spiritual activity; the coach's instructions | `tests/unit/christian-identity.test.tsx`, `tests/unit/coach-prompt.test.ts`, `e2e/coach.spec.ts` |
| The Latin cross: its shape, where it is used, and that the old icon is gone | `tests/unit/latin-cross.test.tsx` |
| Biological sex: two answers; older accounts untouched; estimates honest about what they rest on | `tests/integration/phase2-identity-and-sex.test.ts`, `tests/unit/audit-ngh-nutrition.test.ts` |
| Onboarding rules: goal pairings, equipment against the library, schedules | `tests/unit/onboarding-rules.test.ts` (51 tests) |
| Onboarding continuity: new account, resume, reload, second device, double submission, another account's answers, invalid input | `tests/integration/onboarding-continuity.test.ts`, `e2e/onboarding-plan.spec.ts` |
| Onboarding at 200% text, every step | `e2e/usability-medium.spec.ts` |
| Permanent awards, their safeguards, deletion and export; a database not yet migrated | `tests/unit/awards.test.ts`, `tests/integration/member-awards.test.ts`, `tests/unit/awards-rollout.test.ts` |
| Scripture beside ranks | `tests/unit/rank-scripture.test.tsx` |
| Version indicator, and that production cannot show it | `tests/unit/preview-version.test.tsx`, `e2e/production-no-demo.spec.ts`, `e2e/preview-tour.spec.ts` |
| A changed source never reuses a cached stylesheet | `tests/unit/build-fingerprint.test.ts` |
| Meal photo promised nowhere while unreleased | `tests/unit/meal-photo-copy.test.ts` |
| Map provider: approved, a setting, and what it can learn | `tests/unit/map-style.test.ts` |
| Additive classes and sources | `tests/unit/additive-classes.test.ts` |
| Accessibility of the changed screens and the first-time journey | `e2e/preview-a11y.spec.ts` |
| The preview keeps its build across a restart | `.github/workflows/preview-codespace-check.yml` (the step now compares the build itself) |

## 9. Security review, and what testing found

Reviewed: everything Phase 2 changed.

| Area | Finding | Result |
|---|---|---|
| Journal sharing | **Found.** Retiring the faith setting removed one of four conditions for a journal entry to reach the AI Coach. An older account with faith off but the journal permission still on file would have started sharing marked entries | **Fixed** in migration 103: the permission is withdrawn for those accounts; rehearsed with both kinds of account |
| Build cache | **Found.** A production build that reused its cache after a change which only added style classes shipped the old stylesheet, silently. Reproduced on purpose: one new class, a cached rebuild, the rule absent | **Fixed:** the cache is keyed to the app's source. The same experiment now produces the rule. This applies to every production build, not only the preview's |
| A build made by hand | **Found.** The preview served whatever build was in its folder as long as the address and commit matched its note. A production build made by hand there (as a developer would, and as these tests do) was served as the preview, with no preview in it | **Fixed:** the preview records which build it made and builds its own again when the one on disk is another. Tried on exactly that case. Not reachable without typing a command, so a founder's codespace was not affected |
| Release order | **Found.** The new app would have failed on Home against a database not yet migrated (it expected a new column) | **Fixed:** the app works without it; the order "app first, then database" is documented and tested |
| Onboarding answers on the account | Private to the member (row level security); validated on the server against a strict list of fields; at most 4 KB; deleted when the plan is built and with the account. One row per member, so it cannot be used to fill storage | No issue |
| Onboarding on a shared device | Answers kept in the browser tab are tied to the account; another account's are discarded | No issue; tested |
| Double submission | One request wins the "building" slot in a single database statement; a slot left by a request that died is taken over after two minutes | No issue; tested |
| Biological sex | Enforced in the form, on the server and in the database. Not exposed to other members. Sent to the AI coach only for members who allowed AI | No issue |
| Retired faith setting | Members can no longer write the column, so an old app or a crafted request cannot switch it | No issue; tested |
| Awards | Members can read their own and cannot insert, change or delete. Written only by the server, from its own calculation. One row per member and award. A member cannot choose when a record was written, so back-dated history cannot be made permanent in bulk. Included in the export; deleted with the account | No issue; tested. Limit: the app cannot tell a real workout from an invented one. The rule limits how fast awards can be made permanent; it does not prove them |
| Version indicator | Shows a branch name, a commit and a time, in the private preview only. Three separate guards keep it out of production | No issue; tested on real builds |
| Limit on new demo accounts | The existing test-only setting now raises this limit too, so the automated checks do not trip it. It can only raise, is unset in a founder's codespace, and is ignored on a production deployment (where the demo itself is refused) | No issue |
| Map provider | No new request in production (the map is off). When on: one host, no cookies, no GPS points, no page address | No issue; documented for counsel |
| Membership wording | Wording only. The feature's own switch and checks are unchanged | No issue |
| AI coach instructions | Member text is still marked as untrusted. No new data is sent. Not tried on a live model | No issue found; live check outstanding |
| Secrets | No key, token or password was added to the code, the documents or the preview | No issue |

## 10. Accessibility

Checked with axe-core against the WCAG 2.0 and 2.1 A and AA rules, in the running preview, at phone and laptop size.

- **Screens, as the sample member (23 checks at each size):** Home, Train, the program library and one program, the
  program builder, Nutrition, the scanner, Run, the recorder, Faith, Biblical AI, Badges, Customize, the Test guide,
  the plan, You, training preferences, notifications, membership, AI usage, a finished run, a rank's detail, and the
  version indicator opened.
- **The first-time journey (14 checks at each size):** create account, sign in, the onboarding welcome, each of the
  eight steps with its answers chosen, the plan summary as a new member, their Home, and their preferences.

**Result on `bef7e1a7`: no violations.** The first run found two, both introduced in this phase and both fixed:

| Found | Fixed |
|---|---|
| The version chip's spoken label did not contain its visible text, on every screen (WCAG 2.5.3, Label in Name) | The spoken name is now the visible text with "Preview version:" in front |
| The review step's list of answers was not a valid description list | Each group is now a term, its value and its Edit control |

Also built in: every onboarding choice is a real button with its pressed state announced; each group of choices
has a name; errors are announced; focus moves to the step's heading when the step changes; the main action stays on
screen at phone width; touch targets are at least 44 px; text size and reduced motion can be set from the review
step; and no step scrolls sideways at 200% text on a 375 px screen.

**Not checked:** a screen reader used by a person (VoiceOver, TalkBack), the phone's own keyboard covering a field,
and Dynamic Type on a real phone. These need a device.

## 11. What is real, what is simulated, and what could not be tested here

| | |
|---|---|
| **Real** | The app itself, its database, sign-up and sign-in, onboarding, the plan that is built, calorie estimates, awards, every screen |
| **Simulated in the preview, and labelled** | Every AI reply (the coach, Biblical AI, meal photo, label reading). Purchases are off |
| **Not run, because it costs money** | A live AI check of the coach's revised instructions |
| **Not run, because it needs a phone** | The installed iPhone and Android apps: the phone keyboard over onboarding fields, the cross icon on a real tab bar, the street map, GPS in the background, notifications, screen readers |
| **Not run, because it needs a hosted service** | The migrations and backfill on a hosted database; the old app version against the new database |
| **Not seen from here** | The street-map background (the development environment cannot reach the map provider). The route, the fallback and the attribution control were tested. WebKit (Safari's engine) runs on GitHub, not in the development environment |

## 12. Still open

**For the founders**

1. Confirm or replace the three rank passages and the Faith rank 9 caption, and the seven points left open in
   `docs/phase-2/SCRIPTURE-REVIEW.md`.
2. D-19, D-20 and D-21 (`docs/biblical-ai/FOUNDER-DECISIONS-D19-D21.md`).
3. The twelve judgment calls in section 4.
4. Whether to spend on a live AI check of the coach's instructions.
5. When to apply the database changes and release.

**For people outside engineering** (none of this is done)

6. Patent attorney: Meal photo.
7. Privacy counsel: `docs/phase-2/PRIVACY-DISCLOSURES-DRAFT.md`, six questions.
8. Theologian: the Biblical AI framework and live answers; the rank passages.
9. Food scientist or dietitian: `docs/phase-2/ADDITIVE-REVIEW.md`.
10. Someone with an iPhone and an Android phone: the device checks.

**Known limitations**

- Accounts with no biological sex on file get a wider, more cautious estimate until they answer.
- A member who had faith content off and had marked journal entries for the coach will find that permission off.
  Nothing tells them; counsel is asked whether something should.
- Awards recorded by the backfill use today's rule. A member whose long history was typed in over a few days will
  see some awards as earned but not yet permanent; they become permanent as days pass.
- OpenFreeMap has no uptime promise. The route does not depend on it.
- A changed source is now always a full build. That is the cost of a stylesheet that is always right.
- The finance forecast script still assumes the coach's faith instructions are sent to some members only; they are
  now sent to all, which adds a small fixed number of input tokens to each conversation.

**Not started, as instructed:** the exercise animation overhaul, advanced Fitness AI, the membership redesign,
payment integration, production deployment.

## 13. Files, branches and commits

158 files changed since the Phase 1 checkpoint (36 new, 122 changed): about 6,500 lines added and 1,200 removed,
not counting this report and its pictures. By area: 42 test files, 16 browser-test files, 68 application files under
`src/`, 15 documents, 8 scripts, 5 database files, 4 others (two GitHub checks, the build configuration, the example
settings file). The full list is `git diff --stat 15d621b1..bef7e1a7`.

| Branch | Commit | What it is |
|---|---|---|
| `claude/sharp-cray-8y0uuv` | `bef7e1a7`, then the commit that adds this report | Development branch: all of Phase 2 |
| `claude/narrow-gate-biblical-ai` | the same | Preview branch: the codespace builds from this |
| `claude/premium-ux-refinement` | `15d621b1` | The Phase 1 checkpoint, unchanged |
| `main` | `aad49a15` | Untouched |

Every check in section 8 ran on `bef7e1a7` or, where the row says so, on the commit before it. One more commit
follows: it adds this report and its five pictures and changes nothing else. A report cannot contain the hash of the
commit that contains it, so that hash is in the hand-over message and at the top of
<https://github.com/Joshfit77/Testing-testing-testing/commits/claude/narrow-gate-biblical-ai>. It is the one the
preview's version indicator shows.

Commits, oldest first:

| Commit | What |
|---|---|
| `d4b200bc` | Faith icon: a traditional Latin cross |
| `f78de57e` | Christian identity for every member; biological sex Male or Female; onboarding redesigned |
| `9804b1a7` | Permanent awards |
| `792f6489` | Rank Scripture: every caption a true quotation or plainly our own words |
| `0803bea3` | The preview's version indicator |
| `b88a83b0` | Founder approvals A and B |
| `15cdb251` | Founder approvals E, F and G; database notes and the migration rehearsal |
| `dd879832` | Retiring the faith setting must not start sharing anyone's journal |
| `00d50fe7` | Compact second-goal choices; build-stamp values documented |
| `0b2beb72` | Onboarding fits at 200% text; browser tests brought up to Phase 2 |
| `9638ca80` | Accessibility: the version chip's spoken name, and the review list |
| `8ded3d06` | Build: a changed source never reuses a cached stylesheet |
| `935ed15a` | Preview checks: the test setting also raises the limit on new demo accounts |
| `bef7e1a7` | Preview: the demo suite's distance check, and a build made by hand is never served |

There is no pull request.

## 14. The preview

No Terminal, nothing to install, nothing to pay for.

1. **If you already have the codespace:** go to <https://github.com/codespaces>, open the codespace's **...** menu,
   choose **Stop codespace**, then open it again. It takes the new version by itself and rebuilds (about five
   minutes, shown on the waiting page). Nothing you edited is overwritten.
2. **If you don't, or it opens on the old version:** open
   <https://codespaces.new/Joshfit77/Testing-testing-testing/tree/claude/narrow-gate-biblical-ai?quickstart=1> and
   choose **Create new codespace**.
3. The app opens on Home as the sample member. The small chip in the bar at the top reads **Phase 2** and the
   first eight characters of the commit it was built from (given in the hand-over message). If there is no chip,
   or it shows another commit, the codespace is still on an older version: stop it and open it again.
4. Tap **Test guide**: it begins with **New in this update**, the changed screens and what to look for on each.
5. **To try onboarding as a new member:** You, then Sign out, then **Start as a new member** on the sign-in screen.
   **To create an account from scratch:** Sign out, then **Create account** (any email address works; nothing is
   sent). **To come back to the sample member:** open the preview's address again.

Free and Pro switch from the bar; **Reset demo** puts the sample member back. Payments are off, AI replies are
simulated and labelled, and the preview is private to your GitHub account. Details: `docs/PREVIEW.md`.
