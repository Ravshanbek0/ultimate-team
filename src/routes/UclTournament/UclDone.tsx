import { useT } from "../../i18n";
import { Button } from "../../components/Button/Button";
import { userMatches, type UclPlayState } from "../../engine/uclPlay";
import { legOutcome, roundKey, uclTeamName, userLegGoals } from "./uclPlayUtils";
import styles from "../Tournament/Tournament.module.css";

interface Props {
  play: UclPlayState;
  onAgain: () => void;
  onReport: () => void;
  onHome: () => void;
}

/** The end of the season: where the user finished, who won the cup, and the user's whole path. */
export function UclDone({ play, onAgain, onReport, onHome }: Props) {
  const t = useT();
  const finish = play.finish ?? "league";
  const champion = play.championId ? uclTeamName(play, play.championId) : "";
  return (
    <div className={styles.stack}>
      <section className={`${styles.card} ${styles.scoreCard} ${finish === "champion" ? styles.win : ""}`}>
        <p className={styles.eyebrow}>{t("ucl.play.done.title")}</p>
        <h2 className={styles.outcome}>{t(`ucl.finish.${finish}`)}</h2>
        <p className={styles.meaning}>{t("ucl.play.done.champion", { team: champion })}</p>
      </section>

      <section className={styles.card}>
        <h3 className={styles.cardTitle}>{t("tour.done.path")}</h3>
        <ul className={styles.list}>
          {userMatches(play).map((m, i) => {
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
