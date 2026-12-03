# Exercise demonstrations: measured performance (Phase 3)

Every number in this document was measured on 2 and 3 December 2026 with the two tools named in section 1. Nothing here
is an estimate. Where something was not measured, it says so; the list is in section 9. Two machines were used, and
no table mixes them; section 1 says which is which.

## The short version

- **The new athlete costs more to draw than Phase 2's.** After the speed-ups below, a typical frame takes
  12.96 ms at full sharpness against 10.87 ms in Phase 2 (+19%), and 9.03 ms against 6.23 ms at reduced
  sharpness (+45%). As first built it was +69% and +86%.
- **Two speed-ups were made, and neither changes a single pixel**, checked on all 217 exercises.
- **In the app, on the test machine, the player ran at 53.7 to 60.0 frames per second** and was ready
  0.3 to 0.5 seconds after the page opened (3 runs of 4 exercises). It kept full sharpness in 12 of those 12 timings.
- **The safeguard that lowers sharpness on a slow device could be tripped by one brief pause, and was corrected.** In
  ordinary play it gave up sharpness in 1 of 8 timings, on an exercise that otherwise held 59 frames per second. It now
  needs half a second of slow frames in a row: 0 of 12 timings in ordinary play, and 12 of 12 with the processor slowed
  to a quarter speed.
- **Nothing is drawn when nobody can see it**: 0 drawing calls in two seconds with the player scrolled off screen, 0 with
  the app in the background, 0 when paused, against 39,627 while playing.
- **Moving between exercises does not pile up memory.** After 72 different exercises and then 72 visits back and forward
  between two of them, script memory was 7.98 MB, against 6.41 MB at the start and 8.73 MB at its highest reading.
- **The exercise list holds about 3.1 MB of pictures after scrolling through everything, down from 18.0 MB.**
- **One more change came after these measurements, and was measured too.** A picture now widens to hold a rack, a
  cable tower or a mat whole. Measured back to back with the commit before it, a typical frame costs the same
  (12.42 ms against 12.39 ms); a list thumbnail's first drawing costs about 0.2 ms more (section 10).
- **The same code measured in two sittings differed by 4% for a typical frame, and far more in the count of slow
  exercises (24 in one sitting, 9 in the other).** Comparisons in this document hold inside one table, which is one
  sitting. They do not hold between tables (section 10).
- **No phone was measured.** The machine used has no graphics chip. These numbers compare one version of the code
  with another; they are not an iPhone's or an Android phone's frame rate, and battery use was not measured at all.

## 1. How it was measured

| | |
| --- | --- |
| Machine | A cloud Linux container. Chromium (the Playwright build). No graphics chip, so the browser paints canvases on the processor, on a server core shared with other work. |
| Picture size | 390 × 468 CSS pixels, the player's size on a 390-pixel-wide phone, at 3× pixel density (1.64 megapixels) and at 2× (0.73 megapixels). |
| Per-frame cost | `scripts/exercise-review/measure-draw-cost.mjs`. It loads the app's own drawing engine from a checkout, draws 24 evenly spaced frames of one loop of every exercise, and times each frame until the browser has produced the pixels. The best of 2 passes is kept for each frame. Because it takes a checkout as an argument, Phase 2 and Phase 3 were measured by the same script on the same machine. |
| In the app | `e2e/perf-measure.spec.ts`, against the production build with the local test database: time until the player is ready, frames shown per second, memory, drawing calls while off screen, hidden and paused, the exercise list, and download size. It measures and asserts nothing; it only runs when asked for. |
| Phase 2 | The checkpoint tag `checkpoint/phase2-140ac580`. |

What these numbers can carry: a comparison between two versions of the code on one machine. What they cannot: a
statement about a phone. A phone has a different processor and may paint canvases on its graphics chip, which changes
both the size of the cost and where it falls. Whether a given iPhone does so for this canvas was not checked.

**Two machines.** The cloud machine was replaced part-way through this work, and its replacement is faster: the same
code, timed by the same script, took 17.40 ms for a typical frame at 3× on the first machine and 12.96 ms on the second.
So that no comparison crosses machines, everything in sections 2 to 7, and the cost of one thumbnail in section 8, was
measured again on the second machine in one sitting. The scrolling comparison in section 8 (five ways of drawing
thumbnails) and the two timings in section 3 marked "first machine" were measured wholly on the first machine and are
only compared with each other.

