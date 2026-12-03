/**
 * Host-side content search parsing.
 *
 * ripgrep on Windows writes CRLF into a pipe; splitting on `\n` leaves a `\r`
 * on every row, and `$` cannot match before it. The parser therefore dropped
 * every line on a CRLF checkout and Search Everywhere showed 「没有匹配项」 for
 * text that was plainly in the file, while an LF scratch file still matched.
 * These checks are text-only, so they run on every platform.
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { grepFallback, parseGrepLine } from '../index.js'

const checks = []
const check = (ok, label, detail) => checks.push({ ok, label, detail })

console.log('ripgrep 输出解析（Windows 的 CRLF）')

const lf = parseGrepLine('./src/pkg/A.java:2:3:  void findMe() {', 'C:/ws')
check(lf !== undefined, 'an LF row parses')
check(lf.path === 'src/pkg/A.java', 'the path is workspace-relative POSIX', String(lf?.path))
check(lf.line === 2, 'the 1-based line is kept', String(lf?.line))
check(lf.text === 'void findMe() {', 'the text is trimmed', String(lf?.text))

const crlf = parseGrepLine('./src/pkg/A.java:2:3:  void findMe() {\r', 'C:/ws')
check(crlf !== undefined, 'a CRLF row from Windows ripgrep still parses')
check(crlf?.path === 'src/pkg/A.java' && crlf?.line === 2 && crlf?.text === 'void findMe() {',
  'the carriage return does not leak into the path or the text', JSON.stringify(crlf))

const colon = parseGrepLine('./docs/url.md:7:9: see http://example.com/a\r', 'C:/ws')
check(colon?.text === 'see http://example.com/a', 'colons inside the matched text survive', String(colon?.text))

// 文件本身是 CRLF：匹配行自己带一个 `\r`，Windows 的管道结尾再带一个。
const doubled = parseGrepLine('./src/pkg/A.java:2:3:  void findMe() {}\r\r', 'C:/ws')
check(doubled !== undefined, 'a CRLF file on a CRLF pipe still parses')
check(doubled?.path === 'src/pkg/A.java' && doubled?.text === 'void findMe() {}',
  'every trailing carriage return is stripped', JSON.stringify(doubled))

check(parseGrepLine('no line or column here', 'C:/ws') === undefined,
  'a row without vimgrep columns is not a match')

if (process.platform === 'win32') {
  const native = parseGrepLine('.\\src\\pkg\\A.java:2:3:  void findMe() {\r', 'C:\\ws')
  check(native?.path === 'src/pkg/A.java', 'backslashes from rg become POSIX separators', String(native?.path))
}

console.log('\n没有 ripgrep 时的 Node 扫描也要认 CRLF')

{
  const base = mkdtempSync(join(tmpdir(), 'dsh-grep-crlf-'))
  writeFileSync(join(base, 'A.java'), 'class A {\r\n  void findMe() {}\r\n}\r\n')
  const found = grepFallback({ query: 'findMe', workspaceRoot: base })
  check(found.matches.length === 1, 'the fallback finds the line', JSON.stringify(found.matches))
  check(found.matches[0]?.path === 'A.java' && found.matches[0]?.line === 2,
    'the fallback reports a POSIX path and the 1-based line', JSON.stringify(found.matches[0]))
  check(found.matches[0]?.text === 'void findMe() {}', 'the fallback trims the CR', String(found.matches[0]?.text))
  rmSync(base, { recursive: true, force: true })
}

const failed = checks.filter((entry) => entry.ok !== true)
for (const entry of checks) if (entry.ok === true) console.log(`  ✓ ${entry.label}`)
for (const entry of failed) console.log(`  ✗ ${entry.label} — ${entry.detail}`)
console.log(failed.length === 0 ? '\nall grep checks passed' : `\n${failed.length} grep check(s) failed`)
process.exitCode = failed.length === 0 ? 0 : 1
