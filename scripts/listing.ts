/**
 * Aufnahmen fuer die Store-Bilder und den README-Clip: dunkel, ohne Seitenleisten, grosse Schrift. Die README-Bilder bleiben bei `shots.ts`;
 * aus diesen Aufnahmen baut clipwerk die fertigen Bilder. Vertrag: `docs/images/README.md` § Store listing.
 *
 * Der Vorschlag ist die ANTWORT EINES ECHTEN MODELLS, wie in `shots.ts`: LM Studio ueber den echten llm-endpoint-manager. Ohne Modell bricht der Lauf ab.
 * Gemeinsame Schritte (dunkel, Herkunft, Bild samt JSON): `tools/obsidian-cdp/listing.ts` im Dach.
 *
 * ```bash
 * npm run build && npm run shots -- --setup       # Vault wie fuer die README-Bilder
 * # Zweitinstanz mit eigenem Profil und Port starten, Lock holen (Kopf von `shots.ts`), Arbeitsbaum committet
 * npm run listing -- --port <port> [--only <name>]
 * npm run sequenz -- --port <port> --dunkel       # die Sequenz zum Clip
 * ```
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { argv, cwd, exit } from "node:process";

import { type Cdp, attachTo, bereiteInstanzVor, closeExtraLeaves, openExisting, requireVisible } from "../../../tools/obsidian-cdp/cdp.js";
import { dunkelBereit, herkunftAus, nimmMotiv, type Herkunft, type Motiv } from "../../../tools/obsidian-cdp/listing.js";
import { setWindowSize, type Rect } from "../../../tools/obsidian-cdp/shot.js";

const PLUGIN_ID = "ghostline";
const MANAGER_ID = "llm-endpoint-manager";
const REPO_NAME = "ghostline-shots";
const OUT_DIR = "out/listing";
const FIXTURE = "docs/images/fixture/notes";
const ENDPOINT_URL = "http://localhost:1234";
const MODEL = "qwen2.5-coder-7b";
const DICHTE = 2;
/** Schriftgroesse der Notiz. Die Breite des Notizbereichs richtet sich nach dem Kasten im fertigen Bild, damit der Text dort ueber 26 px bleibt. */
const SCHRIFT = 28;
const GHOST_MS = 60_000;
/** So oft fragt der Treiber das Modell neu, bis ein Vorschlag ganz sichtbar ist: ein Vorschlag bricht nicht um (`white-space: pre`), ein zu langer waere rechts abgeschnitten. */
const ANLAEUFE = 15;
/** Weiter getippter Text am Ende von „Weekend in Lisbon“. Ab „In the evening we“ antwortet das Modell fast immer mit mehr als 50 Zeichen (30 von 30 Anlaeufen passten nicht in die Zeile). */
const LISBON_WEITER = " go out for";
const GHOST = ".workspace-leaf.mod-active .ghostline-ghost";
/** Muster fuer das Bild der Ausschlussliste; danach steht die Einstellung wieder leer. */
const AUSSCHLUSS = "Journal/\nClients/\n*.private.md";

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const flag = (name: string): string | undefined => {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
};

async function pruefeEndpunkt(): Promise<void> {
  const res = await fetch(`${ENDPOINT_URL}/v1/models`, { signal: AbortSignal.timeout(4000) });
  const data = (await res.json()) as { data?: { id: string }[] };
  if (!data.data?.some((m) => m.id === MODEL)) throw new Error(`Modell ${MODEL} fehlt in der Liste von ${ENDPOINT_URL}. Es wird nicht mit einer Attrappe aufgenommen.`);
}

async function taste(cdp: Cdp, key: string, code: number): Promise<void> {
  const k = { key, code: key, windowsVirtualKeyCode: code, modifiers: 0 };
  await cdp.send("Input.dispatchKeyEvent", { type: "rawKeyDown", ...k });
  await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", ...k });
}

