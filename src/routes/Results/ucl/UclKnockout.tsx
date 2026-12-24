import { useT } from "../../../i18n";
import { UCL_USER_ID } from "../../../engine/uclMonteCarlo";
import type { UclRound, UclTie } from "../../../engine/ucl";
import type { UclView } from "./uclView";
import styles from "../Panels.module.css";
import uclStyles from "./UclResults.module.css";

const ROUNDS: UclRound[] = ["playoff", "r16", "qf", "sf", "final"];

function Tie({ tie, view }: { tie: UclTie; view: UclView }) {
  const t = useT();
  const name = view.teamName;
  const mine = tie.teamA === UCL_USER_ID || tie.teamB === UCL_USER_ID;
  const single = tie.legs.length === 1;
  return (
    <article className={`${uclStyles.tie} ${mine ? uclStyles.tieMine : ""}`}>
      <div className={uclStyles.tieHead}>
        <span className={`${uclStyles.tieTeam} ${tie.winnerId === tie.teamA ? uclStyles.tieWinner : ""}`}>{name(tie.teamA)}</span>
        <span className={uclStyles.tieScore}>{tie.aggregateA} : {tie.aggregateB}</span>
        <span className={`${uclStyles.tieTeam} ${uclStyles.tieRight} ${tie.winnerId === tie.teamB ? uclStyles.tieWinner : ""}`}>{name(tie.teamB)}</span>
      </div>
      {!single && (
        <ul className={uclStyles.legs}>
          {tie.legs.map((leg, i) => (
            <li key={i}>
              {t("ucl.leg", { n: i + 1 })}: {name(leg.homeId)} {leg.homeGoals} : {leg.awayGoals} {name(leg.awayId)}
              {i === 1 && tie.extraTime ? ` (${t("ucl.extraTime")})` : ""}
            </li>
          ))}
        </ul>
      )}
      {(tie.extraTime && single) || tie.penalties ? (
        <p className={uclStyles.tieNote}>
          {tie.extraTime && single ? t("ucl.extraTime") : ""}
          {tie.extraTime && single && tie.penalties ? " · " : ""}
          {tie.penalties ? `${t("ucl.penalties")}: ${name(tie.winnerId)}` : ""}
        </p>
      ) : null}
    </article>
  );
}

/** Every two-legged tie of one fully played season, round by round, and the final. */
export function UclKnockout({ view }: { view: UclView }) {
  const t = useT();
  const { ties, finishOf } = view.scenario.run;
  const out = finishOf[UCL_USER_ID] === "league";
  return (
    <div className={styles.stack}>
      {out && <p className={styles.note}>{t("ucl.knockout.empty")}</p>}
      {ROUNDS.map((round) => (
        <section key={round} className={styles.card}>
          <h2 className={styles.cardTitle}>{t(`ucl.round.${round}`)}</h2>
          <div className={uclStyles.ties}>
            {ties.filter((tie) => tie.round === round).map((tie) => (
              <Tie key={`${tie.teamA}-${tie.teamB}`} tie={tie} view={view} />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
