/**
 * Drill scenery in the "athlete" look (matte graphite with thin gold edges, like props-athlete.ts): agility cones, tape
 * lines on the floor and an agility ladder. Only props that opt in are drawn here (cones and lines with
 * `variant: "agility"`, every ladder); anything else returns false and keeps its classic drawing.
 *
 * The floor is seen nearly edge-on: world y < 0 is the strip of floor in front of the floor line (toward the viewer),
 * so a line or a ladder lying on the floor is drawn as a band just below the floor line, receding toward it.
 */
import type { Frame, ResolvedProp, Vec } from "./types";

type Ctx = CanvasRenderingContext2D;

const GOLD = "226,184,96";

/** A training cone `s` times its normal size (s < 1: farther from the camera), standing on the floor at `at`. */
function cone(ctx: Ctx, at: Vec, s: number) {
  const x = at[0];
  const h = 24 * s;
  const b = 9 * s; // half-width at the base of the cone
  const tip = 1.6 * s;
  const plate = 12 * s; // half-width of the square base plate
  const ph = 1.8 * s;
  // Contact shadow.
  const sh = ctx.createRadialGradient(x, 0, 0, x, 0, plate * 1.4);
  sh.addColorStop(0, "rgba(0,0,0,0.55)");
  sh.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = sh;
  ctx.fillRect(x - plate * 1.5, -2 * s, plate * 3, 4 * s);
  // Base plate.
  ctx.beginPath();
  ctx.rect(x - plate, 0, 2 * plate, ph);
  const pg = ctx.createLinearGradient(0, ph, 0, 0);
  pg.addColorStop(0, "#3a3c40");
  pg.addColorStop(1, "#0c0d0f");
  ctx.fillStyle = pg;
  ctx.fill();
  ctx.strokeStyle = `rgba(${GOLD},0.55)`;
  ctx.lineWidth = 0.35 * s;
  ctx.beginPath();
  ctx.moveTo(x - plate, ph);
  ctx.lineTo(x + plate, ph);
  ctx.stroke();
  // Body: a slim cone, lit from the upper left.
  const body = new Path2D();
  body.moveTo(x - b, ph);
  body.lineTo(x - tip, h);
  body.quadraticCurveTo(x, h + 0.8 * s, x + tip, h);
  body.lineTo(x + b, ph);
  body.closePath();
  const g = ctx.createLinearGradient(x - b, 0, x + b, 0);
  g.addColorStop(0, "#4b4e54");
  g.addColorStop(0.35, "#25272b");
  g.addColorStop(1, "#08090a");
  ctx.fillStyle = g;
  ctx.fill(body);
  // Reflective gold band round the middle.
  const y0 = ph + (h - ph) * 0.42;
  const y1 = ph + (h - ph) * 0.58;
  const w0 = b + (tip - b) * 0.42;
  const w1 = b + (tip - b) * 0.58;
  ctx.beginPath();
  ctx.moveTo(x - w0, y0);
  ctx.lineTo(x - w1, y1);
  ctx.lineTo(x + w1, y1);
  ctx.lineTo(x + w0, y0);
  ctx.closePath();
  const bg = ctx.createLinearGradient(x - w0, 0, x + w0, 0);
  bg.addColorStop(0, "rgba(247,224,154,0.95)");
  bg.addColorStop(0.45, "rgba(214,170,60,0.85)");
  bg.addColorStop(1, "rgba(110,80,20,0.8)");
  ctx.fillStyle = bg;
  ctx.fill();
  // Gold rim light on the lit edge, a fainter one on the shadow side.
  ctx.lineCap = "round";
  ctx.strokeStyle = `rgba(${GOLD},0.85)`;
  ctx.lineWidth = 0.45 * s;
  ctx.beginPath();
  ctx.moveTo(x - b, ph);
  ctx.lineTo(x - tip, h);
  ctx.stroke();
  ctx.strokeStyle = `rgba(${GOLD},0.3)`;
  ctx.beginPath();
  ctx.moveTo(x + tip, h);
  ctx.lineTo(x + b, ph);
  ctx.stroke();
}

