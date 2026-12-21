import type { Tier } from "../../engine/draftTiers";
import { useT } from "../../i18n";
import styles from "./TierBadge.module.css";

interface TierBadgeProps {
  tier: Tier;
}

export function TierBadge({ tier }: TierBadgeProps) {
  const t = useT();
  return <span className={`${styles.badge} ${styles[tier.toLowerCase()]}`}>{t(`draft.tier.${tier.toLowerCase()}`)}</span>;
}