A frame has 16.7 ms at 60 frames per second. That figure is used below as the line between "fits in a frame" and
"does not", for this machine only.

## 2. What one frame costs, all 217 exercises

Time to draw one frame and have its pixels, averaged over the frames of each exercise, then summarised across exercises.

| At 3× (full sharpness) | Phase 2 | Phase 3 as first built | Phase 3 now |
| --- | --- | --- | --- |
| Typical exercise (median) | 10.87 ms | 18.32 ms | 12.96 ms |
| 9 in 10 exercises are under | 12.66 ms | 21.96 ms | 17.12 ms |
| Slowest exercise | 15.53 ms | 30.81 ms | 23.92 ms |
| Exercises averaging over 16.7 ms | 0 | 166 | 24 |
| Exercises averaging over 33 ms | 0 | 0 | 0 |

| At 2× (reduced sharpness) | Phase 2 | Phase 3 as first built | Phase 3 now |
| --- | --- | --- | --- |
| Typical exercise (median) | 6.23 ms | 11.56 ms | 9.03 ms |
| 9 in 10 exercises are under | 7.52 ms | 14.17 ms | 11.34 ms |
| Slowest exercise | 8.83 ms | 18.02 ms | 15.08 ms |
| Exercises averaging over 16.7 ms | 0 | 3 | 0 |
| Exercises averaging over 33 ms | 0 | 0 | 0 |

"Phase 3 as first built" is commit `1d90223d`, before the two speed-ups in section 3. The slowest exercises now are
thoracic-open-book 23.92 ms, yoke-carry 23.74 ms, couch-stretch 21.33 ms at 3×.

Very little of a frame is the app's own script. Working out the pose takes 0.03 ms and issuing the drawing
calls 0.63 ms (median, 3×). The rest is the browser painting what was asked for.

## 3. Why the new athlete costs more, and what was done about it

The Phase 3 athlete is drawn as anatomy: each body part has an outline, and the muscles, tendons and shading inside
it are drawn clipped to that outline so nothing spills past the skin. Phase 2's figure had far less inside each part.
Timing one exercise (back squat, 3×, first machine) with one kind of drawing switched off at a time showed where a
29 ms frame went before any speed-up: about 7.4 ms was the stage behind the athlete (the pool of light and the floor), which Phase 2
also paid, and about 12 ms was drawing clipped to body outlines, against about 2.9 ms in Phase 2.

**Speed-up 1: the stage is painted once, not every frame.** The pool of light, the floor's glow and the floor line
do not change during a demonstration. While the player is playing they are painted once into a spare canvas and
copied in at the start of each frame. Across all exercises (12 frames of each, second machine) the typical frame at
3× is 17.48 ms painted afresh, 12.78 ms kept; at 2×, 10.93 ms painted afresh, 8.79 ms kept. The cost is memory: one more canvas the size of the picture, held only while
playing. On the exercise page, canvases held 9.3 MB while playing (1068 x 1110; 1068 x 1110; 300 x 206) and 4.8 MB
after pause (1068 x 1110; 300 x 206): the picture and its kept stage are the two large ones, and the small one belongs to
another part of the page. A single still
(a thumbnail, a paused frame, a reduced-motion picture) paints the stage directly and keeps nothing.

**Speed-up 2: one clip per body part instead of one per muscle region.** The outline is set as the clip once and
every region inside the part is drawn under it. On 25 exercises timed in the order old, new, new, old (first machine),
this was about 7% faster each time.

**Neither changes the picture.** `measure-draw-cost.mjs --check-stage` drew 20,832 frames across
217 exercises with the stage kept and with it painted afresh: 0 exercises differed by any pixel.
`--compare-root` drew 20,832 frames with this code and with commit `1d90223d`: 0 exercises differed
by any pixel.

**What is left.** The new athlete still costs +19% per frame at 3× and +45% at 2× compared with Phase 2. What
remains is the anatomy itself. Making it cheaper from here means drawing less of it, which changes the picture, so
it was not done. That is a decision about appearance, not an engineering one.

## 4. What protects a slower device

These were already in the player or were added in Phase 3; each line is a measurement, not a description of intent.

