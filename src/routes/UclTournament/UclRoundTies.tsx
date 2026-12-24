import { useT } from "../../i18n";
import type { UclRound } from "../../engine/ucl";
import type { UclPlayState } from "../../engine/uclPlay";
import { tieAggregate, uclTeamName } from "./uclPlayUtils";
import styles from "../Tournament/Tournament.module.css";
import tieStyles from "../Results/ucl/UclResults.module.css";

/** Every tie of one round with the legs played so far (the user's tie is highlighted). */
export function UclRoundTies({ play, round }: { play: UclPlayState; round: UclRound }) {
  const t = useT();
  const ties = play.ties.filter((x) => x.round === round);
  if (ties.length === 0) return null;
  const name = (id: string) => uclTeamName(play, id);
  return (
    <section className={styles.card}>
      <h3 className={styles.cardTitle}>{t(`ucl.round.${round}`)}</h3>
      <div className={tieStyles.ties}>
        {ties.map((tie) => {
          const [a, b] = tieAggregate(tie);
          const played = tie.legs.length > 0;
          return (
            <article key={`${tie.teamA}-${tie.teamB}`} className={`${tieStyles.tie} ${tie.involvesUser ? tieStyles.tieMine : ""}`}>
              <div className={tieStyles.tieHead}>
                <span className={`${tieStyles.tieTeam} ${tie.winnerId === tie.teamA ? tieStyles.tieWinner : ""}`}>{name(tie.teamA)}</span>
                <span className={tieStyles.tieScore}>{played ? `${a} : ${b}` : "- : -"}</span>
                <span className={`${tieStyles.tieTeam} ${tieStyles.tieRight} ${tie.winnerId === tie.teamB ? tieStyles.tieWinner : ""}`}>{name(tie.teamB)}</span>
              </div>
              {tie.legs.length > 0 && round !== "final" && (
                <ul className={tieStyles.legs}>
                  {tie.legs.map((leg, i) => (
                    <li key={i}>
                      {t("ucl.leg", { n: i + 1 })}: {name(leg.homeId)} {leg.homeGoals} : {leg.awayGoals} {name(leg.awayId)}
                    </li>
                  ))}
                </ul>
              )}
              {(tie.extraTime || tie.penalties) && (
                <p className={tieStyles.tieNote}>
                  {tie.extraTime ? t("ucl.extraTime") : ""}
                  {tie.extraTime && tie.penalties ? " · " : ""}
                  {tie.penalties && tie.shootout ? `${t("ucl.penalties")}: ${tie.shootout.a} - ${tie.shootout.b}` : ""}
                </p>
              )}
            </article>
          );
        })}
      </div>
    </section>
  );
}
