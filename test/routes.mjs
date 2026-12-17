/**
 * The Host route table is registered by `apply(ctx)`; a typo there would make
 * every browser call 404 and no existing unit test would notice.
 */
import { apply } from '../index.js'

const routes = []
const ctx = {
  effect: (factory) => {
    factory()
  },
  webServer: {
    register: (registration) => {
      routes.push(registration)
      return () => {}
    },
  },
}
apply(ctx)

const paths = routes.map((entry) => entry.path)
const expected = [
  '/dsh-ide/lsp', '/dsh-ide/grep', '/dsh-ide/diff', '/dsh-ide/jar', '/dsh-ide/status',
  '/dsh-ide/blame', '/dsh-ide/doctor', '/dsh-ide/kinds', '/dsh-ide/log', '/dsh-ide/refs',
  '/dsh-ide/patch', '/dsh-ide/text', '/dsh-ide/diagnostics', '/dsh-ide/theme',
  '/dsh-ide/lsp-update', '/dsh-ide/lsp-budget', '/dsh-ide/lsp-detect', '/dsh-ide/symbols',
  '/dsh-ide/plugin-update', '/dsh-ide/git',
]
const checks = [
  [paths.length === expected.length, 'apply registers every host route', String(paths.length)],
  [expected.every((path) => paths.includes(path)), 'the route table contains every expected path', JSON.stringify(paths)],
  [paths.every((path) => path.startsWith('/dsh-ide/')), 'all routes live under /dsh-ide/', JSON.stringify(paths)],
  [!paths.includes('/dsh-ide/screenshot') && !paths.includes('/dsh-ide/screen-permission'), 'the screenshot routes are gone', JSON.stringify(paths)],
  [routes.every((entry) => entry.kind === 'prefix' && typeof entry.handler === 'function'), 'every route carries its handler', String(routes.length)],
]
let failures = 0
for (const [ok, label, detail] of checks) {
  if (ok) console.log(`  ✓ ${label}`)
  else {
    failures += 1
    console.log(`  ✗ ${label} — ${detail}`)
  }
}
console.log(failures === 0 ? 'all route checks passed' : `${failures} route check(s) failed`)
process.exitCode = failures === 0 ? 0 : 1