const ghostText = (cdp: Cdp): Promise<string> => cdp.evaluate<string>(`return document.querySelector(${JSON.stringify(GHOST)})?.textContent ?? "";`);

/** Notiz auf den Stand der Fixture zuruecksetzen, oeffnen, den Notizbereich auf `breite` × `hoehe` CSS-Pixel bringen, Cursor ans Ende. `weiter` ist Text, den der Nutzer nach dem Ende der Fixture schon getippt hat. */
async function notizBereit(cdp: Cdp, pfad: string, breite: number, hoehe: number, weiter = ""): Promise<void> {
  const inhalt = readFileSync(join(cwd(), FIXTURE, pfad), "utf-8") + weiter;
  if (!(await openExisting(cdp, pfad, "source"))) throw new Error(`Notiz ${pfad} nicht zu oeffnen`);
  await closeExtraLeaves(cdp);
  await cdp.evaluate(`window.require("electron").remote.getCurrentWindow().setMinimumSize(200, 200); return true;`);
  const messen = (): Promise<{ w: number; h: number; iw: number; ih: number }> => cdp.evaluate(`
    const r = app.workspace.activeLeaf.view.contentEl.getBoundingClientRect();
    return { w: r.width, h: r.height, iw: window.innerWidth, ih: window.innerHeight };
  `);
  await setWindowSize(cdp, 900, 900);
  const m = await messen();
  await setWindowSize(cdp, Math.round(m.iw - m.w + breite), Math.round(m.ih - m.h + hoehe));
  await sleep(500);
  const n = await messen();
  if (Math.abs(n.w - breite) > 2 || Math.abs(n.h - hoehe) > 2) throw new Error(`Notizbereich ${n.w} × ${n.h} statt ${breite} × ${hoehe}`);
  await cdp.evaluate(`
    const ed = app.workspace.activeEditor.editor;
    ed.setValue(${JSON.stringify(inhalt)});
    ed.focus();
    const last = ed.lastLine();
    ed.setCursor({ line: last, ch: ed.getLine(last).length });
    ed.scrollIntoView({ from: { line: last, ch: 0 }, to: { line: last, ch: ed.getLine(last).length } });
    return true;
  `);
  await sleep(2500);
  if ((await ghostText(cdp)).trim() !== "") { await taste(cdp, "Escape", 27); await sleep(600); }
}

/** Ein Leerzeichen tippen wie ein Nutzer und warten, bis der Vorschlag 1,5 s unveraendert steht. */
async function einVorschlag(cdp: Cdp): Promise<string> {
  await cdp.send("Input.insertText", { text: " " });
  const t0 = Date.now();
  let letzter = "";
  let seit = t0;
  while (Date.now() - t0 < GHOST_MS) {
    const t = await ghostText(cdp);
    if (t !== letzter) { letzter = t; seit = Date.now(); }
    if (letzter.trim().length > 8 && Date.now() - seit > 1500) return letzter;
    await sleep(200);
  }
  throw new Error(`Kein Vorschlag nach ${GHOST_MS / 1000} s`);
}

/** Vorschlag, der ganz in die Zeile passt. Passt er nicht, wird er mit Escape verworfen, das Leerzeichen geloescht und das Modell neu gefragt; der Text wird nie bearbeitet. */
async function vorschlag(cdp: Cdp): Promise<string> {
  for (let n = 1; n <= ANLAEUFE; n++) {
    const text = await einVorschlag(cdp);
    const passt = await cdp.evaluate<boolean>(`
      const e = document.querySelector(${JSON.stringify(GHOST)});
      const c = e.closest(".cm-content").getBoundingClientRect();
      return [...e.getClientRects()].every((r) => r.right <= c.right + 1);
    `);
    console.log(`      · Vorschlag des Modells, Anlauf ${n}: ${JSON.stringify(text)}${passt ? "" : " (abgeschnitten, neuer Anlauf)"}`);
    if (passt) return text;
    await taste(cdp, "Escape", 27);
    await taste(cdp, "Backspace", 8);
    await sleep(1500);
    if ((await ghostText(cdp)) !== "") { await taste(cdp, "Escape", 27); await sleep(300); }
  }
  throw new Error(`In ${ANLAEUFE} Anlaeufen kein Vorschlag, der ganz sichtbar ist`);
}

