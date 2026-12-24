import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { createArcade, playedMatch, stepArcade, type ArcadeGame, type ArcadePhase } from "../../engine/arcade";
import { minuteOf } from "../../engine/arcadeCore";
import { ARCADE, type Tactic } from "../../engine/config";
import type { PlayedMatch } from "../../engine/duel";
import { assignShirtNumbers } from "../../engine/shirtNumbers";
import type { XIEntry } from "../../engine/strength";
import { surname } from "../Results/resultsUtils";
import { drawArcade, updateCamera, type Camera } from "./arcadeDraw";
import type { ArcadeInputHandle } from "./useArcadeInput";

/** What the screen shows besides the canvas. Updated only when it changes, so React re-renders rarely. */
export interface ArcadeHud {
  scoreA: number;
  scoreB: number;
  minute: number;
  phase: ArcadePhase;
  half: 1 | 2;
  /** Who is under the user's control (for the label under the pitch). */
  controlledName: string;
  /** The last event, for the caption and the sound. `seq` grows with every event. */
  event: { seq: number; kind: string; side: "A" | "B" } | null;
  /** The user holds the ball. */
  hasBall: boolean;
  /** The contest button is charged (not recharging, not running). */
  contestReady: boolean;
}

export interface ArcadeGameOptions {
  seed: string;
  xiUser: XIEntry[];
  xiOpp: XIEntry[];
  tactic: Tactic;
  input: ArcadeInputHandle;
  paused: boolean;
  follow: boolean;
  onEvent: (kind: string, side: "A" | "B") => void;
}

/** Runs the hand-played match: fixed-step simulation, camera, drawing. Returns the canvas ref, the HUD and a result getter. */
export function useArcadeGame(opts: ArcadeGameOptions): {
  canvasRef: RefObject<HTMLCanvasElement | null>;
  hud: ArcadeHud;
  result: () => PlayedMatch;
} {
  const { seed, xiUser, xiOpp, tactic, input } = opts;
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const game = useRef<ArcadeGame | null>(null);
  const live = useRef({ paused: opts.paused, follow: opts.follow, onEvent: opts.onEvent });
  // the loop reads the latest props from this ref instead of restarting the match when they change
  useEffect(() => {
    live.current = { paused: opts.paused, follow: opts.follow, onEvent: opts.onEvent };
  });

  const numbers = useMemo(
    () => ({ ...assignShirtNumbers(xiUser.map((e) => e.player)), ...assignShirtNumbers(xiOpp.map((e) => e.player)) }),
    [xiUser, xiOpp],
  );
  const [hud, setHud] = useState<ArcadeHud>({
    scoreA: 0,
    scoreB: 0,
    minute: 1,
    phase: "kickoff",
    half: 1,
    controlledName: "",
    event: null,
    hasBall: false,
    contestReady: true,
  });

  useEffect(() => {
    const g = createArcade({ seed, xiA: xiUser, xiB: xiOpp, tacticA: tactic });
    game.current = g;
    const names = new Map([...xiUser, ...xiOpp].map((e) => [e.player.id, surname(e.player.name)]));
    const cam: Camera = { x: 50, y: 32 };
    let raf = 0;
    let last = performance.now();
    let acc = 0;
    let lastSeq = 0;
    let lastKey = "";

    const frame = (now: number) => {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      const { paused, follow } = live.current;
      if (!paused && g.phase !== "ended") {
        acc += dt;
        const held = input.held();
        const press = input.takePresses();
        let first = true;
        while (acc >= ARCADE.STEP) {
          stepArcade(g, {
            dx: held.dx,
            dy: held.dy,
            pass: first && press.pass,
            shoot: first && press.shoot,
            switchPlayer: first && press.switchPlayer,
            contest: first && press.contest,
          });
          first = false;
          acc -= ARCADE.STEP;
          if (g.event && g.event.seq !== lastSeq) {
            lastSeq = g.event.seq;
            live.current.onEvent(g.event.kind, g.event.side);
          }
        }
      }
      updateCamera(cam, g, dt);
      const canvas = canvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext("2d");
        const dpr = window.devicePixelRatio || 1;
        const w = canvas.clientWidth;
        const h = canvas.clientHeight;
        if (ctx && w > 0 && h > 0) {
          if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
            canvas.width = Math.round(w * dpr);
            canvas.height = Math.round(h * dpr);
          }
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          const me = g.bodies[g.controlled];
          drawArcade(ctx, w, h, g, cam, follow, { numbers, controlledName: me ? (names.get(me.id) ?? "") : "" });
        }
      }
      const me = g.bodies[g.controlled];
      const next: ArcadeHud = {
        scoreA: g.score.A,
        scoreB: g.score.B,
        minute: g.phase === "ended" ? 90 : minuteOf(g),
        phase: g.phase,
        half: g.half,
        controlledName: me ? (names.get(me.id) ?? "") : "",
        event: g.event ? { seq: g.event.seq, kind: g.event.kind, side: g.event.side } : null,
        hasBall: g.ball.owner !== null && g.ball.owner === g.controlled,
        contestReady: g.contestCd <= 0 && !g.contest,
      };
      const key = `${next.scoreA}|${next.scoreB}|${next.minute}|${next.phase}|${next.half}|${next.controlledName}|${next.event?.seq ?? 0}|${next.hasBall}|${next.contestReady}`;
      if (key !== lastKey) {
        lastKey = key;
        setHud(next);
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
    // the match is created once per mount; a different seed is a different match (the parent re-keys the component)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return {
    canvasRef,
    hud,
    result: () => {
      const g = game.current;
      if (!g) return { goals: [] };
      return playedMatch(g);
    },
  };
}
