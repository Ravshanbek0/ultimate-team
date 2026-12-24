import { useT } from "../../i18n";
import { slotsOf, type AuctionSide, type AuctionState } from "../../engine/auction";
import type { Player } from "../../engine/types";
import styles from "./BattlePage.module.css";

interface Props {
  state: AuctionState;
  mySide: AuctionSide;
  getPlayer: (id: string) => Player | undefined;
}

/** Says which of the player's own slots the computer filled (not picked by them), once the auction is over. */
export function AutoFillNote({ state, mySide, getPlayer }: Props) {
  const t = useT();
  const ids = state.autoFilled?.[mySide] ?? [];
  if (ids.length === 0) return null;
  const names = slotsOf(state, mySide)
    .filter((slot) => ids.includes(slot.id))
    .map((slot) => {
      const id = state.sides[mySide].assignments[slot.id];
      const player = id ? getPlayer(id) : undefined;
      return player ? `${slot.position} ${player.name}` : null;
    })
    .filter((n): n is string => n !== null);
  return (
    <p className={styles.autoFillNote} role="status">
      {t("battle.autoFilled", { count: names.length, names: names.join(", ") })}
    </p>
  );
}
