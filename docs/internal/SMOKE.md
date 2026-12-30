---
plugin: ghostline
bereich: internal
summary: "Der Treiber scripts/gui-smoke.ts fährt die Prüfpunkte G1 bis G26 gegen eine Obsidian-Zweitinstanz (eigenes Profil, eigener Port 9396, CDP-Lock für diesen Port)."
---

# GUI-Smoke Ghostline

Der Treiber `scripts/gui-smoke.ts` fährt die Prüfpunkte G1 bis G26 gegen eine Obsidian-Zweitinstanz (eigenes Profil, eigener Port 9396, CDP-Lock für diesen Port). Das Rezept steht im Kopf der Datei. Der LLM-Server ist der zentrale Stub (`tools/obsidian-cdp/llm-stub.ts`, mit FIM-Route; `startFakeLlm` im Treiber ist nur eine dünne Hülle darüber) und der Fake-Manager kommt aus der Brücke (`installFakeManager`/`entferneFakeManager`); es fließt kein echter Schlüssel und keine echte URL. Der Treiber baut den Manager-Slot am Ende auch bei Abbruch ab und prüft ihn gegen den Zustand vor dem Lauf (CORE-TEST-21).

Erwartete Bilanz: `Smoke 26 gruen · 0 rot · 0 uebersprungen · 0 nichts gemessen · von 26 Pruefpunkten`. DOM-Prüfungen sind kein Layout-Beweis: wie die Statusleiste aussieht, zeigt kein Punkt.

