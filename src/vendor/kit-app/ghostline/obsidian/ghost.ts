// vendored from obsidian-kit@0.159.2, src/apps/ghostline/obsidian/ghost.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { createGhostText } from "../../../kit-obsidian/ghost-text";

/** Geistertext von Ghostline (Kit `obsidian/ghost-text`); die Klasse steht in `styles.ts`. */
export const { field: ghostField, setGhost, ghostOwn, acceptSpec, keymap: ghostKeymap } = createGhostText("ghostline-ghost");
