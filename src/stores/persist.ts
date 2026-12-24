/**
 * Tiny localStorage helpers for saving a game in progress across page reloads. Everything is guarded:
 * with no localStorage (tests, private mode, a full disk) saving silently does nothing and loading
 * returns `null`, so a store simply starts fresh.
 */

export function readSaved(key: string): unknown {
  try {
    const raw = typeof localStorage === "undefined" ? null : localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as unknown) : null;
  } catch {
    return null;
  }
}

export function writeSaved(key: string, value: unknown): void {
  try {
    if (typeof localStorage !== "undefined") localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage full or blocked: the game just won't survive a reload */
  }
}

export function clearSaved(key: string): void {
  try {
    if (typeof localStorage !== "undefined") localStorage.removeItem(key);
  } catch {
    /* ignore */
  }
}

export const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
