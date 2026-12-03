# Phase 3 acceptance report

**Realistic 2D exercise demonstrations: a redrawn anatomical athlete, an audit of all 217 exercises, a muscle
review, the demonstration player, room for filmed video later, and measured performance.**
3 December 2026. Added the same day: section 16, the Cable Chest Fly redrawn after the owner's review; section 17,
the preview branch moved to Phase 3, the secret scan resolved, and weekly muscle volume decided.

## 1. Outcome

Phase 3 is complete on the development branch. The private preview was built from that branch and checked, here
and on GitHub. **With your approval of 3 December, the branch your existing codespace follows was moved forward to
it, and GitHub's checks passed on it (section 17).** Nothing was merged into `main`, nothing was deployed, no production database was touched,
and nothing was spent. Advanced Fitness AI, membership pricing and payments were not touched.

What the directive asked to be reported:

| Asked for | Answer | Where |
|---|---|---|
| Exercises audited | **217 of 217**, one by one | Section 3 |
| Animations improved | **217** redrawn with the new athlete. Within those, the movement or the scene was corrected in **12**; **18** now say under the animation what the drawing cannot show; and **15** were re-framed on the exercise page so that the rack, cable tower or mat beside the athlete is shown whole | Sections 3 and 5 |
| Missing or unresolved demonstrations | **None missing**: every exercise has its own animation, none borrows a generic pattern, and none needed the written-steps fallback. **None unresolved.** 18 carry a stated limit | Section 3 |
| Muscle classification corrections | **65 lists in 45 exercises** | Section 4 |
| Animation architecture | Described | Section 6 |
| Performance measurements | Measured, with what was not measured | Section 7 |
| Test results | Every check that was run, with its commit | Section 9 |
| Before-and-after examples | Nine sheets and seven pairs of recordings | Section 5 |
| Updated preview | Built and checked on the development branch, where the chip reads **Phase 3**. The preview branch itself waits for your go-ahead | Section 15 |
| Final commit hashes | Listed | Section 14 |
| Exercises reviewed by a qualified exercise professional | **0 of 217** | Below |

Eight things to know before reading on:

