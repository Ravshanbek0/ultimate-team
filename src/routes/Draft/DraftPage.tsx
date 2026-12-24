import { useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { useT } from "../../i18n";
import { Button } from "../../components/Button/Button";
import { Pitch } from "../../components/Pitch/Pitch";
import { SlotReel } from "../../components/SlotReel/SlotReel";
import { PlayerCard } from "../../components/PlayerCard/PlayerCard";
import { getPlayer, getSquadPlayers, isDraftComplete, useDraftStore } from "../../stores/draftStore";
import { buildOffer } from "../../engine/draftTiers";
import { TierBadge } from "../../components/TierBadge/TierBadge";
import styles from "./DraftPage.module.css";

export function DraftPage() {
  const t = useT();
  const navigate = useNavigate();

  const competition = useDraftStore((s) => s.competition);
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

  const usedPlayerIds = useMemo(
    () => new Set(Object.values(assignments).filter((v): v is string => v !== null)),
    [assignments],
  );

  const squadPlayers = useMemo(
    () => (currentSpin ? buildOffer(getSquadPlayers(currentSpin.squad), currentSpin.slot.position, usedPlayerIds) : []),
    [currentSpin, usedPlayerIds],
  );

  const handleSlotClick = (slotId: string) => {
    if (assignments[slotId]) clearSlot(slotId);
  };

  const total = slots.length;

  return (
    <main className={styles.draft}>
      <header className={styles.header}>
        <button type="button" className={styles.back} onClick={() => navigate("/")}>
          <span aria-hidden="true">‹</span> {t("common.back")}
        </button>
        <div
          className={styles.track}
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={total}
          aria-valuenow={filledCount}
        >
          <span className={styles.fill} style={{ width: `${(filledCount / total) * 100}%` }} />
        </div>
        <span className={styles.progress}>
          {filledCount}/{total}
        </span>
        <span className={styles.competition}>{t(`draft.comp.${competition}`)}</span>
      </header>

      <div className={styles.pitchWrap}>
        <Pitch
          formation={formation}
          slots={slots}
          assignments={assignments}
          getPlayer={getPlayer}
          highlightSlotId={currentSpin?.slot.id ?? null}
          onSlotClick={handleSlotClick}
        />
      </div>

      <section className={styles.sheet} aria-live="polite">
        {complete ? (
          <Button
            variant="primary"
            className={styles.wide}
            onClick={() => navigate(competition === "ucl" ? "/results/ucl" : "/results/draft")}
          >
            {t(competition === "ucl" ? "draft.simulateUcl" : "draft.simulate")}
          </Button>
        ) : (
          <>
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

            {!currentSpin ? (
              <Button variant="primary" className={styles.wide} onClick={spin}>
                {t("draft.spin")}
              </Button>
            ) : (
              <>
                <div className={styles.sheetHeader}>
                  <TierBadge tier={currentSpin.tier} spinToken={`${currentSpin.squad.id}-${currentSpin.slot.id}-tier`} />
                  <button
                    type="button"
                    className={styles.respin}
                    onClick={respin}
                    disabled={freeRespinsLeft <= 0}
                  >
                    <span aria-hidden="true">↻</span> {t("draft.respin", { count: freeRespinsLeft })}
                  </button>
                </div>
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
              </>
            )}
          </>
        )}
      </section>
    </main>
  );
}
