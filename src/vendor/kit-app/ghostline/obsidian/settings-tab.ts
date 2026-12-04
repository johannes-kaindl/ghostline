// vendored from obsidian-kit@0.122.0, src/apps/ghostline/obsidian/settings-tab.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { App, PluginSettingTab, Setting, type SettingDefinitionItem } from "obsidian";
import { getLang, t } from "../../../kit/i18n";
import { clampInt } from "../../../kit/num";
import { parsePatterns } from "../../../kit/ignore";
import { debounced } from "../../../kit/debounce";
import { realClock } from "../../../kit-obsidian/clock";
import { helpSettingDefinitionFor } from "../../../kit-obsidian/help-setting";
import { statusBarSettingDefinition } from "../../../kit-obsidian/status-bar-item";
import { settingBodyHost } from "../../../kit-obsidian/setting-body-host";
import type { GhostlineController } from "./controller";
import { CONTEXT_MAX, CONTEXT_MIN, DELAY_MAX, DELAY_MIN, type RequestPathSetting, type TabAction } from "../core/settings";

type ItemDef = { name?: string; desc?: string; control?: { type: "toggle" | "number"; key: string; min?: number }; render?: (s: Setting) => void | (() => void) };
type GroupDef = { type: "group"; heading: string; items: ItemDef[] };

/** Beschreibung der Ausschlussliste; nennt die Zeilen, die als Muster ungültig sind. */
export function excludeDescription(patterns: string): string {
  const invalid = parsePatterns(patterns).invalid;
  return invalid.length > 0 ? `${t("set.excludeDesc")} ${t("set.excludeInvalid", invalid.join(", "))}` : t("set.excludeDesc");
}

export class GhostlineSettingTab extends PluginSettingTab {
  /** Ausstehende Muster-Speicherung; `hide()` und das Verwerfen der Zeile führen sie sofort aus. */
  private readonly patternSave = debounced(() => { void this.ctl.saveSettings(); }, 400, realClock);

  constructor(app: App, private readonly ctl: GhostlineController) {
    super(app, ctl.plugin);
  }

  hide(): void { this.patternSave.flush(); this.ctl.llm.hideSettings(); }

  getSettingDefinitions(): SettingDefinitionItem[] {
    const statusRow = statusBarSettingDefinition({
      value: this.ctl.settings.showStatusBar,
      strings: { lang: getLang() },
      onChange: (v) => { this.ctl.setStatusBarVisible(v); },
    }) as ItemDef;
    const groups: GroupDef[] = [
      { type: "group", heading: t("set.groupEndpoint"), items: [{ name: t("set.endpoint"), render: (s) => { this.ctl.llm.renderSettings(settingBodyHost(s), { lang: getLang() }); } }] },
      { type: "group", heading: t("set.groupBehavior"), items: [
        { name: t("set.enabled"), desc: t("set.enabledDesc"), control: { type: "toggle", key: "enabled" } },
        statusRow,
        { name: t("set.tab"), desc: t("set.tabDesc"), render: (s) => { this.renderDropdown<TabAction>(s, ["accept-all", "accept-word", "none"], "set.tab", () => this.ctl.settings.tabAction, (v) => { this.ctl.settings.tabAction = v; }); } },
        { name: t("set.path"), desc: t("set.pathDesc"), render: (s) => { this.renderDropdown<RequestPathSetting>(s, ["auto", "chat", "fim"], "set.path", () => this.ctl.settings.requestPath, (v) => { this.ctl.settings.requestPath = v; }); } },
        { name: t("set.delay"), desc: t("set.delayDesc", String(DELAY_MIN), String(DELAY_MAX)), render: (s) => { this.renderNumber(s, "delayMs", DELAY_MIN, DELAY_MAX); } },
        { name: t("set.context"), desc: t("set.contextDesc", String(CONTEXT_MIN), String(CONTEXT_MAX)), render: (s) => { this.renderNumber(s, "contextChars", CONTEXT_MIN, CONTEXT_MAX); } },
      ] },
      { type: "group", heading: t("set.groupExclusions"), items: [{ name: t("set.exclude"), desc: t("set.excludeDesc"), render: (s) => this.renderExclusions(s) }] },
    ];
    const help = helpSettingDefinitionFor({ repo: "ghostline", lang: getLang() });
    return [help, ...(groups as unknown as SettingDefinitionItem[])];
  }

  private renderDropdown<T extends string>(s: Setting, values: readonly T[], keyPrefix: string, get: () => T, set: (v: T) => void): void {
    s.addDropdown((d) => {
      for (const v of values) d.addOption(v, t(`${keyPrefix}.${v}`));
      d.setValue(get());
      d.onChange((v) => { set(v as T); void this.ctl.saveSettings(); });
    });
  }

  /** Gibt den Abbau der Zeile zurück: verwirft der Host sie, wird eine ausstehende Änderung vorher gespeichert. */
  private renderExclusions(s: Setting): () => void {
    s.setDesc(excludeDescription(this.ctl.settings.excludePatterns));
    s.addTextArea((ta) => {
      ta.setValue(this.ctl.settings.excludePatterns);
      ta.inputEl.rows = 5;
      // Speichern beim Tippen (entprellt) und beim Verlassen; der Tab wird NICHT neu gebaut,
      // sonst ginge ein Klick auf das nächste Feld verloren. Nur die Beschreibung ändert sich.
      ta.inputEl.addEventListener("input", () => {
        this.ctl.settings.excludePatterns = ta.getValue();
        s.setDesc(excludeDescription(ta.getValue()));
        this.patternSave.schedule();
      });
      ta.inputEl.addEventListener("change", () => { this.patternSave.flush(); });
    });
    return () => { this.patternSave.flush(); };
  }

  private renderNumber(s: Setting, key: "delayMs" | "contextChars", min: number, max: number): void {
    s.addText((tx) => {
      tx.setValue(String(this.ctl.settings[key]));
      tx.inputEl.inputMode = "numeric";
      // Übernommen wird beim Bestätigen (change), nicht je Tastendruck; danach zeigt das Feld den geklemmten Wert.
      tx.inputEl.addEventListener("change", () => {
        // Geklemmt wird erst beim Übernehmen; Unbrauchbares (leer, Text) fällt auf den alten Wert.
        const n = clampInt(tx.getValue(), min, max, NaN);
        if (Number.isFinite(n)) { this.ctl.settings[key] = n; void this.ctl.saveSettings(); }
        tx.setValue(String(this.ctl.settings[key]));
      });
    });
  }

  getControlValue(key: string): string | number | boolean | undefined {
    return key === "enabled" ? this.ctl.settings.enabled : undefined;
  }

  setControlValue(key: string, value: unknown): void {
    if (key === "enabled") void this.ctl.setEnabled(Boolean(value));
  }
}