| Safeguard | Measured |
| --- | --- |
| Steps down from 3× to 2× sharpness, once, when drawing stays slow (the rule and its measurements are below this table) | Ordinary play: 0 of 12 timings stepped down. Processor slowed 4×: 12 of 12. At 2×, 0 of 217 exercises average over 16.7 ms a frame, against 24 at 3×. |
| Stops drawing when scrolled off screen | 39,627 drawing calls in 2 seconds while playing on screen; 0 off screen; 40,293 when scrolled back. |
| Stops drawing when the app goes to the background | 0 drawing calls in 2 seconds. |
| Stops drawing when paused | 0 drawing calls in 2 seconds. |
| Gives the spare stage canvas back when not playing | 3 canvases holding 9.3 MB while playing (1068 x 1110; 1068 x 1110; 300 x 206); 2 holding 4.8 MB after pause (1068 x 1110; 300 x 206). |
| Reduced motion | A member who has asked their phone for less motion gets a still picture with step-through controls. This is covered by the unit and browser tests, not by a timing. |

**The step down in sharpness, and a correction to it.** The player draws at the screen's own density, up to 3×. If it
cannot keep up it drops once to 2×, which is fewer than half the pixels, and stays there for that visit. "Cannot keep
up" was first judged from a running average over about the last dozen frames: over 12 ms of drawing calls, or frames
arriving more than 21 ms apart. Measuring it showed the weakness of that. An average that short is moved past its
limit by a single pause of about 70 ms, or by a few late frames close together, and neither says the device is slow
(the unit test that reproduces one long pause fails against the first rule).
With that rule, across 2 runs of 4 exercises in ordinary play, 1 of 8 timings ended at reduced sharpness (the table shows which),
on an exercise that held 59.4 frames per second at full sharpness in the other run.

The rule now is: after the first 60 frames, the same averages must be over their limits for 30 frames in a row (half
a second), and any single pause counts as a tenth of a second at most. It is held by
`tests/unit/exercise-quality-step-down.test.ts`: a steady 60 or 50 frames a second, one pause of any length, the odd
pause now and then, and a slow start all keep full sharpness; frames that stay slow, every other frame missed, and
drawing calls that stay slow all step down, once.

| Exercise | One frame at 3× (section 2) | First rule: stepped down in ordinary play | Rule now: stepped down in ordinary play | Rule now: frames per second, and frames slower than 33 ms | Rule now: stepped down after one forced pause | Rule now: stepped down with the processor slowed 4× |
| --- | --- | --- | --- | --- | --- | --- |
| `back-squat` | 15.0 ms | 1 of 2 (58.3 to 59.4 fps) | 0 of 3 | 53.7 to 60.0 fps, 0.0 to 2.6% | 0 of 3 | 3 of 3 |
| `dumbbell-curl` | 12.7 ms | 0 of 2 (60.0 fps) | 0 of 3 | 58.1 to 60.0 fps, 0.0 to 0.7% | 0 of 3 | 3 of 3 |
| `pro-agility-shuttle` | 8.3 ms | 0 of 2 (59.9 to 60.0 fps) | 0 of 3 | 60.0 fps, 0.0% | 0 of 3 | 3 of 3 |
| `kettlebell-swing` | 12.8 ms | 0 of 2 (59.5 to 59.6 fps) | 0 of 3 | 59.6 to 60.0 fps, 0.0 to 0.2% | 0 of 3 | 3 of 3 |

Keeping the sharper picture has a price where an exercise is close to this machine's limit. `back-squat`, the heaviest
of the four, ran at 53.7 to 60.0 frames per second at full sharpness; in the run where the first rule stepped it down
it ran at 58.3. The rule's line is unchanged: about 48 frames per second, sustained. Above that it
keeps full sharpness.

"One forced pause" is a forced clean-up of script memory, which stops the page for a moment. With the processor slowed
to a quarter of its speed, the player ran at 18.7 to 29.1 frames per second: usable, not smooth. Whether any phone
in members' hands is that slow at this work is not known.

## 5. In the app

Production build, 390 × 844 screen at 3×, one exercise page opened fresh each time.

