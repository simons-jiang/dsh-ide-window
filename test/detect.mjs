/**
 * 语言服务器「装没装」的检测。
 *
 * 设置页的「检测」只做文件系统检查，绝不执行命令：语言服务器一启动就建索引，
 * 用探测查询去检测等于把服务器拉起来。所以这里锁的是三件事——
 *  - PATH 目录里找到可执行文件才算装了（POSIX 要执行位）；
 *  - Windows 按 PATHEXT 补扩展名（`clangd` 实际叫 `clangd.cmd`/`.exe`）；
 *  - 只接受裸命令名，带路径的写法一律拒绝，检测不能变成「列任意目录」。
 */
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { detectLanguageServers, findExecutable } from '../index.js'

const checks = []
const check = (ok, label, detail) => checks.push({ ok, label, detail })

console.log('语言服务器检测：只查文件，不执行命令')

const dir = mkdtempSync(join(tmpdir(), 'dsh-ide-detect-'))
try {
  const tool = join(dir, 'gopls')
  writeFileSync(tool, '#!/bin/sh\n')
  chmodSync(tool, 0o755)
  const plain = join(dir, 'README')
  writeFileSync(plain, 'not a command\n')
  chmodSync(plain, 0o644)
  writeFileSync(join(dir, 'clangd.cmd'), '@echo off\r\n')
  writeFileSync(join(dir, 'sqls.exe'), 'MZ')

  check(findExecutable('gopls', [dir]) === tool, 'a command on PATH is found', findExecutable('gopls', [dir]))
  check(findExecutable('nope', [dir]) === '', 'an absent command is not found')
  check(findExecutable('gopls', []) === '', 'no directories means no match')
  check(findExecutable('', [dir]) === '', 'an empty name is refused')
  check(findExecutable('bin/gopls', [dir]) === '', 'a relative path is refused')
  check(findExecutable('/usr/bin/gopls', [dir]) === '', 'an absolute path is refused')
  check(findExecutable('..', [dir]) === '', 'a traversal segment is refused')
  if (process.platform !== 'win32') {
    check(findExecutable('README', [dir]) === '', 'a file without the execute bit does not count')
  }
  check(findExecutable('clangd', [dir], 'windows', '.COM;.EXE;.CMD;.BAT') === join(dir, 'clangd.cmd'),
    'Windows appends PATHEXT', findExecutable('clangd', [dir], 'windows', '.COM;.EXE;.CMD;.BAT'))
  check(findExecutable('sqls', [dir], 'windows', '.COM;.EXE;.CMD;.BAT') === join(dir, 'sqls.exe'),
    'a later PATHEXT entry is matched too')
  check(findExecutable('clangd', [dir], 'windows', '') === join(dir, 'clangd.cmd'),
    'an empty PATHEXT falls back to the standard suffixes')
} finally {
  rmSync(dir, { recursive: true, force: true })
}

const results = detectLanguageServers({ bins: [{ id: 'a', bin: 'gopls' }, { id: 'b', bin: 'definitely-not-installed-cmd' }] })
check(results.results.length === 2, 'every requested server gets an answer', String(results.results.length))
check(results.results[1].found === false && results.results[1].path === '', 'a missing server reports found:false')
check(typeof results.results[0].found === 'boolean', 'a present-or-absent server reports a boolean')

const refusals = [
  [{}, 'bins is required'],
  [{ bins: [] }, 'bins is required'],
  [{ bins: [{ id: 'a' }] }, 'every item needs id and bin'],
  [{ bins: [{ id: 'a', bin: '../x' }] }, 'a path is not a command'],
  [{ bins: [{ id: 'a', bin: 'x' }, { id: 'a', bin: 'y' }] }, 'duplicate server id'],
]
for (const [payload, label] of refusals) {
  let error
  try {
    detectLanguageServers(payload)
  } catch (caught) {
    error = caught
  }
  check(error?.status === 400, `refused: ${label}`, String(error?.code))
}
const tooMany = detectLanguageServers({ bins: Array.from({ length: 32 }, (_, index) => ({ id: `s${index}`, bin: 'definitely-not-installed-cmd' })) })
check(tooMany.results.length === 32, '32 servers fit in one request')
{
  let error
  try {
    detectLanguageServers({ bins: Array.from({ length: 33 }, (_, index) => ({ id: `s${index}`, bin: 'x' })) })
  } catch (caught) {
    error = caught
  }
  check(error?.code === 'too-many-servers', '33 servers are refused', String(error?.code))
}

let failures = 0
for (const { ok, label, detail } of checks) {
  console.log(`${ok ? '  ✓' : '  ✗'} ${label}${detail === undefined ? '' : ` — ${detail}`}`)
  if (!ok) failures += 1
}
if (failures > 0) {
  console.error(`\n${failures} check(s) failed`)
  process.exit(1)
}
console.log(`\n${checks.length} checks passed`)
