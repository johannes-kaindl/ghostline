import { afterEach, describe, expect, it, vi } from "vitest";
import * as obsidian from "obsidian";
import "../src/i18n/strings";
import { getLang, setLang, t } from "../src/vendor/kit/i18n";
import { initPluginLanguage } from "../src/vendor/kit-obsidian/plugin-language";

describe("Sprache aus Obsidian", () => {
  afterEach(() => { vi.restoreAllMocks(); setLang("en"); });

  it("setzt dieselbe i18n-Kopie, aus der das Plugin t() liest (Vendor-rewrite)", () => {
    setLang("en");
    const en = t("set.enabled");
    vi.spyOn(obsidian, "getLanguage").mockReturnValue("de");
    expect(initPluginLanguage()).toBe("de");
    expect(getLang()).toBe("de");
    expect(t("set.enabled")).not.toBe(en);
  });
});
