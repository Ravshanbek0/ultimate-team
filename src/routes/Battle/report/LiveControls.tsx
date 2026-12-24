import { useT } from "../../../i18n";
import { LIVE_SPEEDS, type LiveSpeed } from "../../../engine/config";
import styles from "./LiveMatch.module.css";

interface Props {
  speed: LiveSpeed;
  onSpeed: (speed: LiveSpeed) => void;
  /** No speed choice (1v1: everyone watches at one fixed pace): the speed buttons are not shown. */
  fixedSpeed?: boolean;
  camera: "follow" | "full";
  onCamera: () => void;
  sound: boolean;
  onSound: () => void;
  onSkip: () => void;
}

/** Speed (1x/2x/3x), camera (follow the action / whole pitch), sound on/off and skip. */
export function LiveControls({ speed, onSpeed, fixedSpeed, camera, onCamera, sound, onSound, onSkip }: Props) {
  const t = useT();
  return (
    <div className={styles.controls}>
      {!fixedSpeed && (
        <div className={styles.speeds} role="group" aria-label={t("battle.live.speed")}>
          {LIVE_SPEEDS.map((value) => (
            <button key={value} type="button" className={styles.speed} aria-pressed={speed === value} onClick={() => onSpeed(value)}>
              {value}×
            </button>
          ))}
        </div>
      )}
      <button
        type="button"
        className={styles.toggle}
        aria-pressed={camera === "follow"}
        aria-label={t("battle.live.camera")}
        onClick={onCamera}
      >
        {camera === "follow" ? t("battle.live.camera.follow") : t("battle.live.camera.full")}
      </button>
      <button
        type="button"
        className={styles.toggle}
        aria-pressed={sound}
        aria-label={t(sound ? "battle.live.sound.on" : "battle.live.sound.off")}
        onClick={onSound}
      >
        {sound ? "🔊" : "🔇"}
      </button>
      <button type="button" className={styles.skip} onClick={onSkip}>
        {t("battle.live.skip")}
      </button>
    </div>
  );
}
