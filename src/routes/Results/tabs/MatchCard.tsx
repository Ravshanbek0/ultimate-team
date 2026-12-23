import { useT } from "../../../i18n";
import { USER_TEAM_ID, type PlayedMatch } from "../../../engine/worldcup";
import type { MatchPlayerRatings } from "../../../engine/report";
import { ratingTone, surname, type ReportView } from "../resultsUtils";
import styles from "../Panels.module.css";
import local from "./MatchCard.module.css";

interface Props {
  match: PlayedMatch;
  ratings: MatchPlayerRatings | undefined;
  view: ReportView;
  defaultOpen: boolean;
}

export function MatchCard({ match, ratings, view, defaultOpen }: Props) {
  const t = useT();
  const { teamName, playerName, xi } = view;
  const mineIsA = match.teamA === USER_TEAM_ID;
  const outcome = match.winnerId === null ? "draw" : match.winnerId === USER_TEAM_ID ? "win" : "loss";
  const letter = { win: t("results.col.won"), draw: t("results.col.drawn"), loss: t("results.col.lost") }[outcome];
  const s = match.stats;
  const note = match.shootout
    ? t("results.match.penalties", { a: match.shootout.a, b: match.shootout.b })
    : match.wentToExtraTime
      ? t("results.matchLog.extraTime")
      : null;

  const bars: { label: string; a: number; b: number; decimals?: number }[] = [
    { label: t("results.match.possession"), a: s.possessionA, b: s.possessionB },
    { label: t("results.match.xg"), a: s.xgA, b: s.xgB, decimals: 2 },
    { label: t("results.match.shots"), a: s.shotsA, b: s.shotsB },
    { label: t("results.match.onTarget"), a: s.onTargetA, b: s.onTargetB },
    { label: t("results.match.yellow"), a: s.yellowA, b: s.yellowB },
  ];

  return (
    <details className={local.card} open={defaultOpen}>
      <summary className={local.summary}>
        <span className={local.round}>
          {t(`results.matchLog.round.${match.round}`)}
          {match.groupId ? ` · ${match.groupId}` : ""}
          {match.matchNumber !== null ? ` · #${match.matchNumber}` : ""}
        </span>
        <span className={local.teams}>
          <span className={`${local.teamName} ${mineIsA ? local.mine : ""}`}>{teamName(match.teamA)}</span>
          <span className={local.score}>
            {match.goalsA} : {match.goalsB}
          </span>
          <span className={`${local.teamName} ${local.right} ${mineIsA ? "" : local.mine}`}>{teamName(match.teamB)}</span>
        </span>
        <span className={local.meta}>
          <span className={`${styles.chip} ${styles[`chip_${outcome}`]}`}>{letter}</span>
          {note && <span className={local.note}>{note}</span>}
        </span>
      </summary>

      <div className={local.body}>
        <h3 className={local.h}>{t("results.match.goals")}</h3>
        {match.goals.length === 0 ? (
          <p className={styles.note}>{t("results.match.noGoals")}</p>
        ) : (
          <ul className={local.events}>
            {match.goals.map((goal, i) => {
              const mine = goal.teamId === USER_TEAM_ID;
              return (
                <li key={i} className={`${local.event} ${mine ? "" : local.eventTheirs}`}>
                  <span className={local.minute}>{goal.minute}'</span>
                  <span className={local.who}>
                    <strong>{surname(playerName(goal.scorerId))}</strong>
                    {goal.assistId && (
                      <span className={local.assist}>
                        {" "}
                        · {t("results.match.assist")} {surname(playerName(goal.assistId))}
                      </span>
                    )}
                  </span>
                </li>
              );
            })}
          </ul>
        )}

        <h3 className={local.h}>{t("results.match.stats")}</h3>
        <div className={local.stats}>
          {bars.map((bar) => {
            const total = bar.a + bar.b || 1;
            return (
              <div key={bar.label} className={local.stat}>
                <div className={local.statNums}>
                  <span>{bar.decimals ? bar.a.toFixed(bar.decimals) : bar.a}</span>
                  <span className={local.statLabel}>{bar.label}</span>
                  <span>{bar.decimals ? bar.b.toFixed(bar.decimals) : bar.b}</span>
                </div>
                <div className={local.split}>
                  <div className={`${local.splitA} ${mineIsA ? local.splitMine : ""}`} style={{ width: `${(bar.a / total) * 100}%` }} />
                  <div className={`${local.splitB} ${mineIsA ? "" : local.splitMine}`} style={{ width: `${(bar.b / total) * 100}%` }} />
                </div>
              </div>
            );
          })}
        </div>

        {ratings && (
          <>
            <h3 className={local.h}>{t("results.match.ratings")}</h3>
            <ul className={local.ratings}>
              {xi.map(({ slot, player }) => {
                const value = ratings.ratings[player.id];
                return (
                  <li key={player.id} className={local.ratingRow}>
                    <span className={local.pos}>{slot.position}</span>
                    <span className={local.pname}>
                      {surname(player.name)}
                      {ratings.motmId === player.id && <span className={local.motm}>{t("results.match.motm")}</span>}
                    </span>
                    <span className={`${styles.rating} ${styles[`rating_${ratingTone(value)}`]}`}>{value.toFixed(1)}</span>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </div>
    </details>
  );
}
