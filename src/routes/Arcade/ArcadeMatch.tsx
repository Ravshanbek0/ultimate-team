import { useCallback, useEffect, useRef, useState } from "react";
import { useT } from "../../i18n";
import type { PlayedMatch } from "../../engine/duel";
import type { Tactic } from "../../engine/config";
import type { XIEntry } from "../../engine/strength";
import { useLiveSound } from "../Battle/report/liveSound";
import { KIT } from "../Battle/report/liveKit";
import { Joystick } from "./Joystick";
import { useArcadeGame } from "./useArcadeGame";
import { useArcadeInput, type ArcadeButton } from "./useArcadeInput";
import styles from "./ArcadeMatch.module.css";

interface Props {
  seed: string;
  tactic: Tactic;
  xiUser: XIEntry[];
  xiOpp: XIEntry[];
  nameUser: string;
  nameOpp: string;
  /** The final whistle has gone and the user chose to see the report. */
  onFinish: (played: PlayedMatch) => void;
  /** The user left the match before it ended. */
  onAbort: () => void;
}

const CAPTION_MS = 1500;

/** A match played by hand: joystick and buttons on a 2D pitch, the computer plays the opponent and the other ten. */
export function ArcadeMatch({ seed, tactic, xiUser, xiOpp, nameUser, nameOpp, onFinish, onAbort }: Props) {
  const t = useT();
  const input = useArcadeInput();
  const sound = useLiveSound();
  const [paused, setPaused] = useState(false);
  const [follow, setFollow] = useState(true);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [caption, setCaption] = useState<{ key: number; text: string; good: boolean } | null>(null);
  const captionTimer = useRef<number | undefined>(undefined);

  const onEvent = useCallback(
    (kind: string, side: "A" | "B") => {
      const mine = side === "A";
      if (kind === "goal") {
        sound.cue(mine ? "roar" : "groan");
        setCaption({ key: Date.now(), text: t(mine ? "arcade.event.goal" : "arcade.event.goalOpp"), good: mine });
      } else if (kind === "save") {
        sound.cue("groan");
        // `side` of a save is the team whose keeper made it
        setCaption({ key: Date.now(), text: t("arcade.event.save"), good: mine });
      } else if (kind === "contest") {
        sound.cue("whistle");
        setCaption({ key: Date.now(), text: t("arcade.event.contest"), good: mine });
      } else if (kind === "shot") {
        sound.cue("kick");
      } else if (kind === "whistle") {
        sound.cue("whistle");
      }
      window.clearTimeout(captionTimer.current);
      captionTimer.current = window.setTimeout(() => setCaption(null), CAPTION_MS);
    },
    [sound, t],
  );
  useEffect(() => () => window.clearTimeout(captionTimer.current), []);

  const { canvasRef, hud, result } = useArcadeGame({
    seed,
    xiUser,
    xiOpp,
    tactic,
    input,
    paused: paused || confirmLeave,
    follow,
    onEvent,
  });

  const tap = (button: ArcadeButton) => () => input.press(button);
  const ended = hud.phase === "ended";
  const banner = hud.phase === "halftime" ? t("arcade.halftime") : hud.phase === "kickoff" && hud.minute <= 1 && hud.scoreA + hud.scoreB === 0 ? t("arcade.kickoff") : null;

  return (
    <section className={styles.root} aria-label={t("arcade.play")}>
      <header className={styles.board}>
        <span className={styles.team}>
          <i className={styles.dot} style={{ background: KIT.mine.shirt }} />
          {nameUser}
        </span>
        <span className={styles.score} aria-live="polite">
          {hud.scoreA} : {hud.scoreB}
          <small>{hud.minute}'</small>
        </span>
        <span className={`${styles.team} ${styles.teamRight}`}>
          {nameOpp}
          <i className={styles.dot} style={{ background: KIT.theirs.shirt }} />
        </span>
      </header>

      <div className={styles.toolbar}>
        <button type="button" className={styles.tool} aria-pressed={paused} onClick={() => setPaused((p) => !p)} disabled={ended}>
          {paused ? t("arcade.resume") : t("arcade.pause")}
        </button>
        <button type="button" className={styles.tool} aria-pressed={follow} onClick={() => setFollow((f) => !f)}>
          {follow ? t("battle.live.camera.follow") : t("battle.live.camera.full")}
        </button>
        <button
          type="button"
          className={styles.tool}
          aria-pressed={sound.enabled}
          aria-label={t(sound.enabled ? "battle.live.sound.on" : "battle.live.sound.off")}
          onClick={sound.toggle}
        >
          {sound.enabled ? "🔊" : "🔇"}
        </button>
        <button type="button" className={styles.tool} onClick={() => setConfirmLeave(true)} disabled={ended}>
          {t("arcade.leave")}
        </button>
      </div>

      <div className={styles.stage}>
        <canvas ref={canvasRef} className={styles.canvas} />
        {caption && (
          <div key={caption.key} className={`${styles.caption} ${caption.good ? styles.captionGood : styles.captionBad}`}>
            {caption.text}
          </div>
        )}
        {banner && !ended && <div className={styles.banner}>{banner}</div>}
        {paused && !confirmLeave && <div className={styles.banner}>{t("arcade.paused")}</div>}
        {hud.hasBall && !ended && <div className={styles.ballTag}>{t("arcade.hasBall")}</div>}
        {confirmLeave && (
          <div className={styles.modal} role="dialog" aria-modal="true">
            <p>{t("arcade.leaveAsk")}</p>
            <div className={styles.modalRow}>
              <button type="button" className={styles.tool} onClick={() => setConfirmLeave(false)}>
                {t("arcade.leaveNo")}
              </button>
              <button type="button" className={`${styles.tool} ${styles.danger}`} onClick={onAbort}>
                {t("arcade.leaveYes")}
              </button>
            </div>
          </div>
        )}
        {ended && (
          <div className={styles.modal} role="dialog" aria-modal="true">
            <h2>{t("arcade.fulltime")}</h2>
            <p className={styles.finalScore}>
              {hud.scoreA} : {hud.scoreB}
            </p>
            <button type="button" className={styles.primary} onClick={() => onFinish(result())}>
              {t("arcade.continue")}
            </button>
          </div>
        )}
      </div>

      <div className={styles.dock}>
        <Joystick onMove={input.setStick} />
        <div className={styles.buttons}>
          <button type="button" className={`${styles.action} ${styles.shoot}`} onPointerDown={tap("shoot")}>
            {t("arcade.shoot")}
          </button>
          <button type="button" className={`${styles.action} ${styles.pass}`} onPointerDown={tap("pass")}>
            {t("arcade.pass")}
          </button>
          <button
            type="button"
            className={`${styles.action} ${styles.wide} ${styles.contestBtn} ${hud.contestReady ? "" : styles.recharging}`}
            aria-label={t("arcade.contestHelp")}
            onPointerDown={tap("contest")}
          >
            {t("arcade.contest")}
          </button>
          <button type="button" className={`${styles.action} ${styles.wide}`} onPointerDown={tap("switchPlayer")}>
            {t("arcade.switch")}
          </button>
        </div>
      </div>
      <p className={styles.hint}>{t("arcade.controls.keys")}</p>
    </section>
  );
}
