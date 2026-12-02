import type { EndpointChoice } from "../vendor/kit/endpoint-source";
import { isRecord } from "../vendor/kit/is-record";
import { clampIntField, oneOf, validateSettings } from "../vendor/kit/settings_schema";
import { sanitizeRequestSettings, type RequestSettings } from "../vendor/kit/sampling-profiles";

export type TabAction = "accept-all" | "accept-word" | "none";
export type RequestPathSetting = "auto" | "chat" | "fim";

export interface GhostlineSettings {
  enabled: boolean;
  tabAction: TabAction;
  requestPath: RequestPathSetting;
  delayMs: number;
  contextChars: number;
  excludePatterns: string;
  choice: EndpointChoice;
  request: RequestSettings;
  /** Eintrag in der Statusleiste (Standard an; UI-STANDARD § 8). */
  showStatusBar: boolean;
}

export const DELAY_MIN = 150, DELAY_MAX = 1000, CONTEXT_MIN = 300, CONTEXT_MAX = 4000;
export const AFTER_CHARS = 200, MAX_TOKENS = 40, ERROR_PAUSE_MS = 10_000, EMPTY_WARN_AFTER = 3;
/** Gesamtfrist je Anfrage. Der FIM-Client kennt weder Leerlauf- noch Erstes-Chunk-Frist; ein
 *  stummer Server würde die Session sonst ewig im Zustand „requesting“ halten. */
export const REQUEST_DEADLINE_MS = 20_000;

export const DEFAULT_SETTINGS: GhostlineSettings = {
  enabled: true,
  tabAction: "accept-all",
  requestPath: "auto",
  delayMs: 300,
  contextChars: 1500,
  excludePatterns: "",
  choice: {},
  request: { overrides: {}, thinking: {}, lastOnLevel: {}, levelPickerInChat: false },
  showStatusBar: true,
};

function sanitizeChoice(raw: unknown): EndpointChoice {
  const r = isRecord(raw) ? raw : {};
  const choice: EndpointChoice = {};
  if (typeof r.endpointId === "string" && r.endpointId) choice.endpointId = r.endpointId;
  if (typeof r.model === "string" && r.model) choice.model = r.model;
  return choice;
}

/** Einzige Stelle, an der gespeicherte Daten zu Settings werden: unbekannte Felder fallen weg
 *  (so kommt nie eine URL oder ein Schlüssel zurück in `data.json`), Zahlen werden geklemmt. */
export function normalizeSettings(raw: unknown): GhostlineSettings {
  return validateSettings(DEFAULT_SETTINGS, raw, {
    tabAction: oneOf(["accept-all", "accept-word", "none"] as const),
    requestPath: oneOf(["auto", "chat", "fim"] as const),
    delayMs: clampIntField(DELAY_MIN, DELAY_MAX),
    contextChars: clampIntField(CONTEXT_MIN, CONTEXT_MAX),
    choice: (v) => sanitizeChoice(v),
    request: (v) => sanitizeRequestSettings(v).settings,
  });
}
