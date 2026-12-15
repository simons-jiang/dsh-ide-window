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
const lspInstall = read('lsp-install.md')
const lspRemove = read('lsp-remove.md')
const lspPhpInstall = read('lsp-php-install.md')
const bundle = readFileSync(join(here, '..', 'client.js'), 'utf8')

check(navigation.length > 2000 && install.length > 1000, 'both guides are substantial',
  `${navigation.length} / ${install.length} bytes`)
// 引导是内联进 bundle 的（不走宿主路由）：宿主没重启也能复制，断网也能复制。
check(bundle.includes('# 代码导航安装引导（给 AI 用）'), 'the bundle carries the navigation guide')
check(bundle.includes('# 插件安装引导（给 AI 用）'), 'the bundle carries the install guide')
check(bundle.includes('dsh-lsp-java'), 'the inlined navigation guide names dsh-lsp-java')
check(navigation.includes('dsh-lsp-java') && !navigation.includes('license login'),
  'the navigation guide installs the new server without a sign-in step')
check(navigation.includes('--system-path='), 'the guide tells the AI to delete stale server flags')

// 语言服务的安装/卸载引导：模板随包发出，运行时按条目替换占位符。
check(lspInstall.length > 1000 && lspRemove.length > 600, 'both language-server guides are substantial',
  `${lspInstall.length} / ${lspRemove.length} bytes`)
check(bundle.includes('# 给 AI：在 DSH 里安装'), 'the bundle carries the language-server install guide')
check(bundle.includes('# 给 AI：从 DSH 卸载'), 'the bundle carries the language-server remove guide')
check(bundle.includes('# 给 AI：在 DSH 里安装 PHP 语言服务'), 'the bundle carries the PHP install guide')
check(bundle.includes('--iw-font-mono') && bundle.includes('.iw-font-preview-code'),
  'the inlined font stylesheet (src/client/font.css) is in the bundle')
for (const [needle, label] of [
  ['cordis.patch.yml', 'install: writes the patch file'],
  ['extensionToLanguage', 'install: shows the extension mapping'],
  ['{{SERVER_YAML}}', 'install: leaves a slot for the servers snippet'],
  ['≥ 22.22.2', 'install: states the Node floor'],
  ['npm root -g', 'install: sends the AI to npm root -g for the package directory'],
  ['initializationOptions', 'install: says initializationOptions must not be dropped'],
  ['"capabilities"', 'install: has a preflight initialize before restarting'],
  ['dsh-lsp-java', 'install: warns Java is owned by dsh-lsp-java'],
  ['{{SERVER_ID}}', 'remove: names the server entries to delete'],
  ['{{REMOVE}}', 'remove: leaves a slot for the removal command'],
]) {
  check((label.startsWith('remove') ? lspRemove : lspInstall).includes(needle), `language guide: ${label}`)
}

// PHP 引导：只读服务器、不写项目、按 Composer autoload 按需解析 vendor。
check(lspPhpInstall.length > 1000, 'the PHP install guide is substantial', `${lspPhpInstall.length} bytes`)
for (const [needle, label] of [
  ['npm install -g dsh-lsp-php', 'PHP: installs from npm'],
  ['github:simons-jiang/dsh-lsp-php', 'PHP: covers the GitHub fallback'],
  ['cordis.patch.yml', 'PHP: writes the patch file'],
  ['extensionToLanguage', 'PHP: shows the extension mapping'],
  ['dsh-lsp-php.mjs', 'PHP: points at the server entry point'],
  ['lsp-data/dsh-lsp-php', 'PHP: keeps the index outside the workspace'],
  ['不需要安装 PHP', 'PHP: states that no PHP runtime is needed'],
  ['"capabilities"', 'PHP: has a preflight initialize'],
]) check(lspPhpInstall.includes(needle), `PHP guide: ${label}`)


// 导航引导：AI 要照着装的每一步都得在（服务器现在是 dsh-lsp-java 这个 npm 包）。
for (const [needle, label] of [
  ['## 0.', 'starts by probing the machine'],
  ['CFBundleShortVersionString', 'reads the DSH version on macOS'],
  ['ProductVersion', 'reads the DSH version on Windows'],
  ['npm install -g dsh-lsp-java', 'installs the language server from npm'],
  ['--prefix "$HOME/.local/lib/dsh-lsp"', 'covers a per-user install when global npm fails'],
  ['dsh-lsp-java.mjs', 'points the config at the server entry point'],
  ['@deepseek-ai/dsh-lsp', 'installs the pipeline packages'],
  ['dsh-lsp-stdio', 'mounts the stdio provider'],
  ['cordis.patch.yml', 'writes the patch file'],
  ['initializationOptions', 'passes the server its initialisation options'],
  ['indexDir', 'keeps the index outside the workspace'],
  ['- --stdio', 'starts the server over stdio'],
  ['⌘Q', 'explains the full restart'],
  ['index.json.gz', 'verifies the index lands outside the workspace'],
  ['LSP_FILE_OUTSIDE_WORKSPACE', 'maps the workspace-boundary failure'],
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
