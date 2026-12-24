import { useEffect, useMemo, useRef, useState } from "react";
import { useT } from "../../../i18n";
import type { DuelReport } from "../../../engine/duel";
import type { Player } from "../../../engine/types";
import { LIVE_MATCH_MS_PER_MINUTE } from "../../../engine/config";
import { mineTheirs, type ReportNames } from "./reportText";
import styles from "./LiveMatch.module.css";

interface Props {
  report: DuelReport;
  names: ReportNames;
  getPlayer: (id: string) => Player | undefined;
  onDone: () => void;
}

const HOLD_AFTER_FULL_TIME_MS = 1200;

/** Plays the match as a live broadcast: a clock runs from 0' to 90' and events appear as they happen. */
export function LiveMatch({ report, names, getPlayer, onDone }: Props) {
  const t = useT();
  const [minute, setMinute] = useState(0);
  const doneRef = useRef(onDone);
  useEffect(() => {
    doneRef.current = onDone;
  }, [onDone]);

  useEffect(() => {
    if (minute >= 90) {
      const timer = setTimeout(() => doneRef.current(), HOLD_AFTER_FULL_TIME_MS);
      return () => clearTimeout(timer);
    }
    const timer = setTimeout(() => setMinute((m) => m + 1), LIVE_MATCH_MS_PER_MINUTE);
    return () => clearTimeout(timer);
  }, [minute]);

  const shown = useMemo(() => report.moments.filter((m) => m.minute <= minute), [report, minute]);
  const lastGoal = [...shown].reverse().find((m) => m.kind === "goal");
  const [scoreMine, scoreTheirs] =
    lastGoal && lastGoal.kind === "goal" ? mineTheirs(names, lastGoal.scoreA, lastGoal.scoreB) : [0, 0];
  const nameOf = (id: string) => getPlayer(id)?.name ?? id;

  const describe = (m: DuelReport["moments"][number]): { main: string; sub: string } => {
    if (m.kind === "goal") {
      return {
        main: nameOf(m.scorerId),
        sub: m.assistId ? t("battle.report.assist", { name: nameOf(m.assistId) }) : t("battle.report.noAssist"),
      };
    }
    if (m.kind === "save") return { main: "", sub: t("battle.report.save", { keeper: nameOf(m.keeperId), shooter: nameOf(m.shooterId) }) };
    return { main: "", sub: t("battle.report.yellow", { name: nameOf(m.playerId) }) };
  };

  return (
    <section className={styles.live} aria-live="polite" aria-label={t("battle.live.title")}>
      <div className={styles.board}>
        <span className={styles.team}>{names.mine}</span>
        <span className={styles.score}>
          <span key={`${scoreMine}-${scoreTheirs}`} className={styles.scoreNum}>
            {scoreMine} - {scoreTheirs}
          </span>
        </span>
        <span className={styles.team}>{names.opponent}</span>
      </div>
      <div className={styles.clock}>
        <span className={styles.clockText}>{minute >= 90 ? t("battle.live.fullTime") : `${minute}'`}</span>
        <div className={styles.track} aria-hidden="true">
          <span className={styles.fill} style={{ width: `${(Math.min(minute, 90) / 90) * 100}%` }} />
        </div>
      </div>
      <ol className={styles.feed}>
        {[...shown].reverse().map((m, i) => {
          const mine = m.side === names.mySide;
          return (
            <li
              key={`${m.kind}-${m.minute}-${shown.length - i}`}
              className={`${styles.item} ${mine ? styles.mine : styles.theirs} ${m.kind === "goal" ? styles.goal : ""}`}
            >
              <span className={styles.itemMinute}>{m.minute}'</span>
              <span aria-hidden="true">{m.kind === "goal" ? "⚽" : m.kind === "save" ? "🧤" : "🟨"}</span>
              <span className={styles.itemText}>
                {describe(m).main && <strong>{describe(m).main} </strong>}
                {describe(m).sub}
              </span>
            </li>
          );
        })}
      </ol>
      <button type="button" className={styles.skip} onClick={onDone}>
        {t("battle.live.skip")}
      </button>
    </section>
  );
}
