import { useT } from "../../../i18n";
import type { DuelReport } from "../../../engine/duel";
import type { Side } from "../../../engine/match";
import type { VerdictFactor } from "../../../engine/verdict";
import { DUEL_MODEL } from "../../../engine/config";
import { findingText, sideName, type ReportNames } from "./reportText";
import styles from "./DuelReport.module.css";

type Translate = ReturnType<typeof useT>;

const signed = (n: number, digits = 2) => `${n >= 0 ? "+" : "−"}${Math.abs(n).toFixed(digits)}`;
const pct = (p: number) => Math.round(p * 100);

function factorLabel(t: Translate, f: VerdictFactor, names: ReportNames): string {
  if (f.code === "finish_own" || f.code === "finish_foe") {
    return t("battle.verdict.f.finish", { team: sideName(names, f.side ?? names.mySide), goals: f.goals ?? 0, xg: (f.xg ?? 0).toFixed(2) });
  }
  return t(`battle.verdict.f.${f.code}`);
}

function headline(t: Translate, report: DuelReport, names: ReportNames): string {
  const v = report.verdict;
  const winnerName = sideName(names, v.ref);
  const [a, b]: [Side, Side] = [names.mySide, names.mySide === "A" ? "B" : "A"];
  const chance = (side: Side) => pct(side === "A" ? report.forecast.winA : report.forecast.winB);
  if (v.kind === "draw") return t("battle.verdict.head.draw", { pct: pct(report.forecast.draw) });
  if (v.kind === "expected") return t("battle.verdict.head.expected", { team: winnerName, pct: pct(v.refChance) });
  if (v.kind === "upset" && v.favourite) {
    return t("battle.verdict.head.upset", { team: winnerName, pct: pct(v.refChance), fav: sideName(names, v.favourite), favPct: chance(v.favourite) });
  }
  return t("battle.verdict.head.even", { team: winnerName, a: sideName(names, a), aPct: chance(a), b: sideName(names, b), bPct: chance(b) });
}

/** "Who decided it": the exact split of the goal margin, the biggest swing, and the decisive players. */
export function VerdictCard({ report, names }: { report: DuelReport; names: ReportNames }) {
  const t = useT();
  const v = report.verdict;
  const ref = v.ref;
  const foe: Side = ref === "A" ? "B" : "A";
  const helpsMe = (value: number) => (ref === names.mySide ? value > 0 : value < 0);
  const rows = v.factors.filter((f) => Math.abs(f.value) >= 0.005);
  const dominant = v.factors.find((f) => f.code === v.dominant);
  const marginText = v.margin === 0 ? "0" : `${v.margin > 0 ? "+" : "−"}${Math.abs(v.margin)}`;

  return (
    <section className={styles.card}>
      <h3 className={styles.cardTitle}>{t("battle.verdict.title")}</h3>
      <p className={styles.verdictHead}>{headline(t, report, names)}</p>
      <p className={styles.hint}>
        {t(v.winner ? "battle.verdict.how" : "battle.verdict.how.draw", { team: sideName(names, ref), foe: sideName(names, foe) })}
      </p>
      {rows.map((f) => (
        <div key={f.code + (f.side ?? "")} className={styles.areaRow}>
          <span>{factorLabel(t, f, names)}</span>
          <span className={`${styles.areaDiff} ${helpsMe(f.value) ? styles.areaGood : styles.areaBad}`}>{signed(f.value)}</span>
        </div>
      ))}
      <p className={styles.verdictTotal}>
        {t("battle.verdict.total", { team: sideName(names, ref), margin: marginText, expected: signed(v.expectedMargin, 1) })}
      </p>
      {dominant && (
        <p className={styles.hint}>{t("battle.verdict.dominant", { factor: factorLabel(t, dominant, names), v: signed(dominant.value) })}</p>
      )}
      {v.people.length > 0 && (
        <>
          <h4 className={styles.subTitle}>{t("battle.verdict.people")}</h4>
          <ul className={`${styles.findings} ${styles.findingsGood}`}>
            {v.people.map((p, i) => (
              <li key={`${p.code}-${i}`}>
                {findingText(
                  t,
                  "verdict",
                  { code: `p.${p.code}`, params: { ...p.params, assist: p.params.assist ? t("battle.verdict.p.assistBy", { assist: String(p.params.assist) }) : "" } },
                  names,
                  p.side,
                )}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

/** "Why did the loser lose": the factors that went to the winner, and the loser's own weak spots. */
export function LossCard({ report, names }: { report: DuelReport; names: ReportNames }) {
  const t = useT();
  const v = report.verdict;
  if (!v.winner) return null;
  const loser: Side = v.winner === "A" ? "B" : "A";
  const against = v.factors.filter((f) => f.value >= DUEL_MODEL.VERDICT_FACTOR_MIN).sort((a, b) => b.value - a.value);
  const weak = report.profiles[loser].weaknesses.slice(0, 2);
  return (
    <section className={styles.card}>
      <h3 className={styles.cardTitle}>{t("battle.verdict.lost.title", { team: sideName(names, loser) })}</h3>
      {against.length === 0 && weak.length === 0 ? (
        <p className={styles.hint}>{t("battle.verdict.lost.none")}</p>
      ) : (
        <ul className={`${styles.findings} ${styles.findingsBad}`}>
          {against.map((f) => (
            <li key={f.code + (f.side ?? "")}>
              {t("battle.verdict.lost.factor", { factor: factorLabel(t, f, names), v: signed(f.value), winner: sideName(names, v.winner as Side) })}
            </li>
          ))}
          {weak.map((f, i) => (
            <li key={`${f.code}-${i}`}>{findingText(t, "finding", f, names, loser)}</li>
          ))}
        </ul>
      )}
    </section>
  );
}
