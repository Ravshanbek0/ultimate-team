import { useT } from "../../../i18n";
import { UCL_USER_ID } from "../../../engine/uclMonteCarlo";
import { pct } from "../resultsUtils";
import type { UclView } from "./uclView";
import styles from "../Panels.module.css";
import uclStyles from "./UclResults.module.css";

const ZONES = [
  { key: "direct", from: 0, to: 8, className: uclStyles.zoneDirect },
  { key: "playoff", from: 8, to: 24, className: uclStyles.zonePlayoff },
  { key: "out", from: 24, to: 36, className: uclStyles.zoneOut },
] as const;

export function UclOverview({ view }: { view: UclView }) {
  const t = useT();
  const { result, teamName } = view;
  const me = result.teams.find((team) => team.isUser);
  const finish = result.expectedFinish;
  const ladder = [
    { key: "top8", value: result.directR16, tone: "" },
    { key: "playoff", value: result.playoff, tone: "" },
    { key: "r16", value: result.reachedR16, tone: "" },
    { key: "qf", value: result.reachedQF, tone: "" },
    { key: "sf", value: result.reachedSF, tone: "blue" },
    { key: "final", value: result.reachedFinal, tone: "blue" },
    { key: "champion", value: result.champion, tone: "gold" },
  ];
  const favorites = result.titleOdds.slice(0, 8);
  const mine = result.titleOdds.find((o) => o.teamId === UCL_USER_ID);
  const rows = favorites.some((o) => o.teamId === UCL_USER_ID) || !mine ? favorites : [...favorites, mine];
  const maxPosition = Math.max(...result.positionProbabilities, 0.0001);

  return (
    <div className={styles.stack}>
      <section className={styles.hero}>
        <span className={styles.heroLabel}>{t("results.hero.mostLikely")}</span>
        <span className={`${styles.heroFinish} ${finish === "champion" ? styles.heroFinish_champion : ""}`}>
          {t(`ucl.finish.${finish}`)}
        </span>
        <span className={styles.heroChance}>
          {t("results.hero.chance", { percent: Math.round(result.finishProbabilities[finish] * 100) })}
          {finish !== "champion" && ` · ${t("results.hero.titleChance")} ${pct(result.champion)}`}
        </span>
        <div className={styles.tiles}>
          <Tile
            label={t("results.hero.power")}
            value={me ? me.power.toFixed(1) : "-"}
            sub={me ? t("ucl.hero.powerRank", { rank: me.rank }) : undefined}
          />
          <Tile label={t("ucl.hero.points")} value={result.avgPoints.toFixed(1)} />
          <Tile label={t("ucl.hero.position")} value={result.avgPosition.toFixed(1)} />
          <Tile label={t("results.hero.goals")} value={`${result.avgGoalsFor.toFixed(1)} / ${result.avgGoalsAgainst.toFixed(1)}`} />
        </div>
      </section>

      <section className={styles.card}>
        <h2 className={styles.cardTitle}>{t("ucl.ladder.title")}</h2>
        {ladder.map(({ key, value, tone }) => (
          <div key={key} className={styles.barRow} style={{ gridTemplateColumns: "9.5rem 1fr 2.6rem" }}>
            <span className={styles.barLabel}>{t(`ucl.ladder.${key}`)}</span>
            <div className={styles.barTrack}>
              <div
                className={`${styles.barFill} ${tone ? styles[`barFill_${tone}`] : ""}`}
                style={{ width: `${Math.max(2, value * 100)}%` }}
              />
            </div>
            <span className={styles.barValue}>{pct(value)}</span>
          </div>
        ))}
      </section>

      <section className={styles.card}>
        <h2 className={styles.cardTitle}>{t("ucl.positions.title")}</h2>
        <div className={uclStyles.histogram} role="img" aria-label={t("ucl.positions.title")}>
          {result.positionProbabilities.map((p, i) => {
            const zone = ZONES.find((z) => i >= z.from && i < z.to)!;
            return (
              <span key={i} className={uclStyles.column}>
                <span className={`${uclStyles.bar} ${zone.className}`} style={{ height: `${Math.max(2, (p / maxPosition) * 100)}%` }} />
              </span>
            );
          })}
        </div>
        <div className={uclStyles.zones}>
          {ZONES.map((zone) => (
            <span key={zone.key} className={uclStyles.zoneLabel} style={{ flex: zone.to - zone.from }}>
              <i className={`${uclStyles.swatch} ${zone.className}`} /> {t(`ucl.zone.${zone.key}`)}
            </span>
          ))}
        </div>
        <p className={styles.note}>{t("ucl.positions.note")}</p>
      </section>

      <section className={styles.card}>
        <h2 className={styles.cardTitle}>{t("ucl.favorites.title")}</h2>
        {rows.map((odds) => (
          <div key={odds.teamId} className={styles.barRow}>
            <span className={styles.barLabel} style={odds.teamId === UCL_USER_ID ? { color: "var(--color-accent-strong)", fontWeight: 700 } : undefined}>
              {teamName(odds.teamId)}
            </span>
            <div className={styles.barTrack}>
              <div
                className={`${styles.barFill} ${odds.teamId === UCL_USER_ID ? "" : styles.barFill_dim}`}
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
