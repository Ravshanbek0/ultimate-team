import { useEffect, useMemo, useRef } from "react";
import type { ArcadeInput } from "../../engine/arcade";

/** Which one-press action a button or key triggers. */
export type ArcadeButton = "pass" | "shoot" | "switchPlayer";

export interface ArcadeInputHandle {
  /** Joystick position, each -1..1 (the on-screen stick calls this). */
  setStick: (dx: number, dy: number) => void;
  /** An on-screen button was pressed. */
  press: (button: ArcadeButton) => void;
  /** The movement to use this frame (keyboard wins over the stick when a key is held). */
  held: () => { dx: number; dy: number };
  /** The buttons pressed since the last call; each press is delivered once. */
  takePresses: () => Pick<ArcadeInput, "pass" | "shoot" | "switchPlayer">;
}

const KEY_DIRS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
  a: [-1, 0],
  d: [1, 0],
  w: [0, -1],
  s: [0, 1],
};
const KEY_BUTTONS: Record<string, ArcadeButton> = {
  " ": "pass",
  j: "pass",
  k: "shoot",
  Enter: "shoot",
  l: "switchPlayer",
  Shift: "switchPlayer",
};

/** Collects the joystick, the on-screen buttons and the keyboard into one input the game loop can read. */
export function useArcadeInput(): ArcadeInputHandle {
  const stick = useRef({ dx: 0, dy: 0 });
  const keys = useRef(new Set<string>());
  const presses = useRef({ pass: false, shoot: false, switchPlayer: false });

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      if (key in KEY_DIRS) {
        keys.current.add(key);
        e.preventDefault();
      } else if (key in KEY_BUTTONS) {
        if (!e.repeat) presses.current[KEY_BUTTONS[key]] = true;
        e.preventDefault();
      }
    };
    const up = (e: KeyboardEvent) => keys.current.delete(e.key.length === 1 ? e.key.toLowerCase() : e.key);
    const blur = () => keys.current.clear();
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", blur);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", blur);
    };
  }, []);

  return useMemo<ArcadeInputHandle>(
    () => ({
      setStick: (dx, dy) => {
        stick.current = { dx, dy };
      },
      press: (button) => {
        presses.current[button] = true;
      },
      held: () => {
        let dx = 0;
        let dy = 0;
        for (const k of keys.current) {
          dx += KEY_DIRS[k][0];
          dy += KEY_DIRS[k][1];
        }
        if (dx !== 0 || dy !== 0) {
          const len = Math.hypot(dx, dy);
          return { dx: dx / len, dy: dy / len };
        }
        return stick.current;
      },
      takePresses: () => {
        const p = presses.current;
        presses.current = { pass: false, shoot: false, switchPlayer: false };
        return p;
      },
    }),
    [],
  );
}
