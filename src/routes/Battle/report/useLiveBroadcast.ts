import { useEffect, useRef, useState } from "react";
import type { DuelMoment } from "../../../engine/duel";
import type { Side } from "../../../engine/match";
import { LIVE_MATCH_MS_PER_MINUTE } from "../../../engine/config";
import { buildScene, CENTER_SPOT, nextBallPosition, type SceneContext } from "../../../engine/liveScenes";
import type { LiveView } from "./LivePitch";

const HOLD_AFTER_FULL_TIME_MS = 1200;
/** The ball moves on every few minutes of open play. */
const OPEN_PLAY_EVERY_MINUTES = 3;

export interface Broadcast {
  minute: number;
  /** How many moments of the timeline have happened so far (the feed and the score follow this). */
  revealed: number;
  view: LiveView;
  /** The team a caption belongs to. */
  labelSide: Side | null;
  finished: boolean;
  speed: 1 | 2;
  setSpeed: (speed: 1 | 2) => void;
}

const other = (side: Side): Side => (side === "A" ? "B" : "A");

function restingView(possession: Side): LiveView {
  return { ball: CENTER_SPOT, possession, moves: {}, label: null, card: null, focus: [], moveMs: 500 };
}

/**
 * Runs a match as a broadcast: a clock ticks through the minutes and, whenever a moment of the report
 * is due, the clock waits while its scene plays on the pitch (see engine/liveScenes.ts). Between
 * scenes the ball drifts around in open play. Purely presentational: it replays the finished report
 * and cannot change the result.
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
    view: restingView(ctx.mySide),
    labelSide: null as Side | null,
    finished: false,
  }));
  const [speed, setSpeedState] = useState<1 | 2>(1);
  const speedRef = useRef<1 | 2>(1);
  const doneRef = useRef(onDone);
  useEffect(() => {
    doneRef.current = onDone;
  }, [onDone]);

  useEffect(() => {
    let cancelled = false;
    const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms / speedRef.current));
    const patchView = (changes: Partial<LiveView>) => setState((s) => ({ ...s, view: { ...s.view, ...changes } }));

    let ball = CENTER_SPOT;
    let possession: Side = ctx.mySide;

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
            moves: step.moves,
            label: step.label,
            card: step.card,
            focus: step.focus,
            moveMs: (step.ms * 0.9) / speedRef.current,
          },
        }));
        ball = step.ball;
        await sleep(step.ms);
      }
      if (cancelled) return;
      if (moment.kind === "goal") {
        ball = CENTER_SPOT; // kick-off
        possession = other(moment.side);
      } else {
        possession = moment.kind === "save" ? other(moment.side) : moment.side;
      }
      patchView({ ball, possession, moves: {}, label: null, card: null, focus: [], moveMs: 600 / speedRef.current });
    };

    const run = async () => {
      let next = 0;
      for (let minute = 1; minute <= endMinute; minute++) {
        await sleep(LIVE_MATCH_MS_PER_MINUTE);
        if (cancelled) return;
        setState((s) => ({ ...s, minute }));
        if (minute % OPEN_PLAY_EVERY_MINUTES === 0) {
          if (Math.random() < 0.35) possession = Math.random() * 100 < minePossession ? ctx.mySide : other(ctx.mySide);
          ball = nextBallPosition(ball, possession, ctx, Math.random);
          patchView({ ball, possession, moveMs: 450 / speedRef.current });
        }
        while (next < moments.length && moments[next].minute <= minute) {
          await playScene(next);
          if (cancelled) return;
          next += 1;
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
  }, [moments, ctx, endMinute, minePossession]);

  const setSpeed = (next: 1 | 2) => {
    speedRef.current = next;
    setSpeedState(next);
  };

  return { ...state, speed, setSpeed };
}

