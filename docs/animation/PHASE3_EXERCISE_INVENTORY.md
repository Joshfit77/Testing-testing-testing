# Phase 3 exercise animation inventory (2026-12-02)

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

## Summary

| | Count |
| --- | --- |
| Exercises audited | 217 |
| Mapped to their own motion | 217 |
| Mapped by name to a pattern (fallback) | 0 |
| Accurate | 187 |
| Accurate with a stated limit | 18 |
| Corrected in Phase 3 | 12 |
| Instructional fallback | 0 |
| Unresolved | 0 |
| Exercises whose joints and equipment move identically to another exercise | 17 (in 8 groups) |
| With a second camera view | 6 |
| Needing a qualified coach's review before being called validated | 217 (all) |

## Audited by type

An exercise can be in more than one row.

| Type | Exercises | Corrected in Phase 3 | With a stated limit |
| --- | --- | --- | --- |
| Barbell | 44 | 1 | 7 |
| Dumbbell | 43 | 0 | 2 |
| Cable | 18 | 0 | 4 |
| Machine | 14 | 0 | 1 |
| Kettlebell | 8 | 0 | 0 |
| Bodyweight | 70 | 8 | 2 |
| Resistance band | 19 | 0 | 1 |
| Olympic lifting and its derivatives | 5 | 0 | 0 |
| Plyometrics | 13 | 3 | 0 |
| Agility drills | 8 | 4 | 0 |
| Cardiovascular | 31 | 6 | 0 |
| Mobility and stretching | 14 | 0 | 1 |

## Strength

