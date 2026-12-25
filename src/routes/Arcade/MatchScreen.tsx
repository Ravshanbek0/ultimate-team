import { useEffect, useState, type RefObject } from "react";
import { useT } from "../../i18n";
import { Match3D } from "../../components/Match3D/Match3D";
import type { RosterEntry, Scene3D } from "../../components/Match3D/Scene3D";
import { KIT } from "../Battle/report/liveKit";
import { Joystick } from "./Joystick";
import type { ArcadeHud } from "./useArcadeGame";
import type { MatchCaption } from "./useMatchFeedback";
import type { ArcadeButton, ArcadeInputHandle } from "./useArcadeInput";
import styles from "./ArcadeMatch.module.css";

interface Props {
  roster: RosterEntry[];
  mineSide: "A" | "B";
  sceneRef: RefObject<Scene3D | null>;
  hud: ArcadeHud;
  nameMine: string;
  nameTheirs: string;
  input: ArcadeInputHandle;
  follow: boolean;
  onToggleFollow: () => void;
  /** Pause is only offered in a match against the computer. */
  paused: boolean;
  onTogglePause: (() => void) | null;
  caption: MatchCaption | null;
  soundOn: boolean;
  onToggleSound: () => void;
  onLeave: () => void;
  onFinish: () => void;
  /** Extra line over the pitch (connection state of an online match). */
  status?: string | null;
  confirmLeave: boolean;
  onCancelLeave: () => void;
  finishLabel?: string;
  /** Overrides the "leave this match?" question. */
  leaveAsk?: string;
}

const lockLandscape = async () => {
  try {
    await document.documentElement.requestFullscreen?.({ navigationUI: "hide" });
  } catch {
    /* not allowed here (e.g. iOS Safari): the fixed full-window layout still applies */
  }
  try {
    const orientation = screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> };
    await orientation.lock?.("landscape");
  } catch {
    /* only works in fullscreen on some browsers */
  }
};

const unlock = () => {
  try {
    screen.orientation?.unlock?.();
    if (document.fullscreenElement) void document.exitFullscreen();
  } catch {
    /* ignore */
  }
};

/** The full-window match: 3D view, scoreboard on top, stick bottom left, buttons bottom right (like a console football game). */
export function MatchScreen(p: Props) {
  const t = useT();
  const { hud, mineSide } = p;
  const mirrored = mineSide === "B";
  const [portrait, setPortrait] = useState(() => window.innerHeight > window.innerWidth);

  useEffect(() => {
    void lockLandscape();
    const onResize = () => setPortrait(window.innerHeight > window.innerWidth);
    window.addEventListener("resize", onResize);
    return () => {
      window.removeEventListener("resize", onResize);
      unlock();
    };
  }, []);

  const tap = (button: ArcadeButton) => () => p.input.press(button);
  const ended = hud.phase === "ended";
  const scoreMine = mineSide === "A" ? hud.scoreA : hud.scoreB;
  const scoreTheirs = mineSide === "A" ? hud.scoreB : hud.scoreA;
  const banner =
    hud.phase === "halftime" ? t("arcade.halftime") : hud.phase === "kickoff" && hud.minute <= 1 && hud.scoreA + hud.scoreB === 0 ? t("arcade.kickoff") : null;

  return (
    <section className={styles.root} aria-label={t("arcade.play")}>
      <div className={styles.stage}>
        <Match3D
          className={styles.canvas}
          roster={p.roster}
          mineSide={mineSide}
          mirrored={mirrored}
          sceneRef={p.sceneRef}
          unsupported={t("arcade.noWebgl")}
        />

        <header className={styles.board}>
          <span className={styles.team}>
            <i className={styles.dot} style={{ background: KIT.mine.shirt }} />
            {p.nameMine}
          </span>
          <span className={styles.score} aria-live="polite">
            {scoreMine} : {scoreTheirs}
            <small>{hud.minute}'</small>
          </span>
          <span className={`${styles.team} ${styles.teamRight}`}>
            {p.nameTheirs}
            <i className={styles.dot} style={{ background: KIT.theirs.shirt }} />
          </span>
        </header>

        <div className={styles.toolbar}>
          {p.onTogglePause && (
            <button type="button" className={styles.tool} aria-pressed={p.paused} onClick={p.onTogglePause} disabled={ended}>
              {p.paused ? "▶" : "⏸"}
            </button>
          )}
          <button type="button" className={styles.tool} aria-pressed={p.follow} onClick={p.onToggleFollow} aria-label={t("battle.live.camera")}>
            🎥
          </button>
          <button
            type="button"
            className={styles.tool}
            aria-pressed={p.soundOn}
            aria-label={t(p.soundOn ? "battle.live.sound.on" : "battle.live.sound.off")}
            onClick={p.onToggleSound}
          >
            {p.soundOn ? "🔊" : "🔇"}
          </button>
          <button type="button" className={styles.tool} onClick={p.onLeave} disabled={ended} aria-label={t("arcade.leave")}>
            ✕
          </button>
        </div>

        {p.caption && (
          <div key={p.caption.key} className={`${styles.caption} ${p.caption.good ? styles.captionGood : styles.captionBad}`}>
            {p.caption.text}
          </div>
        )}
        {banner && !ended && <div className={styles.banner}>{banner}</div>}
        {p.paused && !p.confirmLeave && <div className={styles.banner}>{t("arcade.paused")}</div>}
        {p.status && <div className={styles.status}>{p.status}</div>}
        {hud.controlledName && !ended && <div className={styles.ballTag}>{hud.hasBall ? `⚽ ${hud.controlledName}` : hud.controlledName}</div>}
        {portrait && !ended && <div className={styles.rotate}>{t("arcade.rotate")}</div>}

        {p.confirmLeave && (
          <div className={styles.modal} role="dialog" aria-modal="true">
            <p>{p.leaveAsk ?? t("arcade.leaveAsk")}</p>
            <div className={styles.modalRow}>
              <button type="button" className={styles.tool} onClick={p.onCancelLeave}>
                {t("arcade.leaveNo")}
              </button>
              <button type="button" className={`${styles.tool} ${styles.danger}`} onClick={p.onLeave}>
                {t("arcade.leaveYes")}
              </button>
            </div>
          </div>
        )}
        {ended && (
          <div className={styles.modal} role="dialog" aria-modal="true">
            <h2>{t("arcade.fulltime")}</h2>
            <p className={styles.finalScore}>
              {scoreMine} : {scoreTheirs}
            </p>
            <button type="button" className={styles.primary} onClick={p.onFinish}>
              {p.finishLabel ?? t("arcade.continue")}
            </button>
          </div>
        )}

        <div className={styles.dockLeft}>
          <Joystick onMove={p.input.setStick} />
        </div>
        <div className={styles.dockRight}>
          <button type="button" className={`${styles.action} ${styles.shoot}`} onPointerDown={tap("shoot")}>
            {t("arcade.shoot")}
          </button>
          <button type="button" className={`${styles.action} ${styles.pass}`} onPointerDown={tap("pass")}>
            {t("arcade.pass")}
          </button>
          <button
            type="button"
            className={`${styles.action} ${styles.small} ${styles.contestBtn} ${hud.contestReady ? "" : styles.recharging}`}
            aria-label={t("arcade.contestHelp")}
            onPointerDown={tap("contest")}
          >
            {t("arcade.contest")}
          </button>
          <button type="button" className={`${styles.action} ${styles.small} ${styles.switchBtn}`} onPointerDown={tap("switchPlayer")}>
            {t("arcade.switch")}
          </button>
        </div>
      </div>
    </section>
  );
}
