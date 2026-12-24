import { useEffect, useMemo, useReducer, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useT } from "../../i18n";
import { Button } from "../../components/Button/Button";
import { Pitch } from "../../components/Pitch/Pitch";
import { TierBadge } from "../../components/TierBadge/TierBadge";
import { playerTier } from "../../engine/draftTiers";
import { positionPenalty } from "../../engine/strength";
import { POSITION_PENALTY, AUCTION_BID_INCREMENT_M, AUCTION_LOT_DURATION_MS } from "../../engine/config";
import type { AuctionSide } from "../../engine/auction";
import type { Player } from "../../engine/types";
import playersData from "../../data/players.json";
import { useBattleStore } from "../../stores/battleStore";
import { SquadSheet } from "./SquadSheet";
import { DuelReportView } from "./report/DuelReport";
import { usePurchaseNotice } from "./usePurchaseNotice";
import styles from "./BattlePage.module.css";

const PLAYERS_BY_ID = new Map((playersData as Player[]).map((p) => [p.id, p]));

function minimumBid(basePrice: number, highestBid: number): number {
  return highestBid > 0 ? highestBid + AUCTION_BID_INCREMENT_M : basePrice;
}

export function BattlePage() {
  const t = useT();
  const navigate = useNavigate();
  const [, forceTick] = useReducer((n: number) => n + 1, 0);

  const uid = useBattleStore((s) => s.uid);
  const room = useBattleStore((s) => s.room);
  const resuming = useBattleStore((s) => s.resuming);
  const mySide = useBattleStore((s) => s.mySide);
  const auctionState = useBattleStore((s) => s.auctionState);
  const finalState = useBattleStore((s) => s.finalState);
  const myResult = useBattleStore((s) => s.myResult);
  const opponentHashMismatch = useBattleStore((s) => s.opponentHashMismatch);
  const bidError = useBattleStore((s) => s.bidError);
  const bid = useBattleStore((s) => s.bid);
  const pass = useBattleStore((s) => s.pass);
  const tickIfExpired = useBattleStore((s) => s.tickIfExpired);
  const checkForfeit = useBattleStore((s) => s.checkForfeit);
  const revealMatch = useBattleStore((s) => s.revealMatch);
  const leaveRoom = useBattleStore((s) => s.leaveRoom);

  const [selectedSlotId, setSelectedSlotId] = useState<string | null>(null);
  const [pitchTab, setPitchTab] = useState<"mine" | "opponent">("mine");
  const [squadOpen, setSquadOpen] = useState(false);
  const purchase = usePurchaseNotice(auctionState, mySide);
  const leavingRef = useRef(false);

  useEffect(() => {
    // Skip this once the user has deliberately left (leaveToHome below): leaveRoom() nulls
    // `room`, and without this guard that would race with the navigate("/") already under
    // way and send the user back to /lobby instead of home.
    // `resuming`: after a page reload the saved room is still being re-entered; don't bounce yet.
    if (!room && !resuming && !leavingRef.current) navigate("/lobby");
  }, [room, resuming, navigate]);

  useEffect(() => {
    const interval = setInterval(() => {
      tickIfExpired();
      checkForfeit();
      forceTick();
    }, 1000);
    return () => clearInterval(interval);
  }, [tickIfExpired, checkForfeit]);

  const otherSide: AuctionSide = mySide === "A" ? "B" : "A";
  const lot = auctionState?.currentLot ?? null;
  const lotPlayer = lot ? PLAYERS_BY_ID.get(lot.playerId) : null;

  const myOpenEligibleSlots = useMemo(() => {
    if (!auctionState || !mySide || !lotPlayer) return [];
    const mySideState = auctionState.sides[mySide];
    return auctionState.slots.filter(
      (slot) =>
        !mySideState.assignments[slot.id] &&
        positionPenalty(slot.position, lotPlayer.positions) >= POSITION_PENALTY.SAME_LINE,
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auctionState, mySide, lotPlayer]);

  useEffect(() => {
    setSelectedSlotId(myOpenEligibleSlots[0]?.id ?? null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lot?.playerId]);

  const minBid = lot ? minimumBid(lot.basePrice, lot.highestBid) : 0;
  const [bidAmount, setBidAmount] = useState(minBid);
  useEffect(() => {
    setBidAmount(minBid);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lot?.playerId, lot?.highestBid]);

  if (!room || !mySide) {
    return resuming ? (
      <main className={styles.battle}>
        <p className={styles.status}>{t("common.loading")}</p>
      </main>
    ) : null;
  }

  const myUid = uid;
  const opponentEntry = Object.entries(room.players ?? {}).find(([id]) => id !== myUid);
  const myName = myUid ? room.players[myUid]?.name : "";
  const opponentName = opponentEntry?.[1]?.name ?? t("battle.waitingForOpponent");
  const timeLeftS = lot ? Math.max(0, Math.ceil((lot.deadlineMs - Date.now()) / 1000)) : 0;

  const handleBid = () => {
    if (!selectedSlotId) return;
    bid(selectedSlotId, bidAmount);
  };

  const leaveToHome = () => {
    leavingRef.current = true;
    leaveRoom();
    navigate("/");
  };

  if (room.status === "abandoned") {
    const iForfeited = room.forfeitedBy === myUid;
    return (
      <main className={styles.battle}>
        <section className={styles.result}>
          <h2 className={styles.resultTitle}>{t(iForfeited ? "battle.youForfeited" : "battle.wonByForfeit")}</h2>
          <Button variant="primary" onClick={leaveToHome}>
            {t("common.back")}
          </Button>
        </section>
      </main>
    );
  }

  const slotTotal = auctionState?.slots.length ?? 0;
  const filledOf = (side: AuctionSide): number =>
    auctionState ? Object.values(auctionState.sides[side].assignments).filter(Boolean).length : 0;
  const myBudget = auctionState?.sides[mySide].budgetRemaining ?? room.budgetM;
  const timeFraction = Math.min(1, timeLeftS / (AUCTION_LOT_DURATION_MS / 1000));
  const tier = lotPlayer ? playerTier(lotPlayer.rating) : null;
  const iAmHighest = lot?.highestBidder === mySide;
  const iPassed = lot ? lot.passedBy.includes(mySide) : false;
  const canBid = myOpenEligibleSlots.length > 0;

  const nudge = (delta: number) => setBidAmount((v) => Math.max(minBid, Math.round((v + delta) * 10) / 10));

  const sideCard = (name: string, budget: number, filled: number, mine: boolean, leading: boolean) => (
    <div className={`${styles.side} ${mine ? styles.sideMine : ""} ${leading ? styles.sideLeading : ""}`}>
      <span className={styles.sideName}>{name}</span>
      <span className={styles.sideBudget}>${budget.toFixed(1)}M</span>
      <span className={styles.sideFilled}>
        {filled}/{slotTotal}
      </span>
    </div>
  );

  return (
    <main className={styles.battle}>
      <header className={styles.header}>
        <button type="button" className={styles.back} onClick={leaveToHome}>
          <span aria-hidden="true">‹</span> {t("battle.leave")}
        </button>
        <h1 className={styles.title}>{t("lobby.title")}</h1>
      </header>

      <section className={styles.scoreboard}>
        {sideCard(myName ?? "", myBudget, filledOf(mySide), true, iAmHighest)}
        <span className={styles.vs}>{t("battle.vs")}</span>
        {sideCard(
          opponentName,
          auctionState?.sides[otherSide].budgetRemaining ?? room.budgetM,
          filledOf(otherSide),
          false,
          !!lot && lot.highestBidder === otherSide,
        )}
      </section>

      {!auctionState && <p className={styles.status}>{t("common.loading")}</p>}

      {auctionState?.status === "bidding" && (
        <div className={styles.squadRow}>
          <button type="button" className={styles.squadBtn} onClick={() => setSquadOpen(true)}>
            {t("battle.squadOpen")} · {filledOf(mySide)}/{slotTotal}
          </button>
        </div>
      )}

      {purchase && (
        <p key={purchase.key} role="status" className={`${styles.notice} ${purchase.mine ? styles.noticeMine : ""}`}>
          {t(purchase.mine ? "battle.boughtByYou" : "battle.boughtByOpponent", {
            name: PLAYERS_BY_ID.get(purchase.playerId)?.name ?? "",
          })}
        </p>
      )}

      {auctionState?.status === "bidding" && lot && lotPlayer && tier && (
        <>
          <section className={`${styles.lot} ${styles[`tier${tier}`]}`}>
            <div className={styles.timerTrack} aria-hidden="true">
              <span
                className={`${styles.timerFill} ${timeLeftS <= 5 ? styles.timerUrgent : ""}`}
                style={{ width: `${timeFraction * 100}%` }}
              />
            </div>
            <div className={styles.lotTop}>
              <TierBadge tier={tier} spinToken={lot.playerId} />
              <span className={styles.timerText}>{t("battle.timeLeft", { seconds: timeLeftS })}</span>
            </div>
            <span className={styles.lotPos}>{lotPlayer.positions[0]}</span>
            <h2 className={styles.lotName}>{lotPlayer.name}</h2>
            <span className={styles.lotRating}>{lotPlayer.rating}</span>
            <span className={styles.lotBase}>
              {t("battle.basePrice")}: ${lot.basePrice}M
            </span>
            {(iPassed || lot.passedBy.includes(otherSide)) && (
              <p className={styles.passNote} role="status">
                {iPassed
                  ? t("battle.youPassed", { name: opponentName })
                  : t("battle.opponentPassed", { name: opponentName })}
              </p>
            )}
            <p className={`${styles.lotBid} ${iAmHighest ? styles.lotBidMine : ""}`}>
              {lot.highestBidder
                ? t("battle.highestBid", {
                    amount: lot.highestBid,
                    side: iAmHighest ? t("battle.you") : opponentName,
                  })
                : t("battle.noBidsYet")}
            </p>
          </section>

          <section className={styles.dock}>
            {canBid ? (
              <>
                <div className={styles.slotPicker}>
                  {myOpenEligibleSlots.map((slot) => (
                    <button
                      key={slot.id}
                      type="button"
                      className={`${styles.slotChip} ${selectedSlotId === slot.id ? styles.slotChipActive : ""}`}
                      aria-pressed={selectedSlotId === slot.id}
                      onClick={() => setSelectedSlotId(slot.id)}
                    >
                      {slot.position}
                    </button>
                  ))}
                </div>
                <div className={styles.stepper}>
                  <button
                    type="button"
                    className={styles.stepBtn}
                    aria-label={t("battle.decrease")}
                    onClick={() => nudge(-AUCTION_BID_INCREMENT_M)}
                    disabled={bidAmount <= minBid}
                  >
                    −
                  </button>
                  <input
                    type="number"
                    inputMode="decimal"
                    min={minBid}
                    step={AUCTION_BID_INCREMENT_M}
                    value={bidAmount}
                    onChange={(e) => setBidAmount(Number(e.target.value))}
                    className={styles.bidInput}
                    aria-label={t("battle.bidButton")}
                  />
                  <button
                    type="button"
                    className={styles.stepBtn}
                    aria-label={t("battle.increase")}
                    onClick={() => nudge(AUCTION_BID_INCREMENT_M)}
                  >
                    +
                  </button>
                </div>
                <div className={styles.quick}>
                  {[5, 10, 25].map((n) => (
                    <button key={n} type="button" className={styles.quickBtn} onClick={() => nudge(n)}>
                      +{n}
                    </button>
                  ))}
                </div>
              </>
            ) : (
              <p className={styles.status}>{t("battle.noEligibleSlot")}</p>
            )}

            {bidError && <p className={styles.error}>{t(`battle.error.${bidError}`)}</p>}

            <div className={styles.actions}>
              <Button variant="ghost" className={styles.passBtn} onClick={pass} disabled={iPassed}>
                {t("battle.passButton")}
              </Button>
              <Button
                variant="primary"
                className={styles.bidBtn}
                onClick={handleBid}
                disabled={!canBid || iAmHighest || !selectedSlotId}
              >
                {t("battle.bidButton")} · ${bidAmount}M
              </Button>
            </div>
          </section>
        </>
      )}

      {squadOpen && auctionState && (
        <SquadSheet
          state={auctionState}
          mySide={mySide}
          myName={myName ?? ""}
          opponentName={opponentName}
          getPlayer={(id) => PLAYERS_BY_ID.get(id)}
          onClose={() => setSquadOpen(false)}
        />
      )}

      {finalState && (
        <section className={styles.result}>
          <h2 className={styles.resultTitle}>{t("battle.auctionComplete")}</h2>

          {myResult && (
            <div className={styles.finalScore}>
              <span className={styles.scoreLine}>
                {myResult.myGoals} - {myResult.opponentGoals}
              </span>
              {opponentHashMismatch && <p className={styles.error}>{t("battle.hashMismatch")}</p>}
            </div>
          )}

          {myResult && !opponentHashMismatch && (
            <DuelReportView
              report={myResult.report}
              mySide={mySide}
              myName={myName ?? ""}
              opponentName={opponentName}
              getPlayer={(id) => PLAYERS_BY_ID.get(id)}
            />
          )}

          {myResult && <h3 className={styles.resultTitle}>{t("battle.report.squads")}</h3>}

          <div className={styles.tabs} role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={pitchTab === "mine"}
              className={`${styles.tab} ${pitchTab === "mine" ? styles.tabActive : ""}`}
              onClick={() => setPitchTab("mine")}
            >
              {myName}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={pitchTab === "opponent"}
              className={`${styles.tab} ${pitchTab === "opponent" ? styles.tabActive : ""}`}
              onClick={() => setPitchTab("opponent")}
            >
              {opponentName}
            </button>
          </div>

          <Pitch
            formation={finalState.formation}
            slots={finalState.slots}
            assignments={finalState.sides[pitchTab === "mine" ? mySide : otherSide].assignments}
            getPlayer={(id) => PLAYERS_BY_ID.get(id)}
          />

          {!myResult && (
            <div className={styles.dock}>
              <Button variant="primary" className={styles.bidBtn} onClick={revealMatch}>
                {t("battle.revealMatch")}
              </Button>
            </div>
          )}
        </section>
      )}
    </main>
  );
}
