import { useT } from "../../../i18n";
import { USER_TEAM_ID } from "../../../engine/worldcup";
import type { ReportView } from "../resultsUtils";
import { DuelsCard } from "../DuelsCard";
import styles from "../Panels.module.css";

/** Compares one metric of the user's team with the average of the other 47. */
function Compare({ label, mine, field }: { label: string; mine: number; field: number }) {
  const t = useT();
  const max = Math.max(mine, field, 1);
  return (
    <div className={styles.stack} style={{ gap: 6 }}>
      <div className={styles.barRow} style={{ gridTemplateColumns: "7rem 1fr 2.6rem" }}>
        <span className={styles.barLabel} style={{ color: "var(--color-text)", fontWeight: 700 }}>{label}</span>
        <div className={styles.barTrack}>
          <div className={styles.barFill} style={{ width: `${(mine / max) * 100}%` }} />
        </div>
        <span className={styles.barValue}>{mine.toFixed(1)}</span>
      </div>
      <div className={styles.barRow} style={{ gridTemplateColumns: "7rem 1fr 2.6rem" }}>
        <span className={styles.barLabel}>{t("results.team.field")}</span>
        <div className={styles.barTrack}>
          <div className={`${styles.barFill} ${styles.barFill_dim}`} style={{ width: `${(field / max) * 100}%` }} />
        </div>
        <span className={styles.barValue}>{field.toFixed(1)}</span>
      </div>
    </div>
  );
}

export function TeamTab({ view }: { view: ReportView }) {
  const t = useT();
  const { result } = view;
  const npcs = result.teams.filter((team) => !team.isUser);
  const avg = (pick: (team: (typeof npcs)[number]) => number) => npcs.reduce((n, team) => n + pick(team), 0) / npcs.length;
  const me = result.teams.find((team) => team.isUser);
  if (!me) return null;

  const ranking = [...result.teams].sort((a, b) => a.rank - b.rank);
  const shown = ranking.slice(0, 8);
  if (!shown.some((team) => team.isUser)) shown.push(me);

  return (
    <div className={styles.stack}>
      <section className={styles.card}>
        <h2 className={styles.cardTitle}>{t("results.team.title")}</h2>
        <Compare label={t("results.team.attack")} mine={me.attack} field={avg((x) => x.attack)} />
        <Compare label={t("results.team.defense")} mine={me.defense} field={avg((x) => x.defense)} />
        <Compare label={t("results.team.gk")} mine={me.gk} field={avg((x) => x.gk)} />
      </section>

      <section className={styles.card}>
        <h2 className={styles.cardTitle}>{t("results.team.lines")}</h2>
        {result.lines.map((line) => (
          <Compare key={line.line} label={t(`results.team.line.${line.line}`)} mine={line.mine} field={line.field} />
        ))}
      </section>

      <DuelsCard duels={result.duels} playerName={view.playerName} />

      <section className={styles.card}>
        <h2 className={styles.cardTitle}>{t("results.team.ranking")}</h2>
        <div className={styles.table}>
          {shown.map((team) => (
            <div
              key={team.id}
              className={`${styles.row} ${team.id === USER_TEAM_ID ? styles.rowMine : ""}`}
              style={{ gridTemplateColumns: "2rem 1fr 3rem 3rem" }}
            >
              <span className={styles.note}>{team.rank}</span>
              <span className={styles.cellName}>{team.name}</span>
              <span className={styles.cellNum}>{team.attack.toFixed(0)}/{team.defense.toFixed(0)}</span>
              <span className={`${styles.cellNum} ${styles.cellStrong}`}>{team.power.toFixed(1)}</span>
            </div>
          ))}
        </div>
        <p className={styles.note}>{t("results.team.rankNote")}</p>
      </section>
    </div>
  );
}
