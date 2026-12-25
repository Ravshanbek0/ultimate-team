import type { Side } from "../../../engine/match";
import { PITCH_H, PITCH_W, type Pt } from "../../../engine/pitchLayout";
import { displayPosition, type SceneContext, type SceneLabelKind } from "../../../engine/liveScenes";
import { surname } from "../../Results/resultsUtils";
import { KIT } from "./liveKit";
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

/** Visible window of the SVG, in pitch units. */
const VIEW_X = -2;
const VIEW_Y = -2;
const VIEW_W = PITCH_W + 4;
const VIEW_H = PITCH_H + 4;

/** Camera transform: zooms in by `k` keeping the point (fx, fy) in the middle and never shows beyond the pitch frame. */
function cameraTransform(k: number, fx: number, fy: number): string {
  const w = VIEW_W / k;
  const h = VIEW_H / k;
  const left = Math.min(VIEW_X + VIEW_W - w, Math.max(VIEW_X, fx - w / 2));
  const top = Math.min(VIEW_Y + VIEW_H - h, Math.max(VIEW_Y, fy - h / 2));
  return `translate(${VIEW_X}px, ${VIEW_Y}px) scale(${k}) translate(${-left}px, ${-top}px)`;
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

/** Top-down pitch: round players in team colours, the ball, goal frames, and a caption for the current event. */
export function LivePitch({ view, ctx, labels, nameOf, numberOf, labelSide, mine, theirs, camera, replaying, replayLabel, assistText }: Props) {
  const ids = Object.keys(ctx.home).sort();
  const focusName = view.focus.length > 0 ? nameOf(view.focus[0]) : "";
  const named = new Set<string>([...view.focus.slice(0, 2), ...(view.carrier ? [view.carrier] : [])]);
  const tone = view.label ? (TEXT_BY_LABEL[view.label] ?? "info") : "";
  const labelMine = labelSide === ctx.mySide;
  const zoom = camera === "full" ? 1 : view.zoom;
  const isGoal = view.label === "goal" || view.label === "penaltyGoal";

  return (
    <div className={`${styles.wrap} ${replaying ? styles.replaying : ""}`}>
      <svg
        className={styles.pitch}
        viewBox={`${VIEW_X} ${VIEW_Y} ${VIEW_W} ${VIEW_H}`}
        role="img"
        aria-label={`${mine} – ${theirs}`}
        style={{ ["--move-ms" as string]: `${view.moveMs}ms` }}
      >
        <g className={styles.camera} style={{ transform: cameraTransform(zoom, view.ball.x, view.ball.y) }}>
        <PitchMarkings />
        {ids.map((id) => {
          const side = ctx.teamOf[id];
          const isMine = side === ctx.mySide;
          const isKeeper = ctx.keeperOf[side] === id;
          const kit = isMine ? KIT.mine : KIT.theirs;
          const p = view.moves[id] ?? displayPosition(id, view.ball, view.possession, ctx, view.carrier);
          const focused = view.focus.includes(id);
          const hasBall = view.carrier === id;
          const fill = isKeeper ? kit.keeper : kit.shirt;
          return (
            <g key={id} className={`${styles.piece} ${view.sentOff.includes(id) ? styles.sentOff : ""}`} style={{ transform: `translate(${p.x}px, ${p.y}px)` }}>
              {view.celebrate === id && <circle r={4.6} className={styles.celebrateRing} />}
              {focused && <circle r={3.7} className={styles.focusRing} />}
              {hasBall && <circle r={3.5} className={styles.ballRing} />}
              <circle r={2.7} fill={fill} className={styles.player} />
              <text className={`${styles.number} ${isKeeper ? styles.numberDark : ""}`} aria-hidden="true">
                {numberOf[id]}
              </text>
              {named.has(id) && (
                <text
                  y={-4.5}
                  x={p.x < 9 ? -2.6 : p.x > PITCH_W - 9 ? 2.6 : 0}
                  textAnchor={p.x < 9 ? "start" : p.x > PITCH_W - 9 ? "end" : "middle"}
                  className={styles.tag}
                  aria-hidden="true"
                >
                  {surname(nameOf(id))}
                </text>
              )}
              {view.card === id && <rect x={-0.9} y={-8.4} width={1.8} height={2.5} rx={0.3} className={`${styles.card} ${view.cardRed ? styles.cardRed : ""}`} />}
            </g>
          );
        })}
        <g className={`${styles.piece} ${styles.ball}`} style={{ transform: `translate(${view.ball.x}px, ${view.ball.y}px)` }}>
          <circle r={1.15} className={styles.ballDot} />
        </g>
        </g>
      </svg>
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

function PitchMarkings() {
  const lineProps = { fill: "none", className: styles.line } as const;
  return (
    <g>
      <rect x={0} y={0} width={PITCH_W} height={PITCH_H} className={styles.grass} />
      {[0, 2, 4, 6, 8].map((i) => (
        <rect key={i} x={i * 12.5} y={0} width={12.5} height={PITCH_H} className={styles.stripe} />
      ))}
      <rect x={0} y={0} width={PITCH_W} height={PITCH_H} {...lineProps} />
      <line x1={PITCH_W / 2} y1={0} x2={PITCH_W / 2} y2={PITCH_H} {...lineProps} />
      <circle cx={PITCH_W / 2} cy={PITCH_H / 2} r={7} {...lineProps} />
      <circle cx={PITCH_W / 2} cy={PITCH_H / 2} r={0.6} className={styles.spot} />
      {[0, 1].map((end) => {
        const dir = end === 0 ? 1 : -1;
        const gx = end === 0 ? 0 : PITCH_W;
        return (
          <g key={end}>
            <rect x={end === 0 ? 0 : PITCH_W - 16} y={14} width={16} height={36} {...lineProps} />
            <rect x={end === 0 ? 0 : PITCH_W - 5.5} y={24} width={5.5} height={16} {...lineProps} />
            <circle cx={gx + dir * 11} cy={PITCH_H / 2} r={0.6} className={styles.spot} />
            <rect x={end === 0 ? -2 : PITCH_W} y={28} width={2} height={8} className={styles.goal} />
          </g>
        );
      })}
    </g>
  );
}