| Exercise | Ready after | Frames per second | Frames slower than 33 ms | Picture after 10 s of playing | Frames per second, processor slowed 4× | Script memory, after 12 s → after 43 s of playing |
| --- | --- | --- | --- | --- | --- | --- |
| `back-squat` | 0.47 s | 56.4 | 1.2% | 1068 x 1110 (3×, full) | 22.0 | 6.76 → 6.73 MB |
| `dumbbell-curl` | 0.42 s | 60.0 | 0.0% | 1068 x 954 (3×, full) | 28.6 | 6.68 → 6.67 MB |
| `pro-agility-shuttle` | 0.43 s | 60.0 | 0.0% | 1068 x 1110 (3×, full) | 29.1 | 7.05 → 7.06 MB |
| `kettlebell-swing` | 0.32 s | 59.9 | 0.2% | 1068 x 1110 (3×, full) | 20.6 | 6.84 → 6.84 MB |

Script memory after 43 seconds of playing was within 0.03 MB of where it started in every case: the player does not
accumulate memory while it plays.

## 6. What has to be downloaded

The drawing engine and all 217 movements are one file, fetched only when a page needs a demonstration.

| | |
| --- | --- |
| The file in the production build | `5833.b45850d4bcb3ffc1.js`: 232 KB, 74.2 KB compressed |
| Downloaded on Home | No |
| Downloaded on the exercise list | Yes (for the thumbnails) |
| Engine size, Phase 2 → Phase 3, same minifier for both | 384,843 → 405,283 bytes (+5%); compressed 121,182 → 128,684 bytes (+6%) |

The last row uses the measuring script's own bundler for both phases so that the two are comparable; it is not the
size of the app's file, which is the first row. There are no image, video or font files: the athlete is drawn.

## 7. Memory when moving from exercise to exercise

72 exercise pages were opened one after another by following links inside the app, with the script memory read
after a forced clean-up each time. The first reading is taken with one exercise page already open.

| | Script memory |
| --- | --- |
| At the start | 6.41 MB |
| Every 12 pages | 7.86, 8.00, 8.42, 8.29, 8.73, 8.58 MB |
| After 72 different exercises | 8.48 MB (29 KB per exercise opened for the first time) |
| Then back and forward between the same two exercise pages, 72 visits | 8.48 → 7.98 MB; every 8 visits: 7.88, 7.99, 7.99, 7.99, 7.99, 7.98, 7.98, 7.98, 7.98 (-7 KB a visit) |
| Control: back and forward between two pages with no exercise on them (/nutrition, /profile), 72 visits | 9.86 → 10.26 MB; every 8 visits: 10.04, 10.15, 10.17, 10.21, 10.21, 10.22, 10.24, 10.27, 10.26 (6 KB a visit) |
| Players on the last exercise page | 1 |
| Canvases on the last exercise page | 1 |

Reading the table. Opening exercises for the first time took script memory from 6.41 MB to between 7.86 and
8.73 MB. 1.45 MB of that came in the first dozen pages; the readings after that move up and down by a
few tenths of a megabyte. Averaged over all 72, that is 29 KB per exercise. If
every bit of that were kept for good, which the next row shows it is not, opening all 217 exercises in one visit
would add about 6.3 MB.

Going back and forward between two exercise pages already seen adds nothing. Memory settled at 7.98 MB, below
its highest earlier reading, and stayed within 0.01 MB from the 8th visit to the last. The number of page elements still
alive but no longer on the page was 2 before those visits and 1 after (of 214 alive). The two control
pages, which have no exercise on them, behave the same way.

An earlier run of this measurement appeared to show about 30 KB kept on every visit. A memory snapshot traced that to
the measuring script, not the app: the script was holding on to each page's player after it had finished with it,
which kept that page's elements alive. The script was corrected to wait for the player without holding it, and the
figures above are from the corrected script. The earlier figures are not reported.

## 8. The exercise list

The list shows a small still of each exercise (56 × 44 CSS pixels): 229 rows.

**What one thumbnail costs.** Median across all 217, the best of three draws each: 4.00 ms until its pixels exist
(9 in 10 under 5.30 ms, slowest 7.20 ms), of which 1.90 ms is script and the rest is the browser painting.
In Phase 2 the same thumbnail took 2.30 ms (9 in 10 under 3.10 ms). On a sample of 23 exercises the parts were:
finding the edges of the movement so that the thumbnail is framed like the player, 0.87 ms; drawing calls,
0.84 ms; painting, 2.22 ms. The first time an exercise is used in a visit, building its movement adds a
typical 1.3 ms once.

