import { t } from "../vendor/kit/i18n";
import { parsePatterns } from "../vendor/kit/ignore";

/** Zahl aus einem Eingabefeld: geklemmt wird erst beim Übernehmen, nie beim Tippen.
 *  Unbrauchbares (leer, Text) ergibt null — dann bleibt der alte Wert. */
export function parseBounded(raw: string, min: number, max: number): number | null {
  const n = Number.parseInt(raw.trim(), 10);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : null;
}

/** Beschreibung der Ausschlussliste; nennt die Zeilen, die als Muster ungültig sind. */
export function excludeDescription(patterns: string): string {
  const invalid = parsePatterns(patterns).invalid;
  return invalid.length > 0 ? `${t("set.excludeDesc")} ${t("set.excludeInvalid", invalid.join(", "))}` : t("set.excludeDesc");
}
