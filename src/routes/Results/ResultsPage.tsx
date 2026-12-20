import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useT } from "../../i18n";
import { Button } from "../../components/Button/Button";
import { getPlayer, isDraftComplete, useDraftStore } from "../../stores/draftStore";
import { useBudgetStore } from "../../stores/budgetStore";
import type { XIEntry } from "../../engine/strength";
import type { WorldCupMonteCarloResult } from "../../engine/montecarlo";
import type { UserMatchLog } from "../../engine/worldcup";
import type { SimWorkerMessage, SimWorkerRequest } from "../../workers/sim.worker";
import styles from "./ResultsPage.module.css";

type Mode = "draft" | "budget";

function matchOutcome(match: UserMatchLog): "win" | "loss" | "draw" {
  if (match.wentToPenalties) return match.wonShootout ? "win" : "loss";
  if (match.goalsFor > match.goalsAgainst) return "win";
  if (match.goalsFor < match.goalsAgainst) return "loss";
  return "draw";
}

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

  const slots = mode === "budget" ? budgetSlots : draftSlots;
  const assignments = mode === "budget" ? budgetAssignments : draftAssignments;

  const [progress, setProgress] = useState<Progress | null>(null);
  const [result, setResult] = useState<WorldCupMonteCarloResult | null>(null);
  const [runToken, setRunToken] = useState(0);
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

  if (!complete) return null;

  const percent = (value: number) => `${Math.round(value * 100)}%`;

  return (
    <main className={styles.results}>
      <header className={styles.header}>
        <button type="button" className={styles.back} onClick={() => navigate(`/${mode}`)}>
          {t("common.back")}
        </button>
        <h1 className={styles.title}>{t("results.title")}</h1>
      </header>

      {!result ? (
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
          <section className={styles.matchLog}>
            <h2 className={styles.matchLogTitle}>{t("results.matchLog.title")}</h2>
            <ul className={styles.matchLogList}>
              {result.sampleMatches.map((match, index) => {
                const outcome = matchOutcome(match);
                const note = match.wentToPenalties
                  ? t("results.matchLog.penalties")
                  : match.wentToExtraTime
                    ? t("results.matchLog.extraTime")
                    : null;
                return (
                  <li key={index} className={styles.matchRow}>
                    <span className={styles.matchRound}>{t(`results.matchLog.round.${match.round}`)}</span>
                    <span className={styles.matchOpponent}>{match.opponentName}</span>
                    <span className={`${styles.matchScore} ${styles[`matchScore_${outcome}`]}`}>
                      {match.goalsFor}:{match.goalsAgainst}
                      {note && <span className={styles.matchNote}> {note}</span>}
                    </span>
                  </li>
                );
              })}
            </ul>
            {result.sampleMatches.length > 0 && (
              <p className={styles.matchLogEnd}>
                {(() => {
                  const last = result.sampleMatches[result.sampleMatches.length - 1];
                  return last.round === "final" && matchOutcome(last) === "win"
                    ? t("results.matchLog.championEnd")
                    : t("results.matchLog.eliminatedAfter");
                })()}
              </p>
            )}
          </section>

          <section className={styles.stageGrid}>
            <StatRow label={t("results.champion")} value={percent(result.stageProbabilities.champion)} highlight />
            <StatRow label={t("results.final")} value={percent(result.stageProbabilities.final)} />
            <StatRow label={t("results.semifinal")} value={percent(result.stageProbabilities.semifinal)} />
            <StatRow label={t("results.quarterfinal")} value={percent(result.stageProbabilities.quarterfinal)} />
            <StatRow label={t("results.roundOf16")} value={percent(result.stageProbabilities.roundOf16)} />
            <StatRow label={t("results.roundOf32")} value={percent(result.stageProbabilities.roundOf32)} />
            <StatRow label={t("results.thirdPlace")} value={percent(result.stageProbabilities.thirdPlace)} />
          </section>

          <section className={styles.goalsRow}>
            <div className={styles.goalStat}>
              <span className={styles.goalValue}>{result.avgGoalsFor.toFixed(2)}</span>
              <span className={styles.goalLabel}>{t("results.avgGoalsFor")}</span>
            </div>
            <div className={styles.goalStat}>
              <span className={styles.goalValue}>{result.avgGoalsAgainst.toFixed(2)}</span>
              <span className={styles.goalLabel}>{t("results.avgGoalsAgainst")}</span>
            </div>
          </section>

          <section className={styles.scorers}>
            <h2 className={styles.scorersTitle}>{t("results.topScorers")}</h2>
            <ul className={styles.scorersList}>
              {result.topScorers.slice(0, 5).map(({ playerId, avgGoals }) => {
                const player = getPlayer(playerId);
                return (
                  <li key={playerId} className={styles.scorerRow}>
                    <span>{player?.name ?? playerId}</span>
                    <span className={styles.scorerGoals}>{avgGoals.toFixed(2)}</span>
                  </li>
                );
              })}
            </ul>
          </section>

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

function StatRow({ label, value, highlight = false }: { label: string; value: string; highlight?: boolean }) {
  return (
    <div className={`${styles.statRow} ${highlight ? styles.statRowHighlight : ""}`}>
      <span className={styles.statLabel}>{label}</span>
      <span className={styles.statValue}>{value}</span>
    </div>
  );
}