| Exercise | Motion | View | Verdict | Finding and action |
| --- | --- | --- | --- | --- |
| Barbell Back Squat (`back-squat`) | squat | Side | Accurate | Reference demonstration for the Phase 3 standard. Checked on the frames the player draws: bar on the upper back just behind the shoulder joint; bar within 3 cm of mid-foot on a near-vertical path; hip joint below the top of the knee at the bottom; heels down; spine shape constant; hips and knees reach depth together (tests/unit/exercise-reference-lifts.test.ts). Movement unchanged in Phase 3. |
| Barbell Front Squat (`front-squat`) | squat | Side | Accurate with a stated limit | Limit kept from the earlier review: the side view hides the rack position (elbows high, bar on the front of the shoulders). Stated under the animation. |
| Goblet Squat (`goblet-squat`) | squat | Side | Accurate |  |
| Bodyweight Squat (`bodyweight-squat`) | squat | Side | Accurate |  |
| Sit-to-Stand (Chair Squat) (`box-squat-to-chair`) | seatSquat | Side | Accurate |  |
| Leg Press (`leg-press`) | legPress | Side | Accurate |  |
| Conventional Deadlift (`conventional-deadlift`) | pull | Side, Front | Accurate with a stated limit | Reference demonstration for the Phase 3 standard. Checked: plates on the floor, bar over mid-foot by the shins, shoulders just ahead of the bar, near-vertical bar path, back shape constant, lockout tall without leaning back. Limit kept from the earlier review: the figure's proportions put the starting torso on the flatter side of normal. Stated under the animation. |
| Sumo Deadlift (`sumo-deadlift`) | sumoPull | Front | Accurate with a stated limit | Limit kept from the earlier review: the starting torso may be shown lower than many coaches teach. Stated under the animation. |
| Trap Bar Deadlift (`trap-bar-deadlift`) | pull | Side | Accurate |  |
| Romanian Deadlift (`romanian-deadlift`) | pull | Side | Accurate |  |
| Single-Leg Romanian Deadlift (`single-leg-rdl`) | singleLegRdl | Side | Accurate |  |
| Barbell Hip Thrust (`hip-thrust`) | bridge | Side | Accurate |  |
| Glute Bridge (`glute-bridge`) | bridge | Side | Accurate |  |
| Machine Leg Curl (`leg-curl`) | legMachine | Side | Accurate |  |
| Machine Leg Extension (`leg-extension`) | legMachine | Side | Accurate |  |
| Standing Calf Raise (`standing-calf-raise`) | calfRaise | Side | Accurate | Looked like a foot through the floor at thumbnail size; correct when enlarged (toes stay down, heels rise). |
| Dumbbell Walking Lunge (`walking-lunge`) | walkingLungeDrill | Side | Accurate |  |
| Reverse Lunge (`reverse-lunge`) | splitSquat | Side | Accurate |  |
| Bulgarian Split Squat (`bulgarian-split-squat`) | splitSquat | Side | Accurate |  |
| Step-Up (`step-up`) | stepUp | Side | Accurate |  |
| Barbell Bench Press (`bench-press`) | benchPress | Side | Accurate | Reference demonstration for the Phase 3 standard. Checked: lockout over the shoulder joint; the bar lowers to the lower chest, not over the neck; forearms near vertical at the bottom; hands on the bar, hips on the bench and feet flat throughout. Movement unchanged in Phase 3. |
| Dumbbell Bench Press (`dumbbell-bench-press`) | benchPress | Side | Accurate |  |
| Incline Dumbbell Press (`incline-dumbbell-press`) | benchPress | Side | Accurate |  |
| Close-Grip Bench Press (`close-grip-bench-press`) | benchPress | Side | Accurate |  |
| Push-Up (`push-up`) | pushUp | Side | Accurate |  Moves identically to close-grip-push-up. |
| Incline Push-Up (`incline-push-up`) | pushUp | Side | Accurate |  |
| Wall Push-Up (`wall-push-up`) | pushUp | Side | Accurate |  |
| Parallel Bar Dip (`dips`) | dips | Side | Accurate with a stated limit | Limit kept from the earlier review: shoulder position at the bottom deserves a coach's look. Stated under the animation. |
| Standing Overhead Press (`overhead-press`) | overheadPress | Side | Accurate |  |
| Seated Dumbbell Shoulder Press (`seated-dumbbell-shoulder-press`) | overheadPress | Side | Accurate |  |
| Pike Push-Up (`pike-push-up`) | pikePushUp | Side | Accurate | Checked enlarged: hips high, head travels down between the hands. |
| Half-Kneeling Landmine Press (`landmine-press`) | landminePress | Side | Accurate | The athlete is drawn small because the long bar must fit in the picture; the press itself reads correctly. The expanded view helps. |
| Dumbbell Lateral Raise (`lateral-raise`) | frontArms | Front | Accurate |  |
| Cable Triceps Pushdown (`triceps-pushdown`) | armIsolation | Side | Accurate |  |
| Pull-Up (`pull-up`) | pullUp | Side | Accurate with a stated limit | Grip direction cannot be drawn on this figure; the label names it. Stated under the animation. Moves identically to wide-grip-pull-up. |
| Band-Assisted Pull-Up (`band-assisted-pull-up`) | pullUp | Side | Accurate |  |
| Chin-Up (`chin-up`) | pullUp | Side | Accurate with a stated limit | Grip direction cannot be drawn on this figure; the label names it. Stated under the animation. |
| Lat Pulldown (`lat-pulldown`) | latPulldown | Side | Accurate | Reference demonstration for the Phase 3 standard. Checked: thighs under the pad, slight lean back, bar down in front of the face to the upper chest, back up to nearly straight arms (tests/unit/exercise-motion-biomechanics.test.ts). Movement unchanged in Phase 3. Moves identically to wide-grip-lat-pulldown. |
| Bent-Over Barbell Row (`barbell-row`) | row | Side | Accurate |  Moves identically to reverse-grip-barbell-row. |
| One-Arm Dumbbell Row (`one-arm-dumbbell-row`) | row | Side | Accurate |  |
| Seated Cable Row (`seated-cable-row`) | row | Side | Accurate |  |
| Resistance Band Row (`band-row`) | row | Side | Accurate |  |
| Inverted Row (`inverted-row`) | row | Side | Accurate |  Moves identically to reverse-grip-inverted-row. |
| Face Pull (`face-pull`) | row | Side | Accurate |  |
| Band Pull-Apart (`band-pull-apart`) | bandPullApart | Front | Accurate |  |
| Dumbbell Biceps Curl (`dumbbell-curl`) | armIsolation | Side, Front | Accurate | Reference demonstration for the Phase 3 standard. Checked: upper arms stay by the sides, no body swing, elbow travels from nearly straight to the hands near the shoulders, lowering no faster than lifting. Side and front views. Movement unchanged in Phase 3. Moves identically to zottman-curl. |
| Hammer Curl (`hammer-curl`) | armIsolation | Side | Accurate |  |
| Farmer's Carry (`farmers-carry`) | carry | Side | Accurate |  |
| Sandbag Bear-Hug Carry (`sandbag-bear-hug-carry`) | carry | Side | Accurate |  |
| Sandbag to Shoulder (`sandbag-to-shoulder`) | sandbagToShoulder | Side | Accurate |  |
| Dead Hang (`dead-hang`) | pullUp | Side | Accurate |  |
| Paused Bench Press (`paused-bench-press`) | benchPress | Side | Accurate |  |
| Pin Press (Bench) (`pin-press`) | benchPress | Side | Accurate |  |
| Pause Squat (`pause-squat`) | squat | Side | Accurate |  |
| Tempo Squat (`tempo-squat`) | squat | Side | Accurate |  |
| Barbell Box Squat (`box-squat`) | seatSquat | Side | Corrected in Phase 3 | The seated torso was folded almost flat to keep the bar over mid-foot with vertical shins. The lifter now sits back to the box with the chest up (about 45 degrees of lean, measured 44), shins near vertical (16 degrees), and the bar staying over the foot between mid-foot and heel. |
| Deficit Deadlift (`deficit-deadlift`) | pull | Side | Accurate |  |
| Block Pull (Rack Pull) (`block-pull`) | pull | Side | Accurate |  |
| Barbell Good Morning (`good-morning`) | goodMorning | Side | Accurate |  |
| Log Clean & Press (`log-press`) | overheadPress | Side | Accurate |  |
| Yoke Carry (`yoke-carry`) | carry | Side | Accurate |  |
| Atlas Stone Load (`atlas-stone-load`) | loadObject | Side | Accurate |  |
| Cable Chest Fly (`cable-chest-fly`) | frontArms | Front | Accurate with a stated limit | Redrawn after the owner's review of 2026-12-03 (the hands were hard to find): the arms are now drawn with depth, the hands hold visible handles and finish together. Stated under the animation: "Seen from the front, the arms come toward you as they close, so they look shorter at the squeeze: the hands finish together at arm's length in front of the lower chest, not against it." |
| Rear Delt Fly (`rear-delt-fly`) | rearDeltFly | Side, Front | Accurate |  |
| Overhead Triceps Extension (`overhead-triceps-extension`) | armIsolation | Side | Accurate |  |
| Axle Clean & Press (`axle-clean-and-press`) | overheadPress | Side | Accurate |  |
| One-Arm Dumbbell Push Press (`one-arm-dumbbell-push-press`) | overheadPress | Side | Accurate |  |
| Farmer's Walk (Strongman Handles) (`strongman-farmers-walk`) | carry | Side | Accurate |  |
| Trap Bar Carry (`trap-bar-carry`) | carry | Side | Accurate |  |
| Keg Carry (`keg-carry`) | carry | Side | Accurate |  |
| Zercher Carry (`zercher-carry`) | carry | Side | Accurate |  |
| Zercher Squat (`zercher-squat`) | squat | Side | Accurate |  |
| Heavy Sled Drag (`sled-drag`) | carry | Side | Accurate |  |
| Arm-Over-Arm Sled Pull (`arm-over-arm-sled-pull`) | armOverArmSledPull | Side | Accurate | The athlete is drawn small because the rope and sled must fit in the picture; the pull reads correctly. The expanded view helps. |
| Sandbag Load to Platform (`sandbag-load-over-bar`) | loadObject | Side | Accurate |  |
| Neck Isometrics (4-Way) (`neck-isometrics`) | coreMove | Side, Front | Corrected in Phase 3 | Both hands were drawn on the head at once and the near forearm crossed the face. Now one hand presses at a time (forehead, then the back of the head) with the face clear, and a second, front view shows the two side presses. |
| Banded Neck Flexion & Extension (`band-neck-training`) | coreMove | Side | Accurate |  |
| Nordic Hamstring Curl (`nordic-hamstring-curl`) | nordic | Side | Accurate |  |
| Band External Rotation (`band-external-rotation`) | frontArms | Front | Accurate |  |
| Hack Squat (Machine) (`hack-squat`) | hackSquat | Side | Accurate |  |
| Machine Chest Press (`machine-chest-press`) | machineChestPress | Side | Accurate |  |
| Chest-Supported Row (`chest-supported-row`) | row | Side | Accurate |  |
| Straight-Arm Pulldown (`straight-arm-pulldown`) | straightArmPulldown | Side | Accurate |  |
| Cable Lateral Raise (`cable-lateral-raise`) | frontArms | Front | Accurate |  |
| Incline Dumbbell Curl (`incline-dumbbell-curl`) | armIsolation | Side | Accurate |  |
| Seated Leg Curl (`seated-leg-curl`) | legMachine | Side | Accurate |  |
| Seated Calf Raise (`seated-calf-raise`) | calfRaise | Side | Accurate |  |
| Hip Abduction (Machine or Band) (`hip-abduction`) | hipAbduction | Front | Accurate |  |
| Back Extension (45° Hyperextension) (`back-extension`) | backExtension | Side | Accurate |  |
| Incline Barbell Bench Press (`incline-barbell-bench-press`) | benchPress | Side | Accurate |  |
| Tempo Bench Press (`tempo-bench-press`) | benchPress | Side | Accurate |  |
| Dumbbell Squeeze Press (`dumbbell-squeeze-press`) | benchPress | Side | Accurate |  |
| Tempo Push-Up (`tempo-push-up`) | pushUp | Side | Accurate |  |
| Dumbbell Fly (`dumbbell-fly`) | dumbbellFly | Side, Above | Accurate |  |
| Incline Dumbbell Fly (`incline-dumbbell-fly`) | dumbbellFly | Side, Above | Accurate |  |
| Decline Barbell Bench Press (`decline-bench-press`) | declineBenchPress | Side | Accurate |  |
| Decline Dumbbell Press (`decline-dumbbell-press`) | declineBenchPress | Side | Accurate |  |
| Knee Push-Up (`knee-push-up`) | kneePushUp | Side | Accurate |  |
| Close-Grip Push-Up (`close-grip-push-up`) | pushUp | Side | Accurate with a stated limit | Stated under the animation: "Hand width is hidden from the side: the hands are directly under the shoulders, closer together than in a standard push-up, with the elbows brushing the ribs." Moves identically to push-up. |
| EZ-Bar Skull Crusher (`ez-bar-skull-crusher`) | lyingTricepsExtension | Side | Accurate |  |
| Dumbbell Lying Triceps Extension (`dumbbell-lying-triceps-extension`) | lyingTricepsExtension | Side | Accurate |  |
| Dumbbell Triceps Kickback (`dumbbell-kickback`) | dumbbellKickback | Side | Accurate |  |
| Bench Dip (`bench-dip`) | benchDip | Side | Accurate |  |
| Wide-Grip Pull-Up (`wide-grip-pull-up`) | pullUp | Side | Accurate with a stated limit | Stated under the animation: "Grip width is hidden from the side: the hands are well outside shoulder width, so the elbows travel out to the sides rather than forward." Moves identically to pull-up. |
| Band-Assisted Chin-Up (`band-assisted-chin-up`) | pullUp | Side | Accurate |  |
| Wide-Grip Lat Pulldown (`wide-grip-lat-pulldown`) | latPulldown | Side | Accurate with a stated limit | Stated under the animation: "Grip width is hidden from the side: the hands are out on the angled ends of the bar, well outside shoulder width." Moves identically to lat-pulldown. |
| Bent-Over Dumbbell Row (`dumbbell-bent-over-row`) | row | Side | Accurate |  |
| Reverse-Grip Barbell Row (`reverse-grip-barbell-row`) | row | Side | Accurate with a stated limit | Stated under the animation: "The figure cannot show which way the palms face: here the grip is underhand (palms facing forward), which keeps the elbows closer to the sides." Moves identically to barbell-row. |
| Bent-Over Band Row (`bent-over-band-row`) | row | Side | Accurate |  |
| Standing Cable Row (`standing-cable-row`) | standingCableRow | Side | Accurate |  |
| Reverse-Grip Inverted Row (`reverse-grip-inverted-row`) | row | Side | Accurate with a stated limit | Stated under the animation: "The figure cannot show which way the palms face: here the grip is underhand (palms facing you)." Moves identically to inverted-row. |
| Barbell Curl (`barbell-curl`) | armIsolation | Side | Accurate |  Moves identically to ez-bar-curl, reverse-grip-curl. |
| EZ-Bar Curl (`ez-bar-curl`) | armIsolation | Side | Accurate with a stated limit | Stated under the animation: "The bar is drawn straight: an EZ bar's angled grips, which turn the wrists slightly inward, are not shown." Moves identically to barbell-curl, reverse-grip-curl. |
| Cable Biceps Curl (`cable-curl`) | armIsolation | Side | Accurate |  Moves identically to cable-rope-hammer-curl. |
| Resistance Band Biceps Curl (`band-curl`) | armIsolation | Side | Accurate |  |
| Zottman Curl (`zottman-curl`) | armIsolation | Side | Accurate with a stated limit | Stated under the animation: "The forearm turn is not drawn: curl up with the palms up, turn the palms down at the top, and lower slowly with the palms down." Moves identically to dumbbell-curl. |
| Reverse-Grip Barbell Curl (`reverse-grip-curl`) | armIsolation | Side | Accurate with a stated limit | Stated under the animation: "The figure cannot show which way the palms face: here the grip is overhand (knuckles up) all the way." Moves identically to barbell-curl, ez-bar-curl. |
| Cable Rope Hammer Curl (`cable-rope-hammer-curl`) | armIsolation | Side | Accurate with a stated limit | Stated under the animation: "The rope and the thumbs-up grip are not drawn: hold one rope end in each hand with the palms facing each other throughout." Moves identically to cable-curl. |
| Incline Hammer Curl (`incline-hammer-curl`) | armIsolation | Side | Accurate |  |
| Standing Dumbbell Shoulder Press (`standing-dumbbell-shoulder-press`) | overheadPress | Side | Accurate |  |
| Seated Barbell Shoulder Press (`seated-barbell-shoulder-press`) | overheadPress | Side | Accurate |  |
| Single-Arm Dumbbell Shoulder Press (`single-arm-dumbbell-shoulder-press`) | overheadPress | Side | Accurate |  |
| Seated Single-Arm Dumbbell Shoulder Press (`seated-single-arm-dumbbell-shoulder-press`) | overheadPress | Side | Accurate |  |
| Kettlebell Overhead Press (`kettlebell-overhead-press`) | overheadPress | Side | Accurate |  |
| Dumbbell Push Press (`dumbbell-push-press`) | overheadPress | Side | Accurate |  |
| Strict Log Press (`strict-log-press`) | overheadPress | Side | Accurate |  |
| Dumbbell Front Raise (`dumbbell-front-raise`) | frontRaise | Side | Accurate |  |
| Incline Dumbbell Y-Raise (`incline-y-raise`) | inclineYRaise | Side | Accurate |  |
| Overhead Squat (`overhead-squat`) | squat | Side | Accurate |  |
| Single-Leg Hip Thrust (`single-leg-hip-thrust`) | singleLegHipThrust | Side | Accurate |  |
| Barbell Glute Bridge (`barbell-glute-bridge`) | bridge | Side | Accurate |  |
| Single-Leg Glute Bridge (`single-leg-glute-bridge`) | singleLegBridge | Side | Accurate |  |
| Wall Sit (`wall-sit`) | wallSit | Side | Accurate |  |
| Stiff-Leg Deadlift (`stiff-leg-deadlift`) | pull | Side | Accurate |  |
| Kettlebell Deadlift (`kettlebell-deadlift`) | pull | Side | Accurate |  |
| B-Stance Romanian Deadlift (`b-stance-romanian-deadlift`) | bStanceRdl | Side | Accurate |  |
| Deficit Romanian Deadlift (`deficit-romanian-deadlift`) | pull | Side | Accurate |  |
| Single-Leg Calf Raise (`single-leg-calf-raise`) | singleLegCalfRaise | Side | Accurate |  |

