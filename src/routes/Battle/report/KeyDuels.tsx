import { useT } from "../../../i18n";
import type { DuelReport } from "../../../engine/duel";
import type { Side } from "../../../engine/match";
import type { Player } from "../../../engine/types";
import { sideName, type ReportNames } from "./reportText";
import styles from "./DuelReport.module.css";

interface Props {
  report: DuelReport;
  names: ReportNames;
  getPlayer: (id: string) => Player | undefined;
}

/** The individual duels of the match: each attacker against the players who marked him. */
export function KeyDuels({ report, names, getPlayer }: Props) {
  const t = useT();
  const nameOf = (id: string) => getPlayer(id)?.name ?? id;
  const mine = names.mySide;
  const sides: Side[] = mine === "A" ? ["A", "B"] : ["B", "A"];
  if (sides.every((s) => report.duels[s].length === 0)) return null;

  return (
    <section className={styles.card}>
      <h3 className={styles.cardTitle}>{t("battle.report.duels.title")}</h3>
      {sides.map((side) => (
        <div key={side}>
          <h4 className={styles.subTitle}>{sideName(names, side)}</h4>
          {[...report.duels[side]]
            .sort((a, b) => b.pWin * b.attempts - a.pWin * a.attempts)
            .map((d) => (
              <div key={d.attackerId} className={styles.areaRow}>
                <span>
                  {t("battle.report.duels.row", {
                    attacker: nameOf(d.attackerId),
                    markers: d.markerIds.slice(0, 3).map(nameOf).join(", "),
                    helpers: d.supporterIds.slice(0, 3).map(nameOf).join(", "),
                    won: d.won,
                    attempts: d.attempts,
                  })}
                </span>
                <span className={`${styles.areaDiff} ${d.pWin >= 0.5 ? styles.areaGood : styles.areaBad}`}>{Math.round(d.pWin * 100)}%</span>
              </div>
            ))}
        </div>
      ))}
      <p className={styles.hint}>{t("battle.report.duels.note")}</p>
    </section>
  );
}
