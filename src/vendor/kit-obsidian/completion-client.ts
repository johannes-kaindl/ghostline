// vendored from obsidian-kit@0.162.0, src/obsidian/completion-client.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** Schmaler Client für `/v1/completions` mit Roh-Prompt (FIM, Ghost-Text): Stream, Wiederholung ohne Stream nach `StreamNetworkError`, Fehler als Wert. Für Chat mit
 *  Nachrichten, Werkzeugen, Fristen und Schwärzung ist `chat-client` da.
 *
 *  **Keine Frist und keine Schwärzung.** Der Aufrufer bricht über `signal` ab (beim Weitertippen ohnehin), und der Prompt ist der Text rund um den Cursor: ein
 *  Platzhalter darin käme in der Vervollständigung zurück. Wer Geheimnisse nicht senden darf, prüft vor dem Aufruf.
 *
 *  Herkunft (Welle 48, E11): ghostline `obsidian/fim-client.ts`, unverändert bis auf die Namen (`Fim…` → `Completion…`). */
import { errorMessage } from "../kit/error-message";
import { normalizeModelChars } from "../kit/llm-answer";
import type { ChatTiming, SseTransport } from "./chat-client";
import type { ClockPort } from "./clock";
import { authHeaders, EndpointInsecureError, type EndpointConfig } from "../kit/endpoint_config";
import { normalizeEndpoint } from "../kit/endpoint";
import { errorMessageFromText } from "../kit/error_body";
import { parseCompletionSSE } from "../kit/sse";
import { visibleLine } from "../kit/visible-line";

export interface CompletionRequest {
  endpoint: EndpointConfig;
  model: string;
  prompt: string;
  /** Sampling-Felder des Aufrufers; `model`, `prompt`, `stream` und `stop` setzt der Client selbst. */
  params: Record<string, unknown>;
  stop: string[];
  signal: AbortSignal;
  /** Ersetzt U+2011 und U+202F durch `-` und Leerzeichen (code-kit `normalizeModelChars`), wie `chat-client`. Vorgabe an: die Vervollständigung ist neuer Text und landet in Notizen. */
  normalizeChars?: boolean;
  /** Bekommt bei jedem Zuwachs den ganzen bisherigen Text. */
  onText(full: string): void;
}
export type CompletionResult =
  | { ok: true; text: string; finishReason?: string; timing: ChatTiming }
  | { ok: false; kind: "aborted" | "network" | "http"; detail: string; partial: string; status?: number; timing: ChatTiming };

const RESERVED = new Set(["model", "prompt", "stream", "stop"]);

/** Servermeldung für einen Fehlerkörper: Envelope, sonst einzeiliger Rohtext, sonst nur der Status. */
function httpDetail(status: number, raw: string, bodyMayBeSuccess = false): string {
  const msg = errorMessageFromText(raw, { bodyMayBeSuccess }) ?? visibleLine(raw, 200, { ellipsis: true });
  return msg === "" ? `HTTP ${status}` : `HTTP ${status}: ${msg}`;
}

/** `choices[0].text` aus einem nicht gestreamten Körper; `null`, wenn keine Completion. */
function readCompletion(raw: string, clean: (t: string) => string): { text: string; finishReason?: string } | null {
  try {
    const j = JSON.parse(raw) as { choices?: { text?: unknown; finish_reason?: unknown }[] };
    const c0 = j.choices?.[0];
    if (typeof c0?.text !== "string") return null;
    return { text: clean(c0.text), ...(typeof c0.finish_reason === "string" && c0.finish_reason ? { finishReason: c0.finish_reason } : {}) };
  } catch { return null; }
}

export interface CompletionClient { complete(req: CompletionRequest): Promise<CompletionResult> }

export function createCompletionClient(opts: { transport: SseTransport; fallbackTransport?: SseTransport; clock?: Pick<ClockPort, "now"> }): CompletionClient {
  const clock = opts.clock ?? { now: () => Date.now() };
  return {
    async complete(req: CompletionRequest): Promise<CompletionResult> {
      const startedAt = clock.now();
      let firstChunkAt: number | undefined;
      const timing = (): ChatTiming => ({ startedAt, ...(firstChunkAt !== undefined ? { firstChunkAt } : {}), endedAt: clock.now() });
      const url = `${normalizeEndpoint(req.endpoint.url)}/v1/completions`;
      let headers: Record<string, string>;
      try {
        headers = authHeaders(req.endpoint.apiKey, { url: req.endpoint.url, allowInsecureHttp: req.endpoint.allowInsecureHttp });
      } catch (e) {
        if (!(e instanceof EndpointInsecureError)) throw e;
        return { ok: false, kind: "network", detail: "the key of this endpoint is not sent unencrypted; allow it in the settings of this endpoint", partial: "", timing: timing() };
      }
      const body = (stream: boolean): Record<string, unknown> => {
        const b: Record<string, unknown> = { model: req.model, prompt: req.prompt, stream, stop: req.stop };
        for (const [k, v] of Object.entries(req.params)) if (!RESERVED.has(k)) b[k] = v;
        return b;
      };
      const clean = (t: string): string => (req.normalizeChars === false ? t : normalizeModelChars(t));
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
        if (p.text.length > 0) { full += clean(p.text.join("")); req.onText(full); }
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
          const done = readCompletion(raw, clean);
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
            const done = readCompletion(text, clean);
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
