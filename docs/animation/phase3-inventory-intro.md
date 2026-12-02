Every exercise in the library, one row each: which motion draws it, from which camera, what the review found and what
was done about it. The full measurements for each exercise are in `phase3-exercise-inventory.json` beside this file.

**Who reviewed it.** An engineering review, AI-assisted. Nobody qualified in strength coaching, physiotherapy or
exercise science has reviewed these animations yet. Until one has, no part of this library should be described as
professionally validated, and every row below still needs that review.

**How.** Every exercise was drawn at six evenly spaced moments of its loop on contact sheets and looked at one by one:
start position, range of motion, finish, equipment in the hands, feet on the floor, framing. Anything doubtful was drawn
again larger, at up to twelve moments. Separately, a script measured the frames the player actually draws: joint speed,
floor contact, whether any part of the body leaves the picture, and which exercises move identically to another.

**What the verdicts mean.**

- *Accurate*: nothing wrong was found by the method above. It is not a statement that a coach has approved it.
- *Accurate with a stated limit*: nothing wrong was found, but the drawing cannot show something that matters for this
  exercise (a grip's direction, a hand width hidden by the side view, a movement straight toward the camera). The limit
  is written under the animation in the app.
- *Corrected in Phase 3*: a defect was found and fixed; the row says what changed.
- *Instructional fallback*: no trustworthy animation exists, so steps are shown instead of a drawing.
- *Unresolved*: a defect was found and has not been fixed.

**What the measurements can and cannot say.** They are facts about the drawing: a foot is on the floor line, the bar
stays over the middle of the foot, no joint jumps between frames. They cannot say whether a movement is good technique
for a given person. That judgement belongs to a qualified coach.

**Muscles.** The muscle lists were reviewed separately; every change, its source and what is still unverified are in
`PHASE3_MUSCLE_REVIEW.md` beside this file. The script also checks every exercise's labels: none names a body system
instead of a muscle, and every label is drawn on the athlete.

**Reproducing it.** `node scripts/exercise-review/contact-sheets.mjs` draws the sheets;
`node scripts/exercise-review/inventory.mjs` rewrites this file and the JSON from the catalog, the motions and
`phase3-review.json` (the reviewer's findings).
