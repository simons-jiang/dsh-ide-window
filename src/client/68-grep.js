/**
 * Content search, through this plugin's own Host route.
 *
 * DSH exposes no content-search service to Client halves, so the Host half runs
 * the ripgrep binary the app already ships and returns `{ path, line, text }`
 * rows. That keeps "search everything" honest: the text tab shows real matches
 * with their line numbers, not an approximation.
 */

/** The symbols route: one file's outline, parsed by the installed server. */
function ideSymbolsUrl() {
  const base = typeof document !== 'undefined' && typeof document.baseURI === 'string'
    ? document.baseURI
    : 'http://dsh.internal/'
  return new URL('dsh-ide/symbols', base).href
}

/**
 * Ask the Host for one file's outline (class/method/field ranges).
 *
 * The language server answers it from the syntax tree, so "which method
 * encloses this call site" is exact — a regex over the text mistakes wrapped
 * signatures and nested generics (user report).
 *
 * @returns `{ ok: true, symbols }` or `{ ok: false, reason }`; `unavailable`
 *   means the installed server is older than 0.0.3 and the caller must fall back.
 */
async function ideSymbolsOf(root, file) {
  let response
  try {
    response = await fetch(ideSymbolsUrl(), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(ideSessionBody({ workspaceRoot: root, file })),
    })
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') throw error
    return { ok: false, reason: 'network' }
  }
  if (!response.ok) return { ok: false, reason: `http-${response.status}` }
  let body
  try {
    body = await response.json()
  } catch (error) {
    return { ok: false, reason: 'bad-json' }
  }
  const value = body?.value
  if (value === undefined || value === null) return { ok: false, reason: 'empty' }
  return value.ok === true ? { ok: true, symbols: Array.isArray(value.symbols) ? value.symbols : [] } : { ok: false, reason: String(value.reason ?? 'unknown') }
}

/** The grep route, resolved against the page base so proxy prefixes survive. */
function ideGrepUrl() {
  const base = typeof document !== 'undefined' && typeof document.baseURI === 'string'
    ? document.baseURI
    : 'http://dsh.internal/'
  return new URL('dsh-ide/grep', base).href
}

/**
 * Ask the Host for content matches.
 *
 * @param options - optional `path` (one file or directory inside the
 *   workspace), `caseSensitive`, and `extensions` (source suffixes; the Host
 *   turns them into ripgrep include globs).
 * @returns `{ ok: true, matches, truncated }` or `{ ok: false, error }`.
 */
async function ideGrepQuery(root, query, options = {}) {
  const { path: scope, caseSensitive, extensions, signal } = options
  let response
  try {
    response = await fetch(ideGrepUrl(), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(ideSessionBody({
        query,
        workspaceRoot: root,
        ...scope === undefined || scope === '' ? {} : { path: scope },
        ...caseSensitive === true ? { caseSensitive: true } : {},
        ...Array.isArray(extensions) && extensions.length > 0 ? { extensions } : {},
      })),
      signal,
    })
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      if (signal !== undefined) return { ok: false, error: 'aborted' }
      throw error
    }
    return { ok: false, error: 'network' }
  }
  const parsed = await response.json().catch(() => null)
  if (parsed === null) return { ok: false, error: `http-${response.status}` }
  if (parsed.ok !== true) return { ok: false, error: parsed.error?.code ?? 'grep-failed' }
  return {
    ok: true,
    matches: Array.isArray(parsed.value?.matches) ? parsed.value.matches : [],
    truncated: parsed.value?.truncated === true,
  }
}

/** The diff route, resolved against the page base. */
function ideDiffUrl() {
  const base = typeof document !== 'undefined' && typeof document.baseURI === 'string'
    ? document.baseURI
    : 'http://dsh.internal/'
  return new URL('dsh-ide/diff', base).href
}

/**
 * Ask the Host which lines of one file differ from `HEAD`.
 *
 * @returns `{ ok: true, untracked, hunks }` or `{ ok: false, error }`.
 */
async function ideDiffQuery(root, path, signal, options = {}) {
  let response
  try {
    response = await fetch(ideDiffUrl(), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(ideSessionBody({
        workspaceRoot: root,
        path,
        ...(options.historyFallback === true ? { historyFallback: true } : {}),
      })),
      signal,
    })
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') throw error
    return { ok: false, error: 'network' }
  }
  const parsed = await response.json().catch(() => null)
  if (parsed === null) return { ok: false, error: `http-${response.status}` }
  if (parsed.ok !== true) return { ok: false, error: parsed.error?.code ?? 'diff-failed' }
  return {
    ok: true,
    untracked: parsed.value?.untracked === true,
    hunks: Array.isArray(parsed.value?.hunks) ? parsed.value.hunks : [],
  }
}

