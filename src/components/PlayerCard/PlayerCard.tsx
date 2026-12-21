import type { Player, Position } from "../../engine/types";
import { playerTier } from "../../engine/draftTiers";
import { useT } from "../../i18n";
import { TierBadge } from "../TierBadge/TierBadge";
import styles from "./PlayerCard.module.css";

interface PlayerCardProps {
  player: Player;
  targetPosition?: Position;
  priceLabel?: string;
  selected?: boolean;
  disabled?: boolean;
  onSelect?: (playerId: string) => void;
}

export function PlayerCard({
  player,
  targetPosition,
  priceLabel,
  selected = false,
  disabled = false,
  onSelect,
}: PlayerCardProps) {
  const t = useT();
  const natural = targetPosition ? player.positions.includes(targetPosition) : true;
  const tier = playerTier(player.rating);

  return (
    <button
      type="button"
      className={`${styles.card} ${styles[`tier${tier.charAt(0)}${tier.slice(1).toLowerCase()}`]} ${selected ? styles.selected : ""} ${disabled ? styles.disabled : ""}`}
      onClick={() => onSelect?.(player.id)}
      disabled={disabled}
      aria-pressed={selected}
    >
      <span className={styles.shirt} aria-hidden="true">
        {player.positions[0]}
      </span>
      <span className={styles.info}>
        <span className={styles.name}>{player.name}</span>
        <span className={styles.meta}>
          {player.positions.map((p) => t(`draft.position.${p}`)).join(" / ")}
          {!natural && targetPosition ? ` · ${t("draft.position." + targetPosition)}?` : ""}
        </span>
      </span>
      <span className={styles.ratingGroup}>
        <TierBadge tier={tier} />
        <span className={styles.rating}>{player.rating}</span>
        {priceLabel && <span className={styles.price}>{priceLabel}</span>}
      </span>
    </button>
  );
}
