# Agent instructions

## Project

Paperleaf is a local-first, English-first note and book editing web application.
Use Vue 3, Vite, TypeScript, Pinia, Tiptap, Dexie/IndexedDB, and Web Workers.
Keep personal documents and recognition processing on the device. No mandatory
backend, accounts, cloud AI, LLM, Rust, or database server.

## Development standards

- Read the relevant source, tests, and architecture notes before editing.
- Prefer small, typed modules and the existing feature boundaries. Do not add
  unnecessary dependencies or change unrelated behavior.
- Keep keyboard access, accessible labels, dark/light appearance and responsive
  layouts intact. Avoid layout shifts, flickering and expensive re-renders.
- Load optional features on demand. Keep recognition and spelling analysis off
  the UI thread; never load multiple recognition models concurrently.
- Do not transmit document contents, pen strokes, or images to external services.
- Verify licenses, model file hashes and compatibility before exposing downloads.
  Never advertise research-only model weights as commercially distributable.
- Preserve IndexedDB schema migrations and user data. Handle storage errors.
- Use ESLint, Prettier, strict TypeScript and the npm lockfile. Do not weaken checks
  or bypass the pre-commit hook to make a failing change pass.

## Testing rules — mandatory

- **Playwright maximum: 2 workers total.** Keep `workers: 2` in
  `playwright.config.ts`; never override it with a higher value. Do not launch
  multiple Playwright runs in parallel.
- **Do not execute the full Playwright suite for routine changes.** Identify the
  changed feature and adjacent behavior, then run only relevant spec files or
  individual test cases. A documentation/config-only change does not require
  browser testing unless it affects browser behavior.
- Use `npm run test:e2e -- tests/e2e/<relevant>.spec.ts` or append
  `--grep "specific test"`. The guarded command requires explicit existing spec files.
- Add or update targeted regression tests for changed user-facing behavior.
  Prefer focused unit tests for pure logic, and inspect test scope before running.
- For a failing test, reproduce the specific failure and rerun only the affected
  test(s) after a fix. Do not repeatedly rerun unaffected specs.
- Run the full Playwright suite **only when the user explicitly requests a full
  run or approves a proposed release-wide verification**. Even then, maximum
  2 workers: `npm run test:e2e:all`.
- Pre-commit and ordinary `npm run check` never run Playwright.
- Report exact verification commands and pass/fail counts, as well as checks not
  run and why. Never claim tests passed without running them.

## Continuous integration — mandatory

- CI (`.github/workflows/check.yml`) runs on every push and pull request,
  on Ubuntu with Node 22: `npm ci`, then `npm run check` (ESLint, Prettier,
  `vue-tsc`, Vitest), then `npm run build`. It does not run Playwright.
- Before every commit or push, run `npm run check` and `npm run build`
  locally and make sure both pass. Never push a change that breaks CI, and
  never weaken a check, skip hooks or edit the workflow to make it pass.
- Keep `package-lock.json` in sync with `package.json` (`npm ci` fails
  otherwise): change dependencies only with npm, and commit both files.
- CI runs on Linux, which is case-sensitive: import paths must match file
  names exactly, even though Windows and macOS ignore case.
- After pushing, check the workflow result (`gh run list`, `gh run view`)
  and fix any failure before starting new work.
- Report the CI result with the other verification results.

## Code Comment Guidelines

- Write clear, concise comments in simple English that are easy to understand and maintain.
- Explain why the code exists, why a particular approach is used, or what important behavior must be preserved.
- Do not reference specification documents, feature IDs, requirement IDs, ticket numbers, or implementation task numbers.
- Make comments self-contained so developers can understand the code without reading external documentation.
- Avoid unnecessarily technical language, vague explanations, and unexplained abbreviations.
- Do not comment on obvious code or repeat what the code already expresses.
- Explain non-obvious business rules, edge cases, workarounds, and design decisions.
- Document important assumptions, constraints, and potential side effects where relevant.
- Keep comments accurate and update or remove outdated comments whenever the associated code changes.
- Prefer readable code and meaningful names over excessive comments.
- Write comments for future maintainers who may have no knowledge of the original implementation context.

## Scope

This is a starter scaffold, not a complete product. See docs/architecture.md.
Do not add a real recognition engine or download weights until the adapter,
licensing, performance budget and model integrity controls are ready.
