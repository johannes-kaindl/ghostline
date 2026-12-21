# AGENTS — ghostline

## Project character

Ghostline ist ein Obsidian-Plugin (ID `ghostline`, desktop-only, `minAppVersion` 1.15.1): Inline-Ghost-Text-Vervollständigung für die aktuelle Zeile, betrieben von einem lokalen LLM; Tab übernimmt den Vorschlag. Spec und Plan liegen im Cockpit `25_Coding/obsidian-plugins/ghostline/_SDD/`. Dach-Regeln (Kit-first, Zuständigkeit, UI-STANDARD): `../../AGENTS.md`.

Zuständigkeit: Ghostline besitzt die Zeilenvervollständigung im Editor. Endpunkte, Schlüssel und Modell-Listen gehören dem `llm-endpoint-manager`, Retrieval `vault-rag`, das offene Gespräch Koda. Ghostline baut davon nichts nach.

## Architecture principles

- **Der Code liegt im Kit** (`obsidian-kit` `src/apps/ghostline/`, Tests `tests/apps/ghostline/`), hier vendort unter `src/vendor/kit-app/ghostline/`. Das Plugin trägt `src/main.ts` (nur `mountGhostline`), Manifest, `styles.css`, Doku, Build, Release, GUI-Smoke, Aufnahme-Treiber und Latenzmessung. Eine Fachänderung passiert im Kit-Arbeitsbaum (Branch, Kit-Gate, Tag), dann Pin in `tools/kit-sync.json` heben, `bash tools/sync-kit.sh`, Gate, GUI-Smoke. `mountGhostline` setzt am Plugin-Objekt `settings`, `llm`, `saveSettings`, `setEnabled`, `target` (Naht der Treiber und des Dach-Werkzeugs `setPluginSetting`).
- `src/vendor/kit-app/ghostline/core/` ist rein: weder `obsidian` noch `@codemirror/*` (bewacht von `npm run check:pure`). Dort liegen Kontext, Prompt, Nachbearbeitung, Auslöser, Ausschluss, Settings-Modell.
- Kit-Code liegt vendored unter `src/vendor/` und `tests/vendor/` (Konfiguration `tools/kit-sync.json`, Aufruf `bash tools/sync-kit.sh`, Prüfung mit `--check`); nie von Hand editiert; der Stand der Pins steht nur in der Konfiguration.
- Obsidian-CLI (Stand 2026-12-04): `ghostline:status`, `ghostline:endpoint`, `ghostline:toggle` aus `src/vendor/kit-app/ghostline/obsidian/cli.ts`, angemeldet nur über die Kit-Hilfe; Beweisplan unter `~/tmp/obsidian-shell-stufe-2/beweis/ghostline/`, Beispiele im README § „Command line“.
- Settings gehen ausschließlich durch `normalizeSettings` (`src/vendor/kit-app/ghostline/core/settings.ts`): code-kit `validateSettings` als Whitelist (Fremdfelder fallen weg), Zahlen geklemmt, nie eine URL oder ein Schlüssel in `data.json`.
- Endpunkt, Token und Modell-Liste kommen vom `llm-endpoint-manager` über das Kit-Modul `endpoint-source`; Schlüssel liegen im Obsidian-Schlüsselbund. `minAppVersion` 1.15.1 ist der Dach-Floor (aktuelle öffentliche Obsidian-Version) und der Floor der vendorten Kit-Dateien ab 0.116.0.
- Sampling schreibt das Plugin nie fest: `completeParams` (`src/vendor/kit-app/ghostline/obsidian/paths.ts`) löst die FIM-Werte aus der Kit-Tabelle `sampling-profiles`, Modus `complete`; der Chat-Pfad bekommt sie von der Kit-Verbindung (`createLlmConnection`, `managerOnly`, `llm.complete`). Keine feste Temperatur im Plugin-Code. Der FIM-Pfad meldet über `llm.session` (`recordRequest`, `report`), der Chat-Pfad über die Verbindung selbst, damit es eine Sitzung gibt.
- Zwei Anfragewege hinter einer Schnittstelle (`CompletionPath`): Chat über den Kit-Chat-Client, FIM über den eigenen schmalen Client `src/vendor/kit-app/ghostline/obsidian/fim-client.ts` (reguläres Kit-Modul erst ab dem zweiten Konsumenten). FIM gibt es nur für Familien mit gemessenem Eintrag in `FIM_TEMPLATES` (aktuell Qwen2.5-Coder).
- Die Session erzwingt die Gesamtfrist je Anfrage selbst (`REQUEST_DEADLINE_MS`), weil der FIM-Client keinen Leerlauf-Timeout kennt.

## Commands

- `npm run gate` — lint, typecheck (src, test, scripts), test, check:pure, build; muss 0 Fehler und 0 Warnungen liefern. Vor jedem Commit, mit `&&` verkettet.
- `npm run smoke:gui -- --port <n>` — GUI-Smoke G1–G22 gegen eine Zweitinstanz von Obsidian. Rezept (Profil, Port, Lock, Restricted Mode, Vertrauensdialog, `--setup` für den Staging-Vault) steht im Kopfkommentar von `scripts/gui-smoke.ts`; Prüfpunkte in `docs/internal/SMOKE.md`. Je Messlauf ein frischer Obsidian-Prozess, Lock für den eigenen Port, `release` direkt nach dem Lauf.
- `npm run latency -- --endpoint <url> --models a,b --runs 5` — Latenzmessung (`scripts/latency.ts`, Spec § 9.5). **Nur nach Absprache mit dem Master**: JIT in LM Studio lädt Modelle und verdrängt die anderer Sessions. Nie im Gate, nie von Tests aufgerufen; die reinen Teile (`scripts/latency-lib.ts`) prüft `tests/latency-lib.test.ts` (bleibt im Plugin).
- `npm run deploy` — baut und kopiert nach `$OBSIDIAN_PLUGIN_DIR`.
- `npm run release` — delegiert an `../../tools/release/`; fährt der Master nach Freigabe durch Johannes.

