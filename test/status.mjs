/**
 * `git status -z` parsing.
 *
 * The card's workspace fallback lists what git says is uncommitted, so the
 * parser is the only thing standing between a file name and the editor. The
 * line form quotes a name git considers unsafe (a space, a quote, a non-ASCII
 * byte), which is how a Chinese document became `docs/\345\271\270...` on
 * screen; the route reads the NUL-separated form instead.
 *
 * These fixtures are the exact shapes `git status --porcelain=v1 -z` prints,
 * including the rename/copy pair whose second field has no status prefix.
 */
import { parseStatus, parseBlame, doctorReport, dshLayoutOf, lspPipelineReport, parseJavaKind, parseCommitLog, parseGitRefs, logWorkspace, refsWorkspace, patchWorkspace, fileText, jarBudgetOf, relativize, grepFallback, findRipgrepUnder, ripgrepBases, compareLspVersions, shellCommandLine, shellArgv, symbolPackageOf, lspSourceJarBudgetCommand, LSP_SOURCE_JAR_BUDGET_DEFAULT } from '../index.js'
import { macPlatform, windowsPlatform, platform } from '../platform/index.js'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

let failures = 0
const ok = (name) => console.log(`  ✓ ${name}`)
const bad = (name, detail) => {
  failures += 1
  console.log(`  ✗ ${name}${detail === undefined ? '' : ` — ${detail}`}`)
}
const check = (condition, name, detail) => {
  if (condition) ok(name)
  else bad(name, detail)
}

/** The wire form: every field terminated by NUL, exactly what git writes. */
const nul = (fields) => fields.map((field) => `${field}\0`).join('')

// ① 普通条目
{
  const entries = parseStatus(nul(['M  src/A.java', '?? docs/new.md', 'D  gone.java']))
  check(entries.length === 3, 'three entries parsed', JSON.stringify(entries))
  check(entries[0].path === 'src/A.java' && entries[0].status === 'M', 'a modified path keeps its name', JSON.stringify(entries[0]))
  check(entries[1].status === '??', 'an untracked entry keeps `??`', JSON.stringify(entries[1]))
  check(entries[2].status === 'D', 'a deleted entry keeps `D`', JSON.stringify(entries[2]))
}

// ② 中文名与空格：行格式会给它们加引号并转义，-z 不会
{
  const path = 'docs/资产负债表 说明.md'
  const entries = parseStatus(nul([`?? ${path}`]))
  check(entries.length === 1, 'a non-ASCII entry is one entry', JSON.stringify(entries))
  check(entries[0].path === path, 'a Chinese name is read verbatim', JSON.stringify(entries[0]?.path))
  check(!/\\\d{3}/.test(entries[0].path), 'no octal escape survives', entries[0]?.path)
  check(entries[0].path.includes(' '), 'the space stays inside the name', entries[0]?.path)
}

// ③ 重命名：新路径在前，旧路径是下一个字段（没有状态前缀）
{
  const entries = parseStatus(nul(['R  新 名字.txt', 'old name.txt', '?? other.md']))
  check(entries.length === 2, 'a rename is one entry, not two', JSON.stringify(entries))
  check(entries[0].path === '新 名字.txt', 'a rename keeps the new path', JSON.stringify(entries[0]))
  check(entries[0].oldPath === 'old name.txt', 'a rename keeps the original path for rollback', JSON.stringify(entries[0]))
  check(entries[1].path === 'other.md', 'the entry after a rename is still parsed', JSON.stringify(entries[1]))
}

// ④ 复制与工作树重命名
{
  const copy = parseStatus(nul(['C  copy.java', 'orig.java']))
  check(copy.length === 1 && copy[0].path === 'copy.java', 'a copy skips its source field', JSON.stringify(copy))
  check(copy[0].oldPath === 'orig.java', 'a copy keeps its source path', JSON.stringify(copy))
  const worktree = parseStatus(nul([' R moved.java', 'was.java']))
  check(worktree.length === 1 && worktree[0].path === 'moved.java', 'a worktree rename is still one entry', JSON.stringify(worktree))
  check(worktree[0].oldPath === 'was.java', 'a worktree rename keeps its original path', JSON.stringify(worktree))
}

