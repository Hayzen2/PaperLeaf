import { spawnSync } from 'node:child_process'
import { existsSync, realpathSync, statSync } from 'node:fs'
import { resolve, relative, isAbsolute } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const args = process.argv.slice(2)
const specRoot = realpathSync(resolve(root, 'tests/e2e'))
const specPaths = []
const options = []
// Require an explicit spec file; never accept a test directory, glob or arbitrary regex.
for (let i = 0; i < args.length; i++) {
  const arg = args[i]
  if (arg === '--grep' || arg === '-g') {
    if (!args[i + 1]) fail('Provide a grep expression.')
    options.push('--grep', args[++i])
  } else if (arg === '--headed' || arg === '--list' || arg === '--update-snapshots') {
    options.push(arg)
  } else {
    const path = resolve(root, arg)
    if (!existsSync(path) || !statSync(path).isFile() || !/\.spec\.ts$/.test(path)) {
      fail(
        'Pass specific tests/e2e/<feature>/<name>.spec.ts files, optionally with --grep, --headed, --list or --update-snapshots.',
      )
    }
    const inside = relative(specRoot, realpathSync(path))
    if (inside.startsWith('..') || isAbsolute(inside)) fail('Spec must be inside tests/e2e.')
    // Playwright path arguments are regular expressions; escape and anchor to the exact file.
    const normalized = relative(root, realpathSync(path)).replaceAll('\\', '/')
    specPaths.push(normalized.replace(/[.*+?^$${}()|[\]\\]/g, '\\$&') + '$')
  }
}
if (!specPaths.length) fail('Choose at least one relevant spec file. Full-suite runs are separate.')

const cli = resolve(root, 'node_modules/@playwright/test/cli.js')
const result = spawnSync(process.execPath, [cli, 'test', '--workers=2', ...specPaths, ...options], {
  cwd: root,
  stdio: 'inherit',
})
if (result.error) fail(result.error.message)
process.exit(result.status ?? 1)

function fail(message) {
  console.error(message)
  process.exit(1)
}
