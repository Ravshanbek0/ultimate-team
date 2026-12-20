import styles from "./SlotReel.module.css";

interface SlotReelProps {
  variant: "gold" | "blue";
  label: string;
  value: string;
  spinToken: string | number;
}

export function SlotReel({ variant, label, value, spinToken }: SlotReelProps) {
  return (
    <div className={`${styles.reel} ${styles[variant]}`}>
      <span className={styles.label}>{label}</span>
      <div className={styles.window}>
        <span key={spinToken} className={styles.value}>
          {value}
        </span>
      </div>
    </div>
  );
}
