import { useEffect, useMemo, useRef } from "react";
import { useT } from "../../i18n";
import { Button } from "../../components/Button/Button";
import { AutoFillNote } from "./AutoFillNote";
import { Pitch } from "../../components/Pitch/Pitch";
import { formationOf, slotsOf, type AuctionSide, type AuctionState } from "../../engine/auction";
import type { XIEntry } from "../../engine/strength";
import type { Player } from "../../engine/types";
import { playedPair, playedVerdict, useBattleStore } from "../../stores/battleStore";
import { LiveBattle } from "./LiveBattle";
import { ArcadeMatch } from "../Arcade/ArcadeMatch";
import { DuelReportView } from "./report/DuelReport";
import { PenaltyShootout } from "./report/PenaltyShootout";
import type { ReportNames } from "./report/reportText";
import styles from "./BattlePage.module.css";
import playStyles from "./PlayedResult.module.css";

interface Props {
  finalState: AuctionState;
  mySide: AuctionSide;
  myName: string;
  opponentName: string;
  getPlayer: (id: string) => Player | undefined;
}

function xiOf(state: AuctionState, side: AuctionSide, getPlayer: (id: string) => Player | undefined): XIEntry[] {
  const entries: XIEntry[] = [];
  for (const slot of slotsOf(state, side)) {
    const id = state.sides[side].assignments[slot.id];
    const player = id ? getPlayer(id) : undefined;
    if (player) entries.push({ slot, player });
  }
  return entries;
}

const signed = (n: number) => (n > 0 ? `+${n}` : String(n));

/**
 * The end of a "play it by hand" room: each player plays their own XI against the opponent's XI (run by the
 * computer), then the two results are compared. A tie goes to the same interactive penalty shootout as a drawn
 * simulated match.
 */
export function PlayedResult({ finalState, mySide, myName, opponentName, getPlayer }: Props) {
  const t = useT();
  const otherSide: AuctionSide = mySide === "A" ? "B" : "A";
  const room = useBattleStore((s) => s.room);
  const uid = useBattleStore((s) => s.uid);
  const myResult = useBattleStore((s) => s.myResult);
  const matchPlaying = useBattleStore((s) => s.matchPlaying);
  const shootout = useBattleStore((s) => s.shootout);
  const penaltyPick = useBattleStore((s) => s.penaltyPick);
  const penaltyError = useBattleStore((s) => s.penaltyError);
  const submitPlayed = useBattleStore((s) => s.submitPlayed);
  const setMatchPlaying = useBattleStore((s) => s.setMatchPlaying);
  const markPenaltyReady = useBattleStore((s) => s.markPenaltyReady);
  const pickPenalty = useBattleStore((s) => s.pickPenalty);
  const penaltyTick = useBattleStore((s) => s.penaltyTick);

  const xiMine = useMemo(() => xiOf(finalState, mySide, getPlayer), [finalState, mySide, getPlayer]);
  const xiTheirs = useMemo(() => xiOf(finalState, otherSide, getPlayer), [finalState, otherSide, getPlayer]);
  const names: ReportNames = useMemo(() => ({ mine: myName, opponent: opponentName, mySide }), [myName, opponentName, mySide]);

  const verdict = playedVerdict(room, uid);
  const pair = playedPair(room, uid);
  const mine = pair?.mine;
  const theirs = pair?.opponent;
  const tie = verdict?.winner === "tie";
  const shootoutDone = shootout?.status === "finished" && shootout.winner;

  // A tie is settled by the penalty shootout: tell the room I am ready for it.
  const readyMarked = useRef(false);
  useEffect(() => {
    if (tie && !readyMarked.current) {
      readyMarked.current = true;
      markPenaltyReady();
    }
  }, [tie, markPenaltyReady]);

  if (!myResult && room?.matchMode === "live") {
    return (
      <LiveBattle
        finalState={finalState}
        mySide={mySide}
        myName={myName}
        opponentName={opponentName}
        getPlayer={getPlayer}
        xiMine={xiMine}
        xiTheirs={xiTheirs}
      />
    );
  }

  if (!myResult && matchPlaying && room) {
    return (
      <section className={styles.result}>
        <ArcadeMatch
          seed={`${room.seed}#hand${mySide}`}
          tactic="balanced"
          xiUser={xiMine}
          xiOpp={xiTheirs}
          nameUser={myName}
          nameOpp={opponentName}
          onFinish={submitPlayed}
          onAbort={() => setMatchPlaying(false)}
        />
      </section>
    );
  }

  if (!myResult) {
    return (
      <section className={styles.result}>
        <h2 className={styles.resultTitle}>{t("battle.play.title")}</h2>
        <p className={playStyles.intro}>{t("battle.play.intro", { name: opponentName })}</p>
        <AutoFillNote state={finalState} mySide={mySide} getPlayer={getPlayer} />
        <Pitch formation={formationOf(finalState, mySide)} slots={slotsOf(finalState, mySide)} assignments={finalState.sides[mySide].assignments} getPlayer={getPlayer} />
        <div className={styles.dock}>
          <Button variant="primary" className={styles.bidBtn} onClick={() => setMatchPlaying(true)}>
            {t("battle.play.start")}
          </Button>
        </div>
      </section>
    );
  }

  const winnerKey: "me" | "opponent" | "tie" | null = shootoutDone
    ? shootout.winner === mySide
      ? "me"
      : "opponent"
    : (verdict?.winner ?? null);

  return (
    <section className={styles.result}>
      <h2 className={styles.resultTitle}>{t("battle.auctionComplete")}</h2>

      <div className={playStyles.verdict} data-winner={winnerKey ?? "waiting"}>
        <strong className={playStyles.headline}>
          {winnerKey && winnerKey !== "tie" ? t(winnerKey === "me" ? "battle.play.won" : "battle.play.lost") : verdict ? t("battle.play.tie") : t("battle.play.waiting", { name: opponentName })}
        </strong>
        <div className={playStyles.rows}>
          <div className={playStyles.row}>
            <span>{t("battle.play.yourMatch", { name: myName })}</span>
            <b>
              {mine ? `${mine.goalsFor} - ${mine.goalsAgainst}` : "…"}
              {mine && <small> {t("battle.play.gd", { value: signed(mine.goalsFor - mine.goalsAgainst) })}</small>}
            </b>
          </div>
          <div className={playStyles.row}>
            <span>{t("battle.play.theirMatch", { name: opponentName })}</span>
            <b>
              {theirs ? `${theirs.goalsFor} - ${theirs.goalsAgainst}` : "…"}
              {theirs && <small> {t("battle.play.gd", { value: signed(theirs.goalsFor - theirs.goalsAgainst) })}</small>}
            </b>
          </div>
        </div>
        {verdict && <p className={playStyles.reason}>{t(`battle.play.reason.${verdict.reason}`)}</p>}
        {shootoutDone && shootout && (
          <p className={playStyles.reason}>
            {t("battle.play.penWinner", { team: shootout.winner === mySide ? myName : opponentName })} ({shootout.score[mySide]} - {shootout.score[otherSide]})
          </p>
        )}
      </div>

      {tie && !shootoutDone && (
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

      <h3 className={styles.resultTitle}>{t("battle.play.report", { name: opponentName })}</h3>
      <DuelReportView
        report={myResult.report}
        mySide="A"
        myName={myName}
        opponentName={opponentName}
        getPlayer={getPlayer}
      />
    </section>
  );
}