// ⑤ 引号与反斜杠不应被解开或丢掉
{
  const entries = parseStatus(nul(['?? quote"name.txt', 'M  C:\\tmp\\a.java']))
  check(entries[0].path === 'quote"name.txt', 'a quote in the name is kept', JSON.stringify(entries[0]?.path))
  check(entries[1].path === 'C:\\tmp\\a.java', 'a backslash in the name is kept', JSON.stringify(entries[1]?.path))
}

// ⑥ 空输出与尾部空字段
{
  check(parseStatus('').length === 0, 'empty output yields nothing')
  check(parseStatus('\0').length === 0, 'a lone NUL yields nothing')
  check(parseStatus(undefined).length === 0, 'a missing body yields nothing')
}

// ---- git blame -------------------------------------------------------------
{
  const fixture = [
    '77240de99c9d8c2c3dee7fa4e1bf1d68319879ce 1 1 3',
    'author dev',
    'author-mail <dev@example.com>',
    'author-time 1794792855',
    'author-tz +0800',
    'committer dev',
    'summary feat: init',
    'filename index.js',
    '\t/**',
    '77240de99c9d8c2c3dee7fa4e1bf1d68319879ce 2 2',
    'author dev',
    'author-time 1794792855',
    '\t * text',
    'aa11bb22cc33dd44ee55ff6677889900aabbccdd 3 3',
    'author alice',
    'author-time 1794800000',
    '\tpublic class Demo {',
    '0000000000000000000000000000000000000000 4 4',
    'author Not Committed Yet',
    'author-time 1794900000',
    '\t// local change',
  ].join('\n')
  const rows = parseBlame(fixture)
  check(rows.length === 4, 'four blamed lines', JSON.stringify(rows))
  check(rows[0]?.line === 1 && rows[0]?.author === 'dev', 'the first line keeps its author', JSON.stringify(rows[0]))
  check(rows[1]?.line === 2 && rows[1]?.author === 'dev', 'a short header (no count) still parses', JSON.stringify(rows[1]))
  check(rows[2]?.line === 3 && rows[2]?.author === 'alice', 'a second author is read', JSON.stringify(rows[2]))
  check(rows[0]?.time === 1794792855, 'the author timestamp is kept', String(rows[0]?.time))
  check(rows[3]?.uncommitted === true, 'the zero commit is marked uncommitted', JSON.stringify(rows[3]))
  check(rows[0]?.uncommitted === false, 'a real commit is not uncommitted', String(rows[0]?.uncommitted))
  check(parseBlame('').length === 0, 'empty blame yields nothing')
  check(parseBlame('not porcelain').length === 0, 'garbage yields nothing')
}

// ---- profile doctor --------------------------------------------------------
{
  check(doctorReport({ get: () => undefined }).lsp === false, 'no LSP seam means not ready')
  check(doctorReport({ get: () => ({}) }).lsp === true, 'a mounted LSP seam means ready')
  check(doctorReport({ get: () => { throw new Error('no inject') } }).lsp === false, 'a throwing ctx is not ready')
}

