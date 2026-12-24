import { useT } from "../../i18n";
import { FORMATIONS, type FormationName } from "../../engine/formations";
import styles from "./LobbyPage.module.css";

interface Props {
  value: FormationName;
  onChange: (formation: FormationName) => void;
}

/** The six formations as a button grid; each player of a 1v1 picks their own. */
export function FormationPicker({ value, onChange }: Props) {
  const t = useT();
  return (
    <div className={styles.modeBox} role="group" aria-label={t("home.formation")}>
      <span className={styles.modeTitle}>{t("home.formation")}</span>
      <div className={styles.formationGrid}>
        {(Object.keys(FORMATIONS) as FormationName[]).map((f) => (
          <button
            key={f}
            type="button"
            aria-pressed={value === f}
            className={`${styles.modeBtn} ${value === f ? styles.modeBtnActive : ""}`}
            onClick={() => onChange(f)}
          >
            {f}
          </button>
        ))}
      </div>
      <p className={styles.modeHint}>{t("lobby.formationHint")}</p>
    </div>
  );
}