## Conditioning

| Exercise | Motion | View | Verdict | Finding and action |
| --- | --- | --- | --- | --- |
| Kettlebell Swing (`kettlebell-swing`) | kettlebellSwing | Side | Accurate |  |
| Sled Push (`sled-push`) | carry | Side | Accurate |  |
| Medicine Ball Slam (`medicine-ball-slam`) | medBall | Side | Accurate |  |
| Burpee (`burpee`) | burpee | Side | Corrected in Phase 3 | On the kick-back and the jump-in the knees dipped to the floor between the squat and the plank. The legs now open out behind high hips, so the knees pass clear of the floor; the landing from the jump now meets the floor on the balls of the feet instead of being lifted by the floor clamp. |
| Step-Back Burpee (No Jump) (`step-back-burpee`) | burpee | Side | Accurate |  |
| Sprawl (`sprawl`) | burpee | Side | Corrected in Phase 3 | Shares the burpee's kick-back: the knees dipped to the floor on the way out and in. They now pass clear of it. |
| Mountain Climber (`mountain-climber`) | mountainClimber | Side | Accurate |  |
| Bear Crawl (`bear-crawl`) | bearCrawlDrill | Side | Accurate |  |
| Shadowboxing (`shadowboxing`) | boxing | Side | Accurate |  |
| Heavy Bag Rounds (`heavy-bag-rounds`) | boxing | Side | Accurate |  |
| Battle Rope Waves (`battle-rope-waves`) | battleRopes | Side | Accurate |  |
| Lateral Shuffle (`lateral-shuffle`) | lateralShuffleDrill | Front | Corrected in Phase 3 | The sideways travel could not be judged against an empty floor. A cone now stands just outside each end of the travel. The athlete's movement is unchanged. |
| Hip Escape (Shrimp) (`hip-escape`) | coreMove | Front | Accurate |  |
| Acceleration Sprint (`acceleration-sprint`) | gait | Side | Accurate |  |
| Flying Sprint (`flying-sprint`) | gait | Side | Accurate |  |
| 5-10-5 Pro Agility Shuttle (`pro-agility-shuttle`) | proAgilityDrill | Side | Corrected in Phase 3 | Reference demonstration for the Phase 3 standard. Was a small figure shuffling among markers. Now a large athlete followed by the camera, three floor lines with cones, a plant and hand touch at each outer line, turns drawn as a turn of the body, and a plan from above showing the 5-10-5 distances, the route, both touches and the finish. |
| T-Drill (`t-drill`) | tDrill | Front | Corrected in Phase 3 | The T could not be read from the front view alone. A plan from above now shows the four cones, the 10-yard stem, 5 yards each way along the top, the route and all three touches. The athlete's movement is unchanged. |
| Three-Cone (L) Drill (`three-cone-drill`) | threeConeDrill | Side | Corrected in Phase 3 | Was a small figure among three cones that looked as if they stood in one line, with the turns hidden by a fade. Now followed by the camera at a readable size, turning on the spot in full view, with a plan from above showing the L, both 5-yard legs, the route and both hand touches. |
| Agility Ladder Drills (`agility-ladder-drills`) | agilityLadderDrill | Side | Accurate |  |
| Reactive Mirror Drill (`reactive-mirror-drill`) | reactiveMirrorDrill | Front | Accurate |  |
| Posing Practice (`posing-practice`) | frontArms | Front | Accurate |  |

