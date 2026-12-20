---
name: Paperleaf
description: A local-first manuscript workspace where the page owns the room and every tool folds into quiet margins.
colors:
  desk: '#f6f1ef'
  paper: '#fffdf8'
  ink: '#352c33'
  muted-ink: '#6e5f68'
  aubergine: '#78405c'
  rosewood: '#b76e72'
  rosewood-strong: '#96525a'
  spine: '#ece2e5'
  spine-muted: '#65555e'
  mist: '#f0e5ea'
  selected: '#e6d4df'
  hairline: '#ded2d8'
  border-strong: '#a8939f'
  input-edge: '#c9b8c1'
  scrollbar: '#cdbdc5'
  destructive: '#a3372f'
  success: '#3d6b4c'
  warning: '#8a5a12'
  desk-dark: '#211e21'
  paper-dark: '#2b272b'
  ink-dark: '#eee5e8'
  muted-ink-dark: '#bdb0b8'
  aubergine-dark: '#c58aa6'
  rosewood-dark: '#df9b96'
  spine-dark: '#332a30'
  mist-dark: '#3c3239'
  selected-dark: '#493343'
  hairline-dark: '#483d45'
  border-strong-dark: '#76666f'
  input-edge-dark: '#6a5a64'
  destructive-dark: '#ee8f84'
  success-dark: '#93c7a2'
  warning-dark: '#e2b56c'
typography:
  doc-title:
    fontFamily: "'Literata Variable', 'Literata Fallback', Georgia, 'Times New Roman', serif"
    fontSize: '32.3px'
    fontWeight: 600
    lineHeight: 1.2
    letterSpacing: '-0.012em'
  page-heading:
    fontFamily: "'Literata Variable', 'Literata Fallback', Georgia, 'Times New Roman', serif"
    fontSize: '1.75em'
    fontWeight: 600
    lineHeight: 1.25
    letterSpacing: '-0.01em'
  page-body:
    fontFamily: "'Literata Variable', 'Literata Fallback', Georgia, 'Times New Roman', serif"
    fontSize: '17px'
    fontWeight: 400
    lineHeight: 1.7
  wordmark:
    fontFamily: "'Literata Variable', 'Literata Fallback', Georgia, serif"
    fontSize: '1rem'
    fontWeight: 600
    lineHeight: 1
    letterSpacing: '-0.01em'
  ui-body:
    fontFamily: "system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', 'Noto Sans', Arial, sans-serif"
    fontSize: '0.875rem'
    fontWeight: 400
    lineHeight: 1.45
    fontFeature: "'tnum' 1"
  ui-control:
    fontFamily: "system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', 'Noto Sans', Arial, sans-serif"
    fontSize: '0.8125rem'
    fontWeight: 400
    lineHeight: 1.45
  ui-small:
    fontFamily: "system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', 'Noto Sans', Arial, sans-serif"
    fontSize: '0.75rem'
    fontWeight: 400
    lineHeight: 1.45
  ui-label:
    fontFamily: "system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', 'Noto Sans', Arial, sans-serif"
    fontSize: '0.6875rem'
    fontWeight: 600
    lineHeight: 1
    letterSpacing: '0.04em'
  code:
    fontFamily: "ui-monospace, 'Cascadia Code', 'SF Mono', Menlo, Consolas, 'Liberation Mono', monospace"
    fontSize: '0.84rem'
    fontWeight: 400
    lineHeight: 1.6
    fontFeature: "'calt' 0, 'liga' 0"
rounded:
  sheet: '2px'
  xs: '3px'
  sm: '4px'
  md: '6px'
  lg: '8px'
  pill: '999px'
spacing:
  hair: '2px'
  xs: '4px'
  sm: '6px'
  md: '8px'
  lg: '12px'
  xl: '16px'
  2xl: '24px'
  sheet-margin: '72px'
