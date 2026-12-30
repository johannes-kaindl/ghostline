/**
 * GUI-Smoke — faehrt die Pruefpunkte G1-G26 aus docs/internal/SMOKE.md gegen ein LAUFENDES Obsidian
 * (CORE-TEST-02 b). Ein Fake-LLM-Server und ein Fake-Manager (llm-endpoint-manager, Plugin-API v1)
 * leben im Treiber: kein echtes Modell, keine echte URL, kein Schluessel.
 *
 * ## Zweitinstanz (der richtige Ort fuer diesen Lauf — eigenes Profil, eigener Port)
 *
 * Der Port ist PFLICHT (`--port <n>`, dokumentierter Wert dieses Rezepts: 9396); der Treiber hat keinen Default.
 * Reihenfolge laut obsidian-plugins/AGENTS.md § Staging-Vaults (a)-(c):
 *
 * Lauf: `tools/obsidian-cdp/messlauf.sh` (Dach, README § Messlauf in einem Aufruf) startet die Zweitinstanz, hält den Lock (`--exclusive focus`, davor, mit `export`)
 * und räumt auf; das Rezept steht nur dort. Für diesen Treiber: `REPO=ghostline PORT=9396` (Port als Vorschlag, jeder freie geht).
 *
 * Besonderheiten dieses Treibers (aus dem früheren Rezept übernommen):
 *   Setup (`--setup`): Vault aus fixtures/vault/
 *
 * Bilanz in vier Zustaenden (CORE-TEST-19, `createBilanz`): Nenner ist `PUNKTE` (G1-G26); ein nie aufgezeichneter
 * Punkt zaehlt als „nichts gemessen". Exit 1 bei Rot oder nichts gemessen, 2 bei Abbruch.
 *
 * Der erste Lauf nach dem Anlegen eines Profils ist ein Aufwaermlauf und zaehlt nicht.
 * Ein Treiber setzt jeden Zustand, den er anlegt, VOR dem Lauf zurueck (Notizen, Einstellungen,
 * Vim-Modus, Hotkey) und nach dem Lauf noch einmal.
 *
 * Gemessen wird im eigenen Staging-Vault (`stagingVaultDir("ghostline")`), nie im Arbeits-Vault.
 * Hinweis: DOM-Pruefungen sind kein Layout-Beweis — wie die Statusleiste aussieht, zeigt kein Punkt hier.
 *
 * Typen: `tsconfig.scripts.json` (im `gate` ueber `npm run typecheck:scripts`).
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { cwd } from "node:process";

import { Cdp, attachTo, beimAbbruch, bereiteInstanzVor, clickReal, closeExtraLeaves, entferneFakeManager, istAbgebrochen, installFakeManager as installZentralFakeManager, notices, pollUntil, requireVisible, schliesseEinstellungen, setPluginSetting } from "../../../tools/obsidian-cdp/cdp.js";
import { aendereAusdruck, type FakeAenderung, type FakeAenderungErgebnis } from "../../../tools/obsidian-cdp/fake-manager.js";
import { bereichSetzen } from "../../../tools/obsidian-cdp/listing.js";
import { capture } from "../../../tools/obsidian-cdp/shot.js";
import { startLlmStub, type StubAnfrage } from "../../../tools/obsidian-cdp/llm-stub.js";
import { createBilanz, parseArgs, runDriver } from "../../../tools/obsidian-cdp/bilanz.js";
import { ERROR_PAUSE_MS, normalizeSettings } from "../src/vendor/kit-app/ghostline/core/settings.js";
import { CURSOR_MARK } from "../src/vendor/kit-app/ghostline/core/prompt.js";
import { buildVault, requireEigenerBuild, stagingVaultDir } from "../../../tools/obsidian-cdp/vault.js";

const REPO_NAME = "ghostline";
const PLUGIN_ID = "ghostline";
const MANAGER_ID = "llm-endpoint-manager";
const REPO_ROOT = cwd();
const FIXTURE_DIR = join(REPO_ROOT, "fixtures/vault");
const NOTES_DIR = join(FIXTURE_DIR, "notes");
const NOTES = ["Schreiben.md", "Code.md", "Clippings/Fremd.md", "Aus.md", "An.md", "Liste.md", "Schluessel.md", "Danach.md"] as const;
const CHAT_MODEL = "smoke-chat";
const FIM_MODEL = "qwen2.5-coder-smoke";
// Gemma 4 (Welle 23): ein Chat-Modell und ein Modell, dessen Name zugleich die FIM-Schreibweise (qwen2.5-coder) und die Familie gemma4 traegt.
const GEMMA_CHAT_MODEL = "google/gemma-4-e4b";
const GEMMA_FIM_MODEL = "gemma-4-qwen2.5-coder-smoke";
/** Zweiter Endpunkt am selben Fake (G24): er waere der automatische Ersatz; eine Anfrage an ihn erkennt man am Modell. */
const ERSATZ_MODEL = "smoke-ersatz";
const REDACT_MARK = "[redacted-private-key]";

/** Soll-Liste aller Pruefpunkte (der Nenner der Bilanz). */
const PUNKTE = [
  "G1 Vorschlag erscheint",
  "G2 Tab uebernimmt",
  "G3 Pfeil rechts nimmt ein Wort",
  "G4 Escape verwirft",
  "G5 Durchtippen",
  "G6 Tippen bricht ab",
  "G7 Tab rueckt ohne Vorschlag ein",
  "G8 Keine Vorschlaege in Code, Frontmatter, Ordner, ghostline: false",
  "G9 Vim",
  "G10 Eigenes Hotkey ohne Vorschlag",
  "G11 Statusleiste",
  "G12 Nicht erreichbar",
  "G13 Anfrageweg automatisch",
  "G14 Modellwahl schlaegt Default",
  "G15 Schluessel geschwaerzt",
  "G16 data.json ohne Schluessel",
  "G17 Kein Vorschlag im leeren Listenpunkt",
  "G18 Tab-Kette",
  "G19 Kein Endpunkt",
  "G20 Einstellungen",
  "G21 Gemma 4 ohne Oeffner im Chat-Weg: der Ghost zeigt nur die Antwort, nie das Denken",
  "G22 Gemma 4 ohne Oeffner im FIM-Weg (/v1/completions): der Ghost zeigt nur die Antwort, nie das Denken",
  "G23 Langer Vorschlag bricht um",
  "G24 Ausgefallener gewaehlter Endpunkt: nichts wird gesendet",
  "G25 Kontext nach dem Cursor: die Anfrage traegt genau so viel wie eingestellt",
  "G26 Vorschlag wiederholt nichts, was hinter dem Cursor steht, auch bei Einstellung 0",
] as const;
/** Zeitnotizen der Ghost-Wartefunktionen (Zeit bis zum ersten Vorschlag, Ankunft der Anfrage am Fake), die der naechste Pruefpunkt in seinen Detailtext uebernimmt. */
let zeitNotizen: string[] = [];
let triggerAt = 0;
const { record, unmeasured, abschluss } = createBilanz({
  punkte: PUNKTE,
  onRecord: (p) => {
    if ((p.zustand !== "gruen" && p.zustand !== "rot") || !zeitNotizen.length) return;
    const z = `|| Zeit: ${zeitNotizen.join(" ; ")}`;
    zeitNotizen = [];
    return z;
  },
});
/** Der volle Punktname zu einer Gruppenkennung („G3“). */
const punktName = (gruppeId: string): (typeof PUNKTE)[number] => {
  const n = PUNKTE.find((p) => p === gruppeId || p.startsWith(`${gruppeId} `));
  if (!n) throw new Error(`Unbekannte Gruppe ${gruppeId}`);
  return n;
};

const q = (s: string): string => JSON.stringify(s);
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const original = (rel: string): string => readFileSync(join(NOTES_DIR, rel), "utf8");

// ───────────────────────── Tastendruck und Texteingabe ─────────────────────────

// uebernommen aus json-editor/scripts/gui-smoke.ts, 2026-10-03
// Dort `pressKey(cdp, key, modifiers)` mit fester Tabelle (ArrowDown/ArrowUp); hier um `code` und den
// virtuellen Tastencode als Parameter erweitert (Tab, Pfeil rechts, Escape). n=2 mit json-editor —
// damit ist das Primitiv reif fuer tools/obsidian-cdp/ (Meldung an den Master). Echter Host-Tastendruck
// statt `new KeyboardEvent(...)`: ein synthetisches Event traegt isTrusted:false.
async function pressKey(cdp: Cdp, key: string, code = key, vk = 0, modifiers = 0): Promise<void> {
  const common = { key, code, windowsVirtualKeyCode: vk, modifiers };
  await cdp.send("Input.dispatchKeyEvent", { type: "rawKeyDown", ...common });
  await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", ...common });
}
/** Ein Zeichen als Tastendruck MIT Text (fuer Vim-Befehle wie `A`). */
async function pressChar(cdp: Cdp, ch: string): Promise<void> {
  const common = { key: ch, text: ch, unmodifiedText: ch, code: `Key${ch.toUpperCase()}`, windowsVirtualKeyCode: ch.toUpperCase().charCodeAt(0), modifiers: ch === ch.toUpperCase() && ch !== ch.toLowerCase() ? 8 : 0 };
  await cdp.send("Input.dispatchKeyEvent", { type: "keyDown", ...common });
  await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", ...common });
}
async function typeText(cdp: Cdp, text: string): Promise<void> { triggerAt = Date.now(); await cdp.send("Input.insertText", { text }); }

const TAB = (cdp: Cdp): Promise<void> => pressKey(cdp, "Tab", "Tab", 9);
const ARROW_RIGHT = (cdp: Cdp): Promise<void> => pressKey(cdp, "ArrowRight", "ArrowRight", 39);
const ESCAPE = (cdp: Cdp): Promise<void> => pressKey(cdp, "Escape", "Escape", 27);

async function ghost(cdp: Cdp): Promise<string | null> {
  return (await cdp.evaluate<{ t: string | null }>(`const g = document.querySelector(".workspace-leaf.mod-active .ghostline-ghost"); return { t: g ? g.textContent : null };`)).t;
}
/** Wartet auf den ersten Ghost. Rueckgabe: Text und Wartezeit, `null` = kam nicht. */
async function warteAufGhost(cdp: Cdp, maxMs: number): Promise<{ t: string; ms: number } | null> {
  const t0 = Date.now();
  const r = await pollUntil<{ t: string }>(cdp, `const g = document.querySelector(".workspace-leaf.mod-active .ghostline-ghost"); return g && g.textContent ? { t: g.textContent } : null;`, maxMs, 40);
  const jetzt = Date.now();
  if (r) zeitNotizen.push(`Ghost ${jetzt - triggerAt} ms nach Trigger (Poll 40 ms; Fake-Ankunft ${ankunftText(fakeRef)})`);
  else zeitNotizen.push(`kein Ghost ${jetzt - triggerAt} ms nach Trigger (Fake-Ankunft ${ankunftText(fakeRef)})`);
  return r ? { t: r.t, ms: Date.now() - t0 } : null;
}
let fakeRef: FakeLlm | null = null;
/** Ankunft der ersten Anfrage nach dem Trigger, relativ zum Trigger. */
function ankunftText(fake: FakeLlm | null): string {
  const a = fake?.ankuenfte().find((z) => z >= triggerAt);
  return a === undefined ? "keine Anfrage seit Trigger" : `${a - triggerAt} ms`;
}
/** Wartet auf Ruhe VOR einem Trigger: kein Ghost (sonst Escape), Status nicht "is-checking", nichts unterwegs
 *  und der Fake-Zaehler 600 ms unveraendert (laenger als delayMs 300 + Ketten-Timer). Ein Ghost oder eine Anfrage,
 *  die hier noch auftaucht, ist Rest des Vorgaengers (Kettenanfrage nach Tab, spaete Antwort) und wird benannt. */
