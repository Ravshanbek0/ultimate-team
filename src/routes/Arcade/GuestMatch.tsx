import { useEffect, useMemo, useRef, useState } from "react";
import { minuteOf } from "../../engine/arcadeCore";
import type { PlayedMatch } from "../../engine/duel";
import { toPitchInput, type Snapshot } from "../../engine/arcadeSnapshot";
import type { XIEntry } from "../../engine/strength";
import type { Scene3D } from "../../components/Match3D/Scene3D";
import { InputSender, SnapshotBuffer } from "../../net/matchWire";
import type { PeerLink } from "../../net/peerLink";
import { useT } from "../../i18n";
import { MatchScreen } from "./MatchScreen";
import { INITIAL_HUD, rosterOf, type ArcadeHud } from "./useArcadeGame";
import { useArcadeInput } from "./useArcadeInput";
import { useMatchFeedback } from "./useMatchFeedback";

interface Props {
  link: PeerLink;
  /** The host's XI (side A) and mine (side B): the same canonical order the host's game uses. */
  xiHost: XIEntry[];
  xiMe: XIEntry[];
  nameMe: string;
  nameHost: string;
  onFinish: (played: PlayedMatch) => void;
  onAbort: () => void;
  leaveAsk?: string;
}

const SEND_EVERY_MS = 1000 / 30;

/** The guest of an online match: sends the stick and buttons to the host, draws what the host says is happening. */
export function GuestMatch({ link, xiHost, xiMe, nameMe, nameHost, onFinish, onAbort, leaveAsk }: Props) {
  const t = useT();
  const input = useArcadeInput();
  const feedback = useMatchFeedback("B");
  const sceneRef = useRef<Scene3D | null>(null);
  const [follow, setFollow] = useState(true);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [hud, setHud] = useState<ArcadeHud>(INITIAL_HUD);
  const [played, setPlayed] = useState<PlayedMatch | null>(null);
  const [lost, setLost] = useState(false);
  const live = useRef({ follow, onEvent: feedback.onEvent });
  const { roster } = useMemo(() => rosterOf(xiHost, xiMe), [xiHost, xiMe]);
  const names = useMemo(() => roster.map((r) => r.name), [roster]);

  useEffect(() => {
    live.current = { follow, onEvent: feedback.onEvent };
  });

  useEffect(() => {
    const buffer = new SnapshotBuffer();
    const sender = new InputSender();
    let lastEv = 0;
    let lastKey = "";
    let raf = 0;
    let last = performance.now();

    const show = (s: Snapshot) => {
      const me = s.c[1] >= 0 ? names[s.c[1]] : "";
      const next: ArcadeHud = {
        scoreA: s.s[0],
        scoreB: s.s[1],
        minute: s.ph === "ended" ? 90 : minuteOf({ t: s.t } as Parameters<typeof minuteOf>[0]),
        phase: s.ph,
        half: s.h,
        controlledName: me,
        event: s.ev,
        hasBall: s.b[2] >= 0 && s.b[2] === s.c[1],
        contestReady: s.cd <= 0 && !s.ct,
      };
      const key = `${next.scoreA}|${next.scoreB}|${next.minute}|${next.phase}|${next.half}|${next.controlledName}|${next.hasBall}|${next.contestReady}`;
      if (key !== lastKey) {
        lastKey = key;
        setHud(next);
      }
      if (s.ev && s.ev.seq !== lastEv) {
        lastEv = s.ev.seq;
        live.current.onEvent(s.ev.kind, s.ev.side);
      }
    };

    link.onFast((m) => {
      if (m.k === "snap") {
        buffer.push(m.s);
        show(m.s);
      }
    });
    link.onControl((m) => {
      if (m.k === "end") setPlayed(m.played);
    });
    link.onClose(() => setLost(true));

    const timer = window.setInterval(() => {
      const held = input.held();
      const press = input.takePresses();
      if (press.pass) sender.press("pass");
      if (press.shoot) sender.press("shoot");
      if (press.switchPlayer) sender.press("switchPlayer");
      if (press.contest) sender.press("contest");
      const pitch = toPitchInput(held, true);
      link.sendFast(sender.packet(pitch.dx, pitch.dy));
    }, SEND_EVERY_MS);

    const frame = (now: number) => {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      const f = buffer.frame(dt);
      const scene = sceneRef.current;
      if (scene && f) {
        scene.mode = live.current.follow ? "follow" : "wide";
        scene.render(f, dt);
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => {
      window.clearInterval(timer);
      cancelAnimationFrame(raf);
    };
    // one connection, one match: created once per mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const ended = hud.phase === "ended";
  return (
    <MatchScreen
      roster={roster}
      mineSide="B"
      sceneRef={sceneRef}
      hud={hud}
      nameMine={nameMe}
      nameTheirs={nameHost}
      input={input}
      follow={follow}
      onToggleFollow={() => setFollow((f) => !f)}
      paused={false}
      onTogglePause={null}
      caption={feedback.caption}
      soundOn={feedback.sound.enabled}
      onToggleSound={feedback.sound.toggle}
      onLeave={() => (confirmLeave ? onAbort() : setConfirmLeave(true))}
      confirmLeave={confirmLeave}
      onCancelLeave={() => setConfirmLeave(false)}
      onFinish={() => played && onFinish(played)}
      finishLabel={ended && !played ? t("live.waitingResult") : undefined}
      status={lost && !ended ? t("live.lost") : null}
      leaveAsk={leaveAsk}
    />
  );
}
