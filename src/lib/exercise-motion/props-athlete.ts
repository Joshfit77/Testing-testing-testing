/**
 * Equipment in the "athlete" look: matte black iron and steel with thin gold edges, matching the athlete, seen with
 * the same camera as the athlete (CAMERA_YAW in skeleton.ts). Kinds not redrawn here keep their classic drawing
 * (props.ts). A side-view barbell (barAcross) shows a short length of bar with the plates at both ends beside the
 * lifter and the hands on the bar, instead of one plate face hiding the head and hands.
 */
import { add, armDepthOf, depthScale, landmarkDepth, len, sub, yawShift } from "./skeleton";
import { drawKitProp } from "./props-athlete-kit";
import { drawDrillProp } from "./props-drills";
import type { Frame, PropDef, ResolvedProp, Vec } from "./types";

type Ctx = CanvasRenderingContext2D;

const GOLD = "226,184,96";
const STEEL_HI = "#d6dade";
const STEEL = "#8d939a";
const STEEL_LO = "#3a3e43";
const IRON_HI = "#3c3c3f";
const IRON = "#18181a";
const IRON_LO = "#070707";
const FRAME_HI = "#5a5f66";
const FRAME = "#26282c";
const FRAME_LO = "#0f1012";
const LEATHER_HI = "#3a3a3d";
const LEATHER = "#161618";

function steel(ctx: Ctx, a: Vec, b: Vec) {
  const g = ctx.createLinearGradient(a[0], a[1], b[0], b[1]);
  g.addColorStop(0, STEEL_HI);
  g.addColorStop(0.45, STEEL);
  g.addColorStop(1, STEEL_LO);
  return g;
}

function rrect(ctx: Ctx, x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.arcTo(x + w, y, x + w, y + rr, rr);
  ctx.lineTo(x + w, y + h - rr);
  ctx.arcTo(x + w, y + h, x + w - rr, y + h, rr);
  ctx.lineTo(x + rr, y + h);
  ctx.arcTo(x, y + h, x, y + h - rr, rr);
  ctx.lineTo(x, y + rr);
  ctx.arcTo(x, y, x + rr, y, rr);
  ctx.closePath();
}

/** A steel tube from a to b, shaded across its width. */
function tube(ctx: Ctx, a: Vec, b: Vec, w: number, hi = FRAME_HI, midC = FRAME, lo = FRAME_LO) {
  const d = sub(b, a);
  const L = len(d) || 0.001;
  const n: Vec = [-d[1] / L, d[0] / L];
  const g = ctx.createLinearGradient(a[0] + n[0] * w * 0.5, a[1] + n[1] * w * 0.5, a[0] - n[0] * w * 0.5, a[1] - n[1] * w * 0.5);
  g.addColorStop(0, hi);
  g.addColorStop(0.4, midC);
  g.addColorStop(1, lo);
  ctx.strokeStyle = g;
  ctx.lineWidth = w;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(a[0], a[1]);
  ctx.lineTo(b[0], b[1]);
  ctx.stroke();
}

/** A padded surface from a to b (`thick` cm), leather sheen and a gold piping line along the top. */
function cushion(ctx: Ctx, a: Vec, b: Vec, thick = 8) {
  const d = sub(b, a);
  const L = len(d);
  ctx.save();
  ctx.translate(a[0], a[1]);
  ctx.rotate(Math.atan2(d[1], d[0]));
  rrect(ctx, 0, -thick, L, thick, Math.min(3.5, thick / 2));
  const g = ctx.createLinearGradient(0, 0, 0, -thick);
  g.addColorStop(0, LEATHER_HI);
  g.addColorStop(0.35, LEATHER);
  g.addColorStop(1, "#050505");
  ctx.fillStyle = g;
  ctx.fill();
  ctx.strokeStyle = "rgba(0,0,0,0.7)";
  ctx.lineWidth = 0.4;
  ctx.stroke();
  ctx.strokeStyle = `rgba(${GOLD},0.5)`;
  ctx.lineWidth = 0.35;
  ctx.beginPath();
  ctx.moveTo(2, -1.2);
  ctx.lineTo(L - 2, -1.2);
  ctx.stroke();
  ctx.restore();
}

