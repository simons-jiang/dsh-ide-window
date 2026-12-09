/**
 * dsh-ide-window — Host half.
 *
 * The code workspace's navigation is semantic: Ctrl/Cmd+click asks for a
 * definition, a plain click asks for references. DSH already owns that
 * capability in the `ctx.lsp` seam (`goToDefinition`, `findReferences`,
 * `goToImplementation`, `hover`), which `@deepseek-ai/dsh-lsp-stdio` backs with
 * a real language server — Eclipse JDT LS for Java.
 *
 * A Client plugin cannot call a Host service, so this half is the one route the
 * browser needs: `POST /dsh-ide/lsp` forwards one query to `ctx.lsp` and returns
 * locations as workspace-relative paths and 1-based lines, which is the shape
 * the editor already understands.
 *
 * The route is fenced the same way the shipped browser surfaces are: the
 * connection service answers whether the request may be served at all.
 */
import { spawn } from 'node:child_process'
import { accessSync, appendFileSync, constants, existsSync, mkdirSync, openSync, fstatSync, readSync, closeSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { homedir, tmpdir } from 'node:os'
import { platform } from './platform/index.js'
import { delimiter, dirname, join, parse, posix } from 'node:path'
import { open as openFile, readFile, stat } from 'node:fs/promises'
import { inflateRawSync } from 'node:zlib'

export const name = 'dsh-ide-window'

/** The Web carrier is the only hard dependency; `lsp` is read lazily. */
export const inject = ['webServer']

/** The two routes this plugin serves. */
const ROUTE_LSP = '/dsh-ide/lsp'
const ROUTE_GREP = '/dsh-ide/grep'
const ROUTE_DIFF = '/dsh-ide/diff'
const ROUTE_JAR = '/dsh-ide/jar'
const ROUTE_STATUS = '/dsh-ide/status'
const ROUTE_BLAME = '/dsh-ide/blame'
const ROUTE_DOCTOR = '/dsh-ide/doctor'
const ROUTE_KINDS = '/dsh-ide/kinds'
const ROUTE_LOG = '/dsh-ide/log'
const ROUTE_REFS = '/dsh-ide/refs'
const ROUTE_PATCH = '/dsh-ide/patch'
const ROUTE_TEXT = '/dsh-ide/text'
const ROUTE_DIAG = '/dsh-ide/diagnostics'
const ROUTE_THEME = '/dsh-ide/theme'
const ROUTE_SCREENSHOT = '/dsh-ide/screenshot'
const ROUTE_SCREEN_PERMISSION = '/dsh-ide/screen-permission'
const ROUTE_LSP_UPDATE = '/dsh-ide/lsp-update'
const ROUTE_LSP_DETECT = '/dsh-ide/lsp-detect'
const ROUTE_SYMBOLS = '/dsh-ide/symbols'
const ROUTE_PLUGIN_UPDATE = '/dsh-ide/plugin-update'

/**
 * The routes that change the host rather than read from it.
 *
 * Installing a language server is the only operation that writes outside the
 * workspace, so it is the one route a read-only Session refuses. Screenshots and
 * diagnostics touch only the OS temp directory and this plugin's own log, which
 * is not workspace data.
 */
const WRITE_ROUTES = new Set([ROUTE_LSP_UPDATE])

/** Where this file lives: the themes sit next to it, not in the profile. */
const PLUGIN_ROOT = fileURLToPath(new URL('.', import.meta.url))

/** Entries kept in memory; the file keeps everything up to its size cap. */
const IDE_LOG_LIMIT = 200
/** One file's size before it rotates to `.1` and starts over. */
const IDE_LOG_MAX_BYTES = 512 * 1024
/** In-memory ring, newest last; the browser reads it through the route. */
const ideLog = []
let ideLogDropped = 0

/** The DSH home this Host writes under (`DSH_HOME` wins for test instances). */
function dshHomeDir() {
  const configured = typeof process.env.DSH_HOME === 'string' ? process.env.DSH_HOME.trim() : ''
  return configured !== '' ? configured : join(homedir(), '.dsh')
}

/** One JSONL file per profile home, so a report survives a page reload. */
function diagnosticsFile() {
  return join(dshHomeDir(), 'logs', 'dsh-ide-window.log')
}

function appendDiagnosticsLine(line) {
  const file = diagnosticsFile()
  try {
    mkdirSync(join(dshHomeDir(), 'logs'), { recursive: true })
    if (existsSync(file) && statSync(file).size > IDE_LOG_MAX_BYTES) {
      // Windows refuses to rename onto an existing file, so the backup goes first.
      try {
        rmSync(`${file}.1`, { force: true })
      } catch (error) {
        void error
      }
      renameSync(file, `${file}.1`)
    }
    appendFileSync(file, `${line}\n`)
  } catch (error) {
    void error
  }
}

/**
 * Record one diagnostic event.
 *
 * Every route failure and every client report lands here: the ring answers
 * `POST /dsh-ide/diagnostics` and the file survives a restart, which is what
 * makes a Windows report actionable.
 */
export function logEvent(level, scope, message, detail) {
  const entry = {
    t: new Date().toISOString(),
    level: String(level ?? 'info'),
    scope: String(scope ?? 'host'),
    message: String(message ?? '').slice(0, 1000),
  }
  if (detail !== undefined && detail !== null && String(detail) !== '') {
    entry.detail = String(typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 2000)
  }
  ideLog.push(entry)
  if (ideLog.length > IDE_LOG_LIMIT) {
    ideLog.shift()
    ideLogDropped += 1
  }
  appendDiagnosticsLine(JSON.stringify(entry))
  return entry
}

/**
 * The diagnostics route: `read` returns this Host's recent events, `report`
 * accepts what the browser buffered (client errors never reach the file
 * otherwise, because the Host cannot see the page).
 */
export function diagnosticsReport(payload, options = {}) {
  const action = payload?.action === 'report' ? 'report' : 'read'
  if (action === 'report') {
    const entries = Array.isArray(payload?.entries) ? payload.entries.slice(0, 100) : []
    for (const entry of entries) {
      logEvent('client', entry?.scope ?? 'client', entry?.message ?? '', entry?.detail ?? '')
    }
    return { accepted: entries.length, logFile: diagnosticsFile() }
  }
  return {
    platform: options.platform ?? platform.name,
    logFile: diagnosticsFile(),
    entries: ideLog.slice(-100),
    dropped: ideLogDropped,
  }
}

/** Largest number of content matches returned by one grep. */
const MAX_GREP_MATCHES = 200

/**
 * Packaged ripgrep, resolved from this Electron app's own resources.
 *
 * DSH ships rg as an unpacked native binary; only that copy is executable, so
 * the asar path alone is useless. Candidates are tried in order and the first
 * existing one wins, which keeps this working across app updates that move the
 * package version inside the path.
 */
let ripgrepResolved
let ripgrepPath

/**
 * Locate the packaged ripgrep once per Host process.
 *
 * Electron unpacks the binary next to `app.asar`, but the exact shape varies by
 * packaging (with or without the `dsh/` layer) and a Host that does not run
 * inside Electron has no `resourcesPath` at all. The order is: the unpacked
 * tree, the archive tree, the single-file sidecar (a CLI built with `pkg`
 * ships `<exe>-rg`), and finally a `rg` the user installed on PATH.
 */
function resolveRipgrep() {
  if (ripgrepResolved === true) return ripgrepPath
  ripgrepResolved = true
  ripgrepPath = locateRipgrep()
  return ripgrepPath
}

/** 树里找 rg 的上限：DSH 的安装目录层级不深，但要挡住整盘扫描。 */
const RIPGREP_TREE_MAX_DEPTH = 8
const RIPGREP_TREE_MAX_ENTRIES = 20000

/**
 * Find a ripgrep binary anywhere under `root` (bounded).
 *
 * Windows builds disagree on where the packaged binary lands: the Electron
 * installer unpacks it under `resources`, a `pkg`-built CLI keeps `dsh-rg.exe`
 * beside the executable, and an npm-global install keeps it under
 * `%APPDATA%\npm\node_modules\@vscode\ripgrep-win32-*`. When the fixed
 * candidates miss, walking the likely roots finds it anyway.
 */
export function findRipgrepUnder(root, maxDepth = RIPGREP_TREE_MAX_DEPTH) {
  if (typeof root !== 'string' || root === '' || !existsSync(root)) return undefined
  const queue = [{ dir: root, depth: 0 }]
  let visited = 0
  while (queue.length > 0) {
    const current = queue.shift()
    if (current.depth > maxDepth) continue
    let entries
    try {
      entries = readdirSync(current.dir, { withFileTypes: true })
    } catch (error) {
      void error
      continue
    }
    for (const name of ['rg.exe', 'rg']) {
      const candidate = join(current.dir, name)
      try {
        if (existsSync(candidate) && statSync(candidate).isFile()) return candidate
      } catch (error) {
        void error
      }
    }
    for (const entry of entries) {
      if (!entry.isDirectory()) continue
      visited += 1
      if (visited > RIPGREP_TREE_MAX_ENTRIES) return undefined
      queue.push({ dir: join(current.dir, entry.name), depth: current.depth + 1 })
    }
  }
  return undefined
}

/** Where a packaged DSH keeps its node_modules under one install root. */
export function ripgrepBases(root) {
  if (typeof root !== 'string' || root === '') return []
  return [
    `${root}/app.asar.unpacked/dsh/node_modules`,
    `${root}/app.asar.unpacked/node_modules`,
    `${root}/node_modules`,
    `${root}/app.asar/dsh/node_modules`,
    `${root}/app.asar/node_modules`,
  ]
}

function locateRipgrep() {
  // A platform lists the binaries it can execute; macOS keeps the Linux builds
  // as a last resort so a profile that moved still resolves.
  const suffixes = platform.name === 'mac'
    ? [...platform.ripgrepSuffixes, '@vscode/ripgrep-linux-arm64/bin/rg', '@vscode/ripgrep-linux-x64/bin/rg']
    : platform.ripgrepSuffixes
  const resources = process.resourcesPath ?? ''
  const roots = []
  if (resources !== '') roots.push(resources)
  // Windows installs land wherever the user chose: Desktop defaults to a
  // per-user `%LOCALAPPDATA%\Programs\DeepSeek Harness`, an npm-global CLI
  // keeps the packages under `%APPDATA%\npm`, and a machine-wide installer
  // uses `%ProgramFiles%`. All three are checked with the same asar/asar-unpacked
  // layout before any tree walk.
  if (platform.name === 'windows') {
    const appData = process.env.APPDATA ?? ''
    const localAppData = process.env.LOCALAPPDATA ?? ''
    const programFiles = process.env.ProgramFiles ?? process.env.PROGRAMFILES ?? ''
    if (localAppData !== '') roots.push(join(localAppData, 'Programs', 'DeepSeek Harness', 'resources'))
    if (programFiles !== '') roots.push(join(programFiles, 'DeepSeek Harness', 'resources'))
    if (appData !== '') roots.push(join(appData, 'npm'))
  }
  for (const root of roots) {
    for (const base of ripgrepBases(root)) {
      for (const suffix of suffixes) {
        const candidate = `${base}/${suffix}`
        if (existsSync(candidate)) return candidate
      }
    }
  }
  // `pkg`-style single-file runtimes keep the binary beside the executable.
  const executable = parse(process.execPath)
  const sidecar = process.platform === 'win32'
    ? join(executable.dir, `${executable.name}-rg.exe`)
    : `${process.execPath}-rg`
  if (existsSync(sidecar)) return sidecar
  // Still missing? Walk the install directories for `rg.exe`/`rg`; Windows
  // layouts differ (an updater copy, a custom folder), and this is the one
  // branch that does not assume a layout at all.
  if (platform.name === 'windows') {
    const appData = process.env.APPDATA ?? ''
    const localAppData = process.env.LOCALAPPDATA ?? ''
    const walkRoots = [
      resources,
      resources === '' ? dirname(process.execPath) : dirname(resources),
      localAppData === '' ? '' : join(localAppData, 'Programs'),
      appData === '' ? '' : join(appData, 'npm'),
    ].filter((root) => root !== '')
    for (const root of walkRoots) {
      const found = findRipgrepUnder(root)
      if (found !== undefined) {
        logEvent('warn', 'grep', 'ripgrep found by tree search', found)
        return found
      }
    }
  }
  // Last resort: a ripgrep the user installed themselves.
  const names = process.platform === 'win32' ? ['rg.exe', 'rg'] : ['rg']
  for (const dir of String(process.env.PATH ?? process.env.Path ?? '').split(delimiter)) {
    if (dir === '') continue
    for (const name of names) {
      const candidate = join(dir, name)
      if (existsSync(candidate)) return candidate
    }
  }
  return undefined
}

/** One detect request may name at most this many servers. */
const MAX_DETECT_SERVERS = 32

/**
 * Directories a language-server command may live in.
 *
 * PATH is the source of truth; the extras cover the installs that routinely sit
 * outside it — `go install` writes `~/go/bin`, and a user-local npm prefix
 * (`~/.npm-global/bin`) is easy to forget when the shell is not a login shell.
 * Nothing here is executed or scanned recursively: detection must stay cheap.
 */
function executableDirectories() {
  const fromPath = String(process.env.PATH ?? process.env.Path ?? '').split(delimiter)
  const extra = platform.name === 'windows'
    ? []
    : [join(homedir(), 'go', 'bin'), join(homedir(), '.local', 'bin'), join(homedir(), '.npm-global', 'bin'), '/opt/homebrew/bin', '/usr/local/bin']
  return [...new Set([...fromPath, ...extra])].filter((dir) => dir !== '')
}

/**
 * Whether a command exists in `dirs`, without running it.
 *
 * Starting a language server builds an index, so a "检测" button must never
 * launch one: this only stats files. POSIX requires the execute bit (an
 * unrelated `gopls` file must not count); Windows appends `PATHEXT`, because the
 * extension is invisible to `join`.
 *
 * @param name - a bare command name; paths are refused.
 * @param dirs - directories to search, in order.
 * @param osName - `platform.name`, so the Windows rules can be tested anywhere.
 * @param pathExt - `PATHEXT` (Windows only).
 * @returns the first matching path, or `''`.
 */
export function findExecutable(name, dirs, osName = platform.name, pathExt = process.env.PATHEXT ?? '') {
  if (typeof name !== 'string' || name === '' || name === '.' || name === '..') return ''
  // A path would let the caller choose the file; only a name is accepted.
  if (name.includes('/') || name.includes('\\')) return ''
  const extensions = osName === 'windows'
    ? ['', ...(pathExt === '' ? ['.exe', '.cmd', '.bat'] : pathExt.split(';').map((ext) => ext.trim().toLowerCase()).filter((ext) => ext !== ''))]
    : ['']
  for (const dir of Array.isArray(dirs) ? dirs : []) {
    if (typeof dir !== 'string' || dir === '') continue
    for (const extension of extensions) {
      const candidate = join(dir, `${name}${extension}`)
      try {
        if (!existsSync(candidate)) continue
        if (osName !== 'windows') accessSync(candidate, constants.X_OK)
        return candidate
      } catch (error) {
        void error
      }
    }
  }
  return ''
}

/**
 * Answer "do I need to install this?" for a list of language servers.
 *
 * Settings used to show only the states a real query had taught it (connected /
 * unconfigured), so a fresh profile sat on 「未检测」 with no way to ask. This is
 * the answer: the command is on disk or it is not. It deliberately says nothing
 * about whether DSH has wired the server up — that is still learned from a real
 * query, and the client shows both facts separately.
 *
 * @param payload - `{bins: [{id, bin}]}`.
 * @returns `{results: [{id, bin, found, path}]}`, in request order.
 */
export function detectLanguageServers(payload) {
  const list = Array.isArray(payload?.bins) ? payload.bins : []
  if (list.length === 0) throw new RouteError(400, 'invalid-arguments', 'bins is required')
  if (list.length > MAX_DETECT_SERVERS) throw new RouteError(400, 'too-many-servers', `at most ${MAX_DETECT_SERVERS} servers per request`)
  const dirs = executableDirectories()
  const seen = new Set()
  const results = list.map((item) => {
    const id = typeof item?.id === 'string' ? item.id : ''
    const bin = typeof item?.bin === 'string' ? item.bin : ''
    if (id === '' || bin === '') throw new RouteError(400, 'invalid-arguments', 'every item needs id and bin')
    // 只认裸命令名：带路径的写法会让「检测」变成任意文件探测。
    if (bin.includes('/') || bin.includes('\\')) throw new RouteError(400, 'invalid-arguments', 'bin must be a bare command name')
    if (seen.has(id)) throw new RouteError(400, 'duplicate-id', `duplicate server id "${id}"`)
    seen.add(id)
    const path = findExecutable(bin, dirs)
    return { id, bin, found: path !== '', path }
  })
  logEvent('info', 'lsp', 'detected language servers', results.filter((row) => row.found).map((row) => row.id))
  return { results }
}

/**
 * One `--vimgrep` line: `path:line:column:text`.
 *
 * ripgrep on Windows writes CRLF into a pipe, so splitting the stream on `\n`
 * leaves a trailing `\r` on every row. JavaScript's `$` does not match before
 * a `\r`, so keeping it made every single line unparsable: Search Everywhere
 * reported 「没有匹配项」 for any workspace checked out with CRLF line endings
 * while `.txt` files written with LF still matched. Strip every trailing
 * carriage return before matching: one comes from ripgrep's own line ending,
 * and a CRLF checkout can leave a second one from the matched line's own `\r`.
 */
export function parseGrepLine(line, root) {
  const clean = line.replace(/\r+$/u, '')
  const match = /^(.*?):(\d+):(\d+):(.*)$/.exec(clean)
  if (match === null) return undefined
  const [, raw, lineText, , text] = match
  // rg searches `.` from the workspace root, so every hit arrives as `./a/b`
  // (or `.\a\b` on Windows). Normalising here is what keeps every later
  // comparison on POSIX separators, the shape the editor speaks.
  const trimmed = platform.toPosix(raw).replace(/^\.\//u, '')
  return {
    path: relativize(root, trimmed),
    line: Number(lineText),
    text: text.trim().slice(0, 400),
  }
}

/** Read the central directory of a ZIP/JAR and return `name → entry`. */
function readZipIndex(file, wanted) {
  let fd
  try {
    fd = openSync(file, 'r')
    const size = fstatSync(fd).size
    const tailLength = Math.min(size, 66000)
    const tail = Buffer.alloc(tailLength)
    readSync(fd, tail, 0, tailLength, size - tailLength)
    let eocd = -1
    for (let i = tail.length - 22; i >= 0; i -= 1) {
      if (tail.readUInt32LE(i) === 0x06054b50) { eocd = i; break }
    }
    if (eocd < 0) return undefined
    const count = tail.readUInt16LE(eocd + 10)
    const directoryOffset = tail.readUInt32LE(eocd + 16)
    const directoryLength = tail.readUInt32LE(eocd + 12)
    const directory = Buffer.alloc(directoryLength)
    readSync(fd, directory, 0, directoryLength, directoryOffset)
    let at = 0
    for (let i = 0; i < count; i += 1) {
      if (at + 46 > directory.length || directory.readUInt32LE(at) !== 0x02014b50) break
      const method = directory.readUInt16LE(at + 10)
      const compressed = directory.readUInt32LE(at + 20)
      const uncompressed = directory.readUInt32LE(at + 24)
      const nameLength = directory.readUInt16LE(at + 28)
      const extraLength = directory.readUInt16LE(at + 30)
      const commentLength = directory.readUInt16LE(at + 32)
      const localOffset = directory.readUInt32LE(at + 42)
      const name = directory.toString('utf8', at + 46, at + 46 + nameLength)
      if (name === wanted) return { method, compressed, uncompressed, localOffset }
      at += 46 + nameLength + extraLength + commentLength
    }
    return undefined
  } catch (error) {
    void error
    return undefined
  } finally {
    if (fd !== undefined) {
      try { closeSync(fd) } catch (error) { void error }
    }
  }
}

/** Extract one already-indexed ZIP entry. */
function readZipEntry(file, entry) {
  let fd
  try {
    fd = openSync(file, 'r')
    const header = Buffer.alloc(30)
    readSync(fd, header, 0, 30, entry.localOffset)
    const nameLength = header.readUInt16LE(26)
    const extraLength = header.readUInt16LE(28)
    const start = entry.localOffset + 30 + nameLength + extraLength
    const data = Buffer.alloc(entry.compressed)
    readSync(fd, data, 0, entry.compressed, start)
    if (entry.method === 0) return data.toString('utf8')
    return inflateRawSync(data).toString('utf8')
  } catch (error) {
    void error
    return undefined
  } finally {
    if (fd !== undefined) {
      try { closeSync(fd) } catch (error) { void error }
    }
  }
}

/** Where a dependency's sources live when nothing says otherwise. */
const MAVEN_REPOSITORY_DEFAULT = join(homedir(), '.m2', 'repository')

/** `<localRepository>` from Maven's own settings, when the repository moved. */
function mavenSettingsRepository() {
  try {
    // The shipped settings.xml documents `<localRepository>` inside a comment;
    // matching that sample would point every lookup at /path/to/local/repo.
    const xml = readFileSync(join(homedir(), '.m2', 'settings.xml'), 'utf8')
      .replace(/<!--[\s\S]*?-->/g, '')
    const match = /<localRepository>\s*([^<]+?)\s*<\/localRepository>/.exec(xml)
    if (match === null) return ''
    return platform.expandUserPath(match[1].trim())
  } catch (error) {
    void error
    return ''
  }
}

/**
 * The Maven repository to read sources from.
 *
 * A path from the plugin's settings wins, then Maven's own `settings.xml` (a
 * repository that was moved keeps working with no configuration), then the
 * default. Nothing assumes another machine keeps the default layout.
 */
function mavenRepository(configured) {
  const explicit = typeof configured === 'string' ? configured.trim() : ''
  if (explicit !== '') return explicit
  const settings = mavenSettingsRepository()
  if (settings !== '' && existsSync(settings)) return settings
  return MAVEN_REPOSITORY_DEFAULT
}

/** Lookup results, keyed by entry path: jars do not change under a snapshot name. */
const jarLookups = new Map()

/** Every `-sources.jar` under one Maven repository, newest first. */
function listSourcesJars(repository) {
  const jars = []
  const walk = (directory, depth) => {
    if (depth > 6) return
    let entries
    try {
      entries = readdirSync(directory, { withFileTypes: true })
    } catch (error) {
      void error
      return
    }
    for (const entry of entries) {
      const path = platform.toPosix(`${directory}/${entry.name}`)
      if (entry.isDirectory()) {
        walk(path, depth + 1)
        continue
      }
      if (!entry.name.endsWith('-sources.jar')) continue
      try {
        jars.push({ path, mtime: statSync(path).mtimeMs })
      } catch (error) {
        void error
      }
    }
  }
  walk(repository, 0)
  jars.sort((a, b) => b.mtime - a.mtime)
  return jars.map((jar) => jar.path)
}

/** How many `-sources.jar` files one lookup may open when the browser sends none. */
const SOURCE_JAR_BUDGET_DEFAULT = 3000
/** Hard ceiling for the per-request budget (the setting is bounded too). */
const SOURCE_JAR_BUDGET_MAX = 20000

/**
 * The scan budget a jar look-up should use.
 *
 * It is a plugin setting now (`jar 源码扫描上限`, default 3000): a machine with a
 * huge local repository may raise it to reach older dependencies, at the cost
 * of time. Anything unusable falls back to the default instead of failing.
 */
export function jarBudgetOf(payload) {
  const raw = Number(payload?.budget)
  if (!Number.isFinite(raw) || raw <= 0) return SOURCE_JAR_BUDGET_DEFAULT
  return Math.min(Math.round(raw), SOURCE_JAR_BUDGET_MAX)
}

/**
 * Find and read a class source out of the Maven `-sources.jar` files.
 *
 * A dependency jar exposes no files to the workspace Remote, so this route reads
 * the ZIP index itself. Binary-only jars resolve to `{ found: false }`: nothing
 * is decompiled.
 */
function jarSource(payload) {
  const className = typeof payload?.className === 'string' ? payload.className.trim() : ''
  if (!/^[A-Za-z_$][\w$]*(\.[A-Za-z_$][\w$]*)+$/.test(className)) {
    throw new RouteError(400, 'invalid-arguments', 'className must be a fully qualified name')
  }
  const repository = mavenRepository(payload?.mavenRepo)
  if (!existsSync(repository)) {
    return { found: false, repository, scanned: 0, reason: 'missing-repository' }
  }
  const entryPath = `${className.replace(/\./g, '/')}.java`
  // The cache is per repository: two repositories can hold different versions.
  const cacheKey = `${repository}|${entryPath}`
  const cached = jarLookups.get(cacheKey)
  if (cached !== undefined) {
    const hit = readZipIndex(cached.jar, entryPath)
    const text = hit === undefined ? undefined : readZipEntry(cached.jar, hit)
    if (text !== undefined) return { found: true, jar: platform.toPosix(cached.jar), entry: entryPath, text, repository }
    jarLookups.delete(cacheKey)
  }
  const jars = listSourcesJars(repository)
  // 预算来自插件设置（默认 3000）：本机 1932 个 sources jar，扫完全部实测约 150ms。
  // 早先写死 600，真实依赖的源码常排在更后面（`BaseRepository` 在第 700 个），于是
  // 「该 jar 没有源码」把能读的源码挡在外面；调大上限，代价只是慢一点。
  const budget = Math.min(jars.length, jarBudgetOf(payload))
  for (let index = 0; index < budget; index += 1) {
    const file = jars[index]
    const entry = readZipIndex(file, entryPath)
    if (entry === undefined) continue
    const text = readZipEntry(file, entry)
    if (text === undefined) continue
    jarLookups.set(cacheKey, { jar: file })
    return { found: true, jar: platform.toPosix(file), entry: entryPath, text, repository }
  }
  return { found: false, repository, scanned: budget }
}

/** Run one command and collect its output; never throws on a non-zero exit. */
function runCommand(command, args, cwd) {
  return new Promise((resolve) => {
    const child = spawn(command, args, { cwd, stdio: ['ignore', 'pipe', 'pipe'] })
    let stdout = ''
    let stderr = ''
    child.stdout.setEncoding('utf8')
    child.stderr.setEncoding('utf8')
    child.stdout.on('data', (chunk) => { stdout += chunk })
    child.stderr.on('data', (chunk) => { stderr += chunk })
    child.on('error', (error) => {
      logEvent('warn', 'spawn', `${command} could not start`, error?.message ?? 'spawn failed')
      resolve({ code: -1, stdout: '', stderr: 'spawn-failed' })
    })
    child.on('close', (code) => resolve({ code: code ?? -1, stdout, stderr }))
  })
}

/** Largest number of diff hunks reported for one file. */
const MAX_DIFF_HUNKS = 4000

/**
 * Line ranges this file changed relative to `HEAD`.
 *
 * Uses plain `git diff -U0` against HEAD (so staged and unstaged changes are
 * both covered) and turns the hunk headers into line ranges of the *current*
 * file, which is what a change bar needs to paint. A file git does not track is
 * reported as wholly added, the way an editor shows a new file.
 */
/**
 * Parse `git status --porcelain=v1 -z` output into the files it lists.
 *
 * The NUL-separated form is the one to read: the line form quotes every path
 * git considers unsafe — a space, a quote, a non-ASCII byte — and an escaped
 * path is not a path, it is a C string literal. A Chinese file name arrives
 * there as `"docs/\345\271\270..."` (the octal UTF-8 bytes), which the card
 * would print verbatim and no jump could ever open. Nothing is quoted here.
 *
 * The status codes come straight from git so the card can say「M」/「A」/「?」
 * without inventing anything. In this form a rename or a copy is `XY <new> NUL
 * <old>`, so the old path's field carries no status prefix and is skipped: the
 * new path is the file that exists.
 *
 * @param text - NUL-separated porcelain output.
 * @returns `{ path, status }` entries in git's own order.
 */
export function parseStatus(text) {
  const entries = []
  const fields = String(text ?? '').split('\0')
  for (let index = 0; index < fields.length; index += 1) {
    const field = fields[index]
    if (field.length < 4) continue
    const status = field.slice(0, 2).trim() || '?'
    const path = field.slice(3)
    if (path === '') continue
    entries.push({ path, status })
    // R and C both carry a second field (the original path) that has no status.
    if (status.includes('R') || status.includes('C')) index += 1
  }
  return entries
}

/**
 * Parse `git blame --line-porcelain` into one entry per line.
 *
 * A header line (`<sha> <orig> <final> [count]`) opens a block; `author` and
 * `author-time` carry the commit identity, and the block ends at the source
 * line (prefixed with a tab). Only the final line number, the author and the
 * epoch are kept: the editor shows who touched the line, not the hash.
 *
 * @param text - porcelain output.
 * @returns `{ line, author, time }` entries in file order.
 */
export function parseBlame(text) {
  const entries = []
  let current
  for (const raw of String(text ?? '').split('\n')) {
    const header = /^([0-9a-f]{7,64}) \d+ (\d+)(?: \d+)?$/.exec(raw)
    if (header !== null) {
      current = { line: Number(header[2]), author: '', time: 0, sha: header[1] }
      continue
    }
    if (current === undefined) continue
    if (raw.startsWith('author ')) {
      current.author = raw.slice('author '.length).trim()
      continue
    }
    if (raw.startsWith('author-time ')) {
      const value = Number(raw.slice('author-time '.length))
      current.time = Number.isFinite(value) ? value : 0
      continue
    }
    if (raw.startsWith('\t')) {
      // The zero commit marks a line git cannot attribute yet: "Not Committed
      // Yet". It must not be shown as a real author.
      entries.push({
        line: current.line,
        author: current.author,
        time: current.time,
        uncommitted: /^0+$/.test(current.sha),
      })
      current = undefined
    }
  }
  return entries
}

/** Largest number of blame rows returned for one file. */
const MAX_BLAME_LINES = 20000

/** The last commit that touched each line of one workspace file. */
export async function blameWorkspace(payload) {
  const root = typeof payload?.workspaceRoot === 'string' ? payload.workspaceRoot : ''
  const rel = safeRelativePath(payload?.path)
  if (root === '' || rel === '') throw new RouteError(400, 'invalid-arguments', 'workspaceRoot and path are required')
  const result = await runCommand('git', ['blame', '--line-porcelain', '--', rel], root)
  // An untracked file has no history yet: no rows, and no failure to report.
  if (result.code !== 0) return { failed: true, lines: [] }
  return { failed: false, lines: parseBlame(result.stdout).slice(0, MAX_BLAME_LINES) }
}

/** List the files a workspace has not committed yet. */
export async function statusWorkspace(payload) {
  const root = typeof payload?.workspaceRoot === 'string' ? payload.workspaceRoot : ''
  if (root === '') throw new RouteError(400, 'invalid-arguments', 'workspaceRoot is required')
  const result = await runCommand('git', ['status', '--porcelain=v1', '-z', '--untracked-files=normal'], root)
  if (result.code !== 0) return { files: [], failed: true }
  const files = parseStatus(result.stdout)
  return { files: files.slice(0, 200), total: files.length }
}

async function diffWorkspace(payload) {
  const root = typeof payload?.workspaceRoot === 'string' ? payload.workspaceRoot : ''
  const rel = safeRelativePath(payload?.path)
  if (root === '' || rel === '') throw new RouteError(400, 'invalid-arguments', 'workspaceRoot and path are required')
  const tracked = await runCommand('git', ['ls-files', '--error-unmatch', '--', rel], root)
  if (tracked.code !== 0) return { untracked: true, hunks: [] }
  const diff = await runCommand('git', ['diff', 'HEAD', '-U0', '--no-color', '--no-ext-diff', '--', rel], root)
  if (diff.code !== 0) return { untracked: false, hunks: [], failed: true }
  const hunks = []
  for (const line of diff.stdout.split('\n')) {
    const match = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(line)
    if (match === null) continue
    const oldCount = match[2] === undefined ? 1 : Number(match[2])
    const newStart = Number(match[3])
    const newCount = match[4] === undefined ? 1 : Number(match[4])
    if (newCount === 0) {
      // A pure deletion has no lines of its own; it is anchored after the line
      // that preceded it so the bar can mark the boundary.
      hunks.push({ start: Math.max(1, newStart), end: Math.max(1, newStart), kind: 'deleted' })
    } else {
      hunks.push({ start: newStart, end: newStart + newCount - 1, kind: oldCount === 0 ? 'added' : 'modified' })
    }
    if (hunks.length >= MAX_DIFF_HUNKS) break
  }
  return { untracked: false, hunks }
}


/** Largest number of commits one log request returns. */
const MAX_LOG_COMMITS = 100

/** Largest patch text one request returns, in characters. */
const MAX_PATCH_CHARS = 400000

/** Largest file text one copy request returns, in characters. */
const MAX_COPY_CHARS = 512000

/**
 * Validate one workspace-relative path, in the POSIX form routes speak.
 *
 * Windows sends `a\b`, macOS `a/b`; both become `a/b`. An absolute path or one
 * that climbs with `..` is refused instead of resolved.
 */
function safeRelativePath(value) {
  const rel = platform.toPosix(typeof value === 'string' ? value.trim() : '')
  if (rel !== '' && (platform.isAbsolutePath(rel) || rel.split('/').includes('..'))) {
    throw new RouteError(400, 'invalid-scope', 'path must stay inside the workspace')
  }
  return rel
}

/**
 * Validate the workspace root and the relative path a route may touch.
 *
 * `rel` may be empty for routes that speak about the repository itself. The
 * root keeps its platform form (a drive letter on Windows); the relative path
 * is always POSIX.
 */
function scopeOf(payload) {
  const root = typeof payload?.workspaceRoot === 'string' ? payload.workspaceRoot.trim() : ''
  if (root === '' || !platform.isAbsolutePath(root)) {
    throw new RouteError(400, 'invalid-arguments', 'workspaceRoot must be absolute')
  }
  const rel = safeRelativePath(payload?.path)
  return { root: root.replace(/[\\/]+$/, ''), rel }
}

/** Parse `git log --pretty=format:%h%x09%an%x09%ad%x09%s` output. */
export function parseCommitLog(text) {
  const rows = []
  for (const line of String(text ?? '').split('\n')) {
    if (line.trim() === '') continue
    const [sha, author, date, subject] = line.split('\t')
    if (typeof sha !== 'string' || sha === '') continue
    rows.push({ sha, author: author ?? '', date: date ?? '', subject: subject ?? '' })
  }
  return rows
}

/** Parse `git for-each-ref --format=%(refname:short)%09%(objecttype)` output. */
export function parseGitRefs(text) {
  const rows = []
  for (const line of String(text ?? '').split('\n')) {
    if (line.trim() === '') continue
    const [name, type] = line.split('\t')
    if (typeof name !== 'string' || name === '') continue
    rows.push({ name, kind: type === 'tag' ? 'tag' : 'branch' })
  }
  return rows
}

/** Recent commits that touched one file. */
export async function logWorkspace(payload) {
  const { root, rel } = scopeOf(payload)
  if (rel === '') throw new RouteError(400, 'invalid-arguments', 'path is required')
  const asked = Number.isInteger(payload?.limit) ? payload.limit : 30
  const limit = Math.min(MAX_LOG_COMMITS, Math.max(1, asked))
  const log = await runCommand('git', [
    'log', '--date=short', '--pretty=format:%h%x09%an%x09%ad%x09%s', '-n', String(limit), '--', rel,
  ], root)
  if (log.code !== 0) throw new RouteError(500, 'log-failed', log.stderr.trim() || 'git log failed')
  return { rows: parseCommitLog(log.stdout) }
}

/** Branches and tags a file can be compared against. */
export async function refsWorkspace(payload) {
  const { root } = scopeOf(payload)
  const refs = await runCommand('git', [
    'for-each-ref', '--format=%(refname:short)%09%(objecttype)', 'refs/heads', 'refs/tags',
  ], root)
  if (refs.code !== 0) throw new RouteError(500, 'refs-failed', refs.stderr.trim() || 'git for-each-ref failed')
  return { rows: parseGitRefs(refs.stdout) }
}

/**
 * The patch text of one file against a revision.
 *
 * `base` defaults to `HEAD` (working tree against the last commit); `target`
 * compares two revisions instead. A root commit has no parent, so the fallback
 * asks `git show` for that commit's own patch.
 */
export async function patchWorkspace(payload) {
  const { root, rel } = scopeOf(payload)
  if (rel === '') throw new RouteError(400, 'invalid-arguments', 'path is required')
  const base = typeof payload?.base === 'string' && payload.base.trim() !== '' ? payload.base.trim() : 'HEAD'
  const target = typeof payload?.target === 'string' && payload.target.trim() !== '' ? payload.target.trim() : ''
  const tracked = await runCommand('git', ['ls-files', '--error-unmatch', '--', rel], root)
  if (tracked.code !== 0) return { untracked: true, base, target, text: '', truncated: false }
  let diff = await runCommand('git', [
    'diff', '--no-color', '--no-ext-diff', '-U3', base,
    ...(target === '' ? [] : [target]),
    '--', rel,
  ], root)
  if (diff.code !== 0 && target !== '') {
    diff = await runCommand('git', ['show', '--format=', '--no-color', '--patch', target, '--', rel], root)
  }
  if (diff.code !== 0) throw new RouteError(500, 'diff-failed', diff.stderr.trim() || 'git diff failed')
  const text = diff.stdout
  return {
    untracked: false,
    base,
    target,
    text: text.length > MAX_PATCH_CHARS ? text.slice(0, MAX_PATCH_CHARS) : text,
    truncated: text.length > MAX_PATCH_CHARS,
  }
}

/** The text of one workspace file, for the tree's copy action. */
export function fileText(payload) {
  const { root, rel } = scopeOf(payload)
  if (rel === '') throw new RouteError(400, 'invalid-arguments', 'path is required')
  let text
  try {
    text = readFileSync(join(root, rel), 'utf8')
  } catch {
    throw new RouteError(400, 'read-failed', 'cannot read the file')
  }
  return {
    text: text.length > MAX_COPY_CHARS ? text.slice(0, MAX_COPY_CHARS) : text,
    truncated: text.length > MAX_COPY_CHARS,
  }
}

/** Largest number of extensions one content search may be narrowed to. */
const MAX_GREP_EXTENSIONS = 40

/**
 * `--glob` pairs that restrict a content search to the given extensions.
 *
 * The palette's 「代码」 view is the caller: it names source extensions so a
 * field name cannot be crowded out by documentation or generated config. Each
 * entry is accepted only as a bare extension (`java`, `.ts` → `ts`), never as a
 * free-form glob, so a caller can narrow the search but never widen it.
 *
 * @param extensions - extension names, with or without a leading dot.
 * @returns argv pairs, ready to splice into ripgrep's argument list.
 */
export function grepExtensionGlobs(extensions) {
  if (!Array.isArray(extensions)) return []
  const globs = []
  for (const raw of extensions) {
    if (typeof raw !== 'string') continue
    const value = raw.trim().replace(/^\./, '').toLowerCase()
    if (!/^[a-z0-9_+-]{1,16}$/.test(value)) continue
    globs.push('--glob', `*.${value}`)
    if (globs.length >= MAX_GREP_EXTENSIONS * 2) break
  }
  return globs
}

/**
 * Run one content search through the packaged ripgrep.
 *
 * Bounded on three axes: the caller's query, a hard match cap that terminates
 * rg as soon as it is reached, and a byte cap on the collected output.
 */
/**
 * The no-ripgrep fallback: walk the workspace and match line by line in Node.
 *
 * Windows machines that run a Host without the packaged binary reported an empty
 * Search Everywhere with no explanation. A bounded scan is slower than rg but it
 * is still fast on a source tree, and it makes search work everywhere instead of
 * failing silently.
 */
const GREP_FALLBACK_MAX_FILES = 4000
const GREP_FALLBACK_MAX_BYTES = 1024 * 1024
const GREP_SKIP_DIRS = new Set(['.git', 'node_modules', 'target', 'build', 'out', 'dist', '.idea', '.gradle', '.mvn'])

export function grepFallback(payload) {
  const query = typeof payload?.query === 'string' ? payload.query.trim() : ''
  const root = typeof payload?.workspaceRoot === 'string' ? payload.workspaceRoot : ''
  if (query === '' || root === '') return { matches: [], truncated: false }
  let pattern
  try {
    pattern = new RegExp(query, payload?.caseSensitive === true ? '' : 'i')
  } catch (error) {
    // An invalid pattern is the client's problem, not a failed scan.
    void error
    return { matches: [], truncated: false }
  }
  const wanted = Array.isArray(payload?.extensions) && payload.extensions.length > 0
    ? new Set(payload.extensions.map((ext) => String(ext).replace(/^\./u, '').toLowerCase()))
    : null
  const relScope = safeRelativePath(payload?.path)
  const start = relScope === '' ? root : `${root}/${relScope}`
  const matches = []
  const seen = new Set()
  let files = 0
  let truncated = false
  const scanFile = (absolute) => {
    let text
    try {
      if (statSync(absolute).size > GREP_FALLBACK_MAX_BYTES) return
      text = readFileSync(absolute, 'utf8')
    } catch (error) {
      void error
      return
    }
    const relative = relativize(root, platform.toPosix(absolute))
    const lines = text.split('\n')
    for (let index = 0; index < lines.length; index += 1) {
      pattern.lastIndex = 0
      if (!pattern.test(lines[index])) continue
      const key = `${relative}:${index + 1}`
      if (seen.has(key)) continue
      seen.add(key)
      matches.push({ path: relative, line: index + 1, text: lines[index].trim().slice(0, 400) })
      if (matches.length >= MAX_GREP_MATCHES) {
        truncated = true
        return
      }
    }
  }
  const walk = (directory, depth) => {
    if (truncated || files >= GREP_FALLBACK_MAX_FILES || depth > 16) return
    let entries = []
    try {
      entries = readdirSync(directory, { withFileTypes: true })
    } catch (error) {
      void error
      return
    }
    for (const entry of entries) {
      if (truncated) return
      const absolute = `${directory}/${entry.name}`
      if (entry.isDirectory()) {
        if (entry.name.startsWith('.') || GREP_SKIP_DIRS.has(entry.name)) continue
        walk(absolute, depth + 1)
        continue
      }
      if (!entry.isFile()) continue
      const dot = entry.name.lastIndexOf('.')
      const extension = dot < 0 ? '' : entry.name.slice(dot + 1).toLowerCase()
      if (wanted !== null && !wanted.has(extension)) continue
      files += 1
      scanFile(absolute)
      if (files >= GREP_FALLBACK_MAX_FILES) {
        truncated = true
        return
      }
    }
  }
  let isDirectory = true
  try {
    isDirectory = statSync(start).isDirectory()
  } catch (error) {
    void error
    return { matches: [], truncated: false }
  }
  if (isDirectory) walk(start, 0)
  else scanFile(start)
  return { matches, truncated }
}

function grepWorkspace(payload) {
  const binary = resolveRipgrep()
  if (binary === undefined) {
    logEvent('warn', 'grep', 'ripgrep not found; falling back to a Node scan')
    return grepFallback(payload)
  }
  const query = typeof payload?.query === 'string' ? payload.query.trim() : ''
  if (query === '') throw new RouteError(400, 'query-required', 'query is required')
  const root = typeof payload?.workspaceRoot === 'string' ? payload.workspaceRoot : ''
  if (root === '') throw new RouteError(400, 'invalid-arguments', 'workspaceRoot is required')
  // Optional scope: one workspace-relative file or directory. Anything that
  // escapes the workspace is refused rather than resolved.
  const relScope = safeRelativePath(payload?.path)
  const scope = relScope === '' ? '.' : relScope
  const caseFlag = payload?.caseSensitive === true ? '--case-sensitive' : '--smart-case'

  return new Promise((resolve, reject) => {
    const argv = [
      '--vimgrep',
      '--no-heading',
      '--line-number',
      '--with-filename',
      caseFlag,
      '--max-filesize', '1M',
      '--glob', '!**/.git/**',
      '--glob', '!**/node_modules/**',
      '--glob', '!**/target/**',
      ...grepExtensionGlobs(payload?.extensions),
      '--max-count', '20',
      '--', query, scope,
    ]
    const child = spawn(binary, argv, { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] })
    const matches = []
    // `--vimgrep` prints one row per *match*, so two hits on the same line are
    // two rows with the same path and line. The editor shows one row per line.
    const seen = new Set()
    let buffer = ''
    let stderr = ''
    let settled = false
    const finish = (failure, fallback) => {
      if (settled) return
      settled = true
      if (failure !== undefined) reject(failure)
      else resolve(fallback ?? { matches, truncated: matches.length >= MAX_GREP_MATCHES })
    }
    child.stderr.setEncoding('utf8')
    child.stderr.on('data', (chunk) => {
      if (stderr.length < 4096) stderr += chunk
    })
    child.stdout.setEncoding('utf8')
    child.stdout.on('data', (chunk) => {
      buffer += chunk
      let index = buffer.indexOf('\n')
      while (index >= 0) {
        const line = buffer.slice(0, index)
        buffer = buffer.slice(index + 1)
        const parsed = parseGrepLine(line, root)
        if (parsed !== undefined && parsed.path !== '') {
          const key = `${parsed.path}:${parsed.line}`
          if (!seen.has(key)) {
            seen.add(key)
            matches.push(parsed)
          }
        }
        if (matches.length >= MAX_GREP_MATCHES) {
          child.kill('SIGTERM')
          buffer = ''
          finish()
          return
        }
        index = buffer.indexOf('\n')
      }
    })
    // The binary resolved but could not start (permissions, a broken install).
    // An empty result from the fallback beats an error the user cannot act on.
    child.on('error', (error) => {
      if (settled) return
      logEvent('warn', 'grep', `ripgrep failed to start: ${error.message}`, binary)
      finish(undefined, grepFallback(payload))
    })
    // rg exits 1 when nothing matched; that is an empty result, not a failure.
    // Any other code is a real rg error (a Windows build rejecting a pattern or
    // a glob, an unreadable file, a broken install). The Node scan is slower but
    // it keeps Search Everywhere usable instead of turning every query into
    // `grep-failed`.
    child.on('close', (code) => {
      // The match cap sends SIGTERM ourselves, so this handler also runs after
      // a truncated search has already resolved. Scanning then would burn the
      // host event loop (`grepFallback` is synchronous) for results nobody
      // reads, and log a fallback that never happened.
      if (settled) return
      if (code === 0 || code === 1) finish()
      else {
        logEvent('warn', 'grep', `ripgrep exited with ${code}; using the Node scan`, stderr.trim().slice(0, 500))
        finish(undefined, grepFallback(payload))
      }
    })
  })
}

/** Largest JSON request body accepted; `/dsh-ide/kinds` sends a directory of paths. */
const MAX_BODY_BYTES = 64 * 1024
/**
 * Screenshot bodies carry the annotated image itself (a data URL), which is
 * hundreds of kilobytes by design; the default cap is for JSON commands.
 */
const MAX_SCREENSHOT_BODY_BYTES = 8 * 1024 * 1024

/** The four queries the seam exposes; anything else is a caller bug. */
const OPERATIONS = new Set(['goToDefinition', 'findReferences', 'goToImplementation', 'hover'])

/** One failure carrying an HTTP status and a stable code. */
class RouteError extends Error {
  /**
   * @param status - HTTP status.
   * @param code - stable failure code.
   * @param message - what went wrong.
   * @param command - optional shell line the reader can run by hand.
   * @param details - optional structured facts the client localizes by code.
   */
  constructor(status, code, message, command = '', details = undefined) {
    super(message)
    this.status = status
    this.code = code
    this.command = command
    // 结构化细节：客户端按 code 翻成当前语言时要用（例如版本号）。
    this.details = details
  }
}

/**
 * Read one palette stylesheet.
 *
 * A theme is a file, so the browser can point a `<link>` at it and switching
 * costs one request. The name is validated before it reaches the filesystem:
 * anything but the shipped `[a-z0-9-]` ids is refused, which also rules out
 * `../` traversal.
 */
export function themeCss(id) {
  if (typeof id !== 'string' || !/^[a-z0-9][a-z0-9-]{0,40}$/.test(id)) {
    throw new RouteError(400, 'invalid-argument', 'invalid theme id')
  }
  const file = join(PLUGIN_ROOT, 'themes', `${id}.css`)
  try {
    return readFileSync(file, 'utf8')
  } catch {
    throw new RouteError(404, 'not-found', `unknown theme: ${id}`)
  }
}

/**
 * Run a one-shot command and collect its output.
 *
 * Screenshot and clipboard helpers are short-lived OS tools; the same shell
 * rule as the licence verbs applies on Windows (a `.bat`/`.cmd` needs a shell).
 */
function runProcess(command, args, timeoutMs) {
  return new Promise((resolve) => {
    let child
    try {
      child = spawn(command, args, {
        stdio: ['ignore', 'pipe', 'pipe'],
        shell: platform.needsShell(command),
      })
    } catch (error) {
      resolve({ code: -1, output: String(error?.message ?? error) })
      return
    }
    let output = ''
    const timer = setTimeout(() => child.kill('SIGTERM'), timeoutMs)
    const collect = (chunk) => {
      output += String(chunk)
      if (output.length > 20000) output = output.slice(-20000)
    }
    child.stdout.on('data', collect)
    child.stderr.on('data', collect)
    child.on('error', (error) => {
      clearTimeout(timer)
      resolve({ code: -1, output: String(error?.message ?? error) })
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      resolve({ code: code ?? -1, output })
    })
  })
}

/**
 * Whether a failed capture looks like a missing screen-recording grant.
 *
 * `screencapture` says "could not create image from display" when macOS denied
 * the permission; the wording is the only signal available, so it is pinned by
 * a test rather than being an inline regex.
 */
export function screenshotLooksPermissionDenied(output) {
  return /could not create image|not permitt|permission|denied|屏幕录制|隐私/i.test(String(output ?? ''))
}

/**
 * Capture the screen into a temp PNG.
 *
 * `copy` also puts it on the system clipboard, which is what "只截图" hands the
 * user. The data URL is what the panel previews and what gets pasted into the
 * conversation, so the client never needs a file:// URL.
 */
/** The capture is shrunk to a JPEG (the platform sets the long edge). */
const IDE_SCREENSHOT_MAX_BYTES = 1024 * 1024
/**
 * Capture resolution used by the editor.
 *
 * Bigger than the final 1080p export: the user crops a region, and cropping a
 * 1080p capture would leave a blurry result.
 */
/** `null`: keep the capture at the screen's real pixel size. */
const IDE_SCREENSHOT_EDIT_EDGE = null
/** JPEG quality ladder: the first result under the budget wins. */
const IDE_SCREENSHOT_QUALITIES = [80, 70, 60, 50]

/**
 * Shrink a capture to a 1080p-class JPEG under 1 MB.
 *
 * A Retina full-screen capture is several megabytes and no chat needs that. The
 * ladder stops at the first size that fits, so a mostly-flat screen keeps its
 * quality while a text-heavy one steps down. Returns the file that was written,
 * or the PNG when no quality produced a file (the caller still has an image).
 */
async function optimizeScreenshot(pngPath, longEdge) {
  const jpegPath = pngPath.replace(/\.png$/i, '') + '.jpg'
  let best = null
  for (const quality of IDE_SCREENSHOT_QUALITIES) {
    const { command, args } = platform.imageOptimizeCommand(pngPath, jpegPath, quality, longEdge)
    const { code, output } = await runProcess(command, args, 20000)
    let bytes = 0
    try {
      bytes = statSync(jpegPath).size
    } catch {
      bytes = 0
    }
    if (code !== 0 || bytes === 0) {
      logEvent('warn', 'screenshot', `optimise failed at quality ${quality}`, output.trim())
      continue
    }
    best = { path: jpegPath, bytes, quality }
    if (bytes <= IDE_SCREENSHOT_MAX_BYTES) break
  }
  return best
}

export async function captureScreen(payload) {
  // The editor produces the final image in the page; write it out, then copy it.
  if (typeof payload?.copyDataUrl === 'string' && payload.copyDataUrl.startsWith('data:image/')) {
    const comma = payload.copyDataUrl.indexOf(',')
    const binary = Buffer.from(payload.copyDataUrl.slice(comma + 1), 'base64')
    const file = join(tmpdir(), `dsh-ide-shot-${Date.now()}.jpg`)
    writeFileSync(file, binary)
    const clipboard = platform.clipboardImageCommand(file)
    const copied = await runProcess(clipboard.command, clipboard.args, 20000)
    if (copied.code !== 0) {
      logEvent('warn', 'screenshot', 'clipboard copy failed', copied.output)
      throw new RouteError(500, 'clipboard-failed', copied.output.trim() || 'clipboard copy failed')
    }
    return { path: file, copied: true, bytes: binary.length, dataUrl: '' }
  }
  // "只截图" after a capture only needs the existing file on the clipboard.
  if (typeof payload?.copyOf === 'string' && payload.copyOf !== '') {
    const existing = payload.copyOf
    // Only a file this route produced (they all land in the OS temp directory)
    // may be copied; the caller cannot point the clipboard at an arbitrary path.
    if (!insideRoot(tmpdir(), existing)) {
      throw new RouteError(403, 'path-outside-workspace', 'copyOf must be a captured temporary file')
    }
    const clipboard = platform.clipboardImageCommand(existing)
    const copied = await runProcess(clipboard.command, clipboard.args, 20000)
    if (copied.code !== 0) {
      logEvent('warn', 'screenshot', 'clipboard copy failed', copied.output)
      throw new RouteError(500, 'clipboard-failed', copied.output.trim() || 'clipboard copy failed')
    }
    return { path: existing, copied: true, bytes: 0, dataUrl: '' }
  }

  // One capture path for both runtimes: grab the whole screen, then let the
  // editor frame it. The Host runs on the machine that owns the screen, so this
  // works from a browser tab as well as from the desktop window.
  const target = join(tmpdir(), `dsh-ide-shot-${Date.now()}.png`)
  const { command, args } = platform.screenshotCommand(target)
  const attempt = await runProcess(command, args, 20000)
  if (attempt.code !== 0) {
    if (screenshotLooksPermissionDenied(attempt.output)) {
      throw new RouteError(403, 'no-screen-permission', attempt.output.trim() || 'screen recording is not permitted')
    }
    throw new RouteError(500, 'capture-failed', attempt.output.trim() || `screenshot exited ${attempt.code}`)
  }

  if (payload?.copy === true) {
    const clipboard = platform.clipboardImageCommand(target)
    const copied = await runProcess(clipboard.command, clipboard.args, 20000)
    if (copied.code !== 0) {
      logEvent('warn', 'screenshot', 'clipboard copy failed', copied.output)
    }
  }
  // A raw screen is far too big for a chat attachment: shrink it before it is
  // ever shown or pasted, and keep only the small file on disk.
  // Native device pixels: the editor displays 1:1 and the crop keeps its detail.
  const optimized = await optimizeScreenshot(target, null)
  try {
    rmSync(target, { force: true })
  } catch {
    /* the OS will clean the temp dir anyway */
  }
  if (optimized === null) {
    throw new RouteError(500, 'capture-failed', 'the capture could not be optimised')
  }
  const mime = /\.jpe?g$/i.test(optimized.path) ? 'image/jpeg' : 'image/png'
  const dataUrl = `data:${mime};base64,${readFileSync(optimized.path).toString('base64')}`
  logEvent('info', 'screenshot', 'captured', { bytes: optimized.bytes, quality: optimized.quality, path: optimized.path })
  // Two facts the editor needs: the file to keep for "只截图", and the picture.
  return { path: optimized.path, bytes: optimized.bytes, quality: optimized.quality, dataUrl }
}

/**
 * Open the OS place where screen recording is granted.
 *
 * Only macOS gates capture behind a permission; on Windows the answer says so
 * instead of opening a settings window that does not exist.
 */
export async function openScreenPermission() {
  if (platform.name !== 'mac') {
    return { opened: false, hint: platform.name === 'windows' ? 'windows-no-permission' : 'unsupported' }
  }
  const url = 'x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture'
  const opened = platform.openUrlCommand(url)
  const { code } = await runProcess(opened.command, opened.args, 10000)
  return { opened: code === 0, hint: 'macos-screen-recording' }
}

/**
 * Serve one palette as CSS; the ETag keeps a reopened panel from refetching.
 *
 * It answers GET (the browser fetches it with `<link>`), so it carries the
 * owner check itself: a palette is not secret, but serving it to an
 * unauthenticated caller would still hand out a route that needs no Session.
 */
function createThemeHandler(ctx) {
  return async (request, response) => {
    let id = ''
    try {
      const denied = accessRefusal(ctx, request)
      if (denied !== undefined) {
        refuse(response, denied, ROUTE_THEME)
        return
      }
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        writeJson(response, 405, { ok: false, error: { code: 'method-error', message: 'method not allowed' } })
        return
      }
      id = new URL(request.url ?? '/', 'http://dsh-ide.internal').searchParams.get('id') ?? ''
      const body = themeCss(id)
      response.statusCode = 200
      response.setHeader('content-type', 'text/css; charset=utf-8')
      response.setHeader('cache-control', 'no-cache')
      response.setHeader('etag', `"${Buffer.byteLength(body)}-${id}"`)
      if (request.method === 'HEAD') {
        response.end()
        return
      }
      response.end(body)
    } catch (error) {
      const status = error instanceof RouteError ? error.status : 500
      const code = error instanceof RouteError ? error.code : 'internal'
      logEvent(status >= 500 ? 'error' : 'warn', 'route', `${ROUTE_THEME} → ${status} ${code}`, error?.message ?? String(error))
      writeJson(response, status, { ok: false, error: { code, message: error?.message ?? String(error), command: error instanceof RouteError ? error.command : '', ...(error instanceof RouteError && error.details !== undefined ? { details: error.details } : {}) } })
    }
  }
}

