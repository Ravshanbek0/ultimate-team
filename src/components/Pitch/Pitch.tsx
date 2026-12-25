import { useMemo } from "react";
import type { FormationName, FormationSlot } from "../../engine/formations";
import type { Player } from "../../engine/types";
import { playerTier } from "../../engine/draftTiers";
import { assignShirtNumbers } from "../../engine/shirtNumbers";
import { useT } from "../../i18n";
import { SLOT_COORDINATES } from "./coordinates";
import styles from "./Pitch.module.css";

interface PitchProps {
  formation: FormationName;
  slots: FormationSlot[];
  assignments: Record<string, string | null>;
  getPlayer: (playerId: string) => Player | undefined;
  highlightSlotId?: string | null;
  /** A filled slot that is picked up (for swapping two players). */
  selectedSlotId?: string | null;
  onSlotClick?: (slotId: string) => void;
}

function capitalize(tier: string): string {
  return tier.charAt(0) + tier.slice(1).toLowerCase();
}

export function Pitch({ formation, slots, assignments, getPlayer, highlightSlotId = null, selectedSlotId = null, onSlotClick }: PitchProps) {
  const t = useT();
  const coordinates = SLOT_COORDINATES[formation];
  // each player keeps his real shirt number; a clash inside this XI is settled by standing (see engine/shirtNumbers.ts)
  const numbers = useMemo(() => {
    const drafted = slots.flatMap((slot) => {
      const id = assignments[slot.id];
      const player = id ? getPlayer(id) : undefined;
      return player ? [player] : [];
    });
    return assignShirtNumbers(drafted);
  }, [slots, assignments, getPlayer]);

  return (
    <div className={styles.pitch} role="group" aria-label={t("draft.pitchTitle")}>
      <div className={styles.markings} aria-hidden="true">
        <div className={styles.centerCircle} />
        <div className={styles.centerLine} />
        <div className={`${styles.penaltyBox} ${styles.penaltyBoxTop}`} />
        <div className={`${styles.penaltyBox} ${styles.penaltyBoxBottom}`} />
      </div>
      {slots.map((slot) => {
        const playerId = assignments[slot.id];
        const player = playerId ? getPlayer(playerId) : undefined;
        const coord = coordinates[slot.id] ?? { x: 50, y: 50 };
        const filled = Boolean(player);
        const eligible = highlightSlotId === slot.id && !filled;

        return (
          <button
            key={slot.id}
            type="button"
            className={`${styles.slot} ${filled ? styles.filled : styles.empty} ${eligible ? styles.eligible : ""} ${selectedSlotId === slot.id ? styles.selected : ""}`}
            style={{ left: `${coord.x}%`, top: `${100 - coord.y}%` }}
            onClick={() => onSlotClick?.(slot.id)}
            aria-label={player ? `${numbers[player.id]} ${player.name}` : t(`draft.position.${slot.position}`)}
          >
            {player ? (
              <>
                <span className={`${styles.shirtFilled} ${styles[`tier${capitalize(playerTier(player.rating))}`]}`}>
                  {player.rating}
                  <i className={styles.shirtNo} aria-hidden="true">
                    {numbers[player.id]}
                  </i>
                </span>
                <span className={styles.slotName}>{player.name.split(" ").pop()}</span>
              </>
            ) : (
              <>
                <span className={styles.shirtEmpty} />
                <span className={styles.slotName}>{slot.position}</span>
              </>
            )}
          </button>
        );
      })}
    </div>
  );
}
