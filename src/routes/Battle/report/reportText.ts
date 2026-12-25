import type { DuelFinding, DuelReport } from "../../../engine/duel";
import type { Side } from "../../../engine/match";

type Translate = (key: string, vars?: Record<string, string | number>) => string;

export interface ReportNames {
  mine: string;
  opponent: string;
  mySide: Side;
}

export const sideName = (names: ReportNames, side: Side): string => (side === names.mySide ? names.mine : names.opponent);

/** Turns a finding or reason (a code plus values) into a localized sentence. */
export function findingText(
  t: Translate,
  kind: "finding" | "reason" | "verdict",
  finding: DuelFinding,
  names: ReportNames,
  side: Side | null,
): string {
  const vars: Record<string, string | number> = { ...finding.params };
  if (side) vars.team = sideName(names, side);
  if (typeof finding.params.line === "string") vars.lineName = t(`battle.report.line.${finding.params.line}`);
  if (typeof finding.params.area === "string") vars.areaName = t(`battle.report.area.${finding.params.area}`);
  return t(kind === "verdict" ? `battle.verdict.${finding.code}` : `battle.report.${kind}.${finding.code}`, vars);
}

/** A value seen from my side: [mine, theirs]. */
export function mineTheirs<T>(names: ReportNames, a: T, b: T): [T, T] {
  return names.mySide === "A" ? [a, b] : [b, a];
}

export function reportScore(report: DuelReport, names: ReportNames): [number, number] {
  return mineTheirs(names, report.goalsA, report.goalsB);
}
