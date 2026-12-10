# Exercise media architecture

How an exercise's demonstration is chosen and labelled, and what has to happen when professionally filmed videos
arrive. Written for Phase 3 (December 2026).

## The short version

- Adding a filmed video later is **one new row in one table** (`exercise_media`), added from the admin screen. No
  exercise is renamed or re-keyed, and no workout history, program or instruction is touched.
- The 2D animation stays as the fallback. If a video is missing, unpublished, out of licence, or fails to play, the
  member sees the animation instead, and the written steps are always on the page.
- Every piece of media says what it is, who holds the rights, and **whether a qualified person has reviewed it**.
  Nothing in the code can mark media as reviewed. An admin has to record the reviewer's name, qualification and the
  date.
- The app does not describe the library as professionally reviewed. The record of professional reviews ships empty, and
  a test fails if member-facing text claims otherwise.

## What an exercise can show

| # | Kind | Where it lives | Status today |
|---|------|----------------|--------------|
| 1 | Media rows: filmed video, computer render, illustration, or another creator's video | Database table `exercise_media`; files in the `exercise-media` storage bucket | None in the catalog yet |
| 2 | Pre-rendered clip shipped with the app | `src/lib/exercise-demos.ts` | Shown only once the owner approves a clip; none approved |
| 3 | The 2D anatomical athlete, drawn in the browser | `src/lib/exercise-motion` | Every exercise that has an animation |
| 4 | Still pose frames | Same engine | Fallback when an animation is not ready |
| 5 | Written steps, form cues, common mistakes | `exercises` table | Every exercise, always shown |

## The rule: a fallback chain

`planDemonstration()` in `src/lib/exercise-media-model.ts` decides what a page shows. It is plain code with no database
or browser dependency, and the exercise page, the admin screen and the tests all call the same function.

1. A published, in-licence media row placed as the **main demonstration** leads the page.
2. Otherwise the approved pre-rendered clip.
3. Otherwise the 2D animation.
4. Otherwise still pose frames.
5. Otherwise the written steps alone.

Whatever leads, the next link is what the member gets if it fails. A video that will not play is replaced on the spot
by the animation with a one-line explanation (`src/components/train/demo-video.tsx`). When a video leads, the animation
is still offered beneath it under "Animated demo".

Other media (a second camera angle, a photograph) is listed under "More views".

### Which media is shown

A media row is hidden from members when any of these is true. The admin screen shows the reason beside the row.

| Reason | Meaning |
|--------|---------|
| Not published | An admin hid it, or it is a draft awaiting review |
| Retired | It has a retirement date |
| Licence ended | Today is after `license_expires_on` |
| Superseded | A newer version of the same thing is live (same type, source and camera angle with a higher version, or a row that names this one in `supersedes_id`) |

Among the rows that remain, the order is: reviewed before unreviewed; filmed, then rendered, then illustration, then
unclassified, then another creator's video; newest version first.

### Where a row goes when nobody says

A video leads and an image sits beside the animation. One exception: **another creator's video that no qualified person
has reviewed never replaces our own demonstration by default.** It is listed as an extra. An admin can still place it
as the main demonstration deliberately, and it keeps its "not yet reviewed" label.

A YouTube or Vimeo link that nobody classified is taken to be another creator's video. What an admin states is kept:
our own filmed video can be hosted on Vimeo and is labelled "Filmed video".

### What the app can play

| Media | How it is added | Plays? |
|-------|-----------------|--------|
| A video or image file | Uploaded to the app's own storage from the admin screen | Yes |
| A YouTube or Vimeo video | Linked; shown in the privacy-friendly embedded player | Yes |
| An image on another site | Linked (HTTPS) | Yes |
| A video file on another site | Not accepted | No. The app's content security rules allow video only from its own storage, so such a link could never play. The admin form refuses it and says to upload the file instead. |

The content security rules were not loosened for this.

## What a media row records (migration 106)

`supabase/migrations/20261202000106_exercise_media_metadata.sql` adds columns to the existing table. It creates no new
table and changes no existing column.

| Group | Columns |
|-------|---------|
| What it is | `source` (filmed / rendered / illustration / external), `angle` |
| Where it goes | `placement` (primary / supplement) |
| Versions | `version`, `supersedes_id`, `is_published`, `retired_at` |
| Licence | `license_url`, `rights_holder`, `license_expires_on` (the existing `license` and `attribution` stay) |
| The file | `poster_path`, `captions_path`, `duration_ms`, `width`, `height` |
| Review | `review_status`, `reviewed_by`, `reviewer_credential`, `reviewed_at` |
| Housekeeping | `updated_at` |

Every new column is optional or has a default that reproduces today's behaviour: published, version 1, not reviewed.