/**
 * A tape line on the floor. In the front view it runs from the floor line toward the viewer (a narrow band widening
 * slightly as it comes closer); in the side view it crosses the floor (a short band below the floor line).
 */
function floorLine(ctx: Ctx, at: Vec, f: Frame, s: number) {
  const x = at[0];
  const depth = 26 * s;
  const g = ctx.createLinearGradient(0, 0, 0, -depth);
  g.addColorStop(0, `rgba(${GOLD},0.75)`);
  g.addColorStop(0.6, `rgba(${GOLD},0.4)`);
  g.addColorStop(1, `rgba(${GOLD},0)`);
  ctx.fillStyle = g;
  ctx.beginPath();
  if (f.view === "front") {
    const w0 = 1.1 * s;
    const w1 = 2.4 * s;
    const lean = 0.12 * x * s; // recedes toward the middle of the picture
    ctx.moveTo(x - w0, 0.2);
    ctx.lineTo(x + w0, 0.2);
    ctx.lineTo(x + lean + w1, -depth);
    ctx.lineTo(x + lean - w1, -depth);
  } else {
    ctx.moveTo(x - 1.2, 0.2);
    ctx.lineTo(x + 1.2, 0.2);
    ctx.lineTo(x - 2.4, -depth);
    ctx.lineTo(x - 6.4, -depth);
  }
  ctx.closePath();
  ctx.fill();
}

/**
 * An agility ladder lying on the floor, seen from the side (`at` = its middle, `w` = its length): two flat straps
 * with flat rungs every `spacing` cm, drawn as a band just below the floor line (the far strap at the floor line, the
 * near one closer to the viewer). The feet land on the floor line, between the rungs.
 */
function ladder(ctx: Ctx, at: Vec, w: number, spacing: number) {
  const x0 = at[0] - w / 2;
  const x1 = at[0] + w / 2;
  const far = -0.6;
  const near = -15;
  const slant = -3.6; // rungs recede toward the far strap
  // Faint fill between the straps (the floor inside the ladder).
  ctx.fillStyle = "rgba(226,184,96,0.07)";
  ctx.fillRect(x0, near, w, far - near);
  // Rungs: flat graphite straps across the ladder, a gold edge catching the light along the far side of each.
  for (let x = Math.ceil(x0 / spacing) * spacing; x <= x1; x += spacing) {
    const a: Vec = [x - 2.2, far];
    const b: Vec = [x + 2.2, far];
    const c: Vec = [x + 2.2 + slant * 1.4, near];
    const d: Vec = [x - 2.2 + slant * 1.4, near];
    ctx.beginPath();
    ctx.moveTo(a[0], a[1]);
    ctx.lineTo(b[0], b[1]);
    ctx.lineTo(c[0], c[1]);
    ctx.lineTo(d[0], d[1]);
    ctx.closePath();
    const g = ctx.createLinearGradient(0, far, 0, near);
    g.addColorStop(0, "#2a2c30");
    g.addColorStop(1, "#4a4d53");
    ctx.fillStyle = g;
    ctx.fill();
    ctx.strokeStyle = `rgba(${GOLD},0.7)`;
    ctx.lineWidth = 0.45;
    ctx.beginPath();
    ctx.moveTo(b[0], b[1]);
    ctx.lineTo(c[0], c[1]);
    ctx.stroke();
  }
  // Straps.
  for (const [y, a, lw] of [
    [far, 0.55, 1.1],
    [near, 0.8, 1.6],
  ] as const) {
    ctx.strokeStyle = "#202226";
    ctx.lineWidth = lw;
    ctx.beginPath();
    ctx.moveTo(x0, y);
    ctx.lineTo(x1, y);
    ctx.stroke();
    ctx.strokeStyle = `rgba(${GOLD},${a})`;
    ctx.lineWidth = 0.35;
    ctx.beginPath();
    ctx.moveTo(x0, y + lw * 0.4);
    ctx.lineTo(x1, y + lw * 0.4);
    ctx.stroke();
  }
}