/** Write one JSON response. */
function writeJson(response, status, payload) {
  const body = JSON.stringify(payload)
  response.statusCode = status
  response.setHeader('content-type', 'application/json; charset=utf-8')
  response.setHeader('cache-control', 'no-store')
  response.end(body)
}

/** Read and parse the request body under a byte cap. */
async function readJsonBody(request, limit = MAX_BODY_BYTES) {
  const chunks = []
  let size = 0
  for await (const chunk of request) {
    size += chunk.length
    if (size > limit) throw new RouteError(413, 'body-too-large', 'request body is too large')
    chunks.push(chunk)
  }
  if (size === 0) return {}
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch (error) {
    void error
    throw new RouteError(400, 'invalid-json', 'request body is not valid JSON')
  }
}

/** `file:` URI to a platform path, tolerating a non-file URI. */
function uriToPath(uri) {
  try {
    return fileURLToPath(uri)
  } catch (error) {
    void error
    return undefined
  }
}

/**
 * Make an absolute path relative to the workspace root.
 *
 * Both sides are normalized to POSIX before comparing: on Windows the request's
 * root arrives native (`C:\\ws`) while a language server answers with a native
 * path too, yet this used to split on `/` only — so the prefix never matched,
 * every LSP location came back absolute, and the popup lost its line snippets
 * (the client cannot re-read a doubled path). Comparison is case-insensitive on
 * Windows because a drive or directory may differ in case between the root and
 * the URI.
 */
