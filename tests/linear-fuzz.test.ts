/**
 * Linearität der Funktionen, die Modellantwort oder Dokumenttext zerlegen (ReDoS-Konvention, CORE-TEST-26 (b)): der erschöpfende Fuzz
 * `pruefeLinearFuzz` aus dem Kit-Testmodul. Gemessen wird ein Quotient t(50 000)/t(10 000), keine Millisekunden.
 *
 * Geprüft sind die Wege, auf denen fremder Text ankommt: die Nachbearbeitung der Modellantwort (`cleanCompletion`), der Antwortstrom
 * (`parseCompletionSSE`), das Fenster und die Schwärzung des Dokuments (`removeQueryBlocks`, `redact`, `windowStart`) und die Blockerkennung am Cursor
 * (`blockKindAt`, `nextWordLength`). Die Gegenprobe (eine absichtlich quadratische Fassung wird rot) steht am Ende der Datei.
 */
import { describe, expect, it } from "vitest";
import { pruefeLinearFuzz } from "./vendor/kit/linear-probe";
import { cleanCompletion } from "../src/core/postprocess";
import { parseCompletionSSE } from "../src/core/completion-sse";
import { redact, removeQueryBlocks, windowStart } from "../src/core/context";
import { blockKindAt } from "../src/core/context-type";
import { nextWordLength } from "../src/core/suggestion";

const FUZZ_MS = 180_000;

/** Befund als lesbarer Text, damit eine rote Zeile ohne Nachlesen verständlich ist (CORE-TEST-14). */
const befund = (r: { verdaechtig: ReadonlyArray<{ message: string }> }): string => r.verdaechtig.map((v) => v.message).join("\n");

describe("Modellantwort nachbearbeiten", () => {
  it("cleanCompletion: Fuzz über Zaun, Dollar, Zeilenumbruch, Leerraum und Satzzeichen", () => {
    const alphabet = ["```", "$$", "\n", "\r\n", " ", "\t", "a", ".", ")"];
    for (const final of [true, false]) {
      const f = pruefeLinearFuzz((s) => cleanCompletion(s, "Davor ", " danach", final), { alphabet, maxLaenge: 3 });
      expect(f.linear, befund(f)).toBe(true);
      expect(f.gemessen, "der Fuzz hat Eingaben gemessen").toBeGreaterThan(20);
    }
  }, FUZZ_MS);

  it("cleanCompletion: Fuzz auch gegen den Text vor und hinter dem Cursor", () => {
    const alphabet = [" ", "\n", "a", ".", "-"];
    const vor = pruefeLinearFuzz((s) => cleanCompletion("a b a b ", s, "", true), { alphabet, maxLaenge: 3 });
    expect(vor.linear, befund(vor)).toBe(true);
    const nach = pruefeLinearFuzz((s) => cleanCompletion("a b a b ", "x ", s, true), { alphabet, maxLaenge: 3 });
    expect(nach.linear, befund(nach)).toBe(true);
  }, FUZZ_MS);

  it("parseCompletionSSE: Fuzz über Zeilenenden, Feldkopf und JSON-Zeichen", () => {
    const f = pruefeLinearFuzz((s) => parseCompletionSSE(s), { alphabet: ["data:", "\n", "\r", "\r\n", "{", "}", '"', " ", "[DONE]"], maxLaenge: 2 });
    expect(f.linear, befund(f)).toBe(true);
    expect(f.gemessen, "der Fuzz hat Eingaben gemessen").toBeGreaterThan(20);
  }, FUZZ_MS);
});

describe("Dokumenttext: Fenster, Abfrageblöcke, Schwärzung", () => {
  it("removeQueryBlocks: Fuzz über Zaun, Sprachwort und Zeilenumbruch", () => {
    const f = pruefeLinearFuzz((s) => removeQueryBlocks(s), { alphabet: ["```dataview\n", "```base\n", "```", "\n", "x", " "], maxLaenge: 3 });
    expect(f.linear, befund(f)).toBe(true);
    expect(f.gemessen, "der Fuzz hat Eingaben gemessen").toBeGreaterThan(20);
  }, FUZZ_MS);

  it("redact: Fuzz über Schlüsselwörter, Trenner, @ und Punkt", () => {
    const f = pruefeLinearFuzz((s) => redact(s), { alphabet: ["sk-", "-----BEGIN ", "@", ".", "a", " ", "\n", "=", ":"], maxLaenge: 3 });
    expect(f.linear, befund(f)).toBe(true);
    expect(f.gemessen, "der Fuzz hat Eingaben gemessen").toBeGreaterThan(20);
  }, FUZZ_MS);

  it("windowStart: Fuzz über Absatzgrenzen, Satzenden und Leerraum", () => {
    const f = pruefeLinearFuzz((s) => windowStart(s, 1500), { alphabet: ["\n", " ", ".", "!", "a", "\t"], maxLaenge: 3 });
    expect(f.linear, befund(f)).toBe(true);
    expect(f.gemessen, "der Fuzz hat Eingaben gemessen").toBeGreaterThan(20);
  }, FUZZ_MS);

  it("blockKindAt: Fuzz über Zeilen mit Zaun, Dollar und Frontmatter-Strich", () => {
    // Eine Einheit ist hier EINE Zeile; die Zeilenliste wird `n` mal wiederholt, der Cursor steht an ihrem Ende.
    const f = pruefeLinearFuzz((s) => { const lines = s.split("\n"); return blockKindAt(lines, lines.length - 1, 0); }, { alphabet: ["```\n", "~~~\n", "$$\n", "---\n", "a\n", "\n", "    ```"], maxLaenge: 2 });
    expect(f.linear, befund(f)).toBe(true);
    expect(f.gemessen, "der Fuzz hat Eingaben gemessen").toBeGreaterThan(20);
  }, FUZZ_MS);

  it("nextWordLength: Fuzz über Leerraum und Wortzeichen", () => {
    const f = pruefeLinearFuzz((s) => nextWordLength(s), { alphabet: [" ", "\t", "\n", "a", "-"], maxLaenge: 3 });
    expect(f.linear, befund(f)).toBe(true);
    expect(f.gemessen, "der Fuzz hat Eingaben gemessen").toBeGreaterThan(20);
  }, FUZZ_MS);
});

describe("Gegenprobe: der Fuzz kann rot werden (CORE-TEST-01)", () => {
  /** Absichtlich quadratisch: ein Zeilen-Scan, der für jede Zeile den Rest des Texts neu zerlegt. */
  const quadratisch = (text: string): number => {
    let c = 0;
    for (let i = 0; i < text.length; i++) if (text[i] === "\n") c += text.slice(i).split("\n").length;
    return c;
  };

  it("pruefeLinearFuzz meldet die quadratische Fassung als Verdacht", () => {
    const f = pruefeLinearFuzz(quadratisch, { alphabet: ["\n", "x"], maxLaenge: 1, verschachtelt: false });
    expect(f.linear).toBe(false);
    expect(f.verdaechtig.map((v) => v.einheit)).toContain("\n");
  }, FUZZ_MS);
});
