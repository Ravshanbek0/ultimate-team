import { useT } from "../../../i18n";
import type { DuelReport } from "../../../engine/duel";
import type { PositionLine } from "../../../engine/types";
import { mineTheirs, type ReportNames } from "./reportText";
import styles from "./DuelReport.module.css";

const LINES: PositionLine[] = ["GK", "DEF", "MID", "FWD"];

interface RowProps {
  label: string;
  mine: number;
  theirs: number;
  /** More is not better (cards): the bar still shows the share, but neither number is highlighted as leading. */
  neutral?: boolean;
  decimals?: number;
  suffix?: string;
}

function StatRow({ label, mine, theirs, neutral, decimals = 0, suffix = "" }: RowProps) {
  const total = mine + theirs;
  const share = total > 0 ? (mine / total) * 100 : 50;
  const format = (n: number) => `${n.toFixed(decimals)}${suffix}`;
  return (
    <div className={styles.statRow}>
      <div className={styles.statHead}>
        <span className={`${styles.statNum} ${mine > theirs && !neutral ? styles.statLead : ""}`}>{format(mine)}</span>
        <span className={styles.statLabel}>{label}</span>
        <span className={`${styles.statNum} ${theirs > mine && !neutral ? styles.statLead : ""}`}>{format(theirs)}</span>
      </div>
      <div className={styles.statBar} aria-hidden="true">
        <span className={styles.statBarMine} style={{ width: `${share}%` }} />
      </div>
    </div>
  );
}

export function StatsTab({ report, names }: { report: DuelReport; names: ReportNames }) {
  const t = useT();
  const { stats, profiles } = report;
  const pair = (a: number, b: number) => mineTheirs(names, a, b);
  const [possMine, possTheirs] = pair(stats.possessionA, stats.possessionB);
  const [shotsMine, shotsTheirs] = pair(stats.shotsA, stats.shotsB);
  const [onMine, onTheirs] = pair(stats.onTargetA, stats.onTargetB);
  const [xgMine, xgTheirs] = pair(stats.xgA, stats.xgB);
  const [yMine, yTheirs] = pair(stats.yellowA, stats.yellowB);
  const [rMine, rTheirs] = pair(stats.redA ?? 0, stats.redB ?? 0);
  const [cornersMine, cornersTheirs] = pair(report.extras.cornersA, report.extras.cornersB);
  const [foulsMine, foulsTheirs] = pair(report.extras.foulsA, report.extras.foulsB);
  const mine = profiles[names.mySide];
  const theirs = profiles[names.mySide === "A" ? "B" : "A"];

  return (
    <div className={styles.stack}>
      <section className={styles.card}>
        <h3 className={styles.cardTitle}>{t("battle.report.tab.stats")}</h3>
        <StatRow label={t("battle.report.stat.possession")} mine={possMine} theirs={possTheirs} suffix="%" />
        <StatRow label={t("battle.report.stat.shots")} mine={shotsMine} theirs={shotsTheirs} />
        <StatRow label={t("battle.report.stat.onTarget")} mine={onMine} theirs={onTheirs} />
        <StatRow label={t("battle.report.stat.xg")} mine={xgMine} theirs={xgTheirs} decimals={2} />
        <StatRow label={t("battle.report.stat.corners")} mine={cornersMine} theirs={cornersTheirs} />
        <StatRow label={t("battle.report.stat.fouls")} mine={foulsMine} theirs={foulsTheirs} neutral />
        <StatRow label={t("battle.report.stat.yellow")} mine={yMine} theirs={yTheirs} neutral />
        <StatRow label={t("battle.report.stat.red")} mine={rMine} theirs={rTheirs} neutral />
      </section>

      <section className={styles.card}>
        <h3 className={styles.cardTitle}>{t("battle.report.lineCompare")}</h3>
        {LINES.map((line) => (
          <StatRow
            key={line}
            label={t(`battle.report.line.${line}`)}
            mine={mine.lineAvg[line]}
            theirs={theirs.lineAvg[line]}
            decimals={1}
          />
        ))}
        <StatRow label={t("battle.report.overallAttack")} mine={mine.attack} theirs={theirs.attack} decimals={1} />
        <StatRow label={t("battle.report.overallDefense")} mine={mine.defense} theirs={theirs.defense} decimals={1} />
      </section>
    </div>
  );
}
