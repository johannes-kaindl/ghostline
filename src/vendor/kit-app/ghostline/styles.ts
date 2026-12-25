// vendored from obsidian-kit@0.168.0, src/apps/ghostline/styles.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { DROPDOWN_MEASURE_CSS } from "../../kit-obsidian/dropdown-measure";
/** Eigene Regeln von Ghostline (nur Theme-Variablen, UI-STANDARD §3). Das Plugin kopiert den Text in seine `styles.css`, vor die Kit-Bausteine. */
export const GHOSTLINE_CSS = DROPDOWN_MEASURE_CSS + `
.ghostline-ghost { color: var(--text-faint); pointer-events: none; white-space: pre-wrap; }
.ghostline-status { display: inline-flex; align-items: center; gap: var(--size-4-1); cursor: pointer; }
.ghostline-status-icon { display: inline-flex; }
.ghostline-status.is-ok .ghostline-status-icon { color: var(--text-success); }
.ghostline-status.is-error .ghostline-status-icon { color: var(--text-error); }
.ghostline-status.is-warning .ghostline-status-icon { color: var(--text-warning); }
.ghostline-status.is-checking .ghostline-status-icon,
.ghostline-status.is-off .ghostline-status-icon { color: var(--text-muted); }
.ghostline-status.is-checking .ghostline-status-icon svg { animation: ghostline-spin 1s linear infinite; }
@keyframes ghostline-spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .ghostline-status.is-checking .ghostline-status-icon svg { animation: none; } }
`;
