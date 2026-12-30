// vendored from obsidian-kit@0.173.0, src/apps/ghostline/obsidian/settings-tab.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Einstellungen der Vorschläge. Die Seite baut die Kit-Übersicht (`settings-overview`) aus Bereichen: Fachbereiche „Vorschläge“ und „Ausschlüsse“, dann fest Darstellung (Statusleiste) und Verbindung (Endpunkt und
// Modell, Anfrageweg). Neun Zeilen: eine Seite mit Abschnitten, keine Unterseiten. K1: die Ausschlussliste ist die Kit-Zeilenliste (ein Muster je Zeile, Hinweis je ungültiger Zeile); K5: Pause und Kontext sind
// native Zahlenfelder (auch der Kontext nach dem Cursor) mit Grenzen und Vorgabe (außerhalb der Grenzen speichert Obsidian nichts).
import { App, PluginSettingTab, Setting, type SettingDefinitionItem } from "obsidian";
import { getLang, t } from "../../../kit/i18n";
import { clampInt, parseNumeric } from "../../../kit/num";
import { parsePatterns } from "../../../kit/ignore";
import { statusBarSettingDefinition } from "../../../kit-obsidian/status-bar-item";
import { lineListSettingDefinition } from "../../../kit-obsidian/line-list-setting";
import { installSettingsOverviewRefresh, settingsOverviewDefinitions, type SettingsArea } from "../../../kit-obsidian/settings-overview";
import { settingBodyHost } from "../../../kit-obsidian/setting-body-host";
import type { GhostlineController } from "./controller";
import { CONTEXT_AFTER_MAX, CONTEXT_AFTER_MIN, CONTEXT_MAX, CONTEXT_MIN, DEFAULT_SETTINGS, DELAY_MAX, DELAY_MIN, type RequestPathSetting, type TabAction } from "../core/settings";

/** Die Zahlenfelder, die der Tab im Feld hält (Pause vor einem Vorschlag, Kontext vor und nach dem Cursor). */
const NUMBER_KEYS = { delayMs: [DELAY_MIN, DELAY_MAX], contextChars: [CONTEXT_MIN, CONTEXT_MAX], contextAfterChars: [CONTEXT_AFTER_MIN, CONTEXT_AFTER_MAX] } as const;
type NumberKey = keyof typeof NUMBER_KEYS;
const isNumberKey = (key: string): key is NumberKey => key in NUMBER_KEYS;

/** Ein ungültiges Muster der Ausschlussliste (die Zeile wird beim Auswerten ignoriert): der Hinweis unter dem Feld. */
export function excludeProblem(entry: string): string | null {
  return parsePatterns(entry).invalid.length > 0 ? t("set.excludeInvalid") : null;
}

export class GhostlineSettingTab extends PluginSettingTab {
  constructor(app: App, private readonly ctl: GhostlineController) {
    super(app, ctl.plugin);
    installSettingsOverviewRefresh(this, () => this.areas());
  }

  hide(): void { this.ctl.llm.hideSettings(); }

  /** Die Zeilen nach Bereichen: Fachbereiche (eigene Namen), dann Darstellung und Verbindung (feste Namen und Texte aus dem Kit). */
  private areas(): SettingsArea[] {
    return [
      {
        kind: "fach", name: t("set.areaSuggestions"), desc: t("set.areaSuggestionsDesc"),
        items: [
          { name: t("set.enabled"), desc: t("set.enabledDesc"), control: { type: "toggle", key: "enabled" } },
          { name: t("set.tab"), desc: t("set.tabDesc"), render: (s) => { this.renderDropdown<TabAction>(s, ["accept-all", "accept-word", "none"], "set.tab", () => this.ctl.settings.tabAction, (v) => { this.ctl.settings.tabAction = v; }); } },
          { name: t("set.delay"), desc: t("set.delayDesc", String(DELAY_MIN), String(DELAY_MAX)), control: { type: "number", key: "delayMs", min: DELAY_MIN, max: DELAY_MAX, step: 1, defaultValue: DEFAULT_SETTINGS.delayMs } },
          { name: t("set.context"), desc: t("set.contextDesc", String(CONTEXT_MIN), String(CONTEXT_MAX)), control: { type: "number", key: "contextChars", min: CONTEXT_MIN, max: CONTEXT_MAX, step: 1, defaultValue: DEFAULT_SETTINGS.contextChars } },
          { name: t("set.contextAfter"), desc: t("set.contextAfterDesc", String(CONTEXT_AFTER_MIN), String(CONTEXT_AFTER_MAX)), control: { type: "number", key: "contextAfterChars", min: CONTEXT_AFTER_MIN, max: CONTEXT_AFTER_MAX, step: 1, defaultValue: DEFAULT_SETTINGS.contextAfterChars } },
        ],
      },
      {
        kind: "fach", name: t("set.groupExclusions"), desc: t("set.areaExclusionsDesc"),
        items: [
          lineListSettingDefinition({
            name: t("set.exclude"),
            desc: t("set.excludeDesc"),
            value: () => this.ctl.settings.excludePatterns,
            validate: excludeProblem,
            lang: getLang(),
            onChange: async (text) => { this.ctl.settings.excludePatterns = text; await this.ctl.saveSettings(); },
          }),
        ],
      },
      {
        kind: "appearance",
        items: [
          statusBarSettingDefinition({
            value: this.ctl.settings.showStatusBar,
            strings: { lang: getLang() },
            onChange: (v) => { this.ctl.setStatusBarVisible(v); },
          }),
        ],
      },
      {
        kind: "connection",
        items: [
          { name: t("set.endpoint"), render: (s) => { this.ctl.llm.renderSettings(settingBodyHost(s), { lang: getLang() }); } },
          { name: t("set.path"), desc: t("set.pathDesc"), render: (s) => { this.renderDropdown<RequestPathSetting>(s, ["auto", "chat", "fim"], "set.path", () => this.ctl.settings.requestPath, (v) => { this.ctl.settings.requestPath = v; }); } },
        ],
      },
    ];
  }

  getSettingDefinitions(): SettingDefinitionItem[] {
    return settingsOverviewDefinitions({ help: { repo: "ghostline" }, areas: this.areas(), lang: getLang() });
  }

  private renderDropdown<T extends string>(s: Setting, values: readonly T[], keyPrefix: string, get: () => T, set: (v: T) => void): void {
    s.addDropdown((d) => {
      for (const v of values) d.addOption(v, t(`${keyPrefix}.${v}`));
      d.setValue(get());
      d.onChange((v) => { set(v as T); void this.ctl.saveSettings(); });
    });
  }

  getControlValue(key: string): string | number | boolean | undefined {
    if (key === "enabled") return this.ctl.settings.enabled;
    return isNumberKey(key) ? this.ctl.settings[key] : undefined;
  }

  setControlValue(key: string, value: unknown): void {
    if (key === "enabled") { void this.ctl.setEnabled(Boolean(value), true); return; }
    if (!isNumberKey(key)) return;
    // Obsidian speichert außerhalb der Grenzen nichts; der Wert wird trotzdem geklemmt, Unbrauchbares (leer, Text) lässt den alten stehen.
    const [min, max] = NUMBER_KEYS[key];
    const n = parseNumeric(value);
    if (n === null) return;
    this.ctl.settings[key] = clampInt(n, min, max, this.ctl.settings[key]);
    void this.ctl.saveSettings();
  }
}