/**
 * The first line a file's uncommitted changes touch, or 0 when it has none.
 *
 * 「已编辑」卡片只带路径；打开文件时应该落到被改的那一块，而不是第 1 行。
 * `git diff -U0` 的每个 hunk 都带新文件的起始行，取最小者即可。
 *
 * @param hunks - `/dsh-ide/diff` 的 `hunks`：`{ start, end, kind }`（1 基）。
 */
function ideFirstChangedLine(hunks) {
  let first = 0
  for (const hunk of Array.isArray(hunks) ? hunks : []) {
    const start = Number(hunk?.start)
    if (!Number.isFinite(start) || start < 1) continue
    if (first === 0 || start < first) first = start
  }
  return first
}

/** The status route, resolved against the page base. */
function ideStatusUrl() {
  const base = typeof document !== 'undefined' && typeof document.baseURI === 'string'
    ? document.baseURI
    : 'http://dsh.internal/'
  return new URL('dsh-ide/status', base).href
}

/**
 * Ask the Host which files git reports as uncommitted.
 *
 * @returns `{ ok: true, files }` or `{ ok: false, error }`; each file carries
 *   `{ path, status }` with the two-letter porcelain code.
 */
async function ideStatusQuery(root, signal) {
  let response
  try {
    response = await fetch(ideStatusUrl(), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(ideSessionBody({ workspaceRoot: root })),
      signal,
    })
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') throw error
    return { ok: false, error: 'network' }
  }
  const parsed = await response.json().catch(() => null)
  if (parsed === null) return { ok: false, error: `http-${response.status}` }
  if (parsed.ok !== true) return { ok: false, error: parsed.error?.code ?? 'status-failed' }
  return { ok: true, files: Array.isArray(parsed.value?.files) ? parsed.value.files : [] }
}

/** The blame route, resolved against the page base. */
function ideBlameUrl() {
  const base = typeof document !== 'undefined' && typeof document.baseURI === 'string'
    ? document.baseURI
    : 'http://dsh.internal/'
  return new URL('dsh-ide/blame', base).href
}

/**
 * Ask the Host for the last commit that touched each line of one file.
 *
 * @returns `{ ok: true, lines }` or `{ ok: false, error }`; `lines` carries
 *   `{ line, author, time }` entries, one per line git knows.
 */
async function ideBlameQuery(root, path, signal) {
  let response
  try {
    response = await fetch(ideBlameUrl(), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(ideSessionBody({ workspaceRoot: root, path })),
      signal,
    })
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') throw error
    return { ok: false, error: 'network' }
  }
  const parsed = await response.json().catch(() => null)
  if (parsed === null) return { ok: false, error: `http-${response.status}` }
  if (parsed.ok !== true) return { ok: false, error: parsed.error?.code ?? 'blame-failed' }
  return { ok: true, lines: Array.isArray(parsed.value?.lines) ? parsed.value.lines : [] }
}

/** The doctor route, resolved against the page base. */
function ideDoctorUrl() {
  const base = typeof document !== 'undefined' && typeof document.baseURI === 'string'
    ? document.baseURI
    : 'http://dsh.internal/'
  return new URL('dsh-ide/doctor', base).href
}

/**
 * Ask the Host whether the LSP seam is mounted in this profile.
 *
 * @returns `{ ok: true, lsp }` or `{ ok: false, error }`.
 */
async function ideDoctorQuery() {
  let response
  try {
    response = await fetch(ideDoctorUrl(), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(ideSessionBody({})) })
  } catch (error) {
    return { ok: false, error: 'network' }
  }
  const parsed = await response.json().catch(() => null)
  if (parsed === null) return { ok: false, error: `http-${response.status}` }
  if (parsed.ok !== true) return { ok: false, error: parsed.error?.code ?? 'doctor-failed' }
  return {
    ok: true,
    lsp: parsed.value?.lsp === true,
    mavenRepo: typeof parsed.value?.mavenRepo === 'string' ? parsed.value.mavenRepo : '',
    mavenRepoExists: parsed.value?.mavenRepoExists === true,
    lspPipeline: ideLspPipelineOf(parsed.value?.lspPipeline),
  }
}