| Punkt | Was | Erwartung |
|---|---|---|
| G1 | Vorschlag erscheint (`Schreiben.md`, Leerzeichen am Zeilenende) | `.ghostline-ghost` binnen 2000 ms |
| G2 | Tab übernimmt | Zeile endet auf `in den Park`, kein Ghost mehr |
| G3 | Pfeil rechts nimmt ein Wort | Zeile endet auf `in`, Ghost ` den Park`; der Detailtext nennt `document.hasFocus()`/`EditorView.hasFocus` nach dem Trigger, vor und nach dem Pfeil sowie `frueherSchluss` vorher/nachher (Daten zur Fokus-Hypothese des Final-Reviews, kein Urteil) |
| G4 | Escape verwirft | Ghost weg, Zeile unverändert |
| G5 | Durchtippen | Tippen von `in` lässt ` den Park` stehen, Fake-Zähler unverändert |
| G6 | Tippen bricht ab | Fake meldet binnen 1000 ms eine vorzeitig geschlossene Verbindung |
| G7 | Tab ohne Vorschlag rückt ein (`Liste.md`) | Zeile 2 beginnt mit Tab oder Leerzeichen, keine Anfrage |
| G8 | Keine Vorschläge in Codeblock, Frontmatter, `Clippings/`, `ghostline: false` | Ghost null und Fake-Zähler steigt nicht, ein Zeichen wurde wirklich getippt |
| G9 | Vim: Ghost nur im Insert-Modus | Ghost im Insert, nach Escape weg und `.cm-fat-cursor` da; läuft zuletzt |
| G10 | Eigenes Hotkey `Mod+Shift+L` auf `ghostline:accept` ohne Vorschlag (Spec § 6.5) | Messung: Text unverändert, keine Notice; ob der Editor die Taste bekam, steht im Detail |
| G11 | Statusleiste | `aria-pressed` und `is-ok`; Klick: `is-off`, Label `Ghostline: off/aus`; Klick: wieder an |
| G12 | Nicht erreichbar | `is-error` binnen 3000 ms; nach Neustart des Fake und „Vorschlag jetzt holen“ `is-ok` und Ghost binnen 2000 ms |
| G13 | Anfrageweg automatisch | `qwen2.5-coder-smoke` sendet an `/v1/completions`, `smoke-chat` an `/v1/chat/completions` |
| G14 | Modellwahl schlägt Default | Body trägt `qwen2.5-coder-smoke`, nicht `smoke-chat` |
| G15 | Schlüssel wird vor dem Fensterschnitt geschwärzt (`Schluessel.md`, `contextChars` 300) | Keine Zeile des Schlüsselkörpers im Anfrage-Body, `[redacted-private-key]` vorhanden |
| G16 | `data.json` des Plugins im Staging-Vault nach dem ganzen Lauf trägt weder Schlüssel noch Endpunkt-Liste (Schlüsselbund-Anordnung vom 2026-10-03) | Alle Top-Level-Schlüssel liegen in der `normalizeSettings`-Whitelist (kein `apiKey`, `url`, `endpoints`); `choice` und `enabled` sind vorhanden, sonst „nichts gemessen“ |
| G17 | Kein Vorschlag im leeren Listenpunkt (`Liste.md`, Zeile `- `), nach der Ruhe wirklich getippt | Ghost null, Fake-Zähler steigt nicht, ein Zeichen getippt; Positivkontrolle `- Erster Punkt ` zeigt einen Ghost |
| G18 | Tab-Kette: nach der Übernahme fragt das Plugin ohne Tastendruck weiter, Tab nimmt den zweiten Vorschlag | Fake antwortet `bis zum Meer.` und `Dann baden wir.`; genau eine Kettenanfrage, Zeile endet auf `bis zum Meer. Dann baden wir.`, kein Ghost |
| G19 | Kein Endpunkt (Fake-Manager entfernt) | `is-warning` ohne `aria-pressed`; echter Klick ruft `app.setting.open` auf und der aktive Tab ist `ghostline` (die Einstellungen öffnen in der Zweitinstanz als Pop-out, ein DOM-Check im Hauptfenster sähe sie nicht), `enabled` bleibt an, kein `is-off`, keine Anfrage |
| G20 | Einstellungen: der echte, geöffnete Tab zeichnet Quelle und Anfrage-Abschnitt der Kit-Verbindung (zweimal geöffnet: mit und ohne Manager) | Mit Manager: Quellenzeile, Anfrage-Abschnitt, keine lokale Liste und kein Text „local list“; ohne Manager: Kit-Hinweis „No LLM Endpoint Manager found“, kein Eingabefeld für weitere Endpunkte |
| G21 | Gemma 4 ohne Öffner im Chat-Weg (Modell `google/gemma-4-e4b`): der Fake streamt das Denken ohne Öffner, `<channel|>` schließt es, dann `in den Park` | Der Ghost ist `in den Park`, nie ein Satz aus dem Denken; die letzte Anfrage ging an `/v1/chat/completions` |
| G22 | Gemma 4 ohne Öffner im FIM-Weg (Modell `gemma-4-qwen2.5-coder-smoke`, eigener schmaler Client): dieselbe Antwort in `choices[].text` | Der Ghost ist `in den Park`; die letzte Anfrage ging an `/v1/completions` |
| G23 | Langer Vorschlag bricht um (`Schreiben.md`, 148 Zeichen, Notizbereich 560 und 1000 CSS-Pixel, Schrift 28) | Jedes Client-Rechteck von `.ghostline-ghost` liegt in `.cm-content`, mindestens zwei Zeilen, die erste beginnt am Cursor und auf seiner Höhe, der Cursor bleibt stehen; Pfeil rechts nimmt `in`, der Rest erfüllt dasselbe; Tab übernimmt den ganzen Text |
| G24 | Gewählter Endpunkt fällt aus (`disabled`, `not-found`, `secret-missing`), ein zweiter Endpunkt stünde bereit | Vorher eine Anfrage an `smoke-chat`, danach keine am Fake, kein Ghost, `is-warning` mit dem Grund; ein gelöschter Endpunkt steht in den Einstellungen als „chosen endpoint no longer exists“; wieder eingeschaltet geht die Anfrage hinaus; mit „automatisch“ geht sie an den zweiten Endpunkt |
| G25 | Kontext nach dem Cursor (`Danach.md`, Cursor am Ende der dritten Zeile, `contextAfterChars` 0, 37, 300) | Je Wert eine Anfrage an `/v1/chat/completions`; hinter `<cursor/>` steht in der Nutzernachricht genau der Anfang des Notizrests in dieser Länge (bei 0 nichts, 300 liegt über der früher festen Grenze 200) |
| G26 | Vorschlag wiederholt nichts hinter dem Cursor, `contextAfterChars` 0: der Fake antwortet `in den Park` plus den Anfang der Folgezeile (kurz) bzw. die ganze Folgezeile (über 250 Zeichen) | In beiden Fällen ist der Ghost genau `in den Park` und hinter `<cursor/>` wurde nichts gesendet |

## Stand G25/G26

Beide Punkte setzen die Einstellung „Context after the cursor“ voraus. Gegen eine Fassung ohne sie (obsidian-kit bis 0.168.0) sind sie rot: die Anfrage trägt fest bis zu 200 Zeichen, und eine längere Wiederholung bleibt im Vorschlag stehen. Der Selbsttest vor dem Lauf prüft, dass die Auswertung der Anfrage „nichts“, „etwas“ und „keine Marke“ unterscheidet.

