# Ghostline documentation

## Tutorial

- [Quick start](../README.md#quick-start): install the manager, choose an endpoint, write, press Tab.

## How-to

- [Exclude notes](how-to/exclude-notes.md): keep folders, files or single notes away from the model.

## Explanation

- [What goes to the model](explanation/privacy.md): what each request contains, where it goes, what is never stored, the known limits, and a note on hotkeys.

## Reference

- [Latency of the models measured](reference/latency.md): time to the first word per model and path, and which models do not fit.

Settings, with the groups as they appear in Settings → Ghostline and their defaults:

| Group | Setting | Default | Range or values |
|---|---|---|---|
| Endpoint | Endpoint and model | none chosen | taken from the LLM Endpoint Manager; a chosen endpoint is never replaced by another one |
| Behavior | Suggestions | on | on or off |
| Behavior | Tab key | Accept whole suggestion | whole suggestion, next word, not bound |
| Behavior | Request path | Automatic | automatic, chat, FIM |
| Behavior | Pause before a suggestion | 300 ms | 150 to 1000 ms |
| Behavior | Context before the cursor | 1500 characters | 300 to 4000 characters |
| Behavior | Context after the cursor | 200 characters | 0 to 2000 characters; 0 sends none |
| Exclusions | Excluded notes | empty | one pattern per line |
| Request | Sampling values and thinking | from the kit table, mode "complete" | see the section in the settings; a model profile of the LLM Endpoint Manager supplies the sampling values you have not set |

Fixed values: a suggestion asks for at most 40 tokens and ends at the first line break, and a request is given up after 20 seconds.

Error handling: after an error (endpoint not reachable, timeout, context too long, token budget used up) Ghostline makes no automatic request for 10 seconds; "Suggest now" still works during the pause. After three empty answers in a row the status bar shows a warning ("Empty responses — is the model thinking?").

## Troubleshooting

Each entry starts with what you see, then the cause and what to do.

- **“Ghostline has not started, because its settings file cannot be read (…).”** The plugin's `data.json` is damaged, only half synced or held by another program. Until it can be read, there are no suggestions, and the settings, the commands and the status bar entry are missing. The file stays as it is. If a sync is still running or another program is using the file, let it finish. Otherwise restore the file from a backup or from the version history of Obsidian Sync. Ghostline then starts by itself. If you closed the notice, the command "Ghostline: Check settings file" shows it again.
- **There is no good version of the settings file.** Press "Start over with default settings" in the notice. Ghostline then suggests nothing and sends nothing until you turn suggestions on again. Choose your endpoint and add your excluded notes again before that. Your synced devices get the new settings too. The damaged file stays in the plugin folder as `data-unreadable-….json`; delete it when you no longer need it. If the notice says that the file could not be renamed, check whether it is write-protected or in use by another program, then try again.
- **Nothing appears.** Suggestions only appear at the end of the current line, after a space or a punctuation mark, after the pause (300 ms by default), and not on an empty line, with a selection or several cursors, or inside frontmatter, code blocks, inline code, math or tables. Check that Suggestions is on (the status bar reads "Ghostline: on"). The command "Suggest now" asks on an empty line or when text follows the cursor.
- **The note never gets a suggestion.** It may be excluded: check the patterns under Settings → Ghostline → Exclusions and the property `ghostline: false` in the note, see [Exclude notes](how-to/exclude-notes.md).
- **Status bar: "No endpoint selected — click to open settings".** No endpoint is chosen. Install the LLM Endpoint Manager, add your server there, then choose endpoint and model under Settings → Ghostline → Endpoint.
- **Status bar: "The chosen endpoint is switched off", "… no longer exists" or "The key of the chosen endpoint is missing", each with "nothing is sent".** Ghostline sends text only to the endpoint you chose and does not switch to another one. Switch the endpoint on or add its key in the LLM Endpoint Manager, or choose another one under Settings → Ghostline → Endpoint.
- **Status bar: "Endpoint not reachable: …".** The server is not running or the address is wrong. Start the server and check the endpoint in the LLM Endpoint Manager. After an error Ghostline makes no automatic request for 10 seconds; "Suggest now" still works.
- **Status bar: "Request timed out".** The model did not answer within 20 seconds. Load a smaller or faster model, or one that does not think.
- **Status bar: "Empty responses — is the model thinking?" or "This model always thinks".** The model spends its answer on reasoning and returns no text. Choose a model without thinking, or check the thinking level in the Request section of the settings.
- **Status bar: "Context too long for the model — lower the context length in the settings".** Lower "Context before the cursor" or "Context after the cursor" in the settings.
- **A hotkey does nothing else any more.** A hotkey assigned to an accept command is swallowed even when no suggestion is visible, see [the note on hotkeys](explanation/privacy.md#hotkeys-on-the-accept-commands). Use Tab, Right arrow and Escape instead.

## Getting help

If this page does not solve your problem, open an issue at <https://github.com/johannes-kaindl/ghostline/issues>. Please include the status bar message, your Obsidian version and the model you use.