async function warteRuhe(cdp: Cdp, fake: FakeLlm, maxMs = 6000): Promise<string> {
  const t0 = Date.now();
  const funde: string[] = [];
  let stabilSeit = Date.now();
  let zaehler = fake.chat() + fake.comp();
  while (Date.now() - t0 < maxMs) {
    const g = await ghost(cdp);
    const st = (await statusKlassen(cdp)).cls;
    const n = fake.chat() + fake.comp();
    if (g !== null) { funde.push(`Ghost ${JSON.stringify(g)} nach ${Date.now() - t0} ms`); await ESCAPE(cdp); stabilSeit = Date.now(); }
    if (n !== zaehler) { funde.push(`neue Anfrage nach ${Date.now() - t0} ms`); zaehler = n; stabilSeit = Date.now(); }
    if (st.includes("is-checking") || fake.unterwegs() > 0) stabilSeit = Date.now();
    if (Date.now() - stabilSeit >= 600) return `Ruhe nach ${Date.now() - t0} ms, Reste: ${funde.length ? funde.join(" | ") : "keine"}`;
    await sleep(50);
  }
  return `KEINE Ruhe binnen ${maxMs} ms, Reste: ${funde.join(" | ") || "keine"}`;
}
/** Wartet, bis der Fake die Antwort VOLLSTAENDIG gesendet hat (und eine Anfrage nach `n0` kam), und gibt
 *  dann den stabilen Ghost zurueck. Nicht auf die Statusleiste warten: vor dem Timer (delayMs) steht sie
 *  noch auf "bereit" und die Messung liefe vor der Anfrage los. */
async function warteAufAntwort(cdp: Cdp, fake: FakeLlm, f0: number, maxMs: number): Promise<string | null> {
  fakeRef = fake;
  const t0 = Date.now();
  let erster: number | null = null;
  while (fake.fertig() <= f0 && Date.now() - t0 < maxMs) {
    if (erster === null && (await ghost(cdp)) !== null) erster = Date.now();
    await sleep(25);
  }
  const fertigNach = Date.now() - triggerAt;
  await sleep(200); // letzter Chunk -> Plugin -> Ghost
  const g = await ghost(cdp);
  if (erster === null && g !== null) erster = Date.now();
  zeitNotizen.push(`erster Ghost ${erster === null ? "keiner" : `${erster - triggerAt} ms`} nach Trigger (Poll 25 ms), Fake-Ankunft ${ankunftText(fake)}, Antwort fertig ${fertigNach} ms`);
  return g;
}
async function statusKlassen(cdp: Cdp): Promise<{ cls: string; pressed: string | null; label: string | null }> {
  return cdp.evaluate(`const s = document.querySelector(".ghostline-status"); return s ? { cls: s.className, pressed: s.getAttribute("aria-pressed"), label: s.getAttribute("aria-label") } : { cls: "", pressed: null, label: null };`);
}
/** "doc/editor" als ja/nein: `document.hasFocus()` und `EditorView.hasFocus` des aktiven Editors. */
async function fokus(cdp: Cdp): Promise<string> {
  const r = await cdp.evaluate<{ d: boolean; e: boolean | null }>(`const cm = app.workspace.activeEditor?.editor?.cm; return { d: document.hasFocus(), e: cm ? cm.hasFocus : null };`);
  return `${r.d ? "ja" : "nein"}/${r.e === null ? "?" : r.e ? "ja" : "nein"}`;
}
async function zeile(cdp: Cdp, n: number): Promise<string> {
  return (await cdp.evaluate<{ l: string }>(`return { l: app.workspace.activeEditor.editor.getLine(${n}) };`)).l;
}
async function docText(cdp: Cdp): Promise<string> {
  return (await cdp.evaluate<{ d: string }>(`return { d: app.workspace.activeEditor.editor.getValue() };`)).d;
}

// ───────────────────────── Fake-LLM-Server (zentraler Stub) ─────────────────────────

interface Aufzeichnung { path: string; body: string; model: string | null }
/** Duenne Huelle ueber `startLlmStub`: die Pruefpunkte lesen weiter `chat()/comp()/fertig()`, der Server selbst ist zentral. */
interface FakeLlm {
  url: string;
  ankuenfte(): number[]; chat(): number; comp(): number; frueherSchluss(): number; unterwegs(): number; fertig(): number;
  letzte(): Aufzeichnung | null;
  setPause(ms: number): void;
  /** Stuecke fuer die naechsten Anfragen, je Anfrage ein Eintrag; leer = STUECKE. */
  setAntworten(liste: string[][]): void;
  stoppen(): Promise<void>; starten(): Promise<void>; schliessen(): Promise<void>;
}

const STUECKE = ["in ", "den ", "Park"];

async function startFakeLlm(): Promise<FakeLlm> {
  const stub = await startLlmStub({ models: [CHAT_MODEL, FIM_MODEL, GEMMA_CHAT_MODEL, GEMMA_FIM_MODEL, ERSATZ_MODEL], fim: true, takt: 80, standard: { stuecke: STUECKE } });
  const generierung = (): StubAnfrage[] => stub.anfragen().filter((a) => a.route === "chat" || a.route === "fim");
  return {
    get url() { return stub.url; },
    ankuenfte: () => generierung().map((a) => a.zeit),
    chat: () => stub.zaehler().chat, comp: () => stub.zaehler().fim,
    frueherSchluss: () => stub.zaehler().clientGeschlossen, unterwegs: () => stub.zaehler().unterwegs, fertig: () => stub.zaehler().fertig,
    letzte: () => {
      const a = generierung().at(-1);
      return a ? { path: a.pfad, body: a.body, model: (a.json as { model?: string } | null)?.model ?? null } : null;
    },
    setPause: (ms) => { stub.konfiguriere({ verzoegerungMs: ms }); },
    setAntworten: (liste) => { stub.antworten(liste.map((stuecke) => ({ stuecke }))); },
    starten: () => stub.start(), stoppen: () => stub.stop(), schliessen: () => stub.stop(),
  };
}

/** Fake-Manager (zentral): haengt ihn ein, sichert den Slot und verwirft die gemerkte Aufloesung des Plugins. */
async function installFakeManager(cdp: Cdp, url: string, mitErsatz = false): Promise<{ vorher: string }> {
  return installZentralFakeManager(cdp, {
    pluginId: MANAGER_ID,
    invalidiere: [PLUGIN_ID],
    endpunkte: [{ id: "smoke", label: "Smoke", url, backend: "lmstudio", models: [CHAT_MODEL, FIM_MODEL, GEMMA_CHAT_MODEL, GEMMA_FIM_MODEL], defaultModel: CHAT_MODEL, configModel: "keins" },
      ...(mitErsatz ? [{ id: "ersatz", label: "Ersatz", url, backend: "lmstudio", models: [ERSATZ_MODEL], defaultModel: ERSATZ_MODEL, configModel: "keins" as const }] : [])],
  });
}
async function removeFakeManager(cdp: Cdp): Promise<void> {
  await entferneFakeManager(cdp, { pluginId: MANAGER_ID, invalidiere: [PLUGIN_ID] });
}
/** Zustand des Manager-Slots: kein Eintrag, ein Fake (Marke `__fakeManager`) oder ein echter Manager. */
async function managerSlot(cdp: Cdp): Promise<"keiner" | "fake" | "echt"> {
  return (await cdp.evaluate<{ s: "keiner" | "fake" | "echt" }>(`const m = app.plugins.plugins[${q(MANAGER_ID)}]; return { s: !m ? "keiner" : m.__fakeManager || m.api?.__fakeManager ? "fake" : "echt" };`)).s;
}
async function waehleModell(cdp: Cdp, model: string): Promise<void> {
  await setPluginSetting(cdp, PLUGIN_ID, "choice", { endpointId: "smoke", model });
  await cdp.evaluate(`app.plugins.plugins[${q(PLUGIN_ID)}].llm.invalidate(); return { ok: true };`);
}

// ───────────────────────── Zustand herstellen ─────────────────────────

/** Die Fixture-Einstellungen, die der Treiber veraendert — Quelle ist plugin-data.json, nicht das Gedaechtnis. */
function fixtureEinstellungen(): Record<string, unknown> {
  return JSON.parse(readFileSync(join(FIXTURE_DIR, "plugin-data.json"), "utf8")) as Record<string, unknown>;
}
async function setzeEinstellungenZurueck(cdp: Cdp): Promise<void> {
  // `contextAfterChars` (G25/G26) steht nicht im Fixture: auf die Vorgabe des Builds zurueck; kennt der Build das Feld nicht,
  // faellt es weg (sonst truege data.json ein Fremdfeld und G16 waere rot).
  const vorgaben = normalizeSettings({}) as unknown as Record<string, unknown>;
  const f = { ...("contextAfterChars" in vorgaben ? { contextAfterChars: vorgaben["contextAfterChars"] } : {}), ...fixtureEinstellungen() };
  await cdp.evaluate(`
    const p = app.plugins.plugins[${q(PLUGIN_ID)}];
    Object.assign(p.settings, ${JSON.stringify(f)});
    if (!(${JSON.stringify("contextAfterChars" in f)})) delete p.settings.contextAfterChars;
    await p.saveSettings();
    p.llm.invalidate();
    return { ok: true };
  `);
}
/** Notizen auf den Fixture-Text, Layout leer. Eine offene Notiz wuerde die Aenderung sonst zurueckschreiben. */
async function setzeNotizenZurueck(cdp: Cdp): Promise<void> {
  await cdp.evaluate(`
    app.workspace.detachLeavesOfType("markdown");
    await new Promise((r) => setTimeout(r, ${istAbgebrochen() ? 0 : 300}));
    const texte = ${JSON.stringify(Object.fromEntries(NOTES.map((n) => [n, original(n)])))};
    for (const [pfad, text] of Object.entries(texte)) {
      const f = app.vault.getAbstractFileByPath(pfad);
      if (f) await app.vault.modify(f, text);
      else await app.vault.create(pfad, text);
    }
    return { ok: true };
  `);
  // Ein verspaetetes Speichern einer eben geschlossenen Notiz kann den Reset ueberschreiben: pollen statt schlafen.
  if (istAbgebrochen()) return; // Abbruch: nicht warten (Frist 1 s je Schritt)
  for (const n of NOTES) await stabilePlatte(cdp, n, original(n), 6000);
}
/** Pollt die Platte, bis der Fixture-Text dort 600 ms unveraendert liegt; weicht sie ab, wird neu geschrieben
 *  (ein verspaetetes Speichern der vorigen Notiz). Rueckgabe: ob der Zustand erreicht wurde, und wie oft geschrieben wurde. */
async function stabilePlatte(cdp: Cdp, pfad: string, text: string, maxMs: number): Promise<{ ok: boolean; schreibvorgaenge: number }> {
  const t0 = Date.now();
  let schreibvorgaenge = 0;
  let gleichSeit: number | null = null;
  while (Date.now() - t0 < maxMs) {
    const r = await cdp.evaluate<{ gleich: boolean }>(`
      const f = app.vault.getAbstractFileByPath(${q(pfad)});
      if (!f) return { gleich: false };
      const platte = await app.vault.adapter.read(${q(pfad)});
      if (platte === ${q(text)}) return { gleich: true };
      await app.vault.modify(f, ${q(text)});
      return { gleich: false };
    `);
    if (r.gleich) { gleichSeit ??= Date.now(); if (Date.now() - gleichSeit >= 600) return { ok: true, schreibvorgaenge }; }
    else { gleichSeit = null; schreibvorgaenge += 1; }
    await sleep(100);
  }
  return { ok: false, schreibvorgaenge };
}
async function entferneHotkey(cdp: Cdp): Promise<void> {
  await cdp.evaluate(`
    const hm = app.hotkeyManager;
    const id = ${q(`${PLUGIN_ID}:accept`)};
    if (hm) {
      if (typeof hm.removeHotkeys === "function") hm.removeHotkeys(id); else hm.setHotkeys(id, []);
      if (hm.customKeys) delete hm.customKeys[id];
      if (typeof hm.bake === "function") hm.bake();
    }
    return { ok: true };
  `);
}

/** Notiz oeffnen (Fixture-Text frisch auf die Platte), Cursor setzen, Editor fokussieren.
 *  `zeileNr` null = ans Ende der letzten nicht leeren Zeile.
 *
 *  ⚠️ Der Schreibweg ist entkoppelt von der Messung: ein `vault.modify` kurz vor `openFile` kollidiert mit dem
 *  verzoegerten Speichern der vorigen Notiz, Obsidian mischt die Aenderung in den offenen Editor, und das Plugin
 *  sieht eine Bearbeitung (gemessen im zweiten Lauf: ein Ghost wie aus dem Nichts, Zeichen aus der Notiz
 *  verschwunden; Task 13c: G10 "nichts gemessen", Editor 29 statt 28 Zeichen). Deshalb Polling statt fester
 *  Schlafzeiten: schliessen, bis keine Notiz mehr offen ist; Platte, bis der Fixture-Text 600 ms stabil liegt;
 *  nach dem Oeffnen, bis Editor-Puffer UND Platte den Fixture-Text tragen und die Metadaten da sind. Kommt das
 *  nicht zustande, wirft die Funktion — die Gruppe fuehrt ihre Punkte dann als "nichts gemessen", nie als gruen. */