1. **No exercise professional has reviewed any of this.** The audit and the muscle review were done by engineering,
   with AI assistance, by looking at every exercise and by measuring the drawing. Where this report says an
   animation is "accurate", it means that review found nothing wrong. It does not mean a coach approved it. The app
   says so under every demonstration ("Checked by our own engineering review. Not yet reviewed by a qualified
   coach."), the record of professional reviews ships empty, and a test fails if wording shown to members claims the
   library is professionally validated. A qualified review is required before the library, or any part of it, is
   described as professionally reviewed. It is item 11 in `docs/MASTER-ENGINEERING-ROADMAP.md`.
2. **The new athlete costs more to draw than the old one.** After two speed-ups that change no pixel, a typical
   frame costs 19% more than in Phase 2 at full sharpness and 45% more at reduced sharpness. On the test machine the
   player still ran at 53.7 to 60.0 frames per second. **No phone was measured and battery use was not measured**
   (section 7).
3. **A safeguard was found to be faulty, and was corrected.** The rule that lowers sharpness on a slow device could
   be tripped by one brief pause. In ordinary play it gave up sharpness in 1 of 8 timings, on an exercise that
   otherwise held 59 frames per second. It now needs half a second of slow frames in a row (section 7).
4. **The audit found defects in twelve animations, and they were corrected.** Among them: the box squat folded
   almost flat; the turns of the three-cone drill were hidden by a fade; the knees dipped to the floor in the
   burpee and the sprawl; the lower foot of the side plank hovered above the floor (section 3).
5. **Equipment beside the athlete was being cut off at the side of the picture. It was found in the last check
   of this phase, not in the audit, and was corrected.** The audit measured whether the athlete left the picture;
   it did not measure the rack or the cable tower standing beside them. On the exercise page 15 exercises showed
   part of a tower, a rack's foot or a mat; in full screen on a phone held upright the back squat's rack was cut
   to a stub. The picture now widens just enough to hold such a piece whole, which draws the athlete a little
   smaller in those pictures (section 3, "Framing").
6. **The heart and lungs were listed as a muscle on 12 exercises.** They are now shown as a training focus, on
   their own line, and never as a muscle (section 4).
7. **Weekly muscle volume: decided by you on 3 December.** It now counts strength and core sets only; cardio,
   conditioning, plyometric and mobility sets are no longer counted as sets for a muscle (section 17).
8. **GitHub's checks failed the first time they were run on this phase. None of the failures was in Phase 3's
   work.** Two were tests whose result depended on the hour they ran at, 04:23 UTC: an awards test written in
   Phase 2, and the preview's tour in Safari's engine. Both were reproduced, corrected in the tests and run again.
   The third was the secret scan, on two made-up values in a test file written on 1 December. With your approval it
   was resolved on 3 December and now passes (section 17).

## 2. What was done, by section of the directive

| Section | Asked | Done | Record |
|---|---|---|---|
| 1 | Verify the branch holds Phase 2; checkpoint; preserve IDs, history, programs | The branch held all of Phase 2 at `140ac580`; that commit is the checkpoint. All 217 exercise IDs are unchanged, in the same order; no name, category, equipment, instruction or cue changed. Only muscle lists did (section 11) | Section 11 |
| 2 | Audit every exercise; an inventory; assume nothing about variations | All 217 drawn at six moments of the movement and looked at one by one; doubtful ones drawn larger at up to twelve. Seventeen exercises that move identically to another say so under the animation | `docs/animation/PHASE3_EXERCISE_INVENTORY.md` |
| 3 | Realistic anatomy; nothing unlicensed or copied | The athlete was redrawn as an anatomical illustration, drawn by the app's own code. There are no image files, and nothing was taken from anyone's artwork | Section 6 |
| 4 | Sound biomechanics | The seven reference lifts are held to a coach's checkpoints by tests (bar placement and path, depth, heels, spine shape, lockout); the audit's twelve corrections | Sections 3 and 9 |
| 5 | Nothing clipped | Measured on every frame of every exercise: no part of the athlete leaves the picture, and nothing is below the floor line. Fixed equipment beside the athlete was found cut at the side of some pictures and is now shown whole; a test holds this for every exercise in eight picture shapes. What may still leave a picture is listed | The inventory's summary; section 3, "Framing" |
| 6 | Gold for primary muscles, steel blue for secondary; no body system labelled a muscle; no activation percentages | Done. No percentage is claimed anywhere, and a test keeps it so | Section 4 |
| 7 | The demonstration interface | Play and pause, restart, two speeds, a position bar that can be dragged, full screen, camera views; loading, failed and cannot-draw states; Reduce Motion; touch and keyboard; reviewed media told apart from outside links | Section 6 |
| 8 | Room for professional video with no rebuilding later | One database change, written and tested locally, adds optional details to an existing table. No exercise is re-keyed | `docs/animation/EXERCISE_MEDIA_ARCHITECTURE.md` |
| 9 | Performance, measured | Measured before and after; four changes made because of the measurements | `docs/animation/PERFORMANCE.md` |
| 10 | Verify; document what cannot be shown; honest fallback; all test kinds; qualified review before any claim | Sections 3, 9 and 10. The fallback order ends in the written steps, which are on the page in every state | Sections 3, 9, 10 |
| 11 | This report | | |
| 12 | Seven representative demonstrations | All seven, with before-and-after sheets and recordings | Section 5 |

## 3. The audit

**Method.** Every exercise was drawn at six evenly spaced moments of its movement on contact sheets and looked at.
Any that raised a doubt was drawn again, larger, at up to twelve moments. Separately, a script measured the frames
the player actually draws: joint speed between frames, floor contact, whether any part of the body leaves the
picture, and which exercises move identically to another. The findings are in
`docs/animation/PHASE3_EXERCISE_INVENTORY.md`, one row per exercise with its verdict and what was found, and in a
data file beside it. The inventory can be rebuilt from the code at any time; rebuilt from the final code for this
report, it came out identical to the committed file.

**Result.**

| Verdict | Exercises | Meaning |
|---|---|---|
| Accurate | 187 | The review found nothing wrong |
| Accurate, with a stated limit | 18 | Nothing wrong, but the drawing cannot show something that matters. The limit is written under the animation |
| Corrected in Phase 3 | 12 | A defect was found and fixed |
| Written steps instead of an animation | 0 | |
| Unresolved | 0 | |
| **Reviewed by a qualified coach** | **0** | |

All 217 have their own movement; none is mapped by name to a generic pattern.

**The twelve corrections.**

| Exercise | What was wrong | Now |
|---|---|---|
| 5-10-5 Pro Agility Shuttle | A small figure shuffling among markers | A large athlete followed by the camera, three floor lines with cones, a plant and a hand touch at each outer line, and a plan from above showing the distances, the route and both touches |
| Three-Cone (L) Drill | A small figure among three cones that looked as if they stood in one line, with the turns hidden by a fade | Followed by the camera, turns in full view, and a plan from above showing the L, both 5-yard legs and both touches |
| T-Drill | The T could not be read from the front view alone | A plan from above shows the T, the distances, the route and the three touches |
| Lateral Shuffle | Nothing marked the distance | A cone at each end of the travel |
| Barbell Box Squat | The torso folded almost flat | Sits back to the box with the chest up; the bar stays over the foot |
| Neck Isometrics (4-Way) | Both hands were on the head at once and the near forearm crossed the face | One hand at a time with the face clear, and a front view for the two side presses |
| Medicine Ball Scoop Toss, Medicine Ball Rotational Throw, Medicine Ball Shot Put Throw | The chest stayed square to the camera through the throw | The chest turns away on the load and through on the release |
| Burpee, Sprawl | The knees dipped to the floor on the kick-back and the jump-in | The knees pass clear of the floor; the burpee's jump lands on the balls of the feet |
| Side Plank | The lower foot hovered a few centimetres above the floor | Its outer edge rests on the floor |

**The eighteen stated limits.** These are drawn correctly as far as the review could tell, but a flat picture from
one side cannot show something that matters for them: a grip's direction, a hand width or a rack position hidden by
the side view, a press toward the camera, or a position that deserves a coach's look. They are: Barbell Front
Squat, Conventional Deadlift, Sumo Deadlift, Parallel Bar Dip, Pull-Up, Chin-Up, Wide-Grip Pull-Up, Wide-Grip Lat
Pulldown, Pallof Press, Thoracic Open Book, Cable Chest Fly, Close-Grip Push-Up, Reverse-Grip Barbell Row,
Reverse-Grip Inverted Row, EZ-Bar Curl, Zottman Curl, Reverse-Grip Barbell Curl and Cable Rope Hammer Curl. The
sentence under each animation says what the drawing cannot show.

**Variations.** Seventeen exercises, in eight groups, move identically to another exercise (for example a grip
variation of a row). Each says so under its animation, and a test fails if two exercises move identically and
neither says why.

**Framing: equipment beside the athlete.** A picture is fitted to the athlete and the equipment they move. Fixed
equipment beside them (a rack, a cable tower, a pull-up frame, a wall, a mat seen from above) is left out of that
fit on purpose: a tower is taller than the athlete, and fitting to it would only make the athlete small. Most
pictures are wide enough to hold that equipment anyway. Some were not, and the audit did not catch it, because its
measurements were of the athlete. It was noticed in the last check of this phase, in full screen on a phone held
upright, where the back squat's rack was cut down to the stub of its foot. Every picture shape the app uses was
then measured for every exercise, and the exercise page itself turned out to cut such a piece in 15 exercises.

The rule now: where a picture would show a fixed piece only in part at its side, the picture widens just far
enough to hold the whole piece. A piece that lies wholly outside the picture stays outside, with its cable or band
leading out to it. A picture that already held its equipment is not changed at all. The athlete is never cropped
and never drawn larger.

| Picture | Camera views re-framed, of the 44 that have such equipment (223 views in all) | The athlete, against the earlier size |
|---|---|---|
| The exercise page on a phone | 15 | 73% to 97% |
| Full screen, phone held upright | 19 | 69% to 98% |
| The 4:3 pop-up | 8 | 92% to almost 100% |
| Phone held sideways | 0 | Unchanged |

On the exercise page the two large changes are Cable Chest Fly (the athlete at 73% of the earlier size, with both
towers now whole) and Kneeling Cable Crunch (79%). Standing Cable Row is at 89%, and the other twelve are at 90% or
more: seven bench presses with their rack, four more cable exercises and Thoracic Open Book with its mat. In full
screen on an upright phone the largest are Barbell Back Squat (69%, the whole rack) and Cable Chest Fly (70%).
Whether a whole tower is worth a smaller athlete is a judgement call; it is listed in section 8.

What may still leave a picture, on purpose: the top of tall equipment (a rack's uprights, a tower, a wall); a
cable, band or rope leading to an anchor outside the picture; a mat floor; the floor markings of a running drill,
which pass under a camera that follows the athlete; and any piece that lies wholly outside. A test holds the rule
for every exercise and view in eight picture shapes, from a list thumbnail to a phone held sideways
(`tests/unit/exercise-stage-framing.test.ts`). With the rule switched off, three of its tests fail.

**What the audit cannot say.** The measurements are facts about the drawing: a foot is on the floor line, the bar
stays over the middle of the foot, no joint jumps between frames. They cannot say whether a movement is good
technique for a given person. That judgement belongs to a qualified coach.

**The seven reference demonstrations.**

| Exercise | Verdict | Held to |
|---|---|---|
| Barbell Back Squat | Accurate; movement unchanged | Bar on the upper back just behind the shoulder; bar within 3 cm of mid-foot on a near-vertical path; hip below the top of the knee at the bottom; heels down; spine shape constant |
| Barbell Bench Press | Accurate; movement unchanged. Re-framed so that the rack's base is whole (the athlete at 96% of the earlier size on the exercise page) | Lockout over the shoulder; bar to the lower chest, not over the neck; forearms near vertical at the bottom; hips on the bench and feet flat throughout |
| Conventional Deadlift | Accurate, with a stated limit | Plates on the floor; bar over mid-foot by the shins; shoulders just ahead of the bar; near-vertical path; lockout tall without leaning back. Limit: the figure's proportions put the starting torso on the flatter side of normal |
| Dumbbell Biceps Curl | Accurate; movement unchanged | Upper arms by the sides; no body swing; lowering no faster than lifting. Side and front views |
| Lat Pulldown | Accurate; movement unchanged | Thighs under the pad; slight lean back; bar down in front of the face to the upper chest |
| Medicine Ball Scoop Toss | Corrected | The chest now turns through the throw |
| 5-10-5 Pro Agility Shuttle | Corrected | Rebuilt, as in the table above |

## 4. Muscle classification

The primary and secondary lists of all 217 exercises were read. **65 lists changed, in 45 exercises.** Every change,
its source and how far the source was checked are in `docs/animation/PHASE3_MUSCLE_REVIEW.md`.

| | Before | Now |
|---|---|---|
| Exercises listing a body system as a muscle ("cardiovascular system", "heart and lungs") | 12 | 0 |
| Exercises listing a joint, a region or a catch-all as a muscle ("hips", "spine", "full body") | 15 | 0 |
| Exercises corrected against a published source | | 4 |
| Exercises with a label respelled only, so that each muscle has one name | | 14 |
| Activation percentages claimed anywhere in the catalog or the app | 0 | 0, and a test keeps it so |

- **Colours.** Primary muscles are gold and secondary muscles steel blue, on the athlete and in the key beside it.
- **Cardiovascular work** is shown as a **Training focus** on its own line. It is never in a muscle list.
- **A stretch is worded as a stretch**: the key says which muscles are lengthened, not that they are "worked".
- An older database that still holds a retired label is handled: the key filters it out.

**What is not verified.** Some lists have no confirmed source: cycling, battle ropes, shadowboxing, heavy bag,
burpee, step-back burpee, sprawl, hip escape, posing practice and six stretches. The source for brisk walking was
recalled, not re-read, and rowing rests on a coaching source only. "Core" is still used in 92 lists and is the vaguest label left. The review
document lists what a qualified reviewer should check first.

## 5. Before and after

Each sheet shows the same exercise at the same moments of the repetition, drawn by the app's own code: the Phase 2
checkpoint above, the final Phase 3 code below. The seven reference exercises were drawn again from the final code
after the framing correction: six came out identical, frame for frame, to the sheets already made, and the bench
press, which the correction re-frames, was replaced.

| File in `docs/phase-3/images/` | Shows |
|---|---|
| `phase3-reference-before-after.jpg` | All seven reference exercises, one pair each |
| `compare-back-squat.jpg` | Barbell back squat, four moments |
| `compare-bench-press.jpg` | Barbell bench press |
| `compare-conventional-deadlift.jpg` | Conventional deadlift |
| `compare-dumbbell-curl.jpg` | Dumbbell biceps curl |
| `compare-lat-pulldown.jpg` | Lat pulldown |
| `compare-medicine-ball-scoop-toss.jpg` | Medicine ball scoop toss |
| `compare-pro-agility-shuttle.jpg` | 5-10-5 pro agility shuttle |
| `framing-before-after.jpg` | The framing correction: three pictures as they were at the start of the last check, and as they are now |
| `interface-phone.jpg` | The player on a phone: playing, full screen, Reduce Motion, and a demonstration that failed to load |
| `interface-media-and-desktop.jpg` | Media labels, an outside link marked as not reviewed, the admin review screen, and the player at tablet and laptop width |

Seven pairs of recordings (before and after, at normal speed) were also made. Video files are not kept in the
repository; they are in the hand-over message.

![All seven reference exercises, before and after](images/phase3-reference-before-after.jpg)

![Barbell back squat, before and after](images/compare-back-squat.jpg)

![Barbell bench press, before and after](images/compare-bench-press.jpg)

![Conventional deadlift, before and after](images/compare-conventional-deadlift.jpg)

![Dumbbell biceps curl, before and after](images/compare-dumbbell-curl.jpg)

![Lat pulldown, before and after](images/compare-lat-pulldown.jpg)

![Medicine ball scoop toss, before and after](images/compare-medicine-ball-scoop-toss.jpg)

![5-10-5 pro agility shuttle, before and after](images/compare-pro-agility-shuttle.jpg)

![The framing correction, before and after](images/framing-before-after.jpg)

![The player on a phone](images/interface-phone.jpg)

![Media labels, the admin review screen, and wider screens](images/interface-media-and-desktop.jpg)

## 6. Animation architecture

**How a demonstration is made.** Nothing is a picture file or a video. Each exercise is a short description of a
movement: the athlete's joint angles at a few key moments, the equipment, the camera view, and a sentence saying
what is shown. The engine (`src/lib/exercise-motion`) works out the pose for any moment in between, and paints it
onto a canvas. All 217 movements and the engine are one file of 232 KB (74 KB compressed), fetched only when a page
needs a demonstration.

**The athlete.** In Phase 3 the painter was replaced (`src/lib/exercise-motion/anatomy`). The body is built from
width profiles along each bone, limbs are shaded bone by bone, and each muscle is drawn on the body's own surface, so
it stays inside the outline and moves with the body in every pose. There is no blur and no gloss. Because the
skeleton underneath did not change, every exercise kept its movement and its ID when the look changed.

**Added to the engine for this phase.** A camera that can follow the athlete; turns drawn as a turn of the body
instead of a fade; a plan of a running drill seen from above; scenery that does not fade with the figure; rotation
of the chest in the front view; and a picture that widens just enough to hold a rack, a cable tower or a mat whole
(section 3, "Framing").

**The player** (`src/lib/exercise-motion/mount.ts` and `src/components/train/exercise-demo.tsx`).

- Controls: play and pause, replay from the start, normal and half speed, a position bar, full screen, and a switch
  between camera views where an exercise has two (6 exercises). Tapping the picture plays or pauses; dragging
  sideways, or the arrow keys, moves through the movement. Faster-than-real playback was left out on purpose.
- States: "Loading the demonstration…" (only if loading takes longer than about a third of a second); "The
  demonstration could not be loaded" with **Try again**; and a message where a device cannot draw at all. The
  written steps stay on the page in every state.
- Reduce Motion: the player starts paused on a still frame and says why. It plays when asked.
- It fits from a 320-pixel phone to a laptop window, and every control stays reachable at each size (tested).

**What an exercise page shows, in order.** One function decides: published, in-licence media from the database;
then an approved rendered clip; then the 2D animation; then still pose frames; then the written steps. A video that
cannot play gives way to the animation on the spot.

**Room for professional video** (`docs/animation/EXERCISE_MEDIA_ARCHITECTURE.md`). One database change (migration
106) adds optional details to the existing media table: what the media is, camera angle, version, whether it is
published, licence terms and expiry, the rights holder, captions, and a review record. No table is created, no
existing column changes and no exercise is re-keyed, so adding filmed video later needs no rebuilding. Media can be
marked reviewed only with the reviewer's name, qualification and date; the database refuses anything less, and so
does the admin screen. The app runs on a database from before the change and on one after it.
**The change has been applied to the local test database only.**

**Labels members see.** Under the built-in animation: "Checked by our own engineering review. Not yet reviewed by a
qualified coach." Media added by an admin says what it is, who reviewed it or that nobody qualified has, and its
licence. Links to YouTube searches sit in their own block headed "Outside the app · not reviewed".

## 7. Performance

Everything here was measured; nothing is an estimate. The full report, the method and the data are in
`docs/animation/PERFORMANCE.md`.

**The machine.** A cloud Linux container running Chromium with no graphics chip. These numbers compare one version
of the code with another on that machine. They are not a phone's frame rate.

| Measured | Phase 2 | Phase 3 as first built | Phase 3 now |
|---|---|---|---|
| Time to draw one frame at full sharpness, typical exercise | 10.87 ms | 18.32 ms | 12.96 ms (+19% on Phase 2) |
| The same at reduced sharpness | 6.23 ms | 11.56 ms | 9.03 ms (+45%) |
| Exercises averaging more than a 60-per-second frame allows (16.7 ms), full sharpness | 0 | 166 | 24 |
| The same at reduced sharpness | 0 | 3 | 0 |
| Slowest exercise, full sharpness | 15.53 ms | 30.81 ms | 23.92 ms |

| Measured in the app (production build, phone-sized screen) | Result |
|---|---|
| Frames per second while playing, 3 runs of 4 exercises | 53.7 to 60.0 |
| Time until the player is ready | 0.3 to 0.5 s |
| Kept full sharpness in ordinary play | 12 of 12 timings |
| Stepped down to reduced sharpness with the processor slowed to a quarter | 12 of 12 (18.7 to 29.1 frames per second) |
| Drawing calls in two seconds: playing / scrolled off screen / app in the background / paused | 39,627 / 0 / 0 / 0 |
| Script memory after 43 s of playing, against after 12 s | Within 0.03 MB in every case |
| Script memory after 72 different exercises, then 72 visits back and forward | 7.98 MB, against 6.41 MB at the start |
| Pictures held by the exercise list after scrolling through all of it | 3.1 MB, down from 18.0 MB |
| Engine size, Phase 2 to Phase 3 | +5% (+6% compressed). Not downloaded on Home |

**What was changed because of the measurements.**

1. The stage behind the athlete is painted once while a demonstration plays and copied into each frame, then given
   back when playback stops.
2. One clipping step for each body part instead of one for each muscle region.
   Both were checked pixel by pixel in a real browser against the look already committed: 217 exercises, 20,832
   frames, none different.
3. List thumbnails are drawn when their row is on screen and released when more than two screens away. Spreading
   their drawing over later frames was also built, measured worse, and removed.
4. The rule that lowers sharpness on a slow device now needs half a second of slow frames in a row and counts one
   pause as a tenth of a second at most.

**After the framing correction.** The tables above were measured before the framing correction (item 5 in
section 1). The final code was then measured again, one after the other with the commit before it:

| Measured in one sitting, full sharpness | Before the correction | With it |
|---|---|---|
| Time to draw one frame, typical exercise | 12.39 ms | 12.42 ms |
| The 16 exercises re-framed at this picture size, average | 13.58 ms | 13.09 ms |
| The other 201, average | 12.35 ms | 12.51 ms |
| Exercises averaging more than 16.7 ms | 9 | 11 |
| A list thumbnail, first drawing | 3.8 ms | 4.0 ms |

A typical frame costs the same. The re-framed pictures cost about 4% less, because the athlete is drawn smaller. A
thumbnail's first drawing costs about 0.2 ms more, because each picture now looks once through its movement for
equipment beside the athlete. At reduced sharpness a typical frame is 8.66 ms both before and with it. The
measurements made in the app (the second table) were not repeated after the correction.

**How far these numbers can be trusted.** The "before" column is the same code as "Phase 3 now" in the first table,
measured some hours later on the same machine: 12.39 ms against 12.96 ms for a typical frame, and 9 exercises over
16.7 ms against 24. So a few per cent between two sittings means nothing, and the count of exercises over the line
is somewhere between 9 and 24 on this machine, not a fixed number. Every comparison in this report was made inside
one sitting, the two versions one after the other, and holds only inside its own table.

**Not measured.** No iPhone and no Android phone. Battery use. Timing in Safari's engine. The browser's own memory
beyond script memory and canvas pixels. The remaining extra cost is the anatomy itself: reducing it further would
change the picture, so it is reported here and not hidden.

## 8. Decisions engineering made that are yours to overrule

1. **Weekly muscle volume. Decided by you on 3 December** (section 17): strength sets only. Two readings in carrying
   it out are engineering's and yours to overrule: **core** exercises count (loaded ab work is resistance training),
   and **plyometric** exercises (jumps, throws) do not.
2. **The athlete is still the one male figure** of the owner's earlier reference, drawn without a shirt so that the
   worked muscles can be seen. No second athlete was drawn.
3. **The look**: an anatomical illustration with flat shading. No gloss, blur or photographic texture, following the
   earlier review that found the glossy look unnatural.
4. **Two playback speeds**, normal and half. Nothing faster.
5. **The wording under each demonstration**, which says plainly that no qualified coach has reviewed it.
6. **A stated limit instead of a new drawing** for the eighteen exercises in section 3. A second camera view would
   show some of them better; that is drawing work for a later phase.
7. **"Training focus"** as the name of the line that carries a cardiovascular aim.
8. **"Core" was kept** as a muscle label in 92 lists.
9. **Sharpness.** The player draws at the screen's own sharpness, up to three device pixels for each point, and
   steps down once, to two, only after half a second in a row below about 48 frames per second.
10. **A link to a video file on another site is refused** in the admin screen, because the app's security rules
    would never let it play. The rules were not loosened.
11. **A whole rack or cable tower at the cost of a slightly smaller athlete.** Where a picture cut such a piece, it
    now widens to hold it (section 3, "Framing"). On the exercise page that draws the athlete at 73% of the earlier
    size in Cable Chest Fly and 79% in Kneeling Cable Crunch, and at 89% or more in the other thirteen. The
    alternative is the earlier picture: a larger athlete beside half a tower.

## 9. Test results

Everything in these tables was run, on the commit named. What was not run is in section 12.

### In the development environment

The last commit of the phase's own work that changes the app is `253c99a8` (one correction made after your review
changes it again, with its own checks: section 16). `83f0d462` follows it and changes tests only ("On GitHub",
below, says why); the app's own files are identical in the two. Every row below ran on `83f0d462`, one check at a
time with nothing else running, unless the row names another commit. The same checks had passed on `253c99a8`
about an hour and a half earlier.

| Check | Commit | Result |
|---|---|---|
| Type check | `83f0d462` | No errors |
| Lint | `83f0d462` | No errors, no warnings |
| Unit tests | `83f0d462` | 363 files, 5,704 tests passed, 1 skipped |
| Integration tests, against a test database rebuilt from nothing | `83f0d462` | 109 files passed, 1 skipped; 762 tests passed, 1 skipped |
| Database verification script | `83f0d462` | 16 of 16 checks ok |
| Production build, and the check that every screen's parts are in it | `83f0d462` | Built; 129 screens read, 168 browser components, every one in its screen's list |
| Browser tests against that production build (Chromium at phone size) | `83f0d462` | 178 passed, 121 skipped, none failed |
| The demonstration's own browser tests, run again by themselves (four files) | `83f0d462` | 10 of 10 passed |
| Visual regression: every drawing instruction of every exercise against the stored record | `83f0d462` | 217 of 217 exercises drawn as recorded |
| Framing: no fixed equipment cut by the side of a picture, every exercise and view in eight picture shapes | `83f0d462` | 8 of 8 tests passed |
| Visual regression in a real browser: every exercise's main view drawn at 48 moments, at full and at reduced sharpness, and compared pixel by pixel with the look before the speed-ups and the framing correction | `253c99a8` against `1d90223d` | 217 exercises, 20,832 frames. The 16 exercises that the framing correction re-frames at this picture size differ, as intended. The other 201 are identical in every frame. Not repeated on `83f0d462`, which changes no drawing code |
| Exercise inventory rebuilt from the final code | `83f0d462` | Identical to the committed inventory; nothing outside the picture, nothing below the floor, no body system labelled a muscle |
| Preview started on the final code the way a codespace starts it, then restarted | `83f0d462` | Database rebuilt, sample member loaded, app built and checked: ready in 2 min 33 s. The restart took 4 s and kept the same build |
| Preview tour: every screen, the main journeys, and the version indicator naming the phase, branch and commit (Chromium at phone size) | `83f0d462` | 11 of 11 passed |
| The demo's own suite in the preview (Chromium, phone and laptop size) | `83f0d462` | 40 passed, 2 skipped |
| Accessibility in the preview (section 10) | `83f0d462` | 6 of 6 passed, no violations |

**Skipped tests.** In the unit suite, one: a check of the Home background photograph files, which waits for the
final photographs. In the integration suite, one: it calls the live Open Food Facts service and is opt-in. In the
browser suite, 121: the opt-in sets (the demo's own suite, the tap-every-control sweep, the device matrix, live AI,
the performance measurement, and tests that need the private preview). The demo's own suite and the preview's tests
are in the rows above; the two skipped there are one test of the app outside the preview, at each size.

### On GitHub

GitHub's checks start by themselves when the preview branch moves. That branch was not moved (section 15), so the
three checks were started by hand on the development branch. On a public repository they cost nothing.

**First run, on `253c99a8`, started at 04:23 UTC: three failures. None was in the work of this phase.**

| Check | Result on `253c99a8` | Cause |
|---|---|---|
| CI: type check, lint, unit tests, production build | Passed | |
| CI: integration tests | 6 of 763 failed, all six in the awards test written in Phase 2 | The hour it ran at (below) |
| CI: secret scan, every commit of every branch | 2 findings | Two made-up values in a test file written on 1 December, before Phase 2 (below) |
| Preview check | The tour passed in Chromium (11 of 11) and failed in Safari's engine. The steps after it did not run | The hour it ran at (below) |
| Preview in the codespace container | The container was built and the app started by itself. The tour passed in Chromium (11 of 11) and failed in Safari's engine. The steps after it did not run | The same |

**The awards test.** It dated its sample workouts "now, some days ago". Run between 04:00 and 07:00 UTC, every one
of them started in the early morning, which also earns the Early Bird award, and six exact lists of awards did not
match. The awards themselves were right; the test's expectation depended on the clock. It was reproduced here at
04:42 UTC (the same six failed). The workouts now start at noon, and the test passed 10 of 10 at the same hour.

**The tour in Safari's engine.** The test browser ran on the machine's clock, UTC, as a sample member who is saved
in New York. From midnight to 05:00 UTC the browser's date is a day ahead of the member's. Home is built to notice
that and refresh itself once, so the member sees the new day. The tour opens Home and at once opens another screen.
In Safari's engine that cancels the refresh while it is on its way, and the framework answers a refresh that failed
by loading Home again, which interrupts the screen being opened. Phase 2's last runs passed because they ran at
other hours; a run on 2 December shows the same message once, in a test that began two seconds before 05:00 UTC,
and not when that test was tried again a minute later. Safari's engine cannot be run in the development
environment, so this was read from GitHub's logs and then shown by experiment in Chromium at 04:43 UTC: with the
browser in New York, Home made no refresh; with it in UTC, one; and when that refresh was made to fail, Home was
loaded again.

**What was changed: tests only, in `83f0d462`.** The awards test, as above. The four test files that use the preview
as the sample member now give the browser that member's time zone, as the member's own phone has, and a new unit
test keeps the two in step. The app's own files are identical in `253c99a8` and `83f0d462`.

**Second run, on `83f0d462`, started at 04:53 UTC.**

| Check | Result on `83f0d462` |
|---|---|
| CI: type check, lint, unit tests, production build | Passed. 363 files, 5,704 tests passed, 1 skipped |
| CI: integration tests | Passed. 109 files passed, 1 skipped; 762 tests passed, 1 skipped |
| CI: secret scan | **Still fails**, on the same 2 findings in 986 commits. The check of the production dependencies that follows it in the same job therefore did not run on GitHub; run here, it found no advisories |
| Preview check: the tour in Chromium and in Safari's engine at iPhone size | 22 of 22 passed, 115 screens in each browser, none tried twice. It ran from 04:57 to 05:00 UTC, inside the hour in which it had failed |
| Preview check: accessibility at phone and laptop size | 6 of 6 passed |
| Preview check: recovery drill (the app and the test database are stopped; the preview brings them back by itself) | Back after about 70 seconds |
| Preview check: the demo's own suite in Chromium and in Safari's engine | 40 passed, 2 skipped |
| Codespace container: built from nothing, the app starts by itself, the build passes its check | Passed |
| Codespace container: the tour at phone size in Chromium and in Safari's engine | 22 of 22 passed |
| Codespace container: the tour at laptop size | 11 of 11 passed |
| Codespace container: pictures of every main area, phone and laptop, Pro and Free | 2 of 2 passed |
| Codespace container: killed and started again, the sample member's data is still there | 4 of 4 passed |
| Codespace container: a codespace that is behind takes the latest version and leaves edited files alone | Passed |

**The secret scan needed your decision; it was resolved on 3 December (section 17).** Both findings are in `tests/unit/preview-front-door.test.ts`, a test that
checks the preview's waiting page never shows a key when a start fails. To check that, it feeds the page two
made-up values shaped like keys: a token whose signature is the words "signature-signature", and a placeholder
that ends in "abcdef123456". Neither opens anything. The scan reads every commit ever
made, so rewording the test would not clear it; only an entry in the scan's allowlist does, limited to those two
values in that one file. On 20 November you approved four such entries one by one, so this one was not added
without you. Say "allow the two test values" and it will be added and the scan run again. Until then that one job
is red. CI does not start by itself on the development or the preview branch, which is why this went unseen since
1 December.

The runs: first [Preview check](https://github.com/Joshfit77/Testing-testing-testing/actions/runs/47034857635), [codespace container](https://github.com/Joshfit77/Testing-testing-testing/actions/runs/47034861056), [CI](https://github.com/Joshfit77/Testing-testing-testing/actions/runs/47034908795);
second [Preview check](https://github.com/Joshfit77/Testing-testing-testing/actions/runs/47038497964), [codespace container](https://github.com/Joshfit77/Testing-testing-testing/actions/runs/47038501238), [CI](https://github.com/Joshfit77/Testing-testing-testing/actions/runs/47038504425).

### What the new tests cover

| Area | Tests |
|---|---|
| The reference lifts, against a coach's checkpoints | `tests/unit/exercise-reference-lifts.test.ts` |
| Corrected drills, and that the uncorrected ones did not move | `tests/unit/exercise-agility-drills.test.ts`, `tests/unit/exercise-drills.test.ts` |
| Stated limits: two exercises that move identically must say why | `tests/unit/exercise-drawing-limits.test.ts` |
| Muscles: only muscles listed, colours, training focus, no percentages | `tests/unit/exercise-muscles.test.tsx` |
| Player states: loading, failed, cannot draw, Reduce Motion | `tests/unit/exercise-demo-states.test.tsx` |
| Media rules, the fallback order, no claim of professional validation, the empty review record | `tests/unit/exercise-media-model.test.ts`, `tests/unit/admin-exercise-media.test.ts`, `tests/integration/exercise-media-metadata.test.ts` |
| The kept stage, thumbnails, and the sharpness rule | `tests/unit/exercise-stage-cache.test.ts`, `tests/unit/exercise-thumbnails.test.tsx`, `tests/unit/exercise-quality-step-down.test.ts` |
| Visual regression: what is drawn for every exercise | `tests/unit/exercise-drawing-fingerprints.test.ts` |
| Framing: no rack, tower, wall or mat cut by the side of a picture, in eight picture shapes; never at the athlete's expense | `tests/unit/exercise-stage-framing.test.ts` |
| In a real browser: sizes from 320 pixels to a laptop, failure and recovery, Reduce Motion, media labels, an admin recording a review | `e2e/demo-interface.spec.ts` |
| Accessibility of the library and the player in the preview | `e2e/preview-a11y.spec.ts` |
| The preview's browser tests run in the sample member's time zone, so their result does not depend on the hour | `tests/unit/preview-sample-zone.test.ts` |

**About the visual regression test.** It was added at the end of this phase. For every exercise, in each camera
view, four moments are drawn into a stand-in canvas that writes down every drawing instruction; the record is hashed
and compared with a stored one. Two deliberate faults were used to check the test itself: changing one gold
highlight value by a single step failed it for 207 exercises, and removing one piece of equipment from one exercise
failed it for that exercise alone. The stored record was re-made once, for the 16 exercises the framing correction
changes at the recorded size, after each of the sixteen had been looked at before and after. It cannot see how a
browser turns the same instructions into pixels; the pixel comparison in the table does that, and is run by hand.

## 10. Accessibility

Checked with axe-core against the WCAG 2.0 and 2.1 A and AA rules, in the running preview, at phone and laptop size.

- **The exercise demonstrations (12 checks at each size):** the exercise library; each of the seven reference
  demonstrations with its player ready and playing; then, on Barbell Back Squat, the player paused, at half speed,
  in full screen, and with Reduce Motion on.
- **The screens and the first-time journey checked in Phases 1 and 2** were checked again, unchanged: 23 screens as
  the sample member and 14 steps of the first-time journey, at each size.

**Result on `83f0d462`: no violations**, in all three tests at both sizes (6 of 6), here and again on GitHub.

What the player gives a member who does not use a pointer or cannot see the picture: every control is a labelled
button that says its state ("Pause demonstration", "Playback speed normal. Switch to half speed", "Full screen");
the position bar and the arrow keys move through the movement; the picture carries a sentence saying what it shows;
the loading and failed states are announced; and the written steps are on the page in every state. With Reduce
Motion on, the demonstration starts paused on a still frame and says why.

**Not done:** a screen reader was not tried on a phone, and nobody who relies on one has used the player. The
automated checks find rule violations; they do not show that the player is comfortable to use.

## 11. Previous work is preserved, and the database

- **The starting point.** The development branch and the preview branch both stood at `140ac580`, the end of
  Phase 2, when this phase began. Nothing needed to be brought in. That commit is the checkpoint: it stays in the
  history of both branches and can be returned to by its hash at any time.
- **Exercises.** 217 before and 217 after, the same IDs in the same order. Compared field by field with the
  checkpoint: no name, category, equipment, movement pattern, difficulty, description, instruction, cue, common
  mistake or alternative changed. Only muscle lists changed (31 primary, 34 secondary).
- **History and programs.** Exercises are updated in the database by their ID, so workout history, programs and
  records are untouched.
- **No branch was deleted. `main` is untouched.**
- **Every earlier test still runs** (section 9). None was removed or skipped to get a pass. One Phase 2 test, of
  the permanent awards, was changed: its sample workouts now start at a fixed time of day, because its result
  depended on the hour it ran at (section 9, "On GitHub"). What it checks is unchanged.
- **Biblical AI** was not changed and is still off for members. Pricing is unchanged at $24.99 a month and $149.99
  a year. Nothing in billing or payments was changed.

**Database.** One migration, number 106, described in section 6. It only adds: optional columns, their rules, an
index and a trigger on the existing media table. It was rehearsed on the local test database inside a transaction
that was rolled back: undone, fifty rows inserted the old way, applied twice; the fifty rows were unchanged. The
demonstrations themselves need no database change. **Not run on any production or hosted database.**

## 12. What is real, and what could not be tested here

| | |
|---|---|
| **Real** | The animations, the player, the muscle key, the media screens, and every measurement in section 7 |
| **Simulated in the preview, and labelled** | Every AI reply. Purchases are off |
| **Not done, because it needs a qualified person** | Review of the animations and the muscle lists by an exercise professional. 0 of 217 |
| **Not run, because it needs a phone** | Frame rate, sharpness, battery and touch on a real iPhone and a real Android phone; a screen reader on a phone |
| **Not run, because it needs a hosted service** | Migration 106 on a hosted database |
| **Not run here** | WebKit (Safari's engine) runs on GitHub, not in the development environment, so its one failure was traced from GitHub's logs (section 9). No timing was taken in it anywhere |
| **Does not exist yet** | Filmed video. The video path was tested with a missing file, to prove the fallback, and with links |

## 13. Still open

**For the founders**

1. ~~Whether to move the preview branch forward~~: approved and done on 3 December (section 17).
2. ~~The two made-up test values in the secret scan~~: approved and resolved on 3 December (section 17).
3. ~~Weekly muscle volume~~: decided on 3 December (section 17). Whether core should count and plyometric should
   not (section 8, item 1) is still yours to overrule.
4. The other ten judgement calls in section 8.
5. Whether, and with whom, to arrange the qualified review.
6. When to release, and when to apply migration 106 (only needed once reviewed media is to be added).

**For people outside engineering** (none of this is done)

7. A qualified exercise professional: all 217 animations and the 45 changed muscle lists. The inventory and the
   muscle review say what to check first.
8. Someone with an iPhone and an Android phone: how the demonstrations play on a real device.

**Known limitations**

- The new athlete costs more to draw (section 7). On the test machine between 9 and 24 exercises, depending on
  the sitting, average more than one 60-per-second frame at full sharpness; none does at reduced sharpness.
- A thumbnail cost 4.00 ms to draw against 2.30 ms in Phase 2, measured before the framing correction. The
  correction adds about 0.2 ms (3.8 ms to 4.0 ms in a later sitting): its look through the movement is also made
  for exercises that have no equipment beside the athlete. It could be skipped for those; that was left for
  later, because it would have changed code after the tests had run.
- Eighteen exercises carry a stated limit, and seventeen share a movement with another exercise.
- Tall equipment can still leave the top of a picture, and a piece that lies wholly outside a picture stays
  outside (section 3, "Framing"). The framing correction was checked by engineering on drawn pictures and by
  tests, not on a phone.
- Six exercises have a second camera view; the rest have one.
- Some muscle lists have no confirmed source (section 4), and "core" is vague.
- The earlier gold figure's drawing code is still in the engine. No screen uses it.
- No filmed video exists.
- Found while tracing the tour's failure, and not changed, because it is Home's code from November and outside this
  phase: when the phone's date differs from the date in the member's saved time zone, Home refreshes itself once
  to show the new day, and if that one refresh is cut off the framework loads Home again from the start. A member
  would meet this only by leaving Home through a full page load in the same instant, which the app's own links
  do not make. In the experiment, where the refresh alone was made to fail every time while the page itself
  loaded, Home was loaded again and again; nothing like that was seen outside the experiment. Remembering the
  refresh for the day, not for the visit, would close it.
- Other browser tests still run on the machine's clock. Only the four files that use the preview as the sample
  member were given that member's time zone; none of the others failed at any hour they were run.

**Not started, as instructed:** advanced Fitness AI, any change to membership pricing, payment infrastructure, a
merge into `main`, production deployment.

## 14. Files, branches and commits

From the Phase 2 checkpoint `140ac580` to `83f0d462`: **89 files** (37 new, 51 changed, 1 removed), 25,140 lines
added and 2,512 removed. More than half of the added lines are two generated records, the exercise inventory
(13,169 lines) and the performance data (2,125).

| Area | Files | Lines added | Lines removed |
|---|---|---|---|
| The animation engine (`src/lib/exercise-motion`) | 22 | 2,347 | 2,143 |
| Exercise data (`src/data`) | 5 | 100 | 69 |
| Screens, components and server code (the rest of `src`) | 17 | 1,101 | 164 |
| Database (`supabase`): migration 106 and the files generated from it | 3 | 258 | 90 |
| Unit and integration tests (`tests`) | 22 | 2,689 | 27 |
| Browser tests (`e2e`) | 7 | 826 | 5 |
| Scripts (`scripts/exercise-review`) | 2 | 536 | 0 |
| Documents (`docs`) | 11 | 17,283 | 14 |

The one file removed is `src/lib/exercise-motion/athlete-next.ts`, an unused earlier draft of the athlete. This
report, its eleven pictures and the last additions to the performance report are in the commit that follows
`83f0d462`; that commit changes documents only.

| Branch | Commit | What it is |
|---|---|---|
| `claude/sharp-cray-8y0uuv` | `83f0d462`, then `fc77a2fe` (this report), then the commits of sections 16 and 17 | The development branch. All of Phase 3 is here, pushed |
| `claude/narrow-gate-biblical-ai` | The same commit as the development branch | The branch your existing codespace follows. **Moved forward on 3 December with your approval**, from `140ac580` (the end of Phase 2), with no merge and nothing forced (section 17) |
| `claude/premium-ux-refinement` | `15d621b1` | The earlier checkpoint from before Phase 2. Untouched |
| `main` | `aad49a15` | Untouched |

No other branch was changed, and none was deleted.

| Commit | What it holds |
|---|---|
| `90765001` | The anatomical athlete and the seven reference demonstrations |
| `d105ea53` | The audit of all 217 exercises: defects corrected, limits stated |
| `15bbc91c` | The muscle review: only muscles listed, the cardiovascular aim shown as a training focus |
| `1d90223d` | The player and the exercise media: honest states, reviewed-media labels, room for filmed video |
| `35b4f349` | Performance: measured, and acted on |
| `253c99a8` | Equipment beside the athlete kept whole, the visual regression record, the preview labelled Phase 3. **The last commit of the phase's own work that changes the app** |
| `83f0d462` | Tests only: two checks no longer depend on the hour they run at |
| `fc77a2fe` | Documents only: this report and its pictures |
| `af577d29` | The Cable Chest Fly redrawn after your review (section 16). **Changes the app: one exercise's animation, and an option in the drawing code that only that exercise uses** |
| `60bdce73` | Tests and scan settings only: the secret scan resolved (section 17) |
| `01ca8fba` | Weekly muscle volume counts strength and core sets only (section 17). **Changes the app** |
| The one after it | A test's time allowance, and this report brought up to date (section 17). A report cannot contain its own commit's hash; it is in the hand-over message |

There is no pull request.

## 15. The preview

**Where it stands (updated 3 December).** Your existing codespace follows `claude/narrow-gate-biblical-ai`. With your
approval it was moved forward to Phase 3, with no merge and nothing overwritten, and GitHub's two preview checks ran
on it and passed (section 17). Way 1 below is therefore ready; only its steps remain for you.

No Terminal, nothing to install, nothing to pay for, either way:

**Way 1 (recommended; the branch has now been moved): open the preview.**

1. Go to <https://github.com/codespaces>, open your codespace's **...** menu, choose **Stop codespace**, then open
   it again. It takes the new version by itself and rebuilds (about five minutes, shown on the waiting page).
   Nothing you edited is overwritten.
2. If you have no codespace, open
   <https://codespaces.new/Joshfit77/Testing-testing-testing/tree/claude/narrow-gate-biblical-ai?quickstart=1> and
   choose **Create new codespace**.

**Way 2 (works now, without waiting for anything): open a codespace on the development branch.** Open
<https://codespaces.new/Joshfit77/Testing-testing-testing/tree/claude/sharp-cray-8y0uuv?quickstart=1> and choose
**Create new codespace**. This is a second codespace beside your existing one. Two stored codespaces count twice
toward the free storage that GitHub gives a personal account each month, so delete the one you are not using
(<https://github.com/codespaces>, the **...** menu, **Delete**) to stay inside it.

**Then, in the preview:**

3. The app opens on Home as the sample member. The small chip in the bar at the top reads **Phase 3** and the
   first eight characters of the commit it was built from (given in the hand-over message). If it reads Phase 2,
   the codespace has not taken the new version yet: stop it and open it again (step 1).
4. Tap **Test guide**. Under **New in this update**, the exercise library entry says what changed, and seven
   entries beneath it open the seven reference demonstrations directly: Barbell Back Squat, Barbell Bench Press,
   Conventional Deadlift, Dumbbell Biceps Curl, Lat Pulldown, Medicine Ball Scoop Toss and 5-10-5 Pro Agility
   Shuttle.
5. **To see any other demonstration:** Train, then **Exercise library**, then the exercise. Try the half-speed
   button, drag the position bar, and open full screen. To see the framing correction, open Barbell Back Squat in
   full screen with the phone upright, or Cable Chest Fly on its page: the rack and both towers are whole.

Free and Pro switch from the bar; **Reset demo** puts the sample member back. Payments are off, AI replies are
simulated and labelled, and the preview is private to your GitHub account. Details: `docs/PREVIEW.md`.

## 16. Added after your review: the Cable Chest Fly

**What you said, on 3 December: "Where's his hands the chest fly looks awful."** You were right, and the audit in
section 3 should have caught it. It had rated this animation "accurate with a stated limit". It checked the path of
the movement, the feet, the framing and the cables; it did not ask whether a member could make out the hands. That
question is now a test for this exercise (below). It is also one more reason for item 1 of section 1: nobody
qualified has reviewed these animations, and an engineering review misses things a coach or an owner sees at once.

![The Cable Chest Fly before and after: the stretch, the closing and the squeeze, and the squeeze close up](images/chest-fly-before-after.jpg)

**What was wrong.**

| Fault | Cause |
|---|---|
| At the squeeze the arms were short stubs folded against the chest | The exercise is drawn from the front, and the arms come toward the viewer as they close. The drawing had no way to show "toward the viewer": a limb pointing at the camera was only made shorter |
| The hands were small rounded shapes with nothing in them | The hand was one plain outline, and no handle was drawn at all: the cable simply ended at the wrist |
| What there was of the cable's end sat behind the arm | The cables were painted before the arms |
| The hands stopped apart | They finished 17.6 cm from each other, which is not how the movement is taught or done |

**What changed.**

1. **The arms are drawn with depth.** As a hand comes toward the viewer it is drawn larger, by the rule a camera
   two and a half metres away would give (a hand 55 cm nearer is drawn about 1.3 times the size). Positions are not
   moved, only sizes. The exercise states which way each arm leaves the picture, so the drawing no longer guesses.
2. **The hands are fists with fingers:** four knuckles, the grooves between the fingers and a thumb on the upper
   side.
3. **Each hand holds a handle.** A stirrup handle is drawn through the fist, with its two straps meeting at the
   cable, and the handle and cable are painted over the arm, not under it.
4. **The movement itself was corrected.** The athlete leans a little further forward (20 degrees, was 12), the arms
   stay a little straighter (elbows bent 25 degrees, was 30), and the hands finish together, 13 cm between their
   centres, at arm's length in front of the lower chest. They never cross.
5. **The note under the animation was rewritten** to say what a front view still cannot show: "Seen from the front,
   the arms come toward you as they close, so they look shorter at the squeeze: the hands finish together at arm's
   length in front of the lower chest, not against it."

The depth drawing is switched on for this one exercise only. The other 216 are drawn exactly as before, and that
was checked two ways (below).

**What was checked, on the code of this section's commit, one check at a time with nothing else running.**

| Check | Result |
|---|---|
| Type check | No errors |
| Lint | No errors, no warnings |
| The chest fly's own tests | 12 of 12 passed. Four are new: each hand is behind the shoulders at the stretch and 45 to 63 cm in front of them at the squeeze, in agreement with the arm as posed in three dimensions; the rule that sizes a limb by its depth; the fist is drawn larger as it comes forward; the handles and cables are painted after the arms. One earlier test was tightened: the hands finish together and never cross |
| Unit tests | 363 files, 5,708 tests passed, 1 skipped |
| Visual regression: every drawing instruction of every exercise against the stored record | Before the record was updated, exactly 1 of 217 differed: the Cable Chest Fly. Its record was updated; 217 of 217 then matched |
| Visual regression in a real browser, against `fc77a2fe` | 217 exercises, 20,832 frames compared pixel by pixel. The Cable Chest Fly differs in all 96 of its frames, as intended. The other 216 exercises are identical in every frame |
| Exercise inventory rebuilt | Only the Cable Chest Fly's entry changed. Its largest joint movement between two frames fell from 10.8 to 5.1 degrees. Nothing outside the picture, nothing below the floor |
| Production build | Built |
| The demonstration's own browser tests (four files, Chromium at phone size) | 10 of 10 passed |
| Drawing cost of this exercise, three runs of each version | At full sharpness 10.15 to 10.83 ms a frame before and 10.12 to 11.09 ms after; at reduced sharpness 6.46 to 6.90 ms before and 6.38 to 7.14 ms after. No difference beyond the variation from one run to the next. Measured on the test machine, not on a phone |

Not run again for this correction: the integration tests and the database checks (no database or server code
changed), the full browser suite, and the preview tour. GitHub's checks run all of them on the pushed commit; their
result is in the hand-over message.

**What is still true.**

- **Nobody qualified has reviewed this animation**, like the other 216. It is engineering's correction of a fault
  the owner found.
- It is still a front view of a movement that travels toward the viewer. Depth is suggested by size, not shown from
  the side, and the note under the animation says so.
- **Two neighbours have a milder form of the same weakness and were looked at again but not changed:** the Pallof
  Press (the press toward the viewer reads as shortened arms; its hands are visible, and it carries a stated limit)
  and the Band Pull-Apart (at the start the arms point at the viewer and are drawn short). The depth drawing made
  for the chest fly can be switched on for each of them. That was not done here because each needs its own look
  and its own tests, and you asked about the chest fly.
- The preview branch now carries this correction (section 17).

## 17. Added after your approval: the preview moved, the secret scan resolved, weekly volume decided

**What you said, on 3 December:** "I approve updating the designated private preview branch to include all
completed Phase 3 improvements… Investigate the two values flagged by the GitHub secret scanner… For weekly
muscle-volume analytics, count qualifying strength-training sets rather than automatically counting cardio,
mobility or conditioning activities as strength sets… Do not merge into main, deploy to production or begin Phase 4
until this work is verified."

### The secret scan

**The two values were checked independently and are not credentials.** Both are in
`tests/unit/preview-front-door.test.ts`, written on 1 December, which checks that the preview's waiting page never
shows a key when a start fails.

| Finding | What it was | Why it is not a real credential |
|---|---|---|
| A token in the shape of a signed login token | Three parts. Decoded, they read `{"alg":"HS256","typ":"JWT"}`, `{"role":"service_role"}`, and the words "signature-signature" where a signature belongs | It names no issuer, no project and no expiry, and its "signature" is two words, so no server would accept it. It matches no key anywhere else in the repository, in any branch's history |
| A value in the shape of a Supabase secret key | `sb_secret_` followed by "abcdef123456" | A real key of this kind is long and random. This is a counting sequence of twelve characters, and it appears nowhere else in the repository |

**What was done.**

1. **The values were replaced by clearly fake ones** that only have the shape the waiting page must hide, and say
   what they are: `eyJ-FAKE-TEST-ONLY.NOT-A-REAL-TOKEN.NOT-SIGNED` and `sb_secret_FAKE-TEST-ONLY`. The test checks the
   same thing as before, and passes.
2. **The old values stay in one earlier commit**, because the scan reads every commit ever made and history on a
   shared branch is never rewritten. For that one commit only, an exact exception was added to `.gitleaksignore`:
   two lines, each naming the commit (`175de990`), the file, the rule and the line. It is dated, quotes your
   approval and gives the reason. **The scan's rules were not changed and nothing else was excluded:** the same
   values in any other commit or file, or a new key on the same line of a new commit, are still caught. That last
   case was tried on purpose with a throwaway commit here (which was then removed): the scan caught it.
3. **Result.** Here: 990 commits scanned on every branch, no leaks. On GitHub: the secret scan **passed** on both
   branches (990 commits, no leaks), and the check of the production dependencies that runs after it found none.

### Weekly muscle volume

**The rule now:** a logged set counts toward a muscle's weekly sets only when the exercise is a **strength** or a
**core** exercise. Cardio, conditioning, plyometric and mobility sets count for nothing there. The kind of exercise
is read from the database, not guessed from its name.

| | Counts toward weekly sets |
|---|---|
| Strength (89 exercises) | Yes, as before: 1 set for a primary muscle, half a set for a secondary one |
| Core (12) | Yes. Loaded ab work such as a cable crunch is resistance training. **Engineering's reading; yours to overrule** |
| Cardio (10), conditioning (21), mobility (11) | **No** (your decision) |
| Plyometric (13): jumps and throws | **No.** They train power, not volume for a muscle. **Engineering's reading; yours to overrule** |

**Where it applies:** the muscle map's "sets this week" and the list of exercises under each muscle, and the weekly
training review used by the coach. The program audit already counted strength sets only. Strength ranks already used
loaded lifts only. Nothing a member logged was changed; only what is counted. The muscle map now says under its
legend: "Counts strength and core sets. Cardio, conditioning, jumps and stretches are not counted as sets for a
muscle." The decision and the rule are also in `docs/animation/PHASE3_MUSCLE_REVIEW.md`.

**Tested:** a squat counts and a run, a stretch, a box jump and a burpee do not, in the unit tests (which fail if the
rule is switched back to counting everything), and the same mix logged against the isolated test database gives
the expected numbers on the muscle map: quadriceps 2 sets from the squat only, calves 0, abdominals 3 (the crunch's
2 sets plus half of each squat set, because the squat lists core as a secondary muscle; the burpee, which also lists
core, adds nothing).

### The preview branch

`claude/narrow-gate-biblical-ai` was moved from `140ac580` (the end of Phase 2) to `01ca8fba`, and then to the
commit that holds this report. Both moves were checked first to be pure fast-forwards: every earlier commit, of
Phases 1, 2 and 3, is still on it, nothing was merged, nothing was forced, and `140ac580` stays a checkpoint you can
return to. `main` (`aad49a15`) and every other branch were not touched. Nothing was deployed, no production database
was touched, and nothing was spent.

### Checks on `01ca8fba`

**Here**, one check at a time:

| Check | Result |
|---|---|
| Type check, lint | No errors |
| Unit tests | 363 files, 5,713 tests passed, 1 skipped |
| Integration tests, against the test database rebuilt from nothing | 109 files passed, 1 skipped; 763 tests passed, 1 skipped |
| Production build | Built |
| Browser tests: the muscle map and the demonstration player (three files, Chromium at phone size) | 8 of 8 passed |
| Secret scan, every commit of every branch | 990 commits, no leaks |

The first integration run here failed 3 tests that check AI features ship switched off. The cause was the test
database itself: the preview had been started on it earlier, and the preview switches those features on for its
sample member. Rebuilt from nothing, as GitHub always does, all 763 passed. Nothing in the app was changed for it.

**On GitHub:**

| Check | Branch | Result |
|---|---|---|
| CI: secret scan and production dependency audit | both | **Passed.** 990 commits, no leaks; no advisories in production dependencies |
| CI: integration tests | both | Passed. 109 files passed, 1 skipped |
| CI: type check, lint, unit tests, production build | preview branch | Passed. 363 files |
| CI: type check, lint, unit tests, production build | development branch | **One test failed: it ran out of time**, 5.1 seconds against an allowance of 5, on the same commit that passed on the other branch. It is a Biblical AI retrieval test from an earlier phase; it builds the Scripture index on its first question. It takes 3.8 seconds here. It was given the same allowance as its neighbouring retrieval tests (120 seconds), in the commit that holds this report, and checked again |
| Preview check: the tour in Chromium and Safari's engine, the version indicator, accessibility, recovery drill, the demo's own suite | preview branch (started by the move) and development branch | Passed: 22 of 22 tour, 6 of 6 accessibility, 40 passed and 2 skipped in the demo's suite |
| Codespace container: built from nothing, the tour at phone and laptop size, the version indicator, restart, a codespace that is behind updating itself | preview branch | Passed: 22 of 22 and 11 of 11 tour; 4 of 4 restart |

**The version indicator was read in the real codespace container:** it says **Phase 3: Realistic 2D exercise
demonstrations**, names the branch, and shows the exact commit `01ca8fbafc42623aea4c19b6bb33010b770963be`, the one
the container was built from. The tour test checks the same three things, and passed in Chromium, in Safari's engine
and at laptop size.

Runs: [CI, preview branch](https://github.com/Joshfit77/Testing-testing-testing/actions/runs/47109756477),
[CI, development branch](https://github.com/Joshfit77/Testing-testing-testing/actions/runs/47109752433),
[Preview check](https://github.com/Joshfit77/Testing-testing-testing/actions/runs/47109647642),
[Codespace container](https://github.com/Joshfit77/Testing-testing-testing/actions/runs/47109647632),
[Preview check, development branch](https://github.com/Joshfit77/Testing-testing-testing/actions/runs/47109760066).
The runs on the commit that holds this report are in the hand-over message.

**Known, and not changed here:** when GitHub installs every package, including the tools used only to build and test
the app, npm reports 2 advisories, in `cross-spawn` and `tar`, which arrive indirectly through development tools.
Neither is part of the app members use: the audit of production dependencies finds none. Updating them is a
dependency change, left for when you choose.

### Still true

- Phase 4 was not started. Nothing was merged into `main` and nothing was deployed.
- Biblical AI stays off for members; in the preview its answers are simulated and labelled.
- **No qualified exercise professional has reviewed the 217 demonstrations or the muscle lists** (section 13).
