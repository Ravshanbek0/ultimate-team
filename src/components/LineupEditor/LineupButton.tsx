import { useState } from "react";
import { Button } from "../Button/Button";
import type { FormationName } from "../../engine/formations";
import type { XIEntry } from "../../engine/strength";
import { getPlayer } from "../../stores/draftStore";
import { useT } from "../../i18n";
import { LineupEditor } from "./LineupEditor";

interface Props {
  xi: XIEntry[];
  formation: FormationName;
  onApply: (xi: XIEntry[], formation: FormationName) => void;
  /** A short line under the button about what a change does here. */
  note?: string;
}

/** "Change lineup" button that opens the editor sheet. */
export function LineupButton({ xi, formation, onApply, note }: Props) {
  const t = useT();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="secondary" onClick={() => setOpen(true)}>
        {t("lineup.open")}
      </Button>
      {note && <p style={{ margin: 0, fontSize: "0.8rem", color: "var(--color-text-dim)" }}>{note}</p>}
      {open && <LineupEditor xi={xi} formation={formation} getPlayer={getPlayer} onApply={onApply} onClose={() => setOpen(false)} />}
    </>
  );
}
