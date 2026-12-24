import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useI18n } from "../../i18n";
import { useDraftStore, type Competition } from "../../stores/draftStore";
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

  const setCompetition = useDraftStore((s) => s.setCompetition);
  const [choosing, setChoosing] = useState(false);

  /** Draft mode asks which competition to play, then starts a fresh draft in it. */
  const handleStartDraft = (competition: Competition) => {
    setCompetition(competition);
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

      <header className={styles.hero}>
        <span className={styles.mark} aria-hidden="true">XI</span>
        <h1 className={styles.title}>{t("app.title")}</h1>
        <p className={styles.tagline}>{t("home.tagline")}</p>
        <p className={styles.badge}>{t("home.worldCupOnly")}</p>
      </header>

      <section className={styles.formationSection} aria-label={t("home.formation")}>
        <span className={styles.formationLabel}>{t("home.formation")}</span>
        <div className={styles.formationGrid}>
          {FORMATION_NAMES.map((name) => (
            <button
              key={name}
              type="button"
              className={`${styles.formationChip} ${formation === name ? styles.formationChipActive : ""}`}
              aria-pressed={formation === name}
              onClick={() => setFormation(name)}
            >
              {name}
            </button>
          ))}
        </div>
      </section>

      <nav className={styles.modes}>
        <button type="button" className={`${styles.mode} ${styles.modePrimary}`} onClick={() => setChoosing(true)}>
          <span className={styles.modeText}>
            <span className={styles.modeTitle}>{t("home.playDraft")}</span>
            <span className={styles.modeDesc}>{t("home.draftDesc")}</span>
          </span>
          <span className={styles.chevron} aria-hidden="true">›</span>
        </button>
        <button type="button" className={styles.mode} onClick={handleStartBudget}>
          <span className={styles.modeText}>
            <span className={styles.modeTitle}>{t("home.playBudget")}</span>
            <span className={styles.modeDesc}>{t("home.budgetDesc")}</span>
          </span>
          <span className={styles.chevron} aria-hidden="true">›</span>
        </button>
        <button type="button" className={styles.mode} onClick={() => navigate("/lobby")}>
          <span className={styles.modeText}>
            <span className={styles.modeTitle}>{t("home.playBattle")}</span>
            <span className={styles.modeDesc}>{t("home.battleDesc")}</span>
          </span>
          <span className={styles.chevron} aria-hidden="true">›</span>
        </button>
      </nav>

      {choosing && (
        <div className={styles.overlay} role="presentation" onClick={() => setChoosing(false)}>
          <section
            className={styles.chooser}
            role="dialog"
            aria-modal="true"
            aria-label={t("home.chooseCompetition")}
            onClick={(event) => event.stopPropagation()}
          >
            <h2 className={styles.chooserTitle}>{t("home.chooseCompetition")}</h2>
            {(["worldcup", "ucl"] as const).map((competition) => (
              <button key={competition} type="button" className={styles.choice} onClick={() => handleStartDraft(competition)}>
                <span className={styles.modeText}>
                  <span className={styles.modeTitle}>{t(`home.comp.${competition}`)}</span>
                  <span className={styles.modeDesc}>{t(`home.comp.${competition}Desc`)}</span>
                </span>
                <span className={styles.chevron} aria-hidden="true">›</span>
              </button>
            ))}
            <button type="button" className={styles.chooserClose} onClick={() => setChoosing(false)}>
              {t("home.comp.close")}
            </button>
          </section>
        </div>
      )}
    </main>
  );
}
