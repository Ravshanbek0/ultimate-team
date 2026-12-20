import { useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { useT } from "../../i18n";
import { Button } from "../../components/Button/Button";
import { Pitch } from "../../components/Pitch/Pitch";
import { SlotReel } from "../../components/SlotReel/SlotReel";
import { PlayerCard } from "../../components/PlayerCard/PlayerCard";
import { getPlayer, getSquadPlayers, isDraftComplete, useDraftStore } from "../../stores/draftStore";
import styles from "./DraftPage.module.css";

export function DraftPage() {
  const t = useT();
  const navigate = useNavigate();

  const formation = useDraftStore((s) => s.formation);
  const slots = useDraftStore((s) => s.slots);
  const assignments = useDraftStore((s) => s.assignments);
  const currentSquad = useDraftStore((s) => s.currentSquad);
  const selectedPlayerId = useDraftStore((s) => s.selectedPlayerId);
  const freeRespinsLeft = useDraftStore((s) => s.freeRespinsLeft);
  const spin = useDraftStore((s) => s.spin);
  const respin = useDraftStore((s) => s.respin);
  const selectPlayer = useDraftStore((s) => s.selectPlayer);
  const assignToSlot = useDraftStore((s) => s.assignToSlot);
  const clearSlot = useDraftStore((s) => s.clearSlot);

  const filledCount = Object.values(assignments).filter((v) => v !== null).length;
  const complete = isDraftComplete(assignments);

  const squadPlayers = useMemo(() => {
    if (!currentSquad) return [];
    return [...getSquadPlayers(currentSquad)].sort((a, b) => b.rating - a.rating);
  }, [currentSquad]);

  const usedPlayerIds = useMemo(
    () => new Set(Object.values(assignments).filter((v): v is string => v !== null)),
    [assignments],
  );

  const handleSelectPlayer = (playerId: string) => {
    selectPlayer(selectedPlayerId === playerId ? null : playerId);
  };

  const handleSlotClick = (slotId: string) => {
    if (assignments[slotId]) {
      clearSlot(slotId);
      return;
    }
    if (selectedPlayerId) {
      assignToSlot(slotId);
    }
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
        highlightEligible={Boolean(selectedPlayerId)}
        onSlotClick={handleSlotClick}
      />

      {complete ? (
        <Button
          variant="primary"
          className={styles.simulateButton}
          onClick={() => navigate("/results")}
        >
          {t("draft.simulate")}
        </Button>
      ) : (
        <section className={styles.spinSection}>
          <div className={styles.reels}>
            <SlotReel
              variant="gold"
              label={t("draft.spinTeam")}
              value={currentSquad ? currentSquad.name : "?"}
              spinToken={currentSquad ? `${currentSquad.id}-team` : "none"}
            />
            <SlotReel
              variant="blue"
              label={t("draft.spinEra")}
              value={currentSquad ? String(currentSquad.year) : "?"}
              spinToken={currentSquad ? `${currentSquad.id}-era` : "none"}
            />
          </div>

          {!currentSquad ? (
            <Button variant="primary" className={styles.spinButton} onClick={spin}>
              {t("draft.spin")}
            </Button>
          ) : (
            <div className={styles.respinRow}>
              <Button
                variant="ghost"
                onClick={() => respin("team")}
                disabled={freeRespinsLeft.team <= 0}
              >
                {t("draft.respinTeam", { count: freeRespinsLeft.team })}
              </Button>
              <Button
                variant="ghost"
                onClick={() => respin("era")}
                disabled={freeRespinsLeft.era <= 0}
              >
                {t("draft.respinEra", { count: freeRespinsLeft.era })}
              </Button>
            </div>
          )}

          {currentSquad && (
            <div className={styles.sheet}>
              <h2 className={styles.sheetTitle}>
                {t("draft.squadLabel", { team: currentSquad.name, year: currentSquad.year })}
              </h2>
              <ul className={styles.playerList}>
                {squadPlayers.map((player) => (
                  <li key={player.id}>
                    <PlayerCard
                      player={player}
                      selected={selectedPlayerId === player.id}
                      disabled={usedPlayerIds.has(player.id)}
                      onSelect={handleSelectPlayer}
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
