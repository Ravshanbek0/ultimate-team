import { useRef, useState } from "react";
import type { Side } from "../../../engine/match";
import type { Pt } from "../../../engine/pitchLayout";
import type { SceneContext, SceneLabelKind } from "../../../engine/liveScenes";
import { Match3D } from "../../../components/Match3D/Match3D";
import type { Scene3D } from "../../../components/Match3D/Scene3D";
import { useT } from "../../../i18n";
import { liveRoster, useLive3D } from "./useLive3D";
import styles from "./LivePitch.module.css";

/** What the pitch shows right now. */
export interface LiveView {
  ball: Pt;
  /** The team that has the ball in open play. */
  possession: Side;
  /** The player who has the ball in open play (null during a scene). */
  carrier: string | null;
  /** Players out of formation during a scene (all of them, not a delta). */
  moves: Record<string, Pt>;
  label: SceneLabelKind | null;
  card: string | null;
  /** The card shown is red. */
  cardRed: boolean;
  /** Players sent off so far: drawn dimmed beside the touchline. */
  sentOff: string[];
  focus: string[];
  /** Milliseconds the pieces take to glide to their new places. */
  moveMs: number;
  /** Camera zoom hint (1 = whole pitch); used when the camera follows the action. */
  zoom: number;
  /** The scorer, while his team celebrates. */
  celebrate: string | null;
  /** The player who set up the goal being shown. */
  assist: string | null;
}

interface Props {
  view: LiveView;
  ctx: SceneContext;
  /** Captions by kind, already translated. */
  labels: Record<SceneLabelKind, string>;
  nameOf: (id: string) => string;
  /** Shirt number of every player, drawn inside his circle. */
  numberOf: Record<string, number>;
  /** Which team the label belongs to (decides its colour). */
  labelSide: Side | null;
  mine: string;
  theirs: string;
  /** "follow" zooms in on the action, "full" always shows the whole pitch. */
  camera: "follow" | "full";
  /** A goal is being shown again. */
  replaying: boolean;
  replayLabel: string;
  /** "Assist: name" for the caption of a goal. */
  assistText: (id: string) => string;
}

const TEXT_BY_LABEL: Partial<Record<SceneLabelKind, string>> = { goal: "goal", penaltyGoal: "goal", save: "save", card: "card", red: "card" };

/** The broadcast pitch: a 3D stadium with the 22 players and the ball, plus a caption for the current event. */
export function LivePitch({ view, ctx, labels, nameOf, numberOf, labelSide, mine, theirs, camera, replaying, replayLabel, assistText }: Props) {
  const t = useT();
  const sceneRef = useRef<Scene3D | null>(null);
  // the 22 players of a match never change while it is on screen: built once, so the animation is not restarted by re-renders
  const [{ ids, roster }] = useState(() => liveRoster(ctx, numberOf, nameOf));
  useLive3D(sceneRef, view, ctx, ids, camera);
  const focusName = view.focus.length > 0 ? nameOf(view.focus[0]) : "";
  const tone = view.label ? (TEXT_BY_LABEL[view.label] ?? "info") : "";
  const labelMine = labelSide === ctx.mySide;
  const isGoal = view.label === "goal" || view.label === "penaltyGoal";

  return (
    <div className={`${styles.wrap} ${replaying ? styles.replaying : ""}`} role="img" aria-label={`${mine} – ${theirs}`}>
      <Match3D className={styles.canvas} roster={roster} mineSide={ctx.mySide} mirrored={false} sceneRef={sceneRef} unsupported={t("arcade.noWebgl")} />
      {replaying && (
        <div className={styles.replayBadge} aria-live="polite">
          <i aria-hidden="true" /> {replayLabel}
        </div>
      )}
      {view.label && (
        <div
          key={`${view.label}-${view.focus.join(",")}`}
          className={`${styles.caption} ${styles[`tone_${tone}`] ?? ""} ${labelMine ? styles.captionMine : styles.captionTheirs}`}
          aria-live="polite"
        >
          <strong>{labels[view.label]}</strong>
          {focusName && <span>{focusName}</span>}
          {isGoal && view.assist && <span>{assistText(view.assist)}</span>}
        </div>
      )}
    </div>
  );
}
