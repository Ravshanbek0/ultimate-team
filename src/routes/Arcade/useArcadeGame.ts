import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { createArcade, playedMatch, stepArcade, type ArcadeGame, type ArcadeInput, type ArcadePhase } from "../../engine/arcade";
import { minuteOf, NO_INPUT } from "../../engine/arcadeCore";
import { frameFromGame, snapshotOf, toPitchInput, type Snapshot } from "../../engine/arcadeSnapshot";
import { ARCADE, type Tactic } from "../../engine/config";
import type { PlayedMatch } from "../../engine/duel";
import { assignShirtNumbers } from "../../engine/shirtNumbers";
import type { XIEntry } from "../../engine/strength";
import type { RosterEntry, Scene3D } from "../../components/Match3D/Scene3D";
import { surname } from "../Results/resultsUtils";
import type { ArcadeInputHandle } from "./useArcadeInput";

/** What the screen shows besides the 3D view. Updated only when it changes, so React re-renders rarely. */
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

export const INITIAL_HUD: ArcadeHud = {
  scoreA: 0,
  scoreB: 0,
  minute: 1,
  phase: "kickoff",
  half: 1,
  controlledName: "",
  event: null,
  hasBall: false,
  contestReady: true,
};

/** The host's side of an online match: the guest's input comes in, a snapshot goes out after every step. */
export interface HostLink {
  /** The guest's latest input (held stick; each press delivered once). */
  takeRemote: () => ArcadeInput;
  sendSnapshot: (s: Snapshot) => void;
}

export interface ArcadeGameOptions {
  seed: string;
  xiUser: XIEntry[];
  xiOpp: XIEntry[];
  tactic: Tactic;
  input: ArcadeInputHandle;
  paused: boolean;
  follow: boolean;
  sceneRef: RefObject<Scene3D | null>;
  onEvent: (kind: string, side: "A" | "B") => void;
  /** Online 1v1, host side: a second person plays side B. */
  host?: HostLink;
}

export function rosterOf(xiA: XIEntry[], xiB: XIEntry[]): { roster: RosterEntry[]; numbers: Record<string, number> } {
  const numbers = { ...assignShirtNumbers(xiA.map((e) => e.player)), ...assignShirtNumbers(xiB.map((e) => e.player)) };
  const mk = (xi: XIEntry[], side: "A" | "B"): RosterEntry[] =>
    xi.map((e) => ({ side, number: numbers[e.player.id] ?? 0, keeper: e.slot.position === "GK", name: surname(e.player.name) }));
  return { roster: [...mk(xiA, "A"), ...mk(xiB, "B")], numbers };
}

/** Runs the hand-played match: fixed-step simulation, 3D drawing, and (online host) the link to the second player. */
export function useArcadeGame(opts: ArcadeGameOptions): {
  hud: ArcadeHud;
  result: () => PlayedMatch;
  game: RefObject<ArcadeGame | null>;
} {
  const { seed, xiUser, xiOpp, tactic, input } = opts;
  const game = useRef<ArcadeGame | null>(null);
  const live = useRef({ paused: opts.paused, follow: opts.follow, onEvent: opts.onEvent, host: opts.host });
  // the loop reads the latest props from this ref instead of restarting the match when they change
  useEffect(() => {
    live.current = { paused: opts.paused, follow: opts.follow, onEvent: opts.onEvent, host: opts.host };
  });

  const names = useMemo(() => new Map([...xiUser, ...xiOpp].map((e) => [e.player.id, surname(e.player.name)])), [xiUser, xiOpp]);
  const [hud, setHud] = useState<ArcadeHud>(INITIAL_HUD);

  useEffect(() => {
    const g = createArcade({ seed, xiA: xiUser, xiB: xiOpp, tacticA: tactic, humanB: Boolean(opts.host) });
    game.current = g;
    let raf = 0;
    let last = performance.now();
    let acc = 0;
    let lastSeq = 0;
    let lastKey = "";
    let n = 0;

    const frame = (now: number) => {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      const { paused, follow, host } = live.current;
      if (!paused && g.phase !== "ended") {
        acc += dt;
        const held = input.held();
        const press = input.takePresses();
        let first = true;
        while (acc >= ARCADE.STEP) {
          const remote = host ? host.takeRemote() : NO_INPUT;
          stepArcade(
            g,
            {
              dx: held.dx,
              dy: held.dy,
              pass: first && press.pass,
              shoot: first && press.shoot,
              switchPlayer: first && press.switchPlayer,
              contest: first && press.contest,
            },
            remote,
          );
          first = false;
          acc -= ARCADE.STEP;
          n += 1;
          if (host) host.sendSnapshot(snapshotOf(g, n));
          if (g.event && g.event.seq !== lastSeq) {
            lastSeq = g.event.seq;
            live.current.onEvent(g.event.kind, g.event.side);
          }
        }
      }
      const scene = opts.sceneRef.current;
      if (scene) {
        scene.mode = follow ? "follow" : "wide";
        scene.render(frameFromGame(g), dt);
      }
      const me = g.bodies[g.ctl.A.controlled];
      const next: ArcadeHud = {
        scoreA: g.score.A,
        scoreB: g.score.B,
        minute: g.phase === "ended" ? 90 : minuteOf(g),
        phase: g.phase,
        half: g.half,
        controlledName: me ? (names.get(me.id) ?? "") : "",
        event: g.event ? { seq: g.event.seq, kind: g.event.kind, side: g.event.side } : null,
        hasBall: g.ball.owner !== null && g.ball.owner === g.ctl.A.controlled,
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
    hud,
    game,
    result: () => {
      const g = game.current;
      if (!g) return { goals: [] };
      return playedMatch(g);
    },
  };
}

export { toPitchInput };