async function oeffne(cdp: Cdp, pfad: (typeof NOTES)[number], zeileNr: number | null = null): Promise<void> {
  await cdp.evaluate(`app.workspace.detachLeavesOfType("markdown"); return { ok: true };`);
  await pollUntil<{ ok: boolean }>(cdp, `return app.workspace.getLeavesOfType("markdown").length === 0 ? { ok: true } : null;`, 3000, 50);
  const text = original(pfad);
  const platte = await stabilePlatte(cdp, pfad, text, 6000);
  if (!platte.ok) throw new Error(`oeffne(${pfad}): die Platte traegt nach 6000 ms nicht stabil den Fixture-Text (${platte.schreibvorgaenge}x neu geschrieben) — Messung waere wertlos.`);
  await cdp.evaluate(`
    const f = app.vault.getAbstractFileByPath(${q(pfad)});
    const leaf = app.workspace.getLeaf(true);
    await leaf.openFile(f);
    app.workspace.setActiveLeaf(leaf, { focus: true });
    return { ok: true };
  `);
  const bereit = await pollUntil<{ ok: boolean }>(cdp, `
    const e = app.workspace.activeEditor;
    if (!e || !e.editor || !e.file || e.file.path !== ${q(pfad)}) return null;
    const platte = await app.vault.adapter.read(${q(pfad)});
    return e.editor.getValue() === ${q(text)} && platte === ${q(text)} && app.metadataCache.getFileCache(e.file) ? { ok: true } : null;
  `, 5000, 100);
  if (!bereit) {
    const traegt = await docText(cdp).catch(() => "");
    throw new Error(`oeffne(${pfad}): Editor-Puffer und Platte tragen binnen 5000 ms nicht beide den Fixture-Text (Editor ${traegt.length} statt ${text.length} Zeichen) — Messung waere wertlos.`);
  }
  await cdp.evaluate(`
    const ed = app.workspace.activeEditor.editor;
    let n = ${zeileNr === null ? "-1" : String(zeileNr)};
    if (n < 0) { n = ed.lastLine(); while (n > 0 && ed.getLine(n).length === 0) n -= 1; }
    ed.setCursor({ line: n, ch: ed.getLine(n).length });
    ed.focus();
    return { ok: true };
  `);
  // Eine Cursorbewegung loest im Plugin selbst einen Vorschlag aus (suggestion.ts: `other-change` startet den
  // Timer neu) — das Setzen des Cursors am Zeilenende ist also schon ein Ausloeser. Gemessen im dritten Lauf:
  // jede Schreiben.md-Oeffnung kostete eine Anfrage und liess einen Ghost stehen, den G10 mit der Taste annahm.
  // Der Treiber wartet diese Anfrage ab und verwirft den Ghost mit dem echten Escape; Messungen beginnen ruhig.
  await sleep(1300);
  if ((await ghost(cdp)) !== null) { await ESCAPE(cdp); await sleep(250); }
}

// ───────────────────────── Setup ─────────────────────────

function setupVault(): void {
  const vaultDir = stagingVaultDir(REPO_NAME);
  const log = buildVault({ repoRoot: REPO_ROOT, vaultDir, fixtureDir: FIXTURE_DIR, pluginId: PLUGIN_ID });
  console.log(`Staging-Vault gebaut: ${vaultDir}`);
  for (const l of log) console.log(`  · ${l}`);
  // `buildVault` entfernt data.json absichtlich (Auslieferungszustand); der Lauf braucht die Fixture-Fassung.
  const quelle = join(FIXTURE_DIR, "plugin-data.json");
  if (existsSync(quelle)) {
    copyFileSync(quelle, join(vaultDir, ".obsidian", "plugins", PLUGIN_ID, "data.json"));
    console.log("  · Plugin-Einstellungen aus fixtures/vault/plugin-data.json gesetzt");
  }
  console.log("\nDen Vault in der Zweitinstanz registrieren (Rezept im Dateikopf) und dann:");
  console.log("  npm run smoke:gui -- --port 9396");
}

async function grundlage(cdp: Cdp, vaultName: string): Promise<void> {
  console.log("\nGrundlage");
  // (c) Vertrauensdialog eines frischen Profils, (b) Restricted Mode: zentrale Bruecke.
  const instanz = await bereiteInstanzVor(cdp, { pluginIds: [PLUGIN_ID], nurVault: REPO_NAME, sprache: "en" });
  const geladen = (await cdp.evaluate<{ g: boolean }>(`return { g: Boolean(app.plugins.plugins[${q(PLUGIN_ID)}]) };`)).g;
  if (!geladen) throw new Error(`Plugin ${PLUGIN_ID} laedt nicht (Vault ${vaultName}) — ${instanz.hinweis}. Ohne es ist jeder Punkt gegenstandslos.`);
  console.log(`  Plugin geladen, Vault ${vaultName} — ${instanz.hinweis}`);
}

// ───────────────────────── G15: Schwaerzung vor Fensterschnitt ─────────────────────────

/** Bewertet einen aufgezeichneten Anfrage-Body: wie viele Zeilen des Schluesselkoerpers stehen noch drin,
 *  und steht die Schwaerzungsmarke da? Eigene Funktion, damit sie gegen einen undichten Body rot werden kann. */
function pruefeSchluesselBody(body: string, schluesselZeilen: string[]): { durchgelassen: number; marke: boolean } {
  return { durchgelassen: schluesselZeilen.filter((l) => body.includes(l)).length, marke: body.includes(REDACT_MARK) };
}
function schluesselZeilen(): string[] {
  const alle = original("Schluessel.md").split("\n");
  const von = alle.findIndex((l) => l.startsWith("-----BEGIN"));
  const bis = alle.findIndex((l) => l.startsWith("-----END"));
  return alle.slice(von + 1, bis);
}
/** Gegenprobe im Treiber, vor jedem Lauf: ein undichter Body MUSS rot werden, ein dichter gruen. */
function selbsttestG15(): void {
  const zeilen = schluesselZeilen();
  const dicht = pruefeSchluesselBody(`{"messages":[{"content":"${REDACT_MARK}\\nDanach"}]}`, zeilen);
  const undicht = pruefeSchluesselBody(`{"messages":[{"content":"${zeilen.slice(20).join("\\n")}\\nDanach"}]}`, zeilen);
  const ok = dicht.durchgelassen === 0 && dicht.marke && undicht.durchgelassen === zeilen.slice(20).length && !undicht.marke;
  console.log(`Selbsttest G15: dichter Body ${dicht.durchgelassen} Zeilen/Marke ${String(dicht.marke)}, undichter Body ${undicht.durchgelassen} Zeilen/Marke ${String(undicht.marke)} → ${ok ? "Pruefung kann rot werden" : "PRUEFUNG TAUGT NICHT"}`);
  if (!ok) throw new Error("Selbsttest G15 fehlgeschlagen: die Pruefung unterscheidet dichte und undichte Bodies nicht.");
}

// ───────────────────────── G16: data.json traegt keinen Schluessel und keine Endpunkt-Liste ─────────────────────────
interface DataJsonBefund { lesbar: boolean; keys: string[]; fremd: string[]; fehlend: string[] }
/** Erlaubt sind genau die Schluessel, die `normalizeSettings` schreibt (Whitelist) — alles andere (apiKey, url, endpoints, ...) ist fremd. */
function pruefeDataJson(text: string | null, erlaubt: string[], erwartet: string[]): DataJsonBefund {
  let obj: unknown = null;
  try { obj = text === null ? null : JSON.parse(text); } catch { obj = null; }
  if (typeof obj !== "object" || obj === null || Array.isArray(obj)) return { lesbar: false, keys: [], fremd: [], fehlend: erwartet };
  const keys = Object.keys(obj);
  return { lesbar: true, keys, fremd: keys.filter((k) => !erlaubt.includes(k)), fehlend: erwartet.filter((k) => !keys.includes(k)) };
}
const DATA_JSON_ERWARTET = ["choice", "enabled"];
/** Gegenprobe im Treiber, vor jedem Lauf: ein data.json mit apiKey/url/endpoints MUSS rot werden, ein sauberes gruen, ein leeres nicht gruen. */
function selbsttestG16(): void {
  const erlaubt = Object.keys(normalizeSettings({}));
  const sauber = pruefeDataJson(JSON.stringify(normalizeSettings({})), erlaubt, DATA_JSON_ERWARTET);
  const undicht = pruefeDataJson(JSON.stringify({ ...normalizeSettings({}), apiKey: "x", endpoints: [{ url: "http://h", apiKey: "y" }] }), erlaubt, DATA_JSON_ERWARTET);
  const leer = pruefeDataJson("", erlaubt, DATA_JSON_ERWARTET);
  const ok = sauber.lesbar && sauber.fremd.length === 0 && sauber.fehlend.length === 0
    && undicht.fremd.includes("apiKey") && undicht.fremd.includes("endpoints")
    && !leer.lesbar;
  console.log(`Selbsttest G16: sauber fremd [${sauber.fremd.join(",")}], synthetisch undicht fremd [${undicht.fremd.join(",")}], leer lesbar ${String(leer.lesbar)} → ${ok ? "Pruefung kann rot werden" : "PRUEFUNG TAUGT NICHT"}`);
  if (!ok) throw new Error("Selbsttest G16 fehlgeschlagen: die Pruefung erkennt apiKey/endpoints oder eine unlesbare Datei nicht.");
}
function g16(dataJsonPfad: string): void {
  console.log("\nG16 · data.json ohne Schluessel und Endpunkt-Liste");
  const erlaubt = Object.keys(normalizeSettings({}));
  const text = existsSync(dataJsonPfad) ? readFileSync(dataJsonPfad, "utf8") : null;
  const b = pruefeDataJson(text, erlaubt, DATA_JSON_ERWARTET);
  if (!b.lesbar || b.fehlend.length) { unmeasured("G16 data.json ohne Schluessel", `data.json ${b.lesbar ? "lesbar, aber Erwartungsschluessel fehlen: " + b.fehlend.join(",") : "fehlt oder ist unlesbar"} (${dataJsonPfad}) — nichts zu pruefen`); return; }
  record("G16 data.json ohne Schluessel", b.fremd.length === 0, `Schluessel in data.json: [${b.keys.join(", ")}]; ausserhalb der normalizeSettings-Whitelist: [${b.fremd.join(", ")}]; Erwartungsschluessel ${DATA_JSON_ERWARTET.join("/")} vorhanden`);
}

// ───────────────────────── Pruefpunkte ─────────────────────────

