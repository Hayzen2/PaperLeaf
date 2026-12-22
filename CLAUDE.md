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
- Use `npm run test:e2e -- tests/e2e/<feature>/<relevant>.spec.ts` or
  append `--grep "specific test"`. The guarded command requires explicit existing spec files.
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

## Development Resource Management

Keep the development environment resource-efficient, particularly
on machines with limited RAM and disk space.

- Periodically inspect disk usage, memory consumption and
  background processes during development.
- Monitor Rust compilation artifacts, Cargo target directories,
  WASM outputs, Docker build caches and Playwright artifacts.
- Run `cargo clean` when build artifacts become excessively
  large or when troubleshooting stale compilation artifacts.
- Avoid unnecessary clean builds. Reuse compilation caches
  during normal development.
- Remove obsolete generated files and temporary test artifacts.
- Stop development servers, browser instances, benchmark
  processes and containers started during verification when
  they are no longer required.
- Preserve Docker images and build caches that are still useful.
- Never delete database volumes, object storage volumes,
  saved projects, tracked files or user data during cleanup.
- Do not change global Docker, WSL or system configurations
  without approval.
- Release application-owned Canvas buffers, WASM resources,
  event listeners and temporary allocations when no longer needed.
- Check resource usage at the end of each feature and report
  significant cleanup actions.

## Code Readability and Maintainability

- Write code for human maintainers, not only for AI agents.
- Write comments in concise, natural English. Explain why, not what.
- Prefer one or two short sentences. Write longer comments only for complex
  algorithms, public contracts, concurrency invariants and safety requirements.
- Never reference feature IDs, specification numbers, acceptance criteria IDs,
  task IDs or development conversations in source comments.
- Use descriptive names for files, variables, functions, components and modules.
- Keep feature directories organized by responsibility. Do not add unrelated
  files to a crowded feature root.
- Separate UI, state, business logic, algorithms and persistence when it
  improves maintainability.
- Avoid oversized files and functions, but do not split cohesive logic merely
  to meet a line count.
- Avoid overengineering, unnecessary abstractions, excessive nesting and
  trivial wrapper modules.
- Group tests by level and feature: `tests/unit`, `tests/integration` and
  `tests/e2e`. Put new tests in the matching directory.
- Follow the existing architecture before introducing a new pattern or
  directory structure. See `docs/codebase-guide.md`.
- Update the documentation and affected diagrams when module responsibilities
  or directory structures change.
- Preserve functionality, performance, data integrity and concurrency
  guarantees during refactoring.
- Before completing a task, review the modified files as a human maintainer:
  - Can the file be found easily?
  - Is its responsibility clear?
  - Are the names understandable?
  - Are the comments necessary and concise?
  - Can the logic be followed without reading the specification?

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
