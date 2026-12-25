import { useMemo, useState } from "react";
import { Pitch } from "../Pitch/Pitch";
import { Button } from "../Button/Button";
import { FORMATIONS, type FormationName } from "../../engine/formations";
import { canSwap, lineupPower, rearrange, swapSlots } from "../../engine/lineup";
import type { XIEntry } from "../../engine/strength";
import type { Player } from "../../engine/types";
import { useT } from "../../i18n";
import styles from "./LineupEditor.module.css";

interface Props {
  xi: XIEntry[];
  formation: FormationName;
  getPlayer: (id: string) => Player | undefined;
  onApply: (xi: XIEntry[], formation: FormationName) => void;
  onClose: () => void;
}

const FORMATION_NAMES = Object.keys(FORMATIONS) as FormationName[];
const sign = (n: number) => (n > 0 ? `+${n.toFixed(1)}` : n.toFixed(1));

/**
 * Re-forms a finished XI: pick another formation (the same eleven are placed where they fit best) and swap two players
 * of the same line by tapping one, then the other. Shows how attack, defence and the average rating change.
 */
export function LineupEditor({ xi, formation, getPlayer, onApply, onClose }: Props) {
  const t = useT();
  const [draft, setDraft] = useState<XIEntry[]>(xi);
  const [draftFormation, setDraftFormation] = useState<FormationName>(formation);
  const [selected, setSelected] = useState<string | null>(null);

  const before = useMemo(() => lineupPower(xi), [xi]);
  const after = useMemo(() => lineupPower(draft), [draft]);
  const slots = FORMATIONS[draftFormation];
  const assignments = useMemo(() => Object.fromEntries(draft.map((e) => [e.slot.id, e.player.id])), [draft]);
  const changed = draftFormation !== formation || draft.some((e) => xi.find((x) => x.slot.id === e.slot.id)?.player.id !== e.player.id);

  const chooseFormation = (name: FormationName) => {
    if (name === draftFormation) return;
    setDraft(rearrange(draft.map((e) => e.player), name));
    setDraftFormation(name);
    setSelected(null);
  };

  const tapSlot = (slotId: string) => {
    if (!selected || selected === slotId) {
      setSelected(selected === slotId ? null : slotId);
      return;
    }
    if (canSwap(draft, selected, slotId)) {
      setDraft(swapSlots(draft, selected, slotId));
      setSelected(null);
    } else {
      setSelected(slotId);
    }
  };

  const reset = () => {
    setDraft(xi);
    setDraftFormation(formation);
    setSelected(null);
  };

  const rows: { key: string; label: string; value: number; delta: number }[] = [
    { key: "attack", label: t("lineup.attack"), value: after.attack, delta: after.attack - before.attack },
    { key: "defense", label: t("lineup.defense"), value: after.defense, delta: after.defense - before.defense },
    { key: "rating", label: t("lineup.rating"), value: after.rating, delta: after.rating - before.rating },
  ];

  return (
    <div className={styles.backdrop} onClick={onClose}>
      <div className={styles.sheet} role="dialog" aria-modal="true" aria-label={t("lineup.title")} onClick={(e) => e.stopPropagation()}>
        <div className={styles.head}>
          <h2 className={styles.title}>{t("lineup.title")}</h2>
          <button type="button" className={styles.close} onClick={onClose} aria-label={t("battle.close")}>
            ×
          </button>
        </div>

        <div className={styles.body}>
          <div className={styles.formations} role="group" aria-label={t("lineup.formation")}>
            {FORMATION_NAMES.map((name) => (
              <button
                key={name}
                type="button"
                aria-pressed={draftFormation === name}
                className={`${styles.chip} ${draftFormation === name ? styles.chipActive : ""}`}
                onClick={() => chooseFormation(name)}
              >
                {name}
              </button>
            ))}
          </div>

          <p className={styles.hint}>{selected ? t("lineup.hintSelected") : t("lineup.hint")}</p>

          <div className={styles.pitchWrap}>
            <Pitch
              formation={draftFormation}
              slots={slots}
              assignments={assignments}
              getPlayer={getPlayer}
              selectedSlotId={selected}
              onSlotClick={tapSlot}
            />
          </div>

          <ul className={styles.stats}>
            {rows.map((row) => (
              <li key={row.key} className={styles.stat}>
                <span>{row.label}</span>
                <strong>{row.value.toFixed(1)}</strong>
                <em className={row.delta > 0.05 ? styles.up : row.delta < -0.05 ? styles.down : styles.flat}>
                  {Math.abs(row.delta) < 0.05 ? "±0" : sign(row.delta)}
                </em>
              </li>
            ))}
            <li className={styles.stat}>
              <span>{t("lineup.outOfPosition")}</span>
              <strong>{after.outOfPosition}</strong>
              <em className={after.outOfPosition > before.outOfPosition ? styles.down : after.outOfPosition < before.outOfPosition ? styles.up : styles.flat}>
                {after.outOfPosition === before.outOfPosition ? "±0" : `${after.outOfPosition - before.outOfPosition > 0 ? "+" : ""}${after.outOfPosition - before.outOfPosition}`}
              </em>
            </li>
          </ul>
        </div>

        <div className={styles.actions}>
          <Button variant="ghost" onClick={reset} disabled={!changed}>
            {t("lineup.reset")}
          </Button>
          <Button
            variant="primary"
            disabled={!changed}
            onClick={() => {
              onApply(draft, draftFormation);
              onClose();
            }}
          >
            {t("lineup.apply")}
          </Button>
        </div>
      </div>
    </div>
  );
}
