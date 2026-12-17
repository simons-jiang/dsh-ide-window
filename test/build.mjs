/**
 * The committed client bundle must equal what the current fragments build.
 *
 * Tests that read `client.js` would otherwise validate yesterday's bundle after
 * a source edit, and every extracted-source test would still pass.
 */
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const result = spawnSync(process.execPath, ['build.mjs', '--check'], {
  cwd: root,
  encoding: 'utf8',
})
if (result.stdout !== '') process.stdout.write(result.stdout)
if (result.stderr !== '') process.stderr.write(result.stderr)
if (result.status !== 0) {
  console.error('build: client.js is stale or the fragment build failed')
  process.exit(1)
}
console.log('all build checks passed')
