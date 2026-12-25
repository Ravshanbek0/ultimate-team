import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useT } from "../../i18n";
import { UCL_MATCHDAYS } from "../../engine/uclPlay";
import { getPlayer } from "../../stores/draftStore";
import { UCL_USER_SIDE, useUclTournamentStore } from "../../stores/uclTournamentStore";
import { ArcadeMatch } from "../Arcade/ArcadeMatch";
import { LiveMatch } from "../Battle/report/LiveMatch";
import { PenaltyShootout } from "../Battle/report/PenaltyShootout";
import type { ReportNames } from "../Battle/report/reportText";
import { UclAfter } from "./UclAfter";
import { UclDone } from "./UclDone";
import { UclHub } from "./UclHub";
import { roundKey } from "./uclPlayUtils";
import styles from "../Tournament/Tournament.module.css";

/** Play the Champions League match by match: league phase, play-off, knockouts, final. */
export function UclTournamentPage() {
  const t = useT();
  const navigate = useNavigate();
  const s = useUclTournamentStore();
  const [leaving, setLeaving] = useState(false);

  useEffect(() => {
    if (!s.play && !leaving) navigate("/", { replace: true });
  }, [s.play, leaving, navigate]);

  const match = s.match;
  const names: ReportNames | null = useMemo(
    () => (match ? { mine: match.fixture.user.name, opponent: match.fixture.opponent.name, mySide: UCL_USER_SIDE } : null),
    [match],
  );
  if (!s.play) return null;

  const stageLabel =
    s.play.stage === "league"
      ? `${t(roundKey("league"))} · ${t("ucl.play.matchday", { n: Math.min(s.play.matchday, UCL_MATCHDAYS), total: UCL_MATCHDAYS })}`
      : s.play.stage === "done"
        ? t("ucl.play.done.title")
        : t(roundKey(s.play.stage));

  const leave = (to: string) => {
    setLeaving(true);
    navigate(to);
  };

  return (
    <main className={styles.page}>
      <header className={styles.header}>
        <button type="button" className={styles.back} onClick={() => leave("/")}>
          ‹ {t("tour.leave")}
        </button>
        <h1 className={styles.title}>{t("ucl.play.title")}</h1>
        <span className={styles.stage}>{stageLabel}</span>
      </header>

      {s.phase === "hub" && (
        <UclHub play={s.play} userXi={s.userXi} formation={s.userFormation} onLineup={s.setLineup} tactic={s.tactic} onTactic={s.setTactic} onKickOff={s.kickOff} onPlay={s.startArcade} />
      )}
      {s.phase === "arcade" && s.arcade && (
        <ArcadeMatch
          key={s.arcade.seed}
          seed={s.arcade.seed}
          tactic={s.arcade.tactic}
          xiUser={s.userXi}
          xiOpp={s.arcade.xiOpp}
          nameUser={s.arcade.fixture.user.name}
          nameOpp={s.arcade.fixture.opponent.name}
          onFinish={s.arcadeFinished}
          onAbort={s.arcadeAbort}
        />
      )}
      {s.phase === "live" && match && names && (
        <LiveMatch
          key={match.seed}
          report={match.report}
          names={names}
          getPlayer={getPlayer}
          xi={{ A: match.xiUser, B: match.xiOpp }}
          extraTime={match.extra ? match.extra.moments : null}
          onDone={s.liveFinished}
        />
      )}
      {s.phase === "shootout" && match && names && (
        <PenaltyShootout
          shootout={s.shootout}
          names={names}
          getPlayer={getPlayer}
          onPick={s.pickPenalty}
          onTick={s.penaltyTick}
          myPick={s.penaltyPick}
        />
      )}
      {s.phase === "after" && match && (
        <UclAfter play={s.play} match={match} shootout={s.shootout} getPlayer={getPlayer} onContinue={s.continueTournament} />
      )}
      {s.phase === "done" && (
        <UclDone
          play={s.play}
          onAgain={() => s.begin(s.userXi, s.userName)}
          onReport={() => leave("/results/ucl")}
          onHome={() => leave("/")}
        />
      )}
    </main>
  );
}