## Plyometric

| Exercise | Motion | View | Verdict | Finding and action |
| --- | --- | --- | --- | --- |
| Push Press (`push-press`) | overheadPress | Side | Accurate |  |
| Medicine Ball Rotational Throw (`medicine-ball-rotational-throw`) | medBallRotationalThrow | Front | Corrected in Phase 3 | The chest stayed square to the camera. It now turns away on the wind-up and through to the wall on the release. |
| Power Clean (`power-clean`) | powerClean | Side | Accurate | Checked enlarged at twelve phases: pull from the floor, extension, catch on the shoulders with the elbows through, stand. |
| Box Jump (`box-jump`) | jump | Side | Accurate |  |
| Broad Jump (`broad-jump`) | jump | Side | Accurate | Checked enlarged: counter-movement, take-off, flight and a landing the legs absorb. |
| A-Skip (`a-skip`) | aSkip | Side | Accurate |  |
| Acceleration Wall Drill (`wall-drill`) | wallDrillStraight | Side | Accurate |  |
| Bounding (`bounding`) | gait | Side | Accurate |  |
| Pogo Jumps (`pogo-jumps`) | jump | Side | Accurate |  |
| Lateral Bound (Skater Jump) (`lateral-bound`) | lateralBoundDrill | Front | Accurate |  |
| Medicine Ball Shot Put Throw (`medicine-ball-shot-put`) | medBallShotPut | Front | Corrected in Phase 3 | The chest stayed square to the camera. It now turns away as the ball is loaded at the shoulder and through as the arm punches out. |
| Medicine Ball Scoop Toss (`medicine-ball-scoop-toss`) | medBallScoopToss | Front | Corrected in Phase 3 | Reference demonstration for the Phase 3 standard. The chest stayed square to the camera through the throw. It now turns away on the load and through toward the target on the release. |
| Trap Bar Jump (`trap-bar-jump`) | jump | Side | Accurate |  |

