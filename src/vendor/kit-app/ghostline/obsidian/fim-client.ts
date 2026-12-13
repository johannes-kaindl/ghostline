// vendored from obsidian-kit@0.152.0, src/apps/ghostline/obsidian/fim-client.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** FIM-Anfrage gegen `/v1/completions` mit Roh-Prompt — eigener schmaler Client der App
 *  (Entscheidung Master 2026-10-03, n=1; Kit-Kandidat ab dem zweiten Konsumenten).
 *  Aus dem Kit genutzt (nicht kopiert): `SseTransport` und `ChatTiming`
 *  (obsidian-kit `obsidian/chat-client`), `ClockPort` (`obsidian/clock`), `authHeaders`
 *  (code-kit `pure/endpoint_config`), `normalizeEndpoint` (code-kit `pure/endpoint`).
 *  Stream-Zeilen mit `choices[0].text`: `parseCompletionSSE`
 *  (code-kit `pure/sse`). Eigen: Body-Form, Fehlerabbildung. */
import { errorMessage } from "../../../kit/error-message";
import type { ChatTiming, SseTransport } from "../../../kit-obsidian/chat-client";
import type { ClockPort } from "../../../kit-obsidian/clock";
import { authHeaders, type EndpointConfig } from "../../../kit/endpoint_config";
import { normalizeEndpoint } from "../../../kit/endpoint";
import { errorMessageFromText } from "../../../kit/error_body";
import { parseCompletionSSE } from "../../../kit/sse";
import { visibleLine } from "../../../kit/visible-line";

export interface FimRequest {
  endpoint: EndpointConfig; model: string; prompt: string;
  params: Record<string, unknown>; stop: string[]; signal: AbortSignal; onText(full: string): void;
}
export type FimResult =
  | { ok: true; text: string; finishReason?: string; timing: ChatTiming }
  | { ok: false; kind: "aborted" | "network" | "http"; detail: string; partial: string; status?: number; timing: ChatTiming };

const RESERVED = new Set(["model", "prompt", "stream", "stop"]);

/** Servermeldung für einen Fehlerkörper: Envelope, sonst einzeiliger Rohtext, sonst nur der Status. */
function httpDetail(status: number, raw: string, bodyMayBeSuccess = false): string {
  const msg = errorMessageFromText(raw, { bodyMayBeSuccess }) ?? visibleLine(raw, 200, { ellipsis: true });
  return msg === "" ? `HTTP ${status}` : `HTTP ${status}: ${msg}`;
}

/** `choices[0].text` aus einem nicht gestreamten Körper; `null`, wenn keine Completion. */
function readCompletion(raw: string): { text: string; finishReason?: string } | null {
  try {
    const j = JSON.parse(raw) as { choices?: { text?: unknown; finish_reason?: unknown }[] };
    const c0 = j.choices?.[0];
    if (typeof c0?.text !== "string") return null;
    return { text: c0.text, ...(typeof c0.finish_reason === "string" && c0.finish_reason ? { finishReason: c0.finish_reason } : {}) };
  } catch { return null; }
}

export function createFimClient(opts: { transport: SseTransport; fallbackTransport?: SseTransport; clock?: Pick<ClockPort, "now"> }) {
  const clock = opts.clock ?? { now: () => Date.now() };
  return {
    async complete(req: FimRequest): Promise<FimResult> {
      const startedAt = clock.now();
      let firstChunkAt: number | undefined;
      const timing = (): ChatTiming => ({ startedAt, ...(firstChunkAt !== undefined ? { firstChunkAt } : {}), endedAt: clock.now() });
      const url = `${normalizeEndpoint(req.endpoint.url)}/v1/completions`;
      const headers = authHeaders(req.endpoint.apiKey);
      const body = (stream: boolean): Record<string, unknown> => {
        const b: Record<string, unknown> = { model: req.model, prompt: req.prompt, stream, stop: req.stop };
        for (const [k, v] of Object.entries(req.params)) if (!RESERVED.has(k)) b[k] = v;
        return b;
      };
      let full = "";
      let raw = "";
      let buffer = "";
      let finishReason: string | undefined;
      let sawSse = false;
      const digest = (text: string): void => {
        const p = parseCompletionSSE(text);
        buffer = p.rest;
        if (!sawSse && /^\s*data:/m.test(text.slice(0, text.length - p.rest.length))) sawSse = true;
        if (p.finishReason && finishReason === undefined) finishReason = p.finishReason;
        if (p.text.length > 0) { full += p.text.join(""); req.onText(full); }
      };
      const onChunk = (chunk: string): void => {
        if (firstChunkAt === undefined) firstChunkAt = clock.now();
        raw += chunk;
        digest(buffer + chunk);
      };
      try {
        const status = await opts.transport.postStream(url, body(true), headers, onChunk, req.signal);
        if (status < 200 || status >= 300) return { ok: false, kind: "http", status, detail: httpDetail(status, raw), partial: full, timing: timing() };
        digest(buffer + "\n");
        if (!sawSse && raw.trim() !== "") {
          const done = readCompletion(raw);
          if (done === null) return { ok: false, kind: "http", status, detail: httpDetail(status, raw, true), partial: "", timing: timing() };
          req.onText(done.text);
          return { ok: true, text: done.text, ...(done.finishReason ? { finishReason: done.finishReason } : {}), timing: timing() };
        }
        return { ok: true, text: full, ...(finishReason ? { finishReason } : {}), timing: timing() };
      } catch (e) {
        const name = e instanceof Error ? e.name : "";
        if (name === "AbortError") return { ok: false, kind: "aborted", detail: "aborted", partial: full, timing: timing() };
        if (name === "StreamNetworkError" && opts.fallbackTransport) {
          let text = "";
          try {
            const status = await opts.fallbackTransport.postStream(url, body(false), headers, (t) => { text += t; }, req.signal);
            if (status < 200 || status >= 300) return { ok: false, kind: "http", status, detail: httpDetail(status, text), partial: "", timing: timing() };
            const done = readCompletion(text);
            if (done === null) return { ok: false, kind: "http", status, detail: httpDetail(status, text, true), partial: "", timing: timing() };
            req.onText(done.text);
            return { ok: true, text: done.text, ...(done.finishReason ? { finishReason: done.finishReason } : {}), timing: timing() };
          } catch (e2) {
            const n2 = e2 instanceof Error ? e2.name : "";
            return { ok: false, kind: n2 === "AbortError" ? "aborted" : "network", detail: errorMessage(e2), partial: "", timing: timing() };
          }
        }
        return { ok: false, kind: "network", detail: errorMessage(e), partial: full, timing: timing() };
      }
    },
  };
}
