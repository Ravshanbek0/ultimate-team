import type { ArcadeGame } from "../../engine/arcade";
import { GOAL_Y_MAX, GOAL_Y_MIN, PITCH_H, PITCH_W } from "../../engine/pitchLayout";
import { KIT } from "../Battle/report/liveKit";

/** Drawing of the hand-played match on a canvas. Pure view code: reads the game, never changes it. */

/** How many pitch units are visible across the canvas width in follow mode / in full-pitch mode. */
const VIEW_UNITS_FOLLOW = 58;
const MARGIN = 4;
const PLAYER_R = 2.15;
const BALL_R = 0.95;

export interface Camera {
  x: number;
  y: number;
}

export interface DrawLabels {
  /** Shirt numbers by player id. */
  numbers: Record<string, number>;
  /** Short name of the player the user moves. */
  controlledName: string;
}

/** Moves the camera towards the ball (a little ahead of where it is going) without ever jumping. */
export function updateCamera(cam: Camera, g: ArcadeGame, dt: number): void {
  const aheadX = g.ball.owner !== null ? g.bodies[g.ball.owner].fx * 4 : g.ball.vx * 0.12;
  const aheadY = g.ball.owner !== null ? g.bodies[g.ball.owner].fy * 2 : g.ball.vy * 0.12;
  const tx = g.ball.x + aheadX;
  const ty = g.ball.y + aheadY;
  const k = 1 - Math.exp(-dt * 5);
  cam.x += (tx - cam.x) * k;
  cam.y += (ty - cam.y) * k;
}

interface Frame {
  scale: number;
  ox: number;
  oy: number;
}

function frameFor(w: number, h: number, cam: Camera, follow: boolean): Frame {
  if (!follow) {
    const scale = Math.min(w / (PITCH_W + MARGIN * 2), h / (PITCH_H + MARGIN * 2));
    return { scale, ox: w / 2 - (PITCH_W / 2) * scale, oy: h / 2 - (PITCH_H / 2) * scale };
  }
  const scale = w / VIEW_UNITS_FOLLOW;
  const visW = w / scale;
  const visH = h / scale;
  const clampAxis = (center: number, vis: number, size: number) => {
    const total = size + MARGIN * 2;
    if (vis >= total) return size / 2;
    return Math.min(size + MARGIN - vis / 2, Math.max(-MARGIN + vis / 2, center));
  };
  const cx = clampAxis(cam.x, visW, PITCH_W);
  const cy = clampAxis(cam.y, visH, PITCH_H);
  return { scale, ox: w / 2 - cx * scale, oy: h / 2 - cy * scale };
}

function drawPitch(ctx: CanvasRenderingContext2D, f: Frame): void {
  const X = (x: number) => f.ox + x * f.scale;
  const Y = (y: number) => f.oy + y * f.scale;
  // grass with stripes
  const stripes = 10;
  for (let i = 0; i < stripes; i++) {
    ctx.fillStyle = i % 2 === 0 ? "#0f5c34" : "#0d5230";
    ctx.fillRect(X((PITCH_W / stripes) * i), Y(0), (PITCH_W / stripes) * f.scale + 1, PITCH_H * f.scale);
  }
  ctx.strokeStyle = "rgba(255,255,255,0.7)";
  ctx.lineWidth = Math.max(1.5, f.scale * 0.22);
  ctx.strokeRect(X(0), Y(0), PITCH_W * f.scale, PITCH_H * f.scale);
  ctx.beginPath();
  ctx.moveTo(X(PITCH_W / 2), Y(0));
  ctx.lineTo(X(PITCH_W / 2), Y(PITCH_H));
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(X(PITCH_W / 2), Y(PITCH_H / 2), 8 * f.scale, 0, Math.PI * 2);
  ctx.stroke();
  // penalty and goal areas
  for (const left of [true, false]) {
    const bx = left ? 0 : PITCH_W - 16;
    ctx.strokeRect(X(bx), Y(PITCH_H / 2 - 16), 16 * f.scale, 32 * f.scale);
    const sx = left ? 0 : PITCH_W - 6;
    ctx.strokeRect(X(sx), Y(PITCH_H / 2 - 8), 6 * f.scale, 16 * f.scale);
    // goal frame outside the line
    ctx.fillStyle = "rgba(255,255,255,0.18)";
    const gx = left ? -3 : PITCH_W;
    ctx.fillRect(X(gx), Y(GOAL_Y_MIN), 3 * f.scale, (GOAL_Y_MAX - GOAL_Y_MIN) * f.scale);
    ctx.strokeRect(X(gx), Y(GOAL_Y_MIN), 3 * f.scale, (GOAL_Y_MAX - GOAL_Y_MIN) * f.scale);
  }
}

