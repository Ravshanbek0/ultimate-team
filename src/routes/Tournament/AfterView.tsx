import { useT } from "../../i18n";
import { Button } from "../../components/Button/Button";
import type { Player } from "../../engine/types";
import type { PlayState } from "../../engine/tournamentPlay";
import { userResults } from "../../engine/tournamentPlay";
import type { ShootoutState } from "../../engine/penalty";
import { DuelReportView } from "../Battle/report/DuelReport";
import { PenaltyShootout } from "../Battle/report/PenaltyShootout";
import type { ReportNames } from "../Battle/report/reportText";
import { USER_SIDE, type ActiveMatch } from "../../stores/tournamentStore";
import { GroupTable } from "./GroupTable";
import { userOutcomeOf } from "./tournamentUtils";
import styles from "./Tournament.module.css";

interface Props {
  play: PlayState;
  match: ActiveMatch;
  shootout: ShootoutState | null;
  getPlayer: (id: string) => Player | undefined;
  onContinue: () => void;
}

const noop = () => {};

/** Right after a match: the result, what it means for the tournament, and the full match report. */
export function AfterView({ play, match, shootout, getPlayer, onContinue }: Props) {
  const t = useT();
  const result = userResults(play).at(-1);
  const outcome = result ? userOutcomeOf(result) : "draw";
  const names: ReportNames = { mine: match.fixture.user.name, opponent: match.fixture.opponent.name, mySide: USER_SIDE };
  const knockout = match.fixture.knockout;
  const over = play.stage === "done";

  let meaning: string;
  if (!knockout) meaning = t("tour.after.group");
  else if (over) meaning = t("tour.after.over");
  else meaning = outcome === "win" ? t("tour.after.advance") : t("tour.after.thirdPlace");

  return (
    <div className={styles.stack}>
      <section className={`${styles.card} ${styles.scoreCard} ${styles[outcome]}`}>
        <p className={styles.eyebrow}>{t(`results.matchLog.round.${match.fixture.round}`)}</p>
        <h2 className={styles.outcome}>{t(`tour.result.${outcome}`)}</h2>
        <div className={styles.bigScore}>
          <span>{match.fixture.user.name}</span>
          <strong>
            {match.goalsUser} - {match.goalsOpp}
          </strong>
          <span>{match.fixture.opponent.name}</span>
        </div>
        {match.extra && <p className={styles.note}>{t("tour.after.extraTime")}</p>}
        {match.shootoutScore && (
          <p className={styles.note}>{t("tour.after.penalties", { a: match.shootoutScore.user, b: match.shootoutScore.opp })}</p>
        )}
        <p className={styles.meaning}>{meaning}</p>
      </section>

      {!knockout && <GroupTable play={play} groupId={match.fixture.user.groupId} />}

      {shootout && shootout.status === "finished" && (
        <PenaltyShootout shootout={shootout} names={names} getPlayer={getPlayer} onPick={noop} onTick={noop} myPick={null} />
      )}

      <p className={styles.note}>{t("tour.after.reportNote")}</p>
      <DuelReportView
        report={match.report}
        mySide={USER_SIDE}
        myName={names.mine}
        opponentName={names.opponent}
        getPlayer={getPlayer}
      />

      <div className={styles.dock}>
        <Button variant="primary" className={styles.kickoff} onClick={onContinue}>
          {over ? t("tour.seeResult") : t("tour.continue")}
        </Button>
      </div>
    </div>
  );
}
