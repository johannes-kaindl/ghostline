// vendored from obsidian-kit@0.173.0, src/apps/ghostline/obsidian/controller.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { MarkdownView, editorInfoField, type App, type Editor, type Plugin } from "obsidian";
import { EditorView } from "@codemirror/view";
import { getLang, t } from "../../../kit/i18n";
import { checkResponse, type FamilyId } from "../../../kit/sampling-profiles";
import { onEndpointManagerChanged } from "../../../kit-obsidian/endpoint-source";
import { openPluginSettings } from "../../../kit-obsidian/plugin-settings";
import { requestUrlTransport, xhrSseTransport } from "../../../kit-obsidian/chat-transport";
import { createLlmConnection, type LlmConnection } from "../../../kit-obsidian/llm-connection";
import { realClock } from "../../../kit-obsidian/clock";
import { DEFAULT_SETTINGS, MAX_TOKENS, normalizeSettings, type GhostlineSettings } from "../core/settings";
import { createExclusionCache } from "../core/exclusion";
import type { CliRegistration } from "../../../kit-obsidian/cli-actions";
import type { EndpointSourceResult } from "../../../kit/endpoint-source";
import { registerGhostlineCli } from "./cli";
import { ghostCommandAvailable } from "../../../kit/ghost-text";
import { ghostField, ghostKeymap } from "./ghost";
import { createChatPath } from "./chat-path";
import { createCompletionClient } from "../../../kit-obsidian/completion-client";
import { createFimPath, type CompletionPath } from "./paths";
import { ghostViewPlugin, sessionOf, type SessionDeps, type Target } from "./session";
import { StatusItem, type StatusState } from "./status-item";
import { applyStatus, noEndpointPatch } from "./status-model";
import { refreshSettingsTab } from "../../../kit-obsidian/settings_walker";
import { startedOver } from "../../../kit-obsidian/external-settings";
import { GhostlineSettingTab } from "./settings-tab";

function viewOf(editor: Editor): EditorView | null {
  const cm = (editor as unknown as { cm?: unknown }).cm;
  return cm instanceof EditorView ? cm : null;
}

/** Zustand und Abläufe von Ghostline (früher die Plugin-Klasse). `start()` läuft in `onload` über `mountGhostline`. */
export class GhostlineController {
  private settingTab: GhostlineSettingTab | null = null;
  settings: GhostlineSettings = DEFAULT_SETTINGS;
  /** Die LLM-Anbindung (nur über den LLM Endpoint Manager): Auflösung, Parameter, Client, Prüfung der Antwort, Settings-Abschnitte. */
  llm!: LlmConnection;
  /** Ergebnis der Anmeldung am Obsidian-CLI. */
  cli!: CliRegistration;
  private status!: StatusItem;
  private statusState: StatusState = { enabled: true, kind: "ok" };
  private readonly exclusions = createExclusionCache(() => this.settings.excludePatterns, (p) => {
    const f = this.app.vault.getFileByPath(p);
    return f ? this.app.metadataCache.getFileCache(f)?.frontmatter : undefined;
  });

  constructor(readonly plugin: Plugin) {}

  private get app(): App { return this.plugin.app; }