components:
  button-primary:
    backgroundColor: '{colors.aubergine}'
    textColor: '{colors.paper}'
    typography: '{typography.ui-control}'
    rounded: '{rounded.md}'
    padding: '0 12px'
    height: '32px'
  button-quiet:
    backgroundColor: 'transparent'
    textColor: '{colors.ink}'
    typography: '{typography.ui-control}'
    rounded: '{rounded.md}'
    padding: '0 12px'
    height: '32px'
  button-quiet-hover:
    backgroundColor: '{colors.mist}'
  tool-button:
    backgroundColor: 'transparent'
    textColor: '{colors.ink}'
    rounded: '5px'
    padding: '0 6px'
    height: '32px'
  tool-button-pressed:
    backgroundColor: '{colors.selected}'
    textColor: '{colors.aubergine}'
  field:
    backgroundColor: '{colors.paper}'
    textColor: '{colors.ink}'
    typography: '{typography.ui-control}'
    rounded: '{rounded.md}'
    padding: '0 9.6px'
    height: '32px'
  document-tab:
    backgroundColor: 'transparent'
    textColor: '{colors.muted-ink}'
    typography: '{typography.ui-control}'
    rounded: '{rounded.md}'
    padding: '0 4px 0 10px'
  document-tab-active:
    backgroundColor: '{colors.paper}'
    textColor: '{colors.ink}'
  mode-switch-on:
    backgroundColor: '{colors.selected}'
    textColor: '{colors.aubergine}'
    typography: '{typography.ui-small}'
    rounded: '{rounded.sm}'
    height: '26px'
  tree-row-active:
    backgroundColor: '{colors.selected}'
    textColor: '{colors.ink}'
    typography: '{typography.ui-control}'
    rounded: '5px'
    height: '30px'
  state-chip:
    backgroundColor: 'transparent'
    typography: '{typography.ui-label}'
    rounded: '{rounded.xs}'
    padding: '0 6.4px'
    height: '20px'
  tag-pill:
    textColor: '{colors.ink}'
    rounded: '{rounded.xs}'
    padding: '0 6.4px'
    height: '24px'
  paper-sheet:
    backgroundColor: '{colors.paper}'
    textColor: '{colors.ink}'
    typography: '{typography.page-body}'
    rounded: '{rounded.sheet}'
    padding: '{spacing.sheet-margin}'
    width: '794px'
  status-bar:
    backgroundColor: '{colors.desk}'
    textColor: '{colors.muted-ink}'
    height: '26px'
---

# Design System: Paperleaf

## Overview

**Creative North Star: "The Bound Manuscript on the Writing Desk"**

Paperleaf is a manuscript laid on a warm greige desk. The sheet of paper is the brightest, largest object in the room; the library sidebar is a mauve-grey cloth spine to its left; header, tabs, toolbar and status bar are thin bands of desk colour separated by hairlines. Every tool folds into those quiet margins so the page can own the room, and nothing moves under the writer's cursor.

Colour is spent sparingly and with meaning. Aubergine marks where the writer is acting: the caret, the selection, the primary action, the active tab rule, the pressed tool. Rosewood marks what the writer has marked: favourites, ink, the misspelling underline, the margin line on lined paper, the blockquote rule. Everything else is ink on paper or desk. The system rejects the category default of a card dashboard with a purple-tinted SaaS sidebar: there are no floating cards on the desk, no gradients, no glow, and no shadows except on things that genuinely float.

Typography splits along the same line as the room. Literata (a book serif with a metric-matched Georgia fallback) is reserved for the page and the wordmark; chrome is set in the system sans at 11 to 14px with tabular numerals, so counts and sizes never jitter.

**Key Characteristics:**