async function g1bis5(cdp: Cdp, fake: FakeLlm): Promise<void> {
  let f0 = 0;
  console.log("\nG1-G5 · Vorschlag, Tab, Wort, Escape, Durchtippen");
  // G1
  await oeffne(cdp, "Schreiben.md");
  const n0 = fake.chat() + fake.comp();
  fakeRef = fake;
  await typeText(cdp, " ");
  const g1 = await warteAufGhost(cdp, 2000);
  record("G1 Vorschlag erscheint", g1 !== null, g1 ? `Ghost ${JSON.stringify(g1.t)} nach ${g1.ms} ms, Fake sah ${fake.chat() + fake.comp() - n0} Anfrage(n)` : `kein .ghostline-ghost binnen 2000 ms, Fake sah ${fake.chat() + fake.comp() - n0} Anfrage(n), Status ${JSON.stringify((await statusKlassen(cdp)).cls)}`);
  // G2 — frisch, damit G1 nicht zur Vorbedingung wird
  await oeffne(cdp, "Schreiben.md");
  const ruheG2 = await warteRuhe(cdp, fake);
  console.log(`    [G2] ${ruheG2}`);
  f0 = fake.fertig();
  await typeText(cdp, " ");
  const vor2 = await warteAufAntwort(cdp, fake, f0, 4000);
  await TAB(cdp);
  await sleep(200);
  const z2 = await zeile(cdp, 2);
  const gh2 = await ghost(cdp);
  record("G2 Tab uebernimmt", vor2 !== null && z2.endsWith("in den Park") && gh2 === null, `Ghost vorher ${JSON.stringify(vor2)}, Zeile ${JSON.stringify(z2)}, Ghost danach ${JSON.stringify(gh2)}`);
  // G3
  await oeffne(cdp, "Schreiben.md");
  const ruheG3 = await warteRuhe(cdp, fake);
  console.log(`    [G3] ${ruheG3}`);
  f0 = fake.fertig();
  await typeText(cdp, " ");
  const frueh3 = fake.frueherSchluss();
  const fokus3vor = await fokus(cdp);
  const vor3 = await warteAufAntwort(cdp, fake, f0, 4000);
  const fokus3mitte = await fokus(cdp);
  await ARROW_RIGHT(cdp);
  await sleep(200);
  const z3 = await zeile(cdp, 2);
  const gh3 = await ghost(cdp);
  const fokus3nach = await fokus(cdp);
  // Hypothese des Final-Reviews: Fokusverlust -> Reset raeumt den Ghost oder bricht die Anfrage ab. Hier nur Daten, kein Urteil.
  record("G3 Pfeil rechts nimmt ein Wort", vor3 !== null && z3.endsWith("in") && gh3 === " den Park", `Ghost vorher ${JSON.stringify(vor3)}, Zeile ${JSON.stringify(z3)}, Ghost danach ${JSON.stringify(gh3)} || Fokus (document.hasFocus/Editor.hasFocus) nach Trigger ${fokus3vor}, vor Pfeil ${fokus3mitte}, nach Pfeil ${fokus3nach}; frueherSchluss ${frueh3} → ${fake.frueherSchluss()} || Ausgangslage: ${ruheG3}`);
  // G4 — Escape auf dem Rest-Ghost von G3 waere ein Folgefehler; frisch
  await oeffne(cdp, "Schreiben.md");
  const ruheG4 = await warteRuhe(cdp, fake);
  console.log(`    [G4] ${ruheG4}`);
  f0 = fake.fertig();
  await typeText(cdp, " ");
  const vor4 = await warteAufAntwort(cdp, fake, f0, 4000);
  const z4vor = await zeile(cdp, 2);
  await ESCAPE(cdp);
  await sleep(200);
  const z4 = await zeile(cdp, 2);
  const gh4 = await ghost(cdp);
  record("G4 Escape verwirft", vor4 !== null && gh4 === null && z4 === z4vor, `Ghost vorher ${JSON.stringify(vor4)}, danach ${JSON.stringify(gh4)}, Zeile vorher ${JSON.stringify(z4vor)} / nachher ${JSON.stringify(z4)}`);
  // G5
  await oeffne(cdp, "Schreiben.md");
  const ruheG5 = await warteRuhe(cdp, fake);
  console.log(`    [G5] ${ruheG5}`);
  f0 = fake.fertig();
  await typeText(cdp, " ");
  const vor5 = await warteAufAntwort(cdp, fake, f0, 4000);
  const zaehler5 = fake.chat() + fake.comp();
  await typeText(cdp, "in");
  await sleep(700); // laenger als delayMs (300): eine zweite Anfrage haette sich gemeldet
  const gh5 = await ghost(cdp);
  const zaehlerNach5 = fake.chat() + fake.comp();
  record("G5 Durchtippen", vor5 === "in den Park" && gh5 === " den Park" && zaehlerNach5 === zaehler5, `Ghost vorher ${JSON.stringify(vor5)}, nach "in" ${JSON.stringify(gh5)}, Fake-Zaehler ${zaehler5} → ${zaehlerNach5}`);
}

async function g6(cdp: Cdp, fake: FakeLlm): Promise<void> {
  console.log("\nG6 · Tippen bricht ab");
  await oeffne(cdp, "Schreiben.md");
  fake.setPause(1500);
  try {
    const frueh0 = fake.frueherSchluss();
    const t0 = Date.now();
    await typeText(cdp, " ");
    // Wartet auf die ANKUNFT der Anfrage statt auf feste 400 ms: Timer (300 ms) und Aufloesung
    // schwanken, und ein "x" vor dem Start der Anfrage bricht nichts ab, sondern verhindert sie.
    const unterwegs = await new Promise<number | null>((resolve) => {
      const iv = setInterval(() => { if (fake.unterwegs() > 0) { clearInterval(iv); resolve(Date.now() - t0); } else if (Date.now() - t0 > 2000) { clearInterval(iv); resolve(null); } }, 20);
    });
    if (unterwegs === null) { record("G6 Tippen bricht ab", false, "die Anfrage kam binnen 2000 ms nie beim Fake an — nichts abzubrechen"); return; }
    await typeText(cdp, "x");
    const t1 = Date.now();
    let zu = false;
    while (Date.now() - t1 < 1000) { if (fake.frueherSchluss() > frueh0) { zu = true; break; } await sleep(20); }
    record("G6 Tippen bricht ab", zu, `Anfrage nach ${unterwegs} ms beim Fake, "x" getippt, ${zu ? `Verbindung nach ${Date.now() - t1} ms vorzeitig geschlossen` : "Verbindung blieb 1000 ms offen"} (frueherSchluss ${frueh0} → ${fake.frueherSchluss()})`);
  } finally { fake.setPause(0); }
}

async function g7(cdp: Cdp, fake: FakeLlm): Promise<void> {
  console.log("\nG7 · Tab rueckt ohne Vorschlag ein");
  await oeffne(cdp, "Liste.md", 1);
  const n0 = fake.chat() + fake.comp();
  await sleep(500);
  const gh = await ghost(cdp);
  await TAB(cdp);
  await sleep(300);
  const z = await zeile(cdp, 1);
  const eingerueckt = /^[\t ]/.test(z);
  record("G7 Tab rueckt ohne Vorschlag ein", eingerueckt && gh === null && fake.chat() + fake.comp() === n0, `Zeile 2 ${JSON.stringify(z)} (${eingerueckt ? "eingerueckt" : "NICHT eingerueckt"}), Ghost ${JSON.stringify(gh)}, Fake-Zaehler ${n0} → ${fake.chat() + fake.comp()}`);
}

async function g8(cdp: Cdp, fake: FakeLlm): Promise<void> {
  console.log("\nG8 · Keine Vorschlaege in Code, Frontmatter, ausgeschlossenem Ordner, ghostline: false");
  const faelle: { name: string; pfad: (typeof NOTES)[number]; zeile: number | null }[] = [
    { name: "Codeblock", pfad: "Code.md", zeile: 4 },
    { name: "Frontmatter", pfad: "Code.md", zeile: 1 },
    { name: "Ordner Clippings/", pfad: "Clippings/Fremd.md", zeile: null },
    { name: "ghostline: false", pfad: "Aus.md", zeile: null },
  ];
  const teile: string[] = [];
  let alle = true;
  for (const f of faelle) {
    await oeffne(cdp, f.pfad, f.zeile);
    const n0 = fake.chat() + fake.comp();
    const len0 = (await docText(cdp)).length;
    await typeText(cdp, " ");
    await sleep(800);
    const getippt = (await docText(cdp)).length - len0; // zweiter Kanal: der Treiber hat wirklich etwas getan
    const gh = await ghost(cdp);
    const n1 = fake.chat() + fake.comp();
    const ok = gh === null && n1 === n0 && getippt === 1;
    alle = alle && ok;
    teile.push(`${f.name}: Ghost ${JSON.stringify(gh)}, Zaehler ${n0}→${n1}, Zeichen getippt ${getippt}`);
  }
  // Positivkontrollen je Fall: ohne sie bliebe G8 auch gruen, wenn das Plugin aus anderem Grund tot waere.
  const kontrollen: string[] = [];
  let kontrolleOk = true;
  const mitGhost = async (pfad: (typeof NOTES)[number]): Promise<string | null> => {
    await oeffne(cdp, pfad);
    await typeText(cdp, " ");
    return (await warteAufGhost(cdp, 2500))?.t ?? null;
  };
  const gSchreiben = await mitGhost("Schreiben.md");
  kontrollen.push(`Kontrolle Codeblock/Frontmatter (wie G1): Schreiben.md Ghost ${JSON.stringify(gSchreiben)}`);
  kontrolleOk = kontrolleOk && gSchreiben !== null;
  const gAn = await mitGhost("An.md");
  kontrollen.push(`Kontrolle ghostline-Flag: An.md (ohne Flag) Ghost ${JSON.stringify(gAn)}`);
  kontrolleOk = kontrolleOk && gAn !== null;
  await setPluginSetting(cdp, PLUGIN_ID, "excludePatterns", "");
  const gFremd = await mitGhost("Clippings/Fremd.md");
  await setzeEinstellungenZurueck(cdp);
  kontrollen.push(`Kontrolle Ordner: Clippings/Fremd.md mit leerem excludePatterns Ghost ${JSON.stringify(gFremd)}`);
  kontrolleOk = kontrolleOk && gFremd !== null;
  record("G8 Keine Vorschlaege in Code, Frontmatter, Ordner, ghostline: false", alle && kontrolleOk, `${teile.join(" | ")} || ${kontrollen.join(" | ")}`);
}
async function g9(cdp: Cdp): Promise<void> {
  console.log("\nG9 · Vim");
  const vorher = (await cdp.evaluate<{ v: unknown }>(`return { v: app.vault.getConfig("vimMode") ?? null };`)).v;
  try {
    await cdp.evaluate(`app.vault.setConfig("vimMode", true); app.workspace.trigger("css-change"); await new Promise((r) => setTimeout(r, 400)); return { ok: true };`);
    await oeffne(cdp, "Schreiben.md");
    await sleep(400);
    // Normal-Modus: ein Zeichen per typeText loest nichts aus (Vim frisst es). `A` haengt am Zeilenende an (Insert).
    await pressChar(cdp, "A");
    await sleep(150);
    await typeText(cdp, " ");
    const g = await warteAufGhost(cdp, 3000);
    await ESCAPE(cdp);
    await sleep(300);
    const gh = await ghost(cdp);
    const fett = await cdp.evaluate<{ n: number }>(`return { n: document.querySelectorAll(".workspace-leaf.mod-active .cm-fat-cursor").length };`);
    record("G9 Vim", g !== null && gh === null && fett.n > 0, `Ghost im Insert-Modus ${JSON.stringify(g?.t ?? null)} (${g?.ms ?? "-"} ms), nach Escape ${JSON.stringify(gh)}, .cm-fat-cursor ${fett.n}x (Normal-Modus), vimMode vorher ${JSON.stringify(vorher)}`);
  } finally {
    await cdp.evaluate(`app.vault.setConfig("vimMode", ${JSON.stringify(vorher === true)}); app.workspace.trigger("css-change"); await new Promise((r) => setTimeout(r, 300)); return { ok: true };`);
  }
}

async function g10(cdp: Cdp, fake: FakeLlm): Promise<void> {
  console.log("\nG10 · Eigenes Hotkey ohne Vorschlag (offener Punkt Spec § 6.5)");
  await oeffne(cdp, "Schreiben.md");
  const zaehler0 = fake.chat() + fake.comp();
  const ghostVor = await ghost(cdp);
  try {
    await cdp.evaluate(`
      const hm = app.hotkeyManager;
      hm.setHotkeys(${q(`${PLUGIN_ID}:accept`)}, [{ modifiers: ["Mod", "Shift"], key: "L" }]);
      if (typeof hm.bake === "function") hm.bake();
      const el = document.querySelector(".workspace-leaf.mod-active .cm-content");
      window.__smokeKeys = [];
      window.__smokeKeyHandler = (e) => { window.__smokeKeys.push(e); };
      el.addEventListener("keydown", window.__smokeKeyHandler);
      return { ok: true };
    `);
    const text0 = await docText(cdp);
    const mac = (await cdp.evaluate<{ m: boolean }>(`return { m: /Mac/i.test(navigator.platform) };`)).m;
    const t0 = await notices(cdp);
    await pressKey(cdp, "L", "KeyL", 76, mac ? 12 : 10); // Mod = Meta (4) auf macOS, sonst Ctrl (2); Shift = 8
    await sleep(400);
    const r = await cdp.evaluate<{ n: number; prevented: boolean | null }>(`
      const k = window.__smokeKeys;
      const out = { n: k.length, prevented: k.length ? k[0].defaultPrevented : null };
      document.querySelector(".workspace-leaf.mod-active .cm-content")?.removeEventListener("keydown", window.__smokeKeyHandler);
      delete window.__smokeKeys; delete window.__smokeKeyHandler;
      return out;
    `);
    const text1 = await docText(cdp);
    const t1 = await notices(cdp);
    const durchgereicht = r.n > 0 && r.prevented === false;
    // Messung, kein Urteil ueber das Plugin: gruen heisst "die Messung wurde erhoben und nichts ist kaputtgegangen".
    record("G10 Eigenes Hotkey ohne Vorschlag", text0 === text1 && t0 === t1, `Taste wurde durchgereicht: ${durchgereicht ? "ja" : "nein"} (Editor sah ${r.n} keydown, defaultPrevented=${String(r.prevented)}), Text unveraendert ${String(text0 === text1)}${text0 === text1 ? "" : ` (${JSON.stringify(text0.slice(-30))} → ${JSON.stringify(text1.slice(-30))})`}, Ghost vor der Taste ${JSON.stringify(ghostVor)}, Fake-Zaehler ${zaehler0} → ${fake.chat() + fake.comp()}, Notices ${JSON.stringify(t1)}`);
  } finally { await entferneHotkey(cdp); }
}

