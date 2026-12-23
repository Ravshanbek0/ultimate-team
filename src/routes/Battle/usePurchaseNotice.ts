import { useEffect, useRef, useState } from "react";
import type { AuctionSide, AuctionState } from "../../engine/auction";

export interface PurchaseNotice {
  /** True when it was the viewer's own side that signed the player. */
  mine: boolean;
  playerId: string;
  /** Changes on every notice so the same text can re-trigger the animation. */
  key: number;
}

const NOTICE_MS = 4500;

function assignedIds(state: AuctionState | null, side: AuctionSide): Set<string> {
  const ids = new Set<string>();
  if (!state) return ids;
  for (const id of Object.values(state.sides[side].assignments)) {
    if (id) ids.add(id);
  }
  return ids;
}

/**
 * Watches the auction and reports each newly won player (the viewer's or the opponent's) for a few
 * seconds, so a purchase is never silent: the lot just changes, and without this the only sign of
 * a win would be a counter ticking up.
 */
export function usePurchaseNotice(state: AuctionState | null, mySide: AuctionSide | null): PurchaseNotice | null {
  const [notice, setNotice] = useState<PurchaseNotice | null>(null);
  const previous = useRef<{ mine: Set<string>; other: Set<string> } | null>(null);
  const counter = useRef(0);

  useEffect(() => {
    if (!state || !mySide) return;
    const other: AuctionSide = mySide === "A" ? "B" : "A";
    const now = { mine: assignedIds(state, mySide), other: assignedIds(state, other) };
    const before = previous.current;
    previous.current = now;
    if (!before) return; // first snapshot (e.g. a reconnect): nothing "new" happened

    const wonByMe = [...now.mine].find((id) => !before.mine.has(id));
    const wonByOther = [...now.other].find((id) => !before.other.has(id));
    const found = wonByMe ? { mine: true, playerId: wonByMe } : wonByOther ? { mine: false, playerId: wonByOther } : null;
    if (found) setNotice({ ...found, key: ++counter.current });
  }, [state, mySide]);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), NOTICE_MS);
    return () => clearTimeout(timer);
  }, [notice]);

  return notice;
}