/** Text in world space (the world's y axis points up, so the text is flipped back upright). */
function text(ctx: Ctx, str: string, x: number, y: number, size: number, color: string, align: CanvasTextAlign = "center", weight = 600) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(1, -1);
  ctx.font = `${weight} ${size}px ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif`;
  ctx.textAlign = align;
  ctx.textBaseline = "middle";
  ctx.fillStyle = color;
  ctx.fillText(str, 0, 0);
  ctx.restore();
}

function arrowHead(ctx: Ctx, x: number, y: number, dir: 1 | -1, s: number, color: string) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x + dir * s * 1.3, y);
  ctx.lineTo(x - dir * s * 0.5, y + s);
  ctx.lineTo(x - dir * s * 0.5, y - s);
  ctx.closePath();
  ctx.fill();
}

/**
 * The plan of a shuttle drill seen from above, drawn over the top of the picture and fixed to the camera. `data`:
 * `line` = the distance between neighbouring lines in the side view (cm), `yards` = the distance it stands for,
 * `legs` = for each leg of the route [start time, end time, from line, to line] flattened (lines counted -1, 0, 1 and
 * fractions of them), `touches` = [time, line] flattened: when a hand touches which line. The athlete's dot follows
 * `f.pts.pelvis`, so the plan and the side view always agree.
 */