## Conventions

- Conventional Commits, Commit nur mit expliziten Pfaden, Gate vor jedem Commit.
- Texte nur im Kit (`src/apps/ghostline/strings.ts`), Schlüssel immer in `en` und `de`.
- Styles nur mit Theme-Variablen (UI-STANDARD §3); eigene Regeln stehen in `GHOSTLINE_CSS` (Kit), `styles.css` ist Kopie davon plus Kit-Bausteine (`tests/kit-css.test.ts`).
- Beim Schreiben (Tippen) erscheint nie eine Notice; Fehler gehen in die Statusleiste.
- Markdown: ein Absatz, eine Zeile.
- `noUncheckedIndexedAccess` ist an.

## Gotchas

- `@codemirror/state` und `@codemirror/view` sind in `esbuild.config.mjs` als `external` gesetzt: Obsidian liefert CM6 zur Laufzeit, gebündelt entstünde eine zweite Instanz.
- Die `package.json` pinnt `@codemirror/state` (6.5.0), `@codemirror/view` (6.38.6) **und `obsidian` (1.13.1)** exakt, weil `obsidian` den State als exakte Peer-Version verlangt: mit `"obsidian": "latest"` löst `npm install` ohne Lock auf 1.14.4 auf (peer `@codemirror/state` 6.7.6) und bricht mit ERESOLVE; das Lock hielt 1.13.1, `npm ci` merkte es nicht. Ein Versionssprung von `obsidian` hebt die CodeMirror-Pins mit.
- **Restgrenze der Schwärzung (Spec § 8, dokumentiert in `docs/explanation/privacy.md`):** `buildContext` schwärzt VOR dem Fensterschnitt und entfernt auch verwaiste Schlüssel-Hälften. Sitzt der Cursor aber in einem PEM-Block, der größer ist als das untersuchte Fenster (`max(contextChars*3, 16384)` + 512 Zeichen davor), ist das Mittelstück nicht erkennbar und geht im Klartext hinaus. Die Reihenfolge schwärzen-dann-schneiden nie umkehren; G15 im Smoke bewacht sie.
- **G10:** Ein vom Nutzer auf `ghostline:accept` gelegtes Hotkey wird von Obsidian auch ohne sichtbaren Vorschlag verschluckt. Das ist eine Messung, kein Plugin-Fehler; die Doku rät, die Accept-Befehle nicht auf anderweitig gebrauchte Tasten zu legen. Tab, Pfeil rechts und Escape gehen nur bei sichtbarem Ghost durch den Plugin-Handler.
- **Lehren aus dem Review-Fokus des Plans** (jede hat einen Test, der sie hält): (1) Tab ohne sichtbaren Vorschlag muss in einer Liste einrücken, auch direkt nach einem verworfenen Vorschlag (`tests/apps/ghostline/ghost-keymap.test.ts` im Kit, G7). (2) Eine Antwort, die nach dem Abbruch eintrifft, darf keinen Ghost an einer alten Position zeigen (`requestId`-Prüfung in `suggestion.ts` und Session). (3) Dollarbeträge im Fließtext sind keine Formel (`context-type.test.ts`). (4) Ein Notizpfad mit Unterordnern unter einer Freigabe-Regel (`*` + `!Notes/**`) bleibt aktiv, `Clippings/x.md` nicht (`exclusion.test.ts`). (5) Wiederholt das Modell den Satzanfang, fällt die Wiederholung weg und die Naht hat genau ein Leerzeichen (`postprocess.test.ts`).
- Der Ausschluss-Cache merkt sich auch `false`, solange die Metadaten einer Notiz nicht geladen sind; `invalidate()` hängt an `metadataCache` `changed` und `resolved`.
- Eine Cursorbewegung löst selbst einen Vorschlag aus; Smoke-Messungen beginnen deshalb erst nach einer Ruhephase und verwerfen den Ghost per Escape.
- Das Plugin trägt keine eigene Endpunkt-Liste. Fehlt der Manager, zeigt die Statusleiste „kein Endpunkt“ und ein Klick öffnet die Settings.

## Memory

Befunde und Entscheidungen stehen im Cockpit `25_Coding/obsidian-plugins/ghostline/`; hier nur, was für jede Session im Repo gilt.

## Abweichungen von der Leitkonvention

- UI-STANDARD §5 (Settings über `mergeSettings`): stattdessen `normalizeSettings` über `validateSettings` (Whitelist), weil `mergeSettings` Defaults auffüllt, aber Fremdfelder nicht verwirft; die Whitelist ist die Datenschutz-Zusage aus Spec § 8.1. gilt-solange: mergeSettings keine Whitelist kennt

## UI-Abweichungen

- **stream-area** — Grund: Teilantworten erscheinen als CM6-Ghost-Text am Cursor (Streaming-Antwortbereich laut UI-STANDARD §8 trägt Reasoning-Details, Tail, Phasenzeile, Abbruchknopf und Scroll-Folgen), die es in einem Editor-Ghost-Text nicht gibt; Abbruch ist Tippen oder Escape. — gilt-solange: `src/vendor/kit-app/ghostline/obsidian/ghost-field.ts` enthaelt `class GhostWidget extends WidgetType`
