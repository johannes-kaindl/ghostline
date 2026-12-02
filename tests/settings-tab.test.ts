import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { App } from "obsidian";
import "../src/i18n/strings";
import { GhostlineSettingTab } from "../src/obsidian/settings-tab";
import { DEFAULT_SETTINGS } from "../src/core/settings";
import type GhostlinePlugin from "../src/main";
import type { LlmConnection } from "../src/vendor/kit-obsidian/llm-connection";
import { renderSettingDefinitions } from "../src/vendor/kit-obsidian/settings_walker";
import { makeFakeEl } from "./vendor/kit/obsidian-mock";

interface FakeEl { tagName: string; children: FakeEl[]; __component: { setValue(v: string): void }; dispatchEvent(e: unknown): void }

const all = (el: FakeEl): FakeEl[] => [el, ...el.children.flatMap(all)];

/** Zeichnet die Definitionen so, wie der Host es tut, und liefert die Muster-Textarea samt Abbau der Zeilen. */
function draw() {
  const saved: string[] = [];
  const plugin = {
    manifest: { id: "ghostline" },
    settings: { ...DEFAULT_SETTINGS },
    saveSettings: async () => { saved.push(plugin.settings.excludePatterns); },
  };
  let connectionRows = 0;
  const llm = { renderSettings: () => { connectionRows++; }, hideSettings: () => {} } as unknown as LlmConnection;
  const tab = new GhostlineSettingTab({} as App, plugin as unknown as GhostlinePlugin, llm);
  const root = makeFakeEl() as FakeEl;
  const dispose = renderSettingDefinitions(root as unknown as HTMLElement, tab.getSettingDefinitions(), tab as never, {} as App);
  const area = all(root).find((e) => e.tagName === "TEXTAREA");
  if (!area) throw new Error("keine Textarea für die Ausschlussmuster gezeichnet");
  const type = (text: string): void => { area.__component.setValue(text); area.dispatchEvent({ type: "input" }); };
  return { tab, saved, type, dispose, connectionRows: () => connectionRows };
}

describe("GhostlineSettingTab", () => {
  beforeEach(() => { vi.useFakeTimers(); vi.stubGlobal("window", { setTimeout, clearTimeout }); });
  afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

  it("zeichnet nur aus den Definitionen: keine eigene display()-Methode (Floor 1.15.1)", () => {
    expect(Object.prototype.hasOwnProperty.call(GhostlineSettingTab.prototype, "display")).toBe(false);
    expect(draw().connectionRows()).toBe(1);
  });

  it("Muster werden beim Tippen erst nach der Ruhezeit gespeichert", () => {
    const d = draw();
    d.type("Clippings/");
    vi.advanceTimersByTime(399);
    expect(d.saved).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(d.saved).toEqual(["Clippings/"]);
  });

  it("die letzte Änderung wird beim Schließen gespeichert (flush), danach feuert nichts mehr", () => {
    const d = draw();
    d.type("Private/");
    d.tab.hide();
    expect(d.saved).toEqual(["Private/"]);
    vi.advanceTimersByTime(1000);
    expect(d.saved).toEqual(["Private/"]);
  });

  it("verwirft der Host die Zeile (Neuaufbau, Tabwechsel), wird die ausstehende Änderung vorher gespeichert", () => {
    const d = draw();
    d.type("Journal/");
    d.dispose();
    expect(d.saved).toEqual(["Journal/"]);
  });
});
