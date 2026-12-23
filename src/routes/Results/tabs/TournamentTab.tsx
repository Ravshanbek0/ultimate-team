import { useT } from "../../../i18n";
import { USER_TEAM_ID, type GroupTableRow, type PlayedMatch } from "../../../engine/worldcup";
import { KNOCKOUT_ROUNDS, scoreText, type ReportView } from "../resultsUtils";
import styles from "../Panels.module.css";
import local from "./TournamentTab.module.css";

const COLS = "1fr 1.5rem 1.5rem 1.5rem 2rem 2rem 2rem";

export function TournamentTab({ view }: { view: ReportView }) {
  const t = useT();
  const { scenario, teamName } = view;
  const { record } = scenario;

  const myGroup = record.groupTables.find((g) => g.rows.some((r) => r.teamId === USER_TEAM_ID));
  const otherGroups = record.groupTables.filter((g) => g !== myGroup);

  return (
    <div className={styles.stack}>
      <section className={styles.card}>
        <div className={local.podium}>
          <PodiumItem medal="1" label={t("results.tournament.champion")} name={teamName(record.championId)} mine={record.championId === USER_TEAM_ID} />
          <PodiumItem medal="2" label={t("results.tournament.runnerUp")} name={teamName(record.runnerUpId)} mine={record.runnerUpId === USER_TEAM_ID} />
          {record.thirdPlaceId && (
            <PodiumItem medal="3" label={t("results.tournament.third")} name={teamName(record.thirdPlaceId)} mine={record.thirdPlaceId === USER_TEAM_ID} />
          )}
        </div>
      </section>

      {myGroup && (
        <section className={styles.card}>
          <h2 className={styles.cardTitle}>{t("results.group.yourGroup", { group: myGroup.groupId })}</h2>
          <GroupTable rows={myGroup.rows} teamName={teamName} />
          <p className={styles.note}>
            <span className={styles.dotQualified} />
            {t("results.tournament.qualified")}
          </p>
        </section>
      )}

      {KNOCKOUT_ROUNDS.map((round) => {
        const matches = record.matches.filter((m) => m.round === round);
        if (matches.length === 0) return null;
        return (
          <section key={round} className={styles.card}>
            <h2 className={styles.cardTitle}>{t(`results.matchLog.round.${round}`)}</h2>
            <div className={styles.table}>
              {matches.map((m, i) => (
                <MatchLine key={i} match={m} teamName={teamName} />
              ))}
            </div>
          </section>
        );
      })}

      <section className={styles.card}>
        <h2 className={styles.cardTitle}>{t("results.group.others")}</h2>
        {otherGroups.map((g) => (
          <details key={g.groupId} className={local.details}>
            <summary className={local.summary}>{t("results.group.title", { group: g.groupId })}</summary>
            <GroupTable rows={g.rows} teamName={teamName} />
          </details>
        ))}
      </section>
    </div>
  );
}

function PodiumItem({ medal, label, name, mine }: { medal: string; label: string; name: string; mine: boolean }) {
  return (
    <div className={`${local.podiumItem} ${mine ? local.podiumMine : ""}`}>
      <span className={`${local.medal} ${local[`medal${medal}`]}`}>{medal}</span>
      <span className={local.podiumText}>
        <span className={local.podiumLabel}>{label}</span>
        <span className={local.podiumName}>{name}</span>
      </span>
    </div>
  );
}

function GroupTable({ rows, teamName }: { rows: GroupTableRow[]; teamName: (id: string) => string }) {
  const t = useT();
  const heads = ["won", "drawn", "lost"] as const;
  return (
    <div className={styles.table}>
      <div className={`${styles.row} ${styles.rowHead}`} style={{ gridTemplateColumns: COLS }}>
        <span>{t("results.col.team")}</span>
        {heads.map((h) => (
          <span key={h} className={styles.cellNum}>{t(`results.col.${h}`)}</span>
        ))}
        <span className={styles.cellNum}>{t("results.col.gf")}</span>
        <span className={styles.cellNum}>{t("results.col.ga")}</span>
        <span className={styles.cellNum}>{t("results.col.pts")}</span>
      </div>
      {rows.map((row) => (
        <div
          key={row.teamId}
          className={`${styles.row} ${row.teamId === USER_TEAM_ID ? styles.rowMine : ""} ${row.qualified ? "" : styles.rowOut}`}
          style={{ gridTemplateColumns: COLS }}
        >
          <span className={styles.cellName}>
            {row.qualified && <span className={styles.dotQualified} />}
            {teamName(row.teamId)}
          </span>
          <span className={styles.cellNum}>{row.won}</span>
          <span className={styles.cellNum}>{row.drawn}</span>
          <span className={styles.cellNum}>{row.lost}</span>
          <span className={styles.cellNum}>{row.goalsFor}</span>
          <span className={styles.cellNum}>{row.goalsAgainst}</span>
          <span className={`${styles.cellNum} ${styles.cellStrong}`}>{row.points}</span>
        </div>
      ))}
    </div>
  );
}

function MatchLine({ match, teamName }: { match: PlayedMatch; teamName: (id: string) => string }) {
  const t = useT();
  const mine = match.teamA === USER_TEAM_ID || match.teamB === USER_TEAM_ID;
  const note = match.shootout
    ? t("results.match.penalties", { a: match.shootout.a, b: match.shootout.b })
    : match.wentToExtraTime
      ? t("results.match.extraTimeShort")
      : null;
  return (
    <div className={`${local.line} ${mine ? styles.rowMine : ""}`}>
      <span className={`${local.team} ${match.winnerId === match.teamA ? local.winner : ""}`}>{teamName(match.teamA)}</span>
      <span className={local.score}>
        {scoreText(match)}
        <span className={local.lineNote}>
          {match.matchNumber !== null && `#${match.matchNumber}`}
          {note && ` · ${note}`}
        </span>
      </span>
      <span className={`${local.team} ${local.teamRight} ${match.winnerId === match.teamB ? local.winner : ""}`}>{teamName(match.teamB)}</span>
    </div>
  );
}
