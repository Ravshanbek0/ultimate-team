import { useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { useT } from "../../i18n";
import { Button } from "../../components/Button/Button";
import { Pitch } from "../../components/Pitch/Pitch";
import { SlotReel } from "../../components/SlotReel/SlotReel";
import { PlayerCard } from "../../components/PlayerCard/PlayerCard";
import { getPlayer, getSquadPlayers, isDraftComplete, useDraftStore } from "../../stores/draftStore";
import { effectiveRating, positionPenalty } from "../../engine/strength";
import { POSITION_PENALTY, SPIN_OFFER_SIZE } from "../../engine/config";
import { TierBadge } from "../../components/TierBadge/TierBadge";
import styles from "./DraftPage.module.css";

export function DraftPage() {
  const t = useT();
  const navigate = useNavigate();

  const formation = useDraftStore((s) => s.formation);
  const slots = useDraftStore((s) => s.slots);
  const assignments = useDraftStore((s) => s.assignments);
  const currentSpin = useDraftStore((s) => s.currentSpin);
  const freeRespinsLeft = useDraftStore((s) => s.freeRespinsLeft);
  const spin = useDraftStore((s) => s.spin);
  const respin = useDraftStore((s) => s.respin);
  const pickPlayer = useDraftStore((s) => s.pickPlayer);
  const clearSlot = useDraftStore((s) => s.clearSlot);

  const filledCount = Object.values(assignments).filter((v) => v !== null).length;
  const complete = isDraftComplete(assignments);

  const squadPlayers = useMemo(() => {
    if (!currentSpin) return [];
    const targetPosition = currentSpin.slot.position;
    return getSquadPlayers(currentSpin.squad)
      .filter((p) => positionPenalty(targetPosition, p.positions) >= POSITION_PENALTY.SAME_LINE)
      .sort((a, b) => effectiveRating(b, targetPosition) - effectiveRating(a, targetPosition))
      .slice(0, SPIN_OFFER_SIZE);
  }, [currentSpin]);

  const usedPlayerIds = useMemo(
    () => new Set(Object.values(assignments).filter((v): v is string => v !== null)),
    [assignments],
  );

  const handleSlotClick = (slotId: string) => {
    if (assignments[slotId]) clearSlot(slotId);
  };

  return (
    <main className={styles.draft}>
      <header className={styles.header}>
        <button type="button" className={styles.back} onClick={() => navigate("/")}>
          {t("common.back")}
        </button>
        <span className={styles.progress}>{filledCount} / {slots.length}</span>
      </header>

      <Pitch
        formation={formation}
        slots={slots}
        assignments={assignments}
        getPlayer={getPlayer}
        highlightSlotId={currentSpin?.slot.id ?? null}
        onSlotClick={handleSlotClick}
      />

      {complete ? (
        <Button
          variant="primary"
          className={styles.simulateButton}
          onClick={() => navigate("/results/draft")}
        >
          {t("draft.simulate")}
        </Button>
      ) : (
        <section className={styles.spinSection}>
          <div className={styles.reels}>
            <SlotReel
              variant="gold"
              label={t("draft.spinTeam")}
              value={currentSpin ? currentSpin.squad.name : "?"}
              spinToken={currentSpin ? `${currentSpin.squad.id}-${currentSpin.slot.id}-team` : "none"}
            />
            <SlotReel
              variant="blue"
              label={t("draft.spinPosition")}
              value={currentSpin ? t(`draft.position.${currentSpin.slot.position}`) : "?"}
              spinToken={currentSpin ? `${currentSpin.squad.id}-${currentSpin.slot.id}-pos` : "none"}
            />
          </div>

          {currentSpin && (
            <div className={styles.spinTierRow}>
              <TierBadge tier={currentSpin.tier} spinToken={`${currentSpin.squad.id}-${currentSpin.slot.id}-tier`} />
            </div>
          )}

          {!currentSpin ? (
            <Button variant="primary" className={styles.spinButton} onClick={spin}>
              {t("draft.spin")}
            </Button>
          ) : (
            <div className={styles.respinRow}>
              <Button variant="ghost" onClick={respin} disabled={freeRespinsLeft <= 0}>
                {t("draft.respin", { count: freeRespinsLeft })}
              </Button>
            </div>
          )}

          {currentSpin && (
            <div className={styles.sheet}>
              <h2 className={styles.sheetTitle}>
                {t("draft.squadLabel", { team: currentSpin.squad.name })}
              </h2>
              <ul className={styles.playerList}>
                {squadPlayers.map((player) => (
                  <li key={player.id}>
                    <PlayerCard
                      player={player}
                      targetPosition={currentSpin.slot.position}
                      disabled={usedPlayerIds.has(player.id)}
                      onSelect={pickPlayer}
                    />
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      )}
    </main>
  );
}
