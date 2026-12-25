// vendored from obsidian-kit@0.168.0, src/pure/ghost-text.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/**
 * ghost-text — Rechenregeln für Geistertext im Editor (Vorschlag hinter dem Cursor). Editor-Teil: `obsidian/ghost-text`.
 * Aus der App `ghostline`.
 */

/** Durchtippen: hat der Nutzer genau am Cursor (`pos`) den Anfang des Vorschlags getippt, kommt der Rest zurück, sonst `null`. */
export function typeThrough(ghost: string, pos: number, from: number, to: number, inserted: string): string | null {
  if (from !== pos || to !== pos || inserted === "" || !ghost.startsWith(inserted)) return null;
  return ghost.slice(inserted.length);
}

/** Länge des nächsten Wortes samt führendem Leerraum (wortweise Übernahme). */
export function nextWordLength(text: string): number {
  const m = /^\s*\S+/.exec(text);
  return m ? m[0].length : text.length;
}

/** Verfügbarkeit von Editor-Befehlen zum Geistertext: nur bei sichtbarem Vorschlag, damit ein Hotkey ohne Vorschlag nicht verschluckt wird; `always` gilt immer. */
export function ghostCommandAvailable(id: string, ghost: { text: string } | null, always: readonly string[]): boolean {
  return always.includes(id) || ghost !== null;
}