/** A round iron plate face-on: raised rim, recessed face, inner ring, steel hub. */
export function plateFace(ctx: Ctx, c: Vec, r: number, hub = 2.6) {
  // hub 0: the face away from the viewer (no sleeve end showing).
  // Flat iron (no sheen): the face, a darker recessed centre, crisp rings.
  ctx.fillStyle = IRON;
  ctx.beginPath();
  ctx.arc(c[0], c[1], r, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = IRON_LO;
  ctx.beginPath();
  ctx.arc(c[0], c[1], r * 0.58, 0, Math.PI * 2);
  ctx.fill();
  // Raised rim: a lighter band with a gold edge.
  ctx.strokeStyle = "rgba(255,255,255,0.07)";
  ctx.lineWidth = r * 0.14;
  ctx.beginPath();
  ctx.arc(c[0], c[1], r * 0.9, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = `rgba(${GOLD},0.8)`;
  ctx.lineWidth = Math.max(0.45, r * 0.03);
  ctx.beginPath();
  ctx.arc(c[0], c[1], r - 0.2, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = `rgba(${GOLD},0.28)`;
  ctx.lineWidth = 0.35;
  ctx.beginPath();
  ctx.arc(c[0], c[1], r * 0.58, 0, Math.PI * 2);
  ctx.stroke();
  // Hub: the sleeve's end with a collar.
  if (hub <= 0) return;
  ctx.fillStyle = steel(ctx, [c[0] + hub, c[1] + hub], [c[0] - hub, c[1] - hub]);
  ctx.beginPath();
  ctx.arc(c[0], c[1], hub, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = STEEL_LO;
  ctx.lineWidth = 0.3;
  ctx.stroke();
}

const COLLAR = 66; // bar centre to the inner collar (cm)
const PLATE_T = 5; // plate thickness (cm)
/** Perspective: the near plates are closer to the camera than the lifter, the far ones farther (camera about 4 m away). */
const NEAR_SCALE = 1.08;
const FAR_SCALE = 0.86;
/** Opacity of the near plates' iron where they would hide the lifter's head or arms (see plateCover). */
const GHOST_IRON = 0;

/** Distance from p to the segment a–b. */
function segDist(p: Vec, a: Vec, b: Vec): number {
  const d = sub(b, a);
  const L2 = d[0] * d[0] + d[1] * d[1] || 1e-9;
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * d[0] + (p[1] - a[1]) * d[1]) / L2));
  return len([p[0] - a[0] - t * d[0], p[1] - a[1] - t * d[1]]);
}

/**
 * How much a side-view bar's near plates (centred at `c`, radius `r`) cover the lifter's head or upper arms: 0 when they
 * are clear of them (a deadlift, a row: the plates at the shins, thighs or belly look as before), rising smoothly to 1 as
 * they come over the face, the head or an arm (a front rack, a Zercher cradle, a press at the shoulders, a bar on the
 * traps, a bench press at the chest). A continuous function of the pose, so the plates never flick between looks.
 */
function plateCover(f: Frame, c: Vec, r: number): number {
  const P = f.pts;
  const arm = (s: "L" | "R") => {
    const dx = yawShift(landmarkDepth(`elbow${s}`));
    return r + 5.5 - segDist(c, [P.shoulder[0] + dx, P.shoulder[1]], [P[`elbow${s}`][0] + dx, P[`elbow${s}`][1]]);
  };
  // The head as a capsule from its centre to the face (the profile, nose and brow), so a face looking up from a bench
  // counts as well as one looking ahead.
  const head = r + 11 - segDist(c, P.head, P.foreheadFront);
  const depth = Math.max(head, arm("L"), arm("R"));
  const t = Math.max(0, Math.min(1, (depth - 1) / 10));
  return t * t * (3 - 2 * t);
}

let scratch: HTMLCanvasElement | null = null;

/**
 * Paint `draw` as one layer at opacity `alpha` (group opacity: overlapping parts don't add up), using a scratch canvas
 * over the world box `box` = [x0, y0, x1, y1]. Falls back to drawing directly where there is no DOM canvas.
 */
function groupAlpha(ctx: Ctx, box: [number, number, number, number], alpha: number, draw: (c: Ctx) => void) {
  if (typeof document === "undefined" || typeof ctx.getTransform !== "function") {
    const g = ctx.globalAlpha;
    ctx.globalAlpha = g * alpha;
    draw(ctx);
    ctx.globalAlpha = g;
    return;
  }
  const m = ctx.getTransform();
  const xs: number[] = [];
  const ys: number[] = [];
  for (const x of [box[0], box[2]])
    for (const y of [box[1], box[3]]) {
      xs.push(m.a * x + m.c * y + m.e);
      ys.push(m.b * x + m.d * y + m.f);
    }
  const x0 = Math.floor(Math.min(...xs)) - 2;
  const y0 = Math.floor(Math.min(...ys)) - 2;
  const w = Math.min(4096, Math.ceil(Math.max(...xs)) + 2 - x0);
  const h = Math.min(4096, Math.ceil(Math.max(...ys)) + 2 - y0);
  if (w <= 0 || h <= 0) return;
  scratch ??= document.createElement("canvas");
  if (scratch.width < w) scratch.width = w;
  if (scratch.height < h) scratch.height = h;
  const o = scratch.getContext("2d");
  if (!o) return;
  o.setTransform(1, 0, 0, 1, 0, 0);
  o.clearRect(0, 0, w, h);
  o.setTransform(m.a, m.b, m.c, m.d, m.e - x0, m.f - y0);
  o.globalAlpha = 1;
  o.lineJoin = ctx.lineJoin;
  draw(o);
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha *= alpha;
  ctx.drawImage(scratch, 0, 0, w, h, x0, y0, w, h);
  ctx.restore();
}

/**
 * One half of a barbell, seen with the athlete look's camera (CAMERA_YAW): the bar from its middle (on the traps, in
 * the hands, on the chest) out to the collar, two plates and the sleeve's end. The hands, shifted by the same camera
 * (a shoulder-width grip), land on it. `side` +1 is the half toward the viewer (drawn before the near arm, so the hand
 * closes over the bar), -1 the far half (drawn behind the athlete). Parts are painted far to near.
 * `ghost` (0..1, near half only): how see-through the near plates are drawn — where they would hide the lifter's head or
 * arms the iron is dimmed as one layer (the head, the rack or the cradle shows through) and the gold rim stays crisp, so
 * it still reads as a loaded plate. `shaftW`: the bar's thickness (cm; an axle is thicker).
 */
function barAcross(ctx: Ctx, at: Vec, r0: number, side: 1 | -1, ghost = 0, shaftW = 2.6) {
  const sc = side > 0 ? NEAR_SCALE : FAR_SCALE;
  const P = (z: number): Vec => [at[0] + yawShift(z * side) * sc, at[1]];
  const r = r0 * sc;
  const shadow = side > 0 ? 0 : 0.5;
  const line = (a: Vec, b: Vec, w: number, cap: CanvasLineCap) => {
    ctx.strokeStyle = steel(ctx, [a[0], a[1] + w / 2], [a[0], a[1] - w / 2]);
    ctx.lineWidth = w;
    ctx.lineCap = cap;
    ctx.beginPath();
    ctx.moveTo(a[0], a[1]);
    ctx.lineTo(b[0], b[1]);
    ctx.stroke();
    if (shadow) {
      ctx.strokeStyle = `rgba(0,0,0,${shadow})`;
      ctx.stroke();
    }
  };
  // A plate between depths z0 and z1 (outward from the centre): its rim band, then the face toward the viewer.
  const plate = (c: Ctx, z0: number, z1: number) => {
    const a = P(z0);
    const b = P(z1);
    const d = sub(b, a);
    const L = len(d) || 0.001;
    const n: Vec = [-d[1] / L, d[0] / L];
    const band = new Path2D();
    band.moveTo(a[0] + n[0] * r, a[1] + n[1] * r);
    band.lineTo(b[0] + n[0] * r, b[1] + n[1] * r);
    band.lineTo(b[0] - n[0] * r, b[1] - n[1] * r);
    band.lineTo(a[0] - n[0] * r, a[1] - n[1] * r);
    band.closePath();
    band.arc(a[0], a[1], r, 0, Math.PI * 2);
    band.moveTo(b[0] + r, b[1]);
    band.arc(b[0], b[1], r, 0, Math.PI * 2);
    c.fillStyle = IRON_LO;
    c.fill(band, "nonzero");
    // The face the viewer sees: the outer one on the near half, the inner one on the far half.
    const face = side > 0 ? b : a;
    plateFace(c, face, r, side > 0 ? 2.6 * sc : 0);
    if (shadow) {
      c.fillStyle = `rgba(0,0,0,${shadow})`;
      c.beginPath();
      c.arc(face[0], face[1], r + 0.3, 0, Math.PI * 2);
      c.fill();
    }
  };
  const shaft = () => line(at, P(COLLAR), shaftW * sc, "round");
  const sleeve = () => line(P(COLLAR + 2 * PLATE_T), P(COLLAR + 2 * PLATE_T + 9), 4.2 * sc, "butt");
  if (side > 0) {
    shaft();
    const plates = (c: Ctx) => {
      plate(c, COLLAR, COLLAR + PLATE_T);
      plate(c, COLLAR + PLATE_T, COLLAR + 2 * PLATE_T);
    };
    if (ghost > 0) {
      const a = P(COLLAR);
      const b = P(COLLAR + 2 * PLATE_T);
      const iron = 1 - ghost * (1 - GHOST_IRON);
      if (iron > 0.01) groupAlpha(ctx, [Math.min(a[0], b[0]) - r - 1, at[1] - r - 1, Math.max(a[0], b[0]) + r + 1, at[1] + r + 1], iron, plates);
      // Where the plates would hide the lifter they are drawn as a cutaway: crisp outline rings only, nothing see-through.
      ctx.lineWidth = Math.max(0.6, r * 0.04);
      ctx.strokeStyle = `rgba(${GOLD},${0.95 * ghost})`;
      ctx.beginPath();
      ctx.arc(b[0], b[1], r - 0.2, 0, Math.PI * 2);
      ctx.stroke();
      ctx.lineWidth = 0.4;
      ctx.strokeStyle = `rgba(${GOLD},${0.5 * ghost})`;
      ctx.beginPath();
      ctx.arc(b[0], b[1], r * 0.58, 0, Math.PI * 2);
      ctx.stroke();
    } else plates(ctx);
    sleeve();
  } else {
    sleeve();
    plate(ctx, COLLAR + PLATE_T, COLLAR + 2 * PLATE_T);
    plate(ctx, COLLAR, COLLAR + PLATE_T);
    shaft();
  }
}

/**
 * A barbell seen from the front (sumo deadlift): the bar runs across the picture with the plates edge-on outside the
 * hands. Thick iron plates with a gold rim and a lit edge, collars, and the steel bar shaded across its thickness.
 */
function barFront(ctx: Ctx, c: Vec, r: number) {
  const [x, y] = c;
  // Shaft: dark brushed steel, lit along its upper edge (the long bar read as a bright white line in full steel), knurled
  // in the middle third.
  ctx.lineCap = "butt";
  const sg = ctx.createLinearGradient(x, y + 1.5, x, y - 1.5);
  sg.addColorStop(0, "#767c83");
  sg.addColorStop(0.45, "#4a4f55");
  sg.addColorStop(1, "#1d2024");
  ctx.strokeStyle = sg;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(x - 64, y);
  ctx.lineTo(x + 64, y);
  ctx.stroke();
  ctx.strokeStyle = "rgba(214,218,222,0.3)";
  ctx.lineWidth = 0.4;
  ctx.beginPath();
  ctx.moveTo(x - 63, y + 0.9);
  ctx.lineTo(x + 63, y + 0.9);
  ctx.stroke();
  ctx.strokeStyle = "rgba(0,0,0,0.3)";
  ctx.lineWidth = 0.35;
  for (let k = -20; k <= 20; k += 2.2) {
    ctx.beginPath();
    ctx.moveTo(x + k, y - 1.2);
    ctx.lineTo(x + k + 1, y + 1.2);
    ctx.stroke();
  }
  for (const k of [-1, 1]) {
    // Sleeve, collar (steel with a gold edge, as on the side-view bar), then two plates a side, the inner one first.
    ctx.strokeStyle = steel(ctx, [x, y + 2.1], [x, y - 2.1]);
    ctx.lineWidth = 4.2;
    ctx.beginPath();
    ctx.moveTo(x + k * 62, y);
    ctx.lineTo(x + k * 112, y);
    ctx.stroke();
    ctx.fillStyle = "rgba(0,0,0,0.35)";
    ctx.fillRect(x + k * 97 - 0.5, y - 2.1, 1, 4.2);
    rrect(ctx, x + k * 63.4 - 1.8, y - 3.6, 3.6, 7.2, 0.9);
    ctx.fillStyle = steel(ctx, [x, y + 3.6], [x, y - 3.6]);
    ctx.fill();
    ctx.strokeStyle = `rgba(${GOLD},0.45)`;
    ctx.lineWidth = 0.3;
    ctx.stroke();
    for (let i = 0; i < 2; i++) {
      // Iron plate edge-on: its rim is lit from above (the key light) and falls into shadow below, with the gold edge
      // of each face, like the plate faces on the side-view bar.
      const px = x + k * (68.2 + i * 6.4);
      const t = 6;
      rrect(ctx, px - t / 2, y - r, t, 2 * r, 2.2);
      const g = ctx.createLinearGradient(px, y + r, px, y - r);
      g.addColorStop(0, "#3a3a3e");
      g.addColorStop(0.18, "#56565b");
      g.addColorStop(0.5, "#2b2b2e");
      g.addColorStop(1, IRON_LO);
      ctx.fillStyle = g;
      ctx.fill();
      const side = ctx.createLinearGradient(px - t / 2, y, px + t / 2, y);
      side.addColorStop(0, "rgba(0,0,0,0.35)");
      side.addColorStop(0.35, "rgba(0,0,0,0)");
      side.addColorStop(0.7, "rgba(255,255,255,0.05)");
      side.addColorStop(1, "rgba(0,0,0,0.3)");
      ctx.fillStyle = side;
      ctx.fill();
      ctx.strokeStyle = `rgba(${GOLD},0.8)`;
      ctx.lineWidth = 0.5;
      ctx.stroke();
      // Raised rim lips at the top and bottom of the plate, and the hub band where it meets the sleeve.
      ctx.strokeStyle = "rgba(255,255,255,0.1)";
      ctx.lineWidth = 1.2;
      for (const s of [1, -1]) {
        ctx.beginPath();
        ctx.moveTo(px - t / 2 + 0.8, y + s * (r - 2.2));
        ctx.lineTo(px + t / 2 - 0.8, y + s * (r - 2.2));
        ctx.stroke();
      }
      ctx.strokeStyle = `rgba(${GOLD},0.28)`;
      ctx.lineWidth = 0.35;
      ctx.beginPath();
      ctx.moveTo(px - t / 2 + 0.6, y + r * 0.58);
      ctx.lineTo(px + t / 2 - 0.6, y + r * 0.58);
      ctx.moveTo(px - t / 2 + 0.6, y - r * 0.58);
      ctx.lineTo(px + t / 2 - 0.6, y - r * 0.58);
      ctx.stroke();
    }
  }
}

/**
 * A training mat lying on the floor, seen from above or from a raised camera: a dark graphite rubber surface with rounded
 * corners, a gold edge and faint ridges along its length (`at` = centre, `w` × `h` on screen, `angle` degrees).
 * `seams` > 0: the joins of floor tiles across it every `seams` cm of world x (so a drill that travels a whole number
 * of tiles per loop moves over the floor seamlessly).
 */
function floorMat(ctx: Ctx, c: Vec, w: number, h: number, angle = 0, seams = 0) {
  ctx.save();
  ctx.translate(c[0], c[1]);
  ctx.rotate((angle * Math.PI) / 180);
  rrect(ctx, -w / 2, -h / 2, w, h, Math.min(6, h / 4));
  const g = ctx.createLinearGradient(0, h / 2, 0, -h / 2);
  g.addColorStop(0, "#24221f");
  g.addColorStop(0.5, "#1a1917");
  g.addColorStop(1, "#121110");
  ctx.fillStyle = g;
  ctx.fill();
  ctx.strokeStyle = `rgba(${GOLD},0.5)`;
  ctx.lineWidth = 0.6;
  ctx.stroke();
  ctx.clip();
  ctx.strokeStyle = "rgba(255,255,255,0.025)";
  ctx.lineWidth = 0.8;
  for (let y = -h / 2 + 6; y < h / 2 - 3; y += 6) {
    ctx.beginPath();
    ctx.moveTo(-w / 2 + 3, y);
    ctx.lineTo(w / 2 - 3, y);
    ctx.stroke();
  }
  if (seams > 0) {
    ctx.strokeStyle = "rgba(0,0,0,0.4)";
    ctx.lineWidth = 0.7;
    for (let x = Math.ceil((c[0] - w / 2) / seams) * seams; x < c[0] + w / 2; x += seams) {
      ctx.beginPath();
      ctx.moveTo(x - c[0], -h / 2);
      ctx.lineTo(x - c[0], h / 2);
      ctx.stroke();
    }
  }
  rrect(ctx, -w / 2 + 3, -h / 2 + 3, w - 6, h - 6, Math.min(4, h / 5));
  ctx.strokeStyle = `rgba(${GOLD},0.12)`;
  ctx.lineWidth = 0.4;
  ctx.stroke();
  ctx.restore();
}

/** Screen shift of a prop with the athlete look's camera: it follows the depth of the landmark it is anchored to. */
export function propShift(def: PropDef): number {
  const lm = def.follow ?? (typeof def.at === "object" && !Array.isArray(def.at) ? def.at.lm : undefined);
  return lm ? yawShift(landmarkDepth(lm)) : 0;
}

/** Round-plate dumbbell. End-on: a plate face (supinated / pronated grip seen from the side). Profile: handle and plates. */
function dumbbell(ctx: Ctx, c: Vec, orient: string | undefined, axisDeg: number, size = 1) {
  if (orient === "end" || !orient) {
    plateFace(ctx, c, 9.6 * size, 2.0 * size);
    return;
  }
  ctx.save();
  ctx.translate(c[0], c[1]);
  ctx.rotate((axisDeg * Math.PI) / 180);
  const hw = 6.5 * size;
  ctx.fillStyle = steel(ctx, [0, 1.6], [0, -1.6]);
  ctx.fillRect(-hw - 1, -1.5, (hw + 1) * 2, 3);
  for (const sgn of [-1, 1]) {
    const x = sgn > 0 ? hw : -hw - 5.2 * size;
    rrect(ctx, x, -9.6 * size, 5.2 * size, 19.2 * size, 2.4 * size);
    const g = ctx.createLinearGradient(x, 0, x + 5.2 * size, 0);
    g.addColorStop(0, IRON_HI);
    g.addColorStop(0.5, IRON);
    g.addColorStop(1, IRON_LO);
    ctx.fillStyle = g;
    ctx.fill();
    ctx.strokeStyle = `rgba(${GOLD},0.7)`;
    ctx.lineWidth = 0.4;
    ctx.stroke();
  }
  ctx.restore();
}

function rack(ctx: Ctx, at: Vec, pinsH?: number) {
  const x = at[0];
  const H = 220;
  // Base, two uprights (near and far, offset for depth), J-hook, safety arm.
  tube(ctx, [x - 34, 2], [x + 34, 2], 4);
  for (const [dx, w, dark] of [[-6, 6.5, true], [0, 7.5, false]] as const) {
    ctx.fillStyle = dark ? FRAME_LO : FRAME;
    const g = ctx.createLinearGradient(x + dx - w / 2, 0, x + dx + w / 2, 0);
    g.addColorStop(0, dark ? "#202226" : FRAME_HI);
    g.addColorStop(0.45, dark ? "#141518" : FRAME);
    g.addColorStop(1, FRAME_LO);
    ctx.fillStyle = g;
    ctx.fillRect(x + dx - w / 2, 0, w, H);
    if (!dark) for (let y = 30; y < H - 8; y += 5.5) {
      ctx.fillStyle = "#050506";
      ctx.beginPath();
      ctx.arc(x + dx, y, 0.85, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.strokeStyle = `rgba(${GOLD},0.35)`;
  ctx.lineWidth = 0.3;
  ctx.strokeRect(x - 3.75, 0, 7.5, H);
  ctx.strokeStyle = "#2c2e33";
  ctx.lineWidth = 2.4;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(x + 3.75, at[1]);
  ctx.lineTo(x + 10, at[1]);
  ctx.lineTo(x + 10.5, at[1] + 4.5);
  ctx.stroke();
  if (pinsH) tube(ctx, [x - 42, pinsH], [x + 42, pinsH], 3);
}

function cableTower(ctx: Ctx, at: Vec, h: number) {
  const x = at[0];
  // Frame: two posts, top beam; weight stack on guide rods; pulley wheels top and bottom.
  tube(ctx, [x - 14, 0], [x - 14, h], 4.5);
  tube(ctx, [x + 14, 0], [x + 14, h], 4.5);
  tube(ctx, [x - 16, h], [x + 16, h], 4.5);
  tube(ctx, [x - 22, 1.5], [x + 22, 1.5], 3.5);
  tube(ctx, [x - 5, 6], [x - 5, h - 8], 0.9, STEEL_HI, STEEL, STEEL_LO);
  tube(ctx, [x + 5, 6], [x + 5, h - 8], 0.9, STEEL_HI, STEEL, STEEL_LO);
  for (let i = 0; i < 12; i++) {
    const y = 6 + i * 4.6;
    rrect(ctx, x - 9.5, y, 19, 4.1, 0.8);
    const g = ctx.createLinearGradient(x - 9.5, y + 4, x + 9.5, y);
    g.addColorStop(0, IRON_HI);
    g.addColorStop(0.6, IRON);
    g.addColorStop(1, IRON_LO);
    ctx.fillStyle = g;
    ctx.fill();
    ctx.strokeStyle = `rgba(${GOLD},${i === 11 ? 0.7 : 0.25})`;
    ctx.lineWidth = 0.3;
    ctx.stroke();
  }
  tube(ctx, [x, 61], [x, h - 6], 0.6, STEEL_HI, STEEL, STEEL_LO);
}

function pulley(ctx: Ctx, c: Vec, r = 4.2) {
  const g = ctx.createRadialGradient(c[0] + r * 0.3, c[1] + r * 0.3, 0.3, c[0], c[1], r);
  g.addColorStop(0, "#4a4d52");
  g.addColorStop(1, "#111214");
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(c[0], c[1], r, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = `rgba(${GOLD},0.6)`;
  ctx.lineWidth = 0.35;
  ctx.stroke();
  ctx.fillStyle = steel(ctx, [c[0] + 1, c[1] + 1], [c[0] - 1, c[1] - 1]);
  ctx.beginPath();
  ctx.arc(c[0], c[1], r * 0.3, 0, Math.PI * 2);
  ctx.fill();
}

/**
 * A stirrup handle in a fist, seen with the cable running off to one side of the picture (a front-view fly): the grip
 * bar across the cable's line, showing at both sides of the fist that closes over its middle, the two straps from its
 * ends meeting at the swivel, and the cable from there to the pulley. Drawn over the athlete, since a cable to a hand
 * held out in front of the body passes in front of that arm. `s`: the hand's size on screen (depthScale); `along`: how
 * much of the stirrup's length shows (a cable that also runs away from the camera is seen shortened).
 */
function stirrupTo(ctx: Ctx, from: Vec, to: Vec, s: number, along: number) {
  const d = sub(from, to);
  const L = len(d) || 0.001;
  const u: Vec = [d[0] / L, d[1] / L];
  const n: Vec = [-u[1], u[0]];
  const apex = add(to, u, Math.min(L * 0.5, 11.5 * s * along));
  ctx.strokeStyle = "#c3c8ce";
  ctx.lineWidth = 0.55;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(from[0], from[1]);
  ctx.lineTo(apex[0], apex[1]);
  ctx.stroke();
  pulley(ctx, from);
  const half = 6.6 * s;
  const ends = [add(to, n, half), add(to, n, -half)] as const;
  // The straps, each from an end of the bar to the swivel.
  for (const pass of [0, 1]) {
    ctx.strokeStyle = pass ? `rgba(${GOLD},0.45)` : "#1c1d21";
    ctx.lineWidth = (pass ? 0.25 : 0.95) * s;
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(ends[0][0], ends[0][1]);
    ctx.lineTo(apex[0], apex[1]);
    ctx.lineTo(ends[1][0], ends[1][1]);
    ctx.stroke();
  }
  // The grip bar's two ends, beside the fist.
  for (const k of [1, -1]) tube(ctx, add(to, n, k * 4.6 * s), add(to, n, k * (half + 0.3 * s)), 2.0 * s);
  // The swivel the cable clips to.
  ctx.fillStyle = "#1c1d21";
  ctx.beginPath();
  ctx.arc(apex[0], apex[1], 1.15 * s, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = `rgba(${GOLD},0.6)`;
  ctx.lineWidth = 0.3;
  ctx.stroke();
}

/** Steel cable from a pulley to a handle held in the hands (a D-handle). */
function cableTo(ctx: Ctx, from: Vec, to: Vec, handle: "d" | "v" | "rope" | "none" = "d") {
  ctx.strokeStyle = "#c3c8ce";
  ctx.lineWidth = 0.55;
  ctx.beginPath();
  ctx.moveTo(from[0], from[1]);
  ctx.lineTo(to[0], to[1]);
  ctx.stroke();
  pulley(ctx, from);
  if (handle === "none") return;
  // The handle hangs from the cable's end through the fist.
  const d = sub(to, from);
  const L = len(d) || 0.001;
  const u: Vec = [d[0] / L, d[1] / L];
  const n: Vec = [-u[1], u[0]];
  const c0 = add(to, u, -3.6);
  ctx.strokeStyle = "#2a2c30";
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  if (handle === "v") {
    // V-handle seen from the side: two short arms down to the grip.
    ctx.moveTo(c0[0], c0[1]);
    ctx.lineTo(...(add(to, n, 3.2) as [number, number]));
    ctx.moveTo(c0[0], c0[1]);
    ctx.lineTo(...(add(to, n, -3.2) as [number, number]));
  } else {
    const a = add(c0, n, 3.4);
    const b = add(c0, n, -3.4);
    ctx.moveTo(a[0], a[1]);
    ctx.quadraticCurveTo(...(add(to, u, 2.4) as [number, number]), b[0], b[1]);
    ctx.closePath();
  }
  ctx.stroke();
  ctx.strokeStyle = `rgba(${GOLD},0.5)`;
  ctx.lineWidth = 0.3;
  ctx.stroke();
}

function bench(ctx: Ctx, at: Vec, w: number) {
  const h = at[1];
  cushion(ctx, [at[0] - w / 2, h], [at[0] + w / 2, h], 8);
  tube(ctx, [at[0] - w / 2 + 10, h - 8], [at[0] - w / 2 + 6, 1.5], 3.6);
  tube(ctx, [at[0] + w / 2 - 10, h - 8], [at[0] + w / 2 - 6, 1.5], 3.6);
  tube(ctx, [at[0] - w / 2 + 1, 1.5], [at[0] - w / 2 + 14, 1.5], 3);
  tube(ctx, [at[0] + w / 2 - 14, 1.5], [at[0] + w / 2 - 1, 1.5], 3);
  tube(ctx, [at[0] - w / 2 + 8, h - 12], [at[0] + w / 2 - 8, h - 12], 2.6);
}

/**
 * Seated cable row: seat on a floor rail, a footplate against the soles (heel to toes), the low pulley in front of it
 * and the weight stack's tower behind. `seatAt` = the seat top under the buttocks.
 */
function rowStation(ctx: Ctx, seatAt: Vec, f: Frame, hands: Vec | undefined) {
  const s = seatAt;
  const heel = f.pts.heelR;
  const ball = f.pts.ballR;
  const v = sub(ball, heel);
  const L = len(v) || 1;
  const u: Vec = [v[0] / L, v[1] / L];
  const out: Vec = [u[1], -u[0]]; // out of the sole
  const p0 = add(add(heel, u, -4), out, 1.8);
  const p1 = add(add(ball, u, 8), out, 1.8);
  const plateX = Math.max(p0[0], p1[0]) + 2;
  tube(ctx, [s[0] - 34, 2], [plateX + 44, 2], 4);
  cushion(ctx, [s[0] - 26, s[1]], [s[0] + 20, s[1]], 8);
  tube(ctx, [s[0] - 3, s[1] - 8], [s[0] - 3, 3], 4.4);
  // Footplate braced down to the rail.
  tube(ctx, add(p0, out, 2), [p0[0] + 4, 3], 3);
  tube(ctx, add(p1, out, 2), [plateX + 10, 3], 3);
  ctx.save();
  ctx.translate(p0[0], p0[1]);
  ctx.rotate(Math.atan2(p1[1] - p0[1], p1[0] - p0[0]));
  rrect(ctx, 0, 0, len(sub(p1, p0)), 3.4, 1.2);
  const g = ctx.createLinearGradient(0, 0, 0, 3.4);
  g.addColorStop(0, "#3c3e42");
  g.addColorStop(1, "#0d0e10");
  ctx.fillStyle = g;
  ctx.fill();
  ctx.strokeStyle = `rgba(${GOLD},0.55)`;
  ctx.lineWidth = 0.35;
  ctx.stroke();
  ctx.restore();
  // Tower and stack behind the footplate; the low pulley just in front of the plate, between the feet.
  cableTower(ctx, [plateX + 40, 0], 190);
  const pul: Vec = [plateX + 6, Math.max(14, Math.min(p0[1], p1[1]) + 6)];
  tube(ctx, [pul[0] + 2, 3], pul, 3);
  if (hands) cableTo(ctx, pul, hands, "v");
}

/** A barbell drawn across the picture in halves (barAcross): a plain bar or an axle, seen from the side. */
const barInHalves = (p: ResolvedProp, f: Frame) => p.def.kind === "barbell" && f.view === "side" && (!p.def.variant || p.def.variant === "axle");

/**
 * Where a prop is drawn in the athlete look. A side-view barbell draws its near half under the near arm (the hand
 * closes over it) and its far half behind the athlete.
 */
export function athleteLayer(p: ResolvedProp, f: Frame): string {
  const l = p.layer ?? p.def.layer ?? "near";
  if (barInHalves(p, f)) return "near";
  // A dumbbell held with a neutral grip (profile) in the near hand: its handle sits in the fist, so the hand closes over
  // it instead of the bright handle crossing in front of the fist.
  const held = p.def.follow ?? (typeof p.def.at === "object" && !Array.isArray(p.def.at) ? p.def.at.lm : undefined);
  if (p.def.kind === "dumbbell" && p.def.orient === "profile" && l === "front" && f.view === "side" && held === "handR") return "near";
  return l;
}

/**
 * Draw a prop in the athlete look. Returns false for kinds it does not redraw (the caller draws the classic one).
 * `pass` "extra" draws the second part of a side-view barbell: its far half.
 */
export function drawPropAthlete(ctx: Ctx, p: ResolvedProp, f: Frame, pass: "main" | "extra" = "main"): boolean {
  const { def, at } = p;
  // Equipment opted into props-athlete-kit.ts by its variant.
  if (def.variant?.startsWith("kit-")) return pass === "main" ? drawKitProp(ctx, p, f) : true;
  const size = def.size;
  switch (def.kind) {
    case "cone":
    case "hurdleLine":
    case "ladder":
    case "courseMap":
      return drawDrillProp(ctx, p, f);
    case "barbell": {
      if (def.variant === "front") {
        if (pass === "main") barFront(ctx, at, size ?? 22.5);
        return true;
      }
      if (!barInHalves(p, f)) return false;
      const r0 = size ?? 22.5;
      const near = pass === "main";
      const ghost = near ? plateCover(f, [at[0] + yawShift(COLLAR + PLATE_T) * NEAR_SCALE, at[1]], r0 * NEAR_SCALE) : 0;
      // An axle is a thick (5 cm) bar.
      barAcross(ctx, at, r0, near ? 1 : -1, ghost, def.variant === "axle" ? 5 : 2.6);
      return true;
    }
    case "plate":
      plateFace(ctx, at, size ?? 22.5);
      return true;
    case "floorMat":
      floorMat(ctx, at, def.w ?? 200, def.h ?? 80, def.angle ?? 0, def.size ?? 0);
      return true;
    case "dumbbell": {
      const hand = def.follow ?? "handR";
      const fa = hand === "handL" ? f.seg.foreL : f.seg.foreR;
      dumbbell(ctx, at, def.orient, def.angle ?? fa, size ?? 1);
      return true;
    }
    case "keg": {
      // Brushed dark steel with the two rolling hoops edged in gold (matching the athlete, not bright silver).
      const w = def.w ?? 36;
      const h = def.h ?? 50;
      rrect(ctx, at[0] - w / 2, at[1] - h / 2, w, h, 6);
      const g = ctx.createLinearGradient(at[0] - w / 2, 0, at[0] + w / 2, 0);
      g.addColorStop(0, "#4a4d52");
      g.addColorStop(0.4, "#26282b");
      g.addColorStop(1, "#0d0e10");
      ctx.fillStyle = g;
      ctx.fill();
      ctx.strokeStyle = `rgba(${GOLD},0.55)`;
      ctx.lineWidth = 0.45;
      ctx.stroke();
      for (const k of [-0.22, 0.22]) {
        ctx.strokeStyle = "#08090a";
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(at[0] - w / 2, at[1] + h * k);
        ctx.lineTo(at[0] + w / 2, at[1] + h * k);
        ctx.stroke();
        ctx.strokeStyle = `rgba(${GOLD},0.6)`;
        ctx.lineWidth = 0.35;
        ctx.beginPath();
        ctx.moveTo(at[0] - w / 2, at[1] + h * k + 0.9);
        ctx.lineTo(at[0] + w / 2, at[1] + h * k + 0.9);
        ctx.stroke();
      }
      return true;
    }
    case "rack":
      rack(ctx, at, def.h);
      return true;
    case "bench":
      bench(ctx, at, def.w ?? 110);
      return true;
    case "cableTower":
      cableTower(ctx, at, def.h ?? 210);
      return true;
    case "cable":
      if (p.to && def.variant === "stirrup") {
        // The hand the cable runs to: its depth sets the handle's size and how much of the stirrup's length shows.
        const lm = typeof def.to === "object" && !Array.isArray(def.to) ? def.to.lm : "";
        const z = f.armDepth && (lm === "handL" || lm === "handR") ? armDepthOf(f.pose, lm === "handL" ? "L" : "R").hand : 0;
        const flat = len(sub(at, p.to));
        stirrupTo(ctx, at, p.to, depthScale(z), flat / (Math.hypot(flat, z) || 1));
      } else if (p.to) cableTo(ctx, at, p.to, def.variant === "rope" ? "rope" : "d");
      return true;
    case "cableRowSeat":
      rowStation(ctx, at, f, p.to);
      return true;
    default:
      return false;
  }
}

/** The layer of a prop's second part, if it has one: a side-view barbell's far half, behind the athlete. */
export function extraLayer(p: ResolvedProp, f: Frame): string | null {
  return barInHalves(p, f) ? "far" : null;
}

// Shared with props-athlete-gear.ts (the rest of the equipment in this look).
export { GOLD, STEEL_HI, STEEL, STEEL_LO, IRON_HI, IRON, IRON_LO, FRAME_HI, FRAME, FRAME_LO, LEATHER_HI, LEATHER, NEAR_SCALE, FAR_SCALE, steel, rrect, tube, cushion, pulley };
