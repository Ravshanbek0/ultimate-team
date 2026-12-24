import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useT } from "../../i18n";
import { Button } from "../../components/Button/Button";
import { useBattleStore } from "../../stores/battleStore";
import { useDraftStore } from "../../stores/draftStore";
import { AUCTION_BUDGET_DEFAULT_M } from "../../engine/config";
import { FORMATIONS, type FormationName } from "../../engine/formations";
import styles from "./LobbyPage.module.css";

type Mode = "choice" | "host" | "join" | "hosting";
type AuthMode = "signIn" | "signUp";

const KNOWN_AUTH_ERROR_CODES = new Set([
  "auth/email-already-in-use",
  "auth/invalid-email",
  "auth/weak-password",
  "auth/invalid-credential",
  "auth/wrong-password",
  "auth/user-not-found",
  "auth/too-many-requests",
  "auth/operation-not-allowed",
]);

function authErrorKey(code: unknown): string {
  return typeof code === "string" && KNOWN_AUTH_ERROR_CODES.has(code)
    ? `lobby.authError.${code}`
    : "lobby.authError.generic";
}

export function LobbyPage() {
  const t = useT();
  const navigate = useNavigate();
  const storedFormation = useDraftStore((s) => s.formation);

  const uid = useBattleStore((s) => s.uid);
  const room = useBattleStore((s) => s.room);
  const joinError = useBattleStore((s) => s.joinError);
  const init = useBattleStore((s) => s.init);
  const signUp = useBattleStore((s) => s.signUp);
  const signIn = useBattleStore((s) => s.signIn);
  const hostRoom = useBattleStore((s) => s.hostRoom);
  const joinRoom = useBattleStore((s) => s.joinRoom);
  const leaveRoom = useBattleStore((s) => s.leaveRoom);

  const [mode, setMode] = useState<Mode>("choice");
  const [name, setName] = useState("");
  const [codeInput, setCodeInput] = useState("");
  const [code, setCode] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [firebaseError, setFirebaseError] = useState(false);
  const [authMode, setAuthMode] = useState<AuthMode>("signIn");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [hostError, setHostError] = useState(false);
  const [matchMode, setMatchMode] = useState<"sim" | "play">("sim");
  // The room's formation is picked here, starting from the one chosen on the home screen.
  const [formation, setFormation] = useState<FormationName>(storedFormation);

  useEffect(() => {
    try {
      init();
    } catch {
      setFirebaseError(true);
    }
    // No leaveRoom() cleanup here: navigating from here to /battle (after a
    // successful host/join) unmounts this page too, and leaving the room at
    // that point would immediately kick both players back to the lobby. The
    // room is left explicitly instead, from the back button below and from
    // BattlePage's own "leave" button.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleAuthSubmit = async () => {
    setAuthBusy(true);
    setAuthError(null);
    try {
      if (authMode === "signUp") await signUp(email, password);
      else await signIn(email, password);
    } catch (err) {
      setAuthError(authErrorKey((err as { code?: unknown } | null)?.code));
    }
    setAuthBusy(false);
  };

  useEffect(() => {
    const playerCount = room ? Object.keys(room.players ?? {}).length : 0;
    if (room && playerCount >= 2) {
      navigate("/battle");
    }
  }, [room, navigate]);

  const effectiveName = name.trim() || t("lobby.defaultName");

  // A room restored after a page reload that is still waiting for its second player goes straight
  // back to showing its friend code, whatever screen this page would otherwise start on.
  const waitingRoom = room?.status === "waiting" ? room : null;
  const shownMode: Mode = waitingRoom ? "hosting" : mode;
  const shownCode = code ?? waitingRoom?.code ?? null;

  const handleHost = async () => {
    setBusy(true);
    setHostError(false);
    try {
      const roomCode = await hostRoom(effectiveName, formation, AUCTION_BUDGET_DEFAULT_M, matchMode);
      setCode(roomCode);
      setMode("hosting");
    } catch {
      setHostError(true);
    }
    setBusy(false);
  };

  const handleJoin = async () => {
    setBusy(true);
    try {
      await joinRoom(effectiveName, codeInput);
    } catch {
      setHostError(true);
    }
    setBusy(false);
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
        <button
          type="button"
          className={styles.back}
          onClick={() => {
            leaveRoom();
            navigate("/");
          }}
        >
          {t("common.back")}
        </button>
        <h1 className={styles.title}>{t("lobby.title")}</h1>
      </header>

      {!uid && (
        <section className={styles.menu}>
          <input
            className={styles.nameInput}
            type="email"
            autoComplete="email"
            placeholder={t("lobby.emailPlaceholder")}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          <input
            className={styles.nameInput}
            type="password"
            autoComplete={authMode === "signUp" ? "new-password" : "current-password"}
            placeholder={t("lobby.passwordPlaceholder")}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <Button
            variant="primary"
            onClick={handleAuthSubmit}
            disabled={authBusy || !email.trim() || !password}
          >
            {t(authMode === "signUp" ? "lobby.signUp" : "lobby.signIn")}
          </Button>
          <button
            type="button"
            className={styles.switchMode}
            onClick={() => {
              setAuthMode((m) => (m === "signUp" ? "signIn" : "signUp"));
              setAuthError(null);
            }}
          >
            {t(authMode === "signUp" ? "lobby.switchToSignIn" : "lobby.switchToSignUp")}
          </button>
          {authError && <p className={styles.error}>{t(authError)}</p>}
        </section>
      )}

      {uid && shownMode === "choice" && (
        <section className={styles.menu}>
          <Button variant="primary" onClick={() => setMode("host")}>
            {t("lobby.createRoom")}
          </Button>
          <Button variant="secondary" onClick={() => setMode("join")}>
            {t("lobby.joinRoom")}
          </Button>
        </section>
      )}

      {uid && shownMode === "host" && (
        <section className={styles.menu}>
          <button type="button" className={styles.switchMode} onClick={() => setMode("choice")}>
            {t("common.back")}
          </button>
          <input
            className={styles.nameInput}
            placeholder={t("lobby.namePlaceholder")}
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={20}
          />
          <div className={styles.modeBox} role="group" aria-label={t("home.formation")}>
            <span className={styles.modeTitle}>{t("home.formation")}</span>
            <div className={styles.formationGrid}>
              {(Object.keys(FORMATIONS) as FormationName[]).map((f) => (
                <button
                  key={f}
                  type="button"
                  aria-pressed={formation === f}
                  className={`${styles.modeBtn} ${formation === f ? styles.modeBtnActive : ""}`}
                  onClick={() => setFormation(f)}
                >
                  {f}
                </button>
              ))}
            </div>
            <p className={styles.modeHint}>{t("lobby.formationHint")}</p>
          </div>
          <div className={styles.modeBox} role="group" aria-label={t("lobby.matchMode.title")}>
            <span className={styles.modeTitle}>{t("lobby.matchMode.title")}</span>
            <div className={styles.modeRow}>
              {(["sim", "play"] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  aria-pressed={matchMode === m}
                  className={`${styles.modeBtn} ${matchMode === m ? styles.modeBtnActive : ""}`}
                  onClick={() => setMatchMode(m)}
                >
                  {t(`lobby.matchMode.${m}`)}
                </button>
              ))}
            </div>
            <p className={styles.modeHint}>{t(`lobby.matchMode.${matchMode}Hint`)}</p>
          </div>
          <Button variant="primary" onClick={handleHost} disabled={busy}>
            {t("lobby.createRoom")}
          </Button>
          {hostError && <p className={styles.error}>{t("lobby.hostError")}</p>}
        </section>
      )}

      {uid && shownMode === "join" && (
        <section className={styles.menu}>
          <button type="button" className={styles.switchMode} onClick={() => setMode("choice")}>
            {t("common.back")}
          </button>
          <input
            className={styles.nameInput}
            placeholder={t("lobby.namePlaceholder")}
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={20}
          />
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
          {hostError && <p className={styles.error}>{t("lobby.hostError")}</p>}
        </section>
      )}

      {shownMode === "hosting" && shownCode && (
        <section className={styles.waiting}>
          <p className={styles.codeHint}>{t("lobby.shareCode")}</p>
          <p className={styles.codeDisplay}>{shownCode}</p>
          <p className={styles.status}>{t("lobby.waitingForOpponent")}</p>
        </section>
      )}
    </main>
  );
}