// ---- LSP 管道包探测 --------------------------------------------------------
// 0.3.0 起 DSH 不再内置 LSP 三件套；它们必须与 DSH 同版本，否则装载失败、只显示「未就绪」。
{
  const stage = mkdtempSync(join(tmpdir(), 'iw-lsp-'))
  const dshDir = join(stage, 'app.asar', 'dsh')
  const profileDir = join(stage, 'profiles', 'desktop')
  mkdirSync(join(dshDir, 'node_modules', '@deepseek-ai', 'dsh-desktop-host', 'lib'), { recursive: true })
  writeFileSync(join(dshDir, 'package.json'), JSON.stringify({
    name: '@deepseek-ai/dsh-desktop-runtime', version: '0.3.0-rc.1',
  }))
  const putPackage = (name, version) => {
    const dir = join(profileDir, 'node_modules', ...name.split('/'))
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ name, version }))
  }
  putPackage('@deepseek-ai/dsh-lsp', '0.2.2-rc.5')

  const entry = join(dshDir, 'node_modules', '@deepseek-ai', 'dsh-desktop-host', 'lib', 'index.js')
  const layout = dshLayoutOf(['/usr/local/bin/node', '--expose-internals', entry, dshDir, profileDir])
  check(layout.dshDir === dshDir, 'layout: the install directory is the one carrying the DSH manifest', layout.dshDir)
  check(layout.profileDir === profileDir, 'layout: the profile is the argument under profiles/', layout.profileDir)
  const stray = dshLayoutOf([join(stage, 'nowhere'), join(stage, 'app.asar', 'renderer')])
  check(stray.dshDir === '' && stray.profileDir === '', 'layout: unknown arguments yield empty strings, not a guess',
    JSON.stringify(stray))

  const staleReport = lspPipelineReport({ get: (name) => (name === 'lsp' ? {} : undefined) }, [entry, dshDir, profileDir])
  check(staleReport.mounted === true, 'pipeline: a mounted seam is reported as mounted')
  check(staleReport.dsh === '0.3.0-rc.1', 'pipeline: the running DSH version comes from the install manifest', staleReport.dsh)
  check(staleReport.packages.find((entryPkg) => entryPkg.name === '@deepseek-ai/dsh-lsp')?.version === '0.2.2-rc.5',
    'pipeline: an installed package reports its version')
  check(staleReport.packages.find((entryPkg) => entryPkg.name === '@deepseek-ai/dsh-lsp-stdio')?.version === '',
    'pipeline: a missing package reports an empty version')
  check(staleReport.stale === true, 'pipeline: a version that differs from DSH is stale')

  putPackage('@deepseek-ai/dsh-lsp', '0.3.0-rc.1')
  putPackage('@deepseek-ai/dsh-lsp-stdio', '0.3.0-rc.1')
  putPackage('@deepseek-ai/dsh-tool-lsp', '0.3.0-rc.1')
  const freshReport = lspPipelineReport({ get: () => ({}) }, [entry, dshDir, profileDir])
  check(freshReport.stale === false, 'pipeline: matching versions are not stale')

  const blind = lspPipelineReport({ get: () => undefined }, ['node'])
  check(blind.dsh === '' && blind.stale === false && blind.mounted === false,
    'pipeline: without a layout nothing is claimed stale', JSON.stringify(blind))
  check(doctorReport({ get: () => undefined }).lspPipeline?.mounted === false,
    'doctor: the pipeline verdict travels with the doctor report')

  rmSync(stage, { recursive: true, force: true })
}

// ---- Java declaration kinds ------------------------------------------------
{
  check(parseJavaKind('package a;\npublic class Foo {}') === 'class', 'a class is a class', parseJavaKind('package a;\npublic class Foo {}'))
  check(parseJavaKind('public interface Bar {}') === 'interface', 'an interface is an interface', parseJavaKind('public interface Bar {}'))
  check(parseJavaKind('public enum Baz { A }') === 'enum', 'an enum is an enum', parseJavaKind('public enum Baz { A }'))
  check(parseJavaKind('public @interface Qux {}') === 'annotation', 'an annotation is an annotation', parseJavaKind('public @interface Qux {}'))
  check(parseJavaKind('public record Rec(int a) {}') === 'record', 'a record is a record', parseJavaKind('public record Rec(int a) {}'))
  check(parseJavaKind('/** this class explains things */\npublic interface Real {}') === 'interface', 'javadoc cannot answer for the file', parseJavaKind('/** this class explains things */\npublic interface Real {}'))
  check(parseJavaKind('// class Fake\npublic enum Real { A }') === 'enum', 'a line comment cannot answer for the file', parseJavaKind('// class Fake\npublic enum Real { A }'))
  check(parseJavaKind('package a;\nimport java.util.List;') === '', 'no declaration means no kind', parseJavaKind('package a;\nimport java.util.List;'))
  check(parseJavaKind('') === '', 'an empty head means no kind', parseJavaKind(''))
  check(parseJavaKind('@interface Tight {}') === 'annotation', 'no space still reads as an annotation', parseJavaKind('@interface Tight {}'))
  check(parseJavaKind('@Constraint(validatedBy = X.class)\npublic @interface A {}') === 'annotation', 'a class literal does not answer for the file', parseJavaKind('@Constraint(validatedBy = X.class)\npublic @interface A {}'))
  check(parseJavaKind('@RequestMapping(\"/web/v1/clearing/record\")\npublic class OrderClearingController {}') === 'class', 'a word inside a string does not answer for the file', parseJavaKind('@RequestMapping(\"/web/v1/clearing/record\")\npublic class OrderClearingController {}'))
  check(parseJavaKind('@Tag(name = \"interface\")\npublic class Tagged {}') === 'class', 'a label inside a string does not answer for the file', parseJavaKind('@Tag(name = \"interface\")\npublic class Tagged {}'))
  check(parseJavaKind('class Plain { String s = """\nrecord Fake\n"""; }') === 'class', 'a text block cannot answer for the file', parseJavaKind('class Plain { String s = """\nrecord Fake\n"""; }'))
  check(parseJavaKind('Foo.class\npublic class Bar {}') === 'class', 'a class literal before a class still reads as a class', parseJavaKind('Foo.class\npublic class Bar {}'))
}