## Core

| Exercise | Motion | View | Verdict | Finding and action |
| --- | --- | --- | --- | --- |
| Front Plank (`plank`) | pushUp | Side | Accurate |  |
| Side Plank (`side-plank`) | coreMove | Front | Corrected in Phase 3 | The lower foot hovered a few centimetres above the floor. Its outer edge now rests on the floor line. |
| Dead Bug (`dead-bug`) | coreMove | Side | Accurate |  |
| Bird Dog (`bird-dog`) | coreMove | Side | Accurate |  |
| Pallof Press (`pallof-press`) | pallofPress | Front | Accurate with a stated limit | Stated under the animation: "The press travels straight toward the camera, so the arms appear to shorten rather than reach: the hands go from the breastbone to full arm's length in front of the chest." |
| Cable Woodchop (`cable-woodchop`) | coreMove | Front | Accurate |  |
| Hanging Knee Raise (`hanging-knee-raise`) | pullUp | Side | Accurate |  |
| Ab Wheel Rollout (`ab-wheel-rollout`) | coreMove | Side | Accurate |  |
| Suitcase Carry (`suitcase-carry`) | carry | Side | Accurate |  |
| Landmine Rotation (`landmine-rotation`) | landmineRotation | Front | Accurate | Checked enlarged: the bar's arc from hip to hip reads from the front. |
| Copenhagen Plank (`copenhagen-plank`) | coreMove | Front | Accurate |  |
| Kneeling Cable Crunch (`cable-crunch`) | cableCrunch | Side | Accurate |  |
| Crunch (`crunch`) | coreMove | Side | Accurate |  |
| Sit-Up (`sit-up`) | coreMove | Side | Accurate |  |
| Lying Leg Raise (`lying-leg-raise`) | coreMove | Side | Accurate |  |
| High Plank (Straight-Arm Plank) (`high-plank`) | pushUp | Side | Accurate |  |
| Incline Plank (Hands Elevated) (`incline-plank`) | pushUp | Side | Accurate |  |
| Hollow Body Hold (`hollow-body-hold`) | hollowHold | Side | Accurate |  |
| Reverse Crunch (`reverse-crunch`) | reverseCrunch | Side | Accurate |  |
| V-Up (`v-up`) | vUp | Side | Accurate |  |
| Hanging Leg Raise (`hanging-leg-raise`) | hangingLegRaise | Side | Accurate |  |

