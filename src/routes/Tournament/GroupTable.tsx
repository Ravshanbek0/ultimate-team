import { useT } from "../../i18n";
import type { PlayState } from "../../engine/tournamentPlay";
import { groupStandings } from "../../engine/tournamentPlay";
import styles from "./Tournament.module.css";

/** One group's table, with the top two (who advance for sure) marked and the user's row highlighted. */
export function GroupTable({ play, groupId }: { play: PlayState; groupId: string }) {
  const t = useT();
  const rows = groupStandings(play, groupId);
  return (
    <section className={styles.card}>
      <h3 className={styles.cardTitle}>{t("results.group.title", { group: groupId })}</h3>
      <div className={`${styles.tableRow} ${styles.tableHead}`}>
        <span>{t("tour.col.team")}</span>
        <span>{t("tour.col.played")}</span>
        <span>{t("tour.col.won")}</span>
        <span>{t("tour.col.drawn")}</span>
        <span>{t("tour.col.lost")}</span>
        <span>{t("tour.col.gd")}</span>
        <span>{t("tour.col.pts")}</span>
      </div>
      {rows.map((row, index) => (
        <div
          key={row.team.id}
          className={`${styles.tableRow} ${row.team.isUser ? styles.tableMine : ""} ${index < 2 ? styles.tableAdvance : ""}`}
        >
          <span className={styles.teamCell}>
            <span className={styles.pos}>{index + 1}</span>
            {row.team.name}
          </span>
          <span>{row.played}</span>
          <span>{row.won}</span>
          <span>{row.drawn}</span>
          <span>{row.lost}</span>
          <span>{row.goalsFor - row.goalsAgainst}</span>
          <strong>{row.points}</strong>
        </div>
      ))}
      <p className={styles.note}>{t("tour.table.note")}</p>
    </section>
  );
}
