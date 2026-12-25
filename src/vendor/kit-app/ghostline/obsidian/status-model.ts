// vendored from obsidian-kit@0.168.0, src/apps/ghostline/obsidian/status-model.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { t } from "../../../kit/i18n";
import { clipWithin } from "../../../kit/text-clip";
import type { SourceReason } from "../../../kit/endpoint-source";
import type { StatusState } from "./status-item";

/** Wendet einen Statuswechsel an. `enabled` kommt immer aus den Settings; `reason: undefined`
 *  entfernt den Grund; `ownAction` gilt nur für den Zustand, der es setzt, und fällt beim
 *  nächsten Wechsel von selbst weg. */
export const REASON_MAX = 200;

/** Server- und Proxy-Fehler können den Prompt zurückspiegeln: Gründe werden gekappt (Final-Review M4). */
export function capReason(reason: string): string {
  return clipWithin(reason, REASON_MAX);
}

export function applyStatus(prev: StatusState, patch: Partial<StatusState>, enabled: boolean): StatusState {
  const next: StatusState = { ...prev, ...patch, enabled };
  if (next.reason !== undefined) next.reason = capReason(next.reason);
  if (patch.ownAction === undefined) delete next.ownAction;
  if (next.reason === undefined) delete next.reason;
  return next;
}

const CHOSEN_FAILED: Partial<Record<SourceReason, string>> = {
  disabled: "status.chosenDisabled", "not-found": "status.chosenGone", "secret-missing": "status.chosenNoKey",
  "insecure-key": "status.keyBlocked",
};

/** „Kein Endpunkt“ oder der Grund, aus dem der gewählte ausfällt: schon übersetzt, der Klick öffnet die Einstellungen. */
export function noEndpointPatch(reason?: SourceReason): Partial<StatusState> {
  return { kind: "warning", reason: t((reason && CHOSEN_FAILED[reason]) ?? "status.noEndpoint"), ownAction: true };
}
