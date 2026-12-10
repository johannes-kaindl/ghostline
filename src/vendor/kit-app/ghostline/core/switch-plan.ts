// vendored from obsidian-kit@0.145.0, src/apps/ghostline/core/switch-plan.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** Plan für den Ein/Aus-Schalter: was aus dem heutigen Wert und dem gewünschten Wort wird. Rechnet nur, schreibt nichts. */
export interface SwitchPlan { from: boolean; to: boolean; change: boolean }

/** `wanted` ist `"on"`, `"off"` oder fehlt (umschalten). Jedes andere Wort, auch ein leeres, ergibt `null`. */
export function planSwitch(enabled: boolean, wanted: string | undefined): SwitchPlan | null {
  if (wanted !== undefined && wanted !== "on" && wanted !== "off") return null;
  const to = wanted === undefined ? !enabled : wanted === "on";
  return { from: enabled, to, change: to !== enabled };
}
