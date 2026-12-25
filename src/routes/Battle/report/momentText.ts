import type { DuelMoment } from "../../../engine/duel";

export type Translate = (key: string, params?: Record<string, string | number>) => string;

export function momentIcon(m: DuelMoment): string {
  switch (m.kind) {
    case "goal":
      return "⚽";
    case "save":
      return "🧤";
    case "yellow":
      return "🟨";
    case "red":
      return "🟥";
    case "foul":
      return "🚩";
    case "corner":
      return "🏁";
    case "penalty":
      return "🎯";
  }
}

/** One line describing a timeline moment: a bold part (usually a name) and a plain part. */
export function momentLines(
  m: DuelMoment,
  nameOf: (id: string) => string,
  t: Translate,
): { main: string; sub: string } {
  switch (m.kind) {
    case "goal":
      return {
        main: nameOf(m.scorerId),
        sub: m.penalty
          ? t("battle.report.penaltyGoal")
          : [
              m.how === "corner" || m.how === "header" || m.how === "solo" ? t(`battle.report.how.${m.how}`) : "",
              m.assistId ? t("battle.report.assist", { name: nameOf(m.assistId) }) : t("battle.report.noAssist"),
            ]
              .filter(Boolean)
              .join(" · "),
      };
    case "save":
      return { main: "", sub: t("battle.report.save", { keeper: nameOf(m.keeperId), shooter: nameOf(m.shooterId) }) };
    case "yellow":
      return { main: "", sub: t("battle.report.yellow", { name: nameOf(m.playerId) }) };
    case "red":
      return { main: "", sub: t(`battle.report.red.${m.reason}`, { name: nameOf(m.playerId) }) };
    case "foul":
      return { main: "", sub: t("battle.report.foul", { name: nameOf(m.playerId), victim: nameOf(m.victimId) }) };
    case "corner":
      return { main: "", sub: t("battle.report.corner", { name: nameOf(m.takerId) }) };
    case "penalty":
      return {
        main: "",
        sub: t(m.result === "saved" ? "battle.report.penaltySaved" : "battle.report.penaltyMissed", {
          name: nameOf(m.takerId),
          keeper: nameOf(m.keeperId),
        }),
      };
  }
}
