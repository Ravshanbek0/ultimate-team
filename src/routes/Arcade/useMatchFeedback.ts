import { useCallback, useEffect, useRef, useState } from "react";
import { useT } from "../../i18n";
import { useLiveSound } from "../Battle/report/liveSound";

export interface MatchCaption {
  key: number;
  text: string;
  good: boolean;
}

const CAPTION_MS = 1500;

/** Turns match events into a short caption and a sound cue, from the point of view of `mineSide`. */
export function useMatchFeedback(mineSide: "A" | "B") {
  const t = useT();
  const sound = useLiveSound();
  const [caption, setCaption] = useState<MatchCaption | null>(null);
  const timer = useRef<number | undefined>(undefined);

  const onEvent = useCallback(
    (kind: string, side: "A" | "B") => {
      const mine = side === mineSide;
      if (kind === "goal") {
        sound.cue(mine ? "roar" : "groan");
        setCaption({ key: Date.now(), text: t(mine ? "arcade.event.goal" : "arcade.event.goalOpp"), good: mine });
      } else if (kind === "save") {
        sound.cue("groan");
        setCaption({ key: Date.now(), text: t("arcade.event.save"), good: mine });
      } else if (kind === "contest") {
        sound.cue("whistle");
        setCaption({ key: Date.now(), text: t("arcade.event.contest"), good: mine });
      } else if (kind === "shot") {
        sound.cue("kick");
      } else if (kind === "whistle") {
        sound.cue("whistle");
      }
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setCaption(null), CAPTION_MS);
    },
    [sound, t, mineSide],
  );
  useEffect(() => () => window.clearTimeout(timer.current), []);

  return { caption, onEvent, sound };
}
