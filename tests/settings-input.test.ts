import { describe, expect, it } from "vitest";
import "../src/i18n/strings";
import { setLang, t } from "../src/vendor/kit/i18n";
import { excludeDescription, parseBounded } from "../src/core/settings-input";
import { ghostCommandAvailable } from "../src/editor/ghost-command";

describe("parseBounded", () => {
  it("klemmt erst beim Übernehmen und lehnt Unbrauchbares ab", () => {
    expect(parseBounded("5", 150, 1000)).toBe(150);
    expect(parseBounded("5000", 150, 1000)).toBe(1000);
    expect(parseBounded(" 300 ", 150, 1000)).toBe(300);
    expect(parseBounded("", 150, 1000)).toBeNull();
    expect(parseBounded("abc", 150, 1000)).toBeNull();
  });
});

describe("excludeDescription", () => {
  it("nennt ungültige Zeilen, sonst nur die Erklärung", () => {
    setLang("en");
    expect(excludeDescription("Clippings/")).toBe(t("set.excludeDesc"));
    const bad = excludeDescription("Notes/\n**");
    expect(bad.startsWith(t("set.excludeDesc"))).toBe(true);
    expect(bad).toContain("Ignored lines");
  });
});

describe("ghostCommandAvailable", () => {
  it("Annehmen/Verwerfen nur mit sichtbarem Vorschlag, Jetzt-vorschlagen immer", () => {
    expect(ghostCommandAvailable("accept", null)).toBe(false);
    expect(ghostCommandAvailable("dismiss", { pos: 1, text: "a" })).toBe(true);
    expect(ghostCommandAvailable("request-now", null)).toBe(true);
  });
});
