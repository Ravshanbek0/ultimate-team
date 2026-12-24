import { useMemo } from "react";
import { useT } from "../../../i18n";
import type { DuelReport } from "../../../engine/duel";
import type { Side } from "../../../engine/match";
import type { XIEntry } from "../../../engine/strength";
import type { Player } from "../../../engine/types";
import { layoutMatch } from "../../../engine/pitchLayout";
import { LIVE_SPEEDS } from "../../../engine/config";
import { assignShirtNumbers } from "../../../engine/shirtNumbers";
import type { SceneContext, SceneLabelKind } from "../../../engine/liveScenes";
import { LivePitch } from "./LivePitch";
import { KIT } from "./liveKit";
import { momentIcon, momentLines } from "./momentText";
import { mineTheirs, type ReportNames } from "./reportText";
import { useLiveBroadcast } from "./useLiveBroadcast";
import styles from "./LiveMatch.module.css";

interface Props {
  report: DuelReport;
  names: ReportNames;
  getPlayer: (id: string) => Player | undefined;
  onDone: () => void;
  /** Both starting XIs, used to place the players on the pitch. */
  xi: Record<Side, XIEntry[]>;
  /** Extra-time goals (minutes 91-120); when given, the broadcast runs to 120' instead of 90'. */
  extraTime?: DuelReport["moments"] | null;
}

const FEED_LENGTH = 4;

function buildContext(xi: Record<Side, XIEntry[]>, mySide: Side): SceneContext {
  const teamOf: Record<string, Side> = {};
  for (const side of ["A", "B"] as Side[]) for (const e of xi[side]) teamOf[e.player.id] = side;
  const keeper = (list: XIEntry[]) => list.find((e) => e.slot.position === "GK")?.player.id ?? null;
  return { home: layoutMatch(xi, mySide), teamOf, keeperOf: { A: keeper(xi.A), B: keeper(xi.B) }, mySide };
}

/** Plays the match as a live 2D broadcast: the clock runs, the pitch shows the action, the feed lists what happened. */
export function LiveMatch({ report, names, getPlayer, onDone, xi, extraTime }: Props) {
  const t = useT();
  const ctx = useMemo(() => buildContext(xi, names.mySide), [xi, names.mySide]);
  const numberOf = useMemo(
    () => ({ ...assignShirtNumbers(xi.A.map((e) => e.player)), ...assignShirtNumbers(xi.B.map((e) => e.player)) }),
    [xi],
  );
  const moments = useMemo(() => [...report.moments, ...(extraTime ?? [])], [report, extraTime]);
  const endMinute = extraTime ? 120 : 90;
  const minePossession = names.mySide === "A" ? report.stats.possessionA : report.stats.possessionB;
  const live = useLiveBroadcast(moments, ctx, endMinute, minePossession, onDone);

  const shown = moments.slice(0, live.revealed);
  const lastGoal = [...shown].reverse().find((m) => m.kind === "goal");
  const [scoreMine, scoreTheirs] =
    lastGoal && lastGoal.kind === "goal" ? mineTheirs(names, lastGoal.scoreA, lastGoal.scoreB) : [0, 0];
  const nameOf = (id: string) => getPlayer(id)?.name ?? id;

  const labels: Record<SceneLabelKind, string> = {
    goal: t("battle.live.goal"),
    penaltyGoal: t("battle.live.penaltyGoal"),
    save: t("battle.live.save"),
    card: t("battle.live.card"),
    foul: t("battle.live.foul"),
    corner: t("battle.live.corner"),
    penalty: t("battle.live.penalty"),
    miss: t("battle.live.miss"),
    halfTime: t("battle.live.halfTime"),
    fullTime: t("battle.live.fullTime"),
  };

  return (
    <section className={styles.live} aria-label={t("battle.live.title")}>
      <div className={styles.board}>
        <span className={styles.team}>
          <i className={styles.dot} style={{ background: KIT.mine.shirt }} />
          {names.mine}
        </span>
        <span className={styles.score} aria-live="polite">
          <span key={`${scoreMine}-${scoreTheirs}`} className={styles.scoreNum}>
            {scoreMine} - {scoreTheirs}
          </span>
        </span>
        <span className={`${styles.team} ${styles.teamRight}`}>
          {names.opponent}
          <i className={styles.dot} style={{ background: KIT.theirs.shirt }} />
        </span>
      </div>

      <LivePitch
        view={live.view}
        ctx={ctx}
        labels={labels}
        nameOf={nameOf}
        numberOf={numberOf}
        labelSide={live.labelSide}
        mine={names.mine}
        theirs={names.opponent}
      />

      <div className={styles.clock}>
        <span className={styles.clockText}>{live.finished ? t("battle.live.fullTime") : `${live.minute}'`}</span>
        <div className={styles.track} aria-hidden="true">
          <span className={styles.fill} style={{ width: `${(Math.min(live.minute, endMinute) / endMinute) * 100}%` }} />
        </div>
      </div>

      <ol className={styles.feed}>
        {shown
          .slice(-FEED_LENGTH)
          .reverse()
          .map((m, i) => {
            const mine = m.side === names.mySide;
            const { main, sub } = momentLines(m, nameOf, t);
            return (
              <li
                key={`${m.kind}-${m.minute}-${shown.length - i}`}
                className={`${styles.item} ${mine ? styles.mine : styles.theirs} ${m.kind === "goal" ? styles.goal : ""}`}
              >
                <span className={styles.itemMinute}>{m.minute}'</span>
                <span aria-hidden="true">{momentIcon(m)}</span>
                <span className={styles.itemText}>
                  {main && <strong>{main} </strong>}
                  {sub}
                </span>
              </li>
            );
          })}
      </ol>

      <div className={styles.controls}>
        <div className={styles.speeds} role="group" aria-label={t("battle.live.speed")}>
          {LIVE_SPEEDS.map((value) => (
            <button
              key={value}
              type="button"
              className={styles.speed}
              aria-pressed={live.speed === value}
              onClick={() => live.setSpeed(value)}
            >
              {value}×
            </button>
          ))}
        </div>
        <button type="button" className={styles.skip} onClick={onDone}>
          {t("battle.live.skip")}
        </button>
      </div>
    </section>
  );
}