export function relativize(root, path, platformImpl = platform) {
  if (root === undefined || path === undefined) return path
  const base = platformImpl.toPosix(String(root)).replace(/\/+$/, '')
  const target = platformImpl.toPosix(String(path))
  if (base === '' || target === '') return path
  const windows = platformImpl.name === 'windows'
  const lowerBase = windows ? base.toLowerCase() : base
  const lowerTarget = windows ? target.toLowerCase() : target
  if (lowerTarget === lowerBase) return ''
  if (lowerTarget.startsWith(`${lowerBase}/`)) return target.slice(base.length + 1)
  // A relative hit (`rg` prints them) must still come back with POSIX
  // separators: on Windows `path` still carries backslashes.
  return platformImpl.isAbsolutePath(target) ? path : target
}

/** The language server this plugin installs; the update route never touches another package. */
const LSP_PACKAGE = 'dsh-lsp-java'
/** npm may take a while on a cold registry; the route waits this long, no more. */
const LSP_UPDATE_TIMEOUT_MS = 180000
/** One update at a time: a second click joins the first instead of racing it. */
let lspUpdateInFlight = null

/**
 * Compare two plain versions (`0.0.1` < `0.0.2`).
 *
 * Only the shape npm gives this package is supported: dotted numbers, with an
 * optional `-tag` suffix compared as text. Returns <0, 0 or >0 like a sort
 * comparator.
 */
