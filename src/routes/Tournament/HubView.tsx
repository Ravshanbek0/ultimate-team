import { useT } from "../../i18n";
import type { Tactic } from "../../engine/config";
import { currentFixture, userResults, type PlayState } from "../../engine/tournamentPlay";
import type { XIEntry } from "../../engine/strength";
import type { FormationName } from "../../engine/formations";
import { LineupButton } from "../../components/LineupEditor/LineupButton";
import { FixtureCard } from "./FixtureCard";
import { GroupTable } from "./GroupTable";
import { opponentId, teamNameOf, userGoals, userOutcomeOf } from "./tournamentUtils";
import styles from "./Tournament.module.css";

interface Props {
  play: PlayState;
  userXi: XIEntry[];
  formation: FormationName;
  onLineup: (xi: XIEntry[], formation: FormationName) => void;
  tactic: Tactic;
  onTactic: (tactic: Tactic) => void;
  onKickOff: () => void;
  onPlay: () => void;
}

/** Between matches: where the tournament stands, and the next fixture with its tactic choice. */
export function HubView({ play, userXi, formation, onLineup, tactic, onTactic, onKickOff, onPlay }: Props) {
  const t = useT();
  const fixture = currentFixture(play);
  const played = userResults(play);
  const userGroupId = play.groups.find((g) => g.teams.some((x) => x.isUser))?.id ?? "";

  return (
    <div className={styles.stack}>
      {fixture && (
        <FixtureCard play={play} fixture={fixture} userXi={userXi} tactic={tactic} onTactic={onTactic} onKickOff={onKickOff} onPlay={onPlay} />
      )}
      {fixture && (
        <section className={styles.card}>
          <LineupButton xi={userXi} formation={formation} onApply={onLineup} note={t("lineup.noteTournament")} />
        </section>
      )}
      {play.stage === "group" && <GroupTable play={play} groupId={userGroupId} />}
      {played.length > 0 && (
        <section className={styles.card}>
          <h3 className={styles.cardTitle}>{t("tour.yourMatches")}</h3>
          <ul className={styles.list}>
            {played.map((r, i) => {
              const [a, b] = userGoals(r);
              return (
                <li key={i} className={`${styles.listItem} ${styles[userOutcomeOf(r)]}`}>
                  <span>{t(`results.matchLog.round.${r.round}`)}</span>
                  <span className={styles.listTeam}>{teamNameOf(play, opponentId(r))}</span>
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
