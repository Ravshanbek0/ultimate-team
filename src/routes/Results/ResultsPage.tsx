import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useT } from "../../i18n";
import { Button } from "../../components/Button/Button";
import { LineupButton } from "../../components/LineupEditor/LineupButton";
import { assignmentsOfXi, getPlayer, isDraftComplete, useDraftStore } from "../../stores/draftStore";
import { useBudgetStore } from "../../stores/budgetStore";
import { useTournamentStore } from "../../stores/tournamentStore";
import type { XIEntry } from "../../engine/strength";
import type { FormationName } from "../../engine/formations";
import type { ScenarioKind, WorldCupMonteCarloResult } from "../../engine/montecarlo";
import type { SimWorkerMessage, SimWorkerRequest } from "../../workers/sim.worker";
import type { ReportView } from "./resultsUtils";
import { OverviewTab } from "./tabs/OverviewTab";
import { TournamentTab } from "./tabs/TournamentTab";
import { MatchesTab } from "./tabs/MatchesTab";
import { PlayersTab } from "./tabs/PlayersTab";
import { TeamTab } from "./tabs/TeamTab";
import styles from "./ResultsPage.module.css";

type Mode = "draft" | "budget";
type TabKey = "overview" | "tournament" | "matches" | "players" | "team";

const TABS: TabKey[] = ["overview", "tournament", "matches", "players", "team"];
/** Tabs that show one concrete simulated tournament (and so need the scenario switch). */
const SCENARIO_TABS: TabKey[] = ["tournament", "matches", "players"];

interface Progress {
  done: number;
  total: number;
}

function createSeed(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return `${Date.now()}-${Math.random()}`;
}

export function ResultsPage() {
  const t = useT();
  const navigate = useNavigate();
  const { mode: modeParam } = useParams<{ mode: string }>();
  const mode: Mode = modeParam === "budget" ? "budget" : "draft";

  const draftSlots = useDraftStore((s) => s.slots);
  const draftAssignments = useDraftStore((s) => s.assignments);
  const budgetSlots = useBudgetStore((s) => s.slots);
  const budgetAssignments = useBudgetStore((s) => s.assignments);

  const formation = useDraftStore((s) => s.formation);
  const budgetFormation = useBudgetStore((s) => s.formation);
  const slots = mode === "budget" ? budgetSlots : draftSlots;
  const assignments = mode === "budget" ? budgetAssignments : draftAssignments;

  const [progress, setProgress] = useState<Progress | null>(null);
  const [result, setResult] = useState<WorldCupMonteCarloResult | null>(null);
  const [runToken, setRunToken] = useState(0);
  const [tab, setTab] = useState<TabKey>("overview");
  const [scenarioKind, setScenarioKind] = useState<ScenarioKind>("likely");
  const workerRef = useRef<Worker | null>(null);

  const xi: XIEntry[] = useMemo(() => {
    return slots
      .map((slot) => {
        const playerId = assignments[slot.id];
        const player = playerId ? getPlayer(playerId) : undefined;
        return player ? { slot, player } : null;
      })
      .filter((entry): entry is XIEntry => entry !== null);
  }, [slots, assignments]);

  const complete = isDraftComplete(assignments);

  useEffect(() => {
    if (!complete) {
      navigate(`/${mode}`, { replace: true });
      return;
    }

    setResult(null);
    setScenarioKind("likely");
    setProgress({ done: 0, total: 0 });

    const worker = new Worker(new URL("../../workers/sim.worker.ts", import.meta.url), { type: "module" });
    workerRef.current = worker;

    worker.onmessage = (event: MessageEvent<SimWorkerMessage>) => {
      const message = event.data;
      if (message.type === "progress") {
        setProgress({ done: message.done, total: message.total });
      } else {
        setResult(message.result);
      }
    };

    const request: SimWorkerRequest = {
      seed: createSeed(),
      xi,
      userTeamName: t("results.yourTeamName"),
    };
    worker.postMessage(request);

    return () => {
      worker.terminate();
      workerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runToken, complete]);

  const view: ReportView | null = useMemo(() => {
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
    const assignments = assignmentsOfXi(next);
    if (mode === "budget") useBudgetStore.getState().setLineup(nextFormation, assignments);
    else useDraftStore.getState().setLineup(nextFormation, assignments);
    // the odds depend on the XI, so the simulation runs again
    setRunToken((n) => n + 1);
  };

  const startTournament = () => {
    useTournamentStore.getState().begin(xi, t("results.yourTeamName"), mode, mode === "budget" ? budgetFormation : formation);
    navigate("/tournament");
  };

  if (!complete) return null;

  return (
    <main className={styles.results}>
      <header className={styles.header}>
        <button type="button" className={styles.back} onClick={() => navigate(`/${mode}`)}>
          {t("common.back")}
        </button>
        <h1 className={styles.title}>{t("results.title")}</h1>
      </header>

      {!view ? (
        <section className={styles.progressSection}>
          <p className={styles.simulating}>{t("results.simulating")}</p>
          {progress && progress.total > 0 && (
            <>
              <div className={styles.progressBar}>
                <div className={styles.progressFill} style={{ width: `${(progress.done / progress.total) * 100}%` }} />
              </div>
              <p className={styles.progressLabel}>
                {t("results.runsCompleted", { done: progress.done, total: progress.total })}
              </p>
            </>
          )}
        </section>
      ) : (
        <>
          <section className={styles.playCard}>
            <p className={styles.playHint}>{t("results.playTournamentHint")}</p>
            <Button variant="primary" onClick={startTournament}>
              {t("results.playTournament")}
            </Button>
            <LineupButton xi={xi} formation={mode === "budget" ? budgetFormation : formation} onApply={applyLineup} note={t("lineup.note")} />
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
                {t(`results.tab.${key}`)}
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
                {t("results.scenario.note", { runs: view.result.runs, kind: t(`results.scenario.${view.scenario.kind}`) })}{" "}
                {t(`results.finish.${view.scenario.finish}`)}.
              </p>
            </div>
          )}

          {tab === "overview" && <OverviewTab view={view} />}
          {tab === "tournament" && <TournamentTab view={view} />}
          {tab === "matches" && <MatchesTab view={view} />}
          {tab === "players" && <PlayersTab view={view} />}
          {tab === "team" && <TeamTab view={view} />}

          <div className={styles.actions}>
            <Button variant="secondary" onClick={() => setRunToken((n) => n + 1)}>
              {t("results.playAgain")}
            </Button>
            <Button variant="ghost" onClick={() => navigate(`/${mode}`)}>
              {t("results.backToDraft")}
            </Button>
          </div>
        </>
      )}
    </main>
  );
}
