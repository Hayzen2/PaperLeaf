---
version: 1
slug: 'src-app-app-vue'
primary_target: 'src/app/App.vue'
related_targets: []
---

# Surface: Paperleaf workspace (src/app/App.vue)

Mode: Operate. Audience: writers, students, programmers and pen users working long sessions on their own device.
Job: find, write, structure and convert documents (notes, books, code notes, handwriting) offline.
Constraints: pinned palette (Aubergine & Rosewood light/dark values from the owner's brief), shadcn-vue components customised, zero layout shift, 320px+, WCAG 2.2 AA, max 2 Playwright workers.
Open decisions: real recognition engine and model sources (none approved yet); final product name (placeholder).

## Direction contract

THESIS: A bound manuscript on a writing desk: the page owns the room and every tool folds into quiet margins around it. Refuses the category default of a card dashboard with a purple-tinted SaaS sidebar.

OWN-WORLD: Warm greige desk (#F6F1EF) and a paper sheet (#FFFDF8) with a hairline edge; mauve-grey sidebar like a cloth spine; aubergine reserved for the caret, selection, primary action and the active tab rule; rosewood for marks (favourites, ink, misspelling underline). Square-ish 4-6px radii, 1px borders, no shadows except overlays. Literata on the page, system sans for chrome, tabular numerals in counts.

STORY: The writer sees their library on the left, the open manuscript centred, understands where they are from the tab and outline, writes, and sees "Saved on this device" without being interrupted.

FIRST VIEWPORT: 44px header (wordmark, search/command, mode switches, settings), sidebar ~264px, tabs 36px, toolbar 40px, paper centred on the desk taking the remaining width, optional 280px outline at >=1280px, 26px status bar. Primary action: writing in the page; secondary: New document in the sidebar head.

FORM: seed: none (pinned) — "Create a unified workspace with: Compact application header. Collapsible and resizable library sidebar. Multiple document tabs. Context-sensitive editing toolbar. Central writing workspace. Optional right-hand document outline and properties panel. Bottom status bar." with "Color Palette — Aubergine & Rosewood".

FINISH: "unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance"
