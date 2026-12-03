/**
 * What an exercise's animated drawing cannot show. The athlete is a 2D figure seen from one side (or from in front):
 * it has no palms to turn, a side view hides how far apart the hands are, and a movement straight toward the camera
 * only shortens the limb. Where that hides the very thing that makes an exercise different from its neighbour, the
 * limit is stated under the animation instead of leaving the drawing to imply something it does not show.
 *
 * Every exercise whose joints and equipment move identically to another exercise's must have an entry here or in
 * EXERCISE_REVIEW_NOTES, except the one variation of each group that the drawing depicts as it is
 * (tests/unit/exercise-drawing-limits.test.ts).
 */
export const EXERCISE_DRAWING_LIMITS: Record<string, string> = {
  "close-grip-push-up": "Hand width is hidden from the side: the hands are directly under the shoulders, closer together than in a standard push-up, with the elbows brushing the ribs.",
  "wide-grip-pull-up": "Grip width is hidden from the side: the hands are well outside shoulder width, so the elbows travel out to the sides rather than forward.",
  "wide-grip-lat-pulldown": "Grip width is hidden from the side: the hands are out on the angled ends of the bar, well outside shoulder width.",
  "reverse-grip-barbell-row": "The figure cannot show which way the palms face: here the grip is underhand (palms facing forward), which keeps the elbows closer to the sides.",
  "reverse-grip-inverted-row": "The figure cannot show which way the palms face: here the grip is underhand (palms facing you).",
  "zottman-curl": "The forearm turn is not drawn: curl up with the palms up, turn the palms down at the top, and lower slowly with the palms down.",
  "ez-bar-curl": "The bar is drawn straight: an EZ bar's angled grips, which turn the wrists slightly inward, are not shown.",
  "reverse-grip-curl": "The figure cannot show which way the palms face: here the grip is overhand (knuckles up) all the way.",
  "cable-rope-hammer-curl": "The rope and the thumbs-up grip are not drawn: hold one rope end in each hand with the palms facing each other throughout.",
  "pallof-press": "The press travels straight toward the camera, so the arms appear to shorten rather than reach: the hands go from the breastbone to full arm's length in front of the chest.",
  "cable-chest-fly": "Seen from the front, the arms come toward you as they close, so they look shorter at the squeeze: the hands finish together at arm's length in front of the lower chest, not against it.",
};
