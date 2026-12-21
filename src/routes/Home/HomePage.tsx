import { useNavigate } from "react-router-dom";
import { useI18n } from "../../i18n";
import { Button } from "../../components/Button/Button";
import { useDraftStore } from "../../stores/draftStore";
import { useBudgetStore } from "../../stores/budgetStore";
import { FORMATIONS, type FormationName } from "../../engine/formations";
import styles from "./HomePage.module.css";

const FORMATION_NAMES = Object.keys(FORMATIONS) as FormationName[];

export function HomePage() {
  const { t, locale, setLocale } = useI18n();
  const navigate = useNavigate();
  const formation = useDraftStore((s) => s.formation);
  const setFormation = useDraftStore((s) => s.setFormation);
  const setBudgetFormation = useBudgetStore((s) => s.setFormation);

  const handleStartDraft = () => {
    setFormation(formation);
    navigate("/draft");
  };

  const handleStartBudget = () => {
    setBudgetFormation(formation);
    navigate("/budget");
  };

  return (
    <main className={styles.home}>
      <div className={styles.langRow}>
        <button
          type="button"
          className={`${styles.langButton} ${locale === "uz" ? styles.langActive : ""}`}
          onClick={() => setLocale("uz")}
        >
          {t("common.languageUz")}
        </button>
        <button
          type="button"
          className={`${styles.langButton} ${locale === "en" ? styles.langActive : ""}`}
          onClick={() => setLocale("en")}
        >
          {t("common.languageEn")}
        </button>
      </div>

      <h1 className={styles.title}>{t("app.title")}</h1>
      <p className={styles.tagline}>{t("home.tagline")}</p>
      <p className={styles.badge}>{t("home.worldCupOnly")}</p>

      <section className={styles.formationSection}>
        <span className={styles.formationLabel}>{t("home.formation")}</span>
        <div className={styles.formationGrid}>
          {FORMATION_NAMES.map((name) => (
            <button
              key={name}
              type="button"
              className={`${styles.formationChip} ${formation === name ? styles.formationChipActive : ""}`}
              onClick={() => setFormation(name)}
            >
              {name}
            </button>
          ))}
        </div>
      </section>

      <div className={styles.modeButtons}>
        <Button variant="primary" className={styles.startButton} onClick={handleStartDraft}>
          {t("home.playDraft")}
        </Button>
        <Button variant="secondary" className={styles.startButton} onClick={handleStartBudget}>
          {t("home.playBudget")}
        </Button>
        <Button variant="ghost" className={styles.startButton} onClick={() => navigate("/lobby")}>
          {t("home.playBattle")}
        </Button>
      </div>
    </main>
  );
}