## Verhalten des Treibers

Der Port ist Pflicht (`--port <n>`), es gibt keinen Default im Code. Jede Prüfgruppe läuft in einem eigenen try/catch: wirft sie, werden ihre fehlenden Punkte als „nichts gemessen“ mit dem Fehlertext geführt, der Lauf geht weiter, und die Bilanz mit Nenner 26 wird in jedem Fall gedruckt; der Exit-Code ist ungleich 0, sobald ein Punkt nicht grün ist. Vor dem Lauf werden Einstellungen-Fenster und zusätzliche Leaves geschlossen. Ein Build im Vault mit ungeklärter Herkunft bricht den Lauf ab (alles „nichts gemessen“). G8 trägt je Fall eine Positivkontrolle (Schreiben.md, An.md ohne Flag, Clippings/Fremd.md mit leerem Ausschluss), die im Detailtext steht. G15 prüft numerisch, dass die Fenstergrenze im Schlüssel liegt, sonst „nichts gemessen“.

## Gegenprobe G15

Der Treiber prüft vor jedem Lauf mit einem synthetischen undichten Body, dass die Auswertung rot werden kann (Selbsttest). Zusätzlich wurde 2026-10-03 mit einem Scratch-Build die alte Reihenfolge nachgestellt (Fenster zuerst schneiden, dann nur die Paarregel schwärzen, ohne die Regeln für verwaiste Hälften): G15 wurde rot (2 von 28 Körperzeilen durchgelassen, Marke fehlt), alle anderen Punkte blieben grün. Der Scratch-Stand wurde danach vollständig zurückgesetzt.

## Messbefunde beim Bau

- Eine Cursorbewegung ans Zeilenende löst im Plugin selbst einen Vorschlag aus (`other-change` startet den Timer neu). Der Treiber wartet diese Anfrage beim Öffnen einer Notiz ab und verwirft den Ghost.
- Ist `Mod+Shift+L` auf `ghostline:accept` gelegt, verschluckt Obsidian die Taste auch ohne sichtbaren Vorschlag (Editor sieht kein keydown). Ohne eigenes Hotkey kommt sie durch.

## Gegenprobe G16

Der Treiber prüft vor jedem Lauf mit einer synthetischen `data.json`, die `apiKey` und `endpoints` enthält, dass die Auswertung rot werden kann (Selbsttest); eine leere oder unlesbare Datei wird als „nichts gemessen“ geführt, nicht als grün. Der Punkt liest die Datei von der Platte, nicht aus dem Renderer.

## Zeitmessung und Ruhe vor dem Trigger (Task 13c)

Jeder Punkt, der auf einen Ghost wartet, hängt seinem Detailtext „Zeit:“ an: Millisekunden vom Trigger (Texteingabe) bis zum ersten `.ghostline-ghost` (Poll 25 bzw. 40 ms) und Ankunft der ersten Anfrage am Fake relativ zum Trigger. G2 bis G5 warten nach dem Öffnen der Notiz auf Ruhe (`warteRuhe`): kein Ghost (sonst Escape), Status nicht `is-checking`, nichts unterwegs, Fake-Zähler 600 ms unverändert. Reste, die dabei auftauchen (spätes Ghost, Kettenanfrage nach Tab), stehen in der Konsole `[Gn]` und bei G3 im Detailtext („Ausgangslage“). Hintergrund: `warteAufAntwort` wartet auf `fertig() > f0`; eine noch laufende Antwort des Vorgängers würde diese Bedingung vorzeitig erfüllen und „Ghost vorher null“ erzeugen.

## Öffnen ohne feste Schlafzeiten (Final-Review S2)

`oeffne()` und der Notiz-Reset pollen statt zu schlafen: schließen, bis keine Notiz mehr offen ist; die Platte, bis der Fixture-Text dort 600 ms unverändert liegt (weicht sie ab, etwa durch ein verspätetes Speichern der vorigen Notiz, wird neu geschrieben); nach dem Öffnen, bis Editor-Puffer und Platte beide den Fixture-Text tragen und die Metadaten der Notiz da sind. Kommt das binnen 5000 ms nicht zustande, wirft `oeffne()`, und die Gruppe führt ihre Punkte als „nichts gemessen“, nie als grün. Anlass: Task 13c, G10 einmal „nichts gemessen“ (Editor 29 statt 28 Zeichen nach G8).
