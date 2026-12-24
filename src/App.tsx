import { useEffect } from "react";
import { HashRouter, Route, Routes } from "react-router-dom";
import { I18nProvider } from "./i18n";
import { HomePage } from "./routes/Home/HomePage";
import { DraftPage } from "./routes/Draft/DraftPage";
import { BudgetPage } from "./routes/Budget/BudgetPage";
import { UclResultsPage } from "./routes/Results/ucl/UclResultsPage";
import { UclTournamentPage } from "./routes/UclTournament/UclTournamentPage";
import { ResultsPage } from "./routes/Results/ResultsPage";
import { LobbyPage } from "./routes/Lobby/LobbyPage";
import { TournamentPage } from "./routes/Tournament/TournamentPage";
import { BattlePage } from "./routes/Battle/BattlePage";
import { useBattleStore } from "./stores/battleStore";
import styles from "./App.module.css";

export default function App() {
  // Start Firebase Auth once for the whole app, so a player who reloads in the middle of a 1v1
  // (on any page) is put back in their room instead of being dropped.
  useEffect(() => {
    try {
      useBattleStore.getState().init();
    } catch {
      useBattleStore.setState({ resuming: false }); // Firebase is not configured: no 1v1, nothing to resume
    }
  }, []);

  return (
    <I18nProvider>
      <HashRouter>
        <div className={styles.app}>
          <Routes>
            <Route path="/" element={<HomePage />} />
            <Route path="/draft" element={<DraftPage />} />
            <Route path="/budget" element={<BudgetPage />} />
            <Route path="/results/ucl" element={<UclResultsPage />} />
            <Route path="/ucl-tournament" element={<UclTournamentPage />} />
            <Route path="/results/:mode" element={<ResultsPage />} />
            <Route path="/results" element={<ResultsPage />} />
            <Route path="/tournament" element={<TournamentPage />} />
            <Route path="/lobby" element={<LobbyPage />} />
            <Route path="/battle" element={<BattlePage />} />
          </Routes>
        </div>
      </HashRouter>
    </I18nProvider>
  );
}
