import { useT } from "../../i18n";
import type { DuelSummary } from "../../engine/duelSummary";
import styles from "./Panels.module.css";

const signed = (n: number) => `${n >= 0 ? "+" : "−"}${Math.abs(n).toFixed(1)}`;
const pct = (p: number) => `${Math.round(p * 100)}%`;

/**
 * "Duels" card of the probability pages: how the user's attackers fare against the cover of the whole field, which
 * opposing attackers threaten his defence, and the style fit of his lineup. Shared by the World Cup and Champions League pages.
 */
export function DuelsCard({ duels, playerName }: { duels: DuelSummary; playerName: (id: string) => string }) {
  const t = useT();
  const { style } = duels;
  const styleLines = [
    ...style.clashes.map((c) =>
      t("battle.report.chem.clash", { a: c.a, b: c.b, penalty: c.penalty.toFixed(1), relieved: c.relieved ? t("battle.report.chem.clashRelief") : "" }),
    ),
    ...style.synergies.map((x) => t("battle.report.chem.synergy", { star: x.star, creator: x.creator, bonus: x.bonus.toFixed(1) })),
    ...(style.leaders.length > 0
      ? [t("battle.report.chem.leaders", { names: style.leaders.slice(0, 3).join(", "), bonus: style.leaderBonus.toFixed(1) })]
      : []),
  ];

  return (
    <section className={styles.card}>
      <h2 className={styles.cardTitle}>{t("results.duels.title")}</h2>
      <p className={styles.note}>
        {t("results.duels.summary", { attack: signed(duels.avgAttack), conceded: signed(duels.avgConceded) })}
      </p>

      <div className={styles.table}>
        {duels.attackers.map((a) => (
          <div key={a.playerId} className={styles.stack} style={{ gap: 2 }}>
            <div className={styles.barRow} style={{ gridTemplateColumns: "7.5rem 1fr 2.6rem" }}>
              <span className={styles.barLabel} style={{ color: "var(--color-text)", fontWeight: 700 }}>
                {playerName(a.playerId)} <small>({a.slot})</small>
              </span>
              <div className={styles.barTrack}>
                <div className={styles.barFill} style={{ width: `${Math.round(a.avgWin * 100)}%` }} />
              </div>
              <span className={styles.barValue}>{pct(a.avgWin)}</span>
            </div>
            <p className={styles.note}>
              {t("results.duels.range", {
                hard: a.hardest.teamName,
                hardPct: pct(a.hardest.pWin),
                easy: a.easiest.teamName,
                easyPct: pct(a.easiest.pWin),
                helpers: a.supporterIds.slice(0, 3).map(playerName).join(", "),
              })}
            </p>
          </div>
        ))}
      </div>

      {duels.threats.length > 0 && (
        <>
          <h3 className={styles.cardTitle}>{t("results.duels.threats")}</h3>
          {duels.threats.map((x) => (
            <p key={`${x.teamName}-${x.playerId}`} className={styles.note}>
              {t("results.duels.threat", {
                name: playerName(x.playerId),
                team: x.teamName,
                pct: pct(x.pWin),
                markers: x.markerIds.slice(0, 3).map(playerName).join(", "),
              })}
            </p>
          ))}
        </>
      )}

      {duels.rivals.length > 0 && (
        <>
          <h3 className={styles.cardTitle}>{t("results.duels.rivals")}</h3>
          {duels.rivals.map((r) => (
            <p key={r.teamName} className={styles.note}>
              {t("results.duels.rival", { team: r.teamName, mine: signed(r.userAttack), theirs: signed(r.rivalAttack) })}
            </p>
          ))}
        </>
      )}

      {styleLines.length > 0 && (
        <>
          <h3 className={styles.cardTitle}>{t("results.duels.style")}</h3>
          {styleLines.map((line) => (
            <p key={line} className={styles.note}>
              {line}
            </p>
          ))}
        </>
      )}
      <p className={styles.note}>{t("results.duels.note")}</p>
    </section>
  );
}
