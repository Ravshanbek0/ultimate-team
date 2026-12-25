import { useCallback, useMemo, useState } from "react";
import { useT } from "../../../i18n";
import type { DuelReport } from "../../../engine/duel";
import type { Side } from "../../../engine/match";
import type { XIEntry } from "../../../engine/strength";
import type { Player } from "../../../engine/types";
import { layoutMatch } from "../../../engine/pitchLayout";
import { assignShirtNumbers } from "../../../engine/shirtNumbers";
import type { SceneContext, SceneLabelKind } from "../../../engine/liveScenes";
import { playSeed, simulatePlay } from "../../../engine/playSim";
import { LiveControls } from "./LiveControls";
import { LivePitch } from "./LivePitch";
import { useLiveSound } from "./liveSound";
import { KIT } from "./liveKit";
import { momentIcon, momentLines } from "./momentText";
import { mineTheirs, type ReportNames } from "./reportText";
import { useLiveBroadcast } from "./useLiveBroadcast";
import styles from "./LiveMatch.module.css";

interface Props {
  report: DuelReport;
  names: ReportNames;
  getPlayer: (id: string) => Player | undefined;
  onDone: () => void;
  /** Both starting XIs, used to place the players on the pitch. */
  xi: Record<Side, XIEntry[]>;
  /** Extra-time goals (minutes 91-120); when given, the broadcast runs to 120' instead of 90'. */
  extraTime?: DuelReport["moments"] | null;
  /** A fixed playback pace (duration multiplier) with no speed buttons; used by 1v1 so both players see the same pace. */
  fixedScale?: number;
}

const FEED_LENGTH = 4;

function buildContext(xi: Record<Side, XIEntry[]>, mySide: Side): SceneContext {
  const teamOf: Record<string, Side> = {};
  for (const side of ["A", "B"] as Side[]) for (const e of xi[side]) teamOf[e.player.id] = side;
  const keeper = (list: XIEntry[]) => list.find((e) => e.slot.position === "GK")?.player.id ?? null;
  return { home: layoutMatch(xi, mySide), teamOf, keeperOf: { A: keeper(xi.A), B: keeper(xi.B) }, mySide };
}

/** Plays the match as a live 2D broadcast: the clock runs, the pitch shows the action, the feed lists what happened. */
export function LiveMatch({ report, names, getPlayer, onDone, xi, extraTime, fixedScale }: Props) {
  const t = useT();
  const ctx = useMemo(() => buildContext(xi, names.mySide), [xi, names.mySide]);
  const numberOf = useMemo(
    () => ({ ...assignShirtNumbers(xi.A.map((e) => e.player)), ...assignShirtNumbers(xi.B.map((e) => e.player)) }),
    [xi],
  );
  const moments = useMemo(() => [...report.moments, ...(extraTime ?? [])], [report, extraTime]);
  const endMinute = extraTime ? 120 : 90;
  // The whole play is computed up front from the report (the same on every device), then only replayed.
  const timeline = useMemo(
    () => simulatePlay({ seed: playSeed(xi, moments), xi, moments, stats: report.stats, duels: report.duels, viewSide: names.mySide, endMinute }),
    [xi, moments, report.stats, report.duels, names.mySide, endMinute],
  );
  const sound = useLiveSound();
  const [camera, setCamera] = useState<"follow" | "full">("follow");
  const toggleCamera = useCallback(() => setCamera((c) => (c === "follow" ? "full" : "follow")), []);
  const live = useLiveBroadcast(timeline, names.mySide, onDone, sound.cue, fixedScale);

  const shown = moments.slice(0, live.revealed);
  const lastGoal = [...shown].reverse().find((m) => m.kind === "goal");
  const [scoreMine, scoreTheirs] =
    lastGoal && lastGoal.kind === "goal" ? mineTheirs(names, lastGoal.scoreA, lastGoal.scoreB) : [0, 0];
  const nameOf = (id: string) => getPlayer(id)?.name ?? id;

  const labels: Record<SceneLabelKind, string> = {
    goal: t("battle.live.goal"),
    penaltyGoal: t("battle.live.penaltyGoal"),
    save: t("battle.live.save"),
    card: t("battle.live.card"),
    red: t("battle.live.red"),
    foul: t("battle.live.foul"),
    corner: t("battle.live.corner"),
    penalty: t("battle.live.penalty"),
    miss: t("battle.live.miss"),
    wide: t("battle.live.wide"),
    offside: t("battle.live.offside"),
    duel: t("battle.live.duel"),
    halfTime: t("battle.live.halfTime"),
    fullTime: t("battle.live.fullTime"),
  };

  return (
    <section className={styles.live} aria-label={t("battle.live.title")}>
      <div className={styles.board}>
        <span className={styles.team}>
          <i className={styles.dot} style={{ background: KIT.mine.shirt }} />
          {names.mine}
        </span>
        <span className={styles.score} aria-live="polite">
          <span key={`${scoreMine}-${scoreTheirs}`} className={styles.scoreNum}>
            {scoreMine} - {scoreTheirs}
          </span>
        </span>
        <span className={`${styles.team} ${styles.teamRight}`}>
          {names.opponent}
          <i className={styles.dot} style={{ background: KIT.theirs.shirt }} />
        </span>
      </div>

      <LivePitch
        view={live.view}
        ctx={ctx}
        labels={labels}
        nameOf={nameOf}
        numberOf={numberOf}
        labelSide={live.labelSide}
        mine={names.mine}
        theirs={names.opponent}
        camera={camera}
        replaying={live.replaying}
        replayLabel={t("battle.live.replay")}
        assistText={(id) => t("battle.report.assist", { name: nameOf(id) })}
      />

      <p className={styles.commentary} aria-live="polite" aria-label={t("battle.live.commentary")}>
        {live.commentary && t(`battle.live.c.${live.commentary.code}`, { a: nameOf(live.commentary.a ?? ""), b: nameOf(live.commentary.b ?? "") })}
      </p>

      <div className={styles.possession}>
        <span>{live.possessionMine}%</span>
        <div className={styles.possessionBar} role="img" aria-label={t("battle.live.possession")}>
          <span style={{ width: `${live.possessionMine}%` }} />
        </div>
        <span>{100 - live.possessionMine}%</span>
      </div>

      <div className={styles.clock}>
        <span className={styles.clockText}>{live.finished ? t("battle.live.fullTime") : `${live.minute}'`}</span>
        <div className={styles.track} aria-hidden="true">
          <span className={styles.fill} style={{ width: `${(Math.min(live.minute, endMinute) / endMinute) * 100}%` }} />
        </div>
      </div>

      <ol className={styles.feed}>
        {shown
          .slice(-FEED_LENGTH)
          .reverse()
          .map((m, i) => {
            const mine = m.side === names.mySide;
            const { main, sub } = momentLines(m, nameOf, t);
            return (
              <li
                key={`${m.kind}-${m.minute}-${shown.length - i}`}
                className={`${styles.item} ${mine ? styles.mine : styles.theirs} ${m.kind === "goal" ? styles.goal : ""}`}
              >
                <span className={styles.itemMinute}>{m.minute}'</span>
                <span aria-hidden="true">{momentIcon(m)}</span>
                <span className={styles.itemText}>
                  {main && <strong>{main} </strong>}
                  {sub}
                </span>
              </li>
            );
          })}
      </ol>

      <LiveControls
        speed={live.speed}
        onSpeed={live.setSpeed}
        fixedSpeed={fixedScale !== undefined}
        camera={camera}
        onCamera={toggleCamera}
        sound={sound.enabled}
        onSound={sound.toggle}
        onSkip={onDone}
      />
    </section>
  );
}
