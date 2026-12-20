# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

_Inferred from the implementation brief and docs/requirements.md; not confirmed in an interview._

English-speaking writers who keep their work on their own device: students and
researchers taking structured notes, authors drafting long-form manuscripts in
chapters, programmers keeping notes with code, and people writing by hand
with a stylus or Wacom tablet who later want typed text. They work for long,
focused sessions on desktop, tablet (often with a pen) and phone.

## Product Purpose

Paperleaf is a lightweight, local-first web application for note-taking, manuscript
writing, programming notes, digital handwriting and English handwriting-to-text
recognition. Success means a writer can open the app offline, find any document
in seconds, write without distraction, and trust that nothing leaves the device.

## Positioning

Everything (documents, pen strokes, recognition, spelling assistance) runs
in the browser on the user's device. No account, backend, cloud AI or LLM is
required, and optional recognition models are downloaded only on explicit
request after license review.

## Operating Context

Long writing sessions; books organized as chapters, sections and pages; notebooks
with folders and tags; mixed documents where typed text, code blocks, images and
handwriting coexist; pen input on tablets; exporting to PDF, Markdown and EPUB;
manual local backups because browser storage can be cleared or evicted.

## Capabilities and Constraints

- Stack (existing codebase): Vue 3, TypeScript, Vite, Pinia, Tiptap + Lowlight,
  Dexie/IndexedDB, Web Workers, Tailwind CSS, shadcn-vue.
- English only for recognition and spelling.
- Recognition candidates: native recognition, CRNN Lite INT8, BiLSTM INT8/FP32,
  TrOCR Small/Base INT8. CRNN/BiLSTM weights are research-only; TrOCR exports
  need license review. No weights may be downloaded until license, source,
  version, hash and benchmark are approved. One model in memory at a time.
- Never fabricate recognition results or progress percentages. Mock adapters
  must be visibly labeled as mock or simulated.
- No backend servers, external databases, accounts, paid APIs, remote
  recognition or LLMs. No transmission of document contents, strokes or images.
- Playwright: at most 2 workers, targeted specs only (see AGENTS.md).

## Brand Commitments

- Name: Paperleaf (README notes it is a placeholder that may change).
- Palette pinned by the owner: "Aubergine & Rosewood" (exact light and dark
  values in the implementation brief; recorded in DESIGN.md once documented).
- Character: sophisticated, literary, editorial; mature professional
  productivity software, not an AI-generated dashboard.

## Evidence on Hand

- docs/requirements.md: candidate recognition model table (sizes, reported CER,
  license status) and performance targets.
- public/icon-192.png, public/icon-512.png.
- No testimonials, users, benchmarks of the app itself, or real recognition
  results exist; do not invent them. Sample documents shown in the UI are
  synthetic and labeled as such.

## Product Principles

1. The page comes first: the writing surface receives most of the space and
   nothing moves under the writer's cursor.
2. Local means local: every feature works offline and on-device.
3. Honest states: show real progress, real errors, real absence of capability.
4. Pen and keyboard are equals: handwriting, typing and code live in one document.
5. Optional stays optional: heavy features load on demand and can be removed.

## Accessibility & Inclusion

WCAG 2.2 AA target: contrast, visible focus, keyboard-operable menus and
dialogs, accessible names, adequate touch targets, reduced-motion support, no
information carried by colour alone. Viewports from 320px upward.