## Cardio

| Exercise | Motion | View | Verdict | Finding and action |
| --- | --- | --- | --- | --- |
| Jump Rope (`jump-rope`) | jumpRope | Side | Accurate |  |
| Rowing Machine (`rowing-intervals`) | rowing | Side | Accurate |  |
| Air / Stationary Bike (`bike-intervals`) | bike | Side | Accurate |  |
| Brisk / Incline Walk (`brisk-walk`) | gait | Side | Accurate |  |
| Standing March (`standing-march`) | gait | Side | Accurate |  |
| Easy Zone 2 Run (`zone-2-run`) | gait | Side | Accurate |  |
| Run/Walk Intervals (`run-walk-intervals`) | gait | Side | Accurate |  |
| Running Intervals (`running-intervals`) | gait | Side | Accurate |  |
| Stair Climber / Stair Climb (`stair-climb`) | stepUp | Side | Accurate |  |
| Air Bike Sprint (`air-bike-sprint`) | bike | Side | Accurate |  |

## Mobility

| Exercise | Motion | View | Verdict | Finding and action |
| --- | --- | --- | --- | --- |
| Cat-Cow (`cat-cow`) | coreMove | Side | Accurate |  |
| World's Greatest Stretch (`worlds-greatest-stretch`) | coreMove | Side | Accurate |  |
| Thoracic Open Book (`thoracic-open-book`) | coreMove | Front | Accurate with a stated limit | Drawn from above (lying on one side, knees stacked), which can read like a kneeling drill. Stated under the animation. |
| Couch Stretch (`couch-stretch`) | coreMove | Side | Accurate |  |
| Supine Hamstring Stretch (`supine-hamstring-stretch`) | coreMove | Side | Accurate |  |
| Child's Pose (`childs-pose`) | coreMove | Side | Accurate | Looked wrong at thumbnail size; correct when enlarged (hips back over the heels, knees under the chest, arms long). |
| Knee-to-Wall Ankle Mobility (`ankle-knee-to-wall`) | coreMove | Side | Accurate |  |
| Band Shoulder Pass-Through (`band-pass-through`) | coreMove | Side | Accurate |  |
| Deep Squat Hold (`deep-squat-hold`) | coreMove | Side | Accurate |  |
| Figure-Four Glute Stretch (`figure-four-stretch`) | coreMove | Front | Accurate |  |
| Single-Leg Balance (`single-leg-balance`) | coreMove | Side | Accurate |  |
| Standing Quad Stretch (`standing-quad-stretch`) | standingQuadStretch | Side | Accurate |  |
| Half-Kneeling Hip Flexor Stretch (`half-kneeling-hip-flexor-stretch`) | halfKneelingHipFlexor | Side | Accurate |  |
| Wall Calf Stretch (`wall-calf-stretch`) | wallCalfStretch | Side | Accurate |  |