- Paper on desk: the sheet (#fffdf8) sits on the desk (#f6f1ef) with a 1px hairline edge and 2px corners.
- Two accents with fixed jobs: aubergine for action and position, rosewood for marks.
- 1px borders and 3 to 6px radii everywhere; square-ish, never pillowy.
- Literata on the page, system sans in the chrome, tabular numerals in counts.
- Overlays are the only raised surfaces.
- Fixed chrome heights (44 / 36 / 40 / 26px) so the layout never shifts.

## Colors

A warm greige and mauve neutral family carrying two restrained accents: aubergine for action, rosewood for marks. Every role is defined in both a light and a dark set, switched by the `.dark` class; component CSS consumes only the semantic custom properties (`--primary`, `--paper`, `--sidebar`, ...), never raw hex.

### Primary

- **Aubergine** (#78405c light, #c58aa6 dark): the caret (`caret-color`), focus rings, text selection (22% / 30% mix), primary buttons, the 2px active-tab rule, the 2px drop-insertion caret, pressed tool buttons and checked segmented options (as text on Selected), links on the page, the current find match, and the app loading bar.

### Secondary

- **Rosewood** (#b76e72 light, #df9b96 dark): marks. Favourite stars, unsaved-tab dot, the wavy misspelling underline, the ruled-paper margin line (55% mix), the blockquote rule, `mark` highlight (30% mix) and converted-handwriting tint (9% mix).
- **Rosewood Strong** (#96525a light): rosewood when it has to carry text contrast on light surfaces.

### Neutral

- **Desk** (#f6f1ef / #211e21): app background, header, tabs bar, status bar, the area around the sheet.
- **Paper** (#fffdf8 / #2b272b): the sheet, popovers, dialogs, the editor toolbar, the right panel, fields, the active tab.
- **Ink** (#352c33 / #eee5e8): all primary text.
- **Muted Ink** (#6e5f68 / #bdb0b8): secondary text, inactive tabs, status bar text, placeholders, list markers.
- **Spine** (#ece2e5 / #332a30): the library sidebar and the settings navigation rail; **Spine Muted** (#65555e / #bdb0b8) for its secondary text and section labels.
- **Mist** (#f0e5ea / #3c3239): hover fill everywhere, inline-code and table-header background.
- **Selected** (#e6d4df / #493343): the persistent "this one" fill for active tree rows, pressed tools, checked segments, current outline row.
- **Hairline** (#ded2d8 / #483d45): every structural 1px border.
- **Border Strong** (#a8939f / #76666f): quiet-button outline, floating toolbars, popover edges, table cells, `kbd`.
- **Input Edge** (#c9b8c1 / #6a5a64): field borders.
- **Status** colours: Destructive (#a3372f / #ee8f84), Success (#3d6b4c / #93c7a2), Warning (#8a5a12 / #e2b56c), used as text and outlined chips, and Warning at 26% as the find-match fill.

### Named Rules

**The Two Accents Rule.** Aubergine means "you are acting here"; rosewood means "this was marked". If an element is neither an action/position nor a mark, it is ink, muted ink or a neutral surface.

**The Semantic Token Rule.** Component CSS reads only the custom properties (`var(--primary)`, `var(--hover)`, `var(--selected)`); light and dark are swapped in one place. Tints are made with `color-mix(in srgb, <token> N%, transparent)`, never new hex.

## Typography

**Page Font:** Literata Variable, with 'Literata Fallback' (Georgia, size-adjusted 104% with ascent/descent overrides so the swap does not reflow) then Georgia, Times New Roman. A bookish, slightly warm text serif with optical sizing on.
**UI Font:** the system sans stack (system-ui, -apple-system, Segoe UI, Roboto, ...). Chrome should feel native and recede.
**Mono Font:** ui-monospace, Cascadia Code, SF Mono, Menlo, Consolas.

Document size and line height are user-adjustable (`--doc-size`, default 17px; `--doc-lh`, default 1.7) and every page measure derives from them. The body sets `font-variant-numeric: tabular-nums` for all chrome; the page resets to normal numerals.

### Hierarchy

- **Doc Title** (Literata 600, 1.9 x doc size = 32.3px, line-height 1.2, -0.012em): the document title field at the top of the sheet.
- **Page Headings** (Literata 600, line-height 1.25, -0.01em, balanced wrap): h1 1.75em, h2 1.4em, h3 1.18em, h4 1em italic.
- **Page Body** (Literata 400, 17px / 1.7): the writing. Paragraph gap 0.55em.
- **Wordmark** (Literata 600, 1rem, -0.01em): the only serif in the chrome.
- **UI Body** (system 14px / 1.45): default chrome text.
- **UI Control** (system 13px): tabs, tree rows, buttons, fields, menus, toolbar selects.
- **UI Small** (system 12px): breadcrumbs, mode switch, hints, property lists.
- **UI Label** (system 11px): status bar, tag pills, chips, panel tabs; in its uppercase form (600, 0.04em tracking, Spine Muted) it is the sidebar group heading ("Tags", section name) and nothing else.
- **Code** (mono 0.84rem / 1.6, ligatures off): code blocks and gutter; inline code is mono at 0.86em in aubergine on Mist.

### Named Rules

**The Serif Belongs to the Page Rule.** Literata appears on the sheet, in the settings type preview and in the wordmark. No chrome control, label or button is set in the serif.

**The Code As Typed Rule.** Code blocks disable ligatures (`font-variant-ligatures: none; font-feature-settings: 'calt' 0, 'liga' 0`), so `===` and `<=` render exactly as typed.

## Layout

A full-height flex shell (`100dvh`, root never scrolls) of fixed bands around a scrolling desk:

- **Header** 44px (`--header-h`), three-column grid: wordmark and breadcrumbs / command trigger (max 26rem) / mode switch and icon actions.
- **Library sidebar** 264px default (`--library-w`), resizable 208 to 440px, collapsible.
- **Tabs bar** 36px (`--tabs-h`); **editor toolbar** 40px (`--toolbar-h`), horizontally scrolling with paper-coloured scroll buttons at each end.
- **Desk** fills the rest, `scrollbar-gutter: stable`, with the sheet centred: A4 width 794px, min-height 1123px, margins 72px on all sides (all variables, set by page setup).
- **Right panel** (Outline / Properties / Pages / History) 280px default (`--outline-w`), resizable 220 to 420px, docked at 1024px and wider; below that it opens as a sheet (min(22rem, 92vw)).
- **Status bar** 26px (`--status-h`), three-column grid: save state / counts and page / language and zoom.

Breakpoints observed: 1024px (panels dock), 767px (`max-md`: wordmark hides, header grid tightens), 720px (settings dialog goes full-screen single column), 640px (status bar regroups), 380px (command trigger collapses to an icon). Safe-area insets pad the header, status bar and sheets.

Spacing is a tight 2 / 4 / 6 / 8 / 12 / 16 / 24px rhythm in the chrome; the generous whitespace lives on the page (72px margins). Under `(pointer: coarse)` or the large-targets setting, interactive targets grow to 40 to 44px; tree rows to 40px.

### Named Rules

**The Fixed Bands Rule.** Header, tabs, toolbar and status bar have fixed heights from tokens; content never pushes them, and decorations (misspelling, find marks, conversions) never change box size.

## Elevation & Depth

Flat, layered by tone and hairline rather than shadow. Desk, spine and paper are three tonal planes separated by 1px borders. Shadows exist only on surfaces that float over content: popovers, menus, dialogs, sheets, toasts, the find bar, floating ink toolbars, the suggestion popover.

The one exception is native to the world: in light mode the paper sheet carries a 1px contact edge (`0 1px 2px rgb(53 44 51 / 0.05)`), paper resting on a desk. It is removed in dark mode and in zen mode.

**Shadow Vocabulary**

- **shadow-md** (`0 6px 16px -8px rgb(53 44 51 / 0.22), 0 1px 2px rgb(53 44 51 / 0.06)`): menus, popovers, selects.
- **shadow-lg** (`0 12px 32px -14px rgb(53 44 51 / 0.32), 0 2px 4px rgb(53 44 51 / 0.06)`): dialogs and sheets.
- **sheet contact edge** (`0 1px 2px rgb(53 44 51 / 0.05)`): the paper sheet in light mode only.

### Named Rules

**The Only Overlays Float Rule.** If it does not sit over other content, it has no shadow. Tabs, panels, rows, cards, chips and the sidebar are flat; separation comes from a 1px hairline or a tonal step. Overlay shadows are soft, negatively spread and aubergine-tinted, never glowing or hard-offset.

## Shapes

Square-ish and printed. The radius base is 6px (`--radius: 0.375rem`); derived steps are 4px (inner segments), 5px (tool buttons, tree and outline rows) and 8px (dialogs, floating ink toolbars). Small inline objects (chips, tag pills, tab close, status icons, `kbd`) use 3 to 4px. Paper objects (the sheet, images, `mark`, find highlights, page thumbnails) use 1 to 2px so they read as paper, not UI. Full circles are reserved for things that are round by nature: the 6px unsaved dot, ink colour swatches, switch and radio controls, slider thumbs and progress tracks.

Borders are 1px throughout; 2px is reserved for meaning: the active-tab rule, the drop caret, the blockquote rule, focus outlines and the bottom edge of `kbd`.

## Components

### Buttons

Quiet by default, aubergine only for the one primary action.

- **Primary** (`.btn-primary`): Aubergine fill, Paper text, 13px/500, 6px radius, heights 28/32/36px by context. Hover darkens to `color-mix(primary 88%, black)`. Disabled 50% opacity. The sidebar's square New button (32px) uses the same treatment.
- **Quiet** (`.btn-quiet`): transparent with a 1px Border Strong outline, Ink text. Hover fills Mist.

### Tool Button

The toolbar atom (`ToolButton.vue`): 32px square (28px `sm`), 5px radius, 16px icon, always an `aria-label`, a tooltip with its shortcut, and `aria-pressed`. Hover fills Mist; pressed fills Selected with Aubergine icon; disabled 40%. Grows to 40px on coarse pointers or with large targets. `mousedown` is prevented so the editor keeps its selection.

### Fields

`.field`: Paper background, 1px Input Edge border, 6px radius, 13px text, Muted Ink placeholder, caret in aubergine. Focus replaces the border with a 2px Ring outline at -1px offset.

### Document Tabs

Folder tabs rising from the desk, 4px below the bar top, radius on the top corners only. Inactive: transparent, Muted Ink, hover Mist. Active: Paper fill, Hairline border, overlaps the bar's bottom border by 1px, and carries a **2px aubergine rule across its top edge**. Drop position during reorder is a **separate 2px aubergine insertion caret** in the gap before the target tab, never a restyle of the tab itself. Close buttons (22px) appear on hover, focus and the active tab, and are always visible on coarse pointers. A 6px rosewood dot marks unsaved state (destructive for errors). Enter/move transitions are opacity and 4px translate at 160ms.

### Mode Switch and Segmented Controls

A 2px-padded Paper track with a Hairline border; options 26 to 28px tall with 4px radius, 12px text. The checked option fills Selected with Aubergine text.

### Library Tree

30px rows (40px on coarse pointers) on the Spine, 5px radius. Hover is Spine Accent at 55%; active is full Selected with 500 weight. Favourites show a filled rosewood star. The more-menu appears on hover/focus. Dragging fades the row to 45%; dropping inside shows Selected with a 1px dashed aubergine outline; dropping before/after shows a 2px aubergine insertion line. Inline rename is a 24px Paper input with a Ring border.

### Sidebar Sections and Tags

Section switcher of icon-over-label tabs (10px/500) on the Spine; current section fills Spine Accent with aubergine text. Tag pills are 24px, 3px radius, 11px, on a 45% Spine Accent tint.

### Right Panel

Paper background, a 36px four-up tab grid whose active tab fills Selected with aubergine text. Outline, page and history rows follow the tree-row pattern (Selected + aubergine for current).

### State Chips

20px outlined chips: 1px `currentColor` border, 3px radius, 11px/500, tone set by colour only through text (muted, warning, success, primary, error), always paired with a word, never colour alone.

### Status Bar

26px desk band, 11px Muted Ink, tabular numerals; 22px icon buttons with 3px radius; errors in Destructive; links in aubergine underlined.

### Paper Sheet (Signature)

The sheet is the product. Paper fill (or a chosen sheet colour), 1px Hairline, 2px radius, 72px margins, Literata body. Templates are background patterns tied to the line step (`doc size x line height`): ruled, narrow and wide (13 to 28% aubergine rules plus a rosewood margin line; ruled follows the line step, narrow is 6.4 mm, wide 8.7 mm), dotted and grid (5 mm). Handwriting areas carry their own notebook paper as an SVG pattern layer under the ink: theme lines are Aubergine (#78405c light, #c58aa6 dark) at 35% by default, the margin rule Rosewood. Paginated mode draws 14px desk-coloured page boundaries with an 10px page number. Writing-assist decorations never change box size: misspelling is a 1px wavy rosewood underline, find matches are Warning at 26%, the current match Aubergine at 34% with a 1px outline.

### Code Block

1px Hairline border, 6px radius, its own light/dark syntax palette, a 32px header with language and actions, a mono gutter separated by a hairline, 0.84rem/1.6 mono with ligatures disabled, and optional collapsed (8.6em) and wrapped modes.

## Do's and Don'ts

### Do:

- **Do** spend aubergine (#78405c / #c58aa6) only on caret, selection, focus, primary action, active tab rule, drop caret and pressed/current state.
- **Do** spend rosewood (#b76e72 / #df9b96) only on marks: favourites, ink, misspelling underline, margin lines, blockquotes, highlights, unsaved dots.
- **Do** mark the active tab with a 2px aubergine top rule and show drop position as a separate 2px insertion caret.
- **Do** use `var(--shadow-md)` for menus and popovers and `var(--shadow-lg)` for dialogs and sheets; keep every non-floating surface flat with 1px hairlines.
- **Do** disable ligatures in code (`'calt' 0, 'liga' 0`).
- **Do** add the important modifier to Tailwind responsive-hiding utilities on elements whose scoped CSS sets `display` (for example `max-md:hidden!`), because Tailwind v4 utilities are layered and lose to unlayered scoped component CSS.
- **Do** put styles for teleported dialog and sheet content (for example `.settings-dialog`, `.mobile-panel`) in an unscoped `<style>` block with a comment saying why; scoped styles do not reach content teleported to `<body>`.
- **Do** keep chrome heights on their tokens (44 / 36 / 40 / 26px) and grow touch targets to 40 to 44px under `(pointer: coarse)`.
- **Do** keep transitions to colour, opacity and transform on `--ease-out` at 120 / 160 / 200ms, and honour both `prefers-reduced-motion` and `data-motion='reduce'`.

### Don't:

- **Don't** put a shadow on tabs, panels, rows, chips, the sidebar or any in-flow card; the paper sheet's 1px light-mode contact edge is the only in-flow shadow.
- **Don't** use hard offset, coloured or glowing shadows, gradients, or backdrop blur.
- **Don't** set chrome in Literata, or the page in the system sans.
- **Don't** round a rectangular surface beyond 8px; paper objects stay at 1 to 2px, and full circles are only for dots, swatches, switches, radios, slider thumbs and progress tracks.
- **Don't** let decorations (spelling, find, conversion tints) change box size or layout.
- **Don't** convey state by colour alone: chips, dots and status always pair with a word, icon or label.
- **Don't** use the uppercase tracked label anywhere but sidebar group headings; it is not a kicker above titles.
- **Don't** introduce raw hex in components; tint with `color-mix` from the semantic tokens.
