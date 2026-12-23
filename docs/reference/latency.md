---
plugin: ghostline
bereich: reference
summary: "Measured time to the first word of a suggestion for the models tested."
---

# Latency of the models measured

Time to the first word of a suggestion, measured with `npm run latency -- --endpoint http://127.0.0.1:1234 --models <id> --runs 5` against LM Studio (MLX builds) on an Apple Silicon Mac, with the request the plugin really sends (sampling from the kit table, mode "complete", `max_tokens` 40 or the family reserve, stop at the first line break). "Cold" is the first request after loading, "warm" are the following ones. The goal for a suggestion is 500 ms.

| Model | Path | Cold | Warm median | Warm p90 | Measured | Note |
|---|---|---|---|---|---|---|
| `qwen2.5-coder-7b` | FIM | 521 ms | 382 ms | 404 ms | 2026-12-02 | meets the goal; the only family with a FIM template |
| `qwen2.5-coder-7b` | chat | 1179 ms | 609 ms | 885 ms | 2026-12-02 | |
| `qwen/qwen3.6-35b-a3b` | chat | 797 ms | 313 ms | 1093 ms | 2026-12-02 | median meets the goal, p90 does not |
| `qwen/qwen3.8-27b` | chat | 7041 ms | 1434 ms | 1572 ms | 2026-12-02 | too slow |
| `google/gemma-4-e4b` | chat | 2350 ms | 240 ms | 477 ms | 2026-10-14 | writes its reasoning into the answer, see below |
| `google/gemma-4-e2b` | chat | – | – | – | 2026-12-02 | no usable text, see below |
| `google/gemma-4-26b-a4b-qat` | chat | – | – | – | 2026-12-02 | no text at all, see below |

## What this means

- **For fast suggestions use `qwen2.5-coder-7b` with the FIM path** ("Automatic" does that). Among the chat models only `qwen/qwen3.6-35b-a3b` and `google/gemma-4-e4b` come close.
- **The Gemma 4 models do not fit the chat path on LM Studio.** Thinking cannot be switched off there. `e4b` and `e2b` receive `reasoning_effort: none` and write the reasoning into the answer ("The user wants me to …"). `26b` receives `reasoning_effort: low`; its reasoning goes to the reasoning channel and the stop at the first line break ends the answer inside it, so the content stays empty.
- **`reasoning_effort` on `/v1/completions` (the FIM path) is accepted by LM Studio** (HTTP 200, `qwen2.5-coder-7b`); it has no visible effect.