// ---- file-tree menu routes -------------------------------------------------
{
  const parsedLog = parseCommitLog('abc1234\tdev\t2026-11-17\t全选修复\n')
  check(parsedLog.length === 1 && parsedLog[0].sha === 'abc1234' && parsedLog[0].subject === '全选修复', 'a commit line is parsed', JSON.stringify(parsedLog))
  const refs = parseGitRefs('main\tcommit\nv1.0\ttag\n')
  check(refs.length === 2 && refs[0].kind === 'branch' && refs[1].kind === 'tag', 'refs keep their kind', JSON.stringify(refs))

  const repo = process.cwd()
  const log = await logWorkspace({ workspaceRoot: repo, path: 'index.js', limit: 5 })
  check(Array.isArray(log.rows) && log.rows.length > 0, 'git log lists the commits of a file', JSON.stringify(log.rows[0]))
  const head = log.rows[0].sha
  const patch = await patchWorkspace({ workspaceRoot: repo, path: 'index.js', base: `${head}^`, target: head })
  check(patch.text.startsWith('diff --git') && patch.text.includes('index.js'), 'a commit patch is returned', patch.text.slice(0, 48))
  const injectionTarget = join(tmpdir(), `dsh-ide-patch-injection-${Date.now()}.txt`)
  let injected
  try {
    await patchWorkspace({ workspaceRoot: repo, path: 'index.js', base: `--output=${injectionTarget}` })
  } catch (error) {
    injected = error.code
  }
  check(injected === 'invalid-revision' && !existsSync(injectionTarget), 'a revision cannot smuggle a Git option into the patch command', String(injected))
  let injectedTarget
  try {
    await patchWorkspace({ workspaceRoot: repo, path: 'index.js', base: 'HEAD', target: `--output=${injectionTarget}` })
  } catch (error) {
    injectedTarget = error.code
  }
  check(injectedTarget === 'invalid-revision' && !existsSync(injectionTarget), 'a target revision cannot smuggle a Git option either', String(injectedTarget))
  const refsList = await refsWorkspace({ workspaceRoot: repo })
  check(refsList.rows.some((row) => row.kind === 'branch'), 'branches are listed', String(refsList.rows.length))
  const copy = fileText({ workspaceRoot: repo, path: 'package.json' })
  check(copy.text.includes('"name"'), 'the copy route returns file text', copy.text.slice(0, 16))
  let escaped
  try {
    await patchWorkspace({ workspaceRoot: repo, path: '../package.json' })
  } catch (error) {
    escaped = error.code
  }
  check(escaped === 'invalid-scope', 'a path outside the workspace is refused', String(escaped))
}

