import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useT } from "../../i18n";
import { Button } from "../../components/Button/Button";
import { useBattleStore } from "../../stores/battleStore";
import { useDraftStore } from "../../stores/draftStore";
import { AUCTION_BUDGET_DEFAULT_M } from "../../engine/config";
import styles from "./LobbyPage.module.css";

type Mode = "menu" | "hosting";

export function LobbyPage() {
  const t = useT();
  const navigate = useNavigate();
  const formation = useDraftStore((s) => s.formation);

  const uid = useBattleStore((s) => s.uid);
  const room = useBattleStore((s) => s.room);
  const joinError = useBattleStore((s) => s.joinError);
  const init = useBattleStore((s) => s.init);
  const hostRoom = useBattleStore((s) => s.hostRoom);
  const joinRoom = useBattleStore((s) => s.joinRoom);
  const leaveRoom = useBattleStore((s) => s.leaveRoom);

  const [mode, setMode] = useState<Mode>("menu");
  const [name, setName] = useState("");
  const [codeInput, setCodeInput] = useState("");
  const [code, setCode] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [firebaseError, setFirebaseError] = useState(false);

  useEffect(() => {
    init().catch(() => setFirebaseError(true));
    return () => {
      leaveRoom();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const playerCount = room ? Object.keys(room.players ?? {}).length : 0;
    if (room && playerCount >= 2) {
      navigate("/battle");
    }
  }, [room, navigate]);

  const effectiveName = name.trim() || t("lobby.defaultName");

  const handleHost = async () => {
    setBusy(true);
    const roomCode = await hostRoom(effectiveName, formation, AUCTION_BUDGET_DEFAULT_M);
    setCode(roomCode);
    setMode("hosting");
    setBusy(false);
  };

  const handleJoin = async () => {
    setBusy(true);
    const ok = await joinRoom(effectiveName, codeInput);
    setBusy(false);
    if (!ok) return;
  };

  if (firebaseError) {
    return (
      <main className={styles.lobby}>
        <p className={styles.error}>{t("lobby.firebaseNotConfigured")}</p>
        <Button variant="ghost" onClick={() => navigate("/")}>
          {t("common.back")}
        </Button>
      </main>
    );
  }

  return (
    <main className={styles.lobby}>
      <header className={styles.header}>
        <button type="button" className={styles.back} onClick={() => navigate("/")}>
          {t("common.back")}
        </button>
        <h1 className={styles.title}>{t("lobby.title")}</h1>
      </header>

      {!uid && <p className={styles.status}>{t("common.loading")}</p>}

      {uid && mode === "menu" && (
        <section className={styles.menu}>
          <input
            className={styles.nameInput}
            placeholder={t("lobby.namePlaceholder")}
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={20}
          />
          <Button variant="primary" onClick={handleHost} disabled={busy}>
            {t("lobby.createRoom")}
          </Button>
          <div className={styles.joinRow}>
            <input
              className={styles.codeInput}
              placeholder={t("lobby.codePlaceholder")}
              value={codeInput}
              onChange={(e) => setCodeInput(e.target.value.toUpperCase())}
              maxLength={5}
            />
            <Button variant="secondary" onClick={handleJoin} disabled={busy || codeInput.length !== 5}>
              {t("lobby.joinRoom")}
            </Button>
          </div>
          {joinError && <p className={styles.error}>{t(`lobby.joinError.${joinError}`)}</p>}
        </section>
      )}

      {mode === "hosting" && code && (
        <section className={styles.waiting}>
          <p className={styles.codeHint}>{t("lobby.shareCode")}</p>
          <p className={styles.codeDisplay}>{code}</p>
          <p className={styles.status}>{t("lobby.waitingForOpponent")}</p>
        </section>
      )}
    </main>
  );
}
