/**
 * Steht der Vorschlag ganz im Bild? Fuer `listing.ts` und `sequenz.ts`, als Renderer-Ausdruck mit `return { passt, box, zeichen }`.
 *
 * Gemessen werden die sichtbaren Zeichen, nicht die Rechtecke des Elements: bei `white-space: pre-wrap` haengt das Leerzeichen am Zeilenumbruch ueber den
 * Rand hinaus, und ein sauber umgebrochener Vorschlag galt so als abgeschnitten (2026-12-22). `box` und `zeichen` nennen den Ueberstand in CSS-Pixeln.
 */
export const GHOST_SICHTBAR_JS = `
  const e = document.querySelector(".workspace-leaf.mod-active .ghostline-ghost");
  const rechts = e.closest(".cm-content").getBoundingClientRect().right;
  const unten = app.workspace.activeLeaf.view.contentEl.getBoundingClientRect().bottom;
  let zeichen = -Infinity;
  let tief = -Infinity;
  const w = document.createTreeWalker(e, NodeFilter.SHOW_TEXT);
  for (let n = w.nextNode(); n; n = w.nextNode()) {
    for (const m of n.data.matchAll(/\\S+/g)) {
      const r = document.createRange();
      r.setStart(n, m.index);
      r.setEnd(n, m.index + m[0].length);
      for (const q of r.getClientRects()) { zeichen = Math.max(zeichen, q.right - rechts); tief = Math.max(tief, q.bottom - unten); }
    }
  }
  const box = Math.max(...[...e.getClientRects()].map((r) => r.right - rechts));
  return { passt: zeichen <= 1 && tief <= 0, box: Math.round(box * 10) / 10, zeichen: Math.round(zeichen * 10) / 10 };
`;