console.log('\njar 源码扫描上限：设置值决定预算，非法值回落默认')
check(jarBudgetOf(undefined) === 3000, 'no budget falls back to the default', String(jarBudgetOf(undefined)))
check(jarBudgetOf({}) === 3000, 'an empty payload falls back', String(jarBudgetOf({})))
check(jarBudgetOf({ budget: '4200' }) === 4200, 'a numeric string is honoured', String(jarBudgetOf({ budget: '4200' })))
check(jarBudgetOf({ budget: 0 }) === 3000, 'zero is not a budget', String(jarBudgetOf({ budget: 0 })))
check(jarBudgetOf({ budget: -5 }) === 3000, 'a negative value falls back', String(jarBudgetOf({ budget: -5 })))
check(jarBudgetOf({ budget: 1e9 }) === 20000, 'a huge value is capped at the ceiling', String(jarBudgetOf({ budget: 1e9 })))
check(jarBudgetOf({ budget: 512.7 }) === 513, 'a fraction is rounded', String(jarBudgetOf({ budget: 512.7 })))

console.log('\nLSP 位置相对化：Windows 的原生路径也要能对上工作区根')
check(relativize('C:\\ws', 'C:\\ws\\src\\A.java', windowsPlatform) === 'src/A.java',
  'a native Windows root and path become a relative POSIX path', relativize('C:\\ws', 'C:\\ws\\src\\A.java', windowsPlatform))
check(relativize('C:\\ws', 'C:/ws/src/A.java', windowsPlatform) === 'src/A.java',
  'mixed separators still match', relativize('C:\\ws', 'C:/ws/src/A.java', windowsPlatform))
check(relativize('C:\\WS', 'c:\\ws\\src\\A.java', windowsPlatform) === 'src/A.java',
  'a drive or directory case difference still matches', relativize('C:\\WS', 'c:\\ws\\src\\A.java', windowsPlatform))
check(relativize('/ws', '/ws/src/A.java', macPlatform) === 'src/A.java', 'macOS stays unchanged')
check(relativize('/ws', '/other/A.java', macPlatform) === '/other/A.java', 'a path outside the root is handed back as is')
check(relativize('/ws/', '/ws/src/A.java', macPlatform) === 'src/A.java', 'a trailing slash on the root is ignored')
check(relativize('C:\\ws', 'src\\A.java', windowsPlatform) === 'src/A.java',
  'a relative ripgrep hit is normalised to POSIX on Windows', relativize('C:\\ws', 'src\\A.java', windowsPlatform))
check(relativize('C:\\ws', 'D:\\other\\A.java', windowsPlatform) === 'D:\\other\\A.java',
  'an absolute path outside the root is handed back untouched')

// ---- ripgrep 搜索（Windows 上固定路径可能不存在）--------------------------
{
  const base = mkdtempSync(join(tmpdir(), 'dsh-rg-'))
  const bin = join(base, 'resources', 'app.asar.unpacked', 'dsh', 'node_modules', '@vscode', 'ripgrep-win32-x64', 'bin')
  mkdirSync(bin, { recursive: true })
  writeFileSync(join(bin, 'rg.exe'), '')
  check(findRipgrepUnder(base) === join(bin, 'rg.exe'),
    'a packaged ripgrep is found by walking the install tree')
  check(findRipgrepUnder(join(base, 'nope')) === undefined, 'a missing root yields nothing')
  // Windows 桌面版默认装到 %LOCALAPPDATA%\Programs\DeepSeek Harness\resources：
  // 同一套 asar / asar.unpacked 相对路径要先能直接命中，不必每次都遍历。
  const installRoot = join(base, 'resources')
  const firstBase = ripgrepBases(installRoot)[0]
  // `ripgrepBases` 用正斜杠拼路径（Windows 也接受），和 `join` 的原生分隔符
  // 不同；比较前先归一化，否则这条断言只在 macOS 上成立。
  check(platform.toPosix(firstBase) === platform.toPosix(join(installRoot, 'app.asar.unpacked', 'dsh', 'node_modules')),
    'the unpacked DSH layout is the first candidate', firstBase)
  check(existsSync(join(firstBase, '@vscode', 'ripgrep-win32-x64', 'bin', 'rg.exe')),
    'the per-user install layout resolves without a tree walk')
  rmSync(base, { recursive: true, force: true })
}