/** Der ganze Notizbereich. */
const bereich = (cdp: Cdp): Promise<Rect> => cdp.evaluate<Rect>(`
  const r = app.workspace.activeLeaf.view.contentEl.getBoundingClientRect();
  return { x: r.x, y: r.y, width: r.width, height: r.height };
`);

/** Zustand zwischen `vorher` und `nachher`: beide zeigen denselben Vorschlag im selben Bereich. */
let paar: { text: string; ghost: string } | null = null;

const MOTIVE: Motiv<Cdp>[] = [
  {
    name: "ergebnis", mobil: false, hauptstelle: GHOST,
    async run(cdp) { await notizBereit(cdp, "Weekend in Lisbon.md", 650, 680, LISBON_WEITER); await vorschlag(cdp); return bereich(cdp); },
  },
  {
    name: "vorher", mobil: false, hauptstelle: GHOST,
    async run(cdp) {
      await notizBereit(cdp, "Project ideas.md", 560, 420);
      const ghost = await vorschlag(cdp);
      const text = await cdp.evaluate<string>("return app.workspace.activeEditor.editor.getValue();");
      paar = { text, ghost };
      return bereich(cdp);
    },
  },
  {
    name: "nachher", mobil: false, hauptstelle: ".workspace-leaf.mod-active .cm-line:last-child",
    async run(cdp) {
      if (!paar) throw new Error("nachher braucht vorher im selben Lauf (--only vorher,nachher)");
      await taste(cdp, "Tab", 9);
      await sleep(150);
      const text = await cdp.evaluate<string>("return app.workspace.activeEditor.editor.getValue();");
      if (text !== paar.text + paar.ghost) throw new Error(`Tab hat nicht den Vorschlag uebernommen: ${JSON.stringify(text.slice(-90))}`);
      if ((await ghostText(cdp)) !== "") throw new Error("nach Tab steht schon der naechste Vorschlag");
      return bereich(cdp);
    },
  },
  {
    name: "absatz", mobil: false, hauptstelle: GHOST,
    async run(cdp) { await notizBereit(cdp, "Project ideas.md", 332, 620); await vorschlag(cdp); return bereich(cdp); },
  },
  {
    name: "naechstes-wort", mobil: false, hauptstelle: GHOST,
    async run(cdp) {
      await notizBereit(cdp, "Project ideas.md", 332, 620);
      const ganz = await vorschlag(cdp);
      await taste(cdp, "ArrowRight", 39);
      await sleep(600);
      const rest = await ghostText(cdp);
      if (rest.trim() === "" || rest.length >= ganz.length) throw new Error(`Pfeil rechts hat kein Wort uebernommen: ${JSON.stringify(rest)}`);
      console.log(`      · Rest nach Pfeil rechts: ${JSON.stringify(rest)}`);
      return bereich(cdp);
    },
  },
  {
    name: "liste", mobil: false, hauptstelle: GHOST,
    async run(cdp) { await notizBereit(cdp, "Team sync.md", 332, 620); await vorschlag(cdp); return bereich(cdp); },
  },
];

