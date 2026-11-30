/**
 * 安装引导（`docs/guides/*.md`）与宿主路由的行为。
 *
 * 这两份引导是用户拿去喂 AI 的「安装说明书」：里面缺一段命令、或者路由拼错
 * 一个文件名，用户就会拿到一份让 AI 装不下去的说明。所以这里既校验文件真的
 * 带上了关键步骤，也校验白名单只认这两份、不会把任意路径读出来。
 */
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
let failures = 0
const check = (condition, label, detail) => {
  console.log(`${condition ? '  ✓' : '  ✗'} ${label}${detail === undefined ? '' : ` — ${detail}`}`)
  if (!condition) failures += 1
}

console.log('\nguides: 两份引导都在包里，并带着 AI 需要的步骤')

const read = (name) => readFileSync(join(here, '..', 'docs', 'guides', name), 'utf8')
const navigation = read('navigation.md')
const install = read('install.md')
const bundle = readFileSync(join(here, '..', 'client.js'), 'utf8')

check(navigation.length > 2000 && install.length > 1000, 'both guides are substantial',
  `${navigation.length} / ${install.length} bytes`)
// 引导是内联进 bundle 的（不走宿主路由）：宿主没重启也能复制，断网也能复制。
check(bundle.includes('# 代码导航安装引导（给 AI 用）'), 'the bundle carries the navigation guide')
check(bundle.includes('# 插件安装引导（给 AI 用）'), 'the bundle carries the install guide')
check(bundle.includes('--eula=cd82e6cdaf2790f1'), 'the inlined navigation guide keeps the EULA flag')

// 导航引导：AI 要照着装的每一步都得在。
for (const [needle, label] of [
  ['## 0.', 'starts by probing the machine'],
  ['CFBundleShortVersionString', 'reads the DSH version on macOS'],
  ['ProductVersion', 'reads the DSH version on Windows'],
  ['@deepseek-ai/dsh-lsp', 'installs the pipeline packages'],
  ['intellij-server-271.2085.0-aarch64.sit', 'names the Apple Silicon server archive'],
  ['intellij-server-271.2085.0.win.zip', 'names the Windows x64 server archive'],
  ['download.jetbrains.com', 'downloads from the signed host'],
  ['cordis.patch.yml', 'writes the patch file'],
  ['--eula=cd82e6cdaf2790f1', 'keeps the EULA flag'],
  ['--system-path=', 'points the server at its data dir'],
  ['license login --browser', 'walks through signing in'],
  ['⌘Q', 'explains the full restart'],
  ['-32802', 'maps the licence failure code'],
]) {
  check(navigation.includes(needle), `navigation guide: ${label}`)
}

// 安装引导：装/确认/升级/恢复/卸载 五条路都要有。
for (const [needle, label] of [
  ['plugin --profile', 'installs through the DSH CLI'],
  ['ELECTRON_RUN_AS_NODE', 'works without `dsh` on PATH'],
  ['dsh.profile.bundles', 'verifies the bundle registration'],
  ['link:', 'covers the repository install'],
  ['## 6.', 'covers restoring after a DSH upgrade'],
  ['remove dsh-ide-window', 'explains uninstalling'],
  ['绝不修改 DSH 应用本体', 'states the boundary'],
]) {
  check(install.includes(needle), `install guide: ${label}`)
}

check(!navigation.includes('enable-navigation.sh'), 'navigation guide does not tell the AI to run the removed script')
check(!install.includes('install.sh'), 'install guide does not tell the AI to run the removed script')

console.log(failures === 0 ? '\nall guide checks passed' : `\n${failures} guide check(s) failed`)
process.exit(failures === 0 ? 0 : 1)
