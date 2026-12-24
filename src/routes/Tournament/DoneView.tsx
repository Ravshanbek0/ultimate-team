import { useT } from "../../i18n";
import { Button } from "../../components/Button/Button";
import { userResults, type PlayState } from "../../engine/tournamentPlay";
import { opponentId, teamNameOf, userGoals, userOutcomeOf } from "./tournamentUtils";
import styles from "./Tournament.module.css";

interface Props {
  play: PlayState;
  onAgain: () => void;
  onReport: () => void;
  onHome: () => void;
}

/** The end of the tournament: where the user finished, who won it, and the user's whole path. */
export function DoneView({ play, onAgain, onReport, onHome }: Props) {
  const t = useT();
  const finish = play.finish ?? "group";
  const champion = play.championId ? teamNameOf(play, play.championId) : "";
  const results = userResults(play);

  return (
    <div className={styles.stack}>
      <section className={`${styles.card} ${styles.scoreCard} ${finish === "champion" ? styles.win : ""}`}>
        <p className={styles.eyebrow}>{t("tour.done.title")}</p>
        <h2 className={styles.outcome}>{t(`results.finish.${finish}`)}</h2>
        <p className={styles.meaning}>{t("tour.done.champion", { team: champion })}</p>
      </section>

      <section className={styles.card}>
        <h3 className={styles.cardTitle}>{t("tour.done.path")}</h3>
        <ul className={styles.list}>
          {results.map((r, i) => {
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

      <div className={styles.dock}>
        <Button variant="primary" className={styles.kickoff} onClick={onAgain}>
          {t("tour.done.again")}
        </Button>
        <Button variant="secondary" className={styles.kickoff} onClick={onReport}>
          {t("tour.done.report")}
        </Button>
        <Button variant="ghost" className={styles.kickoff} onClick={onHome}>
          {t("tour.done.home")}
        </Button>
      </div>
    </div>
  );
}
