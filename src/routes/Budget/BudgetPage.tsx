import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useT } from "../../i18n";
import { Button } from "../../components/Button/Button";
import { Pitch } from "../../components/Pitch/Pitch";
import { PlayerCard } from "../../components/PlayerCard/PlayerCard";
import { getPlayer, isDraftComplete, PLAYERS, SQUADS } from "../../stores/draftStore";
import { getBudgetSpent, useBudgetStore } from "../../stores/budgetStore";
import { positionPenalty } from "../../engine/strength";
import { POSITION_PENALTY } from "../../engine/config";
import { priceFor } from "../../engine/pricing";
import styles from "./BudgetPage.module.css";

const MAX_RESULTS = 60;
type SortMode = "rating" | "price";

export function BudgetPage() {
  const t = useT();
  const navigate = useNavigate();

  const formation = useBudgetStore((s) => s.formation);
  const slots = useBudgetStore((s) => s.slots);
  const assignments = useBudgetStore((s) => s.assignments);
  const activeSlotId = useBudgetStore((s) => s.activeSlotId);
  const budgetTotalM = useBudgetStore((s) => s.budgetTotalM);
  const selectSlot = useBudgetStore((s) => s.selectSlot);
  const clearSlot = useBudgetStore((s) => s.clearSlot);
  const buyPlayer = useBudgetStore((s) => s.buyPlayer);

  const [search, setSearch] = useState("");
  const [nationFilter, setNationFilter] = useState("ALL");
  const [sortMode, setSortMode] = useState<SortMode>("rating");

  const filledCount = Object.values(assignments).filter((v) => v !== null).length;
  const complete = isDraftComplete(assignments);
  const spent = getBudgetSpent(assignments);
  const remaining = budgetTotalM - spent;

  const activeSlot = slots.find((s) => s.id === activeSlotId) ?? null;

  const usedPlayerIds = useMemo(
    () => new Set(Object.values(assignments).filter((v): v is string => v !== null)),
    [assignments],
  );

  const nations = useMemo(
    () => [...SQUADS].map((s) => ({ code: s.code, name: s.name })).sort((a, b) => a.name.localeCompare(b.name)),
    [],
  );

  const marketPlayers = useMemo(() => {
    if (!activeSlot) return [];
    const q = search.trim().toLowerCase();
    let list = PLAYERS.filter((p) => positionPenalty(activeSlot.position, p.positions) >= POSITION_PENALTY.SAME_LINE);
    if (nationFilter !== "ALL") list = list.filter((p) => p.nation === nationFilter);
    if (q) list = list.filter((p) => p.name.toLowerCase().includes(q));
    return [...list].sort((a, b) => (sortMode === "rating" ? b.rating - a.rating : priceFor(a) - priceFor(b)));
  }, [activeSlot, search, nationFilter, sortMode]);

  const truncated = marketPlayers.length > MAX_RESULTS;
  const visiblePlayers = marketPlayers.slice(0, MAX_RESULTS);

  const handleSlotClick = (slotId: string) => {
    if (assignments[slotId]) clearSlot(slotId);
    else selectSlot(slotId);
  };

  return (
    <main className={styles.budget}>
      <header className={styles.header}>
        <button type="button" className={styles.back} onClick={() => navigate("/")}>
          <span aria-hidden="true">‹</span> {t("common.back")}
        </button>
        <span className={styles.progress}>
          {filledCount}/{slots.length}
        </span>
      </header>

      <div className={styles.budgetBar}>
        <div className={styles.budgetBarTrack}>
          <div
            className={styles.budgetBarFill}
            style={{ width: `${Math.max(0, Math.min(100, (spent / budgetTotalM) * 100))}%` }}
          />
        </div>
        <span className={styles.budgetBarLabel}>
          {t("budget.remaining", { amount: remaining.toFixed(1), total: budgetTotalM.toFixed(0) })}
        </span>
      </div>

      <div className={styles.pitchWrap}>
        <Pitch
          formation={formation}
          slots={slots}
          assignments={assignments}
          getPlayer={getPlayer}
          highlightSlotId={activeSlotId}
          onSlotClick={handleSlotClick}
        />
      </div>

      {complete ? (
        <div className={styles.dock}>
          <Button variant="primary" className={styles.simulateButton} onClick={() => navigate("/results/budget")}>
            {t("draft.simulate")}
          </Button>
        </div>
      ) : !activeSlot ? (
        <div className={styles.dock}>
          <p className={styles.hint}>{t("budget.selectSlotHint")}</p>
        </div>
      ) : (
        <section className={styles.market}>
          <h2 className={styles.marketTitle}>
            {t("budget.marketFor", { position: t(`draft.position.${activeSlot.position}`) })}
          </h2>

          <input
            type="search"
            className={styles.search}
            placeholder={t("budget.searchPlaceholder")}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />

          <div className={styles.filters}>
            <select className={styles.select} value={nationFilter} onChange={(e) => setNationFilter(e.target.value)}>
              <option value="ALL">{t("budget.allNations")}</option>
              {nations.map((n) => (
                <option key={n.code} value={n.code}>
                  {n.name}
                </option>
              ))}
            </select>
            <div className={styles.sortRow}>
              <button
                type="button"
                className={`${styles.sortButton} ${sortMode === "rating" ? styles.sortActive : ""}`}
                onClick={() => setSortMode("rating")}
              >
                {t("budget.sortRating")}
              </button>
              <button
                type="button"
                className={`${styles.sortButton} ${sortMode === "price" ? styles.sortActive : ""}`}
                onClick={() => setSortMode("price")}
              >
                {t("budget.sortPrice")}
              </button>
            </div>
          </div>

          <ul className={styles.playerList}>
            {visiblePlayers.map((player) => {
              const price = priceFor(player);
              const disabled = usedPlayerIds.has(player.id) || price > remaining;
              return (
                <li key={player.id}>
                  <PlayerCard
                    player={player}
                    targetPosition={activeSlot.position}
                    priceLabel={`$${price.toFixed(1)}M`}
                    disabled={disabled}
                    onSelect={buyPlayer}
                  />
                </li>
              );
            })}
          </ul>
          {visiblePlayers.length === 0 && <p className={styles.hint}>{t("budget.noResults")}</p>}
          {truncated && <p className={styles.hint}>{t("budget.moreResults")}</p>}
        </section>
      )}
    </main>
  );
}
