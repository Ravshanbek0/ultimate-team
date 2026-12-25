import { useEffect, useRef, useState, type RefObject } from "react";
import type { Scene3D, RosterEntry } from "./Scene3D";

interface Props {
  roster: RosterEntry[];
  mineSide: "A" | "B";
  mirrored: boolean;
  /** The owner of the render loop reads the scene from here once it exists. */
  sceneRef: RefObject<Scene3D | null>;
  className?: string;
  unsupported: string;
}

function webglAvailable(): boolean {
  try {
    const c = document.createElement("canvas");
    return Boolean(c.getContext("webgl2") || c.getContext("webgl"));
  } catch {
    return false;
  }
}

/**
 * The 3D canvas. It creates and sizes the scene (three.js is loaded on demand, so it is not part of the first page
 * load); whoever runs the match calls `sceneRef.current?.render(...)` each frame and skips frames until it exists.
 */
export function Match3D({ roster, mineSide, mirrored, sceneRef, className, unsupported }: Props) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [supported] = useState(webglAvailable);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !supported) return;
    let cancelled = false;
    let scene: Scene3D | null = null;
    let ro: ResizeObserver | null = null;
    void import("./Scene3D").then(({ Scene3D: Scene }) => {
      if (cancelled) return;
      scene = new Scene(canvas, { roster, mineSide, mirrored });
      const fit = () => scene?.resize(canvas.clientWidth, canvas.clientHeight);
      fit();
      ro = new ResizeObserver(fit);
      ro.observe(canvas);
      sceneRef.current = scene;
    });
    return () => {
      cancelled = true;
      ro?.disconnect();
      sceneRef.current = null;
      scene?.dispose();
    };
    // the roster and view of a match never change while it is on screen
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!supported) return <p role="alert">{unsupported}</p>;
  return <canvas ref={canvasRef} className={className} />;
}