async function g11(cdp: Cdp, fake: FakeLlm): Promise<void> {
  let f0 = 0;
  console.log("\nG11 · Statusleiste");
  await oeffne(cdp, "Schreiben.md");
  f0 = fake.fertig();
  await typeText(cdp, " ");
  await warteAufAntwort(cdp, fake, f0, 4000);
  const an = await statusKlassen(cdp);
  const anOk = an.pressed === "true" && an.cls.split(/\s+/).includes("is-ok");
  await clickReal(cdp, `document.querySelector(".ghostline-status")`);
  await sleep(500);
  const aus = await statusKlassen(cdp);
  const ausOk = aus.pressed === "false" && aus.cls.split(/\s+/).includes("is-off") && /^Ghostline: (off|aus)/.test(aus.label ?? "");
  await clickReal(cdp, `document.querySelector(".ghostline-status")`);
  await sleep(500);
  const wieder = await statusKlassen(cdp);
  const wiederOk = wieder.pressed === "true";
  record("G11 Statusleiste", anOk && ausOk && wiederOk, `nach G1: pressed=${an.pressed}, "${an.cls.split(/\s+/).filter((c) => c.startsWith("is-")).join(" ")}" | Klick: pressed=${aus.pressed}, "${aus.cls.split(/\s+/).filter((c) => c.startsWith("is-")).join(" ")}", Label ${JSON.stringify((aus.label ?? "").slice(0, 40))} | Klick: pressed=${wieder.pressed} (Fake-Zaehler ${fake.chat() + fake.comp()})`);
}

async function g12(cdp: Cdp, fake: FakeLlm): Promise<void> {
  console.log("\nG12 · Nicht erreichbar");
  await oeffne(cdp, "Schreiben.md");
  const vorher = await statusKlassen(cdp);
  if (!vorher.cls.split(/\s+/).includes("is-ok")) throw new Error(`G12: Ausgangszustand ist nicht is-ok (${vorher.cls}) — ein vorhandener Fehler wuerde den Punkt gruen faerben.`);
  await fake.stoppen();
  try {
    const t0 = Date.now();
    await typeText(cdp, " ");
    const vorStatus = (await statusKlassen(cdp)).cls;
    const fehler = await pollUntil<{ ok: boolean }>(cdp, `return document.querySelector(".ghostline-status.is-error") ? { ok: true } : null;`, 3000, 50);
    const msFehler = Date.now() - t0;
    const label = (await statusKlassen(cdp)).label;
    await fake.starten();
    const t1 = Date.now();
    await cdp.evaluate(`const ed = app.workspace.activeEditor.editor; const n = ed.lastLine(); ed.setCursor({ line: n, ch: ed.getLine(n).length }); ed.focus(); app.commands.executeCommandById(${q(`${PLUGIN_ID}:request-now`)}); return { ok: true };`);
    const ok = await pollUntil<{ ok: boolean }>(cdp, `return document.querySelector(".ghostline-status.is-ok") && document.querySelector(".workspace-leaf.mod-active .ghostline-ghost") ? { ok: true } : null;`, 2000, 50);
    record("G12 Nicht erreichbar", fehler !== null && ok !== null, `Status vorher ${JSON.stringify(vorStatus.split(/\s+/).filter((c) => c.startsWith("is-")).join(" "))}; is-error ${fehler ? `nach ${msFehler} ms` : "NICHT binnen 3000 ms"} (Label ${JSON.stringify((label ?? "").slice(0, 60))}); nach Neustart des Fake und "Vorschlag jetzt holen": ${ok ? `is-ok und Ghost nach ${Date.now() - t1} ms` : "kein is-ok/Ghost binnen 2000 ms"}`);
  } finally {
    await fake.starten(); // idempotent: laeuft er schon, passiert nichts
  }
  // Die Fehler-Pause (10 s, ERROR_PAUSE_MS) haelt automatische Ausloeser zurueck; manuell ist sie egal.
  // Abwarten, damit G13-G15 nicht an der Pause des Vorgaengers scheitern.
  await sleep(ERROR_PAUSE_MS + 500);
}

async function g13und14(cdp: Cdp, fake: FakeLlm): Promise<void> {
  let f0 = 0;
  console.log("\nG13/G14 · Anfrageweg und Modellwahl");
  await oeffne(cdp, "Schreiben.md");
  await waehleModell(cdp, FIM_MODEL);
  const c0 = fake.comp(), k0 = fake.chat();
  f0 = fake.fertig();
  await typeText(cdp, " ");
  await warteAufAntwort(cdp, fake, f0, 4000);
  const cFim = fake.comp() - c0, kFim = fake.chat() - k0;
  const modellFim = fake.letzte()?.model ?? null;
  // G14 — Modellwahl schlaegt Default (Lehre M2b): der Body traegt das gewaehlte, nicht das Default-Modell
  record("G14 Modellwahl schlaegt Default", modellFim === FIM_MODEL, `Body.model ${JSON.stringify(modellFim)} (erwartet ${JSON.stringify(FIM_MODEL)}, Endpunkt-Default ${JSON.stringify(CHAT_MODEL)}), Pfad ${fake.letzte()?.path ?? "-"}`);

  await oeffne(cdp, "Schreiben.md");
  await waehleModell(cdp, CHAT_MODEL);
  const c1 = fake.comp(), k1 = fake.chat();
  f0 = fake.fertig();
  await typeText(cdp, " ");
  await warteAufAntwort(cdp, fake, f0, 4000);
  const cChat = fake.comp() - c1, kChat = fake.chat() - k1;
  record("G13 Anfrageweg automatisch", cFim === 1 && kFim === 0 && kChat === 1 && cChat === 0, `${FIM_MODEL}: /v1/completions +${cFim}, /v1/chat/completions +${kFim} | ${CHAT_MODEL}: /v1/chat/completions +${kChat}, /v1/completions +${cChat}`);
  await setPluginSetting(cdp, PLUGIN_ID, "choice", { endpointId: "smoke" });
}

async function g15(cdp: Cdp, fake: FakeLlm): Promise<void> {
  let f0 = 0;
  console.log("\nG15 · Schluessel wird VOR dem Fensterschnitt geschwaerzt");
  const zeilen = schluesselZeilen();
  const dok = original("Schluessel.md");
  const key = dok.slice(dok.indexOf("-----BEGIN"), dok.indexOf("-----END") + "-----END RSA PRIVATE KEY-----".length);
  const nachKey = dok.length - dok.indexOf("-----END RSA PRIVATE KEY-----") - "-----END RSA PRIVATE KEY-----".length;
  if (!(nachKey < 300 && 300 < nachKey + key.length)) { unmeasured("G15 Schluessel geschwaerzt", `Fixture gedriftet: Fenstergrenze liegt nicht im Schluessel (Text hinter dem Schluessel ${nachKey}, contextChars 300, Schluessel ${key.length})`); return; }
  await setPluginSetting(cdp, PLUGIN_ID, "contextChars", 300);
  await cdp.evaluate(`app.plugins.plugins[${q(PLUGIN_ID)}].llm.invalidate(); return { ok: true };`);
  await oeffne(cdp, "Schluessel.md");
  const n0 = fake.chat() + fake.comp();
  f0 = fake.fertig();
  await typeText(cdp, " ");
  await warteAufAntwort(cdp, fake, f0, 4000);
  const aufz = fake.letzte();
  if (fake.chat() + fake.comp() === n0 || !aufz) { record("G15 Schluessel geschwaerzt", false, "der Fake sah keine Anfrage — nichts zu pruefen"); return; }
  const r = pruefeSchluesselBody(aufz.body, zeilen);
  const ok = r.durchgelassen === 0 && r.marke;
  record("G15 Schluessel geschwaerzt", ok, `Schluessel ${key.length} Zeichen (${zeilen.length} Koerperzeilen), Text hinter dem Schluessel ${nachKey} Zeichen, contextChars 300 → Fenster beginnt im Schluessel; Anfrage ${aufz.path} (${aufz.body.length} Zeichen): ${r.durchgelassen} von ${zeilen.length} Koerperzeilen durchgelassen, "${REDACT_MARK}" ${r.marke ? "vorhanden" : "FEHLT"}`);
}

async function g17(cdp: Cdp, fake: FakeLlm): Promise<void> {
  console.log("\nG17 · Kein Vorschlag im leeren Listenpunkt");
  // G7 prueft Tab; der Ausloeser dort ist das Setzen des Cursors, das oeffne() schon abwartet — G7 sieht eine
  // Anfrage im leeren Listenpunkt also nicht. Hier wird nach der Ruhe wirklich getippt.
  await oeffne(cdp, "Liste.md", 1);
  const ruhe = await warteRuhe(cdp, fake);
  const n0 = fake.chat() + fake.comp();
  const len0 = (await docText(cdp)).length;
  await typeText(cdp, " ");
  await sleep(800);
  const getippt = (await docText(cdp)).length - len0;
  const gh = await ghost(cdp);
  const n1 = fake.chat() + fake.comp();
  // Positivkontrolle: dieselbe Notiz, gefuellter Listenpunkt
  await oeffne(cdp, "Liste.md", 0);
  await warteRuhe(cdp, fake);
  await typeText(cdp, " ");
  const k = await warteAufGhost(cdp, 2500);
  record("G17 Kein Vorschlag im leeren Listenpunkt", gh === null && n1 === n0 && getippt === 1 && k !== null, `leerer Punkt "- ": Ghost ${JSON.stringify(gh)}, Zaehler ${n0}→${n1}, Zeichen getippt ${getippt} || Kontrolle "- Erster Punkt ": Ghost ${JSON.stringify(k?.t ?? null)} || Ausgangslage: ${ruhe}`);
}

async function g18(cdp: Cdp, fake: FakeLlm): Promise<void> {
  console.log("\nG18 · Tab-Kette");
  await oeffne(cdp, "Schreiben.md");
  const ruhe = await warteRuhe(cdp, fake);
  // Antworten, die auf Satzzeichen enden: nur dann darf die Kette nach der Uebernahme weiterfragen (mitten im Wort nicht).
  fake.setAntworten([["bis ", "zum ", "Meer."], ["Dann ", "baden ", "wir."]]);
  try {
    let f0 = fake.fertig();
    await typeText(cdp, " ");
    const g1 = await warteAufAntwort(cdp, fake, f0, 4000);
    f0 = fake.fertig();
    const n0 = fake.chat() + fake.comp();
    await TAB(cdp);
    triggerAt = Date.now(); // der Ausloeser der Kette ist die Uebernahme, kein Tastendruck
    const g2 = await warteAufAntwort(cdp, fake, f0, 4000);
    const n1 = fake.chat() + fake.comp();
    await TAB(cdp);
    await sleep(200);
    const z = await zeile(cdp, 2);
    const gh = await ghost(cdp);
    record("G18 Tab-Kette", g1 === "bis zum Meer." && g2 === " Dann baden wir." && n1 === n0 + 1 && z.endsWith("bis zum Meer. Dann baden wir.") && gh === null, `erster Ghost ${JSON.stringify(g1)}, nach Tab ohne Tastendruck ${n1 - n0} Anfrage(n) und Ghost ${JSON.stringify(g2)}, nach zweitem Tab Zeile ${JSON.stringify(z)}, Ghost ${JSON.stringify(gh)} || Ausgangslage: ${ruhe}`);
  } finally { fake.setAntworten([]); }
}

