import { useT } from "../../i18n";
import { Button } from "../../components/Button/Button";
import type { Player } from "../../engine/types";
import type { ShootoutState } from "../../engine/penalty";
import { UCL_USER_ID } from "../../engine/uclMonteCarlo";
import { userPosition, type UclPlayState } from "../../engine/uclPlay";
import { UCL_USER_SIDE, type UclActiveMatch } from "../../stores/uclTournamentStore";
import { DuelReportView } from "../Battle/report/DuelReport";
import { PenaltyShootout } from "../Battle/report/PenaltyShootout";
import type { ReportNames } from "../Battle/report/reportText";
import { UclRoundTies } from "./UclRoundTies";
import { UclTable } from "./UclTable";
import { roundKey, tieAggregate } from "./uclPlayUtils";
import styles from "../Tournament/Tournament.module.css";

interface Props {
  play: UclPlayState;
  match: UclActiveMatch;
  shootout: ShootoutState | null;
  getPlayer: (id: string) => Player | undefined;
  onContinue: () => void;
}

const noop = () => {};

/** What the finished match means for the season, as one sentence. */
function meaning(t: ReturnType<typeof useT>, play: UclPlayState, match: UclActiveMatch): string {
  const f = match.fixture;
  if (f.round === "league") {
    const pos = userPosition(play);
    if (f.matchday !== 8) return t("ucl.play.after.league", { n: pos });
    if (pos <= 8) return t("ucl.play.after.direct", { n: pos });
    return pos <= 24 ? t("ucl.play.after.playoff", { n: pos }) : t("ucl.play.after.eliminated", { n: pos });
  }
  if (!f.decider) return t("ucl.play.after.leg1");
  const tie = play.ties.find((x) => x.round === f.round && x.involvesUser)!;
  if (tie.winnerId !== UCL_USER_ID) return t("ucl.play.after.out");
  return f.round === "final" ? t("ucl.play.after.champion") : t("ucl.play.after.through");
}

/** Right after a match: the result, what it means for the season, and the full match report. */
export function UclAfter({ play, match, shootout, getPlayer, onContinue }: Props) {
  const t = useT();
  const f = match.fixture;
  const names: ReportNames = { mine: f.user.name, opponent: f.opponent.name, mySide: UCL_USER_SIDE };
  const outcome = match.goalsUser === match.goalsOpp ? "draw" : match.goalsUser > match.goalsOpp ? "win" : "loss";
  const tie = f.knockout ? play.ties.find((x) => x.round === f.round && x.involvesUser) : undefined;
  const aggregate = tie && f.leg === 2 ? tieAggregate(tie) : null;
  const userIsA = tie?.teamA === UCL_USER_ID;
  const over = play.stage === "done";

  return (
    <div className={styles.stack}>
      <section className={`${styles.card} ${styles.scoreCard} ${styles[outcome]}`}>
        <p className={styles.eyebrow}>
          {t(roundKey(f.round))}
          {f.leg ? ` · ${t("ucl.leg", { n: f.leg })}` : ""}
        </p>
        <h2 className={styles.outcome}>{t(`tour.result.${outcome}`)}</h2>
        <div className={styles.bigScore}>
          <span>{f.user.name}</span>
          <strong>
            {match.goalsUser} - {match.goalsOpp}
          </strong>
          <span>{f.opponent.name}</span>
        </div>
        {aggregate && (
          <p className={styles.note}>
            {t("ucl.aggregate")}: {userIsA ? aggregate[0] : aggregate[1]} - {userIsA ? aggregate[1] : aggregate[0]}
          </p>
        )}
        {match.extra && <p className={styles.note}>{t("tour.after.extraTime")}</p>}
        {match.shootoutScore && (
          <p className={styles.note}>{t("tour.after.penalties", { a: match.shootoutScore.user, b: match.shootoutScore.opp })}</p>
        )}
        <p className={styles.meaning}>{meaning(t, play, match)}</p>
      </section>

      {f.round === "league" ? <UclTable play={play} /> : <UclRoundTies play={play} round={f.round} />}

      {shootout && shootout.status === "finished" && (
        <PenaltyShootout shootout={shootout} names={names} getPlayer={getPlayer} onPick={noop} onTick={noop} myPick={null} />
      )}

      <p className={styles.note}>{t("tour.after.reportNote")}</p>
      <DuelReportView report={match.report} mySide={UCL_USER_SIDE} myName={names.mine} opponentName={names.opponent} getPlayer={getPlayer} />

      <div className={styles.dock}>
        <Button variant="primary" className={styles.kickoff} onClick={onContinue}>
          {over ? t("tour.seeResult") : t("tour.continue")}
        </Button>
      </div>
    </div>
  );
}
