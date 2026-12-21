import type { Tier } from "../../engine/draftTiers";
import { useT } from "../../i18n";
import styles from "./TierBadge.module.css";

interface TierBadgeProps {
  tier: Tier;
  /**
   * A value unique per spin (e.g. SlotReel's own `spinToken`), re-keying the badge so its
   * one-shot ELITE glow burst replays even across two back-to-back ELITE spins. Pass this only
   * for a spin/pack reveal, never for a plain list badge (which should never burst repeatedly).
   */
  spinToken?: string | number;
}

export function TierBadge({ tier, spinToken }: TierBadgeProps) {
  const t = useT();
  const eliteBurst = spinToken !== undefined && tier === "ELITE";
  return (
    <span
      key={spinToken}
      className={`${styles.badge} ${styles[tier.toLowerCase()]} ${eliteBurst ? styles.eliteBurst : ""}`}
    >
      {t(`draft.tier.${tier.toLowerCase()}`)}
    </span>
  );
}
