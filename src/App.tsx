import { HashRouter, Route, Routes } from "react-router-dom";
import { I18nProvider } from "./i18n";
import { HomePage } from "./routes/Home/HomePage";
import { DraftPage } from "./routes/Draft/DraftPage";
import { BudgetPage } from "./routes/Budget/BudgetPage";
import { ResultsPage } from "./routes/Results/ResultsPage";
import { LobbyPage } from "./routes/Lobby/LobbyPage";
import { BattlePage } from "./routes/Battle/BattlePage";
import styles from "./App.module.css";

export default function App() {
  return (
    <I18nProvider>
      <HashRouter>
        <div className={styles.app}>
          <Routes>
            <Route path="/" element={<HomePage />} />
            <Route path="/draft" element={<DraftPage />} />
            <Route path="/budget" element={<BudgetPage />} />
            <Route path="/results/:mode" element={<ResultsPage />} />
            <Route path="/results" element={<ResultsPage />} />
            <Route path="/lobby" element={<LobbyPage />} />
            <Route path="/battle" element={<BattlePage />} />
          </Routes>
        </div>
      </HashRouter>
    </I18nProvider>
  );
}
