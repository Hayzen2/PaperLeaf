import { execFileSync, spawn } from 'node:child_process'
import { randomInt } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import http from 'node:http'
import https from 'node:https'
import { networkInterfaces, release, tmpdir } from 'node:os'
import { extname, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'vite'

/**
 * Serves the production build together with a panel that leads a person through a check of a real
 * device. It never sends input. See docs/hardware-check.md.
 */
const root = fileURLToPath(new URL('../../', import.meta.url))
const dist = join(root, 'dist')
const device = process.argv[2]
const opensBrowser = !process.argv.includes('--no-browser')
if (!['mouse', 'pen', 'touch'].includes(device))
  fail('Usage: npm run hardware-check -- mouse|pen|touch')
if (!existsSync(join(dist, 'index.html'))) fail('Run "npm run build" first.')

const MAX_BODY = 20_000_000
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm',
}
// Other people in the same network must not be able to start a check or send a result.
const token = String(randomInt(100_000, 1_000_000))
const started = new Date()
const results = join(root, 'hardware-results', `${stamp(started)}-${device}`)
const temporary = mkdtempSync(join(tmpdir(), 'paperleaf-check-'))
const attempts = []
let browser

const [seed, panel] = await Promise.all(['seed', 'panel'].map(bundle))
const secure = device === 'touch'
// A phone needs HTTPS, because browsers turn off storage locks on plain addresses in a network.
const server = secure ? https.createServer(certificate(), handle) : http.createServer(handle)
server.on('error', (error) => fail(error.message))
const port = Number(process.env.HARDWARE_CHECK_PORT) || (secure ? 4198 : 4199)
server.listen(port, secure ? '0.0.0.0' : '127.0.0.1', () => {
  const start = secure
    ? addresses().map((address) => `https://${address}:${port}/start-${token}`)
    : [`http://127.0.0.1:${port}/start-${token}`]
  console.log(`Open on the ${device === 'touch' ? 'phone or tablet' : 'computer'}:`)
  for (const address of start) console.log(`  ${address}`)
  if (!secure && opensBrowser) openBrowser(start[0])
})
process.on('SIGINT', () => stop(130))
process.on('SIGTERM', () => stop(143))

/** Two digits everywhere, so that directories sort by time. */
function stamp(date) {
  return date.toISOString().slice(0, 19).replaceAll(':', '-')
}

async function bundle(name) {
  const output = await build({
    root,
    configFile: false,
    publicDir: false,
    logLevel: 'error',
    build: {
      write: false,
      lib: {
        entry: fileURLToPath(new URL(`./${name}.ts`, import.meta.url)),
        name,
        formats: ['iife'],
      },
    },
  })
  return output[0].output[0].code
}

function addresses() {
  return Object.values(networkInterfaces())
    .flat()
    .filter(({ family, internal }) => family === 'IPv4' && !internal)
    .map(({ address }) => address)
}

/** Made for this run only. The phone shows a warning, because nobody has signed it. */
function certificate() {
  const key = join(temporary, 'key.pem')
  const cert = join(temporary, 'cert.pem')
  const names = addresses().map((address) => `IP:${address}`)
  const git = 'C:/Program Files/Git/usr/bin/openssl.exe'
  const openssl = process.platform === 'win32' && existsSync(git) ? git : 'openssl'
  execFileSync(
    openssl,
    [
      'req',
      '-x509',
      '-newkey',
      'rsa:2048',
      '-nodes',
      '-days',
      '2',
      '-subj',
      '/CN=hardware-check',
    ].concat(['-addext', `subjectAltName=${names.join(',')}`, '-keyout', key, '-out', cert]),
    { stdio: 'ignore' },
  )
  return { key: readFileSync(key), cert: readFileSync(cert) }
}

