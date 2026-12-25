import { useMemo, useState } from "react";
import { useT } from "../../i18n";
import { Button } from "../../components/Button/Button";
import { Pitch } from "../../components/Pitch/Pitch";
import { formationOf, slotsOf, type AuctionSide, type AuctionState } from "../../engine/auction";
import type { Player } from "../../engine/types";
import { DUEL_LIVE_TIME_SCALE } from "../../engine/config";
import { useBattleStore } from "../../stores/battleStore";
import { AutoFillNote } from "./AutoFillNote";
import { DuelReportView } from "./report/DuelReport";
import { LiveMatch } from "./report/LiveMatch";
import { PenaltyShootout } from "./report/PenaltyShootout";
import type { ReportNames } from "./report/reportText";
import styles from "./BattlePage.module.css";

interface Props {
  finalState: AuctionState;
  mySide: AuctionSide;
  myName: string;
  opponentName: string;
  getPlayer: (id: string) => Player | undefined;
}

/**
 * Everything after the auction: the "simulate" button, then the live broadcast, a penalty shootout
 * if the match was drawn, and finally the full report with both squads.
 */
export function ResultSection({ finalState, mySide, myName, opponentName, getPlayer }: Props) {
  const t = useT();
  const otherSide: AuctionSide = mySide === "A" ? "B" : "A";
  const myResult = useBattleStore((s) => s.myResult);
  const shootout = useBattleStore((s) => s.shootout);
  const opponentHashMismatch = useBattleStore((s) => s.opponentHashMismatch);
  const requestReveal = useBattleStore((s) => s.requestReveal);
  const room = useBattleStore((s) => s.room);
  const uid = useBattleStore((s) => s.uid);
  const markPenaltyReady = useBattleStore((s) => s.markPenaltyReady);
  const pickPenalty = useBattleStore((s) => s.pickPenalty);
  const penaltyTick = useBattleStore((s) => s.penaltyTick);
  const penaltyPick = useBattleStore((s) => s.penaltyPick);
  // Remembered by the store (and saved) so a reload after the broadcast does not make it play again.
  const liveDone = useBattleStore((s) => s.liveDone);
  const setLiveDone = useBattleStore((s) => s.setLiveDone);
  const penaltyError = useBattleStore((s) => s.penaltyError);

  const [pitchTab, setPitchTab] = useState<"mine" | "opponent">("mine");
  const names: ReportNames = useMemo(() => ({ mine: myName, opponent: opponentName, mySide }), [myName, opponentName, mySide]);

  const iPressed = Boolean(uid && room?.players[uid]?.simReady);
  const opponentPressed = Object.entries(room?.players ?? {}).some(([id, p]) => id !== uid && p.simReady);
  const report = myResult?.report;
  const isDraw = report ? report.goalsA === report.goalsB : false;
  const shootoutOpen = isDraw && !opponentHashMismatch && shootout?.status !== "finished";
  // The opponent may start the shootout while I am still watching (a slow client must not block it): go straight to it.
  const shootoutStarted = Boolean(shootout && shootout.status !== "waiting");
  const watched = liveDone || (isDraw && shootoutStarted);
  const showLive = Boolean(myResult) && !watched;

  const finishLive = () => {
    setLiveDone();
    if (isDraw) markPenaltyReady();
  };

  const penaltyScore =
    shootout?.status === "finished" ? `(${shootout.score[mySide]} - ${shootout.score[otherSide]} ${t("battle.pen.short")})` : null;

  return (
    <section className={styles.result}>
      <h2 className={styles.resultTitle}>{t("battle.auctionComplete")}</h2>
      <AutoFillNote state={finalState} mySide={mySide} getPlayer={getPlayer} />

      {showLive && myResult && (
        <LiveMatch
          report={myResult.report}
          names={names}
          getPlayer={getPlayer}
          xi={myResult.xi}
          onDone={finishLive}
          fixedScale={DUEL_LIVE_TIME_SCALE}
        />
      )}

      {myResult && watched && shootoutOpen && (
        <PenaltyShootout
          shootout={shootout}
          names={names}
          getPlayer={getPlayer}
          onPick={pickPenalty}
          onTick={penaltyTick}
          myPick={penaltyPick}
          waitingText={penaltyError ? t(`battle.pen.error.${penaltyError}`) : undefined}
        />
      )}

      {myResult && watched && !shootoutOpen && (
        <>
          <div className={styles.finalScore}>
            <span className={styles.scoreLine}>
              {myResult.myGoals} - {myResult.opponentGoals}
            </span>
            {penaltyScore && <span className={styles.penScore}>{penaltyScore}</span>}
            {opponentHashMismatch && <p className={styles.error}>{t("battle.hashMismatch")}</p>}
          </div>

          {!opponentHashMismatch && (
            <DuelReportView
              report={myResult.report}
              mySide={mySide}
              myName={myName}
              opponentName={opponentName}
              getPlayer={getPlayer}
              shootout={shootout}
            />
          )}
        </>
      )}

      {(!myResult || (watched && !shootoutOpen)) && (
        <>
          {myResult && <h3 className={styles.resultTitle}>{t("battle.report.squads")}</h3>}
          <div className={styles.tabs} role="tablist">
            {(["mine", "opponent"] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                role="tab"
                aria-selected={pitchTab === tab}
                className={`${styles.tab} ${pitchTab === tab ? styles.tabActive : ""}`}
                onClick={() => setPitchTab(tab)}
              >
                {tab === "mine" ? myName : opponentName}
              </button>
            ))}
          </div>
          <Pitch
            formation={formationOf(finalState, pitchTab === "mine" ? mySide : otherSide)}
            slots={slotsOf(finalState, pitchTab === "mine" ? mySide : otherSide)}
            assignments={finalState.sides[pitchTab === "mine" ? mySide : otherSide].assignments}
            getPlayer={getPlayer}
          />
        </>
      )}

      {!myResult && (
        <div className={styles.dock}>
          <Button variant="primary" className={styles.bidBtn} onClick={requestReveal} disabled={iPressed}>
            {iPressed ? t("battle.revealWaiting") : t("battle.revealMatch")}
          </Button>
          <p className={styles.dockHint}>{opponentPressed ? t("battle.revealOpponentReady") : t("battle.revealNote")}</p>
        </div>
      )}
    </section>
  );
}
