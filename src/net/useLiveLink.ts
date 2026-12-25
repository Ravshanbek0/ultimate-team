import { useCallback, useEffect, useRef, useState } from "react";
import { connectPeer, type PeerLink } from "./peerLink";
import type { RtcRole } from "../firebase/rtcSignal";

export type LinkState = "idle" | "connecting" | "open" | "failed";

const TRIES = 3;

/**
 * Connects to the other player of the room once `enabled`: the host makes the offer, the guest answers it. Tries
 * up to three times (each try waits 20 s), then reports "failed" until `retry()` is called.
 */
export function useLiveLink(roomId: string | null, role: RtcRole, enabled: boolean): { state: LinkState; link: PeerLink | null; retry: () => void } {
  const [state, setState] = useState<LinkState>("idle");
  const [link, setLink] = useState<PeerLink | null>(null);
  const [round, setRound] = useState(0);
  const linkRef = useRef<PeerLink | null>(null);

  useEffect(() => {
    if (!enabled || !roomId) return;
    let cancelled = false;
    void (async () => {
      for (let i = 0; i < TRIES && !cancelled; i++) {
        try {
          const l = await connectPeer(roomId, role, `${Date.now().toString(36)}${i}`);
          if (cancelled) {
            l.close();
            return;
          }
          linkRef.current = l;
          setLink(l);
          setState("open");
          return;
        } catch {
          /* try again */
        }
      }
      if (!cancelled) setState("failed");
    })();
    return () => {
      cancelled = true;
    };
  }, [roomId, role, enabled, round]);

  // closing the link when the screen goes away
  useEffect(
    () => () => {
      linkRef.current?.close();
      linkRef.current = null;
    },
    [],
  );

  const retry = useCallback(() => {
    linkRef.current?.close();
    linkRef.current = null;
    setLink(null);
    setState("idle");
    setRound((r) => r + 1);
  }, []);

  // while enabled and nothing has happened yet, the first attempt is on its way
  return { state: enabled && state === "idle" ? "connecting" : state, link, retry };
}