/** An empty profile, so that the check never sees personal notes or extensions. */
function openBrowser(address) {
  const candidates = [
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
  ]
  const path = candidates.find(existsSync)
  if (!path) return console.log('Chrome was not found. Open the address in a Chromium browser.')
  browser = spawn(
    path,
    [
      `--user-data-dir=${join(temporary, 'profile')}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--new-window',
      '--start-maximized',
      address,
    ],
    { stdio: 'ignore' },
  )
}

function handle(request, response) {
  const send = (status, type, body) =>
    response.writeHead(status, { 'content-type': type, 'cache-control': 'no-store' }).end(body)
  try {
    const path = decodeURIComponent(new URL(request.url, 'http://check').pathname)
    if (request.method === 'POST' && path === '/check-result') return receive(request, send)
    if (request.method !== 'GET') return send(405, 'text/plain', '')
    if (path === `/start-${token}`)
      return send(
        200,
        TYPES['.html'],
        `<!doctype html><meta name="viewport" content="width=device-width"><title>Ink check</title>` +
          `<body data-device="${device}" data-token="${token}">Starting.<script>${seed}</script>`,
      )
    if (path === '/check-panel.js') return send(200, TYPES['.js'], panel)
    // A stored copy of the app would come back without the panel.
    if (path === '/sw.js') return send(404, 'text/plain', '')
    const file = resolve(dist, `.${path === '/' ? '/index.html' : path}`)
    if (!file.startsWith(dist + sep) || !existsSync(file) || !extname(file))
      return send(404, 'text/plain', '')
    const body = readFileSync(file)
    if (path !== '/') return send(200, TYPES[extname(file)] ?? 'application/octet-stream', body)
    const page = body
      .toString()
      .replace('</body>', '<script src="/check-panel.js"></script></body>')
    return send(200, TYPES['.html'], page)
  } catch {
    send(400, 'text/plain', '')
  }
}

function receive(request, send) {
  if (request.headers['x-check-token'] !== token) return send(403, 'text/plain', '')
  const parts = []
  let size = 0
  request.on('data', (part) => {
    size += part.length
    if (size > MAX_BODY) request.destroy()
    else parts.push(part)
  })
  request.on('end', () => {
    try {
      record(JSON.parse(Buffer.concat(parts)))
      send(204, 'text/plain', '')
    } catch (error) {
      console.error(error.message)
      send(500, 'text/plain', '')
    }
  })
}

/** Every attempt is kept, also the failed ones. */
function record({ image, ...data }) {
  mkdirSync(results, { recursive: true })
  if (data.finished) return finish(data)
  const name = `${String(attempts.length + 1).padStart(2, '0')}-${String(data.step).replace(/[^a-z-]/g, '')}`
  if (image) {
    const picture = Buffer.from(String(image).split(',')[1] ?? '', 'base64')
    writeFileSync(join(results, `${name}.png`), picture)
    data.picture = `${name}.png`
  }
  attempts.push(data)
  save({ finished: false })
  console.log(
    `${data.step}, attempt ${data.attempt}: ${data.status} ${(data.reasons ?? []).join(' ')}`,
  )
}

function save(summary) {
  const commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root }).toString().trim()
  const about = { device, started, commit, computer: `${process.platform} ${release()}` }
  writeFileSync(
    join(results, 'result.json'),
    JSON.stringify({ ...about, ...summary, attempts }, null, 1),
  )
}

function finish(summary) {
  const { answers, automated } = summary
  const complete =
    summary.results.length > 0 && summary.results.every(({ status }) => status === 'pass')
  const seen = answers.aligned && answers.delay && answers.appearance
  summary.outcome = automated
    ? 'simulated, not a hardware result'
    : complete && seen && answers.physical && answers.model
      ? 'pass'
      : 'not passed'
  save(summary)
  console.log(`Result: ${summary.outcome}`)
  console.log(`Saved in ${results}`)
  setTimeout(() => stop(summary.outcome === 'pass' ? 0 : 1), 3000)
}

function stop(code) {
  browser?.kill()
  server.close()
  server.closeAllConnections()
  // Chrome needs a moment to let go of its profile.
  setTimeout(() => {
    try {
      rmSync(temporary, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 })
    } catch {
      console.log(`Delete ${temporary} by hand.`)
    }
    process.exit(code)
  }, 1000)
}

function fail(message) {
  console.error(message)
  process.exit(1)
}
