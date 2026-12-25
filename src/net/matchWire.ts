import { NO_INPUT, type ArcadeInput } from "../engine/arcadeCore";
import type { PlayedMatch } from "../engine/duel";
import { frameFromSnapshot, lerpFrames, type RenderFrame, type Snapshot } from "../engine/arcadeSnapshot";
import { ARCADE } from "../engine/config";

/**
 * The messages two phones exchange in an online hand-played 1v1, and the two small pure helpers around them: what
 * the host does with the guest's inputs, and how the guest draws smoothly between the snapshots it receives.
 * No WebRTC or React in here, so it is unit-tested directly.
 */

/** The guest's controls, in the pitch's own directions (the guest's screen is turned around before this). */
export interface WireInput {
  k: "in";
  seq: number;
  dx: number;
  dy: number;
  /** How many times each button has been pressed so far (a lost packet cannot lose a press). */
  pass: number;
  shoot: number;
  sw: number;
  contest: number;
}

export interface WireSnap {
  k: "snap";
  s: Snapshot;
}

/** Messages on the reliable channel. */
export type WireControl =
  | { k: "hello"; name: string }
  | { k: "end"; played: PlayedMatch }
  | { k: "ping"; t: number }
  | { k: "pong"; t: number }
  | { k: "bye" };

export type WireFast = WireInput | WireSnap;

export function encode(msg: WireFast | WireControl): string {
  return JSON.stringify(msg);
}

export function decode(raw: unknown): WireFast | WireControl | null {
  if (typeof raw !== "string") return null;
  try {
    const m = JSON.parse(raw) as { k?: unknown };
    if (m && typeof m.k === "string") return m as unknown as WireFast | WireControl;
  } catch {
    /* garbage from the network is ignored */
  }
  return null;
}

/** Counts the guest's button presses and turns them back into one-frame presses for the host's game step. */
export class RemoteInput {
  private stick = { dx: 0, dy: 0 };
  private seen = { pass: 0, shoot: 0, sw: 0, contest: 0 };
  private pending = { pass: false, shoot: false, sw: false, contest: false };
  private lastSeq = -1;
  private lastAt = 0;

  /** A packet arrived (they may come late or out of order; an older one is ignored). */
  receive(m: WireInput, now: number): void {
    if (m.seq <= this.lastSeq) return;
    this.lastSeq = m.seq;
    this.lastAt = now;
    this.stick = { dx: clamp1(m.dx), dy: clamp1(m.dy) };
    if (m.pass > this.seen.pass) this.pending.pass = true;
    if (m.shoot > this.seen.shoot) this.pending.shoot = true;
    if (m.sw > this.seen.sw) this.pending.sw = true;
    if (m.contest > this.seen.contest) this.pending.contest = true;
    this.seen = { pass: Math.max(this.seen.pass, m.pass), shoot: Math.max(this.seen.shoot, m.shoot), sw: Math.max(this.seen.sw, m.sw), contest: Math.max(this.seen.contest, m.contest) };
  }

  /** The input for one game step. Presses are delivered once; a stick that has gone quiet for too long is released. */
  take(now: number): ArcadeInput {
    const stale = now - this.lastAt > 400;
    const out: ArcadeInput = {
      ...NO_INPUT,
      dx: stale ? 0 : this.stick.dx,
      dy: stale ? 0 : this.stick.dy,
      pass: this.pending.pass,
      shoot: this.pending.shoot,
      switchPlayer: this.pending.sw,
      contest: this.pending.contest,
    };
    this.pending = { pass: false, shoot: false, sw: false, contest: false };
    return out;
  }
}

const clamp1 = (v: number) => (Number.isFinite(v) ? Math.max(-1, Math.min(1, v)) : 0);

/** Turns the guest's local controls into numbered packets. */
export class InputSender {
  private seq = 0;
  private counts = { pass: 0, shoot: 0, sw: 0, contest: 0 };

  press(button: "pass" | "shoot" | "switchPlayer" | "contest"): void {
    if (button === "switchPlayer") this.counts.sw += 1;
    else this.counts[button] += 1;
  }

  packet(dx: number, dy: number): WireInput {
    this.seq += 1;
    return { k: "in", seq: this.seq, dx, dy, ...this.counts };
  }
}

/**
 * The guest draws the match a little in the past, between two snapshots, so a late or missing packet does not make
 * the picture jump. `playhead` is measured in the host's step numbers and runs at the real step rate; it is pulled
 * gently towards "a few steps behind the newest snapshot".
 */
export class SnapshotBuffer {
  private snaps = new Map<number, Snapshot>();
  private newest = -1;
  private playhead = -1;
  /** How many steps behind the newest snapshot the picture is drawn (a step is 1/30 s). */
  delaySteps = 3;

  push(s: Snapshot): void {
    if (s.n <= this.newest - 120) return;
    this.snaps.set(s.n, s);
    if (s.n > this.newest) this.newest = s.n;
    if (this.playhead < 0) this.playhead = s.n - this.delaySteps;
    for (const n of this.snaps.keys()) if (n < this.newest - 90) this.snaps.delete(n);
  }

  latest(): Snapshot | null {
    return this.snaps.get(this.newest) ?? null;
  }

  /** Advances the playhead by `dt` seconds and returns what to draw (null before the first snapshot). */
  frame(dt: number): RenderFrame | null {
    if (this.newest < 0) return null;
    const target = this.newest - this.delaySteps;
    this.playhead += dt / ARCADE.STEP;
    // catch up quickly if far behind, slow down slightly if drifting ahead
    const err = target - this.playhead;
    if (Math.abs(err) > 8) this.playhead = target;
    else this.playhead += err * 0.04;
    const lo = Math.floor(this.playhead);
    const a = this.nearest(lo, -1);
    const b = this.nearest(lo + 1, 1);
    if (!a && !b) return null;
    if (!a || !b || a.n === b.n) return frameFromSnapshot((a ?? b)!);
    const k = Math.max(0, Math.min(1, (this.playhead - a.n) / (b.n - a.n)));
    return lerpFrames(frameFromSnapshot(a), frameFromSnapshot(b), k);
  }

  private nearest(n: number, dir: 1 | -1): Snapshot | null {
    for (let i = 0; i < 12; i++) {
      const s = this.snaps.get(n + dir * i);
      if (s) return s;
    }
    return null;
  }
}
