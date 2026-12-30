import { describe, expect, it, vi } from "vitest";
import GhostlinePlugin from "../src/main";
import { GhostlineController } from "../src/vendor/kit-app/ghostline";
import { getLang, setLang, t } from "../src/vendor/kit/i18n";
import * as obsidian from "obsidian";

/** Verdrahtung: `onload` ruft den Einstieg der App, die Naht liegt am Plugin, und `t()` liest dieselbe i18n-Kopie, die der Einstieg füllt (Vendor-rewrite). Die Fachtests liegen im Kit (`tests/apps/ghostline/`). */
/** Über den Konstruktor, damit die Felder der Attrappe (etwa die Abmelde-Liste von `register`) da sind. */
const neuesPlugin = (): GhostlinePlugin => new (GhostlinePlugin as unknown as new () => GhostlinePlugin)();

describe("Ghostline-Verdrahtung", () => {
  it("onload startet den Controller und stellt die Naht bereit", async () => {
    const start = vi.spyOn(GhostlineController.prototype, "start").mockImplementation(async function (this: GhostlineController) { this.settings = { ...this.settings, delayMs: 400 }; });
    const plugin = neuesPlugin() as GhostlinePlugin & { settings: { delayMs: number } };
    await plugin.onload();
    expect(start).toHaveBeenCalledTimes(1);
    expect(plugin.settings.delayMs).toBe(400);
    start.mockRestore();
  });

  it("setzt die Texte der App in der Obsidian-Sprache", async () => {
    vi.spyOn(GhostlineController.prototype, "start").mockResolvedValue();
    vi.spyOn(obsidian, "getLanguage").mockReturnValue("de");
    await neuesPlugin().onload();
    expect(getLang()).toBe("de");
    expect(t("set.enabled")).toBe("Vorschläge");
    setLang("en");
    expect(t("set.enabled")).toBe("Suggestions");
    vi.restoreAllMocks();
  });
});
