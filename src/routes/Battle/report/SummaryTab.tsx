import { useT } from "../../../i18n";
import type { DuelMoment, DuelReport } from "../../../engine/duel";
import type { Player } from "../../../engine/types";
import { findingText, mineTheirs, sideName, type ReportNames } from "./reportText";
import styles from "./DuelReport.module.css";

interface Props {
  report: DuelReport;
  names: ReportNames;
  getPlayer: (id: string) => Player | undefined;
}

export function SummaryTab({ report, names, getPlayer }: Props) {
  const t = useT();
  const nameOf = (id: string) => getPlayer(id)?.name ?? id;

  const momentText = (moment: DuelMoment) => {
    if (moment.kind === "goal") {
      return (
        <>
          <strong>{nameOf(moment.scorerId)}</strong>
          <span className={styles.momentSub}>
            {moment.assistId ? t("battle.report.assist", { name: nameOf(moment.assistId) }) : t("battle.report.noAssist")}
          </span>
        </>
      );
    }
    if (moment.kind === "save") {
      return <span>{t("battle.report.save", { keeper: nameOf(moment.keeperId), shooter: nameOf(moment.shooterId) })}</span>;
    }
    return <span>{t("battle.report.yellow", { name: nameOf(moment.playerId) })}</span>;
  };

  const icon = (moment: DuelMoment) => (moment.kind === "goal" ? "⚽" : moment.kind === "save" ? "🧤" : "🟨");

  return (
    <div className={styles.stack}>
      <section className={styles.card}>
        <h3 className={styles.cardTitle}>
          {report.winner
            ? t("battle.report.why", { team: sideName(names, report.winner) })
            : t("battle.report.whyDraw")}
        </h3>
        <ul className={styles.reasons}>
          {report.reasons.map((reason) => (
            <li key={`${reason.code}-${reason.side ?? "x"}`}>{findingText(t, "reason", reason, names, reason.side)}</li>
          ))}
        </ul>
      </section>

      <section className={styles.card}>
        <h3 className={styles.cardTitle}>{t("battle.report.timeline")}</h3>
        {report.moments.length === 0 ? (
          <p className={styles.empty}>{t("battle.report.noEvents")}</p>
        ) : (
          <ol className={styles.timeline}>
            {report.moments.map((moment, index) => {
              const mine = moment.side === names.mySide;
              const [scoreMine, scoreTheirs] =
                moment.kind === "goal" ? mineTheirs(names, moment.scoreA, moment.scoreB) : [0, 0];
              return (
                <li
                  key={`${moment.kind}-${moment.minute}-${index}`}
                  className={`${styles.moment} ${mine ? styles.momentMine : styles.momentTheirs} ${
                    moment.kind === "goal" ? styles.momentGoal : ""
                  }`}
                >
                  <span className={styles.minute}>{moment.minute}'</span>
                  <span className={styles.momentIcon} aria-hidden="true">
                    {icon(moment)}
                  </span>
                  <span className={styles.momentBody}>{momentText(moment)}</span>
                  {moment.kind === "goal" && (
                    <span className={styles.momentScore}>
                      {scoreMine}-{scoreTheirs}
                    </span>
                  )}
                </li>
              );
            })}
          </ol>
        )}
      </section>
    </div>
  );
}
