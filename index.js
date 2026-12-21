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
import { createHash } from 'node:crypto'
import { accessSync, appendFileSync, constants, existsSync, mkdirSync, openSync, fstatSync, readSync, closeSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { homedir, tmpdir } from 'node:os'
import { platform } from './platform/index.js'
import { basename, delimiter, dirname, isAbsolute, join, parse, posix } from 'node:path'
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
const ROUTE_LSP_UPDATE = '/dsh-ide/lsp-update'
const ROUTE_LSP_BUDGET = '/dsh-ide/lsp-budget'
const ROUTE_LSP_DETECT = '/dsh-ide/lsp-detect'
const ROUTE_SYMBOLS = '/dsh-ide/symbols'
const ROUTE_PLUGIN_UPDATE = '/dsh-ide/plugin-update'
const ROUTE_GIT = '/dsh-ide/git'

/**
 * The language-service action that changes the host rather than reads from it.
 *
 * Installing a language server is the only operation that writes outside the
 * workspace, so it is the one action a read-only Session refuses. The `status`
 * check (the default) only reads local versions and the npm registry — a
 * read-only Session must still be able to ask whether an update exists.
 * Diagnostics touch only this plugin's own log, which is not workspace data.
 */
const LSP_WRITE_ACTIONS = new Set(['update'])

/**
 * Git actions that only read the repository.
 *
 * Every other git action rewrites the working tree or refs, so a read-only
 * Session is refused even though the route itself talks to the workspace and
 * not to the host.
 */
const GIT_READ_ACTIONS = new Set(['info', 'conflicts', 'conflict', 'history', 'commit-detail'])
/** Per-workspace write queues: two clicks on commit/push must not interleave. */
const gitWriteQueues = new Map()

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

/** ZIP metadata limits: a source archive should never make the Host allocate its declared size. */
const MAX_ZIP_DIRECTORY_BYTES = 8 * 1024 * 1024
const MAX_ZIP_ENTRY_BYTES = 4 * 1024 * 1024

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
    if (count > 100000 || directoryLength > MAX_ZIP_DIRECTORY_BYTES || directoryOffset + directoryLength > size) return undefined
    const directory = Buffer.alloc(directoryLength)
    if (directoryLength > 0 && readSync(fd, directory, 0, directoryLength, directoryOffset) !== directoryLength) return undefined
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
      if (compressed > MAX_ZIP_ENTRY_BYTES || uncompressed > MAX_ZIP_ENTRY_BYTES || compressed === 0xffffffff || uncompressed === 0xffffffff) {
        at += 46 + nameLength + extraLength + commentLength
        continue
      }
      if (method !== 0 && method !== 8) {
        at += 46 + nameLength + extraLength + commentLength
        continue
      }
      if (at + 46 + nameLength > directory.length) break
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
    const fileSize = fstatSync(fd).size
    if (entry.localOffset < 0 || entry.localOffset + 30 > fileSize) return undefined
    if (readSync(fd, header, 0, 30, entry.localOffset) !== 30 || header.readUInt32LE(0) !== 0x04034b50) return undefined
    const nameLength = header.readUInt16LE(26)
    const extraLength = header.readUInt16LE(28)
    const start = entry.localOffset + 30 + nameLength + extraLength
    if (start + entry.compressed > fileSize) return undefined
    const data = Buffer.alloc(entry.compressed)
    if (entry.compressed > 0 && readSync(fd, data, 0, entry.compressed, start) !== entry.compressed) return undefined
    if (entry.method === 0) return data.toString('utf8')
    const inflated = inflateRawSync(data, { maxOutputLength: Math.max(1, entry.uncompressed) })
    if (inflated.length !== entry.uncompressed || inflated.length > MAX_ZIP_ENTRY_BYTES) return undefined
    return inflated.toString('utf8')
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
function runCommand(command, args, cwd, options = {}) {
  return new Promise((resolve) => {
    const timeoutMs = Number(options.timeoutMs) > 0 ? Math.floor(Number(options.timeoutMs)) : 0
    const maxOutputChars = Number(options.maxOutputChars) > 0 ? Math.floor(Number(options.maxOutputChars)) : 8 * 1024 * 1024
    const environment = options.env === undefined ? process.env : { ...process.env, ...options.env }
    let settled = false
    let timer
    let child
    try {
      child = spawn(command, args, {
        cwd,
        stdio: ['ignore', 'pipe', 'pipe'],
        env: environment,
        shell: options.shell === true,
      })
    } catch (error) {
      logEvent('warn', 'spawn', `${command} could not start`, error?.message ?? 'spawn failed')
      resolve({ code: -1, stdout: '', stderr: 'spawn-failed', timedOut: false })
      return
    }
    let stdout = ''
    let stderr = ''
    let timedOut = false
    let outputTruncated = false
    let outputChars = 0
    /** Settle once: an `error` is always followed by `close`. */
    const finish = (result) => {
      if (settled) return
      settled = true
      if (timer !== undefined) clearTimeout(timer)
      resolve(result)
    }
    if (timeoutMs > 0) {
      timer = setTimeout(() => {
        timedOut = true
        // A network git command waiting on a prompt would otherwise pin the
        // browser request forever; killing it turns that into a normal failure.
        try {
          child.kill('SIGKILL')
          child.stdout?.destroy()
          child.stderr?.destroy()
        } catch (error) {
          void error
        }
        // Do not wait for `close`: a shell wrapper can hold the pipes open
        // after its parent is gone. The response must still settle on time.
        finish({ code: -1, stdout, stderr, timedOut: true, outputTruncated })
      }, timeoutMs)
    }
    child.stdout.setEncoding('utf8')
    child.stderr.setEncoding('utf8')
    const collect = (stream) => (chunk) => {
      if (settled) return
      let text = String(chunk)
      const room = maxOutputChars - outputChars
      if (text.length > room) {
        text = room > 0 ? text.slice(0, room) : ''
        outputTruncated = true
        try {
          child.kill('SIGKILL')
        } catch (error) {
          void error
        }
      }
      outputChars += text.length
      if (stream === 'stdout') stdout += text
      else stderr += text
    }
    child.stdout.on('data', collect('stdout'))
    child.stderr.on('data', collect('stderr'))
    child.on('error', (error) => {
      logEvent('warn', 'spawn', `${command} could not start`, error?.message ?? 'spawn failed')
      finish({ code: -1, stdout: '', stderr: 'spawn-failed', timedOut })
    })
    child.on('close', (code) => finish({ code: code ?? -1, stdout, stderr, timedOut, outputTruncated }))
  })
}

/**
 * Resolve a revision expression to one commit SHA before handing it to any
 * other Git command. A leading dash is refused so a caller cannot smuggle a
 * Git option such as `--output=<file>` into the command line.
 */
async function resolveGitCommit(root, value) {
  const asked = typeof value === 'string' ? value.trim() : ''
  if (asked === '' || asked.startsWith('-')) return ''
  const result = await runCommand('git', ['rev-parse', '--verify', '--quiet', `${asked}^{commit}`], root)
  const sha = result.stdout.trim()
  return result.code === 0 && /^[0-9a-f]{4,64}$/i.test(sha) ? sha : ''
}

/** The workspace root's path inside the repository (`web/` in `web/`; empty at the root). */
async function gitWorkspacePrefix(root) {
  const result = await runCommand('git', ['rev-parse', '--show-prefix'], root)
  return result.code === 0 ? platform.toPosix(result.stdout.trim()).replace(/\/+$/, '') : ''
}

/** Convert one repo-root path from porcelain output into a workspace-relative path. */
function gitWorkspacePathOf(value, prefix) {
  const path = platform.toPosix(String(value ?? '')).replace(/^\.\//, '')
  if (prefix === '') return path
  const fold = (text) => platform.name === 'windows' ? text.toLowerCase() : text
  if (!fold(path).startsWith(`${fold(prefix)}/`)) return ''
  return path.slice(prefix.length + 1)
}

/** Filter and rebase porcelain entries when the workspace is a repository subdirectory. */
function gitWorkspaceStatus(entries, prefix) {
  if (prefix === '') return entries
  const mapped = []
  for (const entry of entries) {
    const path = gitWorkspacePathOf(entry.path, prefix)
    if (path === '') continue
    const next = { ...entry, path }
    if (typeof entry.oldPath === 'string') {
      const oldPath = gitWorkspacePathOf(entry.oldPath, prefix)
      if (oldPath !== '') next.oldPath = oldPath
    }
    mapped.push(next)
  }
  return mapped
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
 * <old>`; the old path carries no status prefix, so it is kept as `oldPath`
 * (needed when rolling a rename back) and the loop skips its field.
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
    const entry = { path, status }
    // R and C both carry a second field (the original path) that has no status.
    if (status.includes('R') || status.includes('C')) {
      const oldPath = fields[index + 1]
      if (typeof oldPath === 'string' && oldPath !== '') entry.oldPath = oldPath
      index += 1
    }
    entries.push(entry)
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

/** Parse the hunk ranges of a unified diff; the VCS gutter and reveal share it. */
function parseUnifiedHunks(text) {
  const hunks = []
  for (const line of String(text ?? '').split('\n')) {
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
  return hunks
}

export async function diffWorkspace(payload) {
  const root = typeof payload?.workspaceRoot === 'string' ? payload.workspaceRoot : ''
  const rel = safeRelativePath(payload?.path)
  if (root === '' || rel === '') throw new RouteError(400, 'invalid-arguments', 'workspaceRoot and path are required')
  const tracked = await runCommand('git', ['ls-files', '--error-unmatch', '--', rel], root)
  if (tracked.code !== 0) return { untracked: true, hunks: [] }
  const diff = await runCommand('git', ['diff', 'HEAD', '-U0', '--no-color', '--no-ext-diff', '--', rel], root)
  if (diff.code !== 0) return { untracked: false, hunks: [], failed: true }
  const hunks = parseUnifiedHunks(diff.stdout)
  // A turn's review outlives the working-tree change: once the user commits,
  // the card still links to the file but `git diff HEAD` is empty. Ask the last
  // commit that touched this path only for this explicit fallback, so the VCS
  // gutter never paints a clean file with stale hunks.
  if (hunks.length === 0 && payload?.historyFallback === true) {
    const last = await runCommand('git', ['log', '-1', '--format=%H', '--', rel], root)
    const sha = last.code === 0 ? last.stdout.trim().split('\n')[0] : ''
    if (sha !== '') {
      const shown = await runCommand('git', [
        'show', '--format=', '--unified=0', '--no-color', '--no-ext-diff', sha, '--', rel,
      ], root)
      if (shown.code === 0) hunks.push(...parseUnifiedHunks(shown.stdout))
    }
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
  const rootPath = root.replace(/[\\/]+$/, '')
  // 符号链接 / Windows junction 可以合法地写在路径里；真正读之前必须确认落到
  // 工作区内，否则 `link -> /etc` 这种相对路径会绕过前缀检查。
  assertWorkspacePath(rootPath, rel)
  return { root: rootPath, rel }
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
  // 差异窗口要像 IDEA 一样连续展示整份文件；调用方按需放大上下文。
  const context = Math.min(Math.max(Number(payload?.context) || 3, 0), 1000000)
  const tracked = await runCommand('git', ['ls-files', '--error-unmatch', '--', rel], root)
  if (tracked.code !== 0) return { untracked: true, base, target, text: '', truncated: false }
  const baseSha = await resolveGitCommit(root, base)
  const targetSha = target === '' ? '' : await resolveGitCommit(root, target)
  if (baseSha === '' || (target !== '' && targetSha === '')) {
    throw new RouteError(400, 'invalid-revision', 'base and target must name commits')
  }
  let diff = await runCommand('git', [
    'diff', '--no-color', '--no-ext-diff', `-U${context}`, baseSha,
    ...(targetSha === '' ? [] : [targetSha]),
    '--', rel,
  ], root)
  if (diff.code !== 0 && targetSha !== '') {
    diff = await runCommand('git', ['show', '--format=', '--no-color', `--unified=${context}`, '--patch', targetSha, '--', rel], root)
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

// ── Git 分支面板 ────────────────────────────────────────────────────
//
// 工具栏的分支按钮在一个请求里拿到当前分支、上下游、未提交文件和分支列表；
// 切换 / 提交 / 推送 / 更新 / 合并各是一个动作。所有参数都走 argv，不拼
// shell；网络命令带超时，避免浏览器请求一直挂着。

/** 网络类 git 命令的环境：路由没有终端，绝不能让 git 等着输入密码。 */
const GIT_ENV = {
  GIT_TERMINAL_PROMPT: '0',
  GIT_MERGE_AUTOEDIT: 'no',
  // 完成合并 / rebase --continue 可能想打开编辑器写提交信息：路由没有终端，
  // 让 git 直接采用默认信息，别把请求挂死。
  GIT_EDITOR: 'true',
}

/** 一次请求最多返回多少个分支。 */
const MAX_GIT_BRANCHES = 300
/** 一次请求最多返回多少个未提交文件。 */
const MAX_GIT_FILES = 500
/** 提交信息长度上限。 */
const MAX_GIT_MESSAGE = 4000
/** push / pull 这类可能等远端的命令的超时（毫秒）。 */
const GIT_NETWORK_TIMEOUT = 240000

/**
 * 解析 `git status --porcelain=v2 --branch` 的 `#` 头。
 *
 * 只读分支信息，文件条目由既有的 `parseStatus` 负责：v1 的 NUL 形式不会给
 * 中文名加引号，而这里只看 `#` 行，不需要再解析一遍路径。
 *
 * @param text - porcelain v2 输出。
 * @returns `{ branch, oid, upstream, ahead, behind, detached }`。
 */
export function parseBranchStatus(text) {
  const info = { branch: '', oid: '', upstream: '', ahead: 0, behind: 0, detached: false }
  for (const line of String(text ?? '').split('\n')) {
    const match = /^# branch\.(oid|head|upstream|ab) (.*)$/.exec(line)
    if (match === null) continue
    const value = match[2]
    if (match[1] === 'oid') {
      info.oid = value
      continue
    }
    if (match[1] === 'head') {
      info.detached = value === '(detached)'
      info.branch = info.detached ? '' : value
      continue
    }
    if (match[1] === 'upstream') {
      info.upstream = value
      continue
    }
    const counts = /^\+(\d+) -(\d+)$/.exec(value)
    if (counts !== null) {
      info.ahead = Number(counts[1])
      info.behind = Number(counts[2])
    }
  }
  return info
}

/**
 * 解析 `git for-each-ref` 的分支列表。
 *
 * 字段顺序与宿主的调用一致：完整 ref、短名、上游、短 sha、日期、HEAD 标记。
 * `refs/remotes/origin/HEAD` 是符号引用，列出来只会在列表里多一行假分支。
 *
 * @param text - 制表符分隔的 for-each-ref 输出。
 * @returns `{ name, kind, upstream, sha, date, current }` 条目。
 */
export function parseGitBranches(text) {
  const rows = []
  const seen = new Set()
  for (const line of String(text ?? '').split('\n')) {
    if (line.trim() === '') continue
    const fields = line.split('\t')
    if (fields.length < 2) continue
    const [full, short, upstream, sha, date, head, track] = fields
    if (full === '' || short === '') continue
    if (full.endsWith('/HEAD')) continue
    const kind = full.startsWith('refs/remotes/') ? 'remote' : 'local'
    const key = `${kind}:${short}`
    if (seen.has(key)) continue
    seen.add(key)
    const ahead = /ahead (\d+)/.exec(track ?? '')
    const behind = /behind (\d+)/.exec(track ?? '')
    rows.push({
      name: short,
      kind,
      upstream: upstream ?? '',
      sha: sha ?? '',
      date: date ?? '',
      current: head === '*',
      ahead: ahead === null ? 0 : Number(ahead[1]),
      behind: behind === null ? 0 : Number(behind[1]),
    })
    if (rows.length >= MAX_GIT_BRANCHES) break
  }
  return rows
}

/** 最近若干提交的区间列表；失败时返回空数组而不是把整个请求弄坏。 */
async function gitCommitRange(root, ...ranges) {
  const log = await runCommand('git', [
    'log', '--date=short', '--pretty=format:%h%x09%an%x09%ad%x09%s', '-n', '30', ...ranges,
  ], root)
  return log.code === 0 ? parseCommitLog(log.stdout) : []
}

/** 某条 ref 是否存在。 */
async function gitHasRef(root, ref) {
  const result = await runCommand('git', ['show-ref', '--verify', '--quiet', ref], root)
  return result.code === 0
}

/** 当前工作区是否停在一次未完成的合并里。 */
async function gitMerging(root) {
  const result = await runCommand('git', ['rev-parse', '-q', '--verify', 'MERGE_HEAD'], root)
  return result.code === 0
}

/** 当前工作区是否停在一次未完成的变基里。 */
async function gitRebasing(root) {
  for (const name of ['rebase-merge', 'rebase-apply']) {
    const found = await runCommand('git', ['rev-parse', '--git-path', name], root)
    if (found.code !== 0) continue
    const target = found.stdout.trim()
    if (target === '') continue
    const absolute = isAbsolute(target) ? target : join(root, target)
    if (existsSync(absolute)) return true
  }
  return false
}

/** 未合并（冲突）文件在 porcelain 里的两位状态码。 */
const UNMERGED_STATUSES = new Set(['DD', 'AU', 'UD', 'UA', 'DU', 'AA', 'UU'])

/** 一次冲突读取最多返回的字节数（四份文本合计）。 */
const MAX_CONFLICT_BYTES = 1500 * 1000

/**
 * 解析工作区文件里的冲突标记。
 *
 * 返回按顺序排列的片段：普通文本与冲突块。冲突块保留本地/远程/基线三份
 * 内容与它在工作文件里的行号，界面据此画「本地 | 结果 | 远程」三栏，并在
 * 用户选择之后把这些片段重新拼成结果文件。
 *
 * @param text - 带 `<<<<<<<` / `=======` / `>>>>>>>` 标记的文件内容。
 * @returns `{type:'text',lines}` 与 `{type:'conflict',id,...}` 的数组。
 */
export function parseConflictMarkers(text) {
  const lines = String(text ?? '').split('\n')
  const segments = []
  let textLines = []
  let id = 0
  let index = 0
  const flush = () => {
    if (textLines.length === 0) return
    segments.push({ type: 'text', lines: textLines })
    textLines = []
  }
  while (index < lines.length) {
    const line = lines[index]
    if (!line.startsWith('<<<<<<<')) {
      textLines.push(line)
      index += 1
      continue
    }
    const startLine = index + 1
    let cursor = index + 1
    const ours = []
    while (cursor < lines.length && !lines[cursor].startsWith('=======') && !lines[cursor].startsWith('|||||||')) {
      ours.push(lines[cursor])
      cursor += 1
    }
    const base = []
    if (cursor < lines.length && lines[cursor].startsWith('|||||||')) {
      cursor += 1
      while (cursor < lines.length && !lines[cursor].startsWith('=======')) {
        base.push(lines[cursor])
        cursor += 1
      }
    }
    if (cursor >= lines.length || !lines[cursor].startsWith('=======')) {
      // 标记不完整：按普通文本处理，绝不吞掉用户的内容。
      textLines.push(line, ...ours)
      index = cursor
      continue
    }
    cursor += 1
    const theirs = []
    while (cursor < lines.length && !lines[cursor].startsWith('>>>>>>>')) {
      theirs.push(lines[cursor])
      cursor += 1
    }
    if (cursor >= lines.length) {
      textLines.push(line, ...ours)
      index = cursor
      break
    }
    flush()
    id += 1
    segments.push({
      type: 'conflict',
      id,
      startLine,
      endLine: cursor + 1,
      oursLines: ours,
      theirsLines: theirs,
      baseLines: base,
    })
    index = cursor + 1
  }
  flush()
  return segments
}

/** 在整份文件的各行里按顺序找一段文本，返回 1 基行号范围。 */
function findLineRange(lines, block, from) {
  if (block.length === 0) return undefined
  for (let start = Math.max(0, from); start + block.length <= lines.length; start += 1) {
    let same = true
    for (let offset = 0; offset < block.length; offset += 1) {
      if (lines[start + offset] !== block[offset]) {
        same = false
        break
      }
    }
    if (same) return { start: start + 1, end: start + block.length }
  }
  return undefined
}

/** 还有多少个文件处于未合并状态。 */
async function gitUnmergedCount(root) {
  const result = await runCommand('git', ['ls-files', '-u', '-z'], root)
  if (result.code !== 0) return 0
  const paths = new Set()
  for (const field of result.stdout.split('\0')) {
    const tab = field.indexOf('\t')
    if (tab >= 0) paths.add(field.slice(tab + 1))
  }
  return paths.size
}

/** 把一次失败的 git 调用变成带命令输出与步骤的错误。 */
function gitFailure(step, result, details = {}) {
  const output = `${result.stdout}${result.stderr}`.trim()
  const first = output.split('\n').find((line) => line.trim() !== '') ?? ''
  return new RouteError(500, 'git-failed', `${step} failed${first === '' ? '' : `: ${first}`}`, '', {
    step,
    exitCode: result.code,
    timedOut: result.timedOut === true,
    output: output.slice(0, 8000),
    ...details,
  })
}

/** 整个仓库的分支、上下游与未提交状态。 */
async function gitInfo(root) {
  const top = await runCommand('git', ['rev-parse', '--show-toplevel'], root)
  if (top.code !== 0) return { repo: false }
  const prefix = await gitWorkspacePrefix(root)
  const branchStatus = await runCommand('git', ['status', '--porcelain=v2', '--branch'], root)
  if (branchStatus.code !== 0) {
    throw new RouteError(500, 'git-status-failed', branchStatus.stderr.trim() || 'git status failed')
  }
  const status = parseBranchStatus(branchStatus.stdout)
  const files = await runCommand('git', ['status', '--porcelain=v1', '-z', '--untracked-files=normal'], root)
  const changed = files.code === 0 ? gitWorkspaceStatus(parseStatus(files.stdout), prefix) : []
  const refs = await runCommand('git', [
    'for-each-ref', '--sort=-committerdate',
    '--format=%(refname)%09%(refname:short)%09%(upstream:short)%09%(objectname:short)%09%(committerdate:short)%09%(HEAD)%09%(upstream:track)',
    'refs/heads', 'refs/remotes',
  ], root)
  const branches = refs.code === 0 ? parseGitBranches(refs.stdout) : []
  const last = await runCommand('git', [
    'log', '-1', '--date=short', '--pretty=format:%h%x09%an%x09%ad%x09%s',
  ], root)
  const lastCommit = last.code === 0 ? (parseCommitLog(last.stdout)[0] ?? null) : null
  const incoming = status.upstream !== '' && status.behind > 0
    ? await gitCommitRange(root, `HEAD..${status.upstream}`)
    : []
  // 有上游：只列领先的那几个提交。没有上游（准备发布）：列所有还没进任何
  // 远端的提交，否则「发布分支」对话框会误报「还没有提交可发布」。
  const outgoing = status.upstream !== ''
    ? (status.ahead > 0 ? await gitCommitRange(root, `${status.upstream}..HEAD`) : [])
    : (status.branch !== '' ? await gitCommitRange(root, 'HEAD', '--not', '--remotes') : [])
  return {
    repo: true,
    root: platform.toPosix(top.stdout.trim()),
    branch: status.branch,
    detached: status.detached,
    upstream: status.upstream,
    ahead: status.ahead,
    behind: status.behind,
    dirty: changed.length,
    files: changed.slice(0, MAX_GIT_FILES),
    total: changed.length,
    conflicts: changed.filter((entry) => UNMERGED_STATUSES.has(entry.status)),
    conflictCount: changed.filter((entry) => UNMERGED_STATUSES.has(entry.status)).length,
    branches,
    lastCommit,
    merging: await gitMerging(root),
    rebasing: await gitRebasing(root),
    incoming,
    outgoing,
  }
}

/** 校验一个分支名：空、含空格或 `..` 之类的非法名都由 git 自己拒绝。 */
async function gitBranchName(root, value) {
  const name = typeof value === 'string' ? value.trim() : ''
  if (name === '' || name.length > 200) {
    throw new RouteError(400, 'git-invalid-branch-name', 'a valid branch name is required')
  }
  const checked = await runCommand('git', ['check-ref-format', '--branch', name], root)
  if (checked.code !== 0) {
    throw new RouteError(400, 'git-invalid-branch-name', 'the branch name is not valid', '', { name })
  }
  return name
}

/** Git 窗口的历史页大小。 */
const MAX_GIT_HISTORY = 300

/**
 * 把 `git log` 的 `%x1f` 记录解析成提交行。
 *
 * 提交图需要完整的父提交列表；`%D` 把分支和标签放在同一行，客户端按
 * `, ` 切开显示徽标，不依赖 git 的本地化输出。
 */
export function parseGitHistory(text) {
  const commits = []
  for (const raw of String(text ?? '').split('\x1e')) {
    const record = raw.replace(/^[\n\r]+/, '').replace(/[\n\r]+$/, '')
    if (record === '') continue
    const fields = record.split('\x1f')
    if (fields.length < 6) continue
    commits.push({
      hash: fields[0],
      parents: fields[1] === '' ? [] : fields[1].split(' '),
      author: fields[2],
      authorTime: Number(fields[3]) || 0,
      refs: fields[4] === '' ? [] : fields[4].split(', ').filter((ref) => ref !== ''),
      subject: fields[5],
    })
  }
  return commits
}

/** 一页提交历史；`ref` 为空时看所有分支。 */
async function gitHistory(root, payload) {
  const limit = Math.min(Math.max(Number(payload?.limit) || 120, 1), MAX_GIT_HISTORY)
  const skip = Math.max(Number(payload?.skip) || 0, 0)
  const asked = typeof payload?.ref === 'string' ? payload.ref.trim() : ''
  const resolved = asked === '' ? '' : await resolveGitCommit(root, asked)
  if (asked !== '' && resolved === '') {
    throw new RouteError(400, 'git-unknown-ref', 'the requested ref does not exist', '', { ref: asked })
  }
  const args = [
    'log', '--no-color', '--decorate=short', '--date-order',
    `--max-count=${limit + 1}`, `--skip=${skip}`,
    '--pretty=format:%H%x1f%P%x1f%an%x1f%at%x1f%D%x1f%s%x1e',
  ]
  args.push(asked === '' ? '--all' : resolved)
  const result = await runCommand('git', args, root)
  if (result.code !== 0) {
    if (asked === '' && /does not have any commits yet|bad default revision/i.test(`${result.stderr}${result.stdout}`)) {
      return { commits: [], hasMore: false, skip, limit }
    }
    throw gitFailure('history', result, { ref: asked })
  }
  const commits = parseGitHistory(result.stdout)
  const hasMore = commits.length > limit
  if (hasMore) commits.length = limit
  return { commits, hasMore, skip, limit }
}

/** 一个提交的说明与改动文件。 */
async function gitCommitDetail(root, payload) {
  const hash = typeof payload?.hash === 'string' ? payload.hash.trim() : ''
  if (!/^[0-9a-f]{4,40}$/i.test(hash)) {
    throw new RouteError(400, 'invalid-arguments', 'a commit hash is required')
  }
  const shown = await runCommand('git', [
    'show', '-s', '--no-color', '--decorate=short',
    '--format=%H%x1f%P%x1f%an%x1f%at%x1f%D%x1f%s%x1f%b', hash, '--',
  ], root)
  if (shown.code !== 0) throw gitFailure('commit-detail', shown, { hash })
  const fields = shown.stdout.split('\x1f')
  if (fields.length < 7) throw new RouteError(404, 'git-commit-not-found', 'the commit was not found', '', { hash })
  const parents = fields[1] === '' ? [] : fields[1].split(' ')
  const nameArgs = parents.length === 0
    ? ['diff-tree', '--root', '--no-commit-id', '-r', '-M', '--name-status', '--relative', '-z', hash]
    : ['diff', '--name-status', '-M', '--relative', '-z', '--no-color', `${hash}^1`, hash]
  const names = await runCommand('git', nameArgs, root)
  if (names.code !== 0) throw gitFailure('commit-detail', names, { hash })
  const records = names.stdout.split('\0')
  const files = []
  for (let index = 0; index < records.length; index += 1) {
    const status = records[index]
    if (status === '' || /^[0-9]+$/.test(status)) continue
    const letter = status[0]
    const first = records[index + 1]
    if (first === undefined) break
    const second = letter === 'R' || letter === 'C' ? records[index + 2] : undefined
    index += letter === 'R' || letter === 'C' ? 2 : 1
    files.push({
      path: letter === 'R' || letter === 'C' ? second : first,
      oldPath: letter === 'R' || letter === 'C' ? first : undefined,
      status: letter,
    })
  }
  files.sort((left, right) => left.path.localeCompare(right.path))
  return {
    hash: fields[0],
    parents,
    author: fields[2],
    authorTime: Number(fields[3]) || 0,
    refs: fields[4] === '' ? [] : fields[4].split(', ').filter((ref) => ref !== ''),
    subject: fields[5],
    body: fields.slice(6).join('\x1f').replace(/\s+$/, ''),
    files,
  }
}

/**
 * 直接更新一个非当前分支：fetch 上游后只做快进。
 *
 * 分支正在别的工作树里时拒绝更新引用，避免那个工作树的 HEAD 与实际文件脱节；
 * 分叉（本地也有提交）时不做隐式合并，交给用户签出后用「更新项目」处理。
 */
async function gitUpdateBranch(root, payload) {
  const branch = await gitBranchName(root, payload?.branch)
  if (!(await gitHasRef(root, `refs/heads/${branch}`))) {
    throw new RouteError(404, 'git-unknown-branch', 'no such local branch', '', { branch })
  }
  const info = await gitInfo(root)
  if (info.branch === branch) {
    throw new RouteError(400, 'git-current-branch-update', 'use update project for the current branch', '', { branch })
  }
  if (await gitMerging(root) || await gitRebasing(root)) {
    throw new RouteError(400, 'git-update-in-progress', 'finish the current merge or rebase first', '', { branch })
  }
  const upstreamResult = await runCommand('git', ['rev-parse', '--abbrev-ref', `${branch}@{upstream}`], root)
  const upstream = upstreamResult.code === 0 ? upstreamResult.stdout.trim() : ''
  if (upstream === '') {
    throw new RouteError(400, 'git-no-upstream', 'the selected branch has no upstream branch', '', { branch })
  }
  const worktrees = await runCommand('git', ['worktree', 'list', '--porcelain'], root)
  if (worktrees.code === 0) {
    let worktreePath = ''
    for (const rawLine of worktrees.stdout.split('\n')) {
      const line = rawLine.replace(/\r$/, '')
      if (line.startsWith('worktree ')) worktreePath = line.slice('worktree '.length)
      if (line === `branch refs/heads/${branch}` && worktreePath !== '') {
        throw new RouteError(400, 'git-branch-checked-out', 'the branch is checked out in another worktree', '', { branch, path: worktreePath })
      }
    }
  }
  const remote = upstream.includes('/') ? upstream.slice(0, upstream.indexOf('/')) : ''
  if (remote !== '' && remote !== '.') {
    const fetched = await runCommand('git', ['fetch', remote], root, { timeoutMs: GIT_NETWORK_TIMEOUT, env: GIT_ENV })
    if (fetched.code !== 0) throw gitFailure('fetch', fetched, { branch, remote })
  }
  const count = await runCommand('git', ['rev-list', '--left-right', '--count', `refs/heads/${branch}...${upstream}`], root)
  if (count.code !== 0) throw gitFailure('update-branch', count, { branch, upstream })
  const [aheadText, behindText] = count.stdout.trim().split(/\s+/)
  const ahead = Number(aheadText) || 0
  const behind = Number(behindText) || 0
  if (behind === 0) {
    return { updated: false, branch, upstream, ahead, behind, info: await gitInfo(root) }
  }
  const branchShaResult = await runCommand('git', ['rev-parse', `refs/heads/${branch}`], root)
  const upstreamShaResult = await runCommand('git', ['rev-parse', upstream], root)
  if (branchShaResult.code !== 0 || upstreamShaResult.code !== 0) {
    throw gitFailure('update-branch', branchShaResult.code !== 0 ? branchShaResult : upstreamShaResult, { branch, upstream })
  }
  const branchSha = branchShaResult.stdout.trim()
  const upstreamSha = upstreamShaResult.stdout.trim()
  const fromResult = await runCommand('git', ['rev-parse', '--short', branchSha], root)
  let target = upstream
  let merged = false
  if (ahead > 0) {
    // 本地也有提交：在临时合并结果里做一次真正的三方合并。只写树和提交对象，
    // 不切分支、不动工作区；有冲突则拒绝，交给用户签出后解决。
    const treeResult = await runCommand('git', ['merge-tree', '--write-tree', '--name-only', `refs/heads/${branch}`, upstream], root)
    if (treeResult.code === 1) {
      const files = treeResult.stdout.split('\n').slice(1).map((line) => line.trim()).filter((line) => line !== '')
      throw new RouteError(409, 'git-branch-update-conflicts', 'updating the branch produced conflicts', '', { branch, upstream, files })
    }
    if (treeResult.code !== 0) throw gitFailure('update-branch', treeResult, { branch, upstream })
    const tree = treeResult.stdout.split('\n').map((line) => line.trim()).find((line) => /^[0-9a-f]{40,64}$/.test(line))
    if (tree === undefined) throw new RouteError(500, 'git-branch-update-failed', 'merge-tree did not return a tree')
    const committed = await runCommand('git', [
      'commit-tree', tree, '-p', branchSha, '-p', upstreamSha,
      '-m', `Merge remote-tracking branch '${upstream}' into ${branch}`,
    ], root, { env: GIT_ENV })
    if (committed.code !== 0) throw gitFailure('update-branch', committed, { branch, upstream })
    target = committed.stdout.trim()
    merged = true
  }
  const updated = await runCommand('git', ['update-ref', `refs/heads/${branch}`, target, branchSha], root)
  if (updated.code !== 0) throw gitFailure('update-branch', updated, { branch, upstream })
  const toResult = await runCommand('git', ['rev-parse', '--short', target], root)
  return {
    updated: true,
    merged,
    branch,
    upstream,
    from: fromResult.stdout.trim(),
    to: toResult.stdout.trim(),
    ahead: 0,
    // 更新前落后的提交数：界面的「拉取 N 个提交」用的就是它（与 gitPull 一致）。
    behind,
    info: await gitInfo(root),
  }
}

/** 提交时选中的相对路径；拒绝绝对路径与 `..`。 */
function gitPathsOf(root, payload) {
  const asked = Array.isArray(payload?.paths) ? payload.paths.slice(0, MAX_GIT_FILES) : []
  const paths = []
  for (const item of asked) {
    const rel = safeRelativePath(item)
    if (rel === '' || paths.includes(rel)) continue
    assertWorkspacePath(root, rel)
    paths.push(rel)
  }
  return paths
}

/** 提交选中的文件。 */
async function gitCommit(root, payload) {
  const message = typeof payload?.message === 'string' ? payload.message.trim().slice(0, MAX_GIT_MESSAGE) : ''
  if (message === '') throw new RouteError(400, 'git-empty-message', 'a commit message is required')
  const paths = gitPathsOf(root, payload)
  if (paths.length === 0) throw new RouteError(400, 'git-no-paths', 'select at least one file')
  if (await gitMerging(root) || await gitRebasing(root)) {
    const marked = await gitConflictMarkerPaths(root, paths)
    if (marked.length > 0) {
      throw new RouteError(400, 'git-conflict-markers', 'conflict markers are still present', '', { paths: marked })
    }
  }
  const added = await runCommand('git', ['add', '-A', '--', ...paths], root)
  if (added.code !== 0) throw gitFailure('add', added)
  const args = ['commit', '-m', message]
  if (payload?.amend === true) args.push('--amend')
  args.push('--', ...paths)
  const result = await runCommand('git', args, root, { env: GIT_ENV })
  if (result.code !== 0) throw gitFailure('commit', result, { paths })
  const sha = await runCommand('git', ['rev-parse', '--short', 'HEAD'], root)
  const subject = await runCommand('git', ['log', '-1', '--pretty=format:%s'], root)
  return {
    sha: sha.stdout.trim(),
    subject: subject.stdout.trim(),
    files: paths.length,
    info: await gitInfo(root),
  }
}

/**
 * 回滚选中的未提交改动：工作区与暂存区都恢复到 HEAD。
 *
 * 未跟踪的文件/目录不在 HEAD 里，git restore 对它们无能为力，用 git clean
 * 删除；重命名要连旧路径一起恢复，否则暂存区会留下一个只删不加的旧路径。
 */
async function gitRollback(root, payload) {
  const paths = gitPathsOf(root, payload)
  if (paths.length === 0) throw new RouteError(400, 'git-no-paths', 'select at least one file')
  const statusResult = await runCommand('git', ['status', '--porcelain=v1', '-z', '--untracked-files=normal'], root)
  if (statusResult.code !== 0) throw gitFailure('rollback', statusResult)
  const changed = gitWorkspaceStatus(parseStatus(statusResult.stdout), await gitWorkspacePrefix(root))
  const byPath = new Map(changed.map((entry) => [entry.path, entry]))
  const missing = paths.filter((rel) => !byPath.has(rel))
  if (missing.length > 0) {
    throw new RouteError(400, 'git-rollback-stale', 'the selected files have no changes to roll back', '', { paths: missing })
  }
  const tracked = new Set()
  const untracked = []
  for (const rel of paths) {
    const entry = byPath.get(rel)
    if (entry.status === '??') {
      untracked.push(rel)
      continue
    }
    tracked.add(entry.path)
    if (typeof entry.oldPath === 'string' && entry.oldPath !== '') tracked.add(entry.oldPath)
  }
  if (tracked.size > 0) {
    const restored = await runCommand('git', ['restore', '--source=HEAD', '--staged', '--worktree', '--', ...tracked], root)
    if (restored.code !== 0) throw gitFailure('rollback', restored, { paths: [...tracked] })
  }
  if (untracked.length > 0) {
    const cleaned = await runCommand('git', ['clean', '-f', '-d', '--', ...untracked], root)
    if (cleaned.code !== 0) throw gitFailure('rollback', cleaned, { paths: untracked })
  }
  return { files: paths.length, paths, info: await gitInfo(root) }
}

/** 推送当前分支；没有上游时按「发布分支」处理。 */
async function gitPush(root, payload) {
  const info = await gitInfo(root)
  if (info.detached === true) {
    throw new RouteError(400, 'git-detached-head', 'a detached HEAD has no branch to push', '', { branch: '' })
  }
  // 分支菜单可以直接推送一个本地分支；不要求先切过去。
  const asked = typeof payload?.branch === 'string' && payload.branch.trim() !== '' ? payload.branch.trim() : ''
  if (asked !== '' && asked !== info.branch) {
    const target = await gitBranchName(root, asked)
    if (!(await gitHasRef(root, `refs/heads/${target}`))) {
      throw new RouteError(404, 'git-unknown-branch', 'no such local branch', '', { branch: target })
    }
    const upstreamResult = await runCommand('git', ['rev-parse', '--abbrev-ref', `${target}@{upstream}`], root)
    const upstream = upstreamResult.code === 0 ? upstreamResult.stdout.trim() : ''
    if (upstream === '' && payload?.setUpstream !== true) {
      throw new RouteError(400, 'git-no-upstream', 'the selected branch has no upstream branch', '', { branch: target, ahead: 0 })
    }
    let remote = ''
    let upstreamRef = ''
    if (upstream !== '') {
      // The upstream branch may have a different name than the local branch
      // (`feature/x` tracking `origin/review/x`). Read the configured remote and
      // ref so an explicit refspec pushes to that branch, not a same-named one.
      const tracking = await runCommand('git', [
        'for-each-ref', '--format=%(upstream:remotename)%09%(upstream:remoteref)', `refs/heads/${target}`,
      ], root)
      if (tracking.code === 0) {
        const [trackedRemote, trackedRef] = tracking.stdout.trim().split('\t')
        remote = trackedRemote ?? ''
        upstreamRef = trackedRef ?? ''
      }
    }
    if (remote === '') {
      const remotes = await runCommand('git', ['remote'], root)
      const names = remotes.stdout.split('\n').map((line) => line.trim()).filter((line) => line !== '')
      if (names.length === 0) throw new RouteError(400, 'git-no-remote', 'the repository has no remote')
      remote = names.includes('origin') ? 'origin' : names[0]
    }
    const args = upstream === ''
      ? ['push', '-u', remote, target]
      : (upstreamRef === '' ? ['push', remote, target] : ['push', remote, `${target}:${upstreamRef}`])
    const result = await runCommand('git', args, root, { timeoutMs: GIT_NETWORK_TIMEOUT, env: GIT_ENV })
    if (result.code !== 0) throw gitFailure('push', result, { branch: target, remote, publishing: upstream === '' })
    return {
      published: upstream === '',
      branch: target,
      remote,
      output: `${result.stdout}${result.stderr}`.trim(),
      info: await gitInfo(root),
    }
  }
  if (info.upstream === '') {
    if (payload?.setUpstream !== true) {
      throw new RouteError(400, 'git-no-upstream', 'the current branch has no upstream branch', '', {
        branch: info.branch,
        ahead: info.ahead,
      })
    }
    const remotes = await runCommand('git', ['remote'], root)
    const names = remotes.stdout.split('\n').map((line) => line.trim()).filter((line) => line !== '')
    if (names.length === 0) throw new RouteError(400, 'git-no-remote', 'the repository has no remote')
    const remote = names.includes('origin') ? 'origin' : names[0]
    const result = await runCommand('git', ['push', '-u', remote, info.branch], root, {
      timeoutMs: GIT_NETWORK_TIMEOUT,
      env: GIT_ENV,
    })
    if (result.code !== 0) throw gitFailure('push', result, { branch: info.branch, remote, publishing: true })
    return {
      published: true,
      branch: info.branch,
      remote,
      output: `${result.stdout}${result.stderr}`.trim(),
      info: await gitInfo(root),
    }
  }
  const result = await runCommand('git', ['push'], root, { timeoutMs: GIT_NETWORK_TIMEOUT, env: GIT_ENV })
  if (result.code !== 0) throw gitFailure('push', result, { branch: info.branch, upstream: info.upstream })
  return {
    published: false,
    branch: info.branch,
    remote: '',
    output: `${result.stdout}${result.stderr}`.trim(),
    info: await gitInfo(root),
  }
}

/** 先获取远端再合并：更新对话框打开时用它把 ahead/behind 读准。 */
async function gitFetch(root) {
  const result = await runCommand('git', ['fetch', '--prune'], root, {
    timeoutMs: GIT_NETWORK_TIMEOUT,
    env: GIT_ENV,
  })
  if (result.code !== 0) throw gitFailure('fetch', result)
  return {
    output: `${result.stdout}${result.stderr}`.trim(),
    info: await gitInfo(root),
  }
}

/** 更新当前分支（默认合并，可要求变基）。 */
async function gitPull(root, payload) {
  const info = await gitInfo(root)
  if (info.detached === true) {
    throw new RouteError(400, 'git-detached-head', 'a detached HEAD cannot be updated', '', { branch: '' })
  }
  if (info.upstream === '') {
    throw new RouteError(400, 'git-no-upstream', 'the current branch has no upstream branch', '', {
      branch: info.branch,
    })
  }
  const strategy = payload?.strategy === 'rebase' ? 'rebase' : 'merge'
  const args = strategy === 'rebase' ? ['pull', '--rebase'] : ['pull', '--no-rebase']
  const result = await runCommand('git', args, root, { timeoutMs: GIT_NETWORK_TIMEOUT, env: GIT_ENV })
  if (result.code !== 0) {
    throw gitFailure('pull', result, {
      branch: info.branch,
      strategy,
      merging: await gitMerging(root),
      rebasing: await gitRebasing(root),
    })
  }
  return {
    strategy,
    branch: info.branch,
    behind: info.behind,
    output: `${result.stdout}${result.stderr}`.trim(),
    info: await gitInfo(root),
  }
}

/** 切到另一个分支；远端分支会自动建一个跟踪它的本地分支。 */
async function gitSwitch(root, payload) {
  const name = await gitBranchName(root, payload?.name)
  if (await gitHasRef(root, `refs/heads/${name}`)) {
    const info = await gitInfo(root)
    if (info.branch === name) return { branch: name, info }
    const result = await runCommand('git', ['checkout', name], root, { env: GIT_ENV })
    if (result.code !== 0) throw gitFailure('switch', result, { name })
    return { branch: name, info: await gitInfo(root) }
  }
  if (!(await gitHasRef(root, `refs/remotes/${name}`))) {
    throw new RouteError(400, 'git-unknown-branch', 'the branch does not exist', '', { name })
  }
  const short = name.split('/').slice(1).join('/')
  if (short === '') throw new RouteError(400, 'git-unknown-branch', 'the branch does not exist', '', { name })
  if (await gitHasRef(root, `refs/heads/${short}`)) {
    const result = await runCommand('git', ['checkout', short], root, { env: GIT_ENV })
    if (result.code !== 0) throw gitFailure('switch', result, { name })
    return { branch: short, info: await gitInfo(root) }
  }
  const result = await runCommand('git', ['checkout', '-b', short, '--track', name], root, { env: GIT_ENV })
  if (result.code !== 0) throw gitFailure('switch', result, { name })
  return { branch: short, info: await gitInfo(root) }
}

/** 新建分支，可选是否切过去。 */
async function gitCreateBranch(root, payload) {
  const name = await gitBranchName(root, payload?.name)
  if (await gitHasRef(root, `refs/heads/${name}`)) {
    throw new RouteError(400, 'git-branch-exists', 'the branch already exists', '', { name })
  }
  const checkout = payload?.checkout !== false
  const result = checkout
    ? await runCommand('git', ['checkout', '-b', name], root, { env: GIT_ENV })
    : await runCommand('git', ['branch', name], root, { env: GIT_ENV })
  if (result.code !== 0) throw gitFailure('create-branch', result, { name })
  return { branch: name, checkout, info: await gitInfo(root) }
}

/** 把一个本地或远端分支合进当前分支。 */
async function gitMerge(root, payload) {
  const name = await gitBranchName(root, payload?.name)
  const info = await gitInfo(root)
  if (info.detached === true) {
    throw new RouteError(400, 'git-detached-head', 'a detached HEAD cannot be merged into', '', { name })
  }
  if (name === info.branch) {
    throw new RouteError(400, 'git-same-branch', 'cannot merge a branch into itself', '', { name })
  }
  const exists = (await gitHasRef(root, `refs/heads/${name}`))
    || (await gitHasRef(root, `refs/remotes/${name}`))
  if (!exists) throw new RouteError(400, 'git-unknown-branch', 'the branch does not exist', '', { name })
  const result = await runCommand('git', ['merge', '--no-edit', name], root, { timeoutMs: 120000, env: GIT_ENV })
  if (result.code !== 0) {
    throw gitFailure('merge', result, { name, merging: await gitMerging(root), rebasing: await gitRebasing(root) })
  }
  return { merged: name, info: await gitInfo(root) }
}

/** 中止进行中的合并或变基。 */
async function gitAbortMerge(root) {
  if (await gitMerging(root)) {
    const result = await runCommand('git', ['merge', '--abort'], root, { env: GIT_ENV })
    if (result.code !== 0) throw gitFailure('abort-merge', result)
    return { aborted: 'merge', info: await gitInfo(root) }
  }
  if (await gitRebasing(root)) {
    const result = await runCommand('git', ['rebase', '--abort'], root, { env: GIT_ENV })
    if (result.code !== 0) throw gitFailure('abort-merge', result)
    return { aborted: 'rebase', info: await gitInfo(root) }
  }
  throw new RouteError(400, 'git-no-merge', 'no merge or rebase is in progress')
}

/** 未合并文件列表（「解决冲突」对话框读它）。 */
async function gitConflicts(root) {
  const result = await runCommand('git', ['status', '--porcelain=v1', '-z', '--untracked-files=no'], root)
  if (result.code !== 0) {
    throw new RouteError(500, 'git-status-failed', result.stderr.trim() || 'git status failed')
  }
  const files = gitWorkspaceStatus(parseStatus(result.stdout), await gitWorkspacePrefix(root))
    .filter((entry) => UNMERGED_STATUSES.has(entry.status))
  return {
    files,
    total: files.length,
    merging: await gitMerging(root),
    rebasing: await gitRebasing(root),
  }
}

/**
 * 一个冲突文件的三份内容与冲突块。
 *
 * 三份文本取自索引的 stage 1/2/3（基线 / 本地 / 远程），工作文件里的冲突
 * 标记单独解析；这样即使文件里留着上一次的标记，也能给界面准确的三栏。
 * 二进制或过大的文件返回标记而不返回正文，界面改为整文件选边。
 */
async function gitConflict(root, payload) {
  const rel = safeRelativePath(payload?.path)
  assertWorkspacePath(root, rel)
  if (rel === '') throw new RouteError(400, 'invalid-arguments', 'path is required')
  const unmerged = await runCommand('git', ['ls-files', '-u', '--', rel], root)
  if (unmerged.code !== 0 || unmerged.stdout.trim() === '') {
    return { resolved: true, path: rel }
  }
  const prefix = await gitWorkspacePrefix(root)
  const indexPath = prefix === '' ? rel : `${prefix}/${rel}`
  const stage = async (number) => {
    const result = await runCommand('git', ['show', `:${number}:${indexPath}`], root)
    return result.code === 0 ? result.stdout : null
  }
  const stageSize = async (number) => {
    const result = await runCommand('git', ['cat-file', '-s', `:${number}:${indexPath}`], root)
    return result.code === 0 ? Number(result.stdout.trim()) || 0 : 0
  }
  let workSize = 0
  try {
    workSize = statSync(join(root, rel)).size
  } catch (error) {
    void error
  }
  const totalStageSize = (await Promise.all([1, 2, 3].map(stageSize))).reduce((sum, size) => sum + size, 0)
  if (totalStageSize + workSize > MAX_CONFLICT_BYTES) {
    // Do not read three copies of an oversized file just to discard the text
    // after the fact; the client only needs the flag for this branch.
    return { resolved: false, path: rel, binary: false, tooLarge: true, segments: [] }
  }
  const base = await stage(1)
  const ours = await stage(2)
  const theirs = await stage(3)
  let result = ''
  try {
    result = readFileSync(join(root, rel), 'utf8')
  } catch {
    result = ''
  }
  const parts = [base, ours, theirs, result].filter((value) => typeof value === 'string')
  const bytes = parts.reduce((sum, value) => sum + Buffer.byteLength(value), 0)
  const binary = parts.some((value) => value.includes('\u0000'))
  const tooLarge = bytes > MAX_CONFLICT_BYTES
  if (binary || tooLarge) {
    return {
      resolved: false,
      path: rel,
      binary,
      tooLarge,
      segments: [],
    }
  }
  const segments = parseConflictMarkers(result)
  const oursAll = ours === null ? [] : ours.split('\n')
  const theirsAll = theirs === null ? [] : theirs.split('\n')
  let oursCursor = 0
  let theirsCursor = 0
  for (const segment of segments) {
    if (segment.type !== 'conflict') continue
    const oursRange = findLineRange(oursAll, segment.oursLines, oursCursor)
    if (oursRange !== undefined) {
      segment.oursRange = oursRange
      oursCursor = oursRange.end
    }
    const theirsRange = findLineRange(theirsAll, segment.theirsLines, theirsCursor)
    if (theirsRange !== undefined) {
      segment.theirsRange = theirsRange
      theirsCursor = theirsRange.end
    }
  }
  return {
    resolved: false,
    path: rel,
    binary: false,
    tooLarge: false,
    ours,
    base,
    theirs,
    result,
    segments,
  }
}

/** 写回解决后的内容，并把文件标记为已解决。 */
async function gitResolve(root, payload) {
  const rel = safeRelativePath(payload?.path)
  assertWorkspacePath(root, rel)
  if (rel === '') throw new RouteError(400, 'invalid-arguments', 'path is required')
  if (typeof payload?.text !== 'string') {
    throw new RouteError(400, 'invalid-arguments', 'resolved text is required')
  }
  if (payload.text.length > MAX_CONFLICT_BYTES) {
    throw new RouteError(400, 'git-file-too-large', 'the resolved file is too large')
  }
  try {
    writeFileSync(join(root, rel), payload.text)
  } catch {
    throw new RouteError(400, 'write-failed', 'cannot write the resolved file')
  }
  const added = await runCommand('git', ['add', '--', rel], root, { env: GIT_ENV })
  if (added.code !== 0) throw gitFailure('add', added, { path: rel })
  return {
    path: rel,
    remaining: await gitUnmergedCount(root),
    info: await gitInfo(root),
  }
}

/** 二进制或整文件级的解决：直接用本地或远程那一版。 */
async function gitResolveSide(root, payload) {
  const rel = safeRelativePath(payload?.path)
  if (rel === '') throw new RouteError(400, 'invalid-arguments', 'path is required')
  assertWorkspacePath(root, rel)
  const side = payload?.side === 'theirs' ? 'theirs' : payload?.side === 'ours' ? 'ours' : ''
  if (side === '') throw new RouteError(400, 'invalid-arguments', 'side must be ours or theirs')
  const checkout = await runCommand('git', ['checkout', `--${side}`, '--', rel], root, { env: GIT_ENV })
  if (checkout.code !== 0) throw gitFailure('checkout', checkout, { path: rel, side })
  const added = await runCommand('git', ['add', '--', rel], root, { env: GIT_ENV })
  if (added.code !== 0) throw gitFailure('add', added, { path: rel, side })
  return {
    path: rel,
    side,
    remaining: await gitUnmergedCount(root),
    info: await gitInfo(root),
  }
}

/**
 * 当前合并/变基里改动的文件，是否还留着 `<<<<<<<` / `>>>>>>>` 冲突标记。
 *
 * `git ls-files -u` 只能发现「未 add」的冲突；用户一旦 `git add` 了带标记的
 * 文件，索引就会把它当作已解决，`git commit` 也会照单全收。这里只看这次
 * 暂存 diff 的新增行，既能看到未解决的标记，也不会把文档里早就存在的
 * `<<<<<<<` 示例当成冲突。
 */
async function gitConflictMarkerPaths(root, paths) {
  const marked = []
  for (const rel of paths.slice(0, MAX_GIT_FILES)) {
    if (rel === '' || rel.includes('\0')) continue
    const absolute = join(root, rel)
    if (!insideRoot(root, absolute)) continue
    const diff = await runCommand('git', ['diff', '--cached', '--unified=0', '--no-color', '--', rel], root)
    if (diff.code !== 0) continue
    if (/^\+<<<<<<< /m.test(diff.stdout) && /^\+>>>>>>> /m.test(diff.stdout)) marked.push(rel)
  }
  return marked
}

/** 合并/变基期间改动过的路径（暂存与未暂存都算）。 */
async function gitMergeTouchedPaths(root) {
  const paths = new Set()
  for (const args of [['diff', '--cached', '--name-only', '--relative', '-z'], ['diff', '--name-only', '--relative', '-z']]) {
    const result = await runCommand('git', args, root)
    if (result.code !== 0) continue
    for (const field of result.stdout.split('\0')) {
      if (field !== '') paths.add(field)
    }
  }
  return [...paths]
}

/** 所有冲突解决后完成合并，或让变基继续。 */
async function gitCompleteMerge(root) {
  const remaining = await gitUnmergedCount(root)
  if (remaining > 0) {
    throw new RouteError(400, 'git-unresolved', 'there are still unresolved conflicts', '', { remaining })
  }
  if (await gitMerging(root) || await gitRebasing(root)) {
    const marked = await gitConflictMarkerPaths(root, await gitMergeTouchedPaths(root))
    if (marked.length > 0) {
      throw new RouteError(400, 'git-conflict-markers', 'conflict markers are still present', '', { paths: marked })
    }
  }
  if (await gitMerging(root)) {
    const commit = await runCommand('git', ['commit', '--no-edit'], root, { env: GIT_ENV })
    if (commit.code !== 0) throw gitFailure('commit', commit)
    return { completed: 'merge', info: await gitInfo(root) }
  }
  if (await gitRebasing(root)) {
    const rebase = await runCommand('git', ['rebase', '--continue'], root, { env: GIT_ENV })
    if (rebase.code !== 0) throw gitFailure('rebase', rebase)
    return { completed: 'rebase', info: await gitInfo(root) }
  }
  throw new RouteError(400, 'git-nothing-to-finish', 'no merge or rebase is in progress')
}

/**
 * One git action.
 *
 * `info` answers without touching anything; every other action rewrites refs or
 * the working tree and is therefore refused for a read-only Session by the
 * route guard before it gets here.
 */
async function gitCommandNow(payload) {
  const { root } = scopeOf(payload)
  const action = typeof payload?.action === 'string' && payload.action !== '' ? payload.action : 'info'
  if (action === 'info') return gitInfo(root)
  const repo = await runCommand('git', ['rev-parse', '--show-toplevel'], root)
  if (repo.code !== 0) {
    throw new RouteError(400, 'not-a-repository', 'the workspace is not a git repository')
  }
  switch (action) {
    case 'fetch':
      return gitFetch(root)
    case 'conflicts':
      return gitConflicts(root)
    case 'history':
      return gitHistory(root, payload)
    case 'commit-detail':
      return gitCommitDetail(root, payload)
    case 'conflict':
      return gitConflict(root, payload)
    case 'resolve':
      return gitResolve(root, payload)
    case 'resolve-side':
      return gitResolveSide(root, payload)
    case 'complete-merge':
      return gitCompleteMerge(root)
    case 'pull':
      return gitPull(root, payload)
    case 'push':
      return gitPush(root, payload)
    case 'commit':
      return gitCommit(root, payload)
    case 'rollback':
      return gitRollback(root, payload)
    case 'create-branch':
      return gitCreateBranch(root, payload)
    case 'switch':
      return gitSwitch(root, payload)
    case 'update-branch':
      return gitUpdateBranch(root, payload)
    case 'merge':
      return gitMerge(root, payload)
    case 'abort-merge':
      return gitAbortMerge(root)
    default:
      throw new RouteError(400, 'invalid-action', 'unknown git action')
  }
}

/** Serialize every git write for one workspace; read actions stay unblocked. */
export async function gitCommand(payload) {
  const { root } = scopeOf(payload)
  const action = typeof payload?.action === 'string' && payload.action !== '' ? payload.action : 'info'
  if (GIT_READ_ACTIONS.has(action)) return gitCommandNow(payload)
  const previous = gitWriteQueues.get(root) ?? Promise.resolve()
  let release
  const gate = new Promise((resolve) => { release = resolve })
  const queued = previous.then(() => gate)
  gitWriteQueues.set(root, queued)
  await previous
  try {
    return await gitCommandNow(payload)
  } finally {
    release()
    if (gitWriteQueues.get(root) === queued) gitWriteQueues.delete(root)
  }
}

/** The text of one workspace file, for the tree's copy action. */
export function fileText(payload) {
  const { root, rel } = scopeOf(payload)
  if (rel === '') throw new RouteError(400, 'invalid-arguments', 'path is required')
  let text
  try {
    const file = join(root, rel)
    if (statSync(file).size <= MAX_COPY_CHARS * 4) {
      text = readFileSync(file, 'utf8')
    } else {
      // Read at most enough UTF-8 bytes to fill the character budget instead
      // of loading a multi-megabyte file only to slice it afterwards.
      const fd = openSync(file, 'r')
      try {
        const buffer = Buffer.alloc(MAX_COPY_CHARS * 4)
        const read = readSync(fd, buffer, 0, buffer.length, 0)
        text = buffer.toString('utf8', 0, read)
      } finally {
        closeSync(fd)
      }
    }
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

export function grepFallback(payload, signal) {
  const query = typeof payload?.query === 'string' ? payload.query.trim() : ''
  const root = typeof payload?.workspaceRoot === 'string' ? payload.workspaceRoot : ''
  if (query === '' || root === '' || signal?.aborted === true) return { matches: [], truncated: false }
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
  assertWorkspacePath(root, relScope)
  const start = relScope === '' ? root : `${root}/${relScope}`
  const matches = []
  const seen = new Set()
  let files = 0
  let truncated = false
  const scanFile = (absolute) => {
    if (signal?.aborted === true) return
    // 目录里的符号链接可能指向工作区外，逐个真实路径再确认一次。
    if (!insideRoot(root, absolute)) return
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
      if (signal?.aborted === true) return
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
    if (signal?.aborted === true || truncated || files >= GREP_FALLBACK_MAX_FILES || depth > 16) return
    let entries = []
    try {
      entries = readdirSync(directory, { withFileTypes: true })
    } catch (error) {
      void error
      return
    }
    for (const entry of entries) {
      if (signal?.aborted === true || truncated) return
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

function grepWorkspace(payload, signal) {
  if (signal?.aborted === true) return Promise.resolve({ matches: [], truncated: false })
  const binary = resolveRipgrep()
  if (binary === undefined) {
    logEvent('warn', 'grep', 'ripgrep not found; falling back to a Node scan')
    return grepFallback(payload, signal)
  }
  const query = typeof payload?.query === 'string' ? payload.query.trim() : ''
  if (query === '') throw new RouteError(400, 'query-required', 'query is required')
  const root = typeof payload?.workspaceRoot === 'string' ? payload.workspaceRoot : ''
  if (root === '') throw new RouteError(400, 'invalid-arguments', 'workspaceRoot is required')
  // Optional scope: one workspace-relative file or directory. Anything that
  // escapes the workspace is refused rather than resolved.
  const relScope = safeRelativePath(payload?.path)
  assertWorkspacePath(root, relScope)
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
    let abortListener
    const finish = (failure, fallback) => {
      if (settled) return
      settled = true
      if (abortListener !== undefined) signal?.removeEventListener('abort', abortListener)
      if (failure !== undefined) reject(failure)
      else resolve(fallback ?? { matches, truncated: matches.length >= MAX_GREP_MATCHES })
    }
    if (signal !== undefined) {
      abortListener = () => {
        if (settled) return
        try {
          child.kill('SIGTERM')
        } catch (error) {
          void error
        }
        finish(undefined, { matches, truncated: true })
      }
      if (signal.aborted) abortListener()
      else signal.addEventListener('abort', abortListener, { once: true })
    }
    child.stderr.setEncoding('utf8')
    child.stderr.on('data', (chunk) => {
      if (stderr.length < 4096) stderr += chunk
    })
    child.stdout.setEncoding('utf8')
    child.stdout.on('data', (chunk) => {
      if (settled) return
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
      finish(undefined, grepFallback(payload, signal))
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
        finish(undefined, grepFallback(payload, signal))
      }
    })
  })
}

/** Largest JSON request body accepted; `/dsh-ide/kinds` sends a directory of paths. */
const MAX_BODY_BYTES = 64 * 1024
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
      const etag = `"${createHash('sha256').update(body).digest('base64url').slice(0, 24)}"`
      if (request.headers?.['if-none-match'] === etag) {
        response.statusCode = 304
        response.setHeader('etag', etag)
        response.end()
        return
      }
      response.statusCode = 200
      response.setHeader('content-type', 'text/css; charset=utf-8')
      response.setHeader('cache-control', 'no-cache')
      response.setHeader('etag', etag)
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
 * Compare two semantic versions (`0.0.1` < `0.0.2`, `1.0.0-rc.1` < `1.0.0`).
 *
 * Build metadata is ignored, prerelease identifiers follow SemVer precedence,
 * and an unparseable version sorts below a valid one. Returns <0, 0 or >0 like
 * a sort comparator.
 */
export function compareLspVersions(left, right) {
  const parse = (value) => {
    let text = String(value ?? '').trim()
    if (text.startsWith('v')) text = text.slice(1)
    text = text.split('+')[0]
    const dash = text.indexOf('-')
    const coreText = dash < 0 ? text : text.slice(0, dash)
    const preText = dash < 0 ? '' : text.slice(dash + 1)
    if (coreText === '') return null
    const core = coreText.split('.')
    if (core.length > 3 || core.some((part) => !/^\d+$/.test(part))) return null
    while (core.length < 3) core.push('0')
    const pre = preText === '' ? [] : preText.split('.').map((part) => (/^\d+$/.test(part) ? Number(part) : part))
    return { core: core.map(Number), pre }
  }
  const a = parse(left)
  const b = parse(right)
  if (a === null || b === null) return a === null ? (b === null ? 0 : -1) : 1
  for (let index = 0; index < 3; index += 1) {
    if (a.core[index] !== b.core[index]) return a.core[index] < b.core[index] ? -1 : 1
  }
  if (a.pre.length === 0 || b.pre.length === 0) {
    if (a.pre.length === b.pre.length) return 0
    return a.pre.length === 0 ? 1 : -1
  }
  for (let index = 0; index < Math.max(a.pre.length, b.pre.length); index += 1) {
    const x = a.pre[index]
    const y = b.pre[index]
    if (x === undefined) return -1
    if (y === undefined) return 1
    if (x === y) continue
    if (typeof x === 'number' && typeof y === 'number') return x < y ? -1 : 1
    if (typeof x === 'number') return -1
    if (typeof y === 'number') return 1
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

/**
 * Quote arguments for a shell-spawned command on Windows.
 *
 * Node joins `argv` into one command line when `shell: true`; without quotes a
 * prefix or cache path such as `C:\Users\John Doe\…` would split into several
 * arguments. Every token is quoted, and embedded quotes are doubled the way
 * `cmd.exe` expects.
 */
export function shellArgv(command, argv, needsShell = platform.needsShell(command)) {
  if (needsShell !== true) return [...argv]
  return argv.map((value) => `"${String(value ?? '').replace(/"/g, '""')}"`)
}

function runNpmCommand(command, argv, timeoutMs) {
  return new Promise((resolve) => {
    let child
    try {
      const needsShell = platform.needsShell(command)
      // `shell: true` joins argv into one command line on Windows, where the
      // paths we pass (`--prefix`, `--cache`) may contain spaces or `&`.
      child = spawn(command, shellArgv(command, argv, needsShell), {
        stdio: ['ignore', 'pipe', 'pipe'],
        shell: needsShell,
      })
    } catch (error) {
      resolve({ code: -1, output: String(error?.message ?? error) })
      return
    }
    let output = ''
    let settled = false
    let timer
    const finish = (result) => {
      if (settled) return
      settled = true
      if (timer !== undefined) clearTimeout(timer)
      resolve(result)
    }
    timer = setTimeout(() => {
      try {
        child.kill('SIGTERM')
        child.stdout?.destroy()
        child.stderr?.destroy()
      } catch (error) {
        void error
      }
      finish({ code: -1, output, timedOut: true })
    }, timeoutMs)
    const collect = (chunk) => {
      if (settled) return
      output += String(chunk)
      if (output.length > 20000) output = output.slice(-20000)
    }
    child.stdout.on('data', collect)
    child.stderr.on('data', collect)
    child.on('error', (error) => {
      finish({ code: -1, output: String(error?.message ?? error) })
    })
    child.on('close', (code) => {
      finish({ code: typeof code === 'number' ? code : -1, output })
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
    // Parsers are loaded with ESM import caching; invalidate them so the next
    // symbols route loads the newly installed version instead of staying
    // "unavailable" or using the old parser until a full restart.
    symbolsModulePromises.delete(LSP_PACKAGE)
    symbolsCache.clear()
    globalNpmRootPromise = undefined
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

/**
 * `sourceJarBudget` is a `dsh-lsp-java` initialization option, configured by
 * `dsh-lsp-stdio` in the profile. Read and edit that live entry through the
 * config editor instead of rewriting the user's profile file by hand.
 */
const LSP_STDIO_PACKAGE = '@deepseek-ai/dsh-lsp-stdio'
export const LSP_SOURCE_JAR_BUDGET_DEFAULT = 3000
const LSP_SOURCE_JAR_BUDGET_MIN = 100
const LSP_SOURCE_JAR_BUDGET_MAX = 20000

/** The Java server id in an lsp-stdio `servers` map (usually `java`). */
function lspJavaServerKey(servers) {
  if (servers === null || typeof servers !== 'object') return ''
  if (Object.hasOwn(servers, 'java')) return 'java'
  for (const [key, value] of Object.entries(servers)) {
    if (value?.extensionToLanguage?.['.java'] === 'java') return key
  }
  return ''
}

/** The live dsh-lsp-stdio loader entry, when the profile has one. */
function lspStdioEditorEntry(editor) {
  if (editor === undefined || editor === null || typeof editor.entries !== 'function') return undefined
  let rows
  try {
    rows = editor.entries()
  } catch (error) {
    void error
    return undefined
  }
  if (!Array.isArray(rows)) return undefined
  const candidates = rows.filter((entry) => entry?.options?.name === LSP_STDIO_PACKAGE)
  return candidates.find((entry) => lspJavaServerKey(entry?.options?.config?.servers) !== '') ?? candidates[0]
}

/** Current source-jar budget and whether this DSH can persist it. */
function lspSourceJarBudgetStatus(editor) {
  const base = {
    editable: false,
    budget: LSP_SOURCE_JAR_BUDGET_DEFAULT,
    defaultValue: LSP_SOURCE_JAR_BUDGET_DEFAULT,
    min: LSP_SOURCE_JAR_BUDGET_MIN,
    max: LSP_SOURCE_JAR_BUDGET_MAX,
    reason: '',
  }
  if (editor === undefined || editor === null || typeof editor.entries !== 'function' || typeof editor.edit !== 'function') {
    return { ...base, reason: 'config-editor-unavailable' }
  }
  const entry = lspStdioEditorEntry(editor)
  if (entry === undefined) return { ...base, reason: 'lsp-stdio-missing' }
  const config = entry.options?.config ?? entry.fiber?.effectiveConfig ?? {}
  const key = lspJavaServerKey(config?.servers)
  if (key === '') return { ...base, reason: 'java-lsp-missing' }
  const raw = config.servers[key]?.initializationOptions?.sourceJarBudget
  const parsed = Number(raw)
  return {
    ...base,
    editable: true,
    configured: raw !== undefined,
    budget: Number.isInteger(parsed) && parsed > 0 ? parsed : LSP_SOURCE_JAR_BUDGET_DEFAULT,
  }
}

/** `get` reads the effective value; `set` writes it through DSH's config editor. */
export async function lspSourceJarBudgetCommand(ctx, payload) {
  let editor
  try {
    editor = ctx.get('configEditor')
  } catch (error) {
    void error
    editor = undefined
  }
  const status = lspSourceJarBudgetStatus(editor)
  if (payload?.action !== 'set') return status
  if (status.editable !== true) {
    throw new RouteError(409, 'lsp-budget-unavailable', `the DSH config editor cannot change sourceJarBudget (${status.reason})`, '', { reason: status.reason })
  }
  const requested = Number(payload?.budget)
  if (!Number.isFinite(requested) || requested <= 0) {
    throw new RouteError(400, 'invalid-budget', 'sourceJarBudget must be a positive number')
  }
  const budget = Math.min(LSP_SOURCE_JAR_BUDGET_MAX, Math.max(LSP_SOURCE_JAR_BUDGET_MIN, Math.round(requested)))
  if (budget === status.budget) return { ...status, changed: false }
  const entry = lspStdioEditorEntry(editor)
  try {
    await editor.edit(entry, (current, inherited) => {
      const base = current !== null && typeof current === 'object' ? current : {}
      const servers = base.servers ?? inherited?.servers ?? {}
      const key = lspJavaServerKey(servers)
      if (key === '') throw new Error('no Java language server is configured in dsh-lsp-stdio')
      const java = servers[key] !== null && typeof servers[key] === 'object' ? servers[key] : {}
      const options = java.initializationOptions !== null && typeof java.initializationOptions === 'object'
        ? java.initializationOptions
        : {}
      return {
        ...base,
        servers: {
          ...servers,
          [key]: {
            ...java,
            initializationOptions: { ...options, sourceJarBudget: budget },
          },
        },
      }
    })
  } catch (error) {
    throw new RouteError(409, 'lsp-budget-save-failed', error?.message ?? String(error))
  }
  return { ...status, budget, configured: true, changed: true }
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
  let queryPath = filePath
  if (platform.isAbsolutePath(filePath)) {
    if (!insideRoot(workspaceRoot, filePath)) {
      throw new RouteError(403, 'path-outside-workspace', 'filePath must stay inside the workspace')
    }
  } else {
    // A relative filePath must be resolved against the workspace, not left for
    // the language server to resolve against an arbitrary process cwd.
    const relativeFile = safeRelativePath(filePath)
    if (relativeFile === '') throw new RouteError(400, 'invalid-arguments', 'filePath is required')
    assertWorkspacePath(workspaceRoot, relativeFile)
    queryPath = `${workspaceRoot.replace(/[\\/]+$/, '')}/${relativeFile}`
  }
  if (Array.isArray(payload?.positions)) {
    return queryDefinitionBatch(ctx, payload, workspaceRoot, queryPath)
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
    result = await lsp.query({ operation, filePath: platform.toNative(queryPath), position, workspaceRoot })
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

/** How many goToDefinition positions one call-chain request may carry. */
const MAX_BATCH_DEFINITIONS = 400
/** Per-workspace in-process dsh-lsp-java services; keep only recently used ones. */
const javaDefinitionServices = new Map()
const JAVA_DEFINITION_SERVICES = 2

/**
 * A plugin-owned dsh-lsp-java service for one workspace.
 *
 * `ctx.lsp` 的 stdio provider 对同一个工作区的查询是严格串行的。调用链一次要问
 * 上百个 goToDefinition，串行时 dsh-lsp-java 每次都会重新刷新 1000+ 个 Java 文件
 * 的索引，光这一项就要 2 秒左右。这里复用 dsh-lsp-java 自己的 service，并发调用
 * definition；它内部的 refreshFromDisk 会把并发请求合并到同一轮刷新，实测 136 个
 * 位置从 2 秒多降到几十毫秒。普通单次导航仍然走 ctx.lsp，这里只服务批量定义。
 */
function javaDefinitionService(rootPath) {
  const cached = javaDefinitionServices.get(rootPath)
  if (cached !== undefined) {
    javaDefinitionServices.delete(rootPath)
    javaDefinitionServices.set(rootPath, cached)
    return cached
  }
  const pending = (async () => {
    const dir = await packageDirectoryOf('dsh-lsp-java')
    if (dir === '') return null
    const serviceFile = join(dir, 'src', 'service.mjs')
    const configFile = join(dir, 'src', 'config.mjs')
    if (!existsSync(serviceFile) || !existsSync(configFile)) return null
    const [serviceModule, configModule] = await Promise.all([
      import(pathToFileURL(serviceFile).href),
      import(pathToFileURL(configFile).href),
    ])
    if (typeof serviceModule.createService !== 'function'
      || typeof configModule.normalizeOptions !== 'function'
      || typeof configModule.indexDirFor !== 'function') return null
    const rootUri = pathToFileURL(rootPath).href
    const config = configModule.normalizeOptions(undefined)
    const indexDir = configModule.indexDirFor(config, rootPath, rootUri)
    const service = serviceModule.createService({
      rootPath,
      rootUri,
      indexDir,
      config,
      documents: { get: () => undefined },
    })
    await service.warmUp()
    return service
  })().catch((error) => {
    logEvent('warn', 'lsp-batch', 'cannot load the in-process Java definition service', {
      message: error instanceof Error ? error.message : String(error),
    })
    return null
  })
  javaDefinitionServices.set(rootPath, pending)
  while (javaDefinitionServices.size > JAVA_DEFINITION_SERVICES) {
    const oldest = javaDefinitionServices.keys().next()
    if (oldest.done === true) break
    const evicted = javaDefinitionServices.get(oldest.value)
    javaDefinitionServices.delete(oldest.value)
    void evicted?.then((service) => service?.dispose?.()).catch(() => {})
  }
  return pending
}

/** Normalize raw LSP Locations the same way the single-query route does. */
function definitionLocations(workspaceRoot, raw) {
  return (Array.isArray(raw) ? raw : []).map((location) => {
    const absolute = uriToPath(location?.uri)
    const start = location?.range?.start
    if (absolute === undefined || start === undefined) return null
    return {
      path: platform.toPosix(relativize(workspaceRoot, absolute)),
      uri: location.uri,
      line: start.line + 1,
      character: start.character,
    }
  }).filter((location) => location !== null && typeof location.path === 'string' && location.path !== '')
}

/** Batch `goToDefinition` for one file using the language server's shared index. */
async function queryDefinitionBatch(ctx, payload, workspaceRoot, queryPath) {
  if (payload?.operation !== 'goToDefinition') {
    throw new RouteError(400, 'invalid-operation', 'only goToDefinition supports positions batching')
  }
  if (symbolPackageOf(queryPath) !== 'dsh-lsp-java') {
    throw new RouteError(400, 'unsupported-batch-language', 'definition batching currently supports Java only')
  }
  if (payload.positions.length === 0 || payload.positions.length > MAX_BATCH_DEFINITIONS) {
    throw new RouteError(400, 'invalid-arguments', `positions must contain 1-${MAX_BATCH_DEFINITIONS} entries`)
  }
  const positions = payload.positions.map((position) => {
    const line = Number(position?.line)
    const character = Number(position?.character)
    return {
      line: Number.isFinite(line) && line >= 0 ? Math.floor(line) : 0,
      character: Number.isFinite(character) && character >= 0 ? Math.floor(character) : 0,
    }
  })
  const rootPath = platform.toNative(workspaceRoot)
  const service = await javaDefinitionService(rootPath)
  if (service === null) {
    throw new RouteError(503, 'lsp-batch-unavailable', 'the dsh-lsp-java service for batched definitions is unavailable')
  }
  const uri = pathToFileURL(platform.toNative(queryPath)).href
  const results = await Promise.all(positions.map(async (position) => {
    try {
      const raw = await service.definition({ textDocument: { uri }, position })
      return { kind: 'locations', locations: definitionLocations(workspaceRoot, raw) }
    } catch (error) {
      return {
        error: {
          code: typeof error?.code === 'string' ? error.code : 'lsp-failed',
          message: error?.message ?? String(error),
        },
      }
    }
  }))
  return { kind: 'locationsBatch', results }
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
  ['.kt', 'dsh-lsp-kotlin'],
  ['.kts', 'dsh-lsp-kotlin'],
])

/** `file` → the server package that can outline it, or ''. */
export function symbolPackageOf(file) {
  const dot = String(file ?? '').lastIndexOf('.')
  return dot < 0 ? '' : SYMBOL_PACKAGES.get(String(file).slice(dot).toLowerCase()) ?? ''
}

/**
 * 已安装的语言服务器（dsh-lsp-java / dsh-lsp-php / dsh-lsp-kotlin）的目录符号模块，加载一次。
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
    void pending.then((loaded) => {
      if (loaded === null && symbolsModulePromises.get(packageName) === pending) symbolsModulePromises.delete(packageName)
    })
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
  assertWorkspacePath(root, rel)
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
  if (cached !== undefined) {
    symbolsCache.delete(key)
    symbolsCache.set(key, cached)
    return { ok: true, symbols: cached }
  }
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
    try {
      assertWorkspacePath(root, rel)
    } catch (error) {
      void error
      continue
    }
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
/**
 * DSH 侧的 LSP 管道包。
 *
 * 客户端只需要前两个（seam + 提供方）；`dsh-tool-lsp` 是给模型的 `lsp` 工具，
 * 一起报出来，用户照着引导一次装齐。这三个包的版本必须与运行中的 DSH 相同
 * ——它们的 peer 依赖钉在具体的 `@deepseek-ai/dsh-llm` 与 cordis 上，差一个
 * 版本就装载失败，表现只是「代码导航未就绪」。
 */
export const LSP_PIPELINE_PACKAGES = [
  '@deepseek-ai/dsh-lsp',
  '@deepseek-ai/dsh-lsp-stdio',
  '@deepseek-ai/dsh-tool-lsp',
]

/** 读一个 package.json，坏文件与不存在都回 undefined。 */
function manifestOf(path) {
  try {
    const parsed = JSON.parse(readFileSync(path, 'utf8'))
    return typeof parsed === 'object' && parsed !== null ? parsed : undefined
  } catch (error) {
    void error
    return undefined
  }
}

/** 一个路径是不是装着 DSH 的目录（`@deepseek-ai/dsh*` 的清单在这里）。 */
function isDshDirectory(path) {
  const manifest = manifestOf(join(path, 'package.json'))
  return typeof manifest?.name === 'string' && manifest.name.startsWith('@deepseek-ai/dsh')
}

/**
 * 从宿主进程参数里认出「DSH 安装目录」与「profile 目录」。
 *
 * 桌面版的参数是：
 *   …/app.asar/dsh/node_modules/@deepseek-ai/dsh-desktop-host/lib/index.js
 *   …/app.asar/dsh
 *   ~/.dsh/profiles/desktop
 * 所以按「哪个参数自己带 `@deepseek-ai/dsh*` 清单」认安装目录，按「哪个参数在
 * profiles 下」认 profile。认不出就回空串——宁可只报「检测不到」，不要猜一个
 * 路径出来骗人。
 *
 * @returns `{ dshDir, profileDir }`，认不出的那份是 `''`。
 */
export function dshLayoutOf(argv) {
  let dshDir = ''
  let profileDir = ''
  for (const raw of Array.isArray(argv) ? argv : []) {
    if (typeof raw !== 'string' || raw === '') continue
    if (dshDir === '' && isAbsolute(raw) && isDshDirectory(raw)) {
      dshDir = raw
      continue
    }
    // profile 目录不含 DSH 的清单，只能按位置认：`…/profiles/<name>`。
    if (profileDir === '' && isAbsolute(raw) && basename(dirname(raw)) === 'profiles' && existsSync(raw)) {
      profileDir = raw
    }
  }
  return { dshDir, profileDir }
}

/**
 * 三件套的安装版本 + 运行中的 DSH 版本。
 *
 * `mounted` 是权威结果（seam 真的挂上了）；`stale` 只在两个版本都读到、
 * 且至少一个不一致时为真，供界面说清「装了但版本不对」而不是笼统的「未就绪」。
 */
export function lspPipelineReport(ctx, argv = process.argv) {
  let mounted = false
  try {
    mounted = ctx.get('lsp') !== undefined
  } catch (error) {
    void error
    mounted = false
  }
  const { dshDir, profileDir } = dshLayoutOf(argv)
  const dsh = dshDir === '' ? '' : String(manifestOf(join(dshDir, 'package.json'))?.version ?? '')
  const packages = LSP_PIPELINE_PACKAGES.map((name) => ({
    name,
    version: profileDir === '' ? '' : String(manifestOf(join(profileDir, 'node_modules', name, 'package.json'))?.version ?? ''),
  }))
  const installed = packages.filter((entry) => entry.version !== '')
  return {
    mounted,
    dsh,
    profile: profileDir,
    packages,
    stale: dsh !== '' && installed.some((entry) => entry.version !== dsh),
  }
}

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
    return { lsp: ctx.get('lsp') !== undefined, mavenRepo, mavenRepoExists, ripgrep, lspPipeline: lspPipelineReport(ctx) }
  } catch (error) {
    return { lsp: false, mavenRepo, mavenRepoExists, ripgrep, lspPipeline: { mounted: false, dsh: '', profile: '', packages: [], stale: false } }
  }
}

/**
 * 一条路径的真实落点：跟随符号链接与 Windows 目录联接（junction）。
 *
 * 目标还不存在时，从最近的已存在祖先解析，再把剩下的段接回去——这样
 * 「要新建、但还没落盘」的路径也能得到真实父目录，不会因为 ENOENT 退回
 * 未解析的字符串（那样符号链接就能从中间段穿出去）。
 */
export function realPathOf(value) {
  if (typeof value !== 'string' || value.trim() === '') return ''
  const native = platform.toNative(value.trim())
  const missing = []
  let current = native
  for (let guard = 0; guard < 64; guard += 1) {
    try {
      const resolved = realpathSync.native(current)
      const joined = missing.length === 0 ? resolved : join(resolved, ...missing.slice().reverse())
      return stripVerbatim(platform.toPosix(joined))
    } catch {
      const parent = dirname(current)
      if (parent === current) break
      missing.push(basename(current))
      current = parent
    }
  }
  return stripVerbatim(platform.toPosix(native))
}

/**
 * Windows 的 `realpathSync.native` 可能带回 `\\?\` 前缀；去掉它，
 * 两边的拼写才一致（`\\?\UNC\srv\share` → `//srv/share`）。
 */
function stripVerbatim(value) {
  if (typeof value !== 'string') return ''
  if (value.startsWith('//?/UNC/')) return `//${value.slice(8)}`
  if (value.startsWith('//?/')) return value.slice(4)
  return value
}

/**
 * Whether two spellings name the same workspace root.
 *
 * The browser speaks POSIX; Windows paths are case-insensitive and may arrive
 * with a trailing separator (or a different case), so both sides are normalized
 * before comparing. Both are then resolved through `realPathOf`, because a
 * workspace reached through a symlink or a Windows junction is the same
 * workspace as its real directory.
 */
export function sameWorkspaceRoot(left, right) {
  const normalize = (value) => {
    if (typeof value !== 'string') return ''
    const converted = platform.toPosix(value.trim())
    return converted === '' ? '' : posix.normalize(converted).replace(/\/+$/, '')
  }
  const canonical = (value) => {
    const normalized = normalize(value)
    if (normalized === '') return ''
    return realPathOf(normalized) || normalized
  }
  const a = canonical(left)
  const b = canonical(right)
  if (a === '' || b === '') return false
  return platform.name === 'windows' ? a.toLowerCase() === b.toLowerCase() : a === b
}

/**
 * Whether `target` sits inside `root`, after resolving both through
 * `realPathOf` — a symlink (or Windows junction) inside the workspace that
 * points outside is outside, however its text reads.
 *
 * Used for every place a request names a path: the workspace-relative paths of
 * the file routes and the LSP `filePath`.
 */
export function insideRoot(root, target) {
  if (typeof root !== 'string' || typeof target !== 'string') return false
  // 先折叠 `.` / `..`，否则 `/work/app/../etc` 会被字符串前缀当成根内。
  const strip = (value) => {
    const converted = platform.toPosix(value.trim())
    return converted === '' ? '' : posix.normalize(converted).replace(/\/+$/, '')
  }
  const compare = (value) => (platform.name === 'windows' ? value.toLowerCase() : value)
  const left = compare(realPathOf(strip(root)) || strip(root))
  const right = compare(realPathOf(strip(target)) || strip(target))
  if (left === '' || right === '') return false
  return right === left || right.startsWith(`${left}/`)
}

/**
 * Refuse one workspace-relative path whose real target leaves the workspace.
 *
 * `safeRelativePath` only rejects `..` and absolute spellings; a symlink (or a
 * Windows junction) named inside the workspace can still point anywhere, so the
 * joined path is resolved before it is read, written, or handed to git.
 */
export function assertWorkspacePath(root, rel) {
  if (typeof root !== 'string' || root.trim() === '') return
  if (typeof rel !== 'string' || rel === '') return
  const absolute = `${root.replace(/[\\/]+$/, '')}/${rel}`
  if (!insideRoot(root, absolute)) {
    throw new RouteError(403, 'path-outside-workspace', 'path resolves outside the workspace')
  }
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
 * Read the permission of a Session the host does not hold in memory.
 *
 * `sandboxPolicy.resolve()` only accepts a live Session object. The panel's
 * permission chip and the host's list summary read the same `permissions`
 * projection for a cold Session, so the guard can too: it observes the Session
 * (live-preferred, falls back to the persisted log), maps the current preset to
 * its sandbox mode, and returns the Session's own `cwd` as a root as well.
 *
 * Without this, "the host has not materialized the Session yet" and "the
 * Session is read-only" both produced the same read-only fallback — a fully
 * accessible Session could be told it was read-only while it was being
 * activated. Returns `undefined` when no cold-safe permission is available;
 * the caller then keeps the fail-closed read-only fallback.
 */
async function coldSessionScopeOf(ctx, sessionId) {
  let observation
  try {
    const query = ctx.get('sessionQuery')
    if (typeof query?.observeSession !== 'function') return undefined
    observation = await query.observeSession(sessionId)
    if (observation === undefined) return undefined
    let mode
    const currentValue = observation.projections?.values?.permissions?.currentValue
    const presets = ctx.get('permissionPresets')
    if (typeof currentValue === 'string' && typeof presets?.resolve === 'function') {
      try {
        mode = presets.resolve(currentValue)?.sandbox
      } catch (error) {
        // 预设是 custom，或 catalog 暂时读不到：下面退回原始投影状态再试一次。
        void error
      }
    }
    if (typeof mode !== 'string') {
      const entry = observation.data?.getState?.('permissions')
      const state = entry !== null && typeof entry === 'object' && 'value' in entry ? entry.value : entry
      if (typeof state?.sandbox === 'string') mode = state.sandbox
    }
    const cwd = typeof observation.header?.cwd === 'string' ? observation.header.cwd : undefined
    return { mode, cwd }
  } catch (error) {
    logEvent('warn', 'scope', 'cold session permission could not be read', error?.message ?? String(error))
    return undefined
  } finally {
    try {
      observation?.[Symbol.dispose]?.()
    } catch (error) {
      void error
    }
  }
}

/**
 * The workspace and permission mode of one Session.
 *
 * `sandboxPolicy.resolve()` owns the mode and the sandbox boundary (the
 * Session's immutable `cwd`); the workspace registry owns the workspace path
 * the panel displays. Both are legitimate roots for a request, so they travel
 * together instead of one standing in for the other. A Session the host has not
 * materialized yet takes its mode from the cold-safe `permissions` projection
 * (see `coldSessionScopeOf`); only when that is unavailable does it fall back to
 * read-only, because no policy is available for it. Pass `{ permission: false }`
 * when the route is a read and the caller will not consult `mode`: the cold
 * read touches the persisted session log, so a pure read route skips it.
 */
export async function sessionScopeOf(ctx, sessionId, options = {}) {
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
  // 宿主没有这个 Session 对象时，权限和 cwd 仍可从冷读的 permissions 投影拿到。
  const cold = session === undefined && options?.permission !== false ? await coldSessionScopeOf(ctx, id) : undefined
  // 根的来源按可信度排：沙箱策略 > 会话 cwd > 冷读的会话 cwd > workspace 记录；去重后一起比对。
  const candidates = [policy?.workspaceRoot, cwd, cold?.cwd, workspaceRootOf(ctx, id)]
  const roots = []
  for (const candidate of candidates) {
    if (typeof candidate !== 'string' || candidate.trim() === '') continue
    if (!roots.some((known) => sameWorkspaceRoot(known, candidate))) roots.push(candidate)
  }
  if (session === undefined && roots.length === 0) return undefined
  const mode = typeof policy?.mode === 'string'
    ? policy.mode
    : typeof cold?.mode === 'string'
      ? cold.mode
      : 'read-only'
  return { session, roots, mode }
}

/**
 * Whether a request may be served at all.
 *
 * Two host generations answer this differently:
 *
 * - Up to DSH 0.2.x the connection service verified the browser Session here,
 *   and a live Peer answered 401/403 through `requestRejection`;
 * - From DSH 0.3.0 that service is gone: `webServer.authorize()` runs the
 *   route's `auth` policy (`"required"` when omitted) **before** the handler,
 *   so a request that reaches this code already carries an admitted Peer.
 *
 * Keep the old check when it exists, and otherwise allow only when the server
 * demonstrably does its own admission. A profile with neither capability stays
 * fail-closed rather than being treated as local trust.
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
    let webServer
    try {
      webServer = ctx.get('webServer')
    } catch (error) {
      void error
      webServer = undefined
    }
    if (typeof webServer?.authorize === 'function') return undefined
    return new RouteError(403, 'unauthenticated', 'the host connection cannot verify this request')
  }
  const rejection = connection.requestRejection(request)
  if (rejection === undefined) return undefined
  return new RouteError(rejection === 401 ? 401 : 403, 'unauthenticated', 'forbidden')
}

/**
 * Whether the payload belongs to the Session's own workspace and mode.
 *
 * A route that needs no workspace (a capability probe) may omit
 * `workspaceRoot`; every file route states it, and a stated root must be the
 * live Session's own root. The mode decides the few host-changing routes.
 */
/**
 * 这个请求会不会改写仓库或宿主。
 *
 * 语言服务安装会写插件目录；git 路由里只有 `info` 是只读的，其余动作都会
 * 动工作树或 refs，只读会话必须被拒绝。
 */
export function routeChangesWorkspace(route, payload) {
  if (route === ROUTE_LSP_UPDATE) {
    const action = typeof payload?.action === 'string' && payload.action !== '' ? payload.action : 'status'
    return LSP_WRITE_ACTIONS.has(action)
  }
  if (route === ROUTE_GIT) {
    const action = typeof payload?.action === 'string' && payload.action !== '' ? payload.action : 'info'
    return !GIT_READ_ACTIONS.has(action)
  }
  return false
}

export async function scopeRefusal(ctx, payload, route) {
  // 只有会改写宿主的请求才需要判权限；纯读路由不必为冷会话去读一次会话日志。
  const scope = await sessionScopeOf(ctx, payload?.sessionId, { permission: routeChangesWorkspace(route, payload) })
  if (scope === undefined) {
    return new RouteError(403, 'unknown-session', 'the current session is not live')
  }
  const requested = typeof payload?.workspaceRoot === 'string' ? payload.workspaceRoot : ''
  if (requested.trim() !== '' && !scope.roots.some((root) => sameWorkspaceRoot(requested, root))) {
    return new RouteError(403, 'workspace-mismatch', 'workspaceRoot is not the workspace of this session')
  }
  if (scope.mode === 'read-only' && routeChangesWorkspace(route, payload)) {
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
      if (pathname !== ROUTE_LSP && pathname !== ROUTE_GREP && pathname !== ROUTE_DIFF && pathname !== ROUTE_JAR && pathname !== ROUTE_STATUS && pathname !== ROUTE_BLAME && pathname !== ROUTE_DOCTOR && pathname !== ROUTE_KINDS && pathname !== ROUTE_LOG && pathname !== ROUTE_REFS && pathname !== ROUTE_PATCH && pathname !== ROUTE_TEXT && pathname !== ROUTE_DIAG && pathname !== ROUTE_LSP_UPDATE && pathname !== ROUTE_LSP_BUDGET && pathname !== ROUTE_LSP_DETECT && pathname !== ROUTE_SYMBOLS && pathname !== ROUTE_PLUGIN_UPDATE && pathname !== ROUTE_GIT) {
        writeJson(response, 404, { ok: false, error: { code: 'not-found', message: 'unknown route' } })
        return
      }
      const payload = await readJsonBody(request, MAX_BODY_BYTES)
      // Everything below reads or reports on the workspace, so the payload must
      // name the live Session and its own root.
      // 插件自身更新是应用级操作：不读写工作区，没有会话也能查版本、装新版本。
      // 插件自更新和语言服务预算都是应用级设置，不属于当前会话工作区。
      const refused = pathname === ROUTE_PLUGIN_UPDATE || pathname === ROUTE_LSP_BUDGET
        ? undefined
        : await scopeRefusal(ctx, payload, pathname)
      if (refused !== undefined) {
        refuse(response, refused, pathname)
        return
      }
      // A closed browser connection cancels a running ripgrep search instead
      // of leaving the process to finish work nobody will read.
      const requestAbort = new AbortController()
      response.once('close', () => {
        if (!response.writableEnded) requestAbort.abort()
      })
      const value = pathname === ROUTE_GREP
        ? await grepWorkspace(payload, requestAbort.signal)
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
              : pathname === ROUTE_LSP_UPDATE
                ? await lspUpdateCommand(payload)
              : pathname === ROUTE_LSP_BUDGET
                ? await lspSourceJarBudgetCommand(ctx, payload)
              : pathname === ROUTE_LSP_DETECT
                ? detectLanguageServers(payload)
              : pathname === ROUTE_SYMBOLS
                ? await symbolsWorkspace(payload)
              : pathname === ROUTE_PLUGIN_UPDATE
                ? await pluginUpdateCommand(ctx, payload)
              : pathname === ROUTE_GIT
                ? await gitCommand(payload)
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
    path: ROUTE_LSP_UPDATE,
    handler,
  }), 'dsh-ide-window: lsp update route')
  ctx.effect(() => ctx.webServer.register({
    kind: 'prefix',
    path: ROUTE_LSP_BUDGET,
    handler,
  }), 'dsh-ide-window: lsp budget route')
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
  ctx.effect(() => ctx.webServer.register({
    kind: 'prefix',
    path: ROUTE_GIT,
    handler,
  }), 'dsh-ide-window: git branch route')
}
