import { useT } from "../../../i18n";
import { USER_TEAM_ID } from "../../../engine/worldcup";
import { pct, type ReportView } from "../resultsUtils";
import styles from "../Panels.module.css";

const LADDER = [
  { key: "r32", value: (r: ReportView["result"]) => r.stageProbabilities.roundOf32, tone: "" },
  { key: "r16", value: (r: ReportView["result"]) => r.stageProbabilities.roundOf16, tone: "" },
  { key: "qf", value: (r: ReportView["result"]) => r.stageProbabilities.quarterfinal, tone: "" },
  { key: "sf", value: (r: ReportView["result"]) => r.stageProbabilities.semifinal, tone: "blue" },
  { key: "final", value: (r: ReportView["result"]) => r.stageProbabilities.final, tone: "blue" },
  { key: "champion", value: (r: ReportView["result"]) => r.stageProbabilities.champion, tone: "gold" },
] as const;

export function OverviewTab({ view }: { view: ReportView }) {
  const t = useT();
  const { result, teamName } = view;
  const me = result.teams.find((team) => team.isUser);
  const finish = result.expectedFinish;
  const groupId = me?.groupId ?? "";

  const favorites = result.titleOdds.slice(0, 8);
  const myOdds = result.titleOdds.find((o) => o.teamId === USER_TEAM_ID);
  const favoriteRows = favorites.some((o) => o.teamId === USER_TEAM_ID) || !myOdds ? favorites : [...favorites, myOdds];

  return (
    <div className={styles.stack}>
      <section className={styles.hero}>
        <span className={styles.heroLabel}>{t("results.hero.mostLikely")}</span>
        <span className={`${styles.heroFinish} ${finish === "champion" ? styles.heroFinish_champion : ""}`}>
          {t(`results.finish.${finish}`)}
        </span>
        <span className={styles.heroChance}>
          {t("results.hero.chance", { percent: Math.round(result.finishProbabilities[finish] * 100) })}
          {finish !== "champion" && ` · ${t("results.hero.titleChance")} ${pct(result.stageProbabilities.champion)}`}
        </span>
        <div className={styles.tiles}>
          <Tile
            label={t("results.hero.power")}
            value={me ? me.power.toFixed(1) : "-"}
            sub={me ? t("results.hero.powerRank", { rank: me.rank }) : undefined}
          />
          <Tile label={t("results.hero.groupPoints")} value={result.avgGroupPoints.toFixed(1)} />
          <Tile
            label={t("results.hero.record")}
            value={`${result.avgWins.toFixed(1)} / ${result.avgDraws.toFixed(1)} / ${result.avgLosses.toFixed(1)}`}
          />
          <Tile
            label={t("results.hero.goals")}
            value={`${result.avgGoalsFor.toFixed(1)} / ${result.avgGoalsAgainst.toFixed(1)}`}
          />
        </div>
      </section>

      <section className={styles.card}>
        <h2 className={styles.cardTitle}>{t("results.ladder.title")}</h2>
        {LADDER.map(({ key, value, tone }) => (
          <div key={key} className={styles.barRow}>
            <span className={styles.barLabel}>{t(`results.ladder.${key}`)}</span>
            <div className={styles.barTrack}>
              <div
                className={`${styles.barFill} ${tone ? styles[`barFill_${tone}`] : ""}`}
                style={{ width: `${Math.max(2, value(result) * 100)}%` }}
              />
            </div>
            <span className={styles.barValue}>{pct(value(result))}</span>
          </div>
        ))}
      </section>

      <section className={styles.card}>
        <h2 className={styles.cardTitle}>{t("results.group.forecast", { group: groupId })}</h2>
        <div className={styles.table}>
          <div className={`${styles.row} ${styles.rowHead}`} style={{ gridTemplateColumns: "1fr 3.2rem 3.2rem 3.2rem" }}>
            <span>{t("results.col.team")}</span>
            <span className={styles.cellNum}>{t("results.col.avgPoints")}</span>
            <span className={styles.cellNum}>{t("results.col.first")}</span>
            <span className={styles.cellNum}>{t("results.col.advance")}</span>
          </div>
          {result.groupForecast.map((row) => (
            <div
              key={row.teamId}
              className={`${styles.row} ${row.teamId === USER_TEAM_ID ? styles.rowMine : ""}`}
              style={{ gridTemplateColumns: "1fr 3.2rem 3.2rem 3.2rem" }}
            >
              <span className={styles.cellName}>{teamName(row.teamId)}</span>
              <span className={styles.cellNum}>{row.avgPoints.toFixed(1)}</span>
              <span className={styles.cellNum}>{pct(row.positionProbabilities[0])}</span>
              <span className={`${styles.cellNum} ${styles.cellStrong}`}>{pct(row.advanceProbability)}</span>
            </div>
          ))}
        </div>
      </section>

      <section className={styles.card}>
        <h2 className={styles.cardTitle}>{t("results.favorites.title")}</h2>
        {favoriteRows.map((odds) => (
          <div key={odds.teamId} className={styles.barRow}>
            <span className={styles.barLabel} style={odds.teamId === USER_TEAM_ID ? { color: "var(--color-accent-strong)", fontWeight: 700 } : undefined}>
              {teamName(odds.teamId)}
            </span>
            <div className={styles.barTrack}>
              <div
                className={`${styles.barFill} ${odds.teamId === USER_TEAM_ID ? "" : styles.barFill_dim}`}
                style={{ width: `${Math.max(2, (odds.probability / favorites[0].probability) * 100)}%` }}
              />
            </div>
            <span className={styles.barValue}>{pct(odds.probability)}</span>
          </div>
        ))}
      </section>
    </div>
  );
}

function Tile({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className={styles.tile}>
      <span className={styles.tileValue}>{value}</span>
      <span className={styles.tileLabel}>{sub ? `${label} · ${sub}` : label}</span>
    </div>
  );
}
