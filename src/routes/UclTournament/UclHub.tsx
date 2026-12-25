import { useT } from "../../i18n";
import type { Tactic } from "../../engine/config";
import type { XIEntry } from "../../engine/strength";
import type { FormationName } from "../../engine/formations";
import { LineupButton } from "../../components/LineupEditor/LineupButton";
import { currentFixture, userMatches, type UclPlayState } from "../../engine/uclPlay";
import { UclFixtureCard } from "./UclFixtureCard";
import { UclRoundTies } from "./UclRoundTies";
import { UclTable } from "./UclTable";
import { legOutcome, roundKey, uclTeamName, userLegGoals } from "./uclPlayUtils";
import styles from "../Tournament/Tournament.module.css";

interface Props {
  play: UclPlayState;
  userXi: XIEntry[];
  formation: FormationName;
  onLineup: (xi: XIEntry[], formation: FormationName) => void;
  tactic: Tactic;
  onTactic: (tactic: Tactic) => void;
  onKickOff: () => void;
  onPlay: () => void;
}

/** Between matches: the next fixture with its tactic choice, the table or the round's ties, and the user's results. */
export function UclHub({ play, userXi, formation, onLineup, tactic, onTactic, onKickOff, onPlay }: Props) {
  const t = useT();
  const fixture = currentFixture(play);
  const played = userMatches(play);
  return (
    <div className={styles.stack}>
      {fixture && <UclFixtureCard fixture={fixture} userXi={userXi} tactic={tactic} onTactic={onTactic} onKickOff={onKickOff} onPlay={onPlay} />}
      {fixture && (
        <section className={styles.card}>
          <LineupButton xi={userXi} formation={formation} onApply={onLineup} note={t("lineup.noteTournament")} />
        </section>
      )}
      {play.stage === "league" ? (
        <UclTable play={play} />
      ) : (
        play.stage !== "done" && <UclRoundTies play={play} round={play.stage} />
      )}
      {played.length > 0 && (
        <section className={styles.card}>
          <h3 className={styles.cardTitle}>{t("tour.yourMatches")}</h3>
          <ul className={styles.list}>
            {played.map((m, i) => {
              const [a, b] = userLegGoals(m.leg);
              return (
                <li key={i} className={`${styles.listItem} ${styles[legOutcome(m.leg)]}`}>
                  <span>{t(roundKey(m.round))}</span>
                  <span className={styles.listTeam}>{uclTeamName(play, m.opponentId)}</span>
                  <strong>
                    {a} - {b}
                  </strong>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}
