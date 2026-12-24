import { useT } from "../../../i18n";
import type { DuelReport } from "../../../engine/duel";
import type { Side } from "../../../engine/match";
import { findingText, sideName, type ReportNames } from "./reportText";
import { ModelCards } from "./ModelCards";
import styles from "./DuelReport.module.css";

export function AnalysisTab({ report, names }: { report: DuelReport; names: ReportNames }) {
  const t = useT();
  const other: Side = names.mySide === "A" ? "B" : "A";
  return (
    <div className={styles.stack}>
      <ModelCards report={report} names={names} />
      {[names.mySide, other].map((side) => (
        <section key={side} className={styles.card}>
          <h3 className={styles.cardTitle}>{sideName(names, side)}</h3>
          <h4 className={`${styles.subTitle} ${styles.good}`}>{t("battle.report.strengths")}</h4>
          <ul className={`${styles.findings} ${styles.findingsGood}`}>
            {report.profiles[side].strengths.map((f, i) => (
              <li key={`${f.code}-${i}`}>{findingText(t, "finding", f, names, side)}</li>
            ))}
          </ul>
          <h4 className={`${styles.subTitle} ${styles.bad}`}>{t("battle.report.weaknesses")}</h4>
          <ul className={`${styles.findings} ${styles.findingsBad}`}>
            {report.profiles[side].weaknesses.map((f, i) => (
              <li key={`${f.code}-${i}`}>{findingText(t, "finding", f, names, side)}</li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
