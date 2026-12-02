import { App, PluginSettingTab, Setting, type SettingDefinitionItem } from "obsidian";
import type GhostlinePlugin from "../main";
import { getLang, t } from "../vendor/kit/i18n";
import { excludeDescription, parseBounded } from "../core/settings-input";
import { debounced } from "../vendor/kit/debounce";
import { realClock } from "../vendor/kit-obsidian/clock";
import { githubHelpUrls, helpSettingDefinition } from "../vendor/kit-obsidian/help-setting";
import { statusBarSettingDefinition } from "../vendor/kit-obsidian/status-bar-item";
import { settingBodyHost } from "../vendor/kit-obsidian/setting-body-host";
import type { LlmConnection } from "../vendor/kit-obsidian/llm-connection";
import { CONTEXT_MAX, CONTEXT_MIN, DELAY_MAX, DELAY_MIN, type RequestPathSetting, type TabAction } from "../core/settings";

type ItemDef = { name?: string; desc?: string; control?: { type: "toggle" | "number"; key: string; min?: number }; render?: (s: Setting) => void | (() => void) };
type GroupDef = { type: "group"; heading: string; items: ItemDef[] };

export class GhostlineSettingTab extends PluginSettingTab {
  /** Ausstehende Muster-Speicherung; `hide()` und das Verwerfen der Zeile führen sie sofort aus. */
  private readonly patternSave = debounced(() => { void this.plugin.saveSettings(); }, 400, realClock);

  constructor(app: App, private readonly plugin: GhostlinePlugin, private readonly llm: LlmConnection) {
    super(app, plugin);
  }

  hide(): void { this.patternSave.flush(); this.llm.hideSettings(); }

  getSettingDefinitions(): SettingDefinitionItem[] {
    const statusRow = statusBarSettingDefinition({
      value: this.plugin.settings.showStatusBar,
      strings: { lang: getLang() },
      onChange: (v) => { this.plugin.setStatusBarVisible(v); },
    }) as ItemDef;
    const groups: GroupDef[] = [
      { type: "group", heading: t("set.groupEndpoint"), items: [{ name: t("set.endpoint"), render: (s) => { this.llm.renderSettings(settingBodyHost(s), { lang: getLang() }); } }] },
      { type: "group", heading: t("set.groupBehavior"), items: [
        { name: t("set.enabled"), desc: t("set.enabledDesc"), control: { type: "toggle", key: "enabled" } },
        statusRow,
        { name: t("set.tab"), desc: t("set.tabDesc"), render: (s) => { this.renderDropdown<TabAction>(s, ["accept-all", "accept-word", "none"], "set.tab", () => this.plugin.settings.tabAction, (v) => { this.plugin.settings.tabAction = v; }); } },
        { name: t("set.path"), desc: t("set.pathDesc"), render: (s) => { this.renderDropdown<RequestPathSetting>(s, ["auto", "chat", "fim"], "set.path", () => this.plugin.settings.requestPath, (v) => { this.plugin.settings.requestPath = v; }); } },
        { name: t("set.delay"), desc: t("set.delayDesc", String(DELAY_MIN), String(DELAY_MAX)), render: (s) => { this.renderNumber(s, "delayMs", DELAY_MIN, DELAY_MAX); } },
        { name: t("set.context"), desc: t("set.contextDesc", String(CONTEXT_MIN), String(CONTEXT_MAX)), render: (s) => { this.renderNumber(s, "contextChars", CONTEXT_MIN, CONTEXT_MAX); } },
      ] },
      { type: "group", heading: t("set.groupExclusions"), items: [{ name: t("set.exclude"), desc: t("set.excludeDesc"), render: (s) => this.renderExclusions(s) }] },
    ];
    const help = helpSettingDefinition({
      ...githubHelpUrls("ghostline"),
      texts: { name: t("set.help.name"), desc: t("set.help.desc"), openDocs: t("set.help.openDocs"), reportIssue: t("set.help.reportIssue") },
    });
    return [help, ...(groups as unknown as SettingDefinitionItem[])];
  }

  private renderDropdown<T extends string>(s: Setting, values: readonly T[], keyPrefix: string, get: () => T, set: (v: T) => void): void {
    s.addDropdown((d) => {
      for (const v of values) d.addOption(v, t(`${keyPrefix}.${v}`));
      d.setValue(get());
      d.onChange((v) => { set(v as T); void this.plugin.saveSettings(); });
    });
  }

  /** Gibt den Abbau der Zeile zurück: verwirft der Host sie, wird eine ausstehende Änderung vorher gespeichert. */
  private renderExclusions(s: Setting): () => void {
    s.setDesc(excludeDescription(this.plugin.settings.excludePatterns));
    s.addTextArea((ta) => {
      ta.setValue(this.plugin.settings.excludePatterns);
      ta.inputEl.rows = 5;
      // Speichern beim Tippen (entprellt) und beim Verlassen; der Tab wird NICHT neu gebaut,
      // sonst ginge ein Klick auf das nächste Feld verloren. Nur die Beschreibung ändert sich.
      ta.inputEl.addEventListener("input", () => {
        this.plugin.settings.excludePatterns = ta.getValue();
        s.setDesc(excludeDescription(ta.getValue()));
        this.patternSave.schedule();
      });
      ta.inputEl.addEventListener("change", () => { this.patternSave.flush(); });
    });
    return () => { this.patternSave.flush(); };
  }

  private renderNumber(s: Setting, key: "delayMs" | "contextChars", min: number, max: number): void {
    s.addText((tx) => {
      tx.setValue(String(this.plugin.settings[key]));
      tx.inputEl.inputMode = "numeric";
      // Übernommen wird beim Bestätigen (change), nicht je Tastendruck; danach zeigt das Feld den geklemmten Wert.
      tx.inputEl.addEventListener("change", () => {
        const n = parseBounded(tx.getValue(), min, max);
        if (n !== null) { this.plugin.settings[key] = n; void this.plugin.saveSettings(); }
        tx.setValue(String(this.plugin.settings[key]));
      });
    });
  }

  getControlValue(key: string): string | number | boolean | undefined {
    return key === "enabled" ? this.plugin.settings.enabled : undefined;
  }

  setControlValue(key: string, value: unknown): void {
    if (key === "enabled") void this.plugin.setEnabled(Boolean(value));
  }
}
