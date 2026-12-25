import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useT } from "../../i18n";
import { getPlayer } from "../../stores/draftStore";
import { USER_SIDE, useTournamentStore } from "../../stores/tournamentStore";
import { ArcadeMatch } from "../Arcade/ArcadeMatch";
import { LiveMatch } from "../Battle/report/LiveMatch";
import { PenaltyShootout } from "../Battle/report/PenaltyShootout";
import type { ReportNames } from "../Battle/report/reportText";
import { AfterView } from "./AfterView";
import { DoneView } from "./DoneView";
import { HubView } from "./HubView";
import styles from "./Tournament.module.css";

export function TournamentPage() {
  const t = useT();
  const navigate = useNavigate();
  const s = useTournamentStore();
  const [leaving, setLeaving] = useState(false);

  useEffect(() => {
    if (!s.play && !leaving) navigate("/", { replace: true });
  }, [s.play, leaving, navigate]);

  const match = s.match;
  const names: ReportNames | null = useMemo(
    () => (match ? { mine: match.fixture.user.name, opponent: match.fixture.opponent.name, mySide: USER_SIDE } : null),
    [match],
  );
  const myPick = s.penaltyPick;
  if (!s.play) return null;

  const stageLabel =
    s.play.stage === "group"
      ? `${t("results.matchLog.round.group")} · ${t("tour.matchday", { n: s.play.matchday })}`
      : s.play.stage === "done"
        ? t("tour.done.title")
        : t(`results.matchLog.round.${s.play.stage}`);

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
        <h1 className={styles.title}>{t("tour.title")}</h1>
        <span className={styles.stage}>{stageLabel}</span>
      </header>

      {s.phase === "hub" && (
        <HubView play={s.play} userXi={s.userXi} formation={s.userFormation} onLineup={s.setLineup} tactic={s.tactic} onTactic={s.setTactic} onKickOff={s.kickOff} onPlay={s.startArcade} />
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
      {s.phase === "shootout" && match && names && (
        <PenaltyShootout
          shootout={s.shootout}
          names={names}
          getPlayer={getPlayer}
          onPick={s.pickPenalty}
          onTick={s.penaltyTick}
          myPick={myPick}
        />
      )}
      {s.phase === "after" && match && (
        <AfterView play={s.play} match={match} shootout={s.shootout} getPlayer={getPlayer} onContinue={s.continueTournament} />
      )}
      {s.phase === "done" && (
        <DoneView
          play={s.play}
          onAgain={() => {
            s.begin(s.userXi, s.userName, s.mode);
          }}
          onReport={() => leave(`/results/${s.mode}`)}
          onHome={() => leave("/")}
        />
      )}
    </main>
  );
}