function colorOf(side: "A" | "B", isKeeper: boolean): string {
  const k = side === "A" ? KIT.mine : KIT.theirs;
  return isKeeper ? k.keeper : k.shirt;
}

/** Draws the whole scene for the current state of `g`. */
export function drawArcade(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  g: ArcadeGame,
  cam: Camera,
  follow: boolean,
  labels: DrawLabels,
): void {
  ctx.fillStyle = "#07230f";
  ctx.fillRect(0, 0, w, h);
  const f = frameFor(w, h, cam, follow);
  drawPitch(ctx, f);
  const X = (x: number) => f.ox + x * f.scale;
  const Y = (y: number) => f.oy + y * f.scale;
  const r = PLAYER_R * f.scale;

  const order = [...g.bodies].sort((a, b) => a.y - b.y);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (const b of order) {
    const cx = X(b.x);
    const cy = Y(b.y);
    // shadow
    ctx.fillStyle = "rgba(0,0,0,0.28)";
    ctx.beginPath();
    ctx.ellipse(cx, cy + r * 0.75, r * 0.95, r * 0.4, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = colorOf(b.side, b.pos === "GK");
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = Math.max(1, r * 0.14);
    ctx.strokeStyle = "rgba(255,255,255,0.85)";
    ctx.stroke();
    const num = labels.numbers[b.id];
    if (num !== undefined) {
      ctx.fillStyle = "#fff";
      ctx.font = `700 ${Math.max(8, r * 0.95)}px Inter Variable, system-ui, sans-serif`;
      ctx.fillText(String(num), cx, cy + r * 0.04);
    }
    if (g.contest && (g.contest.ids.includes(b.index) || g.contest.foeId === b.index)) {
      // a player drawn into the contest for the ball
      ctx.lineWidth = Math.max(2, r * 0.2);
      ctx.strokeStyle = "#ff8a3d";
      ctx.beginPath();
      ctx.arc(cx, cy, r * 1.25, 0, Math.PI * 2);
      ctx.stroke();
    }
    if (b.index === g.controlled) {
      ctx.lineWidth = Math.max(2, r * 0.22);
      ctx.strokeStyle = "#ffe066";
      ctx.beginPath();
      ctx.arc(cx, cy, r * 1.35, 0, Math.PI * 2);
      ctx.stroke();
      // arrow above him
      ctx.fillStyle = "#ffe066";
      ctx.beginPath();
      ctx.moveTo(cx, cy - r * 1.55);
      ctx.lineTo(cx - r * 0.55, cy - r * 2.3);
      ctx.lineTo(cx + r * 0.55, cy - r * 2.3);
      ctx.closePath();
      ctx.fill();
      ctx.font = `600 ${Math.max(9, r * 0.9)}px Inter Variable, system-ui, sans-serif`;
      ctx.fillStyle = "#fff";
      ctx.fillText(labels.controlledName, cx, cy - r * 2.9);
    }
  }

  // the ball (its shadow stays on the ground)
  const bx = X(g.ball.x);
  const by = Y(g.ball.y);
  const br = BALL_R * f.scale;
  ctx.fillStyle = "rgba(0,0,0,0.3)";
  ctx.beginPath();
  ctx.ellipse(bx, by + br * 0.9, br, br * 0.4, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#fff";
  ctx.beginPath();
  ctx.arc(bx, by, br, 0, Math.PI * 2);
  ctx.fill();
  ctx.lineWidth = Math.max(1, br * 0.25);
  ctx.strokeStyle = g.ball.owner !== null ? "#ffe066" : "#222";
  ctx.stroke();
}
