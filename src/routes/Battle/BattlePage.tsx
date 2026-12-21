import { useEffect, useMemo, useReducer, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useT } from "../../i18n";
import { Button } from "../../components/Button/Button";
import { Pitch } from "../../components/Pitch/Pitch";
import { TierBadge } from "../../components/TierBadge/TierBadge";
import { playerTier } from "../../engine/draftTiers";
import { positionPenalty } from "../../engine/strength";
import { POSITION_PENALTY, AUCTION_BID_INCREMENT_M } from "../../engine/config";
import type { AuctionSide } from "../../engine/auction";
import type { Player } from "../../engine/types";
import playersData from "../../data/players.json";
import { useBattleStore } from "../../stores/battleStore";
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
  const leavingRef = useRef(false);

  useEffect(() => {
    // Skip this once the user has deliberately left (leaveToHome below): leaveRoom() nulls
    // `room`, and without this guard that would race with the navigate("/") already under
    // way and send the user back to /lobby instead of home.
    if (!room && !leavingRef.current) navigate("/lobby");
  }, [room, navigate]);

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

  if (!room || !mySide) return null;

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

  return (
    <main className={styles.battle}>
      <header className={styles.header}>
        <button type="button" className={styles.back} onClick={leaveToHome}>
          {t("battle.leave")}
        </button>
        <h1 className={styles.title}>{t("lobby.title")}</h1>
      </header>

      <section className={styles.scoreboard}>
        <div className={styles.side}>
          <span className={styles.sideName}>{myName}</span>
          <span className={styles.sideBudget}>${auctionState?.sides[mySide].budgetRemaining ?? room.budgetM}M</span>
        </div>
        <span className={styles.vs}>{t("battle.vs")}</span>
        <div className={styles.side}>
          <span className={styles.sideName}>{opponentName}</span>
          <span className={styles.sideBudget}>${auctionState?.sides[otherSide].budgetRemaining ?? room.budgetM}M</span>
        </div>
      </section>

      {auctionState?.status === "bidding" && lot && lotPlayer && (
        <section className={styles.lotCard}>
          <div className={styles.lotHeader}>
            <span className={styles.lotName}>{lotPlayer.name}</span>
            <TierBadge tier={playerTier(lotPlayer.rating)} spinToken={lot.playerId} />
          </div>
          <div className={styles.lotMeta}>
            <span>{t("battle.rating")}: {lotPlayer.rating}</span>
            <span>{t("battle.basePrice")}: ${lot.basePrice}M</span>
          </div>
          <p className={styles.lotBid}>
            {lot.highestBidder
              ? t("battle.highestBid", {
                  amount: lot.highestBid,
                  side: lot.highestBidder === mySide ? t("battle.you") : opponentName,
                })
              : t("battle.noBidsYet")}
          </p>
          <p className={styles.timer}>{t("battle.timeLeft", { seconds: timeLeftS })}</p>

          {myOpenEligibleSlots.length > 0 ? (
            <>
              <div className={styles.slotPicker}>
                {myOpenEligibleSlots.map((slot) => (
                  <button
                    key={slot.id}
                    type="button"
                    className={`${styles.slotChip} ${selectedSlotId === slot.id ? styles.slotChipActive : ""}`}
                    onClick={() => setSelectedSlotId(slot.id)}
                  >
                    {slot.position}
                  </button>
                ))}
              </div>
              <div className={styles.bidRow}>
                <input
                  type="number"
                  min={minBid}
                  step={AUCTION_BID_INCREMENT_M}
                  value={bidAmount}
                  onChange={(e) => setBidAmount(Number(e.target.value))}
                  className={styles.bidInput}
                />
                <Button variant="primary" onClick={handleBid} disabled={lot.highestBidder === mySide}>
                  {t("battle.bidButton")}
                </Button>
              </div>
            </>
          ) : (
            <p className={styles.status}>{t("battle.noEligibleSlot")}</p>
          )}

          <Button variant="ghost" onClick={pass} disabled={lot.passedBy.includes(mySide)}>
            {t("battle.passButton")}
          </Button>
          {bidError && <p className={styles.error}>{t(`battle.error.${bidError}`)}</p>}
        </section>
      )}

      {!auctionState && <p className={styles.status}>{t("common.loading")}</p>}

      {finalState && (
        <section className={styles.result}>
          <h2 className={styles.resultTitle}>{t("battle.auctionComplete")}</h2>

          <h3 className={styles.pitchLabel}>{myName}</h3>
          <Pitch
            formation={finalState.formation}
            slots={finalState.slots}
            assignments={finalState.sides[mySide].assignments}
            getPlayer={(id) => PLAYERS_BY_ID.get(id)}
          />

          <h3 className={styles.pitchLabel}>{opponentName}</h3>
          <Pitch
            formation={finalState.formation}
            slots={finalState.slots}
            assignments={finalState.sides[otherSide].assignments}
            getPlayer={(id) => PLAYERS_BY_ID.get(id)}
          />

          {!myResult ? (
            <Button variant="primary" onClick={revealMatch}>
              {t("battle.revealMatch")}
            </Button>
          ) : (
            <div className={styles.finalScore}>
              <span className={styles.scoreLine}>
                {myResult.myGoals} - {myResult.opponentGoals}
              </span>
              {opponentHashMismatch && <p className={styles.error}>{t("battle.hashMismatch")}</p>}
            </div>
          )}
        </section>
      )}
    </main>
  );
}
