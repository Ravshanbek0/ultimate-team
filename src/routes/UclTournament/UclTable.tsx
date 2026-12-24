import { useState } from "react";
import { useT } from "../../i18n";
import { leagueTable, type UclPlayState } from "../../engine/uclPlay";
import { UCL_USER_ID } from "../../engine/uclMonteCarlo";
import { uclTeamName } from "./uclPlayUtils";
import styles from "../Tournament/Tournament.module.css";
import zoneStyles from "../Results/ucl/UclResults.module.css";

const NEIGHBOURS = 3;

/** The 36-club league-phase table; by default only the clubs around the user's, with a switch for all of them. */
export function UclTable({ play }: { play: UclPlayState }) {
  const t = useT();
  const [all, setAll] = useState(false);
  const rows = leagueTable(play);
  const me = rows.findIndex((r) => r.teamId === UCL_USER_ID);
  const from = Math.max(0, Math.min(me - NEIGHBOURS, rows.length - (2 * NEIGHBOURS + 1)));
  const shown = all ? rows.map((row, i) => ({ row, i })) : rows.map((row, i) => ({ row, i })).slice(from, from + 2 * NEIGHBOURS + 1);

  return (
    <section className={styles.card}>
      <h3 className={styles.cardTitle}>{t("ucl.table.title")}</h3>
      <div className={`${styles.tableRow} ${styles.uclRow} ${styles.tableHead}`}>
        <span>{t("tour.col.team")}</span>
        <span>{t("tour.col.played")}</span>
        <span>{t("tour.col.won")}</span>
        <span>{t("tour.col.drawn")}</span>
        <span>{t("tour.col.lost")}</span>
        <span>{t("tour.col.gd")}</span>
        <span>{t("tour.col.pts")}</span>
      </div>
      {shown.map(({ row, i }) => {
        const zone = i < 8 ? zoneStyles.zoneDirect : i < 24 ? zoneStyles.zonePlayoff : zoneStyles.zoneOut;
        return (
          <div key={row.teamId} className={`${styles.tableRow} ${styles.uclRow} ${row.teamId === UCL_USER_ID ? styles.tableMine : ""}`}>
            <span className={styles.teamCell}>
              <i className={`${zoneStyles.swatch} ${styles.zoneDot} ${zone}`} />
              <span className={styles.pos}>{i + 1}</span>
              {uclTeamName(play, row.teamId)}
            </span>
            <span>{row.played}</span>
            <span>{row.won}</span>
            <span>{row.drawn}</span>
            <span>{row.lost}</span>
            <span>{row.goalsFor - row.goalsAgainst}</span>
            <strong>{row.points}</strong>
          </div>
        );
      })}
      <button type="button" className={styles.linkBtn} onClick={() => setAll((v) => !v)}>
        {all ? t("ucl.play.showLess") : t("ucl.play.showAll")}
      </button>
      <p className={styles.note}>{t("ucl.play.table.note")}</p>
    </section>
  );
}