/** „Excluded notes“ steht im Einstellungen-Fenster (eigenes Fenster, ohne `app`), die Muster setzt das Hauptfenster. */
async function ausschluss(cdp: Cdp, port: number, herkunft: Herkunft): Promise<string> {
  const setze = (muster: string): Promise<unknown> => cdp.evaluate(`
    const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
    p.settings.excludePatterns = ${JSON.stringify(muster)};
    await p.saveSettings();
    return true;
  `);
  await setze(AUSSCHLUSS);
  try {
    await cdp.evaluate(`app.setting.open(); app.setting.openTabById(${JSON.stringify(PLUGIN_ID)}); await new Promise((r) => setTimeout(r, 900)); return true;`);
    const fenster = await attachTo("settings", port, REPO_NAME);
    if (!fenster) throw new Error("kein Einstellungen-Fenster gefunden");
    try {
      return await nimmMotiv(fenster, {
        name: "ausschluss", mobil: false, hauptstelle: "[data-listing='haupt']",
        async run(f: Cdp) {
          await f.evaluate(`try { window.require("electron").webFrame.setZoomFactor(2); } catch { /* ohne Zoom */ } return true;`);
          await setWindowSize(f, 1100, 900);
          await sleep(800);
          return f.evaluate<Rect | null>(`
            const name = [...document.querySelectorAll(".setting-item-name")].find((e) => e.textContent.trim() === "Excluded notes" && e.getBoundingClientRect().width > 1);
            if (!name) return null;
            const zeile = name.closest(".setting-item");
            const feld = zeile.querySelector("textarea");
            if (!feld) return null;
            feld.dataset.listing = "haupt";
            zeile.scrollIntoView({ block: "center" });
            await new Promise((r) => setTimeout(r, 400));
            const r = zeile.getBoundingClientRect();
            return { x: r.x, y: r.y, width: r.width, height: r.height };
          `);
        },
      }, { outDir: OUT_DIR, dichte: DICHTE, herkunft });
    } finally {
      await fenster.evaluate("window.close(); return true;").catch(() => undefined);
      fenster.close();
    }
  } finally {
    await setze("");
  }
}

async function main(): Promise<void> {
  const namen = [...MOTIVE.map((m) => m.name), "ausschluss"];
  if (argv.includes("--list")) { console.log(namen.join("\n")); return; }
  const port = Number(flag("--port"));
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error("--port <1024-65535> ist Pflicht (Port der eigenen Zweitinstanz), es gibt keinen Standardport.");
  const nur = flag("--only")?.split(",");
  const unbekannt = (nur ?? []).filter((n) => !namen.includes(n));
  if (unbekannt.length > 0) throw new Error(`Unbekanntes Motiv ${unbekannt.join(", ")}; bekannt: ${namen.join(", ")}`);
  await pruefeEndpunkt();

  const cdp = await attachTo("workspace", port, REPO_NAME);
  if (!cdp) throw new Error(`Kein Obsidian-Fenster mit dem Vault "${REPO_NAME}" auf Port ${port}.`);
  let fehler = 0;
  try {
    await requireVisible(cdp);
    console.log(`Instanz: ${(await bereiteInstanzVor(cdp, { pluginIds: [PLUGIN_ID, MANAGER_ID], nurVault: REPO_NAME, sprache: "en" })).hinweis}`);
    const herkunft = await herkunftAus(cdp, cwd(), PLUGIN_ID);
    await cdp.evaluate(`app.vault.setConfig("showRibbon", false); return true;`);
    await dunkelBereit(cdp, { schriftPx: SCHRIFT });
    await cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 1, y: 1, buttons: 0 });
    for (const name of namen) {
      if (nur && !nur.includes(name)) continue;
      const motiv = MOTIVE.find((m) => m.name === name);
      try {
        console.log(`  ✓ ${motiv ? await nimmMotiv(cdp, motiv, { outDir: OUT_DIR, dichte: DICHTE, herkunft }) : await ausschluss(cdp, port, herkunft)}`);
      } catch (e) {
        fehler++;
        console.log(`  ✗ ${name}: ${(e as Error).message}`);
      }
    }
  } finally {
    cdp.close();
  }
  if (fehler > 0) throw new Error(`${fehler} Motiv(e) offen`);
  console.log("\nJetzt die Bilder ANSEHEN: dunkel, englisch, Vorschlag sinnvoll.");
}

main().then(() => exit(0), (e: Error) => { console.error(e.message); exit(1); });