  async start(): Promise<void> {
    this.settings = normalizeSettings(await this.plugin.loadData());
    // Endpunkt und ausgeschlossene Notizen sind verloren: mit den Vorgaben ginge beim Tippen Text an den automatisch gewählten Endpunkt.
    if (startedOver(this.plugin)) {
      this.settings = { ...this.settings, enabled: false };
      await this.plugin.saveData(this.settings);
    }
    this.statusState.enabled = this.settings.enabled;
    this.exclusions.invalidate();

    this.llm = createLlmConnection({
      app: this.app,
      pluginId: this.plugin.manifest.id,
      caller: "ghostline",
      capability: "chat",
      managerOnly: true,
      // Zusage der Doku: Text geht nur an den gewählten Endpunkt. Fällt er aus, wird nichts gesendet (Entscheidung Johannes 2026-12-22).
      strictChoice: true,
      mode: "complete",
      maxTokens: MAX_TOKENS,
      // Inline-Vervollständigung braucht eine schnelle Antwort (ausdrücklich, nicht der JIT-Default).
      timeouts: { idleMs: 15_000, firstChunkMs: 15_000 },
      lang: () => getLang(),
      // Eigener Kanal: die Statusleiste, nie ein `new Notice` (Plan, Global Constraints).
      notice: (text) => { this.setStatus({ kind: "warning", reason: text }); },
      getSettings: () => ({ endpoints: [], choice: this.settings.choice, request: this.settings.request }),
      // Erst in die Settings schreiben, dann speichern; `endpoints` gibt es hier nie.
      persist: (patch) => {
        if (patch.choice !== undefined) this.settings.choice = patch.choice;
        if (patch.request !== undefined) this.settings.request = patch.request;
        return this.plugin.saveData(this.settings);
      },
    });

    this.status = new StatusItem({ plugin: this.plugin, visible: this.settings.showStatusBar, onToggle: () => { void this.onStatusClick(); } });
    this.status.render(this.statusState);

    const fim = createCompletionClient({ transport: xhrSseTransport, fallbackTransport: requestUrlTransport });
    const deps: SessionDeps = {
      clock: realClock,
      settings: () => this.settings,
      target: async () => { const { target, source } = await this.resolution(); return { target, ...(source?.reason ? { reason: source.reason } : {}) }; },
      invalidateTarget: () => { this.llm.invalidate(); },
      paths: (kind, template): CompletionPath => (kind === "fim" && template ? createFimPath(fim, template) : createChatPath(this.llm)),
      fileInfo: (view) => {
        const file = view.state.field(editorInfoField, false)?.file;
        return file ? { path: file.path, title: file.basename } : null;
      },
      isExcluded: (p) => this.exclusions.isExcluded(p),
      vimAllows: (view) => {
        const vimMode = (this.app.vault as unknown as { getConfig?(k: string): unknown }).getConfig?.("vimMode") === true;
        if (!vimMode) return true;
        const cm = (view as unknown as { cm?: { state?: { vim?: { insertMode?: boolean } } } }).cm;
        return cm?.state?.vim?.insertMode === true;
      },
      status: {
        checking: () => this.setStatus({ kind: "checking", reason: undefined }),
        ok: (ms) => this.setStatus({ kind: "ok", reason: undefined, ...(ms !== undefined ? { lastFirstWordMs: ms } : {}) }),
        error: (reason) => this.setStatus({ kind: "error", reason }),
        warning: (reason) => this.setStatus({ kind: "warning", reason }),
        idle: () => { if (this.statusState.kind === "checking") this.setStatus({ kind: "ok", reason: undefined }); },
        noEndpoint: (reason) => this.setStatus(noEndpointPatch(reason)),
      },
      // `facts` stammt aus der Modellantwort zur Notiz: nur auswerten, nie speichern oder loggen.
      // Nur der FIM-Pfad: der Chat-Pfad meldet über die Verbindung selbst (eine Sitzung, keine Doppelmeldung).
      onFacts: (facts, family: FamilyId | null, kind, backend) => {
        // `backend` gehoert dazu: Gemma 4 auf LM Studio kann nicht aus, ihr Denken bei „off“ ist dort die Anfrage, keine Abweichung.
        if (kind === "fim") this.llm.session.report(checkResponse({ family, thinking: this.settings.request.thinking.complete ?? "off", backend }, facts));
      },
      // Nur Parameter (Sampling-Felder und Stop-Liste), nie Notiztext oder Prompt.
      onRequest: (params, kind) => { if (kind === "fim") this.llm.session.recordRequest(params); },
      health: { until: 0, empty: 0 },
    };

    this.plugin.registerEditorExtension([
      ghostField,
      ghostViewPlugin(deps),
      ghostKeymap({
        tabAction: () => this.settings.tabAction,
        vimActive: () => (this.app.vault as unknown as { getConfig?(k: string): unknown }).getConfig?.("vimMode") === true,
        onAccept: (view, mode) => sessionOf(view)?.accept(mode) ?? false,
        onDismiss: (view) => sessionOf(view)?.dismiss() ?? false,
      }),
    ]);

    const editorCmd = (id: string, name: string, run: (v: EditorView) => boolean) => this.plugin.addCommand({
      id, name,
      editorCheckCallback: (checking, editor) => {
        const v = viewOf(editor);
        if (!v) return false;
        if (checking) return ghostCommandAvailable(id, v.state.field(ghostField, false) ?? null, ["request-now"]);
        return run(v);
      },
    });
    editorCmd("accept", t("cmd.accept"), (v) => sessionOf(v)?.accept("all") ?? false);
    editorCmd("accept-word", t("cmd.acceptWord"), (v) => sessionOf(v)?.accept("word") ?? false);
    editorCmd("dismiss", t("cmd.dismiss"), (v) => sessionOf(v)?.dismiss() ?? false);
    editorCmd("request-now", t("cmd.requestNow"), (v) => { sessionOf(v)?.requestNow(); return true; });
    this.plugin.addCommand({ id: "toggle", name: t("cmd.toggle"), callback: () => { void this.toggleEnabled(); } });

    this.settingTab = new GhostlineSettingTab(this.app, this);
    this.plugin.addSettingTab(this.settingTab);

    // Der Cache merkt sich auch `false`, solange die Metadaten einer Notiz noch nicht geladen sind.
    this.plugin.registerEvent(this.app.metadataCache.on("changed", () => this.exclusions.invalidate()));
    this.plugin.registerEvent(this.app.metadataCache.on("resolved", () => this.exclusions.invalidate()));
    this.plugin.registerEvent(this.app.vault.on("rename", () => this.exclusions.invalidate()));
    // Das Kit-Abo meldet sich selbst nach, wenn der Manager erst nach diesem Plugin erscheint (obsidian-kit 0.61.0), und ruft den
    // Rückruf dann einmal: `invalidate` verträgt das. Kein `onLayoutReady` mehr nötig.
    this.plugin.register(onEndpointManagerChanged(this.app, () => { this.llm.invalidate(); }));

    this.cli = registerGhostlineCli(this.plugin, this);
  }

