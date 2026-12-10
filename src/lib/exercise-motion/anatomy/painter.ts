/**
 * The anatomical athlete: one rigged figure (the skeleton in skeleton.ts) drawn as a realistic 2D anatomical
 * illustration. Proportions, silhouettes and muscles are authored once here and in limbs.ts / body.ts, so every
 * exercise shows the same athlete.
 *
 * Layers, back to front. Side view: far leg, far arm, equipment ("far", "mid"), torso and head, near leg, shorts,
 * equipment ("near"), near arm. Front view: legs, equipment, torso, shorts, head, equipment, arms.
 */
import { BODY, armDepthOf, yawShift } from "../skeleton";
import type { Frame, Vec } from "../types";
import type { Highlight } from "../athlete";
import { smooth } from "./geometry";
import { CLOTH_FAR, SHOE_FAR, SHOE_NEAR, SKIN_FAR, SKIN_NEAR, paintItems, type Ctx, type Group, type Item, type LayerFn } from "./paint";
import { arm, leg } from "./limbs";
import { headFront, headSide, shortsFront, shortsSide, torsoFront, torsoSide } from "./body";

function drawSide(ctx: Ctx, f: Frame, layer: LayerFn, hl: Highlight) {
  const p = f.pts;
  // The camera stands a little behind the lifter's near shoulder (CAMERA_YAW in skeleton.ts): the near limbs shift
  // back a little on screen, the far limbs forward; the midline (torso, head) stays.
  const Y = (q: Vec, z: number): Vec => [q[0] + yawShift(z), q[1]];
  const zA = BODY.shoulderHalf;
  const zL = BODY.hipHalf;
  const far = leg(ctx, Y(p.pelvis, -zL), Y(p.kneeL, -zL), Y(p.ankleL, -zL), f.seg.footL, SKIN_FAR, SHOE_FAR, hl, { far: true });
  const near = leg(ctx, Y(p.pelvis, zL), Y(p.kneeR, zL), Y(p.ankleR, zL), f.seg.footR, SKIN_NEAR, SHOE_NEAR, hl);
  const farSleeve: Group = { outline: smooth(far.sleeve), tone: CLOTH_FAR, regions: [{ paint: () => far.sleevePaint(CLOTH_FAR) }] };
  const items: Item[] = [
    far.skin,
    far.shoe,
    farSleeve,
    arm(ctx, Y(p.shoulder, -zA), Y(p.elbowL, -zA), Y(p.handL, -zA), SKIN_FAR, hl, { far: true }),
    { layer: "far" },
    { layer: "mid" },
    torsoSide(ctx, f, hl),
    ...headSide(ctx, f),
    near.skin,
    near.shoe,
    shortsSide(ctx, f, hl, near.sleeve, near.sleevePaint),
    { layer: "near" },
    arm(ctx, Y(p.shoulder, zA), Y(p.elbowR, zA), Y(p.handR, zA), SKIN_NEAR, hl),
  ];
  paintItems(ctx, items, layer);
}

function drawFront(ctx: Ctx, f: Frame, layer: LayerFn, hl: Highlight) {
  const p = f.pts;
  const { torso, P, right } = torsoFront(ctx, f, hl);
  const legs = (["L", "R"] as const).map((s) => leg(ctx, p[`hip${s}`], p[`knee${s}`], p[`ankle${s}`], 0, SKIN_NEAR, SHOE_NEAR, hl, { front: true, flip: s === "R" }));
  const shorts = shortsFront(ctx, P, right, hl, [legs[0]!.sleeve, legs[1]!.sleeve], [legs[0]!.sleevePaint, legs[1]!.sleevePaint]);
  const legItems: Item[] = [legs[0]!.skin, legs[1]!.skin, legs[0]!.shoe, legs[1]!.shoe];
  // Opt-in (MotionDef.armDepth): arms that reach toward the camera are drawn with depth.
  const arms = (["L", "R"] as const).map((s) =>
    arm(ctx, p[`shoulder${s}`], p[`elbow${s}`], p[`hand${s}`], SKIN_NEAR, hl, { front: true, flip: s === "R", depth: f.armDepth ? armDepthOf(f.pose, s) : undefined }),
  );
  const head = headFront(ctx, f);
  // Opt-in (MotionDef.legsInFront): a body seen from above with its thighs raised toward the viewer has its legs, and
  // the shorts over them, in front of the torso.
  const items: Item[] = f.legsInFront
    ? [{ layer: "far" }, { layer: "mid" }, torso, ...head, ...legItems, shorts, { layer: "near" }, ...arms]
    : [{ layer: "far" }, ...legItems, { layer: "mid" }, torso, shorts, ...head, { layer: "near" }, ...arms];
  paintItems(ctx, items, layer);
}

/** Draw the athlete for one frame; `layer` draws the equipment that sits at each depth. */
export function drawAnatomicalAthlete(ctx: Ctx, f: Frame, layer: LayerFn, hl: Highlight = {}) {
  if (f.view === "side") drawSide(ctx, f, layer, hl);
  else drawFront(ctx, f, layer, hl);
}
