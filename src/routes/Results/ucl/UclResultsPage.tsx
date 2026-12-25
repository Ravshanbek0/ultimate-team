import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useT } from "../../../i18n";
import { Button } from "../../../components/Button/Button";
import { LineupButton } from "../../../components/LineupEditor/LineupButton";
import { assignmentsOfXi, getPlayer, isDraftComplete, useDraftStore } from "../../../stores/draftStore";
import { useUclTournamentStore } from "../../../stores/uclTournamentStore";
import type { XIEntry } from "../../../engine/strength";
import type { FormationName } from "../../../engine/formations";
import type { UclMonteCarloResult, UclScenarioKind } from "../../../engine/uclMonteCarlo";
import type { UclSimMessage, UclSimRequest } from "../../../workers/uclSim.worker";
import type { UclView } from "./uclView";
import { UclOverview } from "./UclOverview";
import { UclLeague } from "./UclLeague";
import { UclKnockout } from "./UclKnockout";
import { UclTeam } from "./UclTeam";
import styles from "../ResultsPage.module.css";

type TabKey = "overview" | "league" | "knockout" | "team";
const TABS: TabKey[] = ["overview", "league", "knockout", "team"];
/** Tabs that show one concrete simulated season (and so need the scenario switch). */
const SCENARIO_TABS: TabKey[] = ["league", "knockout", "team"];

function createSeed(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return `${Date.now()}-${Math.random()}`;
}

/** Results of a drafted XI in the Champions League: 5000 simulated seasons, run in a worker. */
export function UclResultsPage() {
  const t = useT();
  const navigate = useNavigate();
  const slots = useDraftStore((s) => s.slots);
  const assignments = useDraftStore((s) => s.assignments);
  const formation = useDraftStore((s) => s.formation);
  const complete = isDraftComplete(assignments);

  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [result, setResult] = useState<UclMonteCarloResult | null>(null);
  const [runToken, setRunToken] = useState(0);
  const [tab, setTab] = useState<TabKey>("overview");
  const [scenarioKind, setScenarioKind] = useState<UclScenarioKind>("likely");
  const workerRef = useRef<Worker | null>(null);

  const xi: XIEntry[] = useMemo(
    () =>
      slots
        .map((slot) => {
          const playerId = assignments[slot.id];
          const player = playerId ? getPlayer(playerId) : undefined;
          return player ? { slot, player } : null;
        })
        .filter((entry): entry is XIEntry => entry !== null),
    [slots, assignments],
  );

  useEffect(() => {
    if (!complete) {
      navigate("/draft", { replace: true });
      return;
    }
    setResult(null);
    setScenarioKind("likely");
    setProgress({ done: 0, total: 0 });
    const worker = new Worker(new URL("../../../workers/uclSim.worker.ts", import.meta.url), { type: "module" });
    workerRef.current = worker;
    worker.onmessage = (event: MessageEvent<UclSimMessage>) => {
      const message = event.data;
      if (message.type === "progress") setProgress({ done: message.done, total: message.total });
      else setResult(message.result);
    };
    const request: UclSimRequest = { seed: createSeed(), xi, userTeamName: t("results.yourTeamName") };
    worker.postMessage(request);
    return () => {
      worker.terminate();
      workerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runToken, complete]);

  const view: UclView | null = useMemo(() => {
    if (!result) return null;
    const scenario = result.scenarios.find((s) => s.kind === scenarioKind) ?? result.scenarios[0];
    const names = new Map(result.teams.map((team) => [team.id, team.name]));
    return {
      result,
      scenario,
      xi,
      teamName: (id) => names.get(id) ?? id,
      playerName: (id) => getPlayer(id)?.name ?? id,
    };
  }, [result, scenarioKind, xi]);

  const applyLineup = (next: XIEntry[], nextFormation: FormationName) => {
    useDraftStore.getState().setLineup(nextFormation, assignmentsOfXi(next));
    setRunToken((n) => n + 1);
  };

  const startTournament = () => {
    useUclTournamentStore.getState().begin(xi, t("results.yourTeamName"), formation);
    navigate("/ucl-tournament");
  };

  if (!complete) return null;

  return (
    <main className={styles.results}>
      <header className={styles.header}>
        <button type="button" className={styles.back} onClick={() => navigate("/draft")}>
          {t("common.back")}
        </button>
        <h1 className={styles.title}>{t("ucl.title")}</h1>
      </header>

      {!view ? (
        <section className={styles.progressSection}>
          <p className={styles.simulating}>{t("results.simulating")}</p>
          {progress && progress.total > 0 && (
            <>
              <div className={styles.progressBar}>
                <div className={styles.progressFill} style={{ width: `${(progress.done / progress.total) * 100}%` }} />
              </div>
              <p className={styles.progressLabel}>{t("results.runsCompleted", { done: progress.done, total: progress.total })}</p>
            </>
          )}
        </section>
      ) : (
        <>
          <section className={styles.playCard}>
            <p className={styles.playHint}>{t("ucl.play.hint")}</p>
            <Button variant="primary" onClick={startTournament}>
              {t("results.playTournament")}
            </Button>
            <LineupButton xi={xi} formation={formation} onApply={applyLineup} note={t("lineup.note")} />
          </section>

          <nav className={styles.tabs} role="tablist">
            {TABS.map((key) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={tab === key}
                className={`${styles.tab} ${tab === key ? styles.tabActive : ""}`}
                onClick={() => setTab(key)}
              >
                {t(`ucl.tab.${key}`)}
              </button>
            ))}
          </nav>

          {SCENARIO_TABS.includes(tab) && view.result.scenarios.length > 1 && (
            <div className={styles.scenarioBar}>
              <div className={styles.segment} role="group">
                {view.result.scenarios.map((s) => (
                  <button
                    key={s.kind}
                    type="button"
                    aria-pressed={view.scenario.kind === s.kind}
                    className={`${styles.segmentBtn} ${view.scenario.kind === s.kind ? styles.segmentActive : ""}`}
                    onClick={() => setScenarioKind(s.kind)}
                  >
                    {t(`results.scenario.${s.kind}`)}
                  </button>
                ))}
              </div>
              <p className={styles.scenarioNote}>
                {t("ucl.scenario.note", { runs: view.result.runs, kind: t(`results.scenario.${view.scenario.kind}`) })}{" "}
                {t(`ucl.finish.${view.scenario.finish}`)}.
              </p>
            </div>
          )}

          {tab === "overview" && <UclOverview view={view} />}
          {tab === "league" && <UclLeague view={view} />}
          {tab === "knockout" && <UclKnockout view={view} />}
          {tab === "team" && <UclTeam view={view} />}

          <div className={styles.actions}>
            <Button variant="secondary" onClick={() => setRunToken((n) => n + 1)}>
              {t("results.playAgain")}
            </Button>
            <Button variant="ghost" onClick={() => navigate("/draft")}>
              {t("results.backToDraft")}
            </Button>
          </div>
        </>
      )}
    </main>
  );
}
