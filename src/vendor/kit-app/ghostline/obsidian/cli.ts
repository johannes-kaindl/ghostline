// vendored from obsidian-kit@0.152.0, src/apps/ghostline/obsidian/cli.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** Die Befehle von Ghostline am Obsidian-CLI (Vertrag: code-kit `cli-contract`, Anmeldung: obsidian-kit `cli-actions`). Jede Aktion übersetzt nur: Der
 *  Schalter läuft über `setEnabled` wie Befehl, Statusleiste und Einstellungen, die Auflösung ist dieselbe wie vor jeder Anfrage. Die Texte sind Englisch
 *  und laufen nicht über die Sprachtexte des Plugins. Was am Vorschlag selbst hängt (annehmen, verwerfen, jetzt vorschlagen), braucht Editor und Cursor und
 *  hat keinen Befehl. */
import type { Plugin } from "obsidian";
import { registerCliActions, type CliAction, type CliCall, type CliRegistration } from "../../../kit-obsidian/cli-actions";
import { findEndpointManager } from "../../../kit-obsidian/endpoint-source";
import type { EndpointSourceResult } from "../../../kit/endpoint-source";
import { CliActionError, cliStateText, type CliOutcome } from "../../../kit/cli-contract";
import { parsePatterns } from "../../../kit/ignore";
import { visibleLine } from "../../../kit/visible-line";
import { planSwitch, type SwitchPlan } from "../core/switch-plan";
import type { GhostlineController } from "./controller";

/** Gründe des Managers, die eine Antwort nennen darf. Der Manager ist ein fremdes Plugin: Ein anderes Wort von dort wird nicht wiederholt. */
const REASONS: Readonly<Record<string, string>> = {
  "no-endpoint": "it offers no endpoint for chat",
  "not-found": "the chosen endpoint does not exist any more",
  disabled: "the chosen endpoint is switched off",
  "secret-missing": "the key of the chosen endpoint is missing in the keychain",
};

const MANAGER_HINT = "Ghostline takes its endpoint only from the LLM Endpoint Manager plugin.";

/** Warum die Auflösung kein Ziel ergab. Weder Adresse noch Schlüssel gehen in die Meldung. */
function noTarget(host: GhostlineController, source: EndpointSourceResult | null): CliActionError {
  if (!findEndpointManager(host.plugin.app)) {
    return new CliActionError("not-found", "no endpoint: the LLM Endpoint Manager plugin is not installed or not enabled", MANAGER_HINT);
  }
  if (source === null || source.reason === "unreachable") return new CliActionError("failed", "the LLM Endpoint Manager did not answer", MANAGER_HINT);
  if (source.config) return new CliActionError("not-found", "no endpoint: the endpoint has no model, neither chosen in Ghostline nor as its default", MANAGER_HINT);
  const reason = source.reason !== undefined && Object.prototype.hasOwnProperty.call(REASONS, source.reason) ? source.reason : "no-endpoint";
  return new CliActionError("not-found", `no endpoint: ${REASONS[reason]} (${reason})`, MANAGER_HINT);
}

/** Der Name, den der Manager dem Endpunkt gibt. Nur das Namensfeld: der Eintrag trägt auch die Adresse. */
function endpointName(host: GhostlineController, id: string | undefined): string | undefined {
  if (id === undefined) return undefined;
  try {
    const label: unknown = findEndpointManager(host.plugin.app)?.get(id)?.label;
    return typeof label === "string" && label !== "" ? cliStateText(label) : undefined;
  } catch { return undefined; }
}

