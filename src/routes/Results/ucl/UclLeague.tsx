import { useT } from "../../../i18n";
import { UCL_USER_ID } from "../../../engine/uclMonteCarlo";
import type { UclView } from "./uclView";
import styles from "../Panels.module.css";
import uclStyles from "./UclResults.module.css";

const COLUMNS = "1.6rem 1fr 1.1rem 1.1rem 1.1rem 1.4rem 1.4rem 1.8rem";

/** The 36-club league table of one fully played season, with the qualification zones marked. */
export function UclLeague({ view }: { view: UclView }) {
  const t = useT();
  const { table } = view.scenario.run;
  return (
    <div className={styles.stack}>
      <section className={styles.card}>
        <h2 className={styles.cardTitle}>{t("ucl.table.title")}</h2>
        <div className={styles.table}>
          <div className={`${styles.row} ${styles.rowHead}`} style={{ gridTemplateColumns: COLUMNS }}>
            <span>#</span>
            <span>{t("results.col.team")}</span>
            <span className={styles.cellNum}>{t("results.col.won")}</span>
            <span className={styles.cellNum}>{t("results.col.drawn")}</span>
            <span className={styles.cellNum}>{t("results.col.lost")}</span>
            <span className={styles.cellNum}>{t("results.col.gf")}</span>
            <span className={styles.cellNum}>{t("results.col.ga")}</span>
            <span className={styles.cellNum}>{t("results.col.pts")}</span>
          </div>
          {table.map((row, i) => {
            const zone = i < 8 ? uclStyles.zoneDirect : i < 24 ? uclStyles.zonePlayoff : uclStyles.zoneOut;
            return (
              <div
                key={row.teamId}
                className={`${styles.row} ${row.teamId === UCL_USER_ID ? styles.rowMine : ""} ${i === 8 || i === 24 ? uclStyles.zoneLine : ""}`}
                style={{ gridTemplateColumns: COLUMNS }}
              >
                <span className={uclStyles.position}>
                  <i className={`${uclStyles.swatch} ${zone}`} />
                  {i + 1}
                </span>
                <span className={styles.cellName}>{view.teamName(row.teamId)}</span>
                <span className={styles.cellNum}>{row.won}</span>
                <span className={styles.cellNum}>{row.drawn}</span>
                <span className={styles.cellNum}>{row.lost}</span>
                <span className={styles.cellNum}>{row.goalsFor}</span>
                <span className={styles.cellNum}>{row.goalsAgainst}</span>
                <span className={`${styles.cellNum} ${styles.cellStrong}`}>{row.points}</span>
              </div>
            );
          })}
        </div>
        <p className={styles.note}>{t("ucl.table.note")}</p>
      </section>
    </div>
  );
}