**Memory.** As first built, a thumbnail was drawn when its row came on screen and then kept for as long as the list
was open: 230 canvases holding 18.0 MB after scrolling to the bottom. Now a thumbnail more than two screens
away is emptied and drawn again if its row comes back: 38 canvases holding 3.1 MB at the bottom, 31 to 33 holding
2.5 to 2.7 MB after jumping back to the top, and 0 blank thumbnails on screen after that jump. On opening the list,
8 canvases hold 0.7 MB. Nothing is drawn while the list is at rest (0 drawing calls in 2 seconds).

**Scrolling.** The whole list was scrolled at about eight screens a second, much faster than a person reads it, and
the gaps between frames recorded. Every row of this table is from the first machine.

| How thumbnails are drawn | Runs | Frames per second | Frames slower than 33 ms | 95th-percentile gap | Pictures held at the bottom |
| --- | --- | --- | --- | --- | --- |
| No thumbnails drawn at all (control) | 3 | 52.0 to 53.2 | 2.8 to 2.9% | 16.8 ms | 0.0 MB |
| Phase 3 as first built: drawn on arrival, never released | 3 | 43.1 to 47.8 | 3.7 to 7.4% | 33.3 to 50.0 ms | 18.0 MB |
| Drawn on arrival, far-away pictures released (**kept**) | 6 | 45.2 to 47.5 | 3.8 to 5.3% | 33.4 to 50.0 ms | 3.1 MB |
| Spread over frames, 6 ms of script a frame (removed) | 3 | 39.5 to 47.5 | 6.5 to 11.3% | 33.4 to 66.7 ms | 3.1 MB |
| Spread over frames, 3 ms a frame, only rows still on screen (removed) | 3 | 41.3 to 45.2 | 7.2 to 10.8% | 33.5 to 50.0 ms | 3.1 MB |

Three things follow from the table. First, the thumbnails do cost smoothness on this machine in this test: about
5 to 8 frames per second against drawing none. Second, releasing far-away pictures costs nothing measurable
in smoothness and saves the memory. Third, spreading the drawing over later frames, which looked like the obvious
improvement, was built twice and both times gave more slow frames, not fewer, so it was removed. A plausible reason
is that half of a thumbnail's cost is painting that happens after the script's time budget has been counted; that
explanation was not tested further.

On the second machine the design that was kept scrolled at 46.3 frames per second with 4.5% of frames slower than 33 ms
(one run). That figure is not comparable with the table above.

## 9. Not measured, and not done

- **No phone.** Not an iPhone, not an Android phone. This needs a real device, which this environment does not have.
  It is the most important gap: every frame rate here comes from a machine that paints on its processor.
- **The browser's own memory.** Memory figures are script memory (read from the browser after a forced clean-up) and
  canvas pixels worked out from each canvas's size at 4 bytes a pixel. What the browser holds beyond those was not read.
- **Battery.** Not measured. The evidence offered is indirect: no drawing at all off screen, in the background or
  when paused (section 4).
- **Safari's engine.** Timings were taken in Chromium only. The app's tests do run in WebKit elsewhere, for
  behaviour, but no timing was taken there, and the Linux build of WebKit would not stand in for an iPhone either.
- **The remaining cost of the new athlete** (+19% at 3×, +45% at 2×, against Phase 2) was left, for the reason in section 3.
- **The thumbnail's cost** (4.00 ms against 2.30 ms in Phase 2) was left. A simpler drawing for small sizes would cut
  it, and would change how thumbnails look.

When a phone is available, the same in-app measurement can be pointed at it by an engineer; the first things to read
are whether the player steps down to 2× (the attribute `data-quality="reduced"` on the player) and the frame rate
while playing.

## 10. After the framing correction, and how much the machine itself varies

Everything above was measured on commit `35b4f349`. One more change to the engine followed, in `253c99a8`: a picture
now widens to hold a rack, a cable tower or a mat whole (`docs/EXERCISE_ANIMATION_2D.md`, section 13). It adds one pass
over 24 moments of a movement, made once for each movement and kept, and it draws the athlete smaller in the pictures
it re-frames. Both commits were then measured one after the other in a single sitting on 3 December, exactly as in
section 2 (every exercise, 24 frames, 2 rounds, 390 × 468).