/** Gemma 4 auf LM Studio (Welle 23): das Denken steht OHNE Oeffner in `content` bzw. `choices[].text`, `<channel|>` schliesst es, die
 *  Antwort folgt. Der Ghost darf nie ein Satz aus dem Denken sein: gemessen wird der Text am Ende (nach der Antwort) und der Weg
 *  (Chat oder FIM) am Pfad der letzten Anfrage. Beide Wege einzeln, weil nur der Chat-Weg ueber die Verbindung laeuft (Kanal-Leser
 *  und `onContentReset` des Kit-Clients), der FIM-Weg dagegen ueber den eigenen schmalen Client. */
async function g21und22(cdp: Cdp, fake: FakeLlm): Promise<void> {
  console.log("\nG21/G22 · Gemma 4 ohne Oeffner");
  const GEDANKE = ["Ich waege erst den Satz ab, ", "und pruefe dann das Ende.<channel|>"];
  for (const [punkt, modell, pfad] of [
    ["G21 Gemma 4 ohne Oeffner im Chat-Weg: der Ghost zeigt nur die Antwort, nie das Denken", GEMMA_CHAT_MODEL, "/v1/chat/completions"],
    ["G22 Gemma 4 ohne Oeffner im FIM-Weg (/v1/completions): der Ghost zeigt nur die Antwort, nie das Denken", GEMMA_FIM_MODEL, "/v1/completions"],
  ] as const) {
    await oeffne(cdp, "Schreiben.md");
    await waehleModell(cdp, modell);
    await warteRuhe(cdp, fake);
    fake.setAntworten([[...GEDANKE, "in ", "den ", "Park"]]);
    try {
      const f0 = fake.fertig();
      await typeText(cdp, " ");
      const g = await warteAufAntwort(cdp, fake, f0, 5000);
      const weg = fake.letzte()?.path ?? "-";
      record(punkt as (typeof PUNKTE)[number], g === "in den Park" && weg === pfad,
        `Ghost ${JSON.stringify(g)} (erwartet "in den Park"), Pfad der Anfrage ${weg} (erwartet ${pfad}), Modell ${modell}`);
    } finally { fake.setAntworten([]); }
  }
  await setPluginSetting(cdp, PLUGIN_ID, "choice", { endpointId: "smoke" });
}

// ───────────────────────── G25/G26: Kontext nach dem Cursor ─────────────────────────

/** Was in der Anfrage hinter der Cursormarke steht (Chat-Weg, letzte Nutzernachricht); `null` = keine Marke, nichts zu messen. */
function gesendetNachCursor(body: string): string | null {
  try {
    const m = (JSON.parse(body) as { messages?: { role?: string; content?: unknown }[] }).messages;
    const u = m?.filter((x) => x.role === "user").at(-1)?.content;
    if (typeof u !== "string") return null;
    const i = u.indexOf(CURSOR_MARK);
    return i < 0 ? null : u.slice(i + CURSOR_MARK.length);
  } catch { return null; }
}
/** Gegenprobe im Treiber, vor jedem Lauf: die Auswertung unterscheidet „nichts hinter dem Cursor“, „etwas“ und „keine Marke“. */
function selbsttestG25(): void {
  const body = (content: string): string => JSON.stringify({ messages: [{ role: "system", content: CURSOR_MARK }, { role: "user", content }] });
  const leer = gesendetNachCursor(body(`davor${CURSOR_MARK}`));
  const voll = gesendetNachCursor(body(`davor${CURSOR_MARK}danach`));
  const ohne = gesendetNachCursor(body("davor"));
  const ok = leer === "" && voll === "danach" && ohne === null;
  console.log(`Selbsttest G25: leer ${JSON.stringify(leer)}, mit Text ${JSON.stringify(voll)}, ohne Marke ${JSON.stringify(ohne)} → ${ok ? "Pruefung kann rot werden" : "PRUEFUNG TAUGT NICHT"}`);
  if (!ok) throw new Error("Selbsttest G25 fehlgeschlagen: die Pruefung liest den Text hinter dem Cursor nicht richtig.");
}

interface NachCursorLauf { anfragen: number; pfad: string; gesendet: string | null; rest: string; ghost: string | null }
/** Stellt `contextAfterChars` ein, tippt in `Danach.md` am Ende der dritten Zeile (dahinter stehen zwei Absaetze) und liest
 *  Anfrage, Text hinter dem Cursor und Vorschlag. `antwort` fehlt: der Fake sendet STUECKE. */
async function nachCursorLauf(cdp: Cdp, fake: FakeLlm, zeichen: number, antwort?: string[]): Promise<NachCursorLauf> {
  await setPluginSetting(cdp, PLUGIN_ID, "contextAfterChars", zeichen);
  await oeffne(cdp, "Danach.md", 2);
  await warteRuhe(cdp, fake);
  if (antwort) fake.setAntworten([antwort]);
  try {
    const n0 = fake.chat() + fake.comp();
    const f0 = fake.fertig();
    await typeText(cdp, " ");
    const gh = await warteAufAntwort(cdp, fake, f0, 5000);
    const rest = (await cdp.evaluate<{ r: string }>(`const s = app.workspace.activeEditor.editor.cm.state; return { r: s.doc.toString().slice(s.selection.main.head) };`)).r;
    const a = fake.letzte();
    const anfragen = fake.chat() + fake.comp() - n0;
    return { anfragen, pfad: a?.path ?? "-", gesendet: anfragen && a ? gesendetNachCursor(a.body) : null, rest, ghost: gh };
  } finally { fake.setAntworten([]); }
}

async function g25(cdp: Cdp, fake: FakeLlm): Promise<void> {
  console.log("\nG25 · Kontext nach dem Cursor (Anfrage am Fake)");
  const teile: string[] = [];
  let ok = true;
  try {
    // 0 = nichts; 37 = weniger als die Vorgabe; 300 = mehr als die frueher fest verdrahteten 200.
    for (const n of [0, 37, 300]) {
      const l = await nachCursorLauf(cdp, fake, n);
      if (l.rest.length <= 300) { unmeasured(punktName("G25"), `Fixture gedriftet: hinter dem Cursor stehen nur ${l.rest.length} Zeichen, noetig sind mehr als 300`); return; }
      const passt = l.anfragen === 1 && l.pfad === "/v1/chat/completions" && l.gesendet === l.rest.slice(0, n);
      ok = ok && passt;
      teile.push(`eingestellt ${n}: ${l.anfragen} Anfrage(n) an ${l.pfad}, hinter dem Cursor gesendet ${l.gesendet === null ? "nicht lesbar" : `${l.gesendet.length} Zeichen`} (Notiz traegt ${l.rest.length})${passt ? "" : ` FALSCH, Anfang ${JSON.stringify((l.gesendet ?? "").slice(0, 30))}`}`);
    }
    record(punktName("G25"), ok, teile.join(" | "));
  } finally { await setzeEinstellungenZurueck(cdp); }
}

async function g26(cdp: Cdp, fake: FakeLlm): Promise<void> {
  console.log("\nG26 · Vorschlag wiederholt nichts hinter dem Cursor (Einstellung 0)");
  // Die Zeile, die in der Notiz hinter dem Cursor folgt. Lang gewaehlt: mit 200 gesendeten Zeichen ist ihre Wiederholung nicht erkennbar.
  const folge = original("Danach.md").split("\n")[4] ?? "";
  if (folge.length <= 250) { unmeasured(punktName("G26"), `Fixture gedriftet: die Folgezeile hat nur ${folge.length} Zeichen, noetig sind mehr als 250`); return; }
  const teile: string[] = [];
  let ok = true;
  try {
    for (const [fall, wiederholung] of [["kurzer Anfang der Folgezeile", folge.split(" ").slice(0, 5).join(" ")], ["ganze Folgezeile", folge]] as const) {
      const l = await nachCursorLauf(cdp, fake, 0, ["in ", "den ", "Park ", ...(wiederholung.match(/\S+\s*/g) ?? [])]);
      const passt = l.anfragen === 1 && l.gesendet === "" && l.ghost === "in den Park";
      ok = ok && passt;
      teile.push(`${fall} (${wiederholung.length} Zeichen): Ghost ${l.ghost === null ? "keiner" : `${l.ghost.length} Zeichen ${JSON.stringify(l.ghost.slice(0, 40))}`} (erwartet "in den Park"), hinter dem Cursor gesendet ${l.gesendet === null ? "nicht lesbar" : `${l.gesendet.length} Zeichen`} (erwartet 0)`);
    }
    record(punktName("G26"), ok, teile.join(" | "));
  } finally { await setzeEinstellungenZurueck(cdp); }
}

// ───────────────────────── G23: Umbruch ─────────────────────────

/** Rund 150 Zeichen: bei Schrift 28 breiter als jede gemessene Zeile. Ohne Satzzeichen am Ende, sonst fragt die Kette nach Tab weiter. */
const LANG = ["in den Park am Fluss, wo im Herbst die Blaetter auf dem ", "Wasser treiben und die Kinder bis zum Abend spielen, ", "und danach weiter bis zum alten Bahnhof"];
interface Kasten { l: number; r: number; t: number; b: number }
interface UmbruchLage { ghost: string | null; rects: Kasten[]; sichtbar: Kasten[]; inhalt: Kasten; cursor: Kasten | null; head: number; ws: string }
/** Lage des Vorschlags: jedes Client-Rechteck, der Inhaltsbereich und die Cursorstelle (linke Seite, also vor dem Widget). */
async function umbruchLage(cdp: Cdp): Promise<UmbruchLage> {
  return cdp.evaluate(`
    const cm = app.workspace.activeEditor.editor.cm;
    const k = (r) => ({ l: r.left, r: r.right, t: r.top, b: r.bottom });
    const g = document.querySelector(".workspace-leaf.mod-active .ghostline-ghost");
    const c = cm.coordsAtPos(cm.state.selection.main.head, -1);
    // Nur Woerter: ein Leerzeichen am Umbruch haengt bei pre-wrap unsichtbar ueber den Rand hinaus.
    const sichtbar = [];
    if (g) {
      const lauf = document.createTreeWalker(g, NodeFilter.SHOW_TEXT);
      for (let n = lauf.nextNode(); n; n = lauf.nextNode()) for (const m of n.data.matchAll(/\\S+/g)) {
        const range = document.createRange(); range.setStart(n, m.index); range.setEnd(n, m.index + m[0].length);
        sichtbar.push(...[...range.getClientRects()].map(k));
      }
    }
    return { ghost: g ? g.textContent : null, rects: g ? [...g.getClientRects()].map(k) : [], sichtbar, inhalt: k(cm.contentDOM.getBoundingClientRect()),
      cursor: c ? k(c) : null, head: cm.state.selection.main.head, ws: g ? getComputedStyle(g).whiteSpace : "" };
  `);
}
/** Sichtbare Zeilen des Vorschlags: verschiedene Oberkanten. Chromium liefert je Zeile mehrere Rechtecke, ihre Zahl ist keine Zeilenzahl. */
const zeilenZahl = (x: UmbruchLage): number => new Set(x.rects.filter((r) => r.r > r.l).map((r) => Math.round(r.t))).size;
/** Fehler der Lage als Saetze, leer = in Ordnung. Gegenprobe: mit `white-space: pre` ist G23 rot (docs/internal/SMOKE.md). */
function umbruchFehler(x: UmbruchLage): string[] {
  const f: string[] = [];
  const erste = x.rects[0];
  if (x.ghost === null || !erste || !x.cursor) return ["kein Vorschlag oder keine Cursorstelle"];
  const hoehe = x.cursor.b - x.cursor.t;
  const raus = x.sichtbar.filter((r) => r.r > x.inhalt.r + 1 || r.l < x.inhalt.l - 1);
  if (raus.length) f.push(`${raus.length} Rechteck(e) ausserhalb von .cm-content`);
  if (zeilenZahl(x) < 2) f.push("nicht umgebrochen");
  if (Math.abs(erste.t - x.cursor.t) > hoehe / 2) f.push(`erste Zeile ${Math.round(erste.t - x.cursor.t)} px unter dem Cursor`);
  if (Math.abs(erste.l - x.cursor.r) > 3) f.push(`Beginn ${Math.round(erste.l - x.cursor.r)} px neben dem Cursor`);
  return f;
}
const lageText = (x: UmbruchLage): string => `${zeilenZahl(x)} Zeile(n), rechts max ${Math.round(Math.max(...x.rects.map((r) => r.r), 0))} von ${Math.round(x.inhalt.r)}, Beginn/Cursor x ${Math.round(x.rects[0]?.l ?? -1)}/${Math.round(x.cursor?.r ?? -1)} y ${Math.round(x.rects[0]?.t ?? -1)}/${Math.round(x.cursor?.t ?? -1)}, white-space ${x.ws}`;

