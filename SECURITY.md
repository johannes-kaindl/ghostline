# Security Policy

## Supported Versions

Security updates are provided for the most recently released version of Ghostline. Older versions do not receive backported fixes; please update to the latest release.

## Reporting a Vulnerability

Please do **not** report security vulnerabilities through public issues. Report them privately by email to **code@jkaindl.de** (PGP-encrypted mail is welcome). You will receive a prompt acknowledgement and updates as the fix progresses.

## Data Handling / Scope

Ghostline sends text while you type. That is its purpose, so please read this before you use it in a vault with sensitive notes:

- **What is sent:** the title of the note, the text before the cursor (1,500 characters by default, 4,000 at most) and up to 200 characters after it. Frontmatter, query blocks and other notes are not sent.
- **Where it goes:** to the endpoint and model you chose, which the LLM Endpoint Manager plugin provides. If the chosen endpoint is not available, nothing is sent and no other endpoint steps in. On "automatic" the manager picks the endpoint.
- **Private keys, e-mail addresses, common token formats and labelled passwords are replaced by a marker before sending.** This works by pattern: a password without a label such as `password:`, names, account numbers and unknown token formats are not recognised. Put notes with such data on the exclusion list.
- **Nothing is stored.** `data.json` holds the settings only, never an endpoint address, a key, note text or a model answer. The keys belong to the LLM Endpoint Manager.
- **It changes a note only when you accept a suggestion.** Suggestions are shown as plain text, not rendered as Markdown or HTML.
- **No telemetry.**
- The exact patterns and the known limits are in [Privacy](docs/explanation/privacy.md).

If you have questions about the plugin's data handling beyond what is described here, the same private contact applies.
