// vendored from obsidian-kit@0.168.0, src/obsidian/ghost-text.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/**
 * ghost-text — Geistertext im CM6-Editor: Zustandsfeld mit Widget am Cursor, Durchtippen, ganze oder wortweise Übernahme und die Tasten
 * dazu (Tab, Pfeil rechts, Escape). Wann ein Vorschlag entsteht und woher er kommt, bleibt beim Träger. Importiert `@codemirror/*`, steht
 * deshalb nicht in `obsidian/index`; der Träger führt die Pakete als `external`. Die Regel für die CSS-Klasse bringt der Träger mit, etwa
 * `.x-ghost { color: var(--text-faint); pointer-events: none; white-space: pre-wrap; }` (`pre` schneidet einen langen Vorschlag am Rand ab). Aus der App `ghostline`.
 */
import { Annotation, Prec, StateEffect, StateField, type EditorState, type Extension, type TransactionSpec } from "@codemirror/state";
import { Decoration, EditorView, keymap, WidgetType } from "@codemirror/view";
import { nextWordLength, typeThrough } from "../kit/ghost-text";

export interface Ghost { pos: number; text: string }

/** Was Tab tut. */
export type GhostTabAction = "accept-all" | "accept-word" | "none";

export interface GhostKeyHandlers {
  tabAction(): GhostTabAction;
  vimActive(view: EditorView): boolean;
  onAccept(view: EditorView, mode: "all" | "word"): boolean;
  onDismiss(view: EditorView): boolean;
}

class GhostWidget extends WidgetType {
  constructor(readonly text: string, readonly cls: string) { super(); }
  eq(other: GhostWidget): boolean { return other.text === this.text && other.cls === this.cls; }
  toDOM(): HTMLElement {
    const span = createSpan({ cls: this.cls, text: this.text });
    span.setAttribute("aria-hidden", "true");
    return span;
  }
  ignoreEvent(): boolean { return true; }
}

/** Ein Satz aus Feld, Effekt, Annotation und Tasten; `cls` ist die CSS-Klasse des Widgets. Einmal je Plugin erzeugen. */
export function createGhostText(cls: string) {
  const setGhost = StateEffect.define<Ghost | null>({
    map: (g, change) => (g ? { pos: change.mapPos(g.pos), text: g.text } : null),
  });
  /** Markiert Transaktionen der Übernahme: keine Nutzereingabe. */
  const ghostOwn = Annotation.define<boolean>();

  const field = StateField.define<Ghost | null>({
    create: () => null,
    update(value, tr) {
      for (const e of tr.effects) if (e.is(setGhost)) return e.value;
      if (value === null) return null;
      if (tr.docChanged) {
        let single: { from: number; to: number; inserted: string } | null = null;
        let count = 0;
        tr.changes.iterChanges((fromA, toA, _fromB, _toB, inserted) => { count++; single = { from: fromA, to: toA, inserted: inserted.toString() }; });
        if (count !== 1 || single === null) return null;
        const c: { from: number; to: number; inserted: string } = single;
        const rest = typeThrough(value.text, value.pos, c.from, c.to, c.inserted);
        if (rest === null || rest === "") return null;
        const pos = value.pos + c.inserted.length;
        return tr.state.selection.main.head === pos ? { pos, text: rest } : null;
      }
      if (tr.selection && (tr.state.selection.main.head !== value.pos || !tr.state.selection.main.empty)) return null;
      return value;
    },
    provide: (f) => EditorView.decorations.from(f, (g) =>
      g ? Decoration.set([Decoration.widget({ widget: new GhostWidget(g.text, cls), side: 1 }).range(g.pos)]) : Decoration.none),
  });

  /** `ghost` überschreibt das Feld: die Session übergibt, was ihr Zustand zeigt (eine Quelle der Wahrheit). */
  function acceptSpec(state: EditorState, mode: "all" | "word", ghost?: Ghost | null): TransactionSpec | null {
    const g = ghost === undefined ? state.field(field, false) : ghost;
    if (!g || g.text === "" || g.pos > state.doc.length) return null;
    const text = mode === "all" ? g.text : g.text.slice(0, nextWordLength(g.text));
    const rest = g.text.slice(text.length);
    const end = g.pos + text.length;
    return {
      changes: { from: g.pos, insert: text },
      selection: { anchor: end },
      effects: setGhost.of(rest ? { pos: end, text: rest } : null),
      annotations: ghostOwn.of(true),
      userEvent: "input.complete",
    };
  }

  /** Reagiert nur bei sichtbarem Ghost; sonst `false`, und die Taste geht an Obsidian
   *  (Listen-Einrücken), Vim oder den Cursor weiter (Spec § 6.5). */
  function extension(h: GhostKeyHandlers): Extension {
    const has = (v: EditorView) => v.state.field(field, false) !== null;
    return Prec.highest(keymap.of([
      { key: "Tab", run: (v) => {
        if (!has(v)) return false;
        const a = h.tabAction();
        if (a === "none") return false;
        return h.onAccept(v, a === "accept-word" ? "word" : "all");
      } },
      { key: "ArrowRight", run: (v) => (has(v) ? h.onAccept(v, "word") : false) },
      // Escape bricht immer ab (Timer, laufende Anfrage — Spec § 4 A7), verbraucht die Taste aber nur,
      // wenn ein Ghost sichtbar ist und Vim nicht aktiv ist; sonst bekommt Obsidian bzw. Vim sie.
      { key: "Escape", run: (v) => { const consume = has(v) && !h.vimActive(v); h.onDismiss(v); return consume; } },
    ]));
  }

  return { field, setGhost, ghostOwn, acceptSpec, keymap: extension };
}