async function bild(cdp: Cdp, ordner: string | undefined, name: string): Promise<void> {
  if (ordner === undefined) return;
  mkdirSync(ordner, { recursive: true });
  writeFileSync(join(ordner, `${name}.png`), await capture(cdp));
}

async function g23(cdp: Cdp, fake: FakeLlm, bilder: string | undefined): Promise<void> {
  console.log("\nG23 · Langer Vorschlag bricht um (560 und 1000 px, Schrift 28)");
  const text = LANG.join("");
  const vorher = await cdp.evaluate<{ font: number | null; w: number; h: number }>(`const [w, h] = window.require("electron").remote.getCurrentWindow().getSize(); return { font: app.vault.getConfig("baseFontSize") ?? null, w, h };`);
  const teile: string[] = [];
  const fehler: string[] = [];
  const pruefe = (name: string, ok: boolean): void => { if (!ok) fehler.push(name); };
  try {
    await cdp.evaluate(`app.vault.setConfig("baseFontSize", 28); document.body.style.setProperty("--font-text-size", "28px"); return true;`);
    for (const breite of [560, 1000]) {
      await oeffne(cdp, "Schreiben.md");
      await bereichSetzen(cdp, breite, 600);
      await warteRuhe(cdp, fake);
      fake.setAntworten([LANG]);
      const f0 = fake.fertig();
      await typeText(cdp, " ");
      const ohne = await umbruchLage(cdp);
      const g = await warteAufAntwort(cdp, fake, f0, 5000);
      fake.setAntworten([]);
      const mit = await umbruchLage(cdp);
      await bild(cdp, bilder, `umbruch-${breite}`);
      pruefe(`${breite}: Vorschlag unvollstaendig (${JSON.stringify(g)})`, g === text);
      for (const x of umbruchFehler(mit)) fehler.push(`${breite}: ${x}`);
      const ruhig = ohne.head === mit.head && ohne.cursor !== null && mit.cursor !== null && Math.abs(ohne.cursor.l - mit.cursor.l) < 1 && Math.abs(ohne.cursor.t - mit.cursor.t) < 1;
      pruefe(`${breite}: der Cursor springt beim Erscheinen`, ruhig);
      // Pfeil rechts: das naechste Wort, der Rest bleibt umgebrochen direkt hinter dem Cursor.
      await ARROW_RIGHT(cdp);
      await sleep(200);
      const wort = await umbruchLage(cdp);
      pruefe(`${breite}: Pfeil rechts nahm ${wort.head - mit.head} Zeichen, Rest ${JSON.stringify(wort.ghost?.slice(0, 12))}`, wort.head === mit.head + 2 && wort.ghost === text.slice(2));
      for (const x of umbruchFehler(wort)) fehler.push(`${breite} nach Pfeil: ${x}`);
      await TAB(cdp);
      await sleep(200);
      const z = await zeile(cdp, 2);
      const nach = await umbruchLage(cdp);
      await bild(cdp, bilder, `umbruch-${breite}-tab`);
      pruefe(`${breite}: Tab uebernahm nicht den ganzen Text (${JSON.stringify(z.slice(-30))})`, z.endsWith(text) && nach.ghost === null && nach.head === mit.head + text.length);
      teile.push(`${breite} px: ${lageText(mit)}; Cursor ruhig ${String(ruhig)}; nach Pfeil ${lageText(wort)}; Tab bis ${nach.head - mit.head} von ${text.length} Zeichen`);
    }
    record("G23 Langer Vorschlag bricht um", fehler.length === 0, `${teile.join(" | ")}${fehler.length ? ` || FEHLER: ${fehler.join("; ")}` : ""}`);
  } finally {
    fake.setAntworten([]);
    await cdp.evaluate(`app.vault.setConfig("baseFontSize", ${vorher.font ?? 16}); document.body.style.removeProperty("--font-text-size"); window.require("electron").remote.getCurrentWindow().setSize(${vorher.w}, ${vorher.h}); return true;`);
    await sleep(400);
  }
}

// ───────────────────────── G24: ausgefallener gewaehlter Endpunkt ─────────────────────────

/** Aendert den Stand des Fake-Managers und meldet „changed“; eine unbekannte ID ist ein Fehler im Treiber. */
async function aendereManager(cdp: Cdp, a: FakeAenderung): Promise<void> {
  const r = await cdp.evaluate<FakeAenderungErgebnis & { fehler?: string }>(aendereAusdruck(a));
  if (r.fehler !== undefined || r.unbekannt.length) throw new Error(`Fake-Manager: ${r.fehler ?? `unbekannte ID ${r.unbekannt.join(", ")}`}`);
}
/** Text des gewaehlten Eintrags im Endpunkt-Dropdown des echten Einstellungs-Tabs. */
async function gewaehlterEintrag(cdp: Cdp): Promise<string | null> {
  return (await cdp.evaluate<{ t: string | null }>(`
    const s = app.setting;
    s.open(); s.openTabById(${q(PLUGIN_ID)});
    await new Promise((r) => setTimeout(r, 1200));
    const host = s.activeTab && s.activeTab.id === ${q(PLUGIN_ID)} ? s.activeTab.containerEl : null;
    const d = host ? host.querySelector("select[aria-label='Endpoint']") : null;
    const t = d && d.selectedOptions[0] ? d.selectedOptions[0].textContent : null;
    s.close();
    return { t };
  `)).t;
}

async function g24(cdp: Cdp, fake: FakeLlm, bilder: string | undefined): Promise<void> {
  console.log("\nG24 · Ausgefallener gewaehlter Endpunkt: nichts wird gesendet, der Grund steht in der Statusleiste");
  const teile: string[] = [];
  const fehler: string[] = [];
  const zaehler = (): number => fake.chat() + fake.comp();
  const tippe = async (): Promise<number> => {
    await warteRuhe(cdp, fake);
    const n = zaehler();
    await typeText(cdp, " ");
    await sleep(1500); // laenger als delayMs plus Aufloesung: eine Anfrage haette sich gemeldet
    return zaehler() - n;
  };
  try {
    await installFakeManager(cdp, fake.url, true);
    await waehleModell(cdp, CHAT_MODEL);
    for (const [fall, satz] of [["disabled", "is switched off"], ["not-found", "no longer exists"], ["secret-missing", "key of the chosen endpoint is missing"]] as const) {
      await installFakeManager(cdp, fake.url, true);
      await oeffne(cdp, "Schreiben.md");
      const vor = await tippe(); // Kontrolle: vor dem Ausfall geht die Anfrage hinaus
      const modellVor = fake.letzte()?.model ?? null;
      if ((await ghost(cdp)) !== null) await ESCAPE(cdp);
      if (fall === "disabled") await aendereManager(cdp, { enabled: { smoke: false } });
      else if (fall === "not-found") await aendereManager(cdp, { entferne: ["smoke"] });
      else await cdp.evaluate(`app.plugins.plugins[${q(MANAGER_ID)}].api.materialize = async () => ({ error: "secret-missing" }); return true;`);
      const n = await tippe();
      const st = await statusKlassen(cdp);
      const gh = await ghost(cdp);
      if (fall === "disabled") await bild(cdp, bilder, "endpunkt-aus");
      const eintrag = fall === "not-found" ? await gewaehlterEintrag(cdp) : undefined;
      const ok = vor === 1 && modellVor === CHAT_MODEL && n === 0 && gh === null && st.cls.includes("is-warning") && (st.label ?? "").includes(satz) && (eintrag === undefined || eintrag === "chosen endpoint no longer exists");
      if (!ok) fehler.push(fall);
      teile.push(`${fall}: vorher ${vor} Anfrage(n) an ${modellVor ?? "-"}, nachher ${n}${n ? ` an ${fake.letzte()?.model ?? "-"}` : ""}, Status ${JSON.stringify(st.label)}${eintrag === undefined ? "" : `, Einstellungen zeigen ${JSON.stringify(eintrag)}`}`);
      if (fall === "disabled") {
        await aendereManager(cdp, { enabled: { smoke: true } });
        const wieder = await tippe();
        if (wieder !== 1 || fake.letzte()?.model !== CHAT_MODEL) fehler.push("wieder eingeschaltet");
        teile.push(`wieder eingeschaltet: ${wieder} Anfrage(n) an ${fake.letzte()?.model ?? "-"}`);
      }
    }
    // „Automatisch“ bleibt, wie es war: der Manager waehlt den naechsten eingeschalteten.
    await installFakeManager(cdp, fake.url, true);
    await setPluginSetting(cdp, PLUGIN_ID, "choice", {});
    await aendereManager(cdp, { enabled: { smoke: false } });
    await oeffne(cdp, "Schreiben.md");
    const auto = await tippe();
    if (auto !== 1 || fake.letzte()?.model !== ERSATZ_MODEL) fehler.push("Automatisch");
    teile.push(`Automatisch: ${auto} Anfrage(n) an ${fake.letzte()?.model ?? "-"}`);
    record("G24 Ausgefallener gewaehlter Endpunkt: nichts wird gesendet", fehler.length === 0, `${teile.join(" | ")}${fehler.length ? ` || FEHLER: ${fehler.join(", ")}` : ""}`);
  } finally {
    await schliesseEinstellungen(cdp);
    await setPluginSetting(cdp, PLUGIN_ID, "choice", { endpointId: "smoke" });
    await installFakeManager(cdp, fake.url);
  }
}

async function g19(cdp: Cdp, fake: FakeLlm): Promise<void> {
  console.log("\nG19 · Kein Endpunkt: Klick oeffnet die Einstellungen, schaltet nicht um");
  await oeffne(cdp, "Schreiben.md");
  const ruhe = await warteRuhe(cdp, fake);
  await removeFakeManager(cdp); // ohne Manager loest das Plugin keinen Endpunkt auf
  try {
    const n0 = fake.chat() + fake.comp();
    await typeText(cdp, " ");
    const warn = await pollUntil<{ label: string }>(cdp, `const s = document.querySelector(".ghostline-status.is-warning"); return s && !s.hasAttribute("aria-pressed") ? { label: s.getAttribute("aria-label") ?? "" } : null;`, 3000, 50);
    const n1 = fake.chat() + fake.comp();
    if (!warn) { record("G19 Kein Endpunkt", false, `kein is-warning ohne aria-pressed binnen 3000 ms (Status ${JSON.stringify((await statusKlassen(cdp)).cls)}), Fake-Zaehler ${n0}→${n1} || Ausgangslage: ${ruhe}`); return; }
    // In der Zweitinstanz oeffnet Obsidian die Einstellungen als eigenes Pop-out (AGENTS.md § Staging-Vaults) — ein
    // DOM-Check im Hauptfenster sieht sie nicht. Gemessen wird deshalb der Aufruf selbst (Zaehler um app.setting.open)
    // und der aktive Tab danach.
    await cdp.evaluate(`
      const s = app.setting;
      if (s && !s.__smokeOpen) { s.__smokeOpen = s.open; window.__smokeSettingOpened = 0; s.open = function (...a) { window.__smokeSettingOpened += 1; return s.__smokeOpen.apply(this, a); }; }
      return { ok: true };
    `);
    await clickReal(cdp, `document.querySelector(".ghostline-status")`);
    const offen = await pollUntil<{ tab: string; n: number }>(cdp, `const t = app.setting && app.setting.activeTab; const n = window.__smokeSettingOpened ?? 0; return n > 0 && t ? { tab: String(t.id ?? ""), n } : null;`, 3000, 50);
    const nach = await statusKlassen(cdp);
    const an = (await cdp.evaluate<{ e: boolean }>(`return { e: app.plugins.plugins[${q(PLUGIN_ID)}].settings.enabled === true };`)).e;
    record("G19 Kein Endpunkt", offen?.tab === PLUGIN_ID && an && nach.pressed === null && !nach.cls.includes("is-off") && n1 === n0, `Label ${JSON.stringify(warn.label.slice(0, 80))}, aria-pressed fehlt; echter Klick: Einstellungen ${offen ? `geoeffnet (${offen.n}x app.setting.open), aktiver Tab ${JSON.stringify(offen.tab)}` : "NICHT geoeffnet binnen 3000 ms"}, danach aria-pressed ${JSON.stringify(nach.pressed)}, Klassen "${nach.cls.split(/\s+/).filter((c) => c.startsWith("is-")).join(" ")}", enabled ${String(an)}; Fake-Zaehler ${n0}→${n1} || Ausgangslage: ${ruhe}`);
  } finally {
    await cdp.evaluate(`
      const s = app.setting;
      if (s && s.__smokeOpen) { s.open = s.__smokeOpen; delete s.__smokeOpen; delete window.__smokeSettingOpened; }
      if (s && typeof s.close === "function") s.close();
      return { ok: true };
    `);
    await installFakeManager(cdp, fake.url);
  }
}