async function endpoint(host: GhostlineController): Promise<CliOutcome> {
  const { target, source } = await host.resolution();
  if (!target) throw noTarget(host, source);
  const id = source?.endpointId;
  const name = endpointName(host, id);
  const model = cliStateText(target.model);
  // Eine Wahl, die der Manager nicht liefern konnte, fällt auf „Automatisch“ zurück: das gehört in die Antwort.
  const skipped = source?.reason !== undefined && Object.prototype.hasOwnProperty.call(REASONS, source.reason) ? source.reason : undefined;
  const where = name ?? id ?? "an endpoint without an id";
  return {
    summary: `The next suggestion request would go to ${where} with model ${model}.`,
    effect: "none",
    details: [
      ...(id === undefined ? [] : [`endpoint id: ${id}`]),
      `family: ${target.family ?? "unknown"}`,
      `backend: ${target.backend}`,
      ...(skipped === undefined ? [] : [`the endpoint chosen in Ghostline was skipped, the automatic one is used: ${REASONS[skipped]} (${skipped})`]),
    ],
    data: {
      ...(id === undefined ? {} : { endpoint_id: cliStateText(id) }),
      ...(name === undefined ? {} : { endpoint: name }),
      model, family: target.family, backend: target.backend,
      ...(skipped === undefined ? {} : { chosen_skipped: skipped }),
    },
  };
}

const onOff = (on: boolean): string => (on ? "on" : "off");

function switchPlanOf(host: GhostlineController, call: CliCall): SwitchPlan {
  const plan = planSwitch(host.settings.enabled, call.values.state);
  if (plan === null) throw new CliActionError("usage", `state "${visibleLine(call.values.state ?? "", 40, { ellipsis: true })}" is not on or off`, "Give state=on or state=off, or leave state out to flip the switch.");
  return plan;
}

function switchOutcome(plan: SwitchPlan, verb: "Would turn" | "Turned"): CliOutcome {
  return {
    summary: plan.change ? `${verb} suggestions ${onOff(plan.to)}.` : `Suggestions are already ${onOff(plan.to)}.`,
    effect: plan.change ? "changed" : "unchanged",
    data: { enabled_before: plan.from, enabled_after: plan.to },
  };
}

async function toggle(host: GhostlineController, call: CliCall): Promise<CliOutcome> {
  const plan = switchPlanOf(host, call);
  if (plan.change) await host.setEnabled(plan.to);
  return switchOutcome(plan, "Turned");
}

export function ghostlineCliActions(host: GhostlineController): CliAction[] {
  return [
    {
      name: "endpoint",
      description: "Resolve which endpoint and model the next suggestion request would go to, the same way a request does, through the LLM Endpoint Manager: endpoint id and name, model, family and backend. Never the server address or a key. Writes nothing and sends no text of a note.",
      writes: false,
      run: () => endpoint(host),
    },
    {
      name: "toggle",
      description: "Turn suggestions on (state=on) or off (state=off); without state the switch is flipped. Saves the setting of the plugin; no note is touched. While on, typing in an editor sends the text around the cursor to the endpoint, and a suggestion enters the note only when it is accepted there. Turning off dismisses the suggestions visible in open editors.",
      writes: true,
      stateOnly: true,
      dryRun: true,
      params: [{ name: "state", value: "<on|off>", description: "The wanted position of the switch; leave it out to flip it." }],
      preview: (call) => switchOutcome(switchPlanOf(host, call), "Would turn"),
      run: (call) => toggle(host, call),
    },
  ];
}

/** Was der Statusbefehl zeigt: Schalter, kurze Einstellungswerte und die Art des letzten Zustands. Nie den Grundtext der Statusleiste (ein Server kann den
 *  Prompt zurückspiegeln), nie die Ausschlussmuster selbst, nie Endpunkt, Modell, Adresse oder Schlüssel. */
export function ghostlineCliState(host: GhostlineController): Record<string, unknown> {
  const s = host.settings;
  const status = host.statusSnapshot();
  return {
    enabled: s.enabled,
    tab_action: s.tabAction,
    request_path: s.requestPath,
    delay_ms: s.delayMs,
    context_chars: s.contextChars,
    exclude_patterns: parsePatterns(s.excludePatterns).rules.length,
    status_bar: s.showStatusBar,
    endpoint_pinned: s.choice.endpointId !== undefined,
    status_kind: status.kind,
    no_endpoint: status.ownAction === true,
    ...(status.lastFirstWordMs !== undefined ? { first_word_ms: Math.round(status.lastFirstWordMs) } : {}),
  };
}

export function registerGhostlineCli(plugin: Plugin, host: GhostlineController): CliRegistration {
  return registerCliActions(plugin, ghostlineCliActions(host), { state: () => ghostlineCliState(host) });
}