/**
 * 宿主回报的「LSP 管道包」探测结果。
 *
 * 弹窗靠它区分「没装」「装了但版本和 DSH 对不上」，而不是一律说「未就绪」。
 * 形状不认识时回 `undefined`，界面退回老文案。
 *
 * @returns `{ mounted, dsh, profile, stale, packages }` 或 undefined
 */
function ideLspPipelineOf(value) {
  if (typeof value !== 'object' || value === null) return undefined
  const packages = Array.isArray(value.packages)
    ? value.packages
      .filter((entry) => typeof entry?.name === 'string' && entry.name !== '')
      .map((entry) => ({ name: entry.name, version: typeof entry.version === 'string' ? entry.version : '' }))
    : []
  return {
    mounted: value.mounted === true,
    dsh: typeof value.dsh === 'string' ? value.dsh : '',
    profile: typeof value.profile === 'string' ? value.profile : '',
    stale: value.stale === true,
    packages,
  }
}

/**
 * One install guide, exactly as it ships (`docs/guides/*.md`, inlined by build.mjs).
 *
 * @returns the markdown, or '' for an unknown id.
 */
function ideGuideText(id) {
  const guides = typeof IDE_GUIDES === 'object' && IDE_GUIDES !== null ? IDE_GUIDES : {}
  const entry = guides[id]
  // 旧包的内联形状是纯字符串；新包按语言分档，跟 DSH 的语言设置走。
  if (typeof entry === 'string') return entry
  if (entry === null || typeof entry !== 'object') return ''
  const text = entry[ideActiveLang()] ?? entry.en ?? entry.zh
  return typeof text === 'string' ? text : ''
}

/** The Java-kind route, resolved against the page base. */
function ideKindsUrl() {
  const base = typeof document !== 'undefined' && typeof document.baseURI === 'string'
    ? document.baseURI
    : 'http://dsh.internal/'
  return new URL('dsh-ide/kinds', base).href
}

/**
 * Ask the Host for the Java declaration kind of a handful of files.
 *
 * @returns `{ ok: true, kinds }` (a `path → kind` map) or `{ ok: false, error }`.
 */
async function ideKindsQuery(root, paths) {
  let response
  try {
    response = await fetch(ideKindsUrl(), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(ideSessionBody({ workspaceRoot: root, paths })),
    })
  } catch (error) {
    return { ok: false, error: 'network' }
  }
  const parsed = await response.json().catch(() => null)
  if (parsed === null) return { ok: false, error: `http-${response.status}` }
  if (parsed.ok !== true) return { ok: false, error: parsed.error?.code ?? 'kinds-failed' }
  return { ok: true, kinds: parsed.value?.kinds ?? {} }
}

/** The repository the reader configured, or '' to let the Host decide. */
function ideMavenRepoSetting() {
  return typeof ideMavenRepoOfState === 'function' ? ideMavenRepoOfState() : ''
}

/** The jar scan budget from settings, so the Host opens the same number of jars. */
function ideJarBudgetSetting() {
  return typeof ideJarBudgetOfState === 'function' ? ideJarBudgetOfState() : IDE_JAR_BUDGET_DEFAULT
}

/** The jar-source route, resolved against the page base. */
function ideJarUrl() {
  const base = typeof document !== 'undefined' && typeof document.baseURI === 'string'
    ? document.baseURI
    : 'http://dsh.internal/'
  return new URL('dsh-ide/jar', base).href
}

/**
 * Read a class source out of the Maven `-sources.jar` files.
 *
 * A dependency jar is outside the workspace Remote's reach, so the Host reads the
 * ZIP itself. Binary-only jars answer `found: false`; nothing is decompiled.
 *
 * @returns `{ ok: true, found, jar, text }` or a failure.
 */
async function ideJarSourceQuery(className, signal) {
  let response
  try {
    response = await fetch(ideJarUrl(), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(ideSessionBody({ className, mavenRepo: ideMavenRepoSetting(), budget: ideJarBudgetSetting() })),
      signal,
    })
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') throw error
    return { ok: false, error: 'network' }
  }
  const parsed = await response.json().catch(() => null)
  if (parsed === null) return { ok: false, error: `http-${response.status}` }
  if (parsed.ok !== true) return { ok: false, error: parsed.error?.code ?? 'jar-failed' }
  const value = parsed.value ?? {}
  return {
    ok: true,
    found: value.found === true,
    jar: typeof value.jar === 'string' ? value.jar : '',
    text: typeof value.text === 'string' ? value.text : '',
    repository: typeof value.repository === 'string' ? value.repository : '',
    reason: typeof value.reason === 'string' ? value.reason : '',
  }
}