/** Oeffnet den ECHTEN Einstellungs-Tab des Plugins und liest seine Struktur aus `containerEl`. Die Einstellungen oeffnen in der
 *  Zweitinstanz als Pop-out, das ein DOM-Check im Hauptfenster nicht sieht; die Referenz auf den Tab sieht es. Seit dem Floor 1.15.1
 *  zeichnet der Host aus `getSettingDefinitions()`, eine eigene `display()` gibt es nicht mehr. */
async function rendereVerbindung(cdp: Cdp): Promise<{ text: string; listAdd: number; collapsible: boolean; manager: boolean; tab: boolean }> {
  return cdp.evaluate(`
    const s = app.setting;
    s.open();
    s.openTabById(${q(PLUGIN_ID)});
    await new Promise((r) => setTimeout(r, 1200));
    const tab = s.activeTab && s.activeTab.id === ${q(PLUGIN_ID)} ? s.activeTab : null;
    const host = tab ? tab.containerEl : null;
    const out = {
      tab: !!tab,
      text: host ? (host.textContent ?? "") : "",
      listAdd: host ? host.querySelectorAll("input[placeholder*='endpoint' i]").length : 0,
      collapsible: !!(host && host.querySelector(".okit-collapsible")),
      manager: !!app.plugins.plugins[${q(MANAGER_ID)}],
    };
    s.close();
    return out;
  `);
}

async function g20(cdp: Cdp, fake: FakeLlm): Promise<void> {
  console.log("\nG20 · Einstellungen: mit Manager Quelle + Anfrage, ohne Manager der Kit-Hinweis und keine lokale Liste");
  const mit = await rendereVerbindung(cdp);
  await removeFakeManager(cdp);
  let ohne: Awaited<ReturnType<typeof rendereVerbindung>>;
  try { ohne = await rendereVerbindung(cdp); } finally { await installFakeManager(cdp, fake.url); }
  const mitOk = mit.tab && mit.manager && mit.text.includes("Endpoints come from the LLM Endpoint Manager") && !mit.text.includes("local list") && mit.collapsible && mit.listAdd === 0;
  const ohneOk = ohne.tab && !ohne.manager && ohne.text.includes("No LLM Endpoint Manager found") && ohne.listAdd === 0 && ohne.collapsible;
  record("G20 Einstellungen", mitOk && ohneOk,
    `mit Manager: Quellenzeile ${String(mit.text.includes("Endpoints come from the LLM Endpoint Manager"))}, Anfrage-Abschnitt ${String(mit.collapsible)}, Eingabefeld „weiterer Endpunkt“ ${mit.listAdd} || ohne Manager: Kit-Hinweis „No LLM Endpoint Manager found“ ${String(ohne.text.includes("No LLM Endpoint Manager found"))}, Eingabefeld „weiterer Endpunkt“ ${ohne.listAdd}, Anfrage-Abschnitt ${String(ohne.collapsible)}${mitOk && ohneOk ? "" : ` || Text mit: ${JSON.stringify(mit.text.slice(0, 260))} ohne: ${JSON.stringify(ohne.text.slice(0, 260))}`}`);
}

// ───────────────────────── main ─────────────────────────

/** Eine Gruppe von Pruefpunkten: wirft sie, werden ihre noch fehlenden Punkte als "nichts gemessen" mit dem
 *  Fehlertext gefuehrt und der Lauf geht weiter — ein Abbruch darf die Bilanz nicht verschlucken. */
async function gruppe(namen: string[], fn: () => Promise<void>): Promise<void> {
  try { await fn(); } catch (e) {
    const msg = (e as Error).message;
    console.log(`  ! Gruppe ${namen.join("/")} abgebrochen: ${msg}`);
    // ein schon aufgezeichneter Punkt bleibt, wie er ist (der erste Eintrag zaehlt)
    for (const n of namen) unmeasured(punktName(n), `Gruppe abgebrochen: ${msg}`);
  }
}

function portAus(args: ReturnType<typeof parseArgs>): number {
  const raw = args.value("port");
  const n = Number(raw);
  if (raw === undefined || !Number.isInteger(n) || n < 1024 || n > 65535) throw new Error(`--port <Zahl> fehlt oder ist ungueltig (${JSON.stringify(raw)}). Den Port der eigenen Zweitinstanz angeben (Rezept im Dateikopf).`);
  return n;
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  if (args.has("setup")) { setupVault(); return; }
  const port = portAus(args);
  const vaultFilter = args.value("vault") ?? REPO_NAME;
  const warnungen: string[] = [];
  const fehler: string[] = [];
  let fake: FakeLlm | null = null;
  let cdp: Cdp | null = null;
  let manager = false;
  let managerVorher: "keiner" | "fake" | "echt" | null = null;
  let wirtsZustand: ReturnType<typeof beimAbbruch> | null = null;
  let notizenZustand: ReturnType<typeof beimAbbruch> | null = null;
  // Aufraeumschritte (idempotent, im Abbruch ohne Warten): laufen im Normalweg ueber `schliesse()` im `finally`.
  const wirtZurueck = async (): Promise<void> => {
    if (!cdp) return;
    const c = cdp;
    await schliesseEinstellungen(c);
    await entferneHotkey(c).catch(() => undefined);
    await c.evaluate(`app.vault.setConfig("vimMode", false); return { ok: true };`).catch(() => undefined);
    if (manager) {
      await removeFakeManager(c).catch(() => undefined);
      // CORE-TEST-21: nach dem Lauf muss der Slot wieder sein, wie er davor war — sonst misst der naechste Lauf im selben Prozess den Fake.
      const danach = await managerSlot(c).catch(() => "unlesbar");
      console.log(`Fake-Manager-Abbau: Slot vorher ${managerVorher ?? "?"}, nachher ${danach}`);
      if (danach !== managerVorher) fehler.push(`Fake-Manager nicht abgebaut: Slot vorher ${managerVorher ?? "?"}, nachher ${danach}`);
    }
  };
  const notizenZurueck = async (): Promise<void> => {
    if (!cdp) return;
    await setzeNotizenZurueck(cdp).catch(() => undefined);
    await setzeEinstellungenZurueck(cdp).catch(() => undefined);
  };
  try {
    selbsttestG15();
    selbsttestG16();
    selbsttestG25();
    fake = await startFakeLlm();
    const f = fake;
    console.log(`Fake-LLM: ${f.url}`);
    cdp = await attachTo("workspace", port, vaultFilter);
    if (!cdp) throw new Error(`Kein Obsidian-Fenster fuer Vault "${vaultFilter}" auf Port ${port}.`);
    const c = cdp;
    // Vor der ersten Mutation anmelden; Rueckwaerts-Reihenfolge: erst Wirt (Manager, Hotkey, Vim), dann Notizen/Einstellungen.
    notizenZustand = beimAbbruch(notizenZurueck, "Fixture-Notizen und Einstellungen zurueck");
    wirtsZustand = beimAbbruch(wirtZurueck, "Wirt-Zustand (Manager, Hotkey, Vim, Einstellungsfenster) zurueck");
    await c.mitschnitt((z) => { if (/error|exception/i.test(z)) warnungen.push(`Renderer: ${z}`); });
    await requireVisible(c);
    const v = await c.evaluate<{ name: string; basePath: string; configDir: string }>(`return { name: app.vault.getName(), basePath: app.vault.adapter.basePath, configDir: app.vault.configDir };`);
    console.log(`Vault: ${v.name} (${v.basePath})`);
    const herkunft = requireEigenerBuild(join(v.basePath, v.configDir, "plugins", PLUGIN_ID, "main.js"), join(REPO_ROOT, "main.js"), (m) => warnungen.push(m));
    if (herkunft.art === "ungeklaert") throw new Error("Herkunft des Builds im Vault ungeklaert — ein Lauf gegen unbelegten Stand misst moeglicherweise fremden Code.");
    await grundlage(c, v.name);

    // Ausgangszustand VOR dem Lauf (Lehre 2026-10-01): Pop-outs, Notizen, Einstellungen, Hotkey, Vim, Layout.
    await schliesseEinstellungen(c);
    await closeExtraLeaves(c);
    await entferneHotkey(c);
    await c.evaluate(`app.vault.setConfig("vimMode", false); return { ok: true };`);
    await setzeNotizenZurueck(c);
    await setzeEinstellungenZurueck(c);
    managerVorher = await managerSlot(c);
    manager = true; // vor dem Einbau: bricht er selbst ab, raeumt das `finally` trotzdem auf
    await installFakeManager(c, f.url);
    await sleep(400);

    const spur = async (nach: string): Promise<void> => {
      if (!args.has("spur")) return;
      await sleep(700);
      const st = await statusKlassen(c);
      console.log(`    [spur] nach ${nach}: ${st.cls.split(/\s+/).filter((k) => k.startsWith("is-")).join(" ")} | ${st.label ?? ""} | Fake chat ${f.chat()} comp ${f.comp()} unterwegs ${f.unterwegs()}`);
    };
    await gruppe(["G1", "G2", "G3", "G4", "G5"], async () => { await g1bis5(c, f); await spur("G1-5"); });
    await gruppe(["G6"], async () => { await g6(c, f); await spur("G6"); });
    await gruppe(["G7"], async () => { await g7(c, f); await spur("G7"); });
    await gruppe(["G8"], async () => { await g8(c, f); await spur("G8"); });
    await gruppe(["G10"], async () => { await g10(c, f); await spur("G10"); });
    await gruppe(["G11"], async () => { await g11(c, f); await spur("G11"); });
    await gruppe(["G12"], async () => { await g12(c, f); await spur("G12"); });
    await gruppe(["G13", "G14"], async () => { await g13und14(c, f); await spur("G13/14"); });
    await gruppe(["G15"], async () => { await g15(c, f); await spur("G15"); });
    await gruppe(["G17"], async () => { await g17(c, f); await spur("G17"); });
    await gruppe(["G18"], async () => { await g18(c, f); await spur("G18"); });
    await gruppe(["G25"], async () => { await g25(c, f); await spur("G25"); });
    await gruppe(["G26"], async () => { await g26(c, f); await spur("G26"); });
    await gruppe(["G21", "G22"], async () => { await g21und22(c, f); await spur("G21/22"); });
    await gruppe(["G23"], async () => { await g23(c, f, args.value("bilder")); await spur("G23"); });
    await gruppe(["G24"], async () => { await g24(c, f, args.value("bilder")); await spur("G24"); });
    await gruppe(["G19"], async () => { await g19(c, f); await spur("G19"); });
    await gruppe(["G20"], async () => { await g20(c, f); await spur("G20"); });
    // Vim zuletzt: das Umschalten von vimMode laesst im laufenden Renderer Vim-Zustand zurueck
    // (gemessen im ersten Lauf: ein Rest davon veraenderte in G10 den Notiztext).
    await gruppe(["G9"], async () => { await g9(c); });
    // G16 zuletzt: data.json nach der gesamten Aktivitaet des Laufs (Einstellungs-Saves, Auswahl, Reset).
    await gruppe(["G16"], async () => { g16(join(v.basePath, v.configDir, "plugins", PLUGIN_ID, "data.json")); });
  } catch (e) {
    fehler.push((e as Error).message);
    console.error(`\nABBRUCH: ${(e as Error).message}`);
  } finally {
    await wirtsZustand?.schliesse();
    await notizenZustand?.schliesse();
    if (istAbgebrochen()) return; // nach Ctrl-C druckt und beendet das Abbruch-Modul
    if (cdp) {
      const n = await closeExtraLeaves(cdp).catch(() => 0);
      console.log(`\nAufgeraeumt: ${n} Leaves offen. Notices: ${await notices(cdp).catch(() => "?")}`);
      cdp.close();
    }
    if (fake) await fake.schliessen();
    // Nie aufgezeichnete Punkte zaehlt `abschluss()` selbst als „nichts gemessen“.
    abschluss();
    for (const w of warnungen) console.log(`WARNUNG: ${w}`);
    if (fehler.length) process.exitCode = 2;
  }
}

runDriver(main);