export function compareLspVersions(left, right) {
  const parse = (value) => String(value ?? '').split(/[.+-]/).map((part) => (/^\d+$/.test(part) ? Number(part) : part))
  const a = parse(left)
  const b = parse(right)
  const length = Math.max(a.length, b.length)
  for (let index = 0; index < length; index += 1) {
    const x = a[index] ?? 0
    const y = b[index] ?? 0
    if (x === y) continue
    if (typeof x === 'number' && typeof y === 'number') return x < y ? -1 : 1
    return String(x) < String(y) ? -1 : 1
  }
  return 0
}

/** The version a package directory holds, or '' when it is not installed. */
function packageVersionAt(dir) {
  try {
    const parsed = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))
    return typeof parsed?.version === 'string' ? parsed.version : ''
  } catch (error) {
    void error
    return ''
  }
}

/** Where the server is installed: the guide's per-user prefix, then a global npm install. */
async function lspInstall() {
  const home = homedir()
  for (const root of [join(home, '.local', 'lib', 'dsh-lsp'), join(home, '.npm-global')]) {
    const dir = join(root, 'node_modules', LSP_PACKAGE)
    const version = packageVersionAt(dir)
    if (version !== '') return { root, mode: 'prefix', dir, version }
  }
  const global = await runNpmCommand(platform.packageManagerCommand, ['root', '-g'], 8000)
  const globalRoot = global.output.split('\n').map((line) => line.trim()).find((line) => line.endsWith('node_modules')) ?? ''
  if (globalRoot !== '') {
    const dir = join(globalRoot, LSP_PACKAGE)
    const version = packageVersionAt(dir)
    if (version !== '') return { root: globalRoot, mode: 'global', dir, version }
  }
  return null
}

