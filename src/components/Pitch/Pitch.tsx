import type { FormationName, FormationSlot } from "../../engine/formations";
import type { Player } from "../../engine/types";
import { playerTier } from "../../engine/draftTiers";
import { useT } from "../../i18n";
import { SLOT_COORDINATES } from "./coordinates";
import styles from "./Pitch.module.css";

interface PitchProps {
  formation: FormationName;
  slots: FormationSlot[];
  assignments: Record<string, string | null>;
  getPlayer: (playerId: string) => Player | undefined;
  highlightSlotId?: string | null;
  onSlotClick?: (slotId: string) => void;
}

function capitalize(tier: string): string {
  return tier.charAt(0) + tier.slice(1).toLowerCase();
}

export function Pitch({ formation, slots, assignments, getPlayer, highlightSlotId = null, onSlotClick }: PitchProps) {
  const t = useT();
  const coordinates = SLOT_COORDINATES[formation];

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
            className={`${styles.slot} ${filled ? styles.filled : styles.empty} ${eligible ? styles.eligible : ""}`}
            style={{ left: `${coord.x}%`, top: `${100 - coord.y}%` }}
            onClick={() => onSlotClick?.(slot.id)}
            aria-label={player ? player.name : t(`draft.position.${slot.position}`)}
          >
            {player ? (
              <>
                <span className={`${styles.shirtFilled} ${styles[`tier${capitalize(playerTier(player.rating))}`]}`}>
                  {player.rating}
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
