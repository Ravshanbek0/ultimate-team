import { useRef, useState, type PointerEvent } from "react";
import { useT } from "../../i18n";
import styles from "./ArcadeMatch.module.css";

interface Props {
  onMove: (dx: number, dy: number) => void;
}

/** Radius (px) the thumb can travel from the centre; full tilt at this distance. */
const RADIUS = 46;

/** An on-screen stick: drag inside the circle, the thumb follows the finger, release to stop. */
export function Joystick({ onMove }: Props) {
  const t = useT();
  const base = useRef<HTMLDivElement | null>(null);
  const active = useRef<number | null>(null);
  const [thumb, setThumb] = useState({ x: 0, y: 0 });

  const update = (e: PointerEvent<HTMLDivElement>) => {
    const rect = base.current?.getBoundingClientRect();
    if (!rect) return;
    let x = e.clientX - (rect.left + rect.width / 2);
    let y = e.clientY - (rect.top + rect.height / 2);
    const len = Math.hypot(x, y);
    if (len > RADIUS) {
      x = (x / len) * RADIUS;
      y = (y / len) * RADIUS;
    }
    setThumb({ x, y });
    onMove(x / RADIUS, y / RADIUS);
  };
  const release = () => {
    active.current = null;
    setThumb({ x: 0, y: 0 });
    onMove(0, 0);
  };

  return (
    <div
      ref={base}
      className={styles.stick}
      role="application"
      aria-label={t("arcade.stick")}
      onPointerDown={(e) => {
        if (active.current !== null) return;
        active.current = e.pointerId;
        e.currentTarget.setPointerCapture(e.pointerId);
        update(e);
      }}
      onPointerMove={(e) => {
        if (active.current === e.pointerId) update(e);
      }}
      onPointerUp={(e) => {
        if (active.current === e.pointerId) release();
      }}
      onPointerCancel={release}
    >
      <div className={styles.stickThumb} style={{ transform: `translate(${thumb.x}px, ${thumb.y}px)` }} />
    </div>
  );
}
