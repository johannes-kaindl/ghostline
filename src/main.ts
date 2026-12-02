import { Plugin } from "obsidian";
import { mountGhostline } from "./vendor/kit-app/ghostline";

/** Alles Fachliche liegt im Kit (`obsidian-kit` `src/apps/ghostline/`, vendort unter `src/vendor/kit-app/`); dieses Plugin ruft nur den Einstieg.
 *  Die Naht (`settings`, `llm`, `saveSettings`, `setEnabled`, `target`) setzt `mountGhostline` am Plugin; GUI-Smoke und Aufnahme-Treiber lesen sie dort. */
export default class GhostlinePlugin extends Plugin {
  async onload(): Promise<void> {
    await mountGhostline(this);
  }
}