/** The `latest` version on the registry, or '' when the network says nothing. */
async function lspLatestVersion() {
  try {
    const response = await fetch(`https://registry.npmjs.org/${LSP_PACKAGE}/latest`, {
      signal: AbortSignal.timeout(8000),
      headers: { accept: 'application/json' },
    })
    if (!response.ok) return ''
    const body = await response.json()
    return typeof body?.version === 'string' ? body.version : ''
  } catch (error) {
    void error
    return ''
  }
}

/** Run an npm command, collecting its output; bounded by `timeoutMs` (shell on Windows). */
/** 把一条命令拼成可以直接粘到 shell 里的样子（含空格的参数加引号）。 */
export function shellCommandLine(command, args) {
  const quote = (value) => (/[\s"']/.test(value) ? `"${String(value).replace(/"/g, '\\"')}"` : String(value))
  return [command, ...args].map(quote).join(' ')
}

function runNpmCommand(command, argv, timeoutMs) {
  return new Promise((resolve) => {
    let child
    try {
      child = spawn(command, argv, {
        stdio: ['ignore', 'pipe', 'pipe'],
        shell: platform.needsShell(command),
      })
    } catch (error) {
      resolve({ code: -1, output: String(error?.message ?? error) })
      return
    }
    let output = ''
    const timer = setTimeout(() => child.kill('SIGTERM'), timeoutMs)
    const collect = (chunk) => {
      output += String(chunk)
      if (output.length > 20000) output = output.slice(-20000)
    }
    child.stdout.on('data', collect)
    child.stderr.on('data', collect)
    child.on('error', (error) => {
      clearTimeout(timer)
      resolve({ code: -1, output: String(error?.message ?? error) })
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      resolve({ code: typeof code === 'number' ? code : -1, output })
    })
  })
}

/** Current installed/latest versions, for the settings row. */
async function lspUpdateStatus() {
  const install = await lspInstall()
  const latest = await lspLatestVersion()
  return {
    package: LSP_PACKAGE,
    installed: install?.version ?? '',
    latest,
    path: install?.dir ?? '',
    root: install?.root ?? '',
    mode: install?.mode ?? '',
    updateAvailable: install !== null && latest !== '' && compareLspVersions(install.version, latest) < 0,
  }
}

/** Install `@latest` into the place the server already lives. */
async function lspUpdate() {
  if (lspUpdateInFlight !== null) return lspUpdateInFlight
  lspUpdateInFlight = (async () => {
    const install = await lspInstall()
    if (install === null) {
      throw new RouteError(404, 'lsp-not-installed', `no installed ${LSP_PACKAGE} found (~/.local/lib/dsh-lsp or the global npm directory)`, '', { package: LSP_PACKAGE })
    }
    const cache = join(tmpdir(), 'dsh-ide-npm-cache')
    // 用解析出来的具体版本，不用 `@latest`：标签在安装那一刻可能还是旧的，
    // 而且装了没生效时也能通过对版本号看出来。
    const latest = await lspLatestVersion()
    const spec = latest === '' ? `${LSP_PACKAGE}@latest` : `${LSP_PACKAGE}@${latest}`
    const args = install.mode === 'global'
      ? ['install', '-g', spec, '--cache', cache, '--no-audit', '--no-fund']
      : ['install', spec, '--prefix', install.root, '--cache', cache, '--no-audit', '--no-fund']
    const command = shellCommandLine(platform.packageManagerCommand, args)
    const result = await runNpmCommand(platform.packageManagerCommand, args, LSP_UPDATE_TIMEOUT_MS)
    if (result.code !== 0) {
      const detail = String(result.output).trim().slice(-600) || `npm exited ${result.code}`
      throw new RouteError(502, 'lsp-update-failed', detail, command)
    }
    const to = packageVersionAt(install.dir) || install.version
    if (latest !== '' && compareLspVersions(to, latest) < 0) {
      // npm 退出 0 但目录还是旧的（缓存/锁文件打架）：说清楚，不要报成功。
      const detail = String(result.output).trim().slice(-600)
      throw new RouteError(502, 'lsp-update-stale', `still ${to} after the install (expected ${latest})${detail === '' ? '' : `: ${detail}`}`, command, { to, latest })
    }
    logEvent('info', 'lsp', `updated ${LSP_PACKAGE} ${install.version} → ${to}`, install.root)
    return { from: install.version, to, root: install.root, mode: install.mode }
  })()
  try {
    return await lspUpdateInFlight
  } finally {
    lspUpdateInFlight = null
  }
}

/** `status` reports versions; `update` installs `@latest` where the server already lives. */
export async function lspUpdateCommand(payload) {
  return payload?.action === 'update' ? lspUpdate() : lspUpdateStatus()
}

/** The plugin updates itself through its own profile, not through npm directly. */
const PLUGIN_PACKAGE_NAME = 'dsh-ide-window'
const PLUGIN_UPDATE_TIMEOUT_MS = 180000
/** One self-update at a time; a second click joins the first instead of racing it. */
let pluginUpdateInFlight = null

/** The version of the code that is running: the package this file belongs to. */
function pluginOwnVersion() {
  try {
    const parsed = JSON.parse(readFileSync(join(PLUGIN_ROOT, 'package.json'), 'utf8'))
    return typeof parsed?.version === 'string' ? parsed.version : ''
  } catch (error) {
    void error
    return ''
  }
}

/** The plugin's own `latest` on the registry, or '' when the network says nothing. */
async function pluginLatestVersion() {
  try {
    const response = await fetch(`https://registry.npmjs.org/${PLUGIN_PACKAGE_NAME}/latest`, {
      signal: AbortSignal.timeout(8000),
      headers: { accept: 'application/json' },
    })
    if (!response.ok) return ''
    const body = await response.json()
    return typeof body?.version === 'string' ? body.version : ''
  } catch (error) {
    void error
    return ''
  }
}

/** 当前版本 + 最新版本：设置页右上角据此显示「有新版本 / 已是最新」。 */
export async function pluginUpdateStatus() {
  const current = pluginOwnVersion()
  const latest = await pluginLatestVersion()
  return {
    package: PLUGIN_PACKAGE_NAME,
    current,
    latest,
    updateAvailable: current !== '' && latest !== '' && compareLspVersions(latest, current) > 0,
  }
}

/**
 * 更新到最新版：先取 latest，和当前版本比较——一样就直接说「已是最新」，不再安装；
 * 不一样才交给 profile 的插件管理器（它负责 pnpm 安装、写入 profile 并热应用）。
 *
 * 不能用 npm 直接装：插件装在 profile 的 pnpm 工作区里，npm 写出来的目录
 * DSH 的加载器不认；插件管理器才同时处理链接安装、版本豁免和热更新。
 */
async function pluginUpdate(ctx) {
  if (pluginUpdateInFlight !== null) return pluginUpdateInFlight
  pluginUpdateInFlight = (async () => {
    const current = pluginOwnVersion()
    const latest = await pluginLatestVersion()
    if (latest === '') {
      throw new RouteError(502, 'plugin-update-no-registry', `could not read ${PLUGIN_PACKAGE_NAME}@latest from the registry`, '')
    }
    if (current !== '' && compareLspVersions(latest, current) <= 0) {
      return { upToDate: true, from: current, to: current, latest }
    }
    const manager = typeof ctx?.get === 'function' ? ctx.get('pluginManager') : undefined
    if (manager === undefined || typeof manager.updateBundle !== 'function') {
      throw new RouteError(503, 'plugin-update-unavailable', 'this profile has no plugin manager to install through', '')
    }
    let entry
    try {
      const bundles = typeof manager.listBundles === 'function' ? await manager.listBundles() : []
      entry = Array.isArray(bundles) ? bundles.find((item) => item?.name === PLUGIN_PACKAGE_NAME) : undefined
    } catch (error) {
      entry = undefined
    }
    if (entry === undefined) {
      // `link:` 开发安装（比如本地仓库）不归 profile 管，装不出新版本。
      throw new RouteError(409, 'plugin-update-not-managed', `${PLUGIN_PACKAGE_NAME} is not a managed bundle in this profile (linked installs update from source)`, '')
    }
    let outcome
    try {
      outcome = await manager.updateBundle(PLUGIN_PACKAGE_NAME, latest)
    } catch (error) {
      throw new RouteError(502, 'plugin-update-failed', String(error?.message ?? error), '')
    }
    if (outcome?.result?.changed !== true) {
      const diagnostic = outcome?.result?.error?.diagnostic ?? outcome?.result?.error?.code ?? 'the plugin manager did not change the installation'
      throw new RouteError(502, 'plugin-update-refused', String(diagnostic), '', { from: outcome?.from ?? current, to: outcome?.to ?? latest })
    }
    logEvent('info', 'plugin', `updated ${PLUGIN_PACKAGE_NAME} ${outcome.from} → ${outcome.to}`, '')
    return { upToDate: false, from: outcome.from, to: outcome.to, latest }
  })()
  try {
    return await pluginUpdateInFlight
  } finally {
    pluginUpdateInFlight = null
  }
}

/** `status` 读版本；`update` 比较后交给插件管理器安装。 */
export async function pluginUpdateCommand(ctx, payload) {
  return payload?.action === 'update' ? pluginUpdate(ctx) : pluginUpdateStatus()
}

/** Run one query against the seam and normalize the result for the browser. */
async function query(ctx, payload) {
  const lsp = ctx.get('lsp')
  if (lsp === undefined) {
    throw new RouteError(503, 'lsp-unavailable', 'the LSP seam is not mounted in this profile')
  }
  const operation = typeof payload?.operation === 'string' ? payload.operation : ''
  if (!OPERATIONS.has(operation)) throw new RouteError(400, 'invalid-operation', `unknown LSP operation "${operation}"`)
  const filePath = typeof payload?.filePath === 'string' ? payload.filePath : ''
  const workspaceRoot = typeof payload?.workspaceRoot === 'string' ? payload.workspaceRoot : ''
  if (filePath === '' || workspaceRoot === '') {
    throw new RouteError(400, 'invalid-arguments', 'filePath and workspaceRoot are required')
  }
  // The editor names a file inside the tree; an absolute path must stay inside
  // the Session's workspace, which the route guard has already pinned.
  if (platform.isAbsolutePath(filePath) && !insideRoot(workspaceRoot, filePath)) {
    throw new RouteError(403, 'path-outside-workspace', 'filePath must stay inside the workspace')
  }
  const line = Number(payload?.position?.line)
  const character = Number(payload?.position?.character)
  const position = {
    line: Number.isFinite(line) && line >= 0 ? Math.floor(line) : 0,
    character: Number.isFinite(character) && character >= 0 ? Math.floor(character) : 0,
  }
  let result
  try {
    // The provider runs on this machine, so it gets the platform's own path
    // form; the browser gets POSIX paths back.
    result = await lsp.query({ operation, filePath: platform.toNative(filePath), position, workspaceRoot })
  } catch (error) {
    // The seam reports its own stable codes; hand them to the browser verbatim.
    const code = typeof error?.code === 'string' ? error.code : 'lsp-failed'
    throw new RouteError(200, code, error?.message ?? String(error))
  }
  if (result?.kind === 'hover') return { kind: 'hover', hover: result.hover ?? null }
  // The caller's root is the shape the browser's tree speaks, so strip that
  // first. The provider's canonical root is only the fallback: a language server
  // may answer with a project directory inside the workspace, and stripping that
  // would drop a path segment the tree cannot resolve.
  const resolvedRoot = uriToPath(result?.resolvedWorkspaceUri ?? '')
  const relative = (absolute) => {
    const byRequest = relativize(workspaceRoot, absolute)
    if (typeof byRequest === 'string' && byRequest !== absolute) return byRequest
    return relativize(resolvedRoot, absolute)
  }
  const locations = (result?.locations ?? []).map((location) => ({
    path: platform.toPosix(relative(uriToPath(location.uri))),
    uri: location.uri,
    line: location.range.start.line + 1,
    character: location.range.start.character,
  })).filter((location) => typeof location.path === 'string' && location.path !== '')
  return { kind: 'locations', locations }
}

/** Largest number of Java files one kind request may cover. */
const MAX_KIND_PATHS = 300

/** How much of a Java file is enough to see its declaration. */
const KIND_HEAD_BYTES = 8192

/**
 * The declaration kind of a Java source head.
 *
 * Comments are stripped first, so a javadoc sentence ("this class does…") can
 * never answer for the file; `@interface` wins over `interface` because both
 * start at the same place and the earliest match is kept.
 *
 * @param text - the first few KB of a `.java` file.
 * @returns `'class' | 'interface' | 'enum' | 'record' | 'annotation' | ''`.
 */
/**
 * Blank out string, char and text-block literals.
 *
 * A URL or a label can hold a declaration word — `@RequestMapping(".../record")`
 * sits above the class it belongs to — and matching it made the tree label a
 * class as a record.
 */
function stripJavaLiterals(text) {
  const source = String(text ?? '')
  let out = ''
  let index = 0
  while (index < source.length) {
    const char = source[index]
    if (char === '"' && source.startsWith('\"\"\"', index)) {
      const end = source.indexOf('\"\"\"', index + 3)
      const stop = end < 0 ? source.length : end + 3
      out += ' '.repeat(stop - index)
      index = stop
      continue
    }
    if (char === '"' || char === "'") {
      let cursor = index + 1
      while (cursor < source.length) {
        if (source[cursor] === '\\') {
          cursor += 2
          continue
        }
        if (source[cursor] === char) {
          cursor += 1
          break
        }
        cursor += 1
      }
      out += ' '.repeat(cursor - index)
      index = cursor
      continue
    }
    out += char
    index += 1
  }
  return out
}

export function parseJavaKind(text) {
  const source = stripJavaLiterals(text)
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/\/\/[^\n]*/g, ' ')
  const shapes = [
    ['annotation', /@\s*interface\b/],
    // `.class` is a class literal, not a declaration.
    ['class', /(?<!\.)\bclass\b/],
    ['interface', /\binterface\b/],
    ['enum', /\benum\b/],
    ['record', /\brecord\b/],
  ]
  let kind = ''
  let at = Number.POSITIVE_INFINITY
  for (const [candidate, shape] of shapes) {
    const match = shape.exec(source)
    if (match !== null && match.index < at) {
      at = match.index
      kind = candidate
    }
  }
  return kind
}

/** Read one file's head; a missing or unreadable file simply has no kind. */
async function readJavaKind(filePath) {
  let handle
  try {
    handle = await openFile(filePath, 'r')
    const buffer = Buffer.alloc(KIND_HEAD_BYTES)
    const { bytesRead } = await handle.read(buffer, 0, KIND_HEAD_BYTES, 0)
    return parseJavaKind(buffer.toString('utf8', 0, bytesRead))
  } catch (error) {
    return ''
  } finally {
    if (handle !== undefined) await handle.close()
  }
}

/** One installed language server's directory, without asking npm (prefixes only). */
function lspPackageDirectory(packageName = LSP_PACKAGE) {
  const home = homedir()
  for (const root of [join(home, '.local', 'lib', 'dsh-lsp'), join(home, '.npm-global')]) {
    const dir = join(root, 'node_modules', packageName)
    if (packageVersionAt(dir) !== '') return dir
  }
  return ''
}

/** `npm root -g`, asked once; the PHP guide installs globally, not into our prefix. */
let globalNpmRootPromise
function globalNpmRoot() {
  if (globalNpmRootPromise === undefined) {
    globalNpmRootPromise = runNpmCommand(platform.packageManagerCommand, ['root', '-g'], 8000)
      .then((result) => result.output.split('\n').map((line) => line.trim()).find((line) => line.endsWith('node_modules')) ?? '')
      .catch(() => '')
  }
  return globalNpmRootPromise
}

/** The installed directory of one server, checking our prefix first, then the global root. */
async function packageDirectoryOf(packageName) {
  const local = lspPackageDirectory(packageName)
  if (local !== '') return local
  const root = await globalNpmRoot()
  if (root === '') return ''
  const candidate = join(root, packageName)
  return packageVersionAt(candidate) === '' ? '' : candidate
}

/**
 * Which language server parses a file into a document outline.
 *
 * Each server ships the same `src/symbols.mjs` contract, so the host only picks
 * a package by extension; a language without one keeps `unsupported` and the
 * Client falls back to its text scan.
 */
const SYMBOL_PACKAGES = new Map([
  ['.java', 'dsh-lsp-java'],
  ['.php', 'dsh-lsp-php'],
])

/** `file` → the server package that can outline it, or ''. */
function symbolPackageOf(file) {
  const dot = String(file ?? '').lastIndexOf('.')
  return dot < 0 ? '' : SYMBOL_PACKAGES.get(String(file).slice(dot).toLowerCase()) ?? ''
}

/**
 * 已安装的 `dsh-lsp-java` 的目录符号模块，加载一次。
 *
 * 0.0.3 之前的版本没有 `src/symbols.mjs`：旧安装一律返回 `null`，调用方退回
 * 正则判定（功能不消失，只是不够精确）。
 */
const symbolsModulePromises = new Map()
function symbolsModule(packageName) {
  let pending = symbolsModulePromises.get(packageName)
  if (pending === undefined) {
    pending = (async () => {
      const dir = await packageDirectoryOf(packageName)
      const file = dir === '' ? '' : join(dir, 'src', 'symbols.mjs')
      if (file === '' || !existsSync(file)) return null
      try {
        return await import(pathToFileURL(file).href)
      } catch (error) {
        logEvent('warn', 'symbols', 'cannot load the symbols module', { file, message: String(error?.message ?? error) })
        return null
      }
    })()
    symbolsModulePromises.set(packageName, pending)
  }
  return pending
}

/** 文件大纲缓存：按「路径 + mtime + 大小」记，避免每次弹层都重解析。 */
const SYMBOLS_CACHE_LIMIT = 60
const symbolsCache = new Map()

/**
 * One Java file's flat outline, parsed by the installed language server.
 *
 * The client groups call sites as module → package → class → method, but the
 * references answer only carries positions: which method encloses a line is a
 * question the language server can answer from its syntax tree. Doing it there
 * (instead of with a regex over the text) is exact — nested generics and
 * wrapped signatures stop being edge cases (user report).
 *
 * @returns `{ ok: true, symbols }` or `{ ok: false, reason }`; the client falls
 *   back to its own text scan when the module is missing (server < 0.0.3).
 */
export async function symbolsWorkspace(payload) {
  const root = typeof payload?.workspaceRoot === 'string' ? payload.workspaceRoot : ''
  if (root === '') throw new RouteError(400, 'invalid-arguments', 'workspaceRoot is required')
  let rel
  try {
    rel = safeRelativePath(typeof payload?.file === 'string' ? payload.file : '')
  } catch (error) {
    throw new RouteError(400, 'symbols-bad-file', 'file must stay inside the workspace', String(error?.message ?? error))
  }
  const packageName = symbolPackageOf(rel)
  if (rel === '' || packageName === '') return { ok: false, reason: 'unsupported' }
  const module = await symbolsModule(packageName)
  if (module === null) return { ok: false, reason: 'unavailable' }
  const absolute = join(root, platform.toNative(rel))
  let info
  try {
    info = await stat(absolute)
  } catch (error) {
    return { ok: false, reason: 'missing' }
  }
  if (!info.isFile()) return { ok: false, reason: 'missing' }
  if (info.size > 4_000_000) return { ok: false, reason: 'too-large' }
  const key = `${absolute}|${info.mtimeMs}|${info.size}`
  const cached = symbolsCache.get(key)
  if (cached !== undefined) return { ok: true, symbols: cached }
  try {
    const text = await readFile(absolute, 'utf8')
    await module.prepareSymbols()
    const symbols = module.flatSymbolsOfSource(text)
    symbolsCache.set(key, symbols)
    while (symbolsCache.size > SYMBOLS_CACHE_LIMIT) {
      const oldest = symbolsCache.keys().next()
      if (oldest.done === true) break
      symbolsCache.delete(oldest.value)
    }
    return { ok: true, symbols }
  } catch (error) {
    logEvent('warn', 'symbols', 'cannot parse file', { file: rel, message: String(error?.message ?? error) })
    return { ok: false, reason: 'parse-failed' }
  }
}

/**
 * Declaration kinds for the Java files the tree is about to paint.
 *
 * One request per directory expansion: the client asks for the entries it has
 * loaded but not identified yet, and the answer is a `path → kind` map so the
 * letters can appear without another round trip.
 */
export async function kindsWorkspace(payload) {
  const root = typeof payload?.workspaceRoot === 'string' ? payload.workspaceRoot : ''
  if (root === '') throw new RouteError(400, 'invalid-arguments', 'workspaceRoot is required')
  const wanted = []
  for (const value of Array.isArray(payload?.paths) ? payload.paths : []) {
    if (typeof value !== 'string' || !value.endsWith('.java')) continue
    let rel
    try {
      rel = safeRelativePath(value)
    } catch (error) {
      continue
    }
    if (rel === '') continue
    wanted.push(rel)
  }
  const unique = [...new Set(wanted)].slice(0, MAX_KIND_PATHS)
  if (unique.length === 0) return { kinds: {} }
  const kinds = {}
  const queue = [...unique]
  const workerCount = Math.min(8, queue.length)
  await Promise.all(Array.from({ length: workerCount }, async () => {
    for (let rel = queue.shift(); rel !== undefined; rel = queue.shift()) {
      kinds[rel] = await readJavaKind(join(root, rel))
    }
  }))
  return { kinds }
}

/**
 * Whether the LSP seam is mounted in this profile.
 *
 * The setup guide keys off this: a profile without `@deepseek-ai/dsh-lsp` can
 * still browse files, but nothing can navigate.
 */
export function doctorReport(ctx) {
  // The detected repository is what the reader needs to confirm in settings, so
  // report whether that path is actually there instead of only its name.
  const mavenRepo = mavenRepository('')
  let mavenRepoExists = false
  try {
    mavenRepoExists = existsSync(mavenRepo)
  } catch (error) {
    void error
  }
  // Search is the one feature that depends on an external binary; reporting the
  // path it resolved to is how a "搜不到东西" report becomes a one-line answer.
  const ripgrep = resolveRipgrep() ?? ''
  try {
    return { lsp: ctx.get('lsp') !== undefined, mavenRepo, mavenRepoExists, ripgrep }
  } catch (error) {
    return { lsp: false, mavenRepo, mavenRepoExists, ripgrep }
  }
}

/**
 * Whether two spellings name the same workspace root.
 *
 * The browser speaks POSIX; Windows paths are case-insensitive and may arrive
 * with a trailing separator (or a different case), so both sides are normalized
 * before comparing.
 */
export function sameWorkspaceRoot(left, right) {
  const normalize = (value) => {
    if (typeof value !== 'string') return ''
    const converted = platform.toPosix(value.trim())
    return converted === '' ? '' : posix.normalize(converted).replace(/\/+$/, '')
  }
  const a = normalize(left)
  const b = normalize(right)
  if (a === '' || b === '') return false
  return platform.name === 'windows' ? a.toLowerCase() === b.toLowerCase() : a === b
}

/**
 * Whether `target` sits inside `root` (both absolute, same spelling world).
 *
 * Used for the two places a request names an absolute path instead of a
 * workspace-relative one: the LSP `filePath` and the screenshot `copyOf`.
 */
export function insideRoot(root, target) {
  if (typeof root !== 'string' || typeof target !== 'string') return false
  // 先折叠 `.` / `..`，否则 `/work/app/../etc` 会被字符串前缀当成根内。
  const strip = (value) => {
    const converted = platform.toPosix(value.trim())
    return converted === '' ? '' : posix.normalize(converted).replace(/\/+$/, '')
  }
  const compare = (value) => (platform.name === 'windows' ? value.toLowerCase() : value)
  const left = compare(strip(root))
  const right = compare(strip(target))
  if (left === '' || right === '') return false
  return right === left || right.startsWith(`${left}/`)
}

/**
 * The workspace and permission mode of one live Session.
 *
 * `sandboxPolicy.resolve()` is the single owner of both: it folds the Session's
 * last `sandbox/mode` event over the deployment default and reads the Session's
 * immutable `cwd` as the write boundary. Without that service the `cwd` is still
 * authoritative for the workspace, and the mode falls back to the safest one.
 */
/**
 * The workspace that owns one Session, as the registry records it.
 *
 * A Session's `cwd` is its sandbox boundary, not the workspace the panel shows:
 * a Session started in a subdirectory (or moved with the working-directory
 * tool) has a `cwd` below the workspace root, and a Session that is still cold
 * has no live `cwd` at all. The registry's path is what the sidebar calls the
 * workspace, so it is one of the roots a request may name.
 */
export function workspaceRootOf(ctx, sessionId) {
  let list
  try {
    list = ctx.get('workspaceRegistry')?.list?.()
  } catch (error) {
    void error
    return undefined
  }
  if (!Array.isArray(list)) return undefined
  const hit = list.find((workspace) => Array.isArray(workspace?.sessionIds) && workspace.sessionIds.includes(sessionId))
  return typeof hit?.path === 'string' && hit.path.trim() !== '' ? hit.path : undefined
}

/**
 * The workspace and permission mode of one Session.
 *
 * `sandboxPolicy.resolve()` owns the mode and the sandbox boundary (the
 * Session's immutable `cwd`); the workspace registry owns the workspace path
 * the panel displays. Both are legitimate roots for a request, so they travel
 * together instead of one standing in for the other. A Session the host has not
 * materialized yet still resolves through the registry — as read-only, because
 * no policy is available for it.
 */
export function sessionScopeOf(ctx, sessionId) {
  if (typeof sessionId !== 'string' || sessionId.trim() === '') return undefined
  const id = sessionId.trim()
  let session
  try {
    session = ctx.get('sessions')?.get?.(id)
  } catch (error) {
    void error
    session = undefined
  }
  let policy
  if (session !== undefined) {
    try {
      policy = ctx.get('sandboxPolicy')?.resolve?.({ session })
    } catch (error) {
      logEvent('warn', 'scope', 'sandbox policy could not resolve', error?.message ?? String(error))
      policy = undefined
    }
  }
  let cwd
  try {
    cwd = session?.header?.cwd
  } catch (error) {
    void error
    cwd = undefined
  }
  // 根的来源按可信度排：沙箱策略 > 会话 cwd > workspace 记录；去重后一起比对。
  const candidates = [policy?.workspaceRoot, cwd, workspaceRootOf(ctx, id)]
  const roots = []
  for (const candidate of candidates) {
    if (typeof candidate !== 'string' || candidate.trim() === '') continue
    if (!roots.some((known) => sameWorkspaceRoot(known, candidate))) roots.push(candidate)
  }
  if (session === undefined && roots.length === 0) return undefined
  const mode = typeof policy?.mode === 'string' ? policy.mode : 'read-only'
  return { session, roots, mode }
}

/**
 * Whether a request may be served at all.
 *
 * Fail-closed: a profile without the connection service cannot verify the
 * browser Session, so its requests are refused instead of being treated as
 * local trust. A live Peer answers 401/403 through `requestRejection`.
 */
export function accessRefusal(ctx, request) {
  let connection
  try {
    connection = ctx.get('connection')
  } catch (error) {
    void error
    connection = undefined
  }
  if (connection === undefined || typeof connection.requestRejection !== 'function') {
    return new RouteError(403, 'unauthenticated', 'the host connection cannot verify this request')
  }
  const rejection = connection.requestRejection(request)
  if (rejection === undefined) return undefined
  return new RouteError(rejection === 401 ? 401 : 403, 'unauthenticated', 'forbidden')
}

/**
 * Whether the payload belongs to the Session's own workspace and mode.
 *
 * A route that needs no workspace (a capability probe, a screenshot) may omit
 * `workspaceRoot`; every file route states it, and a stated root must be the
 * live Session's own root. The mode decides the few host-changing routes.
 */
export function scopeRefusal(ctx, payload, route) {
  const scope = sessionScopeOf(ctx, payload?.sessionId)
  if (scope === undefined) {
    return new RouteError(403, 'unknown-session', 'the current session is not live')
  }
  const requested = typeof payload?.workspaceRoot === 'string' ? payload.workspaceRoot : ''
  if (requested.trim() !== '' && !scope.roots.some((root) => sameWorkspaceRoot(requested, root))) {
    return new RouteError(403, 'workspace-mismatch', 'workspaceRoot is not the workspace of this session')
  }
  if (scope.mode === 'read-only' && WRITE_ROUTES.has(route)) {
    return new RouteError(403, 'read-only-session', 'a read-only session cannot change the host')
  }
  return undefined
}

/** Answer one refusal the same way every route answers it, and log it. */
function refuse(response, denied, pathname) {
  logEvent('warn', 'route', `${pathname === '' ? 'request' : pathname} → ${denied.status} ${denied.code}`, denied.message)
  writeJson(response, denied.status, { ok: false, error: { code: denied.code, message: denied.message } })
}

/** Serve one request. */
function createHandler(ctx) {
  return async (request, response) => {
    // The catch reports the route, so the name must outlive the try block.
    let pathname = ''
    try {
      // Fail-closed: without a verifiable browser Session nothing is served, and
      // the check runs before the body is read so an anonymous caller cannot
      // make the Host parse a megabyte of JSON.
      const denied = accessRefusal(ctx, request)
      if (denied !== undefined) {
        refuse(response, denied, '')
        return
      }
      if (request.method !== 'POST') {
        writeJson(response, 405, { ok: false, error: { code: 'method-error', message: 'method not allowed' } })
        return
      }
      pathname = new URL(request.url ?? '/', 'http://dsh-ide.internal').pathname
      if (pathname !== ROUTE_LSP && pathname !== ROUTE_GREP && pathname !== ROUTE_DIFF && pathname !== ROUTE_JAR && pathname !== ROUTE_STATUS && pathname !== ROUTE_BLAME && pathname !== ROUTE_DOCTOR && pathname !== ROUTE_KINDS && pathname !== ROUTE_LOG && pathname !== ROUTE_REFS && pathname !== ROUTE_PATCH && pathname !== ROUTE_TEXT && pathname !== ROUTE_DIAG && pathname !== ROUTE_SCREENSHOT && pathname !== ROUTE_SCREEN_PERMISSION && pathname !== ROUTE_LSP_UPDATE && pathname !== ROUTE_LSP_DETECT && pathname !== ROUTE_SYMBOLS && pathname !== ROUTE_PLUGIN_UPDATE) {
        writeJson(response, 404, { ok: false, error: { code: 'not-found', message: 'unknown route' } })
        return
      }
      // The editor sends the finished image back when copying it: that body is
      // the picture, not a command, so it gets its own ceiling.
      const payload = await readJsonBody(
        request,
        pathname === ROUTE_SCREENSHOT ? MAX_SCREENSHOT_BODY_BYTES : MAX_BODY_BYTES,
      )
      // Everything below reads or reports on the workspace, so the payload must
      // name the live Session and its own root.
      // 插件自身更新是应用级操作：不读写工作区，没有会话也能查版本、装新版本。
      const refused = pathname === ROUTE_PLUGIN_UPDATE ? undefined : scopeRefusal(ctx, payload, pathname)
      if (refused !== undefined) {
        refuse(response, refused, pathname)
        return
      }
      const value = pathname === ROUTE_GREP
        ? await grepWorkspace(payload)
        : pathname === ROUTE_DIFF
          ? await diffWorkspace(payload)
          : pathname === ROUTE_JAR
            ? jarSource(payload)
            : pathname === ROUTE_STATUS
              ? await statusWorkspace(payload)
              : pathname === ROUTE_BLAME
                ? await blameWorkspace(payload)
              : pathname === ROUTE_DOCTOR
                ? doctorReport(ctx)
              : pathname === ROUTE_KINDS
                ? await kindsWorkspace(payload)
              : pathname === ROUTE_LOG
                ? await logWorkspace(payload)
              : pathname === ROUTE_REFS
                ? await refsWorkspace(payload)
              : pathname === ROUTE_PATCH
                ? await patchWorkspace(payload)
              : pathname === ROUTE_TEXT
                ? fileText(payload)
              : pathname === ROUTE_DIAG
                ? diagnosticsReport(payload)
              : pathname === ROUTE_SCREENSHOT
                ? await captureScreen(payload)
              : pathname === ROUTE_SCREEN_PERMISSION
                ? await openScreenPermission()
              : pathname === ROUTE_LSP_UPDATE
                ? await lspUpdateCommand(payload)
              : pathname === ROUTE_LSP_DETECT
                ? detectLanguageServers(payload)
              : pathname === ROUTE_SYMBOLS
                ? await symbolsWorkspace(payload)
              : pathname === ROUTE_PLUGIN_UPDATE
                ? await pluginUpdateCommand(ctx, payload)
            : await query(ctx, payload)
      writeJson(response, 200, { ok: true, value })
    } catch (error) {
      const status = error instanceof RouteError ? error.status : 500
      const code = error instanceof RouteError ? error.code : 'internal'
      logEvent(status >= 500 ? 'error' : 'warn', 'route', `${pathname} → ${status} ${code}`, error?.message ?? String(error))
      writeJson(response, status, { ok: false, error: { code, message: error?.message ?? String(error), command: error instanceof RouteError ? error.command : '', ...(error instanceof RouteError && error.details !== undefined ? { details: error.details } : {}) } })
    }
  }
}

/**
 * The changed files of one Session's newest turn.
 *
 * The client never sees `workspace/changes` (the retained event window keeps
 * messages only) and the Host's summary route sits behind its own authenticated
 * fence, so this plugin answers from the same source the conversation card
 * uses: `sessionQuery.readSession` finds the announcement's sequence, and
 * `workspaceChanges.summary` turns it into files with line counts.
 *
 * @param ctx - host context carrying the session and change services.
 * @param payload - `{session}`: the Session whose last turn is asked about.
 * @returns `{turn, files, added, deleted, total}`; empty when nothing changed.
 */
export function apply(ctx) {
  logEvent('info', 'host', 'plugin loaded', { platform: platform.name, node: process.versions.node })
  const handler = createHandler(ctx)
  ctx.effect(() => ctx.webServer.register({
    kind: 'prefix',
    path: ROUTE_LSP,
    handler,
  }), 'dsh-ide-window: lsp route')
  ctx.effect(() => ctx.webServer.register({
    kind: 'prefix',
    path: ROUTE_GREP,
    handler,
  }), 'dsh-ide-window: grep route')
  ctx.effect(() => ctx.webServer.register({
    kind: 'prefix',
    path: ROUTE_DIFF,
    handler,
  }), 'dsh-ide-window: diff route')
  ctx.effect(() => ctx.webServer.register({
    kind: 'prefix',
    path: ROUTE_JAR,
    handler,
  }), 'dsh-ide-window: jar source route')
  ctx.effect(() => ctx.webServer.register({
    kind: 'prefix',
    path: ROUTE_STATUS,
    handler,
  }), 'dsh-ide-window: workspace status route')
  ctx.effect(() => ctx.webServer.register({
    kind: 'prefix',
    path: ROUTE_BLAME,
    handler,
  }), 'dsh-ide-window: blame route')
  ctx.effect(() => ctx.webServer.register({
    kind: 'prefix',
    path: ROUTE_DOCTOR,
    handler,
  }), 'dsh-ide-window: doctor route')
  ctx.effect(() => ctx.webServer.register({
    kind: 'prefix',
    path: ROUTE_KINDS,
    handler,
  }), 'dsh-ide-window: kinds route')
  ctx.effect(() => ctx.webServer.register({
    kind: 'prefix',
    path: ROUTE_LOG,
    handler,
  }), 'dsh-ide-window: log route')
  ctx.effect(() => ctx.webServer.register({
    kind: 'prefix',
    path: ROUTE_REFS,
    handler,
  }), 'dsh-ide-window: refs route')
  ctx.effect(() => ctx.webServer.register({
    kind: 'prefix',
    path: ROUTE_PATCH,
    handler,
  }), 'dsh-ide-window: patch route')
  ctx.effect(() => ctx.webServer.register({
    kind: 'prefix',
    path: ROUTE_TEXT,
    handler,
  }), 'dsh-ide-window: file text route')
  ctx.effect(() => ctx.webServer.register({
    kind: 'prefix',
    path: ROUTE_DIAG,
    handler,
  }), 'dsh-ide-window: diagnostics route')
  // The palettes are the only route the browser fetches with `<link>`, so it
  // answers GET instead of the JSON POST every other route speaks.
  ctx.effect(() => ctx.webServer.register({
    kind: 'prefix',
    path: ROUTE_THEME,
    handler: createThemeHandler(ctx),
  }), 'dsh-ide-window: theme route')
  ctx.effect(() => ctx.webServer.register({
    kind: 'prefix',
    path: ROUTE_SCREENSHOT,
    handler,
  }), 'dsh-ide-window: screenshot route')
  ctx.effect(() => ctx.webServer.register({
    kind: 'prefix',
    path: ROUTE_SCREEN_PERMISSION,
    handler,
  }), 'dsh-ide-window: screen permission route')
  ctx.effect(() => ctx.webServer.register({
    kind: 'prefix',
    path: ROUTE_LSP_UPDATE,
    handler,
  }), 'dsh-ide-window: lsp update route')
  ctx.effect(() => ctx.webServer.register({
    kind: 'prefix',
    path: ROUTE_LSP_DETECT,
    handler,
  }), 'dsh-ide-window: lsp detect route')
  ctx.effect(() => ctx.webServer.register({
    kind: 'prefix',
    path: ROUTE_SYMBOLS,
    handler,
  }), 'dsh-ide-window: symbols route')
  ctx.effect(() => ctx.webServer.register({
    kind: 'prefix',
    path: ROUTE_PLUGIN_UPDATE,
    handler,
  }), 'dsh-ide-window: plugin update route')
}
