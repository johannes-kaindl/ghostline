---
plugin: ghostline
bereich: how-to
summary: "Ghostline never sends anything from an excluded note and shows no suggestions there."
---

# Exclude notes

Ghostline never sends anything from an excluded note and shows no suggestions there.

## By pattern

Open **Settings → Ghostline → Exclusions → Excluded notes**. Write one pattern per line, in the style of a `.gitignore`.

- `Clippings/` excludes every folder named `Clippings`, at any depth (`Clippings/` and `Projects/Clippings/` alike). To mean only the folder at the top of the vault, start the pattern with a slash: `/Clippings/`.
- `Archive/old` excludes the path `Archive/old` and everything below it.
- `*.excalidraw.md` excludes every note whose name ends in `.excalidraw.md`, in any folder.
- To allow only one folder, exclude everything and then allow it again: write `*` on one line and `!Notes/**` on the next.
- To take a single note out of an excluded folder, add a negated line after the pattern: `Archive/` followed by `!Archive/keep.md`.

On each level of a path the last matching line wins, and the deepest level with a match decides. Lines that cannot be read are ignored, and the settings list them under the field ("Ignored lines").

## By property

Put `ghostline: false` into the properties (frontmatter) of a note:

```yaml
---
ghostline: false
---
```

That note is excluded whatever the patterns say.