| At 3× (full sharpness) | `35b4f349`, before | `253c99a8`, after |
| --- | --- | --- |
| Typical exercise (median) | 12.39 ms | 12.42 ms |
| 9 in 10 exercises are under | 14.82 ms | 15.26 ms |
| Slowest exercise | 20.05 ms | 21.35 ms |
| Exercises averaging over 16.7 ms | 9 | 11 |
| The 16 exercises re-framed at this size, mean | 13.58 ms | 13.09 ms |
| The other 201, mean | 12.35 ms | 12.51 ms |

| At 2× (reduced sharpness) | `35b4f349`, before | `253c99a8`, after |
| --- | --- | --- |
| Typical exercise (median) | 8.66 ms | 8.66 ms |
| 9 in 10 exercises are under | 10.44 ms | 10.77 ms |
| Slowest exercise | 14.37 ms | 15.07 ms |
| Exercises averaging over 16.7 ms | 0 | 0 |
| The 16 exercises re-framed at this size, mean | 9.27 ms | 9.01 ms |
| The other 201, mean | 8.53 ms | 8.70 ms |

| Also | Before | After |
| --- | --- | --- |
| A list thumbnail, first drawing (median) | 3.8 ms | 4.0 ms |
| All 217 thumbnails, first drawing | 869 ms | 929 ms |
| Engine and catalog as bundled by the measuring tool | 405,353 bytes (128,716 compressed) | 406,602 bytes (129,275 compressed) |

**What this shows.** A typical frame costs the same. The re-framed exercises cost about 4% less, as a smaller athlete
would. The other 201 read 1% to 2% higher, which is inside what this machine varies by (below). A thumbnail's first
drawing costs about 0.2 ms more, and that one is expected to be real: each still now makes one extra pass over its
movement to find the equipment, including for the exercises that have none. It could be skipped for those; it was
left, because the change would have come after the tests had run. The in-app measurements of section 5 (frames per
second, memory, drawing calls off screen) were not repeated after this change.

**How much the machine itself varies.** The "before" column is the same code as "Phase 3 now" in section 2,
measured some hours apart:

| The same code, `35b4f349`, at 3× | Section 2's sitting | This sitting |
| --- | --- | --- |
| Typical exercise (median) | 12.96 ms | 12.39 ms |
| 9 in 10 exercises are under | 17.12 ms | 14.82 ms |
| Slowest exercise | 23.92 ms | 20.05 ms |
| Exercises averaging over 16.7 ms | 24 | 9 |

So a difference of a few per cent between two sittings means nothing, and a count of exercises above a line moves a
great deal when many exercises sit close to that line. Within one sitting a single exercise also moves: between the two
columns of the first table, exercises whose drawing did not change at all read from 30% lower to 56% higher. Each
comparison in this document was therefore made inside one sitting, the two versions one after the other, and should be
read only inside its own table. The Phase 2 to Phase 3 comparison in section 2 was made that way.

## 11. Repeating the measurements

```bash
# What one frame costs, every exercise, this checkout
node scripts/exercise-review/measure-draw-cost.mjs --frames=24 --rounds=2 --out=draw.json

# The same for another checkout (for example the Phase 2 checkpoint)
node scripts/exercise-review/measure-draw-cost.mjs --root=/path/to/other/checkout --frames=24 --rounds=2 --out=draw-other.json

# Proof that the kept stage is the same pixels, and that this engine draws what another checkout's does
node scripts/exercise-review/measure-draw-cost.mjs --check-stage
node scripts/exercise-review/measure-draw-cost.mjs --compare-root=/path/to/other/checkout

# In the app (needs `npm run build` and the local test database)
E2E_PERF=1 P3_PERF_HOPS=72 P3_PERF_REVISITS=72 P3_PERF_OUT=perf.json bash scripts/e2e-mocked.sh e2e/perf-measure.spec.ts --workers=1
```

The summaries behind every table here are kept in `docs/animation/performance-data.json`, labelled by machine.

The rules these measurements led to are held by unit tests: `tests/unit/exercise-stage-cache.test.ts` (the stage is
painted once, repainted on a size change, given back on pause, in the background and when the player is removed),
`tests/unit/exercise-quality-step-down.test.ts` (sharpness is given up only for sustained slowness) and
`tests/unit/exercise-thumbnails.test.tsx` (a row is drawn only on screen, released when far away, drawn again on return).
