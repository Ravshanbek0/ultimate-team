import { useT } from "../../../i18n";
import { userMatchesOf } from "../../../engine/report";
import type { ReportView } from "../resultsUtils";
import { MatchCard } from "./MatchCard";
import styles from "../Panels.module.css";

export function MatchesTab({ view }: { view: ReportView }) {
  const t = useT();
  const matches = userMatchesOf(view.scenario.record);
  return (
    <div className={styles.stack}>
      <h2 className={styles.cardTitle}>{t("results.matches.title")}</h2>
      {matches.length === 0 && <p className={styles.note}>{t("results.matches.empty")}</p>}
      {matches.map((match, index) => (
        <MatchCard key={index} match={match} ratings={view.scenario.playerReport.matches[index]} view={view} defaultOpen={index === matches.length - 1} />
      ))}
    </div>
  );
}
