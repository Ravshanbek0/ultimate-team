import { useEffect, useMemo, useRef, useState } from "react";
import type { PlayedMatch } from "../../engine/duel";
import type { Tactic } from "../../engine/config";
import type { XIEntry } from "../../engine/strength";
import type { Scene3D } from "../../components/Match3D/Scene3D";
import { MatchScreen } from "./MatchScreen";
import { rosterOf, useArcadeGame, type HostLink } from "./useArcadeGame";
import { useArcadeInput } from "./useArcadeInput";
import { useMatchFeedback } from "./useMatchFeedback";

interface Props {
  seed: string;
  tactic: Tactic;
  xiUser: XIEntry[];
  xiOpp: XIEntry[];
  nameUser: string;
  nameOpp: string;
  /** The final whistle has gone and the user chose to continue. */
  onFinish: (played: PlayedMatch) => void;
  /** The user left the match before it ended. */
  onAbort: () => void;
  /** Online 1v1, host side: the second person plays the opponent. */
  host?: HostLink;
  /** Text shown over the pitch (connection state). */
  status?: string | null;
  /** The final whistle has gone (called once, before the user presses continue). */
  onEnded?: (played: PlayedMatch) => void;
  leaveAsk?: string;
}

/** A match played by hand on the 3D pitch: the computer plays the opponent and the other ten (or a second person online). */
export function ArcadeMatch({ seed, tactic, xiUser, xiOpp, nameUser, nameOpp, onFinish, onAbort, host, status, onEnded, leaveAsk }: Props) {
  const input = useArcadeInput();
  const feedback = useMatchFeedback("A");
  const sceneRef = useRef<Scene3D | null>(null);
  const [paused, setPaused] = useState(false);
  const [follow, setFollow] = useState(true);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const { roster } = useMemo(() => rosterOf(xiUser, xiOpp), [xiUser, xiOpp]);

  const { hud, result } = useArcadeGame({
    seed,
    xiUser,
    xiOpp,
    tactic,
    input,
    paused: paused || confirmLeave,
    follow,
    sceneRef,
    onEvent: feedback.onEvent,
    host,
  });

  const endedSent = useRef(false);
  useEffect(() => {
    if (hud.phase === "ended" && !endedSent.current) {
      endedSent.current = true;
      onEnded?.(result());
    }
  }, [hud.phase, onEnded, result]);

  return (
    <MatchScreen
      roster={roster}
      mineSide="A"
      sceneRef={sceneRef}
      hud={hud}
      nameMine={nameUser}
      nameTheirs={nameOpp}
      input={input}
      follow={follow}
      onToggleFollow={() => setFollow((f) => !f)}
      paused={paused}
      onTogglePause={host ? null : () => setPaused((p) => !p)}
      caption={feedback.caption}
      soundOn={feedback.sound.enabled}
      onToggleSound={feedback.sound.toggle}
      onLeave={() => (confirmLeave ? onAbort() : setConfirmLeave(true))}
      confirmLeave={confirmLeave}
      onCancelLeave={() => setConfirmLeave(false)}
      onFinish={() => onFinish(result())}
      status={status}
      leaveAsk={leaveAsk}
    />
  );
}
