import { useMemo } from "react";
import { useT } from "../../i18n";
import { Button } from "../../components/Button/Button";
import { TACTICS, USER_EDGE, type Tactic } from "../../engine/config";
import { previewDuel } from "../../engine/duel";
import type { PlayState, UserFixture } from "../../engine/tournamentPlay";
import type { XIEntry } from "../../engine/strength";
import { computeTeamStrength } from "../../engine/strength";
import styles from "./Tournament.module.css";

interface Props {
  play: PlayState;
  fixture: UserFixture;
  userXi: XIEntry[];
  tactic: Tactic;
  onTactic: (tactic: Tactic) => void;
  onKickOff: () => void;
  /** Play the match by hand on the 2D pitch instead of watching it. */
  onPlay: () => void;
}

const pct = (p: number) => `${Math.round(p * 100)}%`;

/** The next match: who, how strong each side is, the odds under the chosen tactic, and kick-off. */
export function FixtureCard({ fixture, userXi, tactic, onTactic, onKickOff, onPlay }: Props) {
  const t = useT();
  const mine = useMemo(() => computeTeamStrength(userXi), [userXi]);
  const odds = useMemo(
    () => previewDuel(userXi, fixture.opponent.xi, { tactics: { A: tactic }, edge: { A: USER_EDGE } }).forecast,
    [userXi, fixture.opponent, tactic],
  );
  const theirs = fixture.opponent;
  const roundLabel = t(`results.matchLog.round.${fixture.round}`);

  return (
    <section className={`${styles.card} ${styles.fixture}`}>
      <p className={styles.eyebrow}>
        {fixture.matchday ? `${roundLabel} · ${t("tour.matchday", { n: fixture.matchday })}` : roundLabel}
        {fixture.matchNumber ? ` · #${fixture.matchNumber}` : ""}
      </p>
      <div className={styles.versus}>
        <div className={styles.side}>
          <strong>{fixture.user.name}</strong>
          <span>{t("tour.power", { attack: Math.round(mine.attack), defense: Math.round(mine.defense) })}</span>
        </div>
        <span className={styles.vs}>vs</span>
        <div className={`${styles.side} ${styles.sideRight}`}>
          <strong>{theirs.name}</strong>
          <span>{t("tour.power", { attack: Math.round(theirs.attack), defense: Math.round(theirs.defense) })}</span>
        </div>
      </div>

      <h3 className={styles.cardTitle}>{t("tour.tactic.title")}</h3>
      <div className={styles.segment} role="group" aria-label={t("tour.tactic.title")}>
        {TACTICS.map((key) => (
          <button
            key={key}
            type="button"
            aria-pressed={tactic === key}
            className={`${styles.segmentBtn} ${tactic === key ? styles.segmentActive : ""}`}
            onClick={() => onTactic(key)}
          >
            {t(`tour.tactic.${key}`)}
          </button>
        ))}
      </div>
      <p className={styles.note}>{t(`tour.tactic.hint.${tactic}`)}</p>

      <div className={styles.forecastBar} aria-hidden="true">
        <span className={styles.fcWin} style={{ width: `${odds.winA * 100}%` }} />
        <span className={styles.fcDraw} style={{ width: `${odds.draw * 100}%` }} />
        <span className={styles.fcLoss} style={{ width: `${odds.winB * 100}%` }} />
      </div>
      <div className={styles.forecastLegend}>
        <span>
          {t("tour.odds.win")} <strong>{pct(odds.winA)}</strong>
        </span>
        <span>
          {t("battle.report.forecast.draw")} <strong>{pct(odds.draw)}</strong>
        </span>
        <span>
          {t("tour.odds.loss")} <strong>{pct(odds.winB)}</strong>
        </span>
      </div>
      {fixture.knockout && <p className={styles.note}>{t("tour.knockoutNote")}</p>}

      <Button variant="primary" className={styles.kickoff} onClick={onKickOff}>
        {t("tour.kickoff")}
      </Button>
      <Button variant="secondary" className={styles.kickoff} onClick={onPlay}>
        {t("arcade.play")}
      </Button>
      <p className={styles.note}>{t("arcade.playHint")}</p>
    </section>
  );
}
