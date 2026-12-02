import { describe, expect, it } from "vitest";
import GhostlinePlugin from "../src/main";

interface Clickable { onStatusClick(): Promise<void> }

function plugin(setting: unknown) {
  const toggled: number[] = [];
  const p = Object.assign(Object.create(GhostlinePlugin.prototype) as object, {
    app: { setting },
    manifest: { id: "ghostline" },
    settings: { enabled: true },
    statusState: { enabled: true, kind: "warning", ownAction: true },
    toggleEnabled: async () => { toggled.push(1); },
  }) as unknown as Clickable;
  return { p, toggled };
}

describe("Klick auf die Statusleiste ohne Endpunkt", () => {
  it("öffnet die Einstellungen auf dem eigenen Tab und schaltet nicht um", async () => {
    const calls: string[] = [];
    const { p, toggled } = plugin({ open: () => { calls.push("open"); }, openTabById: (id: string) => { calls.push(id); } });
    await p.onStatusClick();
    expect(calls).toEqual(["open", "ghostline"]);
    expect(toggled).toEqual([]);
  });

  it("wirft nicht, wenn Obsidians internes Einstellungsobjekt nicht die erwartete Form hat", async () => {
    const { p, toggled } = plugin({ open: () => {} });
    await expect(p.onStatusClick()).resolves.toBeUndefined();
    expect(toggled).toEqual([]);
  });
});
