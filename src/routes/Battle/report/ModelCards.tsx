import { useT } from "../../../i18n";
import type { DuelReport } from "../../../engine/duel";
import type { Side } from "../../../engine/match";
import { clubLabel } from "../../../engine/clubs";
import { sideName, type ReportNames } from "./reportText";
import styles from "./DuelReport.module.css";

const signed = (n: number) => `${n >= 0 ? "+" : "−"}${Math.abs(n).toFixed(1)}`;

/** "How was this score worked out": the numbers the match model actually used, side by side. */
export function ModelCards({ report, names }: { report: DuelReport; names: ReportNames }) {
  const t = useT();
  const mine = names.mySide;
  const other: Side = mine === "A" ? "B" : "A";
  const order: Side[] = [mine, other];

  return (
    <>
      <section className={styles.card}>
        <h3 className={styles.cardTitle}>{t("battle.report.method.title")}</h3>
        <p className={styles.hint}>{t("battle.report.method.intro", { base: report.formula.baseGoals, scale: report.formula.scale })}</p>
        {order.map((side) => {
          const m = report.model[side];
          const opp = report.model[side === "A" ? "B" : "A"];
          const extras = [
            m.laneAttack !== 0 ? t("battle.report.method.lane", { v: signed(m.laneAttack) }) : "",
            m.chemAttack !== 0 ? t("battle.report.method.chem", { v: signed(m.chemAttack) }) : "",
            m.tacticAttack !== 0 ? t("battle.report.method.tactic", { v: signed(m.tacticAttack) }) : "",
            m.edge !== 0 ? t("battle.report.method.edge", { v: signed(m.edge) }) : "",
          ].filter(Boolean);
          const chem = extras.length > 0 ? ` (${extras.join(", ")})` : "";
          return (
            <p key={side} className={styles.methodRow}>
              {t("battle.report.method.row", {
                team: sideName(names, side),
                attack: m.attack.toFixed(1),
                chem,
                finalAttack: m.finalAttack.toFixed(1),
                oppDefense: opp.finalDefense.toFixed(1),
                xg: m.xg.toFixed(2),
              })}
            </p>
          );
        })}
      </section>

      <section className={styles.card}>
        <h3 className={styles.cardTitle}>{t("battle.report.chem.title")}</h3>
        {order.map((side) => {
          const c = report.chemistry[side];
          const lines: string[] = [
            ...c.nationLinks.map((l) =>
              t(`battle.report.chem.nation_${l.unit}`, { nation: l.nation, names: l.names.join(", ") }),
            ),
            ...c.clubLinks.map((l) =>
              t(`battle.report.chem.club_${l.unit}`, { club: clubLabel(l.club), names: l.names.join(", ") }),
            ),
            ...c.cohesion.map((x) =>
              t(`battle.report.chem.${x.kind}`, { lineName: t(`battle.report.line.${x.line}`), spread: x.spread.toFixed(1) }),
            ),
            ...c.clashes.map((x) =>
              t("battle.report.chem.clash", { a: x.a, b: x.b, penalty: x.penalty.toFixed(1), relieved: x.relieved ? t("battle.report.chem.clashRelief") : "" }),
            ),
            ...c.synergies.map((x) => t("battle.report.chem.synergy", { star: x.star, creator: x.creator, bonus: x.bonus.toFixed(1) })),
            ...(c.leaders.length > 0 ? [t("battle.report.chem.leaders", { names: c.leaders.join(", "), bonus: c.leaderBonus.toFixed(1) })] : []),
          ];
          return (
            <div key={side}>
              <h4 className={styles.subTitle}>
                {sideName(names, side)} · {t("battle.report.chem.summary", { att: signed(c.attackBonus), def: signed(c.defenseBonus) })}
              </h4>
              {lines.length === 0 ? (
                <p className={styles.hint}>{t("battle.report.chem.none")}</p>
              ) : (
                <ul className={`${styles.findings} ${styles.findingsGood}`}>
                  {lines.map((line) => (
                    <li key={line}>{line}</li>
                  ))}
                </ul>
              )}
            </div>
          );
        })}
        <p className={styles.hint}>{t("battle.report.chem.note")}</p>
      </section>

      {report.areas.length > 0 && (
        <section className={styles.card}>
          <h3 className={styles.cardTitle}>{t("battle.report.areas.title")}</h3>
          {[...report.areas]
            .sort((a, b) => Number(b.attacker === mine) - Number(a.attacker === mine))
            .map((a) => {
              const diff = a.attack - a.defense;
              return (
                <div key={`${a.area}-${a.attacker}`} className={styles.areaRow}>
                  <span>
                    {t("battle.report.areas.row", {
                      team: sideName(names, a.attacker),
                      areaName: t(`battle.report.area.${a.area}`),
                      attack: a.attack.toFixed(1),
                      defense: a.defense.toFixed(1),
                    })}
                  </span>
                  <span className={`${styles.areaDiff} ${diff >= 0 ? styles.areaGood : styles.areaBad}`}>{signed(diff)}</span>
                </div>
              );
            })}
          <p className={styles.hint}>{t("battle.report.areas.note")}</p>
        </section>
      )}
    </>
  );
}
