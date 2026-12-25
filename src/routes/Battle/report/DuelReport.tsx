import { useState } from "react";
import { useT } from "../../../i18n";
import type { DuelReport } from "../../../engine/duel";
import type { Side } from "../../../engine/match";
import type { Player } from "../../../engine/types";
import type { ShootoutState } from "../../../engine/penalty";
import { SummaryTab } from "./SummaryTab";
import { StatsTab } from "./StatsTab";
import { AnalysisTab } from "./AnalysisTab";
import { RatingsTab } from "./RatingsTab";
import type { ReportNames } from "./reportText";
import styles from "./DuelReport.module.css";

type Tab = "summary" | "stats" | "analysis" | "ratings";
const TABS: Tab[] = ["summary", "stats", "analysis", "ratings"];

interface Props {
  report: DuelReport;
  mySide: Side;
  myName: string;
  opponentName: string;
  getPlayer: (id: string) => Player | undefined;
  shootout?: ShootoutState | null;
}

export function DuelReportView({ report, mySide, myName, opponentName, getPlayer, shootout }: Props) {
  const t = useT();
  const [tab, setTab] = useState<Tab>("summary");
  const names: ReportNames = { mine: myName, opponent: opponentName, mySide };

  return (
    <section className={styles.report} aria-label={t("battle.report.title")}>
      <div className={styles.tabs} role="tablist">
        {TABS.map((id) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            className={`${styles.tab} ${tab === id ? styles.tabActive : ""}`}
            onClick={() => setTab(id)}
          >
            {t(`battle.report.tab.${id}`)}
          </button>
        ))}
      </div>
      {tab === "summary" && <SummaryTab report={report} names={names} getPlayer={getPlayer} shootout={shootout} />}
      {tab === "stats" && <StatsTab report={report} names={names} />}
      {tab === "analysis" && <AnalysisTab report={report} names={names} getPlayer={getPlayer} />}
      {tab === "ratings" && <RatingsTab report={report} names={names} getPlayer={getPlayer} />}
    </section>
  );
}
