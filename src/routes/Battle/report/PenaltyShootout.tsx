import { useEffect, useState } from "react";
import { useT } from "../../../i18n";
import { PENALTY_MODEL } from "../../../engine/config";
import { PENALTY_DIRS, type PenaltyDir, type PenaltyKick, type ShootoutState } from "../../../engine/penalty";
import type { Side } from "../../../engine/match";
import type { Player } from "../../../engine/types";
import { useBattleStore } from "../../../stores/battleStore";
import { sideName, type ReportNames } from "./reportText";
import styles from "./PenaltyShootout.module.css";

interface Props {
  shootout: ShootoutState | null;
  names: ReportNames;
  getPlayer: (id: string) => Player | undefined;
}

const MARK: Record<PenaltyKick["outcome"], string> = { goal: "⚽", saved: "🧤", miss: "✖" };

function KickDots({ shootout, side }: { shootout: ShootoutState; side: Side }) {
  const kicks = shootout.kicks.filter((k) => k.shooterSide === side);
  const slots = Math.max(PENALTY_MODEL.ROUNDS, kicks.length);
  return (
    <div className={styles.dots}>
      {Array.from({ length: slots }, (_, i) => {
        const kick = kicks[i];
        return (
          <span key={i} className={`${styles.dot} ${kick ? styles[kick.outcome] : ""}`}>
            {kick ? MARK[kick.outcome] : ""}
          </span>
        );
      })}
    </div>
  );
}

export function PenaltyShootout({ shootout, names, getPlayer }: Props) {
  const t = useT();
  const pickPenalty = useBattleStore((s) => s.pickPenalty);
  const penaltyTick = useBattleStore((s) => s.penaltyTick);
  const penaltyPick = useBattleStore((s) => s.penaltyPick);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const timer = setInterval(() => {
      setNow(Date.now());
      penaltyTick();
    }, 500);
    return () => clearInterval(timer);
  }, [penaltyTick]);

  if (!shootout || shootout.status === "waiting") {
    return (
      <section className={styles.shoot}>
        <h2 className={styles.title}>{t("battle.pen.title")}</h2>
        <p className={styles.wait}>{t("battle.pen.waiting")}</p>
      </section>
    );
  }

  const me = names.mySide;
  const opp: Side = me === "A" ? "B" : "A";
  const current = shootout.current;
  const nameOf = (id: string) => getPlayer(id)?.name ?? id;
  const zone = (d: PenaltyDir | null) => (d ? t(`battle.pen.zone.${d}`) : t("battle.pen.noPick"));
  const last = shootout.kicks[shootout.kicks.length - 1];

  const iShoot = current?.shooterSide === me;
  const myChoice = current && penaltyPick?.kick === current.index ? penaltyPick.dir : null;
  // Locked as soon as I click (before the server echoes my commit back), and still locked after a reload.
  const myCommitted = current ? current.committed.includes(me) || myChoice !== null : false;
  const secondsLeft = current ? Math.max(0, Math.ceil((current.deadline - now) / 1000)) : 0;

  return (
    <section className={styles.shoot} aria-label={t("battle.pen.title")}>
      <h2 className={styles.title}>{t("battle.pen.title")}</h2>
      <div className={styles.score}>
        <span>{shootout.score[me]}</span>
        <span className={styles.dash}>-</span>
        <span>{shootout.score[opp]}</span>
      </div>
      <div className={styles.rows}>
        <div className={styles.row}>
          <span className={styles.rowName}>{names.mine}</span>
          <KickDots shootout={shootout} side={me} />
        </div>
        <div className={styles.row}>
          <span className={styles.rowName}>{names.opponent}</span>
          <KickDots shootout={shootout} side={opp} />
        </div>
      </div>

      {last && (
        <p key={last.index} className={`${styles.result} ${styles[`res_${last.outcome}`]}`} role="status">
          <strong>{t(`battle.pen.${last.outcome}`)}</strong>
          <span>
            {nameOf(last.shooterId)} → {zone(last.shotDir)}
            {last.shotAuto ? ` ${t("battle.pen.auto")}` : ""} · {nameOf(last.keeperId)} → {zone(last.diveDir)}
            {last.diveAuto ? ` ${t("battle.pen.auto")}` : ""}
          </span>
        </p>
      )}

      {current && (
        <div className={styles.panel}>
          <p className={styles.role}>
            {iShoot ? t("battle.pen.youShoot") : t("battle.pen.youKeep")}
          </p>
          <p className={styles.prompt}>{iShoot ? t("battle.pen.aim") : t("battle.pen.dive")}</p>
          <div className={styles.net} role="group" aria-label={t(iShoot ? "battle.pen.aim" : "battle.pen.dive")}>
            {PENALTY_DIRS.map((dir) => (
              <button
                key={dir}
                type="button"
                className={`${styles.zone} ${myChoice === dir ? styles.zoneChosen : ""}`}
                disabled={myCommitted || current.phase !== "commit"}
                aria-pressed={myChoice === dir}
                onClick={() => pickPenalty(dir)}
              >
                <span className={styles.zoneIcon} aria-hidden="true">
                  {iShoot ? "⚽" : "🧤"}
                </span>
                {t(`battle.pen.zone.${dir}`)}
              </button>
            ))}
          </div>
          <p className={styles.status} role="status">
            {myCommitted
              ? current.phase === "reveal"
                ? t("battle.pen.revealing")
                : t("battle.pen.locked", { zone: zone(myChoice) })
              : t("battle.pen.hidden")}
          </p>
          <p className={`${styles.timer} ${secondsLeft <= 5 ? styles.timerUrgent : ""}`}>
            {t("battle.pen.secondsLeft", { seconds: secondsLeft })}
          </p>
        </div>
      )}
      {shootout.status === "finished" && shootout.winner && (
        <p className={styles.winner}>{t("battle.pen.won", { team: sideName(names, shootout.winner) })}</p>
      )}
    </section>
  );
}
