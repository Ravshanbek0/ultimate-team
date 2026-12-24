import { useEffect, useRef, useState } from "react";
import type { DuelMoment } from "../../../engine/duel";
import type { Side } from "../../../engine/match";
import { LIVE_MATCH_MS_PER_MINUTE, LIVE_SPEED_TIME_SCALE, type LiveSpeed } from "../../../engine/config";
import {
  ballAtCarrier,
  buildScene,
  CENTER_SPOT,
  kickoffPlay,
  nextOpenPlay,
  playAfter,
  type OpenPlay,
  type SceneContext,
  type SceneLabelKind,
} from "../../../engine/liveScenes";
import type { LiveView } from "./LivePitch";

const HOLD_AFTER_FULL_TIME_MS = 1400;
const HALF_TIME_MS = 1500;
/** The player on the ball passes (or loses it) every few minutes of the match. */
const PASS_EVERY_MINUTES = 3;
const HALF_TIME_MINUTE = 45;

export interface Broadcast {
  minute: number;
  /** How many moments of the timeline have happened so far (the feed and the score follow this). */
  revealed: number;
  view: LiveView;
  /** The team a caption belongs to. */
  labelSide: Side | null;
  finished: boolean;
  speed: LiveSpeed;
  setSpeed: (speed: LiveSpeed) => void;
}

const other = (side: Side): Side => (side === "A" ? "B" : "A");

/** The view while a player has the ball: the ball is at his feet and he is marked. */
function openPlayView(play: OpenPlay, ctx: SceneContext, moveMs: number): LiveView {
  return {
    ball: ballAtCarrier(play.carrier, ctx),
    possession: play.possession,
    carrier: play.carrier,
    moves: {},
    label: null,
    card: null,
    focus: [],
    moveMs,
  };
}

function breakView(label: SceneLabelKind, possession: Side): LiveView {
  return { ball: CENTER_SPOT, possession, carrier: null, moves: {}, label, card: null, focus: [], moveMs: 700 };
}

/**
 * Runs a match as a broadcast: a clock ticks through the minutes; the player on the ball passes or
 * loses it every few minutes (so the ball always belongs to someone, and the possession figures of
 * the report are what you see); whenever a moment of the report is due, the clock waits while its scene
 * plays (see engine/liveScenes.ts) and play restarts from what happened (kick-off, goal kick, free kick).
 * Purely presentational: it replays the finished report and cannot change the result.
 */
export function useLiveBroadcast(
  moments: DuelMoment[],
  ctx: SceneContext,
  endMinute: number,
  minePossession: number,
  onDone: () => void,
): Broadcast {
  const [state, setState] = useState(() => ({
    minute: 0,
    revealed: 0,
    view: openPlayView(kickoffPlay(ctx.mySide, ctx), ctx, 500),
    labelSide: null as Side | null,
    finished: false,
  }));
  const [speed, setSpeedState] = useState<LiveSpeed>(1);
  const speedRef = useRef<LiveSpeed>(1);
  const doneRef = useRef(onDone);
  useEffect(() => {
    doneRef.current = onDone;
  }, [onDone]);

  useEffect(() => {
    let cancelled = false;
    /** Multiplier for every duration at the current speed (read each time, so a change applies at once). */
    const scale = () => LIVE_SPEED_TIME_SCALE[speedRef.current];
    const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms * scale()));
    const show = (view: LiveView, labelSide: Side | null = null) => setState((s) => ({ ...s, view, labelSide }));

    let play: OpenPlay = kickoffPlay(ctx.mySide, ctx);

    const playScene = async (index: number) => {
      const moment = moments[index];
      for (const step of buildScene(moment, ctx)) {
        if (cancelled) return;
        setState((s) => ({
          ...s,
          labelSide: moment.side,
          revealed: step.reveal ? index + 1 : s.revealed,
          view: {
            ball: step.ball,
            possession: moment.side,
            carrier: null,
            moves: step.moves,
            label: step.label,
            card: step.card,
            focus: step.focus,
            moveMs: step.ms * 0.9 * scale(),
          },
        }));
        await sleep(step.ms);
      }
      if (cancelled) return;
      play = playAfter(moment, ctx);
      show(openPlayView(play, ctx, 700 * scale()));
    };

    const run = async () => {
      let next = 0;
      for (let minute = 1; minute <= endMinute; minute++) {
        await sleep(LIVE_MATCH_MS_PER_MINUTE);
        if (cancelled) return;
        setState((s) => ({ ...s, minute }));
        if (minute % PASS_EVERY_MINUTES === 0) {
          const share = (play.possession === ctx.mySide ? minePossession : 100 - minePossession) / 100;
          play = nextOpenPlay(play, ctx, share, Math.random);
          show(openPlayView(play, ctx, 420 * scale()));
        }
        while (next < moments.length && moments[next].minute <= minute) {
          await playScene(next);
          if (cancelled) return;
          next += 1;
        }
        if (minute === HALF_TIME_MINUTE && endMinute > HALF_TIME_MINUTE) {
          show(breakView("halfTime", play.possession));
          await sleep(HALF_TIME_MS);
          if (cancelled) return;
          // the second half is kicked off by the team that did not start the match
          play = kickoffPlay(other(ctx.mySide), ctx);
          show(openPlayView(play, ctx, 700 * scale()));
        }
      }
      setState((s) => ({ ...s, finished: true, view: breakView("fullTime", play.possession) }));
      await sleep(HOLD_AFTER_FULL_TIME_MS);
      if (!cancelled) doneRef.current();
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, [moments, ctx, endMinute, minePossession]);

  const setSpeed = (next: LiveSpeed) => {
    speedRef.current = next;
    setSpeedState(next);
  };

  return { ...state, speed, setSpeed };
}
