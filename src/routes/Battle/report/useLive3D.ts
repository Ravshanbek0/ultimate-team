import { useEffect, useMemo, useRef, type RefObject } from "react";
import type { RenderBody, RenderFrame } from "../../../engine/arcadeSnapshot";
import { displayPosition, type SceneContext } from "../../../engine/liveScenes";
import { PITCH_W, type Pt } from "../../../engine/pitchLayout";
import type { Scene3D, RosterEntry } from "../../../components/Match3D/Scene3D";
import { surname } from "../../Results/resultsUtils";
import type { LiveView } from "./LivePitch";

/** Where a sent-off player stands: beside the touchline, outside the pitch. */
const OFF_Y = -3.5;
const ease = (p: number) => (p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2);

interface Track {
  from: Pt;
  to: Pt;
  cur: Pt;
  fx: number;
  fy: number;
  v: number;
}

/** The players in a fixed order (the roster of the 3D scene): team A first, then team B, each by id. */
export function liveRoster(ctx: SceneContext, numberOf: Record<string, number>, nameOf: (id: string) => string): { ids: string[]; roster: RosterEntry[] } {
  const ids = Object.keys(ctx.home).sort((a, b) => (ctx.teamOf[a] === ctx.teamOf[b] ? a.localeCompare(b) : ctx.teamOf[a] === "A" ? -1 : 1));
  return {
    ids,
    roster: ids.map((id) => ({
      side: ctx.teamOf[id],
      number: numberOf[id] ?? 0,
      keeper: ctx.keeperOf[ctx.teamOf[id]] === id,
      name: surname(nameOf(id)),
    })),
  };
}

/**
 * Drives the 3D scene from the broadcast's discrete views: every time the view changes the players glide from where
 * they are to the new places over `moveMs`; facing and running speed come from that motion; the ball arcs a little on
 * long passes.
 */
export function useLive3D(sceneRef: RefObject<Scene3D | null>, view: LiveView, ctx: SceneContext, ids: string[], camera: "follow" | "full"): void {
  const tracks = useRef<Track[]>([]);
  const ball = useRef({ from: { x: 52, y: 32 }, to: { x: 52, y: 32 }, cur: { x: 52, y: 32 }, h: 0, t0: 0, ms: 1 });
  const move = useRef({ t0: 0, ms: 1 });
  const latest = useRef({ view, camera });
  useEffect(() => {
    latest.current.camera = camera;
  }, [camera]);
  const index = useMemo(() => new Map(ids.map((id, i) => [id, i])), [ids]);

  useEffect(() => {
    latest.current.view = view;
    const now = performance.now();
    if (tracks.current.length === 0) {
      tracks.current = ids.map((id) => {
        const p = view.moves[id] ?? displayPosition(id, view.ball, view.possession, ctx, view.carrier);
        return { from: { ...p }, to: { ...p }, cur: { ...p }, fx: ctx.teamOf[id] === "A" ? 1 : -1, fy: 0, v: 0 };
      });
    }
    ids.forEach((id, i) => {
      const t = tracks.current[i];
      const target = view.sentOff.includes(id) ? { x: t.cur.x, y: OFF_Y } : (view.moves[id] ?? displayPosition(id, view.ball, view.possession, ctx, view.carrier));
      t.from = { ...t.cur };
      t.to = { x: Math.max(0, Math.min(PITCH_W, target.x)), y: target.y };
    });
    move.current = { t0: now, ms: Math.max(120, view.moveMs) };
    const b = ball.current;
    b.from = { ...b.cur };
    b.to = { ...view.ball };
    b.t0 = now;
    b.ms = Math.max(120, view.moveMs);
  }, [view, ctx, ids]);

  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    const frame = (now: number) => {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      const scene = sceneRef.current;
      if (scene && tracks.current.length) {
        const { view: v, camera: cam } = latest.current;
        const p = ease(Math.min(1, (now - move.current.t0) / move.current.ms));
        const bodies: RenderBody[] = tracks.current.map((t) => {
          const x = t.from.x + (t.to.x - t.from.x) * p;
          const y = t.from.y + (t.to.y - t.from.y) * p;
          const dx = x - t.cur.x;
          const dy = y - t.cur.y;
          const speed = dt > 0 ? Math.hypot(dx, dy) / dt : 0;
          t.v += (speed - t.v) * Math.min(1, dt * 8);
          if (speed > 0.6) {
            t.fx = dx / (speed * dt);
            t.fy = dy / (speed * dt);
          }
          t.cur = { x, y };
          return { x, y, fx: t.fx, fy: t.fy, v: t.v };
        });
        const b = ball.current;
        const bp = ease(Math.min(1, (now - b.t0) / b.ms));
        b.cur = { x: b.from.x + (b.to.x - b.from.x) * bp, y: b.from.y + (b.to.y - b.from.y) * bp };
        const dist = Math.hypot(b.to.x - b.from.x, b.to.y - b.from.y);
        b.h = dist > 14 && !v.carrier ? Math.sin(Math.PI * bp) * Math.min(4, dist / 9) : 0;
        const carrier = v.carrier ? (index.get(v.carrier) ?? -1) : -1;
        const star = v.celebrate ?? v.focus[0] ?? null;
        const focus = star ? (index.get(star) ?? -1) : -1;
        const frameData: RenderFrame = {
          bodies,
          ball: { x: b.cur.x, y: b.cur.y, h: b.h, owner: carrier },
          controlled: [focus >= 0 ? focus : carrier, -1],
          contest: null,
        };
        scene.mode = cam === "full" ? "wide" : "follow";
        scene.render(frameData, dt);
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [sceneRef, index]);
}