  /** data.json kam von außen (Sync): derselbe Prüfweg wie beim Start; abhängige Zustände und der Einstellungs-Tab ziehen nach. */
  reloadSettings(data: Record<string, unknown>): void {
    Object.assign(this.settings, normalizeSettings(data));
    this.exclusions.invalidate();
    this.llm.invalidate();
    this.status.setVisible(this.settings.showStatusBar);
    this.setStatus({});
    if (!this.settings.enabled) {
      this.app.workspace.iterateAllLeaves((leaf) => {
        if (leaf.view instanceof MarkdownView) { const v = viewOf(leaf.view.editor); if (v) sessionOf(v)?.dismiss(); }
      });
    }
    this.settingTab?.update();
  }

  async saveSettings(): Promise<void> {
    await this.plugin.saveData(this.settings);
    this.exclusions.invalidate();
  }

  /** Aufgelöster Endpunkt für die Anfrage; die Verbindung löst den Manager bei jedem Aufruf frisch auf. */
  async target(): Promise<Target | null> { return (await this.resolution()).target; }

  /** Die Auflösung samt Herkunft: `target` wie in der Anfrage, `source` für den Grund, wenn es keins gibt (`null`: die Auflösung warf). */
  async resolution(): Promise<{ target: Target | null; source: EndpointSourceResult | null }> {
    try {
      const r = await this.llm.resolve();
      // Das Profil liest `source()` frisch beim Manager; die gemerkte Auflösung trüge den Stand von damals.
      const profile = this.llm.source().profile;
      const target = r.config && r.sentModel ? { endpoint: r.config, model: r.sentModel, family: r.family, backend: r.backend, ...(profile ? { profile } : {}) } : null;
      return { target, source: r };
    } catch { return { target: null, source: null }; }
  }

  /** Der Zustand, den die Statusleiste gerade zeigt (nur lesen). */
  statusSnapshot(): Readonly<StatusState> { return this.statusState; }

  private setStatus(patch: Partial<StatusState>): void {
    this.statusState = applyStatus(this.statusState, patch, this.settings.enabled);
    this.status.render(this.statusState);
  }

  /** Schalter „Statusleiste“: hängt den Eintrag ab oder legt ihn neu an (am Ende der Leiste) und speichert. */
  setStatusBarVisible(on: boolean): void {
    this.settings.showStatusBar = on;
    this.status.setVisible(on);
    void this.saveSettings();
  }

  private async onStatusClick(): Promise<void> {
    if (this.settings.enabled && this.statusState.ownAction === true) {
      openPluginSettings(this.app, this.plugin.manifest.id);
      return;
    }
    await this.toggleEnabled();
  }

  private async toggleEnabled(): Promise<void> { await this.setEnabled(!this.settings.enabled); }

  /** Einziger Schreibweg für „an/aus“ (Befehl, Statusleiste, Settings-Schalter): speichert,
   *  zeichnet die Statusleiste neu und räumt beim Ausschalten sichtbare Vorschläge. Kommt der Aufruf nicht vom Schalter
   *  im Einstellungs-Tab, zeichnet auch der neu: sonst zeigt ein offener Tab den alten Stand. */
  async setEnabled(enabled: boolean, fromSettingsTab = false): Promise<void> {
    this.settings.enabled = enabled;
    await this.saveSettings();
    this.setStatus({});
    if (!fromSettingsTab && this.settingTab) refreshSettingsTab(this.settingTab);
    if (!this.settings.enabled) {
      this.app.workspace.iterateAllLeaves((leaf) => {
        if (leaf.view instanceof MarkdownView) { const v = viewOf(leaf.view.editor); if (v) sessionOf(v)?.dismiss(); }
      });
    }
  }
}
