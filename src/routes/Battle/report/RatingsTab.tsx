import { useMemo, useState } from "react";
import { useT } from "../../../i18n";
import type { DuelReport } from "../../../engine/duel";
import type { Side } from "../../../engine/match";
import type { Player } from "../../../engine/types";
import { assignShirtNumbers } from "../../../engine/shirtNumbers";
import { sideName, type ReportNames } from "./reportText";
import styles from "./DuelReport.module.css";

interface Props {
  report: DuelReport;
  names: ReportNames;
  getPlayer: (id: string) => Player | undefined;
}

export function RatingsTab({ report, names, getPlayer }: Props) {
  const t = useT();
  const [side, setSide] = useState<Side>(names.mySide);
  const other: Side = names.mySide === "A" ? "B" : "A";
  const rows = report.players.filter((p) => p.side === side).sort((a, b) => b.rating - a.rating);
  const numbers = useMemo(
    () => assignShirtNumbers(rows.map((r) => getPlayer(r.playerId)).filter((p): p is Player => Boolean(p))),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [report, side, getPlayer],
  );

  return (
    <div className={styles.stack}>
      <div className={styles.subTabs} role="tablist">
        {[names.mySide, other].map((s) => (
          <button
            key={s}
            type="button"
            role="tab"
            aria-selected={side === s}
            className={`${styles.subTab} ${side === s ? styles.subTabActive : ""}`}
            onClick={() => setSide(s)}
          >
            {sideName(names, s)}
          </button>
        ))}
      </div>
      <ul className={styles.ratingList}>
        {rows.map((row) => (
          <li key={row.playerId} className={`${styles.ratingRow} ${row.isMotm ? styles.ratingMotm : ""}`}>
            <span className={styles.ratingPos}>
              <b className={styles.ratingNo}>{numbers[row.playerId]}</b>
              {row.position}
            </span>
            <span className={styles.ratingName}>
              {getPlayer(row.playerId)?.name ?? row.playerId}
              {row.isMotm && <em className={styles.motmTag}>★ {t("battle.report.motm")}</em>}
              {(row.goals > 0 || row.assists > 0 || row.shots > 0 || row.faced > 0 || row.sentOff || row.dribbles > 0 || row.tackles > 0) && (
                <span className={styles.ratingBadges}>
                  {row.goals > 0 && <span>⚽ {t("battle.report.goalsShort", { n: row.goals })}</span>}
                  {row.assists > 0 && <span>🅰 {t("battle.report.assistsShort", { n: row.assists })}</span>}
                  {row.headers > 0 && <span>{t("battle.report.headersShort", { n: row.headers })}</span>}
                  {row.shots > 0 && <span>{t("battle.report.shotsShort", { n: row.shots })}</span>}
                  {row.faced > 0 && (
                    <span>
                      🧤 {t("battle.report.savesShort", { saves: row.saves, faced: row.faced, pct: Math.round((100 * row.saves) / row.faced) })}
                    </span>
                  )}
                  {row.dribbles > 0 && <span>{t("battle.report.dribblesShort", { won: row.dribblesWon, n: row.dribbles })}</span>}
                  {row.tackles > 0 && <span>{t("battle.report.stopsShort", { n: row.tackles })}</span>}
                  {row.sentOff && <span>🟥 {t("battle.report.sentOffTag")}</span>}
                </span>
              )}
            </span>
            <span
              className={`${styles.ratingValue} ${row.rating >= 8 ? styles.rateHigh : row.rating < 6 ? styles.rateLow : ""}`}
            >
              {row.rating.toFixed(1)}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
