import { useT } from "../../../i18n";
import { USER_TEAM_ID } from "../../../engine/worldcup";
import { ratingTone, surname, type ReportView } from "../resultsUtils";
import styles from "../Panels.module.css";

const COLS = "1fr 2.2rem 2.2rem 2.7rem 2.8rem";

export function PlayersTab({ view }: { view: ReportView }) {
  const t = useT();
  const { result, scenario, xi, teamName, playerName } = view;
  const { playerReport, goldenBoot } = scenario;
  const slotOf = new Map(xi.map((e) => [e.player.id, e.slot.position]));

  return (
    <div className={styles.stack}>
      <section className={styles.card}>
        <h2 className={styles.cardTitle}>{t("results.players.title")}</h2>
        <div className={styles.table}>
          <div className={`${styles.row} ${styles.rowHead}`} style={{ gridTemplateColumns: COLS }}>
            <span>{t("results.col.player")}</span>
            <span className={styles.cellNum}>{t("results.col.goals")}</span>
            <span className={styles.cellNum}>{t("results.col.assists")}</span>
            <span className={styles.cellNum}>{t("results.col.cleanSheets")}</span>
            <span className={styles.cellNum}>{t("results.col.rating")}</span>
          </div>
          {playerReport.players.map((p) => (
            <div
              key={p.playerId}
              className={`${styles.row} ${p.playerId === playerReport.mvpId ? styles.rowMine : ""}`}
              style={{ gridTemplateColumns: COLS }}
            >
              <span className={styles.cellName}>
                {surname(playerName(p.playerId))} <span className={styles.note}>{slotOf.get(p.playerId)}</span>
                {p.playerId === playerReport.mvpId && <span className={styles.chip} style={{ marginLeft: 6 }}>MVP</span>}
              </span>
              <span className={styles.cellNum}>{p.goals}</span>
              <span className={styles.cellNum}>{p.assists}</span>
              <span className={styles.cellNum}>{p.cleanSheets}</span>
              <span className={styles.cellNum}>
                <span className={`${styles.rating} ${styles[`rating_${ratingTone(p.avgRating)}`]}`}>{p.avgRating.toFixed(1)}</span>
              </span>
            </div>
          ))}
        </div>
        <p className={styles.note}>{t("results.players.note")}</p>
      </section>

      <section className={styles.card}>
        <h2 className={styles.cardTitle}>{t("results.players.goldenBoot")}</h2>
        <div className={styles.table}>
          {goldenBoot.map((entry, i) => (
            <div
              key={entry.playerId}
              className={`${styles.row} ${entry.teamId === USER_TEAM_ID ? styles.rowMine : ""}`}
              style={{ gridTemplateColumns: "1.4rem 1fr 2rem 2rem" }}
            >
              <span className={styles.note}>{i + 1}</span>
              <span className={styles.cellName}>
                {surname(playerName(entry.playerId))} <span className={styles.note}>{teamName(entry.teamId)}</span>
              </span>
              <span className={`${styles.cellNum} ${styles.cellStrong}`}>{entry.goals}</span>
              <span className={styles.cellNum}>{entry.assists}</span>
            </div>
          ))}
        </div>
      </section>

      <section className={styles.card}>
        <h2 className={styles.cardTitle}>{t("results.players.avgGoals", { runs: result.runs })}</h2>
        {result.topScorers.slice(0, 5).map(({ playerId, avgGoals }) => (
          <div key={playerId} className={styles.barRow}>
            <span className={styles.barLabel}>{surname(playerName(playerId))}</span>
            <div className={styles.barTrack}>
              <div className={styles.barFill} style={{ width: `${(avgGoals / result.topScorers[0].avgGoals) * 100}%` }} />
            </div>
            <span className={styles.barValue}>{avgGoals.toFixed(2)}</span>
          </div>
        ))}
      </section>
    </div>
  );
}
