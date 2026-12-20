# Diagrams

These diagrams are referenced from [architecture.md](../architecture.md).

| File            | Purpose                                                                                |
| --------------- | -------------------------------------------------------------------------------------- |
| `source/*.json` | Editable Archify sources: architecture, workflow, tree and ERD specifications          |
| `*.html`        | Self-contained interactive viewers with node explanations, notes and light/dark themes |
| `*.svg`         | Static exports in the Aubergine & Rosewood light palette, for documents and READMEs    |

Planned parts are labelled "planned" and drawn in the warm-beige
"Planned, not built" style.

## Regenerating a diagram

The diagrams are built with the [Archify](https://github.com/tt-a1i/archify)
skill, which is not a project dependency. With Archify available, run these
from the repository root. Set `ARCHIFY` to the path of Archify's `bin`
directory first.

```sh
# 1. Validate and render the interactive viewer (type: architecture, workflow or erd)
node "$ARCHIFY/archify.mjs" finalize workflow \
  docs/diagrams/source/document-editing-flow.json \
  docs/diagrams/document-editing-flow.html \
  --quality showcase --out-dir .archify/document-editing-flow

# 2. Export a light SVG (needs Chrome or Chromium)
node "$ARCHIFY/export-svg.mjs" docs/diagrams/document-editing-flow.html \
  .archify/document-editing-flow.svg light

# 3. Apply the Paperleaf palette
node scripts/diagram-palette.mjs .archify/document-editing-flow.svg \
  docs/diagrams/document-editing-flow.svg
```

- Archify writes its build evidence to `.archify/`, which git ignores.
- `export-svg.mjs` will not overwrite an existing file, so use a fresh path
  in step 2.
- The palette script only overrides Archify's colour variables. It does not
  change layout or text.
- The `.html` viewers keep Archify's own theme.
