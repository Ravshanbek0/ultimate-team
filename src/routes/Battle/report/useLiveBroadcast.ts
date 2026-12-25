import { useEffect, useRef, useState } from "react";
import type { Side } from "../../../engine/match";
import { LIVE_SPEED_TIME_SCALE, type LiveSpeed } from "../../../engine/config";
import type { PlayCommentary, PlayCue, PlayFrame, PlayTimeline } from "../../../engine/playSim";
import type { LiveView } from "./LivePitch";

const HOLD_AFTER_FULL_TIME_MS = 1400;
/** A replay runs slower than the live play. */
const REPLAY_SLOWDOWN = 1.35;

export interface Broadcast {
  minute: number;
  /** How many moments of the timeline have happened so far (the feed and the score follow this). */
  revealed: number;
  view: LiveView;
  /** The team a caption belongs to. */
  labelSide: Side | null;
  commentary: PlayCommentary | null;
  /** A goal is being shown again. */
  replaying: boolean;
  /** Share of the ball the user's team has had so far (percent). */
  possessionMine: number;
  finished: boolean;
  speed: LiveSpeed;
  setSpeed: (speed: LiveSpeed) => void;
}

function viewOf(f: PlayFrame, moveMs: number, extra: Partial<LiveView> = {}): LiveView {
  return {
    ball: f.ball,
    possession: f.possession,
    carrier: f.carrier,
    moves: f.moves,
    label: f.label,
    card: f.card,
    cardRed: f.cardRed,
    sentOff: f.sentOff,
    focus: f.focus,
    moveMs,
    zoom: f.zoom,
    celebrate: f.celebrate,
    assist: f.assist,
    ...extra,
  };
}

/**
 * Plays a precomputed play timeline (engine/playSim.ts) as a broadcast: every frame is one action
 * (pass, dribble, tackle, shot, a scene of the report ...); the clock follows the frames; the sound cue
 * and commentary of a frame are sent as it starts; after a goal the build-up and the finish are shown
 * again as a replay. Purely presentational: it replays frames that were computed from the finished
 * report and cannot change the result.
 */
export function useLiveBroadcast(
  timeline: PlayTimeline,
  mySide: Side,
  onDone: () => void,
  onCue: (cue: PlayCue) => void,
  /** A fixed duration multiplier (no speed choice); when given it replaces the 1x/2x/3x setting. */
  fixedScale?: number,
): Broadcast {
  const first = timeline.frames[0];
  const [state, setState] = useState(() => ({
    minute: 0,
    revealed: 0,
    view: viewOf(first, 500),
    labelSide: null as Side | null,
    commentary: null as PlayCommentary | null,
    replaying: false,
    possessionMine: 50,
    finished: false,
  }));
  const [speed, setSpeedState] = useState<LiveSpeed>(1);
  const speedRef = useRef<LiveSpeed>(1);
  const doneRef = useRef(onDone);
  const cueRef = useRef(onCue);
  useEffect(() => {
    doneRef.current = onDone;
    cueRef.current = onCue;
  }, [onDone, onCue]);

  useEffect(() => {
    let cancelled = false;
    const scale = () => fixedScale ?? LIVE_SPEED_TIME_SCALE[speedRef.current];
    const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms * scale()));
    let mineMs = 0;
    let allMs = 0;

    const run = async () => {
      const { frames, replays } = timeline;
      for (let i = 0; i < frames.length; i++) {
        const f = frames[i];
        if (cancelled) return;
        if (f.phase === "play") {
          allMs += f.ms;
          if (f.possession === mySide) mineMs += f.ms;
        }
        if (f.cue) cueRef.current(f.cue);
        setState((s) => ({
          ...s,
          minute: Math.min(Math.floor(f.minute), 120),
          revealed: f.reveal ?? s.revealed,
          view: viewOf(f, f.ms * 0.9 * scale()),
          labelSide: f.side ?? s.labelSide,
          commentary: f.commentary ?? (f.phase === "play" ? s.commentary : null),
          possessionMine: allMs > 0 ? Math.round((100 * mineMs) / allMs) : 50,
        }));
        await sleep(f.ms);
        if (cancelled) return;

        for (const replay of replays.filter((r) => r.after === i)) {
          setState((s) => ({ ...s, replaying: true, commentary: null }));
          for (let j = replay.from; j <= replay.to; j++) {
            if (cancelled) return;
            const r = frames[j];
            const ms = r.ms * REPLAY_SLOWDOWN;
            setState((s) => ({
              ...s,
              view: viewOf(r, ms * 0.9 * scale(), { zoom: Math.max(r.zoom, 1.5), label: j === replay.to ? r.label : null, card: null }),
            }));
            await sleep(ms);
          }
          setState((s) => ({ ...s, replaying: false }));
        }
      }
      setState((s) => ({ ...s, finished: true }));
      await sleep(HOLD_AFTER_FULL_TIME_MS);
      if (!cancelled) doneRef.current();
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, [timeline, mySide, fixedScale]);

  const setSpeed = (next: LiveSpeed) => {
    speedRef.current = next;
    setSpeedState(next);
  };

  return { ...state, speed, setSpeed };
}
