// vendored from code-kit@0.129.2, src/ts/pure/completion-clean.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// New in code-kit (Welle 48, E13): lifted from ghostline `core/postprocess.ts`, which cleans what a model answers as the CONTINUATION of a
// note at the cursor, before that text is inserted. THE RESULT IS WRITTEN INTO A NOTE: a test holds a copy of the ghostline code against it.
//
// What it does, in this order: strips a cursor marker the model echoed, a surrounding code fence, `$$` and quotation marks; keeps the first
// line only; drops the part the model repeated from the text before the cursor and the part that repeats the text after it; puts one space at
// the seam where words would stick together. While a stream is running (`final: false`) it holds back a half word, and everything as long as
// the answer still looks like a repetition of the sentence before the cursor.
//
// ONE DIFFERENCE FROM THE ORIGINAL, only in running time: both overlap searches and the "may still become a repetition" test compared every
// word start of the text with `startsWith` and trimmed each slice, which is quadratic on repetitive text ("a a a a …", which a model in a loop
// does produce). Here they are one Knuth-Morris-Pratt pass, and the trailing-blank strip is `trimEnd`. Everything is linear.

const QUOTES: readonly (readonly [string, string])[] = [["\"", "\""], ["'", "'"], ["„", "“"], ["“", "”"], ["»", "«"], ["«", "»"]];
const WORDCH = /[\p{L}\p{N}]/u;
const BLANK = /\s/;

export interface CleanCompletionOptions {
  /** A marker the prompt put at the cursor and the model may repeat; its first occurrence is removed. Default none. */
  cursorMark?: string;
}

function stripWrappers(s: string, cursorMark: string): string {
  let t = cursorMark === "" ? s : s.replace(cursorMark, () => "");
  if (t.trimStart().startsWith("```")) t = t.trimStart().replace(/^```[^\n]*\n?/, "");
  t = t.replace(/\n?```\s*$/, "");
  t = t.replace(/^\$\$|\$\$$/g, "");
  const trimmed = t.trim();
  for (const [o, c] of QUOTES) {
    if (trimmed.length >= 2 && trimmed.startsWith(o) && trimmed.endsWith(c)) { t = trimmed.slice(o.length, -c.length); break; }
  }
  return t;
}

function boundaryAfter(s: string, len: number): boolean {
  const next = s.charAt(len);
  return next === "" || !WORDCH.test(next);
}

/** Whether a word starts at `i`: no blank there, and a blank or nothing in front. */
function startsWord(s: string, i: number): boolean {
  return !BLANK.test(s.charAt(i)) && (i === 0 || BLANK.test(s.charAt(i - 1)));
}

/** KMP failure table of `pattern`: for each prefix the length of its longest proper border. */
function borders(pattern: string): Int32Array {
  const out = new Int32Array(pattern.length);
  for (let i = 1, k = 0; i < pattern.length; i++) {
    while (k > 0 && pattern[i] !== pattern[k]) k = out[k - 1] ?? 0;
    if (pattern[i] === pattern[k]) k++;
    out[i] = k;
  }
  return out;
}

/** Runs `text` over `pattern` (not empty); `onStep(k, i)` gets the length of the longest prefix of `pattern` that ends at `text[i]`. */
function match(pattern: string, table: Int32Array, text: string, onStep: (k: number, i: number) => void): number {
  let k = 0;
  for (let i = 0; i < text.length; i++) {
    if (k === pattern.length) k = table[k - 1] ?? 0;
    while (k > 0 && text[i] !== pattern[k]) k = table[k - 1] ?? 0;
    if (text[i] === pattern[k]) k++;
    onStep(k, i);
  }
  return k;
}

/** The lengths of the suffixes of `text` that are a prefix of `pattern`, longest first. */
function overlaps(text: string, pattern: string): number[] {
  if (pattern === "" || text === "") return [];
  const table = borders(pattern);
  const out: number[] = [];
  for (let k = match(pattern, table, text, () => undefined); k > 0; k = table[k - 1] ?? 0) out.push(k);
  return out;
}

/** Streaming: whether the answer so far stands in `before` at a word start and runs to its end so far, so that it can turn out to be a
 *  repeated start of a sentence; until that is decided nothing is shown. */
function mayBecomeOverlap(before: string, completion: string): boolean {
  const c = completion.trimStart();
  if (c === "") return false;
  let found = false;
  match(c, borders(c), before, (k, i) => {
    if (k === c.length && startsWord(before, i - k + 1)) found = true;
  });
  return found;
}

/** Cuts the longest end of `before` that starts at a word and with which the answer begins. */
function removePrefixOverlap(before: string, completion: string): string {
  const c = completion.trimStart();
  const b = before.trimEnd();
  for (const len of overlaps(b, c)) {
    if (startsWord(b, b.length - len) && boundaryAfter(c, len)) return c.slice(len);
  }
  return completion;
}

/** Cuts the longest end of the answer that starts at a word and with which the text after the cursor begins. */
function removeSuffixOverlap(completion: string, after: string): string {
  const a = after.trimStart();
  const c = completion.trimEnd();
  for (const len of overlaps(c, a)) {
    const i = c.length - len;
    if (startsWord(c, i) && boundaryAfter(a, len)) return completion.slice(0, i).trimEnd();
  }
  return completion;
}

function seam(before: string, completion: string): string {
  const c = completion.trimStart();
  if (c === "") return "";
  const last = before.charAt(before.length - 1);
  if (last === "" || BLANK.test(last)) return c;
  if (/[.!?…:;,)\]]/.test(last) && WORDCH.test(c.charAt(0))) return ` ${c}`;
  if (WORDCH.test(last) && WORDCH.test(c.charAt(0))) return ` ${c}`;
  return c;
}

/** The text to insert at the cursor between `before` and `after`, from the raw model answer; `""` when there is nothing (yet) to insert.
 *  `final: false` for a partial answer of a running stream. One line only. */
export function cleanCompletion(raw: string, before: string, after: string, final: boolean, options: CleanCompletionOptions = {}): string {
  let t = stripWrappers(raw, options.cursorMark ?? "");
  if (t.search(/\r?\n/) === 0) t = t.replace(/^\r?\n+/, "");
  const nl = t.search(/\r?\n/);
  if (nl >= 0) t = t.slice(0, nl);
  if (!final && mayBecomeOverlap(before, t)) return "";
  t = removePrefixOverlap(before, t);
  t = removeSuffixOverlap(t, after);
  t = seam(before, t);
  if (!final) {
    const lastSpace = t.search(/\s\S*$/);
    t = lastSpace > 0 ? t.slice(0, lastSpace) : (/\s$/.test(t) ? t.trimEnd() : "");
  }
  return t.trim() === "" ? "" : t.trimEnd();
}
