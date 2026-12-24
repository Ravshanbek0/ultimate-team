import { useState } from "react";
import { Pitch } from "../../components/Pitch/Pitch";
import { playerTier } from "../../engine/draftTiers";
import { formationOf, slotsOf, type AuctionSide, type AuctionState } from "../../engine/auction";
import type { Player } from "../../engine/types";
import { useT } from "../../i18n";
import styles from "./SquadSheet.module.css";

interface SquadSheetProps {
  state: AuctionState;
  mySide: AuctionSide;
  myName: string;
  opponentName: string;
  getPlayer: (id: string) => Player | undefined;
  onClose: () => void;
}

/** Both sides' signed players during the auction: a pitch plus a plain slot-by-slot list. */
export function SquadSheet({ state, mySide, myName, opponentName, getPlayer, onClose }: SquadSheetProps) {
  const t = useT();
  const [viewing, setViewing] = useState<"mine" | "opponent">("mine");
  const side: AuctionSide = viewing === "mine" ? mySide : mySide === "A" ? "B" : "A";
  const { assignments, budgetRemaining } = state.sides[side];
  const filled = Object.values(assignments).filter(Boolean).length;
  const sideSlots = slotsOf(state, side);

  return (
    <div className={styles.backdrop} onClick={onClose}>
      <div className={styles.sheet} role="dialog" aria-modal="true" aria-label={t("battle.squad")} onClick={(e) => e.stopPropagation()}>
        <div className={styles.head}>
          <h2 className={styles.title}>{t("battle.squad")}</h2>
          <button type="button" className={styles.close} onClick={onClose} aria-label={t("battle.close")}>
            ×
          </button>
        </div>

        <div className={styles.tabs} role="tablist">
          {(["mine", "opponent"] as const).map((key) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={viewing === key}
              className={`${styles.tab} ${viewing === key ? styles.tabActive : ""}`}
              onClick={() => setViewing(key)}
            >
              {key === "mine" ? myName : opponentName}
            </button>
          ))}
        </div>

        <p className={styles.summary}>
          {t("battle.squadSummary", { filled, total: sideSlots.length, budget: budgetRemaining.toFixed(1) })}
        </p>

        <div className={styles.body}>
          <div className={styles.pitchWrap}>
            <Pitch formation={formationOf(state, side)} slots={sideSlots} assignments={assignments} getPlayer={getPlayer} />
          </div>
          <ul className={styles.list}>
            {sideSlots.map((slot) => {
              const player = assignments[slot.id] ? getPlayer(assignments[slot.id]!) : undefined;
              return (
                <li key={slot.id} className={`${styles.row} ${player ? "" : styles.rowEmpty}`}>
                  <span className={styles.pos}>{slot.position}</span>
                  <span className={styles.name}>{player ? player.name : t("battle.slotEmpty")}</span>
                  {player && (
                    <span className={`${styles.rating} ${styles[`tier${playerTier(player.rating)}`]}`}>{player.rating}</span>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      </div>
    </div>
  );
}
