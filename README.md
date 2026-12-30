# Ghostline

> 🇬🇧 English · [🇩🇪 Deutsch](https://github.com/johannes-kaindl/ghostline/blob/main/README.de.md)

**Inline ghost-text completion for the current line, powered by a local LLM. Tab accepts.**

[![License: AGPL-3.0](https://img.shields.io/badge/license-AGPL--3.0-blue.svg)](https://github.com/johannes-kaindl/ghostline/blob/main/LICENSE) [![Docs: CC BY-SA 4.0](https://img.shields.io/badge/docs-CC%20BY--SA%204.0-lightgrey.svg)](https://github.com/johannes-kaindl/ghostline/blob/main/LICENSE-DOCS) [![Release](https://img.shields.io/github/v/release/johannes-kaindl/ghostline?label=release)](https://github.com/johannes-kaindl/ghostline/releases) ![Platform](https://img.shields.io/badge/platform-Obsidian%201.16.2%2B%20·%20desktop-7c3aed)

<p align="center"><img src="https://raw.githubusercontent.com/johannes-kaindl/ghostline/main/docs/images/hero-clip.webp" width="800" alt="The words “evening we” are typed in a note, the editor waits a moment, a grey ghost-text suggestion appears behind the cursor, and Tab turns it into text"><br><sub>The suggestion is the answer of a local model (qwen2.5-coder-7b). It appeared after 0.4 s; the clip holds that pause for 1.2 s so that you can follow it.</sub></p>

While you write, Ghostline waits for a short pause, asks a local model how the current line could continue and shows the answer as grey text behind the cursor. Tab takes it, Escape throws it away. Nothing leaves your machine unless you point it at a remote endpoint yourself.

## Features

- **Ghost text at the cursor.** A grey suggestion for the rest of the current line, shown after a short pause; Tab accepts it whole (or word by word), Escape dismisses it.
- **Local first.** The text goes only to the endpoint and model you chose, normally a server on your own machine. Obvious secrets (private keys, e-mail addresses, tokens) are replaced by a marker before anything is sent.
- **Chat or fill-in-the-middle.** "Automatic" uses fill-in-the-middle (FIM) for model families with a known template and chat for everything else.
- **Excludable.** Keep folders, files or single notes away from the model with patterns or with `ghostline: false` in a note's properties.
- **Endpoints from one place.** Endpoints, keys and the model list come from the LLM Endpoint Manager; Ghostline keeps no list or key of its own.

## Requirements

- **Obsidian 1.16.2+, desktop only.** The endpoint keys live in Obsidian's keychain (`app.secretStorage`).
- **The LLM Endpoint Manager plugin.** Ghostline has no endpoint list of its own: endpoints, API keys and the model list come from the manager, and keys are kept in the Obsidian keychain by the manager.
- **A local LLM server** with a model loaded, for example LM Studio. New to local LLMs? The **[local LLM setup guide](https://jkaindl.de/uplink/llm-setup/)** walks you through server and model.

## Install

### Community plugins

Open **Settings → Community plugins → Browse**, search for **Ghostline**, install and enable it.

### Manual

Download `main.js`, `manifest.json` and `styles.css` from the [latest release](https://github.com/johannes-kaindl/ghostline/releases) into `<vault>/.obsidian/plugins/ghostline/` (use your configuration folder if it is not `.obsidian`), then enable **Ghostline** under **Settings → Community plugins**.

### BRAT (beta)

Install the BRAT plugin, choose **Add beta plugin** and enter the repository `johannes-kaindl/ghostline`.

### From source

```bash
git clone https://github.com/johannes-kaindl/ghostline
cd ghostline
npm install
npm run build   # produces main.js
```

## Quick start

1. Install and enable the **LLM Endpoint Manager** plugin.
2. In the manager, add your LM Studio server as an endpoint (and, if it needs one, its key).
3. Open **Settings → Ghostline** and choose the endpoint and the model under **Endpoint**. "Automatic" lets the server use whatever it has loaded.
4. Open a note and write. After a short pause (300 ms by default) a grey suggestion appears behind the cursor, when the cursor is at the end of the line and follows a space or a punctuation mark.
5. Press **Tab** to accept it.

## Usage

<img src="https://raw.githubusercontent.com/johannes-kaindl/ghostline/main/docs/images/hero.png" width="820" alt="A note in the editor with a grey ghost-text suggestion continuing the last sentence">

<img src="https://raw.githubusercontent.com/johannes-kaindl/ghostline/main/docs/images/list-suggestion.png" width="820" alt="A ghost-text suggestion completing the last item of a bullet list">

<img src="https://raw.githubusercontent.com/johannes-kaindl/ghostline/main/docs/images/next-word.png" width="820" alt="Accepting one word with the right arrow: the rest of the suggestion stays as grey text">

- **Tab** accepts the whole suggestion; in the settings you can change it to "next word" or unbind it. Without a visible suggestion Tab does what it always does (indent a list, for example).
- **Right arrow** accepts the next word while a suggestion is visible.
- **Escape** dismisses the suggestion. With Vim mode on, Escape is left to Vim.
- **When suggestions appear:** only at the end of the current line, after a space or a punctuation mark, so never in the middle of a word. Not on an empty line, not in an empty list item, not with text selected or several cursors, and not inside frontmatter, code blocks, inline code, math or tables. The command "Suggest now" is the manual override: it also asks on an empty line, when text follows the cursor on the line, and during the pause after an error (still not in the middle of a word).
- **Commands** (assign hotkeys under Settings → Hotkeys, none are set by default): Accept suggestion, Accept next word, Dismiss suggestion, Suggest now, Turn suggestions on or off. Read the [note on hotkeys](https://github.com/johannes-kaindl/ghostline/blob/main/docs/explanation/privacy.md#hotkeys-on-the-accept-commands) before binding the accept commands.
- **Status bar:** shows "Ghostline: on" or "off", the time to the first word of the last suggestion, and errors (endpoint not reachable, timeout, model that always thinks). A click switches Ghostline on or off; when the status asks for your action (for example "No endpoint selected"), the click opens the settings instead.
- **Request path:** "Automatic" uses fill-in-the-middle (FIM) for models whose family has a known template (currently Qwen2.5-Coder) and chat for everything else.
- **Excluding notes:** by pattern in the settings or with `ghostline: false` in a note's properties, see [Exclude notes](https://github.com/johannes-kaindl/ghostline/blob/main/docs/how-to/exclude-notes.md).

## Command line

Ghostline adds commands to Obsidian's command line interface (switch it on in Obsidian's general settings; the interface exists since Obsidian 1.12.2, and Ghostline needs 1.16.2 anyway). They run as `obsidian <command>`, work against the running desktop app and answer in English. For a vault that is not the default one, put `vault=<name>` **in front of** the command, otherwise the answer is `Error: Command … not found`; behind the command `vault=` selects nothing and is refused. The exit code of the CLI is 0 for errors too: an error is a line `Error: …` on standard output, or `"ok":false` with `format=json`.

| Command | Parameters | What it does |
|---|---|---|
| `ghostline:status` | `format=json` | Reads: the commands and the switches (on or off, Tab key, request path, pause, context length before and after the cursor, number of exclusion patterns, status bar, whether an endpoint is pinned) and the kind of the last status. Never the status text, the patterns, an address or a key |
| `ghostline:endpoint` | `format=json` | Reads: endpoint id and name, model, family and backend the next request would use |
| `ghostline:toggle` | `state=on` or `state=off` (without it: flip), `dry-run`, `format=json` | Turns suggestions on or off and saves that setting |

```text
$ obsidian ghostline:endpoint
The next suggestion request would go to Proof Server with model invented-model-7b.
endpoint id: ep-proof
family: qwen3.6
backend: lmstudio
```

A dry run, the same call for real, and a flip back (answers shortened to the fields that carry the result):

```text
$ obsidian ghostline:toggle state=off dry-run format=json
{"ok":true,"effect":"none","dry_run":true,"planned":{"effect":"changed","paths":[]},"data":{"enabled_before":true,"enabled_after":false}, …}

$ obsidian ghostline:toggle state=off format=json
{"ok":true,"effect":"changed","paths":[],"state_only":true,"data":{"enabled_before":true,"enabled_after":false}, …}

$ obsidian ghostline:toggle
Turned suggestions on.
```

Without the LLM Endpoint Manager there is no endpoint to name:

```text
$ obsidian ghostline:endpoint format=json
{"ok":false,"error":{"code":"not-found","message":"no endpoint: the LLM Endpoint Manager plugin is not installed or not enabled", …}, …}
```

- **What `toggle` does besides its answer:** it names no `paths` because no note is touched; it saves the plugin's settings. Turning off dismisses the suggestions visible in open editors. While suggestions are on, typing in an editor sends the text around the cursor to the endpoint, as described under [How it works](#how-it-works).
- **What `endpoint` does:** it asks the LLM Endpoint Manager, the same way a request does; Ghostline sends no text of a note. If the endpoint chosen in Ghostline is switched off, deleted or has no key, the answer is an error that names the reason: nothing steps in for it, and Ghostline sends nothing until it works again or you choose another one.
- **No command line form:** accept, accept next word, dismiss and "Suggest now" need an editor and a cursor.

## Configuration

<a href="https://raw.githubusercontent.com/johannes-kaindl/ghostline/main/docs/images/settings.png"><img src="https://raw.githubusercontent.com/johannes-kaindl/ghostline/main/docs/images/thumbs/settings.png" width="380" alt="The Ghostline settings tab with the Help, Endpoint, Behavior (with the Status bar switch) and Exclusions groups"></a><br><sub>Click the preview for the full-size image</sub>

**Settings → Community plugins → Ghostline**, with the defaults:

| Setting | Default | What it does |
|---|---|---|
| Endpoint and model | none chosen | Taken from the LLM Endpoint Manager. A chosen endpoint is the only one used; if it is switched off, deleted or has no key, nothing is sent. With "automatic (first reachable)" the manager picks the endpoint. "Automatic" as the model lets the server use what it has loaded. |
| Suggestions | on | Switches Ghostline on or off. |
| Tab key | Accept whole suggestion | Whole suggestion, next word, or not bound. |
| Request path | Automatic | Automatic, chat or FIM. |
| Pause before a suggestion | 300 ms | 150 to 1000 ms. |
| Context before the cursor | 1500 characters | 300 to 4000 characters. |
| Context after the cursor | 200 characters | 0 to 2000 characters of the note after the cursor, so a suggestion fits what follows. 0 sends none. |
| Excluded notes | empty | One pattern per line. |
| Request | from the kit table, mode "complete" | Sampling values and thinking, shown in the settings. If the LLM Endpoint Manager has a profile for the model, its sampling values apply where you have set nothing here. |

The full list with fixed values and error handling is in the [settings reference](https://github.com/johannes-kaindl/ghostline/blob/main/docs/README.md#reference).

## How it works

1. After each edit Ghostline waits for the pause to run out; any further keystroke starts it again.
2. It cuts the context: the text before the cursor and the text after it (each up to the length set for it; 0 after the cursor sends none), without frontmatter and query blocks.
3. Private keys, e-mail addresses and common token formats in that text are replaced by a marker.
4. It sends one request, as chat or as FIM, to the endpoint and model you chose. The answer is limited to 40 tokens and ends at the first line break; a request is given up after 20 seconds.
5. The answer is shown as ghost text behind the cursor. Tab, Right arrow or Escape end it; typing the suggested text keeps it, anything else drops it.

What each request contains and where the protection ends: [What goes to the model](https://github.com/johannes-kaindl/ghostline/blob/main/docs/explanation/privacy.md).

## Documentation

The [documentation index](https://github.com/johannes-kaindl/ghostline/blob/main/docs/README.md) lists the how-tos, the privacy explanation, the settings reference and troubleshooting.

## License

Code: AGPL-3.0-or-later, see [LICENSE](https://github.com/johannes-kaindl/ghostline/blob/main/LICENSE). Documentation: CC BY-SA 4.0, see [LICENSE-DOCS](https://github.com/johannes-kaindl/ghostline/blob/main/LICENSE-DOCS). Dual-licensing and contributions: [LICENSING.md](https://github.com/johannes-kaindl/ghostline/blob/main/LICENSING.md), [CLA.md](https://github.com/johannes-kaindl/ghostline/blob/main/CLA.md).
