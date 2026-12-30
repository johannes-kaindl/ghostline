// vendored from obsidian-kit@0.173.0, src/apps/ghostline/index.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** Ghostline als App im Kit: Inline-Ghost-Text-Vervollständigung der aktuellen Zeile mit einem lokalen LLM; Tab übernimmt den Vorschlag.
 *  Das Plugin im Repo trägt nur Manifest, `main.ts` (Klasse `extends Plugin`, ruft `mountGhostline`) und `styles.css` (`GHOSTLINE_CSS` und die Kit-Bausteine).
 *  Kein Export über das Haupt-Barrel; vendort wird `src/apps/ghostline/` über `tools/kit-sync` nach `src/vendor/kit-app/ghostline/`. */
import type { Plugin } from "obsidian";
import { initPluginLanguage } from "../../kit-obsidian/plugin-language";
import type { LlmConnection } from "../../kit-obsidian/llm-connection";
import type { GhostlineSettings } from "./core/settings";
import { GhostlineController } from "./obsidian/controller";
import type { Target } from "./obsidian/session";
import { GHOSTLINE_STRINGS, START_OVER } from "./strings";
import { watchExternalSettings } from "../../kit-obsidian/external-settings";

export { GHOSTLINE_STRINGS, GHOSTLINE_STRINGS_EN, GHOSTLINE_STRINGS_DE } from "./strings";
export { GhostlineController } from "./obsidian/controller";

/** Was `mountGhostline` am Plugin-Objekt bereitstellt (die Naht für GUI-Smoke, Aufnahme-Treiber und das Dach-Werkzeug `setPluginSetting`). */
export interface GhostlineSeam {
  settings: GhostlineSettings;
  readonly llm: LlmConnection;
  saveSettings(): Promise<void>;
  setEnabled(enabled: boolean): Promise<void>;
  target(): Promise<Target | null>;
}

/** Registriert Texte, Einstellungen, Statusleiste, Editor-Erweiterung, Befehle und Einstellungs-Tab. Aufrufort: `onload`. */
export async function mountGhostline(plugin: Plugin): Promise<GhostlineController> {
  // Die Sprache vor jedem sichtbaren Text: Obsidian liest Befehlsnamen nur beim Registrieren.
  initPluginLanguage({ strings: GHOSTLINE_STRINGS });
  const ctl = new GhostlineController(plugin);
  // Vor dem ersten loadData: Sync vom anderen Gerät neu einlesen (Kit `external-settings`).
  const external = watchExternalSettings(plugin, () => ctl.settings, (data) => ctl.reloadSettings(data), { startOver: START_OVER });
  await external.start(() => ctl.start());
  Object.defineProperties(plugin, {
    settings: { get: () => ctl.settings, set: (v: GhostlineSettings) => { ctl.settings = v; }, configurable: true },
    llm: { get: () => ctl.llm, configurable: true },
    saveSettings: { value: () => ctl.saveSettings(), configurable: true },
    setEnabled: { value: (v: boolean) => ctl.setEnabled(v), configurable: true },
    target: { value: () => ctl.target(), configurable: true },
  });
  return ctl;
}
