import uclSquads from "../data/ucl/squads.json";

/**
 * Display names for the club ids stored on players (`Player.club`). The 36 Champions League clubs use the name of
 * their squad; a few other clubs are listed by hand; anything else is the id with its words capitalised.
 */
const UCL_NAMES = new Map<string, string>(
  (uclSquads as { id: string; name: string }[]).map((s) => [s.id.replace(/-ucl$/, ""), s.name]),
);

const OTHER_NAMES: Record<string, string> = {
  "ac-milan": "AC Milan",
  lafc: "LAFC",
  "inter-miami": "Inter Miami",
  "al-nassr": "Al-Nassr",
  "athletic-club": "Athletic Club",
};

export function clubLabel(id: string): string {
  return (
    UCL_NAMES.get(id) ??
    OTHER_NAMES[id] ??
    id
      .split("-")
      .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : w))
      .join(" ")
  );
}