function courseMap(ctx: Ctx, p: ResolvedProp, f: Frame) {
  const { def } = p;
  const d = def.data ?? {};
  const L = (d.line as number) ?? 190;
  const yards = (d.yards as number) ?? 5;
  const legs = (d.legs as number[]) ?? [];
  const touches = (d.touches as number[]) ?? [];
  const W = def.w ?? 250;
  const H = def.h ?? 56;
  const cx = f.cameraX + p.at[0];
  const y0 = p.at[1];
  const span = W * 0.3; // one line to the next on the plan
  const ink = "rgba(240,232,214,0.92)";
  const dim = "rgba(240,232,214,0.34)";
  const gold = `rgb(${GOLD})`;
  // Panel.
  const r = 5;
  ctx.beginPath();
  ctx.moveTo(cx - W / 2 + r, y0);
  ctx.arcTo(cx + W / 2, y0, cx + W / 2, y0 + H, r);
  ctx.arcTo(cx + W / 2, y0 + H, cx - W / 2, y0 + H, r);
  ctx.arcTo(cx - W / 2, y0 + H, cx - W / 2, y0, r);
  ctx.arcTo(cx - W / 2, y0, cx + W / 2, y0, r);
  ctx.closePath();
  ctx.fillStyle = "rgba(8,7,6,0.78)";
  ctx.fill();
  ctx.strokeStyle = `rgba(${GOLD},0.32)`;
  ctx.lineWidth = 0.5;
  ctx.stroke();
  text(ctx, "FROM ABOVE", cx - W / 2 + 6, y0 + H - 6.5, 5.6, dim, "left", 700);
  text(ctx, "START · FINISH", cx, y0 + H - 6.5, 5.6, "rgba(240,232,214,0.6)", "center", 700);
  // The three lines across the lane, a cone at each end; the distance between neighbours.
  const top = y0 + H * 0.76;
  const bottom = y0 + H * 0.3;
  for (const k of [-1, 0, 1]) {
    const x = cx + k * span;
    ctx.strokeStyle = ink;
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.moveTo(x, bottom);
    ctx.lineTo(x, top);
    ctx.stroke();
    for (const y of [bottom, top]) {
      ctx.fillStyle = gold;
      ctx.beginPath();
      ctx.arc(x, y, 1.9, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  const dy = y0 + H * 0.13;
  for (const k of [-1, 0]) {
    const xa = cx + k * span + 3;
    const xb = cx + (k + 1) * span - 3;
    ctx.strokeStyle = dim;
    ctx.lineWidth = 0.5;
    ctx.beginPath();
    ctx.moveTo(xa, dy);
    ctx.lineTo((xa + xb) / 2 - 15, dy);
    ctx.moveTo((xa + xb) / 2 + 15, dy);
    ctx.lineTo(xb, dy);
    ctx.stroke();
    arrowHead(ctx, xa + 1.6, dy, -1, 1.5, dim);
    arrowHead(ctx, xb - 1.6, dy, 1, 1.5, dim);
    text(ctx, `${yards} yd`, (xa + xb) / 2, dy, 8, ink);
  }
  // The route: one lane per leg, numbered, the part already run in gold.
  const n = legs.length / 4;
  const laneY = (i: number) => top - ((i + 0.5) / n) * (top - bottom);
  let px = cx;
  let py = laneY(0);
  for (let i = 0; i < n; i++) {
    const [t0, t1, a, b] = [legs[i * 4]!, legs[i * 4 + 1]!, legs[i * 4 + 2]!, legs[i * 4 + 3]!];
    const y = laneY(i);
    const xa = cx + a * span;
    const xb = cx + b * span;
    const dir: 1 | -1 = xb > xa ? 1 : -1;
    ctx.lineCap = "round";
    ctx.strokeStyle = dim;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(xa + dir * 3, y);
    ctx.lineTo(xb - dir * 4.5, y);
    ctx.stroke();
    arrowHead(ctx, xb - dir * 4.2, y, dir, 2.1, f.t >= t1 ? gold : dim);
    // Where the athlete is: the dot follows the body in the side view.
    const here = Math.max(Math.min(xa, xb), Math.min(Math.max(xa, xb), cx + (f.pts.pelvis[0] / L) * span));
    if (f.t >= t0) {
      const to = f.t >= t1 ? xb - dir * 4.5 : here;
      if ((to - (xa + dir * 3)) * dir > 0) {
        ctx.strokeStyle = gold;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(xa + dir * 3, y);
        ctx.lineTo(to, y);
        ctx.stroke();
      }
      if (f.t < t1 || i === n - 1) {
        px = f.t < t1 ? here : xb;
        py = y;
      }
    }
    text(ctx, String(i + 1), xa + dir * 9, y + 4.4, 6, f.t >= t0 ? gold : dim, "center", 700);
  }
  // A hand on a line: a ring opens on it and a mark stays for the rest of the rep.
  for (let i = 0; i < touches.length; i += 2) {
    const tt = touches[i]!;
    const x = cx + touches[i + 1]! * span;
    const lane = Math.min(n - 1, i / 2);
    const y = (laneY(lane) + laneY(Math.min(n - 1, lane + 1))) / 2;
    const age = f.t - tt;
    if (age < 0) continue;
    ctx.fillStyle = gold;
    ctx.beginPath();
    ctx.arc(x, y, 2.3, 0, Math.PI * 2);
    ctx.fill();
    if (age < 0.6) {
      ctx.strokeStyle = `rgba(${GOLD},${0.9 * (1 - age / 0.6)})`;
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      ctx.arc(x, y, 3 + 9 * (age / 0.6), 0, Math.PI * 2);
      ctx.stroke();
    }
  }
  // The athlete.
  ctx.globalAlpha *= Math.max(0.25, f.alpha);
  ctx.fillStyle = "#0b0a08";
  ctx.beginPath();
  ctx.arc(px, py, 4.1, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#f7e7b4";
  ctx.beginPath();
  ctx.arc(px, py, 3, 0, Math.PI * 2);
  ctx.fill();
}

/** Draw a drill prop in the athlete look; false when this prop is not one of them. */
export function drawDrillProp(ctx: Ctx, p: ResolvedProp, f: Frame): boolean {
  const { def, at } = p;
  switch (def.kind) {
    case "cone":
      if (def.variant !== "agility") return false;
      cone(ctx, at, def.size ?? 1);
      return true;
    case "hurdleLine":
      if (def.variant !== "agility") return false;
      floorLine(ctx, at, f, def.size ?? 1);
      return true;
    case "ladder":
      ladder(ctx, at, def.w ?? 600, def.h ?? 45);
      return true;
    case "courseMap":
      courseMap(ctx, p, f);
      return true;
    default:
      return false;
  }
}
