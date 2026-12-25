import { useCallback, useEffect, useMemo } from "react";
import { useT } from "../../i18n";
import { Button } from "../../components/Button/Button";
import { Pitch } from "../../components/Pitch/Pitch";
import { formationOf, slotsOf, type AuctionSide, type AuctionState } from "../../engine/auction";
import type { PlayedMatch } from "../../engine/duel";
import type { XIEntry } from "../../engine/strength";
import type { Player } from "../../engine/types";
import { RemoteInput } from "../../net/matchWire";
import { useLiveLink } from "../../net/useLiveLink";
import { useBattleStore } from "../../stores/battleStore";
import { ArcadeMatch } from "../Arcade/ArcadeMatch";
import { GuestMatch } from "../Arcade/GuestMatch";
import type { HostLink } from "../Arcade/useArcadeGame";
import { AutoFillNote } from "./AutoFillNote";
import styles from "./BattlePage.module.css";
import playStyles from "./PlayedResult.module.css";

interface Props {
  finalState: AuctionState;
  mySide: AuctionSide;
  myName: string;
  opponentName: string;
  getPlayer: (id: string) => Player | undefined;
  xiMine: XIEntry[];
  xiTheirs: XIEntry[];
}

/**
 * The live final of a "live" room: both players press ready, their phones connect directly (WebRTC), and the
 * host's phone runs the match while the guest's phone sends controls and draws what it receives.
 */
export function LiveBattle({ finalState, mySide, myName, opponentName, getPlayer, xiMine, xiTheirs }: Props) {
  const t = useT();
  const room = useBattleStore((s) => s.room);
  const roomId = useBattleStore((s) => s.roomId);
  const uid = useBattleStore((s) => s.uid);
  const requestReveal = useBattleStore((s) => s.requestReveal);
  const submitLive = useBattleStore((s) => s.submitLive);
  const forfeitMatch = useBattleStore((s) => s.forfeitMatch);

  const isHost = uid !== null && room?.hostUid === uid;
  const iPressed = Boolean(uid && room?.players[uid]?.simReady);
  const opponentPressed = Object.entries(room?.players ?? {}).some(([id, p]) => id !== uid && p.simReady);
  const bothReady = iPressed && opponentPressed;
  const { state, link, retry } = useLiveLink(roomId, isHost ? "host" : "guest", bothReady);

  // the host runs the game: remote input in, snapshots out
  const remote = useMemo(() => new RemoteInput(), []);
  useEffect(() => {
    if (!link || !isHost) return;
    link.onFast((m) => {
      if (m.k === "in") remote.receive(m, performance.now());
    });
  }, [link, isHost, remote]);
  const hostLink: HostLink | undefined = useMemo(
    () =>
      link && isHost
        ? {
            takeRemote: () => remote.take(performance.now()),
            sendSnapshot: (s) => link.sendFast({ k: "snap", s }),
          }
        : undefined,
    [link, isHost, remote],
  );

  const onEnded = useCallback(
    (played: PlayedMatch) => {
      link?.sendControl({ k: "end", played });
    },
    [link],
  );

  if (link && state === "open" && room) {
    const abort = () => {
      link.close();
      forfeitMatch();
    };
    if (isHost && hostLink) {
      return (
        <ArcadeMatch
          seed={`${room.seed}#live`}
          tactic="balanced"
          xiUser={xiMine}
          xiOpp={xiTheirs}
          nameUser={myName}
          nameOpp={opponentName}
          onFinish={submitLive}
          onAbort={abort}
          host={hostLink}
          onEnded={onEnded}
          leaveAsk={t("live.leaveAsk")}
        />
      );
    }
    return (
      <GuestMatch
        link={link}
        xiHost={xiTheirs}
        xiMe={xiMine}
        nameMe={myName}
        nameHost={opponentName}
        onFinish={submitLive}
        onAbort={abort}
        leaveAsk={t("live.leaveAsk")}
      />
    );
  }

  const otherSide: AuctionSide = mySide === "A" ? "B" : "A";
  void otherSide;
  return (
    <section className={styles.result}>
      <h2 className={styles.resultTitle}>{t("live.title")}</h2>
      <p className={playStyles.intro}>{t("live.intro", { name: opponentName })}</p>
      <AutoFillNote state={finalState} mySide={mySide} getPlayer={getPlayer} />
      <Pitch formation={formationOf(finalState, mySide)} slots={slotsOf(finalState, mySide)} assignments={finalState.sides[mySide].assignments} getPlayer={getPlayer} />
      <div className={styles.dock}>
        {state === "connecting" && <p className={styles.dockHint}>{t("live.connecting")}</p>}
        {state === "failed" && <p className={styles.error}>{t("live.failed")}</p>}
        {state === "failed" ? (
          <Button variant="primary" className={styles.bidBtn} onClick={retry}>
            {t("live.retry")}
          </Button>
        ) : (
          <Button variant="primary" className={styles.bidBtn} onClick={requestReveal} disabled={iPressed}>
            {iPressed ? t("live.waiting") : t("live.ready")}
          </Button>
        )}
        {!bothReady && <p className={styles.dockHint}>{opponentPressed ? t("live.opponentReady") : t("battle.revealNote")}</p>}
      </div>
    </section>
  );
}