The database itself refuses a row marked `reviewed` that lacks the reviewer's name, qualification or date. It also
refuses values outside the lists above, a version below 1, a row that supersedes itself, and a licence link that is not
`https`.

All of these columns can be read by anyone who can read the table, because the exercise catalog is public. Nothing
private (a contract, a fee, a personal contact) belongs in them.

### Order of deployment

The code reads media with `select("*")` and treats a missing column as "not stated", so it works on a database from
before migration 106 and on one after it. Adding media with the optional details left blank writes only the columns
that existed before. Recording a review, hiding a row, or filling in the details needs the migration; without it the
admin sees a message saying so.

**This migration has been applied to the local test database only. It has not been run on production.**

Rollback: drop the trigger, the index, the ten constraints and the twenty columns the migration added. The app then
reads rows as it did before.

## Adding a professional video later

1. Admin → Exercises → open the exercise → **Upload a file** (or link a YouTube or Vimeo video).
2. Fill in the licence line and the alternative text (both required, as before) and confirm the right to use it.
3. Under **More details**, state what it is (Filmed), the camera angle, the rights holder, the licence terms link and,
   if the licence ends, the date. Leave "Where it goes" on Automatic for a video to lead the page.
4. If it should not be seen yet, press **Hide from members** after saving.
5. When a qualified person has reviewed it, open **Record a qualified review**, enter their name, qualification and the
   date of the review, tick the confirmation and save. The member page then reads "Reviewed by …, …, on …".
6. To replace a clip with a re-shoot, upload the new one with the same kind and camera angle and **version 2**. The
   older one stops showing; deleting the new one brings the old one back.

Every one of these actions is written to the admin audit log with the admin's id.

## Labels members see

| Situation | Label |
|-----------|-------|
| Built-in animation, no professional review recorded | "Checked by our own engineering review. Not yet reviewed by a qualified coach." |
| Media with a complete review | "Reviewed by *name*, *qualification*, on *date*." |
| Media under review | "Review in progress. Not yet reviewed by a qualified coach." |
| Any other media | "Not yet reviewed by a qualified coach." |
| YouTube search link | Shown in its own block headed "Outside the app · not reviewed" |

Each piece of media also shows what it is ("Filmed video", "Computer-rendered video", "Video from another creator"),
its camera angle and version when stated, and its licence line.

## Professional review of the built-in demonstrations

`src/data/exercise-professional-reviews.json` records, per exercise, a qualified reviewer's sign-off of the animation,
the written technique and the muscle lists: name, qualification, date, and what they reviewed. **It ships empty.** A
person fills it in; code never does.

`libraryReviewStatus()` reports how many exercises have a complete review. The library may be described as
professionally reviewed only when it reports every exercise complete. Today it reports 0 of 217.

## What does not change when videos arrive

- `exercises.id` and `exercises.slug`. Workout history, personal records, programs and substitutions all refer to these.
- The written steps, form cues and common mistakes.
- The 2D animation data, which remains the fallback.
- The database structure. Migration 106 is the only schema change needed, and it is already written.

## Tests

| File | What it proves |
|------|----------------|
| `tests/unit/exercise-media-model.test.ts` | Old and new rows read correctly; review rules; hidden reasons; ordering; the fallback chain; the review record is empty; no member-facing claim of professional validation; the migration only adds |
| `tests/unit/admin-exercise-media.test.ts` | Blank details write only the old columns; new media is never marked reviewed; a review needs name, qualification, a date not in the future and a confirmation; non-admins are refused; audit entries are written |
| `tests/integration/exercise-media-metadata.test.ts` | Against the real local database: defaults, the "reviewed needs who and when" rule, allowed values, public read, members cannot write, versions, licence expiry, unpublished rows |
| `tests/unit/exercise-demo-states.test.tsx` | Loading, failed load and retry, cannot-draw and reduced-motion states of the built-in player; a video that fails (including one that failed before the page was listening) gives way to the animation |
| `e2e/demo-interface.spec.ts` | In a real browser against the local database: the labels, an unreviewed outside video staying an extra, a missing video file giving way to the animation, and an admin adding media and recording a review through the admin screen |

An upgrade check was also run by hand on the local database, inside a transaction that was rolled back: the migration
was undone, 50 rows were inserted the old way, and the migration was applied twice. The 50 rows were unchanged (same
fingerprint before and after), all received the defaults, and the second run made no changes and raised no error.

## Not done here

- No filmed video exists yet. The video path was tested with a missing file (to prove the fallback) and with links,
  not with real footage playing. The first real upload should be watched on an iPhone before more are added.
- Captions and poster images have columns and are read by the player, but the admin screen does not yet upload them.
  They can be set once real videos exist and their format is known.
- Licence expiry hides media on the day after the date. Nothing warns an admin beforehand.