// ---- grep 兜底（没有 ripgrep 时）------------------------------------------
{
  const base = mkdtempSync(join(tmpdir(), 'dsh-ide-grep-'))
  mkdirSync(join(base, 'src', 'pkg'), { recursive: true })
  mkdirSync(join(base, 'node_modules', 'lib'), { recursive: true })
  writeFileSync(join(base, 'src', 'pkg', 'A.java'), 'class A {\n  void findMe() {}\n}\n')
  writeFileSync(join(base, 'src', 'notes.txt'), 'findMe is here too\n')
  writeFileSync(join(base, 'src', 'pkg', 'B.java'), 'class B {}\n')
  writeFileSync(join(base, 'node_modules', 'lib', 'dep.java'), 'void findMe() {}\n')
  const all = grepFallback({ query: 'findMe', workspaceRoot: base })
  check(all.matches.length === 2, 'the fallback finds every file but skips node_modules', JSON.stringify(all.matches.map((m) => m.path)))
  check(all.matches.some((m) => m.path === 'src/pkg/A.java' && m.line === 2),
    'the fallback reports the 1-based line in a POSIX path', JSON.stringify(all.matches))
  const javaOnly = grepFallback({ query: 'findMe', workspaceRoot: base, extensions: ['java'] })
  check(javaOnly.matches.length === 1 && javaOnly.matches[0].path === 'src/pkg/A.java',
    'an extension filter narrows the fallback', JSON.stringify(javaOnly.matches))
  const scoped = grepFallback({ query: 'findMe', workspaceRoot: base, path: 'src/notes.txt' })
  check(scoped.matches.length === 1 && scoped.matches[0].line === 1, 'a file scope scans only that file', JSON.stringify(scoped.matches))
  check(grepFallback({ query: 'findMe', workspaceRoot: base, caseSensitive: true }).matches.length === 2, 'case-sensitive mode is honoured')
  check(grepFallback({ query: 'findme', workspaceRoot: base, caseSensitive: true }).matches.length === 0, 'a case mismatch finds nothing')
  check(grepFallback({ query: '(', workspaceRoot: base }).matches.length === 0, 'an invalid pattern is an empty result, not a crash')
  rmSync(base, { recursive: true, force: true })
}

console.log('\ndsh-lsp-java 版本比较：设置页的「有更新」靠它')
check(compareLspVersions('0.0.1', '0.0.2') < 0, 'a smaller patch is older')
check(compareLspVersions('0.0.2', '0.0.1') > 0, 'a bigger patch is newer')
check(compareLspVersions('1.2.3', '1.2.3') === 0, 'equal versions compare equal')
check(compareLspVersions('0.0.2', '0.0.10') < 0, 'numbers compare numerically, not as text')
check(compareLspVersions('1.0.0', '0.9.9') > 0, 'a bigger minor wins')
check(compareLspVersions('', '0.0.1') < 0, 'an unknown installed version is older')
check(compareLspVersions('1.0.0-rc.1', '1.0.0') < 0, 'a prerelease is older than its release')
check(compareLspVersions('1.0.0', '1.0.0-rc.1') > 0, 'the stable release beats its candidate')
check(compareLspVersions('1.0.0-rc.2', '1.0.0-rc.10') < 0, 'prerelease numbers compare numerically')
check(compareLspVersions('1.0.0+build.1', '1.0.0') === 0, 'build metadata is ignored')

console.log('\n升级失败要能把命令原样贴出来')
check(shellCommandLine('npm', ['install', 'dsh-lsp-java@0.0.2', '--prefix', '/Users/x/.local/lib/dsh-lsp'])
  === 'npm install dsh-lsp-java@0.0.2 --prefix /Users/x/.local/lib/dsh-lsp',
  'a plain command line is joined with spaces')
check(shellCommandLine('npm', ['install', '--prefix', '/Users/x/My Dir'])
  === 'npm install --prefix "/Users/x/My Dir"',
  'an argument with a space is quoted')
check(shellCommandLine('npm.cmd', ['install', '-g', 'dsh-lsp-java@latest']) === 'npm.cmd install -g dsh-lsp-java@latest',
  'the Windows launcher keeps its own name')
