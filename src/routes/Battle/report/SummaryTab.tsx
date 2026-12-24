import { useT } from "../../../i18n";
import type { DuelMoment, DuelReport } from "../../../engine/duel";
import type { Player } from "../../../engine/types";
import type { ShootoutState } from "../../../engine/penalty";
import { findingText, mineTheirs, sideName, type ReportNames } from "./reportText";
import styles from "./DuelReport.module.css";

interface Props {
  report: DuelReport;
  names: ReportNames;
  getPlayer: (id: string) => Player | undefined;
  shootout?: ShootoutState | null;
}

export function SummaryTab({ report, names, getPlayer, shootout }: Props) {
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

  const [winMine, winTheirs] = mineTheirs(names, report.forecast.winA, report.forecast.winB);
  const pct = (p: number) => Math.round(p * 100);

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
        <h3 className={styles.cardTitle}>{t("battle.report.forecast.title")}</h3>
        <div className={styles.forecastBar} aria-hidden="true">
          <span className={styles.fcMine} style={{ width: `${winMine * 100}%` }} />
          <span className={styles.fcDraw} style={{ width: `${report.forecast.draw * 100}%` }} />
          <span className={styles.fcTheirs} style={{ width: `${winTheirs * 100}%` }} />
        </div>
        <div className={styles.forecastLegend}>
          <span>
            {names.mine} <strong>{pct(winMine)}%</strong>
          </span>
          <span>
            {t("battle.report.forecast.draw")} <strong>{pct(report.forecast.draw)}%</strong>
          </span>
          <span>
            {names.opponent} <strong>{pct(winTheirs)}%</strong>
          </span>
        </div>
        <p className={styles.hint}>
          {t("battle.report.forecast.exact", { pct: Math.max(1, Math.round(report.forecast.scoreProb * 100)) })}{" "}
          {t("battle.report.forecast.hint")}
        </p>
      </section>

      {shootout && shootout.status === "finished" && shootout.winner && (
        <section className={styles.card}>
          <h3 className={styles.cardTitle}>{t("battle.report.pen.title")}</h3>
          <p className={styles.hint}>
            {t("battle.report.pen.result", {
              team: sideName(names, shootout.winner),
              a: shootout.score[shootout.winner],
              b: shootout.score[shootout.winner === "A" ? "B" : "A"],
            })}
          </p>
          <ol className={styles.timeline}>
            {shootout.kicks.map((k) => (
              <li
                key={k.index}
                className={`${styles.moment} ${k.shooterSide === names.mySide ? styles.momentMine : styles.momentTheirs}`}
              >
                <span className={styles.minute}>{k.index + 1}</span>
                <span aria-hidden="true">{k.outcome === "goal" ? "⚽" : k.outcome === "saved" ? "🧤" : "✖"}</span>
                <span className={styles.momentBody}>
                  <strong>{nameOf(k.shooterId)}</strong>
                  <span className={styles.momentSub}>{t(`battle.pen.${k.outcome}`)}</span>
                </span>
              </li>
            ))}
          </ol>
        </section>
      )}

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
