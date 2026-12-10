# Achievements: how they are awarded, and what was checked

Written 2 December 2026 for the premium experience pass. It covers the 27 rank badges (Fitness, Food and Faith, nine
each, with artwork and a Scripture reference) and the 20 achievements (first workout, volume, consistency and so on).

## How an award is decided

- **Nothing is stored.** There is no "awards" table. Every time a screen needs them, the app reads a few narrow facts
  (the dates of completed workouts with their volume, personal records, days with food logged, weigh-in dates,
  completed programs, progress-photo dates, and days with any faith activity) and works the awards out from them
  (`src/server/services/achievements.ts`, `src/lib/domain/achievements.ts`, `src/lib/domain/ranks.ts`).
- **The earned date** is the date the fact that completed it happened: the day of the tenth workout, the day the
  running volume total passed the target, the first day of the fourth week in a row.
- **Faith ranks count days of taking part** (a devotional checked off, a practice, a journal entry). The text of a
  journal entry is never read for this.

## What was checked

| Question | Finding |
|---|---|
| Can an award be given twice? | No. There is nothing to duplicate: an award is a yes or no worked out from history, so two devices, a retried request or a double tap cannot create a second one. |
| Do the triggers fire at the right moment? | Covered by unit tests: 27 cases for achievements and 7 for ranks (`tests/unit/achievements.test.ts`, `ranks.test.ts`), plus `tests/integration/badge-progress.test.ts` against the real database and two browser tests. They include the boundaries: the first record for an exercise is a baseline and not a personal record; several records in one session on one exercise count once; a week counts from Monday in the member's time zone. |
| Do two screens ever disagree? | They did: the rank card and the rank list showed different percentages for the same next rank. Both now use one figure, and Home's summary and the Badges screen take "latest" and "next" from one function (`src/lib/domain/achievement-highlights.ts`, with tests). |
| Is the count on Home the same as on Badges? | Home shows ranks and achievements together ("19 of 47 earned"). The Badges screen shows each rank ladder and, separately, "N of 20" for achievements. The numbers agree; the grouping differs. |
| Cost of showing them on Home | The same nine narrow queries as the Badges screen, in parallel: about 17 ms here for the sample member (about 230 rows). It grows with history, a page of 1,000 rows at a time. It is read only while the member keeps the Achievements row on Home. |
| Can a member find them? | Home (the Achievements row), You (Badges), My Progress (hub and overview), Search, and the summary after a workout. On desktop the sidebar now lights My Progress alone while Badges is open (it lit You as well). |
| Wording about faith | The Faith tab of the rank board says: "Faith ranks celebrate showing up. They don't measure your faith, your holiness or your worth to God, and nothing here earns His favor." The Badges screen's description is "Faithful in the small things." No rank or achievement text speaks of salvation or God's approval. One caption needs a decision (below). |

## Known limits (not changed in this pass)

1. **Deleting history can take an award back, or move its date.** Because awards are worked out from history, a
   member who deletes the workout that completed "10 workouts" drops to nine, and the badge is locked again until the
   next workout. Editing a date can move an earned date.
2. **No moment of award.** Since nothing is stored, the app cannot say "you earned this just now" except on the
   workout summary, which compares before and after. There is no notification for an award.
3. **One Scripture reference is used twice.** Fitness rank 7 (Overcomer) and rank 9 (Conqueror) both cite Romans 8:37.

## Decisions for the owner

> **Update, Phase 2 (2 December 2026).** All three were decided by the founders and are done: awards are now
> recorded once earned (`docs/phase-2/DATABASE.md`), Romans 8:37 is on one rank only, and the Cedar caption is
> "Planted, and still growing." See `docs/phase-2/SCRIPTURE-REVIEW.md`. The text below is the Phase 1 record.

- **Store awards once earned?** A small table (member, award, date earned) would make an award permanent, allow a
  notification at the moment it is earned, and make Home's row one query. It needs a migration, a back-fill for
  existing members and a rule for history that is later deleted. Not done here: it changes what an award means, and
  the current behaviour is consistent and tested.
- **Romans 8:37 on two ranks:** keep it, or choose a different verse for one of them. This is a content decision and
  was left as it is.
- **The caption of Faith rank 9 (Cedar, 365 days of taking part):** "The righteous grow like a cedar in Lebanon."
  It is the verse's own wording (Psalm 92:12), and the disclaimer above sits on the same screen, but a rank earned by
  activity that is captioned with "the righteous" could be read as a statement about the member's standing. A
  caption about growth alone (for example "Planted, and still growing.") would avoid that. Left as it is for the
  owner and the theological review to decide.