const quotedPrefix = shellArgv('npm.cmd', ['install', '--prefix', 'C:\\Users\\John Doe\\app'], true)
check(quotedPrefix[2] === '"C:\\Users\\John Doe\\app"', 'a Windows shell argument with spaces is quoted', quotedPrefix[2])
check(shellArgv('npm.cmd', ['--prefix', 'C:\\a&b'], true)[1] === '"C:\\a&b"', 'Windows shell arguments quote cmd metacharacters')
check(shellArgv('npm', ['install', '--prefix', '/tmp/a b'], false)[2] === '/tmp/a b', 'macOS arguments are untouched')

console.log('\n/dsh-ide/symbols 的扩展名 → 语言服务器包')
check(symbolPackageOf('src/A.java') === 'dsh-lsp-java', '.java goes to dsh-lsp-java')
check(symbolPackageOf('src/A.kt') === 'dsh-lsp-kotlin', '.kt goes to dsh-lsp-kotlin')
check(symbolPackageOf('src/build.gradle.kts') === 'dsh-lsp-kotlin', '.kts goes to dsh-lsp-kotlin')
check(symbolPackageOf('src/A.PHP') === 'dsh-lsp-php', 'the extension match is case-insensitive')
check(symbolPackageOf('README.md') === '' && symbolPackageOf('Makefile') === '', 'a file without a mapped extension is unsupported')

console.log('\n语言服务的 sourceJarBudget：设置读写经过 configEditor')
{
  check(LSP_SOURCE_JAR_BUDGET_DEFAULT === 3000, 'the sourceJarBudget default is 3000', String(LSP_SOURCE_JAR_BUDGET_DEFAULT))
  const entry = {
    options: {
      id: 'lsp-stdio',
      name: '@deepseek-ai/dsh-lsp-stdio',
      config: {
        servers: {
          java: { command: 'node', initializationOptions: { keep: true } },
          typescript: { command: 'tsserver' },
        },
      },
    },
    fiber: {},
  }
  let edits = 0
  const editor = {
    entries: () => [entry],
    edit: async (target, change) => {
      edits += 1
      const next = change(structuredClone(target.options.config), {})
      target.options.config = next
      entry.fiber.effectiveConfig = next
    },
  }
  const ctx = { get: (name) => (name === 'configEditor' ? editor : undefined) }
  const initial = await lspSourceJarBudgetCommand(ctx, { action: 'get' })
  check(initial.editable === true && initial.budget === 3000, 'reading reports the default before any override', JSON.stringify(initial))
  const saved = await lspSourceJarBudgetCommand(ctx, { action: 'set', budget: 4200 })
  check(saved.budget === 4200, 'setting returns the applied budget', JSON.stringify(saved))
  check(entry.options.config.servers.java.initializationOptions.sourceJarBudget === 4200,
    'the budget lands in the Java server initializationOptions', JSON.stringify(entry.options.config))
  check(entry.options.config.servers.java.initializationOptions.keep === true
    && entry.options.config.servers.java.command === 'node'
    && entry.options.config.servers.typescript.command === 'tsserver',
  'setting preserves the other Java options and every other server')
  check(edits === 1, 'one edit is one configEditor call', String(edits))
  const unchanged = await lspSourceJarBudgetCommand(ctx, { action: 'set', budget: 4200 })
  check(unchanged.changed === false && edits === 1, 'setting the same value does not reload the language server')
  const clamped = await lspSourceJarBudgetCommand(ctx, { action: 'set', budget: 1 })
  check(clamped.budget === 100, 'a too-small budget is clamped to the lower bound', String(clamped.budget))
  let invalid = ''
  try {
    await lspSourceJarBudgetCommand(ctx, { action: 'set', budget: 'nope' })
  } catch (error) {
    invalid = error.code
  }
  check(invalid === 'invalid-budget', 'a non-numeric budget is refused', invalid)
  const noEditor = await lspSourceJarBudgetCommand({ get: () => undefined }, { action: 'get' })
  check(noEditor.editable === false && noEditor.budget === 3000, 'a DSH without configEditor still reports the default', JSON.stringify(noEditor))
}

console.log(failures === 0 ? '\nall status checks passed' : `\n${failures} status check(s) failed`)
process.exit(failures === 0 ? 0 : 1)
