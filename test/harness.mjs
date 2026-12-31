/**
 * Offline harness for the generated `client.js`.
 *
 * The browser is the real judge, but iterating there is slow: a plugin only
 * loads after the profile reloads it, and a mistake there costs a page reload.
 * This file executes the same bundle in a `vm` context with a stub React and a
 * stub Cordis context, so activation (all five registrations) and the data
 * layer (listing, reading, watching, tab bookkeeping) can be checked with
 * `node test/harness.mjs`.
 *
 * It is a test double, not a renderer: hooks are inert, so the check is that
 * components exist and that the store behaves — not that pixels are right.
 */
import { readFileSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'
import { macPlatform, windowsPlatform } from '../platform/index.js'

const here = dirname(fileURLToPath(import.meta.url))
const bundle = readFileSync(join(here, '..', 'client.js'), 'utf8')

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

/** A React stub: enough shape for module-level code and class boundaries. */
function stubReact() {
  class Component {
    constructor(props) { this.props = props ?? {}; this.state = {} }
    setState(next) { this.state = { ...this.state, ...next } }
  }
  return {
    Fragment: Symbol('Fragment'),
    Component,
    memo: (component) => component,
    createElement: (type, props, ...children) => ({
      $$el: true,
      type,
      key: props?.key,
      props: { ...(props ?? {}), children: children.length <= 1 ? children[0] : children },
    }),
    useState: (initial) => [initial, () => {}],
    useEffect: () => {},
    useMemo: (factory) => factory(),
    useCallback: (fn) => fn,
    useRef: (initial) => ({ current: initial }),
    useSyncExternalStore: (subscribe, getSnapshot) => getSnapshot(),
  }
}

/** The workspace tree the fake Host answers from. */
const TREE = {
  '': [
    { name: 'src', type: 'directory' },
    { name: 'README.md', type: 'file', size: 42 },
    { name: 'Main.java', type: 'file', size: 128 },
  ],
  src: [{ name: 'App.ts', type: 'file', size: 64 }],
}

const FILE_TEXT = 'package demo;\n\n@RestController\npublic class Main {\n  private int count = 7;\n}\n'

/** A `workspaceFiles` face with the wire shapes the Host declares. */
function stubRemote(log) {
  const namespace = {
    async list(sessionId, path) {
      log.push(['list', sessionId, path])
      // The Host's rule: an empty path is refused, an absolute path is fine.
      if (typeof path !== 'string' || path.length === 0) {
        return { ok: false, error: { code: 'gateway/bad-request', details: {}, message: 'path is required' } }
      }
      const key = path.replace(/^.*\/workspace-only\/?/, '')
      const entries = TREE[key === '' || key === undefined ? '' : key]
      if (entries === undefined) {
        return { ok: false, error: { code: 'workspace-file/not-found', details: { path }, message: 'not found' } }
      }
      return { ok: true, value: { path: key, entries, truncated: false } }
    },
    async search(sessionId, request, signal) {
      log.push(['search', sessionId, request])
      const query = String(request?.query ?? '')
      // The Host refuses an empty query instead of listing the workspace.
      if (query === '') {
        return { ok: false, error: { code: 'gateway/bad-request', details: {}, message: 'query is required' } }
      }
      const needle = query.toLowerCase()
      const matches = []
      for (const [dir, entries] of Object.entries(TREE)) {
        for (const entry of entries) {
          const entryPath = dir === '' ? entry.name : `${dir}/${entry.name}`
          if (entry.type === 'file' && entry.name.toLowerCase().includes(needle)) {
            matches.push({ path: entryPath, type: 'file' })
          }
        }
      }
      return { ok: true, value: { matches, truncated: false } }
    },
    async read(sessionId, absolutePath, range) {
      log.push(['read', sessionId, absolutePath, range])
      // The Host's rule: a page limit above its configured maximum is refused.
      if (typeof absolutePath !== 'string' || absolutePath.length === 0) {
        return { ok: false, error: { code: 'gateway/bad-request', details: {}, message: 'path is required' } }
      }
      if (range?.limit !== undefined && range.limit > 400) {
        return { ok: false, error: { code: 'gateway/bad-request', details: {}, message: 'limit must be at most 400' } }
      }
      // The Host's rule: a final newline terminates the last line rather than
      // starting an empty one.
      const lines = FILE_TEXT.replace(/\n$/, '').split('\n')
      const offset = range?.offset ?? 1
      const text = lines.slice(offset - 1).join('\n')
      return {
        ok: true,
        value: {
          absolutePath,
          version: 'v1',
          bytes: FILE_TEXT.length,
          offset,
          text,
          lines: lines.length - offset + 1,
          eof: true,
        },
      }
    },
    async stat(sessionId, absolutePath) {
      return { ok: true, value: { absolutePath, version: 'v1', bytes: FILE_TEXT.length } }
    },
    async *changes(sessionId, absolutePath) {
      log.push(['changes', sessionId, absolutePath])
      yield { kind: 'ready' }
    },
  }
  return {
    workspaceFiles: namespace,
    $stream(options) {
      const iterator = options.open(new AbortController().signal)
      return {
        async *[Symbol.asyncIterator]() {
          for await (const value of iterator) yield { value, accept: () => {} }
        },
        async dispose() {},
      }
    },
  }
}

/** Build the stub Cordis context and record everything the plugin does to it. */
function stubContext(remote, log) {
  const record = {
    shortcuts: [], registrations: [], effects: [], injections: [], injected: [] }
  const layout = {
    panelInfo: { getSnapshot: () => ({ activePanelId: null }) },
    selectPanel: (id) => record.selected = id,
    toggleSidebar: () => {
      record.sidebarToggles = (record.sidebarToggles ?? 0) + 1
      column.collapsed = !column.collapsed
    },
    beginNavigation: () => new AbortController().signal,
    openRightbar: () => {},
    closeRightbar: () => {},
  }
  // The tab strip is stateful so an open is visible to the next read, the way
  // the real adopted layout behaves.
  const tabs = []
  let nextTab = 1
  const sidebarRight = {
    mounted: { getSnapshot: () => 'session-1', subscribe: () => () => {} },
    openTab: (kind, options) => {
      log.push(['openTab', kind, options])
      tabs.push({ id: `tab-${nextTab++}`, kind })
    },
    tabsIn: () => tabs.slice(),
    active: () => tabs[0],
    float: (tabId, rect) => {
      const tab = tabs.find((entry) => entry.id === tabId)
      if (tab === undefined || tab.floating === true) return
      tab.floating = true
      log.push(['float', tabId, rect])
    },
    close: (tabId) => {
      const index = tabs.findIndex((entry) => entry.id === tabId)
      if (index < 0) return
      tabs.splice(index, 1)
      log.push(['close', tabId])
    },
    isExpanded: () => true,
    toggleExpanded: () => log.push(['toggleExpanded']),
  }
  const sidebarRightTabs = {
    register: (definition) => {
      record.chatTypes = [...(record.chatTypes ?? []), definition]
      return () => {}
    },
  }
  const locale = {
    register: () => () => {},
    bind: () => (key) => key,
    getSnapshot: () => ({ active: 'zh' }),
  }
  /**
   * The Remote face is a proxy whose namespaces are themselves inject keys:
   * reading `remote.workspaceFiles` from a context that never declared
   * `remote.workspaceFiles` throws in the real client. Modelling that is what
   * makes this harness able to catch the real failure mode.
   */
  const guarded = (deps) => {
    const allowed = new Set(deps)
    return new Proxy(remote, {
      get(target, prop, receiver) {
        if (prop === 'workspaceFiles' && !allowed.has('remote.workspaceFiles')) {
          throw new Error('cannot get property "remote.workspaceFiles" without inject')
        }
        return Reflect.get(target, prop, receiver)
      },
    })
  }
  const ctx = {
    locale,
    remote,
    layout,
    sidebarRight,
    sidebarRightTabs,
    shortcuts: {
      register(command) {
        record.shortcuts.push(command)
        return () => {}
      },
    },
    effect(fn, label) {
      record.effects.push(label)
      const dispose = fn()
      return typeof dispose === 'function' ? dispose : () => {}
    },
    inject(deps, callback) {
      record.injections.push(deps)
      const scoped = Object.create(ctx)
      scoped.remote = guarded(deps)
      callback(scoped)
    },
    slots: {
      inject(name, callback) {
        record.injected.push(name)
        return callback()
      },
      register(options, component) {
        record.registrations.push({ ...options, component })
        return () => {}
      },
      registerFactory() { return () => {} },
    },
  }
  return { ctx, record }
}


// ---- activation -----------------------------------------------------------
console.log('activation')
const React = stubReact()
const log = []
const remote = stubRemote(log)
const loaded = []
const window = {
  __ModuleLoader__: {
    load(spec) { loaded.push(spec) },
  },
}
// The shell's navigation column: `ideSidebarCollapsed()` reads the frame marker,
// and `layout.toggleSidebar()` flips it — one shared flag so a fold is visible to
// the next restore, the way it is in the real shell.
const column = { collapsed: false }
// 外壳的网格轨道：网页版收起导航栏时第一段是 56px（桌面 macOS 是 0），插件要把
// 这条轨道一起收掉，否则左边留一条白边。桩里给个共享的 style，断言才看得见。
const frameEl = {
  hasAttribute: (name) => name === 'data-sidebar-collapsed' && column.collapsed,
  style: { gridTemplateColumns: '56px minmax(0px, 1fr) minmax(0px, 0px)' },
}
const sandbox = {
  window,
  console,
  React: undefined,
  document: {
    querySelector: (selector) => (selector === '[data-shell-overlay]'
      ? { parentElement: frameEl }
      : null),
    // 外壳节点也要能记属性：面板进入时会在 <html> 上打「代码工作区打开」的标记，
    // CSS 靠它把收起后的导航窄条藏掉。
    documentElement: {
      lang: 'zh-CN',
      attributes: new Map(),
      setAttribute(name, value) { this.attributes.set(name, String(value)) },
      removeAttribute(name) { this.attributes.delete(name) },
      getAttribute(name) { return this.attributes.has(name) ? this.attributes.get(name) : null },
      hasAttribute(name) { return this.attributes.has(name) },
    },
  },
  navigator: { language: 'zh-CN' },
  localStorage: (() => {
    // A real map: persistence checks are meaningless against a no-op store.
    const map = new Map()
    return {
      getItem: (key) => (map.has(key) ? map.get(key) : null),
      setItem: (key, value) => { map.set(key, String(value)) },
      removeItem: (key) => { map.delete(key) },
    }
  })(),
  // The client half talks to its own Host routes over fetch; answer the two it
  // uses so the wiring is exercised rather than silently failing.
  fetch: async (url, init) => {
    const path = String(url).replace(/^https?:\/\/[^/]+/, '')
    if (path.includes('dsh-ide/diff')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({ ok: true, value: { untracked: false, hunks: [{ start: 2, end: 3, kind: 'added' }] } }),
      }
    }
    return { ok: false, status: 404, json: async () => ({ ok: false, error: { code: 'not-found' } }) }
  },
  innerWidth: 1440,
  innerHeight: 900,
  URL,
  Event: class { constructor(type) { this.type = type } },
  addEventListener: () => {},
  removeEventListener: () => {},
  dispatchEvent: (event) => { log.push(['event', event?.type ?? '']); return true },
  setTimeout,
  clearTimeout,
  AbortController,
  queueMicrotask,
}
sandbox.globalThis = sandbox
vm.createContext(sandbox)
vm.runInContext(bundle, sandbox, { filename: 'client.js' })

check(loaded.length === 1, 'bundle registers exactly one module', `saw ${loaded.length}`)
const spec = loaded[0]
const moduleExports = spec.factory((id) => {
  if (id === 'react') return React
  throw new Error(`unexpected require(${id})`)
})
check(typeof moduleExports.apply === 'function', 'factory returns apply()')
check(Array.isArray(moduleExports.inject), 'factory declares its inject list', String(moduleExports.inject))

const { ctx, record } = stubContext(remote, log)

// Model self-check: the guard must reject an undeclared namespace access.
let guardRejects = false
try {
  ctx.inject(['remote'], (scoped) => { void scoped.remote.workspaceFiles })
} catch (error) {
  guardRejects = /without inject/.test(String(error?.message ?? error))
}
check(guardRejects, 'the harness models the Remote namespace inject rule')

moduleExports.apply(ctx)

const names = record.registrations.map((entry) => entry.name)
check(names.includes('main'), 'registers the centre panel', names.join(','))
check(names.includes('conversation.header.leading'), 'registers the header entry', names.join(','))
check(names.includes('sidebar.footer.action'), 'registers the footer action', names.join(','))
check(names.includes('shell.overlay'), 'registers the session tracker', names.join(','))
check(names.includes('sidebar.right.pane.tab'), 'registers the floating conversation body', names.join(','))

const main = record.registrations.find((entry) => entry.name === 'main')
check(main?.key === 'dsh-ide-window:code', 'main key matches the sidebar entry id', main?.key)
const headerEntry = record.registrations.find((entry) => entry.name === 'conversation.header.leading')
check(typeof headerEntry?.component === 'function', 'header entry is a component')
check(!names.includes('sidebar.panellist'), 'no left-sidebar entry is registered', names.join(','))
check(typeof main?.component === 'function', 'main panel is a component')
const registeredTypes = record.chatTypes ?? []
const fileType = registeredTypes.find((entry) => entry.id === 'dsh-ide-window:file')
check(fileType?.priority === 'extension', 'file type declares the highest band', String(fileType?.priority))
const claimPattern = (fileType?.patterns ?? [])[0]
check(claimPattern === 'dsh-resource://file/session/**', 'file type claims session-scoped file addresses', JSON.stringify(fileType?.patterns))
// Ranking inside a band is by matched pattern length, so the precise claim must
// be the longer string than the generic one another viewer declares.
check(String(claimPattern).length > 'dsh-resource://file/**'.length, 'the claim outranks the generic file pattern by length', String(claimPattern?.length))
check(typeof fileType?.canOpen === 'function', 'file type can veto an address')

// ---- data layer -----------------------------------------------------------
const store = main.inject().store
check(typeof store?.rememberSession === 'function', 'panel inject exposes the store')
check(store.getState().annotate?.['Main.java'] !== true, 'Git annotate starts off')

// ---- workspaceFiles wire compatibility (DSH 0.3 -> 0.4) --------------------
{
  const compare = new Function(`${sourceFunction('ideVersionCompare', '10-core.js')}\nreturn ideVersionCompare`)()
  check(compare('0.4.0-alpha.2', '0.4.0-alpha.2') === 0, 'same DSH versions compare equal')
  check(compare('0.4.0-rc.1', '0.4.0-alpha.2') > 0, 'a later prerelease compares newer')
  check(compare('0.4.0', '0.4.0-rc.1') > 0, 'a release is newer than its prereleases')
  check(compare('0.3.0-rc.4', '0.4.0-alpha.2') < 0, 'DSH 0.3 sorts before 0.4')
  const argsOf = new Function('IDE_WORKSPACE_FILES_LOCATION_SINCE', [
    sourceFunction('ideVersionCompare', '10-core.js'),
    sourceFunction('ideWorkspaceFilesUseLocation', '10-core.js'),
    sourceFunction('ideWorkspaceFileArgs', '10-core.js'),
    'return ideWorkspaceFileArgs',
  ].join('\n'))('0.4.0-alpha.2')
  const signal = { cancelled: false }
  const request = { query: 'main' }
  const range = { offset: 1 }
  const nextList = argsOf('list', 's1', '/work/app/src', [signal], '0.4.0-rc.1')
  check(nextList[1]?.path === '/work/app/src' && nextList[2] === signal, 'DSH 0.4 list carries a WorkspaceLocation', JSON.stringify(nextList))
  const nextRead = argsOf('read', 's1', '/work/app/src/A.java', [range, signal], '0.4.0-rc.1')
  check(nextRead[1]?.path === '/work/app/src/A.java' && nextRead[2] === range && nextRead[3] === signal,
    'DSH 0.4 read carries a WorkspaceLocation before the range')
  const nextSearch = argsOf('search', 's1', '/work/app', [request, signal], '0.4.0-rc.1')
  check(nextSearch[1]?.path === '/work/app' && nextSearch[2] === request && nextSearch[3] === signal,
    'DSH 0.4 search carries a WorkspaceLocation before the request')
  const nextChanges = argsOf('changes', 's1', '/work/app/src', [signal], '0.4.0-rc.1')
  check(nextChanges[1]?.path === '/work/app/src' && nextChanges[2] === signal,
    'DSH 0.4 changes carries a WorkspaceLocation')
  const oldList = argsOf('list', 's1', '/work/app/src', [signal], '0.3.0-rc.4')
  check(oldList[1] === '/work/app/src' && oldList[2] === signal, 'DSH 0.3 list still gets a path string')
  const oldSearch = argsOf('search', 's1', '/work/app', [request, signal], '0.3.0-rc.4')
  check(oldSearch.length === 3 && oldSearch[1] === request && oldSearch[2] === signal,
    'DSH 0.3 search keeps its old three-argument shape', JSON.stringify(oldSearch))
  const alpha1 = argsOf('list', 's1', '/work/app/src', [], '0.4.0-alpha.1')
  const alpha2 = argsOf('list', 's1', '/work/app/src', [], '0.4.0-alpha.2')
  check(typeof alpha1[1] === 'string' && alpha2[1]?.path === '/work/app/src',
    'the WorkspaceLocation floor is exactly 0.4.0-alpha.2')
  check(argsOf('list', 's1', '/work/app/src', [], '')[1] === '/work/app/src',
    'an unknown running version keeps the legacy shape')
  check(Array.isArray(moduleExports.inject) && moduleExports.inject.includes('remote.agentPresets'),
    'the remote agentPresets namespace is declared as an inject key')
}

store.toggleAnnotate('Main.java')
check(store.getState().annotate?.['Main.java'] === true, 'Git annotate turns on')
store.toggleAnnotate('Main.java')
check(store.getState().annotate?.['Main.java'] !== true, 'Git annotate turns off again')

// 顶部 toast 是所有功能的共用横幅，但 Git 窗口标题处只能用 Git 操作自己的消息。
check(typeof store.setGitNotice === 'function', 'the store exposes a Git-scoped notice')
store.setGitNotice('git ok')
check(store.getState().liveNotice === 'git ok' && store.getState().noticeSource === 'git',
  'a Git operation marks its notice as Git-scoped', JSON.stringify(store.getState().noticeSource))
store.setNotice('no definition')
check(store.getState().liveNotice === 'no definition' && store.getState().noticeSource === 'general',
  'a code navigation notice replaces the Git scope', JSON.stringify(store.getState().noticeSource))
store.setNotice('')
check(bundle.includes("state.liveNotice === '' || state.noticeSource !== 'git'"),
  'the Git window only renders the notice when it is Git-scoped')
store.setLspUpdateNotice({ installed: '0.1.0', latest: '0.2.0' })
check(store.getState().lspUpdateNotice?.installed === '0.1.0' && store.getState().lspUpdateNotice?.latest === '0.2.0',
  'the store keeps the language-service update notice')
store.setLspUpdateNotice(null)
check(store.getState().lspUpdateNotice === null, 'the language-service update notice can be dismissed')
store.setLspUpdateNotices([
  { package: 'dsh-lsp-java', installed: '0.1.0', latest: '0.2.0' },
  { package: 'dsh-lsp-kotlin', installed: '0.0.3', latest: '0.0.4' },
])
check(store.getState().lspUpdateNotice?.package === 'dsh-lsp-java'
  && store.getState().lspUpdateQueue?.length === 1,
  'several outdated language servers queue their update notices')
store.dismissLspUpdateNotice()
check(store.getState().lspUpdateNotice?.package === 'dsh-lsp-kotlin'
  && store.getState().lspUpdateQueue?.length === 0,
  'dismissing one notice advances to the next queued language server')
store.setLspUpdateNotice(null)
check(store.getState().lspUpdateNotice === null, 'clearing the update notice also clears the queue')

const tick = () => new Promise((resolve) => setTimeout(resolve, 0))
store.rememberSession('session-1')
store.setRoot('/tmp/workspace-only')
await tick()
const listed = store.getState()
check(listed.sessionId === 'session-1', 'session adopted')
check(listed.rootPath === '/tmp/workspace-only', 'root adopted', listed.rootPath)
check(listed.dirs['']?.entries?.length === 3, 'root directory listed', JSON.stringify(listed.dirs['']))

store.toggleDir('src')
await tick()
check(store.getState().expanded.includes('src'), 'directory expanded')
check(store.getState().dirs.src?.entries?.length === 1, 'child directory listed')
check(log.some((entry) => entry[0] === 'changes'), 'a watch stream opened for the root')

store.openFile('Main.java')
await tick()
const withTab = store.getState()
check(withTab.tabs.length === 1, 'file tab opened')
check(withTab.activePath === 'Main.java', 'opened tab is active')
check(withTab.tabs[0].status === 'ready', 'file read', withTab.tabs[0].error)
check(withTab.tabs[0].lines === 6, 'line count reported', String(withTab.tabs[0].lines))
// The change ranges arrive after the text, so give the fetch a turn.
await new Promise((resolve) => setTimeout(resolve, 20))
const changedTab = store.getState().tabs[0]
check(changedTab?.changes?.hunks?.length === 1, 'the change bar ranges are loaded for the tab', JSON.stringify(changedTab?.changes))
check(changedTab?.changes?.hunks?.[0]?.kind === 'added', 'the hunk kind is preserved', String(changedTab?.changes?.hunks?.[0]?.kind))
check(log.some((entry) => entry[0] === 'read' && String(entry[2]).endsWith('/Main.java')), 'read used the absolute path')

store.closeTab('Main.java')
check(store.getState().tabs.length === 0 && store.getState().activePath === null, 'tab closed')

// ---- refresh re-reads healthy tabs -----------------------------------------
store.openFile('Main.java')
await tick()
const readCount = () => log.filter((entry) => entry[0] === 'read').length
const beforeRefresh = readCount()
store.refreshAll()
await tick()
check(readCount() > beforeRefresh, 'refresh re-reads an open tab', String(readCount() - beforeRefresh))
const refreshedDiff = log.filter((entry) => entry[0] === 'search' || entry[0] === 'read').length
void refreshedDiff

// The same call is what a directory invalidation uses, so both paths re-read.
const beforeTabsRefresh = readCount()
store.refreshTabs()
await tick()
check(readCount() > beforeTabsRefresh, 'refreshing tabs re-reads every open file', String(readCount() - beforeTabsRefresh))

store.closeTab('Main.java')

store.setFilter('readme')
check(store.getState().filter === 'readme', 'filter applied')
store.setFilter('')

// ---- workspace search ------------------------------------------------------
const searchCalls = () => log.filter((entry) => entry[0] === 'search').length
const settle = () => new Promise((resolve) => setTimeout(resolve, 260))
const before0 = searchCalls()
store.setFilter('main')
check(store.getState().search.status === 'loading' || searchCalls() === before0, 'search is debounced before it runs')
await settle()
const searched = store.getState().search
check(searched.status === 'ready', 'search completed', searched.status)
check(searched.matches.length === 1 && searched.matches[0].path === 'Main.java', 'search finds a file that was never expanded', JSON.stringify(searched.matches))
check(searchCalls() === before0 + 1, 'one search per settled query', String(searchCalls() - before0))
check(log.some((entry) => entry[0] === 'search' && entry[2]?.respectGitignore === true), 'search keeps gitignore rules')

// Two keystrokes inside the debounce window collapse into a single query.
const before1 = searchCalls()
store.setFilter('mai')
store.setFilter('main')
await settle()
check(searchCalls() === before1 + 1, 'typing collapses into one debounced search', String(searchCalls() - before1))

store.setFilter('')
check(store.getState().search.status === 'idle' && store.getState().search.matches.length === 0, 'clearing the box resets search')

// ---- view persistence ------------------------------------------------------
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
store.openFile('Main.java')
await tick()
store.rememberSession('session-2')
await tick()
check(store.getState().tabs.length === 1, 'a Session change keeps the open tabs', JSON.stringify(store.getState().tabs.map((entry) => entry.path)))
check(store.getState().activePath === 'Main.java', 'the active tab survives a Session change', String(store.getState().activePath))

await sleep(520)
const viewRaw = sandbox.localStorage.getItem('dsh-ide-window:view')
let viewMap
try { viewMap = JSON.parse(viewRaw) } catch { viewMap = undefined }
check(viewMap !== undefined && viewMap !== null, 'the view is persisted', String(viewRaw).slice(0, 80))
const savedView = viewMap?.['/tmp/workspace-only']
check(savedView?.tabs?.[0]?.path === 'Main.java', 'the persisted view names the open file', JSON.stringify(savedView?.tabs))

store.closeTab('Main.java')
const restored = store.restoreView()
await tick()
check(restored === true, 'restoring a saved view reports success')
check(store.getState().tabs.length === 1 && store.getState().tabs[0].path === 'Main.java', 'restoring reopens the saved file')
check(store.getState().tabs[0].status === 'ready', 'a restored file is loaded, not left loading', store.getState().tabs[0].error)
store.closeTab('Main.java')

const before = log.length
store.refreshAll()
await tick()
check(log.length > before, 'refresh re-read directories')

// ---- project switching -----------------------------------------------------
// The Session owns the project: `setRoot` is what a switched workspace does.
store.setRoot('/tmp/other-project')
check(store.getState().rootPath === '/tmp/other-project', 'switching projects re-roots the panel', String(store.getState().rootPath))
await tick()

// ---- navigation history ----------------------------------------------------
sandbox.localStorage.removeItem('dsh-ide-window:view')
const navStore = main.inject().store
navStore.rememberSession('session-1')
navStore.setRoot('/tmp/workspace-only')
await tick()
check((navStore.getState().historyBack ?? []).length === 0, 'history starts empty')
navStore.openAt('Main.java', 5)
await tick()
navStore.openAt('src/App.ts', 3)
await tick()
check(navStore.getState().activePath === 'src/App.ts', 'a second jump becomes the active tab', String(navStore.getState().activePath))
check((navStore.getState().historyBack ?? []).length === 1, 'the first position is remembered', String((navStore.getState().historyBack ?? []).length))

check(navStore.goBack() === true, 'back reports success')
await tick()
const afterBack = navStore.getState()
check(afterBack.activePath === 'Main.java', 'back returns to the previous file', String(afterBack.activePath))
check(afterBack.tabs.find((entry) => entry.path === 'Main.java')?.reveal === 5, 'back restores the previous line', String(afterBack.tabs.find((entry) => entry.path === 'Main.java')?.reveal))
check((afterBack.historyForward ?? []).length === 1, 'back fills the forward stack')

check(navStore.goForward() === true, 'forward reports success')
await tick()
const afterForward = navStore.getState()
check(afterForward.activePath === 'src/App.ts', 'forward returns to the next file', String(afterForward.activePath))
check((afterForward.historyBack ?? []).length === 1, 'forward fills the back stack again')

// A new navigation drops the forward stack, the way an editor does.
navStore.goBack()
await tick()
navStore.openAt('Main.java', 1)
await tick()
check((navStore.getState().historyForward ?? []).length === 0, 'a fresh jump clears the forward stack')

// 历史回退按**行**定位，不按像素：像素偏移会随字号/内容漂移，回退时落在
// 哪一行不可预期（用户实测：上一步/下一步看不到刚才那个方法）。
// 从文件树打开、手工滚过的文件没有「跳转行」，就把视口顶端那一行记成锚点。
navStore.closeTab('src/App.ts')
navStore.openFile('src/App.ts')
await tick()
check((navStore.getState().tabs.find((entry) => entry.path === 'src/App.ts')?.reveal ?? null) === null,
  'a tree-opened file has no jump line')
navStore.rememberScroll('src/App.ts', 2400)
navStore.openAt('Main.java', 10)
await tick()
const anchor = navStore.getState().historyBack.at(-1)
check(anchor?.top === 2400, 'the scroll offset is still recorded', String(anchor?.top))
check(anchor?.line === 121, 'the top visible line becomes the history anchor', String(anchor?.line))
navStore.goBack()
await tick()
const afterScrollBack = navStore.getState()
check(afterScrollBack.activePath === 'src/App.ts', 'back returns to the scrolled file', String(afterScrollBack.activePath))
const restoredTab = afterScrollBack.tabs.find((entry) => entry.path === 'src/App.ts')
check(restoredTab?.reveal === 121, 'back reveals that exact line, not a pixel offset', String(restoredTab?.reveal))
check(restoredTab?.revealApplied !== 121, 'the restored line stays unapplied until the view scrolls to it')

// 同一个文件里连续「上一步」：每一步都要落到不同的行（以前只恢复偏移，行号
// 一直是 0，视图看不出区别，用户以为中间几步被吞了）。
navStore.openAt('src/App.ts', 20)
await tick()
navStore.openAt('src/App.ts', 60)
await tick()
navStore.openAt('Main.java', 12)
await tick()
check(navStore.goBack() === true, '回退到同一文件里的后一处位置')
await tick()
const sameFileLater = navStore.getState()
check(sameFileLater.tabs.find((entry) => entry.path === 'src/App.ts')?.reveal === 60, '第一次回退落到后一处行号', String(sameFileLater.tabs.find((entry) => entry.path === 'src/App.ts')?.reveal))
check(navStore.goBack() === true, '再回退到同一文件里的前一处位置')
await tick()
const sameFileEarlier = navStore.getState()
const earlierTab = sameFileEarlier.tabs.find((entry) => entry.path === 'src/App.ts')
check(sameFileEarlier.activePath === 'src/App.ts', '第二次回退仍在同一文件', String(sameFileEarlier.activePath))
check(earlierTab?.reveal === 20, '第二次回退落到前一处行号', String(earlierTab?.reveal))
check(earlierTab?.reveal !== 60, '两步恢复的是不同的行')

// 回退要回到「用户双击/点击的那一行」，而不是这个标签上一次跳转的落点：
// 用户在第 50 行双击 `supplierService.page(query)` 跳走时，`reveal` 可能还停在
// 上一次跳转留下的第 25 行（import），回退就会选中 import 行（用户实测）。
navStore.openAt('src/App.ts', 25)
await tick()
navStore.setCursor('src/App.ts', 50)
navStore.openAt('Main.java', 3)
await tick()
check(navStore.getState().historyBack.at(-1)?.line === 50, '光标所在行优先于旧的跳转行',
  JSON.stringify(navStore.getState().historyBack.at(-1)))
navStore.goBack()
await tick()
check(navStore.getState().tabs.find((entry) => entry.path === 'src/App.ts')?.reveal === 50,
  '回退落到用户双击的那一行', String(navStore.getState().tabs.find((entry) => entry.path === 'src/App.ts')?.reveal))
// 光标属于别的文件时不参与：否则会拿 B 的行号去记 A 的位置。
navStore.openAt('src/App.ts', 20)
await tick()
navStore.setCursor('Main.java', 7)
navStore.openAt('Main.java', 3)
await tick()
check(navStore.getState().historyBack.at(-1)?.line === 20, '别的文件的光标不影响当前文件的锚点',
  JSON.stringify(navStore.getState().historyBack.at(-1)))

// 同一个位置连续「跳转」只在历史里留一条：双击一个定义就在当前行的符号，不该
// 多出一步原地不动的回退。
navStore.openAt('Main.java', 12)
await tick()
navStore.openAt('Main.java', 12)
await tick()
const repeatedLength = (navStore.getState().historyBack ?? []).length
navStore.openAt('Main.java', 12)
await tick()
check((navStore.getState().historyBack ?? []).length === repeatedLength, '重复跳回同一处不再多留一步', `${repeatedLength} -> ${(navStore.getState().historyBack ?? []).length}`)

// 跳到**已经打开的** jar 源码标签也要记一步。以前只有「新开 jar 标签」才记历史，
// 于是从 Controller 双击进依赖 jar 里的常量、再按后退：历史里没有来源，回不去。
// （用户实测：SupplierController → UrlVersionConstant.VERSION_V1，后退没反应。）
const jarEntry = {
  className: 'com.yibuyun.framework.web.base.UrlVersionConstant',
  jar: '/m2/framework-sources.jar',
  text: 'class UrlVersionConstant {\n  String VERSION_V1 = "v1";\n}',
  line: 2,
}
const jarPath = `#jar#${jarEntry.className}`
navStore.openAt('Main.java', 7)
await tick()
navStore.openJarSource(jarEntry)
await tick()
check(navStore.getState().activePath === jarPath, '第一次跳进 jar 标签', String(navStore.getState().activePath))
check(navStore.goBack() === true, '从新开的 jar 标签后退')
await tick()
check(navStore.getState().activePath === 'Main.java', '后退回到来源文件', String(navStore.getState().activePath))

// 第二次：标签已经存在，走的是「切到已有标签」分支。从一个**别的**文件跳过去，
// 来源位置必须真的进历史（不能靠上一条 openAt 顺手留下的记录蒙混过关）。
navStore.openAt('src/App.ts', 3)
await tick()
navStore.openJarSource(jarEntry)
await tick()
check(navStore.getState().activePath === jarPath, '第二次跳进已存在的 jar 标签', String(navStore.getState().activePath))
check((navStore.getState().historyBack ?? []).at(-1)?.path === 'src/App.ts', '跳到已打开的 jar 标签也会记下来源',
  JSON.stringify((navStore.getState().historyBack ?? []).at(-1)))
check(navStore.goBack() === true, '从已打开的 jar 标签后退')
await tick()
check(navStore.getState().activePath === 'src/App.ts', '后退回到调用它的文件', String(navStore.getState().activePath))

// jar 标签关掉后，指向它的历史条目已经无从恢复：后退要跳过它，而不是为合成路径
// 新开一个假标签去读不存在的文件。
navStore.openJarSource(jarEntry)
await tick()
navStore.openAt('Main.java', 11)
await tick()
navStore.closeTab(jarPath)
check(navStore.goBack() === true, 'jar 标签关掉后仍能后退')
await tick()
check(navStore.getState().activePath === 'src/App.ts', '失效的 jar 条目被跳过，退回上一个真实位置', String(navStore.getState().activePath))
check(!navStore.getState().tabs.some((entry) => String(entry.path).startsWith('#jar#')), '不会为合成路径新开假标签')
// 这组用例用的是同一个 store：关掉标签，别让后面的 jar 用例找到这个「旧」标签。
navStore.closeTab(jarPath)

// 换工作区要清空导航状态：历史/光标/滚动存的都是相对路径，在另一个项目里
// 指向的是别的文件，跨项目「上一步」会跳错（用户要求）。
navStore.openAt('Main.java', 5)
await tick()
navStore.rememberScroll('Main.java', 400)
navStore.setCursor('Main.java', 20)
check((navStore.getState().historyBack ?? []).length > 0, '换工作区前历史里有条目')
navStore.setRoot('/tmp/another-project')
await tick()
const switched = navStore.getState()
check((switched.historyBack ?? []).length === 0 && (switched.historyForward ?? []).length === 0,
  '换工作区清空前进/后退历史', `${switched.historyBack?.length}/${switched.historyForward?.length}`)
check(switched.cursor === null, '换工作区清空光标行', JSON.stringify(switched.cursor))
check(switched.scroll['Main.java'] === undefined, '换工作区清空按相对路径记的滚动位置', String(switched.scroll['Main.java']))
check(navStore.goBack() === false, '换工作区后「上一步」不可用')
navStore.setRoot('/tmp/workspace-only')
await tick()

// 嵌套泛型的返回类型不能漏掉方法声明：漏了之后调用点会被归到「字段或静态块」，
// 实际它就在 `selectPage` 里（用户实测：第 47 行明明是方法体）。
const declarationsOf = new Function(
  `${grabSource('ideDeclarations', '30-code.js')}\nreturn ideDeclarations`,
)()
const nestedLines = [
  'public class OrderClearingController {',
  '    private final OrderClearingService orderClearingService;',
  '',
  '    @PostMapping("/page")',
  '    public DataResponse<PageRespVo<OrderClearingRecordResp>> selectPage(',
  '        @Valid @RequestBody OrderClearingPageQuery query) {',
  '        return DataResponse.ok(orderClearingService.selectPage(query));',
  '    }',
  '}',
]
const nestedFound = declarationsOf(nestedLines, 0, 6)
check(nestedFound.length === 1, 'a nested generic return type still yields one declaration', JSON.stringify(nestedFound))
check(nestedFound[0]?.name === 'selectPage' && nestedFound[0]?.index === 4,
  'the declaration is the multi-line selectPage', JSON.stringify(nestedFound[0]))
check(declarationsOf(['    public PageRespVo<Foo> selectPage('], 0, 1).length === 1,
  'a single-level generic return type still matches')
check(declarationsOf(['    public <T> T pick(', '        List<T> rows) {'], 0, 2).length === 0,
  'a generic method type parameter is not claimed as a declaration (unchanged)')

// An untracked file has no blame rows at all; the column must still say so
// instead of rendering empty cells.
const annotateRowsFor = new Function(
  `${grabSource('ideAnnotateRows', '30-code.js')}\nreturn ideAnnotateRows`,
)()
const untrackedRows = annotateRowsFor(new Map(), 3, '未提交', true)
check(untrackedRows.get(1)?.label === '未提交', 'an untracked file annotates every line as uncommitted', String(untrackedRows.get(1)?.label))
const trackedRows = annotateRowsFor(new Map([[1, { author: 'dev', date: '2026/11/16', time: 1, uncommitted: false }]]), 2, '未提交', false)
check(trackedRows.get(1)?.label === '2026/11/16 dev', 'attributed lines keep date and author', String(trackedRows.get(1)?.label))
check((trackedRows.get(2)?.label ?? 'x') === '', 'lines git skipped stay blank when the file is tracked', String(trackedRows.get(2)?.label))

/** Extract one top-level function's source from a client fragment, for unit checks. */
function grabSource(name, file = '10-core.js') {
  const source = readFileSync(new URL(`../src/client/${file}`, import.meta.url), 'utf8')
  const constant = source.indexOf(`const ${name} = `)
  if (constant >= 0 && source.indexOf(`function ${name}(`) < 0) {
    // A regex literal has no brackets to balance: take the whole line.
    const afterEquals = source.slice(source.indexOf('=', constant) + 1).trimStart()
    if (afterEquals.startsWith('/')) return source.slice(constant, source.indexOf('\n', constant))
    // Multi-line literals: stop where the brackets opened by the initializer close.
    let depth = 0
    let started = false
    for (let index = source.indexOf('=', constant); index < source.length; index += 1) {
      const char = source[index]
      if (char === '[' || char === '{' || char === '(') {
        depth += 1
        started = true
      } else if (char === ']' || char === '}' || char === ')') {
        depth -= 1
        // Only a body/array/object close ends the literal: returning on the
        // parameter list's `)` would cut an arrow function in half.
        if (started && depth === 0 && (char === '}' || char === ']')) return source.slice(constant, index + 1)
      } else if (char === '\n' && !started) {
        return source.slice(constant, index)
      }
    }
    return source.slice(constant)
  }
  const start = source.indexOf(`function ${name}(`)
  if (start < 0) throw new Error(`missing ${name}`)
  let depth = 0
  for (let index = source.indexOf('{', start); index < source.length; index += 1) {
    if (source[index] === '{') depth += 1
    else if (source[index] === '}') {
      depth -= 1
      if (depth === 0) return source.slice(start, index + 1)
    }
  }
  throw new Error(`unbalanced ${name}`)
}

// ---- git status parsing ----------------------------------------------------
{
  const hostSource = readFileSync(new URL('../index.js', import.meta.url), 'utf8')
  const parseBody = (() => {
    const start = hostSource.indexOf('function parseStatus(')
    let depth = 0
    for (let index = hostSource.indexOf('{', start); index < hostSource.length; index += 1) {
      if (hostSource[index] === '{') depth += 1
      else if (hostSource[index] === '}') {
        depth -= 1
        if (depth === 0) return hostSource.slice(start, index + 1)
      }
    }
    throw new Error('parseStatus not found')
  })()
  const parse = new Function(`${parseBody}\nreturn parseStatus`)()
  // The route reads the NUL-separated form, so the fixture is that wire shape:
  // a rename carries its original path as the field after the new one.
  const entries = parse(' M a/B.java\0A  c/D.java\0R  new/E.java\0old/E.java\0?? notes.md\0')
  check(entries.length === 4, 'every file becomes an entry', String(entries.length))
  check(entries[0].status === 'M' && entries[0].path === 'a/B.java', 'a modification keeps its code', JSON.stringify(entries[0]))
  check(entries[1].status === 'A', 'an addition keeps its code', JSON.stringify(entries[1]))
  check(entries[2].path === 'new/E.java', 'a rename reports the new path', JSON.stringify(entries[2]))
  check(entries[3].status === '??', 'an untracked file is reported as such', JSON.stringify(entries[3]))
  check(parse('').length === 0, 'empty output yields nothing')

}

/**
 * One function out of the Host half or a client fragment, for a direct call here.
 *
 * `grabSource` stops at the first `}`, which is the end of a destructured
 * parameter list rather than of the body; this variant walks the parameter list
 * first so `idePaletteEntries({ category, … })` survives.
 */
function sourceFunction(name, file = undefined) {
  const source = file === undefined
    ? readFileSync(new URL('../index.js', import.meta.url), 'utf8')
    : readFileSync(new URL(`../src/client/${file}`, import.meta.url), 'utf8')
  const start = source.indexOf(`function ${name}(`)
  if (start < 0) throw new Error(`missing ${name}`)
  let parens = 0
  let index = source.indexOf('(', start)
  for (; index < source.length; index += 1) {
    if (source[index] === '(') parens += 1
    else if (source[index] === ')') {
      parens -= 1
      if (parens === 0) break
    }
  }
  // Braces inside strings and comments are not structure: a function that
  // compares against `'{'` would otherwise look unbalanced.
  const skipQuoted = (from) => {
    const quote = source[from]
    for (let scan = from + 1; scan < source.length; scan += 1) {
      if (source[scan] === '\\') {
        scan += 1
        continue
      }
      if (source[scan] === quote) return scan + 1
    }
    return source.length
  }
  let depth = 0
  for (index = source.indexOf('{', index); index < source.length; index += 1) {
    const char = source[index]
    if (char === "'" || char === '"' || char === '`') {
      index = skipQuoted(index) - 1
      continue
    }
    if (char === '/' && source[index + 1] === '/') {
      index = source.indexOf('\n', index)
      if (index < 0) break
      continue
    }
    if (char === '/' && source[index + 1] === '*') {
      index = source.indexOf('*/', index + 2) + 1
      continue
    }
    if (char === '{') depth += 1
    else if (char === '}') {
      depth -= 1
      if (depth === 0) return source.slice(start, index + 1)
    }
  }
  throw new Error(`unbalanced ${name}`)
}

// The client's path helpers read `idePlatform` from their module; extracted
// functions evaluate in the global scope, so give them the macOS instance once.
{
  const platformOf = new Function(`${sourceFunction('idePlatformOf', '06-platform.js')}\nreturn idePlatformOf`)()
  globalThis.idePlatform = platformOf('macos')
}

// ---- which host the guide page writes commands for -------------------------
{
  const hostIsMac = new Function(`${sourceFunction('ideHostIsMacos', '06-platform.js')}\nreturn ideHostIsMacos`)()
  const previousRuntime = globalThis.ideRuntimeContext
  const previousNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
  const cases = [
    [{ platform: 'macos' }, 'MacIntel', true, 'a desktop macOS profile is macOS'],
    [{ platform: 'windows' }, 'MacIntel', false, 'a desktop Windows profile stays Windows'],
    [{ platform: 'web' }, 'MacIntel', true, 'a web profile on macOS reads the browser'],
    [{ platform: 'web' }, 'Win32', false, 'a web profile on Windows reads the browser'],
    [{ platform: 'web' }, 'Linux x86_64', false, 'an unknown web host is not mistaken for macOS'],
  ]
  for (const [runtime, navPlatform, expected, label] of cases) {
    globalThis.ideRuntimeContext = runtime
    Object.defineProperty(globalThis, 'navigator', {
      value: { platform: navPlatform, userAgent: navPlatform },
      configurable: true,
      writable: true,
    })
    check(hostIsMac() === expected, label, String(hostIsMac()))
  }
  if (previousRuntime === undefined) delete globalThis.ideRuntimeContext
  else globalThis.ideRuntimeContext = previousRuntime
  if (previousNavigator === undefined) delete globalThis.navigator
  else Object.defineProperty(globalThis, 'navigator', previousNavigator)
}

// ---- content-search extension scoping --------------------------------------
{
  const globs = new Function(`const MAX_GREP_EXTENSIONS = 40\n${sourceFunction('grepExtensionGlobs')}\nreturn grepExtensionGlobs`)()
  check(globs(['java']).join(' ') === '--glob *.java', 'one extension becomes one include glob', globs(['java']).join(' '))
  check(globs(['.TS']).join(' ') === '--glob *.ts', 'a leading dot is dropped and case normalised', globs(['.TS']).join(' '))
  check(globs(['java', 'kt']).length === 4, 'two extensions are two globs', String(globs(['java', 'kt']).length))
  check(globs(['../etc', 'java; rm', 'a b']).length === 0, 'anything that is not a bare extension is refused', JSON.stringify(globs(['../etc', 'java; rm', 'a b'])))
  check(globs(undefined).length === 0, 'an absent list scopes nothing', String(globs(undefined).length))
  check(globs(['java']).every((part) => !part.includes('!')), 'the scoping can only narrow, never negate', JSON.stringify(globs(['java'])))
}

// ---- 字体与行高 -----------------------------------------------------------
{
  const source = [
    grabSource('IDE_CODE_LINE_HEIGHT_DEFAULT', '10-core.js'),
    grabSource('IDE_CODE_LINE_HEIGHT_MIN', '10-core.js'),
    grabSource('IDE_CODE_LINE_HEIGHT_MAX', '10-core.js'),
    sourceFunction('ideCodeLineHeightPx', '10-core.js'),
  ].join('\n')
  const font = new Function(`${source}\nreturn { ideCodeLineHeightPx }`)()
  check(font.ideCodeLineHeightPx(12.5, 1.6) === 20, 'the default size and line height make a 20px row')
  check(font.ideCodeLineHeightPx(14, 1.2) === 17, 'a compact line height rounds to whole pixels')
  check(font.ideCodeLineHeightPx(12.5, 99) === 38, 'a line height above the range is clamped to 3x')
  check(font.ideCodeLineHeightPx(12.5, 0.1) === 13, 'a line height below the range is clamped to 1x')
  check(font.ideCodeLineHeightPx(undefined, undefined) === 20, 'missing values fall back to the defaults')
  const stackSource = [
    grabSource('IDE_FONT_STACK_FALLBACK', '10-core.js'),
    sourceFunction('ideFontStack', '10-core.js'),
  ].join('\n')
  const stack = new Function(`${stackSource}\nreturn { ideFontStack }`)()
  check(stack.ideFontStack('').includes('ui-monospace'), 'an empty family uses the system monospace stack')
  check(stack.ideFontStack('  ').includes('ui-monospace'), 'a blank family uses the system monospace stack')
  check(stack.ideFontStack('JetBrains Mono').startsWith('"JetBrains Mono", '), 'a chosen family is quoted and put first')
  check(!stack.ideFontStack('Bad"; color: red').includes(';'), 'css metacharacters are stripped from a family name')
  const coreSource = readFileSync(new URL('../src/client/10-core.js', import.meta.url), 'utf8')
  const applySource = readFileSync(new URL('../src/client/90-apply.js', import.meta.url), 'utf8')
  const fontSetters = (coreSource.match(/idePublishFont\(ideFontSnapshot\(state\)\)/g) ?? []).length
  check(fontSetters === 4, 'every font setter publishes the change', String(fontSetters))
  check(applySource.includes('idePublishFont(ideFontSnapshot(store.getState()))'),
    'the font contract is published once at start-up')
  const fontBundle = readFileSync(new URL('../client.js', import.meta.url), 'utf8')
  check(fontBundle.includes("'dsh-ide:font'") && fontBundle.includes('idePublishFont'),
    'the bundle carries the shared font event')
  for (const variable of ['--iw-font-mono', '--iw-font-size', '--iw-font-line-height', '--iw-tree-font-size']) {
    check(fontBundle.includes(variable), 'the shared font contract exposes ' + variable)
  }
  const familiesSource = grabSource('IDE_FONT_FAMILIES', '59-gesture-settings.js')
  const families = new Function(`${familiesSource}\nreturn IDE_FONT_FAMILIES`)()
  const familyNames = families.map((item) => item.name)
  check(new Set(familyNames).size === familyNames.length, 'font names are unique')
  check(families.every((item) => item.name !== ''), 'every font entry has a name')
  check(families.every((item) => item.url === '' || (item.url.startsWith('https://cdn.jsdelivr.net/') && item.url.endsWith('.woff2'))),
    'downloadable fonts point at a woff2 on the CDN', JSON.stringify(families.filter((item) => item.url !== '').map((item) => item.name)))
  check(stack.ideFontStack('Bad"; color: red').startsWith('"Bad color: red", '), 'a family with a quote is cleaned before quoting')

  // 刷新/更新后 FontFace 不会自己回来：启动时要按保存的字族补下载一次。
  const ensureSource = [
    familiesSource,
    sourceFunction('ideEnsureWebFont', '59-gesture-settings.js'),
  ].join('\n')
  const downloads = []
  const ensure = new Function('ideFontInstalled', 'ideLoadWebFont',
    `${ensureSource}\nreturn ideEnsureWebFont`)((name) => name === 'Menlo',
    async (name) => { downloads.push(name); return true })
  check(await ensure('') === false, 'an empty family never downloads')
  check(await ensure('Menlo') === false && downloads.length === 0, 'an installed system font is not downloaded')
  check(await ensure('JetBrains Mono') === true && downloads.includes('JetBrains Mono'),
    'a saved downloadable font is fetched again at start-up', downloads.join(','))
  check(await ensure('No Such Font') === false && downloads.length === 1, 'an unknown family is left alone')
}

// ---- 弹窗拖动 -------------------------------------------------------------
{
  const source = [
    grabSource('IDE_DRAG_DIALOGS', '15-drag.js'),
    grabSource('IDE_DRAG_HANDLES', '15-drag.js'),
    sourceFunction('ideDragTarget', '15-drag.js'),
  ].join('\n')
  const drag = new Function(`${source}\nreturn { ideDragTarget, handles: IDE_DRAG_HANDLES, dialogs: IDE_DRAG_DIALOGS, buttonSelector: 'button, input, textarea, select, a, .iw-palette-row' }`)()
  const node = (options) => ({
    insideHandle: options.handle === true,
    insideDialog: options.dialog !== false,
    button: options.button === true,
    closest(selector) {
      if (selector === drag.handles) return this.insideHandle ? this : null
      if (selector === drag.dialogs) return this.insideDialog ? this : null
      if (selector === drag.buttonSelector) return this.button ? this : null
      return null
    },
  })
  const head = node({ handle: true })
  check(drag.ideDragTarget({ target: head })?.handle === head, 'the popup header is a drag handle')
  check(drag.ideDragTarget({ target: node({ handle: true, button: true }) }) === undefined,
    'a button inside the header is not a drag handle')
  check(drag.ideDragTarget({ target: node({ handle: false }) }) === undefined,
    'a click outside a drag handle is ignored')
  check(drag.ideDragTarget({ target: head })?.dialog === head,
    'the enclosing dialog is resolved from the handle')
  check(drag.ideDragTarget({ target: null }) === undefined, 'a null target is ignored')
}

// ---- the palette's 「类」 and 「符号」 sources ----------------------------------
{
  const source = [
    grabSource('IDE_CODE_EXTENSIONS', '70-palette.js'),
    'const IDE_CODE_EXTENSION_SET = new Set(IDE_CODE_EXTENSIONS)',
    sourceFunction('ideIsCodePath', '70-palette.js'),
    sourceFunction('ideFqnOf', '70-palette.js'),
    sourceFunction('ideCodeReferenceOf', '70-palette.js'),
    grabSource('IDE_API_MAPPINGS', '70-palette.js'),
    sourceFunction('ideApiAnnotationName', '70-palette.js'),
    sourceFunction('ideAnnotationTextAt', '70-palette.js'),
    sourceFunction('ideApiAnnotationAt', '70-palette.js'),
    sourceFunction('ideApiFeignAt', '70-palette.js'),
    sourceFunction('ideApiPathsOf', '70-palette.js'),
    sourceFunction('ideApiVerbOf', '70-palette.js'),
    sourceFunction('ideApiMethodAfter', '70-palette.js'),
    sourceFunction('ideApiJoinPath', '70-palette.js'),
    sourceFunction('ideApiEndpointsOf', '70-palette.js'),
    sourceFunction('ideApiMatches', '70-palette.js'),
    sourceFunction('ideApiRank', '70-palette.js'),
    sourceFunction('ideClassName', '70-palette.js'),
    sourceFunction('ideSymbolPattern', '70-palette.js'),
    sourceFunction('ideSymbolOfLine', '70-palette.js'),
    sourceFunction('ideDirOf', '70-palette.js'),
    sourceFunction('ideWordEdges', '70-palette.js'),
    sourceFunction('ideMatchRank', '70-palette.js'),
    sourceFunction('ideFileRank', '70-palette.js'),
    sourceFunction('ideSymbolRank', '70-palette.js'),
    sourceFunction('ideActionRank', '70-palette.js'),
    sourceFunction('ideRankRows', '70-palette.js'),
    sourceFunction('idePaletteEntries', '70-palette.js'),
    sourceFunction('ideBasename', '10-core.js'),
  ].join('\n')
  const palette = new Function(`${source}\nreturn {
    ideIsCodePath, ideFqnOf, ideCodeReferenceOf, ideClassName, ideSymbolPattern, ideSymbolOfLine,
    ideMatchRank, ideFileRank, ideSymbolRank, ideActionRank, idePaletteEntries,
    ideApiEndpointsOf, ideApiMatches, ideApiRank,
  }`)()

  check(palette.ideIsCodePath('src/A.java') === true, 'a Java file is code', String(palette.ideIsCodePath('src/A.java')))
  check(palette.ideIsCodePath('src/A.JAVA') === true, 'the check ignores case', String(palette.ideIsCodePath('src/A.JAVA')))
  check(palette.ideIsCodePath('README.md') === false, 'markdown is not code', String(palette.ideIsCodePath('README.md')))
  check(palette.ideIsCodePath('pom.xml') === false, 'build config is not code', String(palette.ideIsCodePath('pom.xml')))
  check(palette.ideIsCodePath('Makefile') === false, 'an extension-less name is not claimed', String(palette.ideIsCodePath('Makefile')))

  // 类：文件即类，展示全限定名
  check(palette.ideFqnOf('order-service-application/src/main/java/com/x/OrderService.java') === 'com.x.OrderService',
    'a source root is stripped into a package name', palette.ideFqnOf('order-service-application/src/main/java/com/x/OrderService.java'))
  check(palette.ideFqnOf('src/test/java/com/x/OrderServiceTest.java') === 'com.x.OrderServiceTest',
    'a test source root is recognised too', palette.ideFqnOf('src/test/java/com/x/OrderServiceTest.java'))
  check(palette.ideFqnOf('pkg/a/B.java') === 'pkg.a.B', 'a path without a source root keeps its shape', palette.ideFqnOf('pkg/a/B.java'))

  // API 视图：Spring 的类级前缀 + 方法注解，多行注解与数组路径也要认。
  const controllerLines = [
    '@RestController',
    '@RequestMapping("/web/v1/after-sale")',
    'public class AfterSaleController {',
    '    @PostMapping("/page")',
    '    public DataResponse page(@RequestBody Req req) {',
    '        return null;',
    '    }',
    '    @GetMapping({"/detail", "list"})',
    '    public DataResponse detail() {',
    '        return null;',
    '    }',
    '    @PutMapping(',
    '        "/multi"',
    '    )',
    '    public DataResponse multi() {',
    '        return null;',
    '    }',
    '    @RequestMapping(value = "/x", method = RequestMethod.PUT)',
    '    public DataResponse x() {',
    '        return null;',
    '    }',
    '}',
  ]
  const endpoints = palette.ideApiEndpointsOf(controllerLines)
  check(endpoints.length === 5, 'five endpoints are parsed', JSON.stringify(endpoints))
  check(endpoints.some((item) => item.verb === 'POST' && item.path === '/web/v1/after-sale/page' && item.name === 'page'),
    'a class prefix and a method path are joined', JSON.stringify(endpoints[0]))
  check(endpoints.some((item) => item.verb === 'GET' && item.path === '/web/v1/after-sale/detail'),
    'an array path is expanded')
  check(endpoints.some((item) => item.verb === 'GET' && item.path === '/web/v1/after-sale/list'),
    'a relative array entry is joined with a slash')
  check(endpoints.some((item) => item.verb === 'PUT' && item.path === '/web/v1/after-sale/multi'),
    'a wrapped annotation is read to its closing paren')
  check(endpoints.some((item) => item.verb === 'PUT' && item.path === '/web/v1/after-sale/x'),
    'RequestMapping reads its RequestMethod verb')
  check(palette.ideApiMatches({ verb: 'POST', path: '/web/v1/after-sale/page', name: 'page' }, '/after-sale/page'),
    'a path fragment matches an endpoint')
  check(!palette.ideApiMatches({ verb: 'POST', path: '/web/v1/after-sale/page', name: 'page' }, '/nowhere'),
    'an absent fragment does not match')
  check(palette.ideApiRank({ verb: 'GET', path: '/a/page', name: 'page' }, '/a/page')
    > palette.ideApiRank({ verb: 'GET', path: '/a/page', name: 'page' }, 'page'),
    'an exact path outranks a name match')

  // Feign：`@FeignClient(path = ...)` 是整组的公共前缀，`name` 是服务名不是路径。
  const feignLines = [
    '@FeignClient(name = "bluewhale-order-service",',
    '        contextId = "bluewhalePaymentClient",',
    '        path = "/bluewhale-order/inner/v1/payment",',
    '        configuration = OpenFeignUserContentConfig.class)',
    'public interface PaymentClient {',
    '    @PostMapping("/yeepay/aggpay/order")',
    '    DataResponse<YeepayAggpayOrderCreateResp> createYeepayOrder(',
    '            @RequestBody @Valid YeepayAggpayOrderCreateReq req);',
    '}',
  ]
  const feignEndpoints = palette.ideApiEndpointsOf(feignLines)
  check(feignEndpoints.length === 1, 'a Feign interface yields one endpoint', JSON.stringify(feignEndpoints))
  check(feignEndpoints[0]?.path === '/bluewhale-order/inner/v1/payment/yeepay/aggpay/order',
    'the FeignClient path is used as the prefix', feignEndpoints[0]?.path)
  check(feignEndpoints[0]?.feign === true, 'a Feign endpoint is marked as such')
  check(feignEndpoints[0]?.client === 'bluewhale-order-service', 'the Feign service name is recorded')
  check(feignEndpoints[0]?.verb === 'POST', 'a Feign method keeps its HTTP verb')

  // Feign + 类级 @RequestMapping：两层前缀叠加。
  const feignWithMapping = palette.ideApiEndpointsOf([
    '@FeignClient(name = "svc")',
    '@RequestMapping("/v1")',
    'public interface X {',
    '    @GetMapping("/y")',
    '    Resp y();',
    '}',
  ])
  check(feignWithMapping.length === 1 && feignWithMapping[0].path === '/v1/y',
    'a class-level RequestMapping stacks on the Feign path', JSON.stringify(feignWithMapping))
  check(feignWithMapping[0]?.feign === true, 'the stacked endpoint is still a Feign call')
  // IDEA 的「复制引用」：com.x.Y / com.x.Y#member，只对源码文件有意义。
  check(palette.ideCodeReferenceOf('m/src/main/java/com/x/Order.java', '') === 'com.x.Order',
    'a source file reference is its FQN', palette.ideCodeReferenceOf('m/src/main/java/com/x/Order.java', ''))
  check(palette.ideCodeReferenceOf('m/src/main/java/com/x/Order.java', 'Order') === 'com.x.Order',
    'the type itself has no member suffix')
  check(palette.ideCodeReferenceOf('m/src/main/java/com/x/Order.java', 'findByOrderUniqueId') === 'com.x.Order#findByOrderUniqueId',
    'a member is appended after #', palette.ideCodeReferenceOf('m/src/main/java/com/x/Order.java', 'findByOrderUniqueId'))
  check(palette.ideCodeReferenceOf('m/src/test/kotlin/com/x/OrderTest.kt', 'test') === 'com.x.OrderTest#test',
    'test sources and Kotlin are referenceable too')
  check(palette.ideCodeReferenceOf('pom.xml', 'x') === '', 'a non-source file has no IDEA reference')
  check(palette.ideCodeReferenceOf('docs/README.md', '') === '', 'markdown has no IDEA reference')

  // 重载：IDEA 的复制引用要带参数类型（java.lang 也补全）。
  const refHelpers = new Function([
    'const idePlatform = { toPosix: (path) => String(path) }',
    grabSource('IDE_JAVA_LANG_TYPES', '70-palette.js'),
    sourceFunction('ideCodeReferenceOf', '70-palette.js'),
    sourceFunction('ideImportMapOf', '70-palette.js'),
    sourceFunction('idePackageOf', '70-palette.js'),
    sourceFunction('ideParameterPartsOf', '70-palette.js'),
    sourceFunction('ideParameterTypesOf', '70-palette.js'),
    `async ${sourceFunction('ideSymbolReferenceOf', '70-palette.js')}`,
    sourceFunction('ideDeclarations', '30-code.js'),
    sourceFunction('ideLangOf', '10-core.js'),
    sourceFunction('ideJavaFallbacksApply', '65-lsp.js'),
    sourceFunction('ideChainGenericAdapter', '66-callchain.js'),
    sourceFunction('ideChainLanguageAdapterOf', '66-callchain.js'),
    sourceFunction('ideEnclosingDeclaration', '66-callchain.js'),
    'return { ideParameterPartsOf, ideParameterTypesOf, ideSymbolReferenceOf }',
  ].join('\n'))()
  const overloadLines = [
    'public class S {',
    '    List<OrderEntity> generate(String billType,',
    '        Long objectId, String currency) {',
    '        return null;',
    '    }',
    '',
    '    void generate(String billType) {',
    '    }',
    '}',
  ]
  const parts = refHelpers.ideParameterPartsOf(overloadLines, 1, 'generate')
  check(parts.length === 3 && parts[0] === 'String billType', 'a wrapped parameter list is read to the end', JSON.stringify(parts))
  const imports = new Map([['OrderEntity', 'com.x.OrderEntity'], ['List', 'java.util.List']])
  check(refHelpers.ideParameterTypesOf(parts, imports).join(', ') === 'java.lang.String, java.lang.Long, java.lang.String',
    'parameter types are qualified the way IDEA writes them', JSON.stringify(refHelpers.ideParameterTypesOf(parts, imports)))
  const genericParts = refHelpers.ideParameterPartsOf(['    void save(List<OrderEntity> rows, int n) {'], 0, 'save')
  check(refHelpers.ideParameterTypesOf(genericParts, imports).join(', ') === 'java.util.List<com.x.OrderEntity>, int',
    'generic arguments are qualified too', JSON.stringify(refHelpers.ideParameterTypesOf(genericParts, imports)))
  const store = { readLines: async () => overloadLines }
  check(await refHelpers.ideSymbolReferenceOf(store, 'm/src/main/java/com/x/S.java', 'generate', 2)
    === 'com.x.S#generate(java.lang.String, java.lang.Long, java.lang.String)',
    'an overloaded method carries its parameter types')
  check(await refHelpers.ideSymbolReferenceOf(store, 'm/src/main/java/com/x/S.java', 'generate', 7)
    === 'com.x.S#generate(java.lang.String)',
    'the other overload carries its own parameter types')
  const singleStore = { readLines: async () => ['public class S {', '    void run() {', '    }', '}'] }
  check(await refHelpers.ideSymbolReferenceOf(singleStore, 'm/src/main/java/com/x/S.java', 'run', 2) === 'com.x.S#run',
    'a method without overloads keeps the short form')

  // 粘一个 IDEA 引用进搜索框：要落到那个重载上，而不是只到类。
  const lookup = new Function([
    'const idePlatform = { toPosix: (path) => String(path) }',
    grabSource('IDE_JAVA_LANG_TYPES', '70-palette.js'),
    'const ideGrepQuery = async () => ({ ok: false, matches: [] })',
    sourceFunction('idePickDeclaration', '30-code.js'),
    sourceFunction('ideDeclarations', '30-code.js'),
    sourceFunction('idePaletteFileQueries', '70-palette.js'),
    sourceFunction('ideReferenceParamNames', '70-palette.js'),
    sourceFunction('ideImportMapOf', '70-palette.js'),
    sourceFunction('ideParameterPartsOf', '70-palette.js'),
    sourceFunction('ideParameterTypesOf', '70-palette.js'),
    `async ${sourceFunction('ideMemberLine', '70-palette.js')}`,
    'return { idePaletteFileQueries, ideMemberLine }',
  ].join('\n'))()
  const referenceQuery = lookup.idePaletteFileQueries('com.example.order.service.OrderService#confirm(java.lang.Long, java.lang.String)')
  check(referenceQuery.member === 'confirm', 'the member name stops at the signature', referenceQuery.member)
  check(referenceQuery.params.length === 2, 'the signature keeps its parameters', JSON.stringify(referenceQuery.params))
  check(referenceQuery.queries.includes('com/example/order/service/OrderService'),
    'the package is turned into a path query', JSON.stringify(referenceQuery.queries))
  check(lookup.idePaletteFileQueries('OrderService#confirm').params.length === 0, 'a reference without a signature has no parameters')
  const overloadFile = [
    'public class OrderServiceImpl {',
    '    public void confirm(Long id, String type) {',
    '    }',
    '    public void confirm(Long id) {',
    '    }',
    '}',
  ]
  const overloadStore = { readLines: async () => overloadFile }
  check(await lookup.ideMemberLine(overloadStore, '/ws', 'a/Y.java', 'confirm', ['java.lang.Long', 'java.lang.String'], () => false) === 2,
    'a two-parameter signature lands on the two-parameter overload')
  check(await lookup.ideMemberLine(overloadStore, '/ws', 'a/Y.java', 'confirm', ['java.lang.Long'], () => false) === 4,
    'a one-parameter signature lands on the other overload')
  check(await lookup.ideMemberLine(overloadStore, '/ws', 'a/Y.java', 'confirm', [], () => false) === 2,
    'no signature falls back to the first declaration')
  check(palette.ideClassName('src/main/java/com/x/OrderService.java') === 'OrderService', 'the class name is the file name', palette.ideClassName('src/main/java/com/x/OrderService.java'))

  // 符号：声明形状的 ripgrep 模式；标识符用字母类实现大小写不敏感，
  // 周围形状保持大小写敏感，所以 JS 直接用同一份模式校验，不再加 'i'。
  const patternFor = (name) => palette.ideSymbolPattern(name)
  const pattern = patternFor('operat')
  const matches = (line) => new RegExp(pattern).test(line)
  check(pattern !== '', 'an identifier prefix yields a pattern', pattern.slice(0, 40))
  check(palette.ideSymbolPattern('a.b.C') === '', 'a package name is not a symbol query', palette.ideSymbolPattern('a.b.C'))
  check(matches('    private Long operatorId;'), 'a typed field is a declaration', 'field')
  check(matches('    public enum OperationTypeEnum {'), 'a type declaration is a declaration', 'type')
  check(matches('    OPERATION("desc")'), 'an enum constant is a declaration', 'constant')
  check(matches('    public static final String OPERATOR_REQUIRED = "x";'), 'a constant field is a declaration', 'constant field')
  check(matches('const operatorIndex = 1'), 'a script constant is a declaration', 'script const')
  check(matches('function operatorName() {}'), 'a function is a declaration', 'script function')
  check(matches('    async function operatorLoad() {}'), 'an async function is a declaration', 'script async')
  const billPattern = patternFor('bill')
  const billMatches = (line) => new RegExp(billPattern).test(line)
  check(!billMatches('            return bill;'), 'a lowercase leading word is not a type', 'return')
  check(billMatches('    private Long billId;'), 'a typed field still matches the case-sensitive shape', 'field')
  check(!matches('        Map<String, Foo> operatorIndex = new LinkedHashMap<>();'), 'a local variable inside a method is not a symbol', 'local')
  check(!matches('        return operator.call();'), 'a call is not a declaration', 'call')
  check(!matches('            operator = null;'), 'an assignment is not a declaration', 'assignment')
  check(!matches('    // operator notes'), 'a comment is not a declaration', 'comment')

  check(JSON.stringify(palette.ideSymbolOfLine('    private Long operatorId;', 'operat')) === JSON.stringify({ name: 'operatorId', kind: 'field' }),
    'a field keeps its name and kind', JSON.stringify(palette.ideSymbolOfLine('    private Long operatorId;', 'operat')))
  check(palette.ideSymbolOfLine('    public String getOperator() {', 'getOperat')?.kind === 'method', 'a method is recognised', JSON.stringify(palette.ideSymbolOfLine('    public String getOperator() {', 'getOperat')))
  check(palette.ideSymbolOfLine('    public enum OperationTypeEnum {', 'Operat')?.kind === 'type', 'a type is recognised', JSON.stringify(palette.ideSymbolOfLine('    public enum OperationTypeEnum {', 'Operat')))
  check(palette.ideSymbolOfLine('    // nothing here', 'Operat') === undefined, 'a line without the prefix yields nothing', String(palette.ideSymbolOfLine('    // nothing here', 'Operat')))

  // 相关性
  check(palette.ideSymbolRank({ name: 'operatorId' }, 'operatorId') > palette.ideSymbolRank({ name: 'operatorIdx' }, 'operatorId'),
    'an exact symbol name outranks a longer prefix', `${palette.ideSymbolRank({ name: 'operatorId' }, 'operatorId')} / ${palette.ideSymbolRank({ name: 'operatorIdx' }, 'operatorId')}`)
  check(palette.ideSymbolRank({ name: 'OperationTypeEnum', kind: 'type' }, 'operat') > palette.ideSymbolRank({ name: 'operationTypeEnum', kind: 'field' }, 'operat'),
    'a type outranks a member of the same name', `${palette.ideSymbolRank({ name: 'OperationTypeEnum', kind: 'type' }, 'operat')} / ${palette.ideSymbolRank({ name: 'operationTypeEnum', kind: 'field' }, 'operat')}`)
  const whole = palette.ideMatchRank('return getBy(id);', 'getBy')
  const prefix = palette.ideMatchRank('return getById(id);', 'getBy')
  const inside = palette.ideMatchRank('return forgetBy(id);', 'getBy')
  check(whole > prefix, 'a whole identifier outranks a prefix', `${whole} / ${prefix}`)
  check(prefix > inside, 'a prefix outranks a contained substring', `${prefix} / ${inside}`)
  check(palette.ideMatchRank('int other = 1;', 'getBy') === 0, 'a row rg matched as a pattern ranks last instead of vanishing', String(palette.ideMatchRank('int other = 1;', 'getBy')))
  check(palette.ideFileRank('src/OrderService.java', 'OrderService') > palette.ideFileRank('src/OrderServiceHelper.java', 'OrderService'),
    'a file named exactly the query comes first', `${palette.ideFileRank('src/OrderService.java', 'OrderService')} / ${palette.ideFileRank('src/OrderServiceHelper.java', 'OrderService')}`)
  check(palette.ideActionRank('Refresh', 'refresh') === 100, 'an exact command name wins', String(palette.ideActionRank('Refresh', 'refresh')))

  // 合并视图：类 → 符号 → 文件 → 文本 → 操作；源码文件只在「类」出现一次
  const classes = [{ path: 'src/main/java/com/x/OrderService.java', name: 'OrderService', fqn: 'com.x.OrderService' }]
  const symbols = [{ path: 'src/main/java/com/x/OrderService.java', line: 12, name: 'orderId', kind: 'field', fqn: 'com.x.OrderService' }]
  const files = [{ path: 'src/main/java/com/x/OrderService.java', line: undefined }, { path: 'pom.xml', line: undefined }]
  const text = [
    { path: 'README.md', line: 3, text: 'order id' },
    { path: 'src/main/java/com/x/OrderService.java', line: 40, text: 'this.orderId' },
    { path: 'src/main/java/com/x/OrderService.java', line: 12, text: 'private Long orderId;' },
  ]
  const actions = [{ id: 'tree', label: 'Toggle tree', run: () => {} }]
  const merged = palette.idePaletteEntries({ category: 'all', classes, symbols, files, text, actions, query: 'order' })
  const mergedKinds = [...new Set(merged.map((row) => row.kind))].join(',')
  check(mergedKinds === 'class,symbol,files,text,actions',
    'the merged view runs classes, symbols, files, text, actions', mergedKinds)
  check(merged.filter((row) => row.kind === 'files').length === 1, 'a source file is not repeated under files', String(merged.filter((row) => row.kind === 'files').length))
  check(merged.filter((row) => row.kind === 'text').length === 2, 'a code line still shows under text unless the symbol lists it', String(merged.filter((row) => row.kind === 'text').length))
  check(merged.filter((row) => row.kind === 'text').every((row) => !(row.path.endsWith('OrderService.java') && row.line === 12)), 'the symbol line is not repeated as text', JSON.stringify(merged.filter((row) => row.kind === 'text')))
  check(palette.idePaletteEntries({ category: 'files', classes, symbols, files, text, actions, query: 'order' }).filter((row) => row.kind === 'files').length === 2,
    'the files tab still lists every file', String(palette.idePaletteEntries({ category: 'files', classes, symbols, files, text, actions, query: 'order' }).filter((row) => row.kind === 'files').length))
  check(palette.idePaletteEntries({ category: 'class', classes, symbols, files, text, actions, query: 'order' }).every((row) => row.kind === 'class'),
    'the class tab lists classes only', JSON.stringify(palette.idePaletteEntries({ category: 'class', classes, symbols, files, text, actions, query: 'order' }).map((row) => row.kind)))
  const symbolRow = merged.find((row) => row.kind === 'symbol')
  check(symbolRow?.path === 'src/main/java/com/x/OrderService.java' && symbolRow?.line === 12, 'a symbol row carries its line for the jump', JSON.stringify(symbolRow))
  check(symbolRow?.detail === 'com.x.OrderService', 'a symbol row names its declaring class', String(symbolRow?.detail))
}

// ---- file icons: Java type letters and extension initials ------------------
{
  const source = [
    sourceFunction('ideJavaLetter', '05-icons.js'),
    sourceFunction('ideJavaTint', '05-icons.js'),
    sourceFunction('ideFileLetter', '05-icons.js'),
  ].join('\n')
  const icons = new Function(`${source}\nreturn { ideJavaLetter, ideJavaTint, ideFileLetter }`)()
  check(icons.ideJavaLetter('class') === 'C', 'a class shows C', icons.ideJavaLetter('class'))
  check(icons.ideJavaLetter('interface') === 'I', 'an interface shows I', icons.ideJavaLetter('interface'))
  check(icons.ideJavaLetter('enum') === 'E', 'an enum shows E', icons.ideJavaLetter('enum'))
  check(icons.ideJavaLetter('annotation') === '@', 'an annotation shows @', icons.ideJavaLetter('annotation'))
  check(icons.ideJavaLetter('record') === 'R', 'a record shows R', icons.ideJavaLetter('record'))
  check(icons.ideJavaLetter('') === 'J', 'an unknown Java file falls back to J', icons.ideJavaLetter(''))
  check(icons.ideJavaTint('interface') === '#7fb33f', 'an interface is green', icons.ideJavaTint('interface'))
  check(icons.ideFileLetter('pom.xml') === 'X', 'the initial is the type, not the name', icons.ideFileLetter('pom.xml'))
  check(icons.ideFileLetter('application.yml') === 'Y', 'a yaml file shows Y', icons.ideFileLetter('application.yml'))
  check(icons.ideFileLetter('README') === 'R', 'a file without a dot uses its name', icons.ideFileLetter('README'))
  check(icons.ideFileLetter('Dockerfile') === 'D', 'Dockerfile shows D', icons.ideFileLetter('Dockerfile'))
  check(icons.ideFileLetter('.gitignore') === 'G', 'a dotfile uses the part after the dot', icons.ideFileLetter('.gitignore'))
  check(icons.ideFileLetter('archive.tar.gz') === 'G', 'the last extension wins', icons.ideFileLetter('archive.tar.gz'))
}

// ---- tab icons use the same Java kind as the tree --------------------------
{
  const kindOf = new Function('ideJavaKinds', `${sourceFunction('ideJavaKindOf', '20-tree.js')}\nreturn ideJavaKindOf`)(
    new Map([
      ['/ws|src/OrderClearingController.java', { kind: 'class', at: 1 }],
      ['/ws|src/AdminUserSubjectService.java', { kind: 'interface', at: 1 }],
    ]),
  )
  check(kindOf('/ws', 'src/OrderClearingController.java') === 'class', 'the cached Java kind is read from the object entry', kindOf('/ws', 'src/OrderClearingController.java'))
  check(kindOf('/ws', 'src/Unknown.java') === '', 'an uncached Java file has no kind yet', kindOf('/ws', 'src/Unknown.java'))

  const h = (type, props, ...children) => ({ type, props: props ?? {}, children: children.flat(4) })
  const IdeFileTab = (props) => ({ kind: props.kind })
  const IdeChatTab = () => null
  const stripOf = new Function(
    'h', 'useState', 'useEffect', 'ideRequestJavaKinds', 'ideShortcutTip', 'ideJavaKindOf', 'IdeFileTab', 'IdeChatTab',
    `${sourceFunction('IdeTabStrip', '30-code.js')}\nreturn IdeTabStrip`,
  )(
    h,
    (initial) => [initial, () => {}],
    () => {},
    () => {},
    (label) => label,
    kindOf,
    IdeFileTab,
    IdeChatTab,
  )
  const strip = stripOf({
    store: {},
    state: {
      rootPath: '/ws',
      activePath: 'src/OrderClearingController.java',
      tabs: [
        { name: 'OrderClearingController.java', path: 'src/OrderClearingController.java' },
        { name: 'AdminUserSubjectService.java', path: 'src/AdminUserSubjectService.java' },
      ],
    },
    tr: (key) => key,
    onBackToChat: () => {},
  })
  const tabNodes = strip.children.filter((node) => node.type === IdeFileTab)
  check(tabNodes.length === 2, 'the tab strip renders one file tab per open file', String(tabNodes.length))
  check(tabNodes[0]?.props.kind === 'class', 'a class tab passes the declaration kind to its icon', String(tabNodes[0]?.props.kind))
  check(tabNodes[1]?.props.kind === 'interface', 'an interface tab passes the declaration kind to its icon', String(tabNodes[1]?.props.kind))
}

// ---- tree tools: ancestor directories ---------------------------------------
{
  const fn = new Function(`${sourceFunction('ideAncestorDirs', '10-core.js')}\nreturn ideAncestorDirs`)()
  check(JSON.stringify(fn('a/b/C.java')) === '["a","a/b"]', 'ancestors are shallowest first', JSON.stringify(fn('a/b/C.java')))
  check(JSON.stringify(fn('C.java')) === '[]', 'a top-level file has no ancestors', JSON.stringify(fn('C.java')))
  check(JSON.stringify(fn('a/b/c/D.java')) === '["a","a/b","a/b/c"]', 'every level is an ancestor', JSON.stringify(fn('a/b/c/D.java')))
}

// ---- reference rows that are declarations ----------------------------------
{
  const isReferenceDeclaration = new Function([
    sourceFunction('ideRegexEscape', '65-lsp.js'),
    sourceFunction('ideTextualIsDeclaration', '65-lsp.js'),
    sourceFunction('ideReferenceIsDeclaration', '65-lsp.js'),
  ].join('\n') + '\nreturn ideReferenceIsDeclaration')()

  const interfaceLines = ['    PageRespVo<PaymentRecordResp> selectPage(PaymentRecordPageQuery query);']
  check(isReferenceDeclaration(interfaceLines, 1, 'selectPage') === true,
    "the contract's signature row is not a caller", 'interface declaration')
  const implLines = ['    public PageRespVo<PaymentRecordResp> selectPage(PaymentRecordPageQuery query) {']
  check(isReferenceDeclaration(implLines, 1, 'selectPage') === true,
    "an override's signature row is not a caller", 'impl declaration')
  const controllerLines = ['        return DataResponse.ok(paymentRecordService.selectPage(query));']
  check(isReferenceDeclaration(controllerLines, 1, 'selectPage') === false,
    'a call row is a caller', 'controller call')
}

// ---- reference mentions ----------------------------------------------------
{
  const mention = new Function([
    'const idePlatform = { toPosix: (value) => String(value ?? "").replace(/\\\\/g, "/") }',
    sourceFunction('ideReferenceMention', '10-core.js'),
    'return ideReferenceMention',
  ].join('\n'))()
  check(mention('src/a/B.java', false) === '@src/a/B.java', 'a file mention is the path with @', mention('src/a/B.java', false))
  check(mention('docs', true) === '@docs/', 'a directory mention keeps its slash', mention('docs', true))
  check(mention('my file.txt', false) === '@"my file.txt"', 'a path with a space is quoted', mention('my file.txt', false))
  check(mention('my dir', true) === '@"my dir/', 'a quoted directory opens the quote and keeps the slash', mention('my dir', true))
  check(mention('/src/a/B.java', false) === '@src/a/B.java', 'a leading slash is dropped', mention('/src/a/B.java', false))
}

// ---- the client diagnostics ring -------------------------------------------
{
  const log = new Function('globalThis', 'ideRuntimeContext', [
    grabSource('IDE_LOG_LIMIT', '07-log.js'),
    'const ideLogEntries = []',
    sourceFunction('ideLogRecord', '07-log.js'),
    sourceFunction('ideLogSnapshot', '07-log.js'),
    'return { record: ideLogRecord, snapshot: ideLogSnapshot }',
  ].join('\n'))(globalThis, { platform: 'windows', runtime: 'desktop' })
  const { record, snapshot } = log

  const one = record('error', 'route', 'jar failed', { code: 'E1' })
  check(one.level === 'error' && one.scope === 'route' && one.message === 'jar failed', 'a client entry keeps level, scope and message', JSON.stringify(one))
  check(typeof one.detail === 'string' && one.detail.includes('E1'), 'a client entry serialises its detail', String(one.detail))
  for (let index = 0; index < 120; index += 1) record('info', 'ring', `c-${index}`)
  const shot = snapshot()
  check(shot.entries.length === 100, 'the client ring is capped at 100 entries', String(shot.entries.length))
  check(shot.entries[shot.entries.length - 1].message === 'c-119', 'the client ring ends with the newest entry', shot.entries[shot.entries.length - 1].message)
  check(shot.platform === 'windows' && shot.runtime === 'desktop', 'a snapshot names the platform it came from', JSON.stringify({ platform: shot.platform, runtime: shot.runtime }))
}

// ---- the client platform layer ---------------------------------------------
{
  const platformOf = new Function(`${sourceFunction('idePlatformOf', '06-platform.js')}\nreturn idePlatformOf`)()
  const windows = platformOf('windows')
  const mac = platformOf('macos')

  check(windows.toPosix('C:\\work\\app\\A.java') === 'C:/work/app/A.java', 'windows paths fold to slashes', windows.toPosix('C:\\work\\app\\A.java'))
  check(windows.toNative('C:/work/app/A.java') === 'C:\\work\\app\\A.java', 'windows paths expand back to native', windows.toNative('C:/work/app/A.java'))
  check(mac.toPosix('/work/app/A.java') === '/work/app/A.java', 'macOS paths are untouched', mac.toPosix('/work/app/A.java'))
  check(windows.isAbsolutePath('C:\\work') === true, 'windows accepts a drive path', windows.isAbsolutePath('C:\\work'))
  check(windows.isAbsolutePath('work\\app') === false, 'windows refuses a relative path', windows.isAbsolutePath('work\\app'))
  check(mac.isAbsolutePath('/work') === true && mac.isAbsolutePath('work') === false, 'macOS distinguishes rooted paths', mac.isAbsolutePath('/work'))
  check(platformOf('linux').name === 'windows', 'anything that is not macOS takes the Windows behaviour', platformOf('linux').name)
  check(JSON.stringify(windows.gestureChoices()) === JSON.stringify(['double', 'meta', 'alt']), 'windows offers no separate Ctrl gesture', JSON.stringify(windows.gestureChoices()))
  check(windows.gestureLabelKey('meta') === 'gestureCtrl', 'windows prints the primary click as Ctrl', windows.gestureLabelKey('meta'))
  check(windows.gestureLabelKey('alt') === 'gestureAltWin', 'windows prints Alt rather than ⌥', windows.gestureLabelKey('alt'))
  check(mac.gestureLabelKey('meta') === 'gestureMeta' && mac.gestureLabelKey('alt') === 'gestureAlt', 'macOS keeps its own glyphs', mac.gestureLabelKey('alt'))
  check(mac.gestureLabelKey('ctrl') === 'gestureCtrl', 'macOS keeps control-click distinct from ⌘-click', mac.gestureLabelKey('ctrl'))
  check(windows.bindingGlyphs().control === 'Ctrl', 'windows keycaps say Ctrl', windows.bindingGlyphs().control)

  // The path helpers take the platform from the closure; injecting the Windows
  // one proves a native path from a Windows Session still resolves.
  // The Client carries its own copy of the path rules (it cannot import the Host
  // one), so both implementations are compared on the same inputs here: drift
  // between them is the failure this table catches.
  const samples = [
    '/Users/a/src/main/java/com/x/Y.java',
    'C:\\work\\app\\A.java',
    'C:/work/app/A.java',
    // The language server reports a lower-case drive on Windows; both sides must
    // canonicalise it the same way or a jump is judged "outside the workspace".
    'c:/work/app/A.java',
    'c:\\work\\app\\A.java',
    '\\\\server\\share\\app',
    'work\\app',
    'a/b',
  ]
  const drifting = samples.filter((sample) => (
    windows.toPosix(sample) !== windowsPlatform.toPosix(sample)
    || windows.isAbsolutePath(sample) !== windowsPlatform.isAbsolutePath(sample)
    || mac.toPosix(sample) !== macPlatform.toPosix(sample)
    || mac.isAbsolutePath(sample) !== macPlatform.isAbsolutePath(sample)
  ))
  check(drifting.length === 0, 'the Client and Host platform rules agree on every sample', JSON.stringify(drifting))

  const withPlatform = (source, name) => new Function('idePlatform', `${source}\nreturn ${name}`)(windows)
  const fqnOf = withPlatform(sourceFunction('ideFqnOf', '70-palette.js'), 'ideFqnOf')
  check(fqnOf('C:\\ws\\src\\main\\java\\com\\x\\Y.java') === 'com.x.Y', 'a Windows source path yields its FQN', fqnOf('C:\\ws\\src\\main\\java\\com\\x\\Y.java'))

  const splitPath = withPlatform(sourceFunction('ideSplitPath', '10-core.js'), 'ideSplitPath')
  check(JSON.stringify(splitPath('C:\\ws\\a\\B.java')) === JSON.stringify({ dir: 'C:/ws/a/', name: 'B.java' }), 'a Windows path splits on its own separator', JSON.stringify(splitPath('C:\\ws\\a\\B.java')))

  const relativeToCase = withPlatform(sourceFunction('ideRelativeTo', '10-core.js'), 'ideRelativeTo')
  check(relativeToCase('C:\\ws', 'c:/ws/src/A.java') === 'src/A.java', 'a lower-case drive still belongs to the workspace', String(relativeToCase('C:\\ws', 'c:/ws/src/A.java')))
  check(relativeToCase('C:\\WS', 'c:/ws/src/A.java') === 'src/A.java', 'the workspace root is compared case-insensitively too', String(relativeToCase('C:\\WS', 'c:/ws/src/A.java')))
  check(relativeToCase('C:\\ws', 'D:/ws/src/A.java') === null, 'another drive is outside the workspace', String(relativeToCase('C:\\ws', 'D:/ws/src/A.java')))

  const abs = withPlatform(sourceFunction('ideAbs', '10-core.js'), 'ideAbs')
  check(abs('C:\\ws', 'src\\main\\A.java') === 'C:/ws/src/main/A.java', 'the absolute join stays POSIX', abs('C:\\ws', 'src\\main\\A.java'))

  const relativeTo = withPlatform(sourceFunction('ideRelativeTo', '10-core.js'), 'ideRelativeTo')
  check(relativeTo('C:\\ws', 'C:\\ws\\a\\B.java') === 'a/B.java', 'a Windows absolute path resolves against the root', String(relativeTo('C:\\ws', 'C:\\ws\\a\\B.java')))
  check(relativeTo('/ws', 'C:\\other\\B.java') === null, 'a path outside the root is refused', String(relativeTo('/ws', 'C:\\other\\B.java')))
}

// ---- Code Vision: method declarations and counts ---------------------------
{
  const source = [
    sourceFunction('ideDeclarations', '30-code.js'),
    sourceFunction('ideVisionLabel', '30-code.js'),
    sourceFunction('ideVisionCount', '30-code.js'),
    sourceFunction('ideAnnotateRows', '30-code.js'),
  ].join('\n')
  const vision = new Function(`${source}\nreturn { ideDeclarations, ideVisionLabel, ideVisionCount, ideAnnotateRows }`)()
  const lines = [
    'package demo;',
    'public class Demo {',
    '    /** counts */',
    '    private Long operatorId;',
    '    private final List<Foo> fooList = new ArrayList<>();',
    '    public String getOperatorName() {',
    '        return operatorName;',
    '    // public void commented() {',
    '    @Override',
    '    public Demo() {',
    '    public static void main(String[] args) {',
    '}',
  ]
  const found = vision.ideDeclarations(lines, 0, lines.length)
  const byName = new Map(found.map((item) => [item.name, item]))
  check(byName.has('getOperatorName'), 'a method is a hint target', found.map((item) => item.name).join(','))
  check(byName.get('getOperatorName')?.index === 5, 'the declaration keeps its line index', String(byName.get('getOperatorName')?.index))
  check(byName.get('getOperatorName')?.column === lines[5].indexOf('getOperatorName'), 'the column points at the name', String(byName.get('getOperatorName')?.column))
  check(byName.has('main'), 'a static main is a hint target', found.map((item) => item.name).join(','))
  check(!byName.has('operatorId'), 'a field earns no hint', found.map((item) => item.name).join(','))
  check(!byName.has('fooList'), 'a generic field earns no hint', found.map((item) => item.name).join(','))
  check(!byName.has('operatorName'), 'a return statement is not a declaration', found.map((item) => item.name).join(','))
  check(!byName.has('commented'), 'a commented-out declaration is not one', found.map((item) => item.name).join(','))
  check(!byName.has('Demo'), 'a constructor is not a method declaration', found.map((item) => item.name).join(','))
  const shadow = vision.ideDeclarations(['    private Foo Foo() {'], 0, 1)
  check(shadow[0]?.column === 16, 'the column is the name, not the type', String(shadow[0]?.column))
  check(vision.ideDeclarations(['        ReconFundDocDto doc = requireDoc(docId);'], 0, 1).length === 0, 'a local inside a method body earns no hint', JSON.stringify(vision.ideDeclarations(['        ReconFundDocDto doc = requireDoc(docId);'], 0, 1)))
  check(vision.ideDeclarations(lines, 3, 4).length === 0, 'a field-only range yields nothing', String(vision.ideDeclarations(lines, 3, 4).length))
  check(vision.ideDeclarations(lines, 5, 6).length === 1, 'a range only covers its own lines', String(vision.ideDeclarations(lines, 5, 6).length))

  const visionTr = (key, params) => ({
    visionUsages: `${params.count} 个用法`,
    visionUsagesOne: `${params.count} 个用法`,
    visionImplementations: `${params.count} 个实现`,
    visionImplementationsOne: `${params.count} 个实现`,
  })[key] ?? key
  check(vision.ideVisionLabel(1, 1, visionTr) === '1 个用法 · 1 个实现', 'counts read as a sentence', vision.ideVisionLabel(1, 1, visionTr))
  check(vision.ideVisionLabel(3, 0, visionTr) === '3 个用法', 'zero implementations are omitted', vision.ideVisionLabel(3, 0, visionTr))
  const locations = [
    { path: 'a/B.java', line: 12 },
    { path: 'a/B.java', line: 12 },
    { path: 'a/C.java', line: 3 },
    { path: 'a/C.java', line: 3 },
    { path: 'a/D.java', line: 9 },
    { path: undefined, line: 1 },
  ]
  check(vision.ideVisionCount(locations, 'a/B.java', 12) === 2, 'the declaration is excluded and duplicates collapse', String(vision.ideVisionCount(locations, 'a/B.java', 12)))
  check(vision.ideVisionCount(undefined, 'a/B.java', 12) === 0, 'no locations means no count', String(vision.ideVisionCount(undefined, 'a/B.java', 12)))

  // Git annotate: one cell per line, banded by adjacent commit.
  const blames = new Map([
    [1, { author: 'dev', date: '2026/11/3', time: 1 }],
    [2, { author: 'dev', date: '2026/11/3', time: 1 }],
    [3, { author: 'alice', date: '2026/11/4', time: 2 }],
    [5, { author: 'alice', date: '2026/11/4', time: 2 }],
  ])
  const annotate = vision.ideAnnotateRows(blames, 6)
  check(annotate.get(1)?.label === '2026/11/3 dev', 'an annotate cell names the date and author', JSON.stringify(annotate.get(1)))
  check(annotate.get(1)?.band === annotate.get(2)?.band, 'one commit keeps one band', `${annotate.get(1)?.band}/${annotate.get(2)?.band}`)
  check(annotate.get(1)?.band !== annotate.get(3)?.band, 'the next commit starts a new band', `${annotate.get(1)?.band}/${annotate.get(3)?.band}`)
  check(annotate.get(4)?.label === '', 'a line without blame stays empty', JSON.stringify(annotate.get(4)))
  check(annotate.size === 6, 'every line gets a cell', String(annotate.size))
  check(vision.ideAnnotateRows(undefined, 3).size === 0, 'no blame means no cells', String(vision.ideAnnotateRows(undefined, 3).size))
  const freshFn = new Function([
    grabSource('IDE_BLAME_TTL_MS', '30-code.js'),
    sourceFunction('ideBlameIsFresh', '30-code.js'),
    'return ideBlameIsFresh',
  ].join('\n'))()
  check(freshFn(undefined, 1000) === false, 'no cache is never fresh')
  check(freshFn({ at: 1000, rows: new Map() }, 20000) === true, 'a recent answer is fresh')
  check(freshFn({ at: 1000, rows: new Map() }, 31001) === false, 'an old answer expires')
  const mixed = new Map([
    [1, { author: 'Not Committed Yet', date: '2026/11/16', time: 9, uncommitted: true }],
    [2, { author: 'Not Committed Yet', date: '2026/11/16', time: 9, uncommitted: true }],
  ])
  const marked = vision.ideAnnotateRows(mixed, 2, '未提交')
  check(marked.get(1)?.label === '未提交', 'an uncommitted line says so', JSON.stringify(marked.get(1)))
  check(marked.get(1)?.band === marked.get(2)?.band, 'adjacent uncommitted lines share a band', `${marked.get(1)?.band}/${marked.get(2)?.band}`)
}



// ---- jar sources -----------------------------------------------------------
const jarStore = main.inject().store
jarStore.rememberSession('session-1')
jarStore.setRoot('/tmp/workspace-only')
await tick()
check(jarStore.openJarSource({ className: 'com.x.ExchangeRateInnerResp', jar: '/m2/a/thing-sources.jar', text: 'line1\nline2\nprivate Long businessDate;', line: 3 }) === true, 'a jar source opens a tab')
const jarTab = jarStore.getState().tabs.find((entry) => entry.kind === 'jar')
check(jarTab !== undefined, 'the tab is marked as jar-backed', JSON.stringify(jarStore.getState().tabs.map((entry) => entry.path)))
check(jarTab?.status === 'ready' && jarTab.lines === 3, 'a jar tab is already loaded, never re-read', `${jarTab?.status}/${jarTab?.lines}`)
check(jarTab?.dir === 'thing-sources.jar', 'the tab keeps the jar it came from', String(jarTab?.dir))
check(jarTab?.reveal === 3, 'the field line travels with the tab', String(jarTab?.reveal))
jarStore.rememberSession('session-2')
await tick()
const switchedJar = jarStore.getState().tabs.find((entry) => entry.path === jarTab.path)
check(switchedJar?.status === 'ready' && switchedJar?.lines === 3,
  'a Session change keeps the jar tab loaded instead of reading a fake workspace path', `${switchedJar?.status}/${switchedJar?.lines}`)
jarStore.rememberSession('session-1')
await tick()
for (const entry of jarStore.getState().tabs.slice()) {
  if (entry.kind !== 'jar') jarStore.closeTab(entry.path)
}
const readCountBefore = log.filter((entry) => entry[0] === 'read').length
jarStore.refreshTabs()
await tick()
check(log.filter((entry) => entry[0] === 'read').length === readCountBefore, 'refreshing never re-reads a jar tab')
jarStore.closeTab(jarTab.path)

// ---- LSP external jar-source locations -------------------------------------
{
  const fqnOf = new Function(`${grabSource('ideJarFqnOfLspSource', '30-code.js')}\nreturn ideJarFqnOfLspSource`)()
  check(fqnOf({ path: '/tmp/index/jar-sources/abc123/cn/yibuyun/platform/framework/base/entity/BaseEntity.java' }) === 'cn.yibuyun.platform.framework.base.entity.BaseEntity',
    'an external LSP jar-source path becomes the class FQN')
  check(fqnOf({ uri: 'file:///tmp/index/jar-sources/abc123/com/x/Outer.java' }) === 'com.x.Outer',
    'a file URI works as well')
  check(fqnOf({ path: '/tmp/index/other/BaseEntity.java' }) === '', 'ordinary external paths are not mistaken for source-jar paths')
}

// ---- jar method navigation -------------------------------------------------
{
  const canOpen = new Function(`${grabSource('ideJarTargetCanOpen', '30-code.js')}\n${grabSource('ideJarMethodCanOpen', '30-code.js')}\n${grabSource('ideIsMethodDeclaration', '30-code.js')}\nreturn ideJarMethodCanOpen`)()
  const canOpenTarget = new Function(`${grabSource('ideJarTargetCanOpen', '30-code.js')}\nreturn ideJarTargetCanOpen`)()
  const call = 'return reconBillRepository.getById(billId);'
  check(canOpenTarget(['x'], -1) === false, 'a getter-shaped lookup with no field/method line has no target')
  check(canOpenTarget(['x'], 0) === true, 'a found jar line is a target')
  check(canOpen(['interface ReconBillRepository {', '  T getById(Serializable id);', '}'], 1, call, 'getById') === false,
    'an inherited/interface stub is not a navigation target for a call')
  check(canOpen(['class ReconBillRepositoryImpl {', '  public T getById(Serializable id) {', '    return mapper.selectById(id);', '  }'], 1, call, 'getById') === true,
    'a concrete jar method still opens')
  check(canOpen([
    'class ExcelExportUtil {',
    '  public static Workbook exportExcel(ExportParams entity, Class<?> pojoClass,',
    '      List<ExcelExportEntity> entityList) {',
    '    return null;',
    '  }',
    '}',
  ], 1, 'val workbook = ExcelExportUtil.exportExcel(a, b, c)', 'exportExcel') === true,
  'a multi-line concrete method signature still opens')
  check(canOpen(['class Base {'], -1, call, 'getById') === false,
    'a method missing from the jar file never opens the file top')
  const declaration = '  T getById(Serializable id);'
  check(canOpen(['interface ReconBillRepository {', declaration, '}'], 1, declaration, 'getById') === true,
    'clicking the declaration itself still opens the interface source')
}

// ---- scroll memory ---------------------------------------------------------
store.rememberScroll('Main.java', 120)
check(store.getState().scroll['Main.java'] === 120, 'a scroll offset is remembered', String(store.getState().scroll['Main.java']))
store.rememberScroll('Main.java', -5)
check(store.getState().scroll['Main.java'] === 120, 'an invalid offset is ignored', String(store.getState().scroll['Main.java']))
store.openAt('Main.java', 5)
await tick()
check(store.getState().tabs[0]?.reveal === 5, 'a jump records its line', String(store.getState().tabs[0]?.reveal))
check(store.getState().tabs[0]?.revealApplied === undefined, 'the jump line starts unapplied')
store.setRevealApplied('Main.java', 5)
check(store.getState().tabs[0]?.revealApplied === 5, 'an applied jump line is remembered', String(store.getState().tabs[0]?.revealApplied))

// The editor's scrolling element is not the one it mounts with: a file opened
// in this session paints the "loading" placeholder first, and the Markdown
// preview swaps the container. The scroll listener therefore has to follow the
// element — attached once to a `useRef` at mount, it listened to an element that
// was never on screen, nothing was remembered, and the reload that runs when the
// window regains focus put the reader back at line 1 on every return.
{
  const codeSource = readFileSync(new URL('../src/client/30-code.js', import.meta.url), 'utf8')
  const containers = codeSource.match(/ref: holdScroll/gu) ?? []
  check(containers.length === 2, 'both reading views attach the callback ref', String(containers.length))
  const attach = codeSource.indexOf("element.addEventListener('scroll'")
  const deps = codeSource.indexOf('}, [', attach)
  check(attach > 0 && deps > attach && codeSource.slice(deps, deps + 80).includes('scrollHost'),
    'the scroll listener follows the scrolling element', String(deps))
}

// ---- reference interception ----------------------------------------------
// The claim is live from startup: references must reach this panel on a fresh
// page, not only after the panel was opened once.
const claimAddress = 'dsh-resource://file/session/session-1/src/App.ts'
check(fileType.canOpen(claimAddress) === true, 'the file claim is live at startup')
check(fileType.canOpen('dsh-resource://file/session/session-1/assets/logo.png') === false, 'non-text addresses are vetoed')

// DSH's 「已编辑」 rows carry an absolute path; the panel addresses files relatively.
{
  const platformOf = new Function(`${sourceFunction('idePlatformOf', '06-platform.js')}\nreturn idePlatformOf`)()
  const windowsClient = platformOf('windows')
  const relative = new Function('idePlatform', `${sourceFunction('ideRelativeTo', '10-core.js')}\n${sourceFunction('ideRelativeWorkspacePath', '60-jump.js')}\nreturn ideRelativeWorkspacePath`)(windowsClient)
  check(relative('/w/app/A.java', '/w/app', 'A.java') === 'A.java', 'a path under the root turns relative', relative('/w/app/A.java', '/w/app', 'A.java'))
  check(relative('/elsewhere/B.java', '/w/app', 'B.java') === 'B.java', 'a path outside keeps the card text', relative('/elsewhere/B.java', '/w/app', 'B.java'))
  check(relative('', '/w/app', '') === '', 'no path yields nothing', relative('', '/w/app', ''))
  check(relative('/w/app', '/w/app', 'x') === '', 'the root itself is not a file', relative('/w/app', '/w/app', 'x'))
  check(relative('C:\\work\\app\\A.java', 'C:\\work\\app', '') === 'A.java', 'a Windows absolute path resolves against the root', relative('C:\\work\\app\\A.java', 'C:\\work\\app', ''))
  check(relative('c:/work/app/A.java', 'C:/work/app', '') === 'A.java', 'the Windows drive case does not matter', relative('c:/work/app/A.java', 'C:/work/app', ''))
  const parseAddress = new Function('idePlatform', `${sourceFunction('ideDecodeSegment', '60-jump.js')}\n${sourceFunction('ideParseFileAddress', '60-jump.js')}\nreturn ideParseFileAddress`)(windowsClient)
  check(parseAddress('dsh-resource://file/absolute/C:/work/app/A.java')?.path === 'C:/work/app/A.java',
    'a Windows absolute file address keeps its drive path', JSON.stringify(parseAddress('dsh-resource://file/absolute/C:/work/app/A.java')))
  check(parseAddress('dsh-resource://file/absolute/Users/a/A.java')?.path === '/Users/a/A.java',
    'a POSIX absolute file address still gains its leading slash', JSON.stringify(parseAddress('dsh-resource://file/absolute/Users/a/A.java')))
}

// ---- jump to a file and a line -------------------------------------------
// The panel is opened by a reference elsewhere in the UI, which speaks absolute
// paths and carries a 1-based line.
// A fresh scenario starts with no history: the panel now reopens the tabs a
// workspace had last time, which would otherwise mix into this store.
sandbox.localStorage.removeItem('dsh-ide-window:view')
const jumpLog = []
const jumping = stubContext(stubRemote(jumpLog), jumpLog)
moduleExports.apply(jumping.ctx)
const jumpStore = jumping.record.registrations.find((entry) => entry.name === 'main').inject().store
jumpStore.rememberSession('session-1')
jumpStore.setRoot('/tmp/workspace-only')
await tick()
check(jumpStore.openAt('/tmp/workspace-only/src/App.ts', 3) === true, 'an absolute reference inside the workspace opens')
await tick()
const jumped = jumpStore.getState()
check(jumped.activePath === 'src/App.ts', 'the reference opened the workspace-relative path', String(jumped.activePath))
check(jumped.expanded.includes('src'), 'the directories above the file are expanded')
check(jumped.tabs[0]?.reveal === 3, 'the tab carries the line to reveal', String(jumped.tabs[0]?.reveal))
check(jumped.tabs[0]?.status === 'ready', 'the file content is loaded')

// Relative paths are accepted too, and a repeat click moves the highlight.
check(jumpStore.openAt('Main.java', 2) === true, 'a workspace-relative reference opens')
await tick()
check(jumpStore.getState().activePath === 'Main.java', 'the relative reference switched tabs')
check(jumpStore.openAt('Main.java', 5) === true, 're-opening the same file is allowed')
const again = jumpStore.getState().tabs.find((entry) => entry.path === 'Main.java')
check(again?.reveal === 5, 'a second reference moves the highlight', String(again?.reveal))

// A path outside the workspace must be refused rather than guessed at.
check(jumpStore.openAt('/etc/passwd', 1) === false, 'a path outside the workspace is refused')
check(jumpStore.getState().activePath === 'Main.java', 'a refused path leaves the selection alone')

// Coming back to the window re-reads the active file (commit changes no bytes).
const focusPath = jumpStore.getState().activePath
const focusAbs = `/tmp/workspace-only/${focusPath}`
const focusReadsBefore = jumpLog.filter((entry) => entry[0] === 'read' && entry[2] === focusAbs).length
jumpStore.reloadActive()
await tick()
const focusReadsAfter = jumpLog.filter((entry) => entry[0] === 'read' && entry[2] === focusAbs).length
check(focusReadsAfter > focusReadsBefore, 'reloadActive re-reads the active file', `${focusReadsBefore} -> ${focusReadsAfter}`)

// The tree tools: collapse everything, then reveal the active file again.
jumpStore.openAt('/tmp/workspace-only/src/App.ts', 1)
await tick()
jumpStore.collapseAll()
check(jumpStore.getState().expanded.length === 0, 'collapse all closes every directory')
check(jumpStore.revealActive() === true, 'reveal accepts an open workspace file')
check(jumpStore.getState().expanded.includes('src'), 'reveal expands the ancestors again')
check(jumpStore.getState().revealFile?.path === 'src/App.ts', 'reveal signals the tree to scroll', JSON.stringify(jumpStore.getState().revealFile))
jumpStore.dispose()

// ---- live updates ---------------------------------------------------------
// A change frame for an open file must re-read it; one for a directory must
// relist that directory. The stub fires both from the first watch stream.
const changeLog = []
const liveRemote = stubRemote(changeLog)
liveRemote.workspaceFiles.changes = async function* (sessionId, absolutePath) {
  changeLog.push(['changes', sessionId, absolutePath])
  yield { kind: 'ready' }
  // Real frames arrive after the user opened something, not during activation.
  await new Promise((resolve) => setTimeout(resolve, 25))
  yield { kind: 'change', change: { absolutePath: '/tmp/workspace-only/Main.java', version: 'v2' } }
  yield { kind: 'change', change: { absolutePath: '/tmp/workspace-only/src', version: 'v2' } }
}
const live = stubContext(liveRemote, changeLog)
moduleExports.apply(live.ctx)
const liveStore = live.record.registrations.find((entry) => entry.name === 'main').inject().store
liveStore.rememberSession('session-1')
liveStore.setRoot('/tmp/workspace-only')
await tick()
liveStore.toggleDir('src')
await tick()
liveStore.openFile('Main.java')
await tick()
const readsBefore = changeLog.filter((entry) => entry[0] === 'read').length
await new Promise((resolve) => setTimeout(resolve, 80))
const readsAfter = changeLog.filter((entry) => entry[0] === 'read').length
check(readsAfter > readsBefore, 'a change frame re-reads the open file', `${readsBefore} -> ${readsAfter}`)
check(liveStore.getState().tabs[0]?.status === 'ready', 'tab stays readable after a live update')
check(liveStore.getState().dirs.src !== undefined, 'a directory change keeps the expanded child listed')
liveStore.dispose()

// ---- live updates on Windows -----------------------------------------------
// The Host reports native absolutePath values on Windows; the client compares
// them with its internal POSIX paths. Normalise the frame before matching.
const winChangeLog = []
const winRemote = stubRemote(winChangeLog)
winRemote.workspaceFiles.changes = async function* (sessionId, absolutePath) {
  winChangeLog.push(['changes', sessionId, absolutePath])
  yield { kind: 'ready' }
  await new Promise((resolve) => setTimeout(resolve, 25))
  yield { kind: 'change', change: { absolutePath: 'C:\\work\\workspace-only\\Main.java', version: 'v2' } }
  yield { kind: 'change', change: { absolutePath: 'C:\\work\\workspace-only\\src', version: 'v2' } }
}
const winLive = stubContext(winRemote, winChangeLog)
winLive.ctx.shortcuts.platform = 'windows'
moduleExports.apply(winLive.ctx)
const winStore = winLive.record.registrations.find((entry) => entry.name === 'main').inject().store
winStore.rememberSession('session-1')
winStore.setRoot('C:\\work\\workspace-only')
await tick()
winStore.toggleDir('src')
await tick()
winStore.openFile('Main.java')
await tick()
const winReadsBefore = winChangeLog.filter((entry) => entry[0] === 'read').length
const winListsBefore = winChangeLog.filter((entry) => entry[0] === 'list' && String(entry[2]).endsWith('/workspace-only/src')).length
await new Promise((resolve) => setTimeout(resolve, 80))
const winReadsAfter = winChangeLog.filter((entry) => entry[0] === 'read').length
const winListsAfter = winChangeLog.filter((entry) => entry[0] === 'list' && String(entry[2]).endsWith('/workspace-only/src')).length
check(winReadsAfter > winReadsBefore, 'a Windows change frame with backslashes re-reads the open file', `${winReadsBefore} -> ${winReadsAfter}`)
check(winListsAfter > winListsBefore, 'a Windows directory frame with backslashes relists the directory', `${winListsBefore} -> ${winListsAfter}`)
winStore.dispose()

// ---- immersive mode -------------------------------------------------------
const modeLog = []
const modeRemote = stubRemote(modeLog)
const mode = stubContext(modeRemote, modeLog)
moduleExports.apply(mode.ctx)
const footerInject = mode.record.registrations.find((entry) => entry.name === 'sidebar.footer.action').inject()
const mainInject = mode.record.registrations.find((entry) => entry.name === 'main').inject()
const modeStore = mainInject.store
modeStore.rememberSession('session-1')
modeStore.setRoot('/tmp/workspace-only')
await tick()

// Opening the code panel selects the panel and nothing else. A right-column
// conversation was tried twice and both times the shell re-homed the Session
// surface, unmounting the panel and leaving the cover-overlay bug behind.
footerInject.openPanel()
check(mode.record.selected === 'dsh-ide-window:code', 'open selects the code panel in the main column', String(mode.record.selected))

  const attrLine = new Function(`${grabSource('ideAttributeLineIn', '65-lsp.js')}\nreturn ideAttributeLineIn`)()
  const jarSource = [
    '/**',
    ' * 通过 {@link #operateType()} 指定操作类型编码。',
    ' */',
    'public @interface OperateLog {',
    '    String operateType() default "";',
    '}',
  ]
  check(attrLine(jarSource, 'operateType') === 4, 'the declaration wins over the javadoc mention', String(attrLine(jarSource, 'operateType')))
  check(attrLine(jarSource, 'missing') === -1, 'an absent attribute reports -1', String(attrLine(jarSource, 'missing')))

// ---- annotation runs are clickable ----------------------------------------
{
  const symbol = new Function(
    `${grabSource('IDE_SYMBOL_RUN', '30-code.js')}\n${grabSource('ideSymbolOfRun', '30-code.js')}\nreturn ideSymbolOfRun`,
  )()
  const anno = symbol({ cls: 'iw-ann', text: '@OperateLog' })
  check(anno?.name === 'OperateLog', 'an annotation run yields its type name', JSON.stringify(anno))
  check(anno?.offset === 1, 'the offset points past the @', String(anno?.offset))

  const qualified = symbol({ cls: 'iw-ann', text: '@com.a.OperateLog' })
  check(qualified?.name === 'OperateLog', 'a fully qualified annotation yields the simple name', JSON.stringify(qualified))
  check(qualified?.offset === 7, 'its offset points at the simple name', String(qualified?.offset))

  check(symbol({ cls: 'iw-type', text: 'OrderEntity' })?.name === 'OrderEntity', 'a type is still clickable')
  check(symbol({ cls: 'iw-str', text: '@OperateLog' }) === undefined, 'a string is never clickable')
  check(symbol({ cls: 'iw-ann', text: '@' }) === undefined, 'a bare @ is not a symbol')
}

// ---- annotation attributes ------------------------------------------------
{
  const typeAt = new Function(`${grabSource('ideAnnotationTypeAt', '65-lsp.js')}\nreturn ideAnnotationTypeAt`)()
  const lines = [
    '  @OperateLog(operateType = "RECON_BILL_CONFIRM", bizType = "BILL")',
    '  public void confirmByPlatform() {}',
  ]
  check(typeAt(lines, { line: 0, character: 18 }) === 'OperateLog', 'an attribute inside an annotation names its type', String(typeAt(lines, { line: 0, character: 18 })))
  check(typeAt(lines, { line: 1, character: 16 }) === '', 'a symbol outside the arguments is not an annotation attribute', String(typeAt(lines, { line: 1, character: 16 })))
  check(typeAt(['  int gap = f(a, b);'], { line: 0, character: 15 }) === '', 'a plain call is not an annotation')

  // 多行注解：类型在上一行
  const spread = [
    '  @OperateLog(',
    '      operateType = "X",',
    '      bizType = "BILL")',
  ]
  check(typeAt(spread, { line: 1, character: 10 }) === 'OperateLog', 'a multi-line annotation is still found', String(typeAt(spread, { line: 1, character: 10 })))
  check(typeAt(['  @First(a = 1)', '  @Second(b = 2)'], { line: 1, character: 12 }) === 'Second', 'the innermost annotation wins', String(typeAt(['  @First(a = 1)', '  @Second(b = 2)'], { line: 1, character: 12 })))
  check(typeAt(['  @First(a = 1); int x = 2;'], { line: 0, character: 24 }) === '', 'an annotation that already closed is not matched')
}

// ---- jumping to a definition (the suspended path) --------------------------
{
  // 这段逻辑是组件内的闭包，之前没有用例真正跑过它，所以 `outcome is not defined`
  // 这类引用错误只在真实跳转时炸出来。这里把函数体取出来，用桩跑一遍。
  const source = grabSource('jumpToDefinition', '30-code.js')
  const fallback = grabSource('openLocalDeclaration', '30-code.js')
  const mapperJump = grabSource('openMapperStatement', '30-code.js')
  const typeLookup = grabSource('openLocalType', '30-code.js')
  const implementation = grabSource('openImplementation', '30-code.js')
  // 打开「已编辑」卡片里的文件时要落到被改的那一行，不是第 1 行。
  const firstChangedLine = new Function(`${grabSource('ideFirstChangedLine', '68-grep.js')}\nreturn ideFirstChangedLine`)()
  check(firstChangedLine([{ start: 12, end: 14 }, { start: 40, end: 41 }]) === 12,
    'a file opens on its first changed hunk', String(firstChangedLine([{ start: 12, end: 14 }, { start: 40, end: 41 }])))
  check(firstChangedLine([{ start: 40, end: 41 }, { start: 12, end: 14 }]) === 12, 'hunk order does not matter')
  check(firstChangedLine([{ start: 0, end: 0, kind: 'deleted' }]) === 0, 'a zero anchor is not a line')
  check(firstChangedLine([]) === 0 && firstChangedLine(undefined) === 0, 'no hunks opens at the top')

  const matcher = new Function(`${grabSource('ideIsMethodDeclaration', '30-code.js')}\nreturn ideIsMethodDeclaration`)()
  check(matcher('    private final AdminUserSubjectAccountClient adminUserSubjectAccountClient;', 'AdminUserSubjectAccountClient') === false,
    '字段声明的类型不是方法声明（否则双击类型只说「当前位置就是定义」而不是进 jar）')
  check(matcher('    private final Foo bar = new Foo();', 'Foo') === false,
    '字段初始化器里的类型不是方法声明')
  check(matcher('    public DataResponse<PageRespVo<X>> selectPage(Query q) {', 'selectPage') === true,
    '普通方法声明仍然是声明')
  check(matcher('        service.page(query);', 'page') === false, '调用不是声明')
  const kotlinFragment = readFileSync(new URL('../src/client/66-callchain.js', import.meta.url), 'utf8')
  const kotlinWordsAt = kotlinFragment.indexOf('const IDE_CHAIN_CALL_WORDS = new Set([')
  const kotlinWords = kotlinFragment.slice(kotlinWordsAt, kotlinFragment.indexOf('])', kotlinWordsAt) + 2)
  const methodDeclarationIn = new Function([
    sourceFunction('ideLangOf', '10-core.js'),
    sourceFunction('ideJavaFallbacksApply', '65-lsp.js'),
    sourceFunction('ideIsMethodDeclaration', '30-code.js'),
    kotlinWords,
    sourceFunction('ideChainCodeLines', '66-callchain.js'),
    sourceFunction('ideKotlinDeclarations', '66-callchain.js'),
    sourceFunction('ideIsMethodDeclarationIn', '30-code.js'),
    'return ideIsMethodDeclarationIn',
  ].join('\n'))()
  check(methodDeclarationIn('src/A.kt', ['    fun updateStatusByTaskIds(taskIdList: List<Long>)'], 0, 'updateStatusByTaskIds') === true,
    'a Kotlin interface method is recognised as a declaration')
  check(methodDeclarationIn('src/A.kt', ['    suspend fun <T> transform(value: T): T'], 0, 'transform') === true,
    'Kotlin modifiers and type parameters do not hide a declaration')
  check(methodDeclarationIn('src/A.kt', ['    fun List<String>.joined(separator: String = ",")'], 0, 'joined') === true,
    'a Kotlin extension function is still a method declaration')
  check(methodDeclarationIn('src/A.kt', ['        updateStatusByTaskIds(taskIdList)'], 0, 'updateStatusByTaskIds') === false,
    'a Kotlin call is not a declaration')
  check(methodDeclarationIn('src/A.yml', ['    fun updateStatusByTaskIds(taskIdList: List<Long>)'], 0, 'updateStatusByTaskIds') === false,
    'the Kotlin declaration shape is not applied to other languages')
  const importFqnOf = new Function([
    sourceFunction('ideRegexEscape', '65-lsp.js'),
    sourceFunction('ideImportedFqnOf', '30-code.js'),
    'return ideImportedFqnOf',
  ].join('\n'))()
  check(importFqnOf(['import cn.afterturn.easypoi.excel.ExcelExportUtil'], 'ExcelExportUtil') === 'cn.afterturn.easypoi.excel.ExcelExportUtil',
    'a Kotlin import without a semicolon binds the full class name')
  check(importFqnOf(['import cn.afterturn.easypoi.excel.ExcelExportUtil;'], 'ExcelExportUtil') === 'cn.afterturn.easypoi.excel.ExcelExportUtil',
    'a Java import keeps working')
  check(importFqnOf(['import com.example.Api as Contract'], 'Contract') === 'com.example.Api',
    'a Kotlin import alias resolves to the original FQN')
  const kotlinType = new Function([
    sourceFunction('ideRegexEscape', '65-lsp.js'),
    sourceFunction('ideIsKotlinTypeDeclaration', '30-code.js'),
    'return ideIsKotlinTypeDeclaration',
  ].join('\n'))()
  check(kotlinType('data class ExportParams(val x: String)', 'ExportParams') === true
    && kotlinType('enum class Kind { A }', 'Kind') === true
    && kotlinType('fun interface Handler', 'Handler') === true
    && kotlinType('fun use() { ExportParams() }', 'ExportParams') === false,
    'Kotlin data/enum/fun-interface declarations are types, calls are not')
  const receiverOf = new Function(`${sourceFunction('ideReceiverToken', '65-lsp.js')}\nreturn ideReceiverToken`)()
  const declaredTypeOf = new Function(`${sourceFunction('ideDeclaredType', '65-lsp.js')}\nreturn ideDeclaredType`)()
  const receiverChain = new Function(`${sourceFunction('ideReceiverChain', '65-lsp.js')}\nreturn ideReceiverChain`)()
  // 同名重载的取舍：先数实参，再挑形参个数对得上的声明。
  const parenIndexOf = new Function(`${sourceFunction('ideParenIndex', '65-lsp.js')}\nreturn ideParenIndex`)()
  const arityAt = new Function(`${sourceFunction('ideParenIndex', '65-lsp.js')}\n${sourceFunction('ideArityAt', '65-lsp.js')}\nreturn ideArityAt`)()
  const pickOf = new Function(`${grabSource('idePickDeclaration', '30-code.js')}\nreturn idePickDeclaration`)()
  const fieldDeclaration = new Function(`${sourceFunction('ideRegexEscape', '65-lsp.js')}\n${sourceFunction('ideIsFieldDeclaration', '65-lsp.js')}\nreturn ideIsFieldDeclaration`)()
  const typeDeclaration = new Function(`${sourceFunction('ideRegexEscape', '65-lsp.js')}\n${sourceFunction('ideIsTypeDeclaration', '65-lsp.js')}\nreturn ideIsTypeDeclaration`)()
  const build = (navigate, opened, options = {}) => {
    const notices = []
    const popups = []
    const lines = options.lines ?? ['class B {}']
    const greps = options.greps ?? []
    const factory = new Function(
      'store', 'tab', 'tr', 'navigate', 'setPopup', 'openFromJar', 'popupAt', 'ideBasename',
      'ideAnnotationTypeAt', 'openAnnotationAttribute', 'lines',
      'ideIsMethodDeclaration', 'ideReceiverToken', 'ideDeclaredType', 'ideGrepQuery',
      'ideLspQuery', 'ideTextualImplementations', 'ideIsFieldDeclaration', 'openLspJarLocation', 'ideIsTypeDeclaration', 'ideAbs', 'ideReceiverChain', 'ideLspLicenseMissing',
      'ideParenIndex', 'ideArityAt', 'idePickDeclaration', 'ideLspSetupHint',
      `${sourceFunction('ideRegexEscape', '65-lsp.js')}
      ${sourceFunction('ideDeclarationPattern', '65-lsp.js')}
      ${sourceFunction('ideLangOf', '10-core.js')}
      ${sourceFunction('ideJavaFallbacksApply', '65-lsp.js')}
      ${kotlinWords}
      ${sourceFunction('ideChainCodeLines', '66-callchain.js')}
      ${sourceFunction('ideKotlinDeclarations', '66-callchain.js')}
      ${sourceFunction('ideIsMethodDeclarationIn', '30-code.js')}
      ${sourceFunction('ideIsKotlinTypeDeclaration', '30-code.js')}
      ${grabSource('ideJarFqnOfLspSource', '30-code.js')}
      ${sourceFunction('ideAccessorProperty', '65-lsp.js')}
      ${grabSource('ideMapperLooksLikeMapper', '30-code.js')}
      ${grabSource('ideMapperStatementPattern', '30-code.js')}
      ${grabSource('ideTypePositionAt', '30-code.js')}
      ${grabSource('ideDeclarationCandidates', '30-code.js')}
      ${fallback}
      ${grabSource('openLocalKotlinDeclaration', '30-code.js')}
      ${mapperJump}
      ${typeLookup}
      ${implementation}
      ${source}
      return { jump: jumpToDefinition }`,
    )
    const opens = []
    const store = {
      setNotice: (text) => notices.push(text),
      openAt: (path, line) => {
        opens.push([path, line])
        return opened
      },
      getState: () => ({ lastLoadMs: 7, rootPath: '/ws' }),
    }
    const api = factory(
      store,
      options.tab ?? { path: 'pkg/B.java' },
      (key) => key,
      navigate,
      (popup) => popups.push(popup),
      options.openFromJar ?? (async () => false),
      () => ({ x: 1, y: 2 }),
      (path) => path.split('/').pop(),
      // 注解属性走另一条分支：这个桩返回空，表示当前行不在注解参数里。
      () => '',
      async () => false,
      lines,
      matcher,
      receiverOf,
      declaredTypeOf,
      async () => ({ ok: true, matches: greps }),
      options.lsp ?? (async () => ({ locations: [] })),
      options.implementations ?? (async () => []),
      fieldDeclaration,
      options.openLspJarLocation ?? (async () => false),
      typeDeclaration,
      (root, path) => `${root}/${path}`,
      receiverChain,
      false,
      parenIndexOf,
      arityAt,
      pickOf,
      // 语言服务目录不在这个测试的沙箱里：桩成「没有可引导的条目」，走原来的提示。
      () => undefined,
    )
    return { api, notices, popups, opens }
  }

  const single = build({ definition: async () => ({ locations: [{ path: 'pkg/B.java', line: 12 }], ms: 5 }) }, true)
  await single.api.jump('periodTime', { line: 3, character: 4 }, { clientX: 10, clientY: 10 })
  check(single.notices.includes(''), 'a successful jump clears the banner', JSON.stringify(single.notices))
  check(single.notices.some((text) => typeof text === 'string' && text.includes('B.java:12')),
    'the banner says where the jump went', JSON.stringify(single.notices.slice(-1)))

  const many = build({ definition: async () => ({ locations: [
    { path: 'pkg/A.java', line: 1 },
    { path: 'pkg/B.java', line: 2 },
  ], ms: 9 }) }, true)
  await many.api.jump('periodTime', { line: 3, character: 4 }, { clientX: 10, clientY: 10 })
  check(many.popups.length === 1, 'several destinations open the popup instead', String(many.popups.length))
  check(many.popups[0]?.ms === 9, 'the popup carries the query time', String(many.popups[0]?.ms))

  // 同名重载：按实参个数挑声明。踩过 —— 双击 `generate(a, b, c, d, e)` 落到了外层
  // 4 参的签名上（本文件第一个同名声明），真正被调用的 5 参那条在 100 行以后。
  const overloads = [{ line: 95 }, { line: 102 }]
  const arityOfLine = (candidate) => (candidate.line === 95 ? 4 : 5)
  check(pickOf(overloads, arityOfLine, 5)?.line === 102, 'an overload call picks the declaration with the same arity', String(pickOf(overloads, arityOfLine, 5)?.line))
  check(pickOf(overloads, arityOfLine, 4)?.line === 95, 'the sibling overload keeps its own call', String(pickOf(overloads, arityOfLine, 4)?.line))
  check(pickOf(overloads, arityOfLine, -1)?.line === 95, 'an unreadable arity keeps the first declaration', String(pickOf(overloads, arityOfLine, -1)?.line))
  check(pickOf(overloads, () => 3, 7)?.line === 95, 'a call matching no overload falls back to the first', String(pickOf(overloads, () => 3, 7)?.line))
  check(pickOf([], arityOfLine, 5) === undefined, 'no candidates is not a pick')


  // 接收者类型来自外部 jar 时，不能退回本文件的同名方法。踩过 —— 双击
  // `erpClient.upload(…)` 落到了 RemoteHelper 自己的 `upload` 上，永远进不了 jar。
  const candidatesOf = new Function(`${grabSource('ideDeclarationCandidates', '30-code.js')}\nreturn ideDeclarationCandidates`)()
  const ownUpload = { path: 'remote/ErpRemoteHelper.java', line: 39 }
  const jarUpload = { path: 'client/OrderClient.java', line: 12 }
  check(candidatesOf('OrderClient', [], [ownUpload]).length === 0,
    'an external owner never falls back to the clicked file', JSON.stringify(candidatesOf('OrderClient', [], [ownUpload])))
  check(candidatesOf('', [], [ownUpload])[0] === ownUpload,
    'a bare call without an owner still answers from this file')
  check(candidatesOf('OrderClient', [jarUpload], [ownUpload])[0] === jarUpload,
    'the declared type file wins over the clicked file')
  check(candidatesOf('', [ownUpload], [ownUpload]).length === 1, 'a candidate is never listed twice')

  // jar 源码是整份类文件：落到方法声明行，而不是类里第一个调用点。
  const jarLineOf = new Function(`${grabSource('ideIsMethodDeclaration', '30-code.js')}\n${grabSource('ideJarDeclarationLine', '30-code.js')}\nreturn ideJarDeclarationLine`)()
  const jarInterface = [
    'package com.example.erp.client;',
    '',
    'public interface OrderClient {',
    '    /** 上传平台订单. */',
    '    ApiResponse upload(OrderUploadReq request);',
    '}',
  ]
  check(jarLineOf(jarInterface, 'upload') === 4,
    'the jar source lands on the method declaration', String(jarLineOf(jarInterface, 'upload')))
  check(jarLineOf(['public class A {', '  void run() { upload(x); }', '  ApiResponse upload(Req r) { }', '}'], 'upload') === 2,
    'a call inside another method is not the declaration line',
    String(jarLineOf(['public class A {', '  void run() { upload(x); }', '  ApiResponse upload(Req r) { }', '}'], 'upload')))
  check(jarLineOf(jarInterface, 'save') === -1, 'an absent method reports no line')
  const jarTypeLineOf = new Function(
    `${grabSource('ideRegexEscape', '65-lsp.js')}\n${grabSource('ideIsTypeDeclaration', '65-lsp.js')}\n${grabSource('ideJarTypeDeclarationLine', '30-code.js')}\nreturn ideJarTypeDeclarationLine`,
  )()
  const jarClass = [
    'package com.example.product;',
    '',
    'public class BlueWhaleAdminProductClient {',
    '    public void detailByCode(String code) {}',
    '}',
  ]
  check(jarTypeLineOf(jarClass, 'BlueWhaleAdminProductClient') === 2,
    'a jar type declaration is not rejected as a method without parentheses',
    String(jarTypeLineOf(jarClass, 'BlueWhaleAdminProductClient')))
  check(jarTypeLineOf(jarClass, 'detailByCode') === -1, 'a method is not a type declaration')

  // 形参列表和实参列表都可能跨行：数的时候要从本文件的行往后数，别只看 grep 那一行。
  const wrappedDeclaration = [
    '    public List<OrderEntity> generate(String billType, Long objectId, String periodCode,',
    '            String currency) {',
  ]
  const wrappedCall = [
    '        return generate(billType, objectId, periodCode, currency,',
    '                GenerateModeEnum.MANUAL.getCode());',
  ]
  check(arityAt(wrappedDeclaration, 0, parenIndexOf(wrappedDeclaration[0], 'generate')) === 4,
    'a signature wrapped over two lines still has four parameters', String(arityAt(wrappedDeclaration, 0, parenIndexOf(wrappedDeclaration[0], 'generate'))))
  check(arityAt(wrappedCall, 0, parenIndexOf(wrappedCall[0], 'generate')) === 5,
    'a call wrapped over two lines still has five arguments', String(arityAt(wrappedCall, 0, parenIndexOf(wrappedCall[0], 'generate'))))

  const failing = build({ definition: async () => { throw Object.assign(new Error('boom'), { code: 'lsp-error' }) } }, true)
  await failing.api.jump('periodTime', { line: 3, character: 4 }, { clientX: 10, clientY: 10 })
  check(failing.notices.some((text) => typeof text === 'string' && text.includes('noDefinition')),
    'a symbol no server knows reports「未找到定义」', JSON.stringify(failing.notices.slice(-1)))

  // 定义在工作区之外（依赖 jar）时，不能直接报「打开失败」：还要去 jar 里找源码。
  const outside = build({ definition: async () => ({ locations: [{ path: '/Users/x/.m2/a-sources.jar!/pkg/B.java', line: 12 }], ms: 5 }) }, false)
  await outside.api.jump('periodTime', { line: 3, character: 4 }, { clientX: 10, clientY: 10 })
  check(!outside.notices.some((text) => typeof text === 'string' && text.includes('jumpFailed')),
    'a location inside a dependency jar is not reported as a failed jump', JSON.stringify(outside.notices.slice(-1)))
  check(outside.notices.some((text) => typeof text === 'string' && text.includes('noDefinition')),
    'when no source is readable either, the banner says so', JSON.stringify(outside.notices.slice(-1)))

  // 服务器没答出来、但声明就在工作区里：文本回退要落到接口里的方法。
  const fallbackJump = build({ definition: async () => ({ locations: [], ms: 4 }) }, true, {
    lines: [
      'class B {',
      '  private final OrderClearingService orderClearingService;',
      '  void m() { orderClearingService.getDetail(id); }',
    ],
    greps: [
      { path: 'other/CopyService.java', line: 9, text: '    OrderClearingDetailResp getDetail(Long clearingRecordId);' },
      { path: 'order/service/OrderClearingService.java', line: 230, text: '    OrderClearingDetailResp getDetail(Long clearingRecordId);' },
    ],
  })
  const line = '  void m() { orderClearingService.getDetail(id); }'
  await fallbackJump.api.jump('getDetail', { line: 2, character: line.indexOf('getDetail') }, { clientX: 10, clientY: 10 })
  const fallbackNotice = String(fallbackJump.notices.slice(-1)[0] ?? '')
  check(fallbackNotice.includes('OrderClearingService.java:230') && !fallbackNotice.includes('CopyService'),
    'an empty server answer falls back to the owner\'s declaration, not the first name match', fallbackNotice)

  // 双击接口方法声明：要进实现，不能跳到别的类里同名的方法。
  const declarationClick = build({ definition: async () => ({ locations: [], ms: 3 }) }, true, {
    lines: [
      'public interface OrderClearingService {',
      '    PageRespVo<OrderClearingRecordResp> selectPage(OrderClearingPageQuery query);',
      '}',
    ],
    greps: [
      { path: 'repo/PaymentRefundRecordRepository.java', line: 181, text: '    Page<RefundRecordEntity> selectPage(PaymentRefundQuery query);' },
    ],
  })
  await declarationClick.api.jump('selectPage', { line: 1, character: 40 }, { clientX: 10, clientY: 10 })
  const declarationNotice = String(declarationClick.notices.slice(-1)[0] ?? '')
  check(declarationNotice === 'alreadyAtDefinition: selectPage' || declarationNotice.includes('alreadyAtDefinition'),
    'a declaration click without implementations does not jump to an unrelated class', declarationNotice)

  const withImplementation = build({ definition: async () => ({ locations: [], ms: 3 }) }, true, {
    lines: [
      'public interface OrderClearingService {',
      '    PageRespVo<OrderClearingRecordResp> selectPage(OrderClearingPageQuery query);',
      '}',
    ],
    greps: [],
    implementations: async () => [{ path: 'service/impl/OrderClearingServiceImpl.java', line: 332 }],
  })
  await withImplementation.api.jump('selectPage', { line: 1, character: 40 }, { clientX: 10, clientY: 10 })
  const implementationNotice = String(withImplementation.notices.slice(-1)[0] ?? '')
  check(implementationNotice.includes('OrderClearingServiceImpl.java:332') && implementationNotice.includes('implementationLabel'),
    'a declaration click opens its implementation', implementationNotice)

  // Kotlin 接口方法声明：语言服务的 definition 就是接口自己，必须再问一次
  // implementation，不能像普通符号那样停在原地。
  {
    const asked = []
    const opened = []
    const kotlinPath = 'sdp-curation-service/src/main/kotlin/tech/tiangong/sdp/service/AiDesignTaskService.kt'
    const kotlinImpl = 'sdp-curation-service/src/main/kotlin/tech/tiangong/sdp/service/impl/AiDesignTaskServiceImpl.kt'
    const kotlinBuild = build({
      definition: async (_path, _position, _name, options) => {
        asked.push({ kind: 'definition', options })
        return { locations: [{ path: kotlinPath, line: 4, character: 8 }], ms: 4 }
      },
    }, true, {
      tab: { path: kotlinPath },
      lines: [
        'package tech.tiangong.sdp.service',
        '',
        'interface AiDesignTaskService {',
        '    fun updateStatusByTaskIds(taskIdList: List<Long>)',
        '}',
      ],
      lsp: async (payload) => {
        asked.push({ kind: 'lsp', operation: payload.operation })
        if (payload.operation === 'goToImplementation') {
          return { locations: [{ path: kotlinImpl, line: 23, character: 17 }] }
        }
        return { locations: [] }
      },
      openLspJarLocation: async () => false,
    })
    await kotlinBuild.api.jump('updateStatusByTaskIds', { line: 3, character: 8 }, { clientX: 10, clientY: 10 })
    const kotlinNotice = String(kotlinBuild.notices.slice(-1)[0] ?? '')
    check(asked[0]?.options?.implementationFallback === true,
      'a Kotlin interface method declaration lets the definition step fall back to implementations',
      JSON.stringify(asked[0]))
    check(asked.some((entry) => entry.kind === 'lsp' && entry.operation === 'goToImplementation'),
      'a Kotlin declaration click queries goToImplementation', JSON.stringify(asked))
    check(kotlinNotice.includes('AiDesignTaskServiceImpl.kt:23') && kotlinNotice.includes('implementationLabel'),
      'a Kotlin interface method click opens its implementation', kotlinNotice)
  }

  // Kotlin 本地调用：语言服务没给定义时，同文件里的唯一声明可以安全兜底。
  {
    const kotlinPath = 'src/main/kotlin/tech/tiangong/sdp/utils/FileExportUtils.kt'
    const kotlinLines = [
      'package tech.tiangong.sdp.utils',
      '',
      'class FileExportUtils {',
      '    fun exportExcelEntity() {',
      '        writeOutputStream(response, fileName) { os: OutputStream ->',
      '            workbook.write(os)',
      '        }',
      '    }',
      '    fun writeOutputStream(response: HttpServletResponse, fileName: String, consumer: Consumer<OutputStream>) {',
      '    }',
      '}',
    ]
    const kotlinLocal = build({ definition: async () => ({ locations: [] }) }, true, {
      tab: { path: kotlinPath },
      lines: kotlinLines,
      greps: [],
      lsp: async () => ({ locations: [] }),
    })
    await kotlinLocal.api.jump('writeOutputStream', { line: 4, character: 12 }, { clientX: 10, clientY: 10 })
    check(kotlinLocal.opens.at(-1)?.[0] === kotlinPath && kotlinLocal.opens.at(-1)?.[1] === 9,
      'a Kotlin local call falls back to its unique same-file declaration', JSON.stringify(kotlinLocal.opens))
  }

  // Kotlin 外部静态调用：LSP 没定义时，交给 Maven sources jar 的兜底。
  {
    const askedJar = []
    const kotlinPath = 'src/main/kotlin/tech/tiangong/sdp/utils/FileExportUtils.kt'
    const kotlinLines = [
      'package tech.tiangong.sdp.utils',
      'import cn.afterturn.easypoi.excel.ExcelExportUtil',
      '',
      'class FileExportUtils {',
      '    fun exportExcelEntity() {',
      '        val workbook = ExcelExportUtil.exportExcel(exportParams, zClass, dataList)',
      '    }',
      '}',
    ]
    const kotlinExternal = build({ definition: async () => ({ locations: [] }) }, true, {
      tab: { path: kotlinPath },
      lines: kotlinLines,
      greps: [],
      openFromJar: async (name) => {
        askedJar.push(name)
        return true
      },
    })
    await kotlinExternal.api.jump('exportExcel', {
      line: 5,
      character: kotlinLines[5].indexOf('exportExcel'),
    }, { clientX: 10, clientY: 10 })
    check(askedJar.length === 1 && askedJar[0] === 'exportExcel',
      'a Kotlin external static call reaches the jar-source fallback', JSON.stringify(askedJar))
  }

  // A type name must never ask for implementations: on a class the server
  // answers with every subclass, which used to fill a 「声明 (50)」 popup when
  // double clicking `ServiceImpl` inside an `extends` clause.
  const seenOptions = []
  const serviceImplClick = build({
    definition: async (_path, _position, _name, options) => {
      seenOptions.push(options)
      return { locations: [], ms: 2 }
    },
  }, true, {
    lines: [
      'public class FulfillmentOrderRepository',
      '    extends ServiceImpl<FulfillmentOrderMapper, FulfillmentOrderEntity> {',
    ],
    greps: [],
  })
  await serviceImplClick.api.jump('ServiceImpl', { line: 1, character: 12 }, { clientX: 10, clientY: 10 })
  check(seenOptions.at(-1)?.implementationFallback === false,
    'a type click does not fall back to implementations', JSON.stringify(seenOptions[0]))
  check(serviceImplClick.popups.length === 0, 'a type click never opens the declaration popup', String(serviceImplClick.popups.length))

  const methodClick = build({
    definition: async (_path, _position, _name, options) => {
      seenOptions.push(options)
      return { locations: [], ms: 2 }
    },
    implementations: async () => [{ path: 'service/impl/X.java', line: 9 }],
  }, true, {
    lines: ['    PageRespVo<X> selectPage(Query q);'],
    greps: [],
  })
  await methodClick.api.jump('selectPage', { line: 0, character: 20 }, { clientX: 10, clientY: 10 })
  check(seenOptions.at(-1)?.implementationFallback === true,
    'a method declaration still falls back to implementations', JSON.stringify(seenOptions[1]))

  const typePosition = new Function(
    `${sourceFunction('ideRegexEscape', '65-lsp.js')}\n${grabSource('ideTypePositionAt', '30-code.js')}\nreturn ideTypePositionAt`,
  )()
  const extendsLine = '    extends ServiceImpl<FulfillmentOrderMapper, FulfillmentOrderEntity> {'
  check(typePosition(extendsLine, extendsLine.indexOf('ServiceImpl'), 'ServiceImpl') === true,
    'a name after extends is a type')
  const implementsLine = 'public class Demo implements Handler {'
  check(typePosition(implementsLine, implementsLine.indexOf('Handler'), 'Handler') === true,
    'a name after implements is a type')
  check(typePosition('public class Demo {', 13, 'Demo') === true, 'the class name is a type')
  const genericLine = '    List<OrderEntity> rows = find();'
  check(typePosition(genericLine, genericLine.indexOf('OrderEntity'), 'OrderEntity') === true,
    'a generic argument is a type')
  check(typePosition('    public String greet() {', 18, 'greet') === false,
    'a method declaration is not a type')
  const fieldTypeLine = '    private final BlueWhaleAdminProductClient blueWhaleAdminProductClient;'
  check(typePosition(fieldTypeLine, fieldTypeLine.indexOf('BlueWhaleAdminProductClient'), 'BlueWhaleAdminProductClient') === true,
    'a field declaration type is a type position, not a method call')
  const importTypeLine = 'import com.yibuyun.bluewhale.product.sdk.client.BlueWhaleAdminProductClient;'
  check(typePosition(importTypeLine, importTypeLine.indexOf('BlueWhaleAdminProductClient'), 'BlueWhaleAdminProductClient') === true,
    'an imported dependency type is a type position')
  const upperConstantLine = '    private String MAX_VALUE = "";'
  check(typePosition(upperConstantLine, upperConstantLine.indexOf('MAX_VALUE'), 'MAX_VALUE') === false,
    'an uppercase field constant is not mistaken for a type')

  const lombokOf = new Function(`${grabSource('ideLombokFieldInfo', '30-code.js')}\nreturn ideLombokFieldInfo`)()
  const dataLines = ['@Data', 'public class Entity {', '    private Long creatorId;', '}']
  const data = lombokOf(dataLines, 'creatorId', 2)
  check(data?.annotation === '@Data' && data.accessors.join(',') === 'getCreatorId,setCreatorId',
    'a Lombok field names its generated accessors', JSON.stringify(data))
  const getterLines = ['@Getter', 'public class Entity {', '    private String name;', '}']
  const getter = lombokOf(getterLines, 'name', 2)
  check(getter?.annotation === '@Getter' && getter.accessors.join(',') === 'getName',
    'a class-level getter only generates a getter', JSON.stringify(getter))
  check(lombokOf(['public class Entity {', '    private String name;', '}'], 'name', 1) === undefined,
    'a plain field has no Lombok accessor')

  // 调用链手势：方法才询问调用方；字段只给 Lombok 提示；jar 源码说明无索引。
  {
    const chainOf = new Function('store', 'tr', 'tab', 'lines', 'showUsages', 'showChainMap', 'ideJavaFallbacksApply', [
      sourceFunction('ideRegexEscape', '65-lsp.js'),
      grabSource('ideTypePositionAt', '30-code.js'),
      grabSource('ideLombokFieldInfo', '30-code.js'),
      grabSource('showChain', '30-code.js'),
      'return showChain',
    ].join('\n'))
    const make = (path, lines) => {
      const calls = []
      const maps = []
      const notices = []
      const store = { setNotice: (text) => notices.push(text) }
      const tr = (key, params) => (params === undefined ? key : `${key}:${JSON.stringify(params)}`)
      const tab = { path }
      return {
        chain: chainOf(store, tr, tab, lines, (name, position, event, options) => calls.push(options), (name, position) => maps.push({ name, position }), (path) => String(path).endsWith('.java')),
        calls,
        maps,
        notices,
      }
    }
    const method = make('/ws/A.java', ['void run() {', '}'])
    method.chain('run', { line: 0, character: 5 }, {})
    check(method.maps.length === 1 && method.maps[0]?.name === 'run' && method.calls.length === 0,
      'a method chain opens the centred mind map, not the usage tree', JSON.stringify(method.maps))
    const field = make('/ws/A.java', ['@Data', 'public class A {', '    private Long creatorId;', '}'])
    field.chain('creatorId', { line: 2, character: 18 }, {})
    check(field.calls.length === 1 && field.calls[0]?.fieldChain === true,
      'a Lombok field asks for its generated accessor callers', JSON.stringify(field.calls))
    const plain = make('/ws/A.java', ['public class A {', '    private Long creatorId;', '}'])
    plain.chain('creatorId', { line: 1, character: 18 }, {})
    check(plain.calls.length === 0 && String(plain.notices.at(-1)).includes('chainNoField'),
      'a plain field reports no chain', JSON.stringify(plain.notices))
    const jar = make('#jar#com.x.A', ['public class A {'])
    jar.chain('A', { line: 0, character: 13 }, {})
    check(jar.calls.length === 0 && String(jar.notices.at(-1)).includes('jarSourceNoSemantic'),
      'a jar source reports no semantic index', JSON.stringify(jar.notices))
    const nonJava = make('/ws/A.ts', ['@Data', 'class A {', '  id: number;', '}'])
    nonJava.chain('id', { line: 2, character: 2 }, {})
    check(nonJava.calls.length === 0 && String(nonJava.notices.at(-1)).includes('chainNoField'),
      'Lombok detection never runs for a non-Java field', JSON.stringify(nonJava.notices))
  }

  {
    const contractOf = new Function('ideJavaFallbacksApply', `async ${sourceFunction('ideContractReferences', '66-callchain.js')}\nreturn ideContractReferences`)((path) => String(path).endsWith('.java'))
    const untouched = { getState: () => { throw new Error('non-Java contract scan must not read the workspace') } }
    check((await contractOf(untouched, '/ws/A.ts', [], 'run')).length === 0,
      'contract scanning is skipped for non-Java files')
  }

  // A MyBatis mapper method has no Java body: the click must land on the XML
  // statement, not on the "this is the definition" message.
  const mapperBuild = build(
    { definition: async () => ({ locations: [] }) },
    true,
    {
      lines: [
        'package com.demo.mapper;',
        '',
        '@Mapper',
        'public interface DemoMapper {',
        '  List<String> listCandidates(@Param("id") Long id);',
        '}',
      ],
      greps: [],
      tab: { path: 'src/main/java/com/demo/mapper/DemoMapper.java' },
    },
  )
  {
    const url = 'src/main/resources/mapper/DemoMapper.xml'
    const mapperNavigate = { definition: async () => ({ locations: [] }) }
    const notices = []
    const opened = []
    const factory = new Function(
      'store', 'tab', 'tr', 'navigate', 'setPopup', 'openFromJar', 'popupAt', 'ideBasename',
      'ideAnnotationTypeAt', 'openAnnotationAttribute', 'lines',
      'ideIsMethodDeclaration', 'ideReceiverToken', 'ideDeclaredType', 'ideGrepQuery',
      'ideLspQuery', 'ideTextualImplementations', 'ideIsFieldDeclaration', 'openLspJarLocation', 'ideIsTypeDeclaration', 'ideAbs', 'ideReceiverChain', 'ideLspLicenseMissing',
      'ideParenIndex', 'ideArityAt', 'idePickDeclaration', 'ideIsMethodDeclarationIn',
      `${sourceFunction('ideRegexEscape', '65-lsp.js')}
      ${sourceFunction('ideDeclarationPattern', '65-lsp.js')}
      ${sourceFunction('ideLangOf', '10-core.js')}
      ${sourceFunction('ideJavaFallbacksApply', '65-lsp.js')}
      ${grabSource('ideJarFqnOfLspSource', '30-code.js')}
      ${sourceFunction('ideAccessorProperty', '65-lsp.js')}
      ${grabSource('ideMapperLooksLikeMapper', '30-code.js')}
      ${grabSource('ideMapperStatementPattern', '30-code.js')}
      ${grabSource('ideTypePositionAt', '30-code.js')}
      ${grabSource('ideDeclarationCandidates', '30-code.js')}
      ${fallback}
      ${mapperJump}
      ${implementation}
      ${source}
      return { jump: jumpToDefinition }`,
    )
    const mapperLines = [
      'package com.demo.mapper;',
      '',
      '@Mapper',
      'public interface DemoMapper {',
      '  List<String> listCandidates(@Param("id") Long id);',
      '}',
    ]
    const grep = async (root, pattern) => {
      if (pattern.includes('namespace')) return { ok: true, matches: [{ path: url, line: 3, text: '<mapper namespace="com.demo.mapper.DemoMapper">' }] }
      if (pattern.includes('listCandidates')) return { ok: true, matches: [{ path: url, line: 6, text: '<select id="listCandidates" resultType="x">' }] }
      return { ok: true, matches: [] }
    }
    const api = factory(
      { setNotice: (text) => notices.push(text), openAt: (path, line) => { opened.push([path, line]); return true }, getState: () => ({ lastLoadMs: 1, rootPath: '/ws' }) },
      { path: 'src/main/java/com/demo/mapper/DemoMapper.java', text: mapperLines.join('\n') },
      (key) => key,
      mapperNavigate,
      () => {},
      async () => false,
      () => ({ x: 1, y: 2 }),
      (path) => path.split('/').pop(),
      () => '',
      async () => false,
      mapperLines,
      (text, name) => matcher(text, name),
      receiverOf,
      declaredTypeOf,
      grep,
      async () => ({ locations: [] }),
      async () => [],
      fieldDeclaration,
      async () => false,
      typeDeclaration,
      (root, path) => `${root}/${path}`,
      receiverChain,
      false,
      parenIndexOf,
      arityAt,
      pickOf,
      methodDeclarationIn,
    )
    await api.jump('listCandidates', { line: 4, character: 20 }, { clientX: 1, clientY: 2 })
    check(opened.length === 1 && opened[0][0] === url, 'a mapper method jumps to its XML statement', JSON.stringify(opened))
    check(opened[0]?.[1] === 6, 'the XML statement line is the one with the id', String(opened[0]?.[1]))
  }
  check(mapperBuild !== undefined, 'the mapper fixture is wired', 'built')

  // 类型位置（`extends BaseEntity`）有外部 LSP 结果时打开该类型，不能问实现。
  {
    const calls = []
    const mapped = []
    const typed = build({ definition: async () => ({ locations: [
      { path: '/tmp/index/jar-sources/x/cn/yibuyun/platform/framework/base/entity/BaseEntity.java', line: 21 },
    ], ms: 2 }) }, false, {
      lines: ['public class ReconBillEntity extends BaseEntity {'],
      lsp: async (payload) => { calls.push(payload.operation); return { locations: [] } },
      openLspJarLocation: async (location) => { mapped.push(location); return true },
    })
    const line = 'public class ReconBillEntity extends BaseEntity {'
    await typed.api.jump('BaseEntity', { line: 0, character: line.indexOf('BaseEntity') }, { clientX: 10, clientY: 10 })
    check(mapped.length === 1, 'an external type position opens its jar source', JSON.stringify(mapped))
    check(!calls.includes('goToImplementation'),
      'a type position never asks for implementations', calls.join(','))
  }

  // 字段类型（截图里双击 BlueWhaleAdminProductClient 的场景）也属于类型位置：
  // LSP 已给外部 jar-source 位置时直接打开，不能误把它当方法再找实现而落到「未找到定义」。
  {
    const mapped = []
    const fieldType = build({
      definition: async () => ({ locations: [
        { path: '/tmp/index/jar-sources/x/com/yibuyun/bluewhale/product/sdk/client/BlueWhaleAdminProductClient.java', line: 38 },
      ], ms: 2 }),
    }, false, {
      lines: [fieldTypeLine],
      openLspJarLocation: async (location) => { mapped.push(location); return true },
    })
    await fieldType.api.jump('BlueWhaleAdminProductClient', { line: 0, character: fieldTypeLine.indexOf('BlueWhaleAdminProductClient') }, { clientX: 10, clientY: 10 })
    check(mapped.length === 1, 'a dependency field type opens its LSP jar-source location', JSON.stringify(mapped))
  }

  // 普通调用点：LSP 返回外部 jar-sources 位置，但 goToImplementation 没有结果时，
  // 要直接用 LSP 的声明位置打开（Feign 接口的 save 不能落到「未找到定义」）。
  {
    const mapped = []
    const line = '  void f() { styleFeign.save(req, header); }'
    const feignCall = build({
      definition: async () => ({ locations: [
        { path: '/tmp/index/jar-sources/x/com/example/StyleFeign.java', line: 86 },
      ], ms: 2 }),
    }, false, {
      lines: ['class B {', line, '}'],
      lsp: async () => ({ locations: [] }),
      openLspJarLocation: async (location) => { mapped.push(location); return true },
    })
    await feignCall.api.jump('save', { line: 1, character: line.indexOf('save') }, { clientX: 10, clientY: 10 })
    check(mapped.length === 1, 'an external call-site definition falls back to its LSP jar-source location', JSON.stringify(mapped))
    check(!feignCall.notices.some((text) => typeof text === 'string' && text.includes('noDefinition')),
      'a valid external declaration is not reported as missing', JSON.stringify(feignCall.notices))
  }

  // 访问器兜底已删除：LSP 没有答案时，IDE 不再自己猜字段。
  const noAccessorFallback = build({ definition: async () => ({ locations: [], ms: 2 }) }, true, {
    lines: [
      'class B {',
      '  private final Entity entity;',
      '  void m() { entity.getName().trim(); }',
    ],
    greps: [
      { path: 'entity/Entity.java', line: 5, text: '    private String name;' },
    ],
  })
  await noAccessorFallback.api.jump('getName', { line: 2, character: 24 }, { clientX: 10, clientY: 10 })
  check(String(noAccessorFallback.notices.slice(-1)[0] ?? '').includes('noDefinition'),
    'without an LSP answer an accessor is not guessed from source text',
    JSON.stringify(noAccessorFallback.notices))

  // 服务器把点击位置当答案时，同样按「进实现」处理。
  const samePosition = build({ definition: async () => ({ locations: [{ path: 'pkg/B.java', line: 1 }], ms: 4 }) }, true, {
    lines: [
      '  void selectPage() {}',
      '}',
    ],
    greps: [],
    implementations: async () => [{ path: 'pkg/BImpl.java', line: 9 }],
  })
  await samePosition.api.jump('selectPage', { line: 0, character: 7 }, { clientX: 10, clientY: 10 })
  const sameNotice = String(samePosition.notices.slice(-1)[0] ?? '')
  check(sameNotice.includes('BImpl.java:9'), 'a server answer pointing at the click opens the implementation', sameNotice)

  // 双击字段声明：它本身已经是定义，不能跳去别的类里的同名成员。
  const fieldClick = build({ definition: async () => ({ locations: [], ms: 3 }) }, true, {
    lines: [
      'class B {',
      '  private String refundNo;',
      '}',
    ],
    greps: [
      { path: 'other/Entity.java', line: 9, text: '    private String refundNo;' },
    ],
  })
  const fieldLine = '  private String refundNo;'
  await fieldClick.api.jump('refundNo', { line: 1, character: fieldLine.indexOf('refundNo') }, { clientX: 10, clientY: 10 })
  const fieldNotice = String(fieldClick.notices.slice(-1)[0] ?? '')
  check(fieldNotice.includes('alreadyAtDefinition'), 'a field declaration click stays put', fieldNotice)

  // 链式调用换行：接收者在上一行，双击方法名仍要找到它的声明。
  const chained = build({ definition: async () => ({ locations: [], ms: 3 }) }, true, {
    lines: [
      'class B {',
      '  private final PaymentRecordOrderRelationRepository paymentRecordOrderRelationRepository;',
      '  void m() {',
      '    Map<String, List<String>> map = paymentRecordOrderRelationRepository',
      '        .listByPaymentTradeNos(tradeNoSet).stream()',
      '  }',
      '}',
    ],
    greps: [
      { path: 'repo/Other.java', line: 9, text: '    public List<X> listByPaymentTradeNos(' },
      { path: 'repository/PaymentRecordOrderRelationRepository.java', line: 49, text: '    public List<PaymentRecordOrderRelationEntity> listByPaymentTradeNos(' },
    ],
  })
  const chainedLine = '        .listByPaymentTradeNos(tradeNoSet).stream()'
  await chained.api.jump('listByPaymentTradeNos', { line: 4, character: chainedLine.indexOf('listByPaymentTradeNos') }, { clientX: 10, clientY: 10 })
  const chainedNotice = String(chained.notices.slice(-1)[0] ?? '')
  check(chainedNotice.includes('PaymentRecordOrderRelationRepository.java:49') && !chainedNotice.includes('Other'),
    'a call broken across lines resolves the receiver on the line above', chainedNotice)

  // 枚举常量作接收者：`Type.CONSTANT.matches(...)` 的 owner 是最左边的类型。
  const enumReceiver = build({ definition: async () => ({ locations: [], ms: 3 }) }, true, {
    lines: [
      'class OrderServiceImpl {',
      '  void confirm(OrderConfirmReq req) {',
      '    Assert.isTrue(OrderStatusEnum.TO_PURCHASE.matches(order.getStatus()), "x");',
      '  }',
      '}',
    ],
    greps: [
      { path: 'other/OrderCodeEnum.java', line: 13, text: '    default boolean matches(String code) {' },
      { path: 'enums/OrderStatusEnum.java', line: 85, text: '    public boolean matches(Integer code) {' },
    ],
  })
  const enumLine = '    Assert.isTrue(OrderStatusEnum.TO_PURCHASE.matches(order.getStatus()), "x");'
  await enumReceiver.api.jump('matches', { line: 2, character: enumLine.indexOf('matches') }, { clientX: 10, clientY: 10 })
  const enumNotice = String(enumReceiver.notices.slice(-1)[0] ?? '')
  check(enumNotice.includes('OrderStatusEnum.java:85') && !enumNotice.includes('OrderCodeEnum'),
    'an enum constant receiver names its owning type', enumNotice)

  // 类型名：工作区里的类优先于已发布的 sources jar 副本。
  const typeClick = build({ definition: async () => ({ locations: [], ms: 3 }) }, true, {
    lines: [
      'class B {',
      '  PaymentRecordEntity entity = null;',
      '}',
    ],
    greps: [
      { path: 'entity/PaymentRecordEntity.java', line: 20, text: 'public class PaymentRecordEntity {' },
    ],
  })
  const typeLine = '  PaymentRecordEntity entity = null;'
  await typeClick.api.jump('PaymentRecordEntity', { line: 1, character: typeLine.indexOf('PaymentRecordEntity') }, { clientX: 10, clientY: 10 })
  const typeNotice = String(typeClick.notices.slice(-1)[0] ?? '')
  check(typeNotice.includes('PaymentRecordEntity.java:20'), 'a type name opens its workspace declaration', typeNotice)
}

// ---- tab context menu ------------------------------------------------------
{
  const store = mode.record.registrations.find((entry) => entry.name === 'main').inject().store
  store.setRoot('/tmp/ws')
  // 三个标签：两个工作区文件 + 一个 jar
  store.openAt('a/A.java', 1)
  store.openAt('b/B.java', 1)
  store.openJarSource({ className: 'x.Y', jar: '/tmp/x-sources.jar', text: 'class Y {}', line: 1 })
  const paths = () => store.getState().tabs.map((tab) => tab.path)
  check(paths().length === 3, 'three tabs are open', JSON.stringify(paths()))

  store.setTabMenu({ path: 'b/B.java', x: 10, y: 20 })
  check(store.getState().tabMenu?.path === 'b/B.java', 'the menu records its tab')

  store.closeToRight('b/B.java')
  check(paths().length === 2, 'closing to the right keeps the left ones', JSON.stringify(paths()))
  check(!paths().includes('#jar#x.Y'), 'the jar tab to the right is gone', JSON.stringify(paths()))

  // 重新开一个 jar，验证「关闭左侧」只留下自己
  store.openJarSource({ className: 'x.Y', jar: '/tmp/x-sources.jar', text: 'class Y {}', line: 1 })
  store.closeToLeft('#jar#x.Y')
  check(paths().length === 1 && paths()[0] === '#jar#x.Y', 'closing to the left keeps the tab itself', JSON.stringify(paths()))

  store.openAt('c/C.java', 1)
  store.closeReadOnly()
  check(!paths().some((path) => path.startsWith('#jar#')), 'read-only jar tabs close first', JSON.stringify(paths()))

  store.closeOthers('#jar#none')
  check(paths().length === 1, 'closing others with an absent tab keeps everything', JSON.stringify(paths()))
  store.closeOthers(paths()[0])
  check(paths().length === 1, 'closing others keeps exactly one', JSON.stringify(paths()))

  store.closeAllTabs()
  check(paths().length === 0, 'closing all empties the strip', JSON.stringify(paths()))
  store.setTabMenu(null)
  check(store.getState().tabMenu === null, 'the menu closes')
}

// ---- side-by-side diff rows -------------------------------------------------
{
  const patchRows = new Function(`${grabSource('idePatchRows', '20-tree.js')}\nreturn idePatchRows`)()
  const rows = patchRows('diff --git a/x b/x\n--- a/x\n+++ b/x\n@@ -1,2 +1,2 @@\n-old\n+new\n same\n')
  check(rows.length === 3, 'a hunk and its two lines become three rows', JSON.stringify(rows))
  check(rows[0].kind === 'hunk', 'the hunk header is kept as a separator')
  check(rows[1].kind === 'mod', 'a paired deletion/addition is a modified row')
  check(rows[1].left.text === 'old' && rows[1].right.text === 'new' && rows[1].left.no === 1 && rows[1].right.no === 1,
    'the two sides keep their old/new line numbers', JSON.stringify(rows[1]))
  check(rows[2].kind === 'context', 'an unchanged line stays context')
  const added = patchRows('@@ -0,0 +1,1 @@\n+brand new\n')
  check(added[1].kind === 'add', 'a pure addition has an empty old side')
  check(added[1].left === null && added[1].right.text === 'brand new', 'the new side keeps the text', JSON.stringify(added[1]))
}

// ---- the single shortcut registry ------------------------------------------
{
  const registry = new Function(`${grabSource('IDE_SHORTCUTS', '05-shortcut-registry.js')}\nreturn IDE_SHORTCUTS`)()
  check(Array.isArray(registry) && registry.length === 12, 'the registry holds every code-workspace shortcut', String(registry?.length))
  const kinds = registry.map((entry) => entry.kind)
  check(kinds.filter((kind) => kind === 'key').length === 8,
    'eight keyboard commands (toggle, back, float, Git window, terminal, ⌘F, copy reference, open table)', kinds.join(','))
  const gitWindow = registry.find((entry) => entry.action === 'git-window')
  check(gitWindow?.kind === 'key' && gitWindow?.defaults?.desktop?.code === 'Digit1'
    && gitWindow?.defaults?.desktop?.modifiers?.join(',') === 'alt',
  'Alt+1 toggles the Git window', JSON.stringify(gitWindow?.defaults))
  check(gitWindow?.defaults?.web?.modifiers?.join(',') === 'alt',
    'the web default is Alt+1 too', JSON.stringify(gitWindow?.defaults?.web))
  const terminal = registry.find((entry) => entry.action === 'float-terminal')
  check(terminal?.kind === 'key' && terminal?.defaults?.desktop?.code === 'Digit2'
    && terminal?.defaults?.desktop?.modifiers?.join(',') === 'alt',
  'Alt+2 opens the terminal in the second floating bubble', JSON.stringify(terminal?.defaults))
  const findInFile = registry.find((entry) => entry.action === 'find-in-file')
  check(findInFile?.kind === 'key' && findInFile?.defaults?.desktop?.code === 'KeyF'
    && findInFile?.defaults?.web?.code === 'KeyF', '⌘F/Ctrl+F 文件内查找 in a bindable key', JSON.stringify(findInFile?.defaults))
  const floatToggle = registry.find((entry) => entry.action === 'float-toggle')
  check(floatToggle?.kind === 'key' && floatToggle?.defaults?.desktop?.code === 'Space'
    && floatToggle?.defaults?.desktop?.modifiers?.join(',') === 'shift',
  'Shift+Space toggles the floating assistant', JSON.stringify(floatToggle?.defaults))
  const copyReference = registry.find((entry) => entry.action === 'copy-reference')
  check(copyReference?.kind === 'key' && copyReference?.defaults?.desktop?.code === 'KeyC',
    '复制引用回对话 is a bindable key', JSON.stringify(copyReference?.defaults))
  check(copyReference?.defaults?.web?.modifiers?.includes('alt') === true,
    'the web binding avoids the browser inspector (Ctrl+Shift+C)', JSON.stringify(copyReference?.defaults?.web))
  const openTable = registry.find((entry) => entry.action === 'open-table')
  check(openTable?.kind === 'key' && openTable?.defaults?.desktop?.code === 'KeyT',
    '在数据窗口打开表 is a bindable key', JSON.stringify(openTable?.defaults))
  for (const entry of [copyReference, openTable]) {
    check(typeof entry?.labelKey === 'string' && entry.labelKey !== '', 'the new shortcut carries a label key', String(entry?.labelKey))
  }

  // The shortcut has no pointer, so the tail comes from the last clicked symbol.
  const suffixOf = new Function(`${grabSource('ideReferenceSuffix', '90-apply.js')}\nreturn ideReferenceSuffix`)()
  check(suffixOf({ lastSymbol: { path: 'a/B.java', line: 58, symbol: 'selectPage' } }, 'a/B.java') === '#L58 selectPage',
    'the shortcut reuses the clicked symbol', String(suffixOf({ lastSymbol: { path: 'a/B.java', line: 58, symbol: 'selectPage' } }, 'a/B.java')))
  check(suffixOf({ lastSymbol: { path: 'a/B.java', line: 58, symbol: 'selectPage' } }, 'a/C.java') === '',
    'a symbol from another file is ignored')
  check(suffixOf({ lastSymbol: null }, 'a/B.java') === '', 'no clicked symbol means no tail')
  check(suffixOf({ lastSymbol: { path: 'a/B.java', line: 0, symbol: 'x' } }, 'a/B.java') === '',
    'a symbol without a line produces no tail')
  check(kinds.filter((kind) => kind === 'gesture').length === 3, 'three are pointer gestures', kinds.join(','))
  check(kinds.filter((kind) => kind === 'sequence').length === 1, 'one is a double-press sequence (double Shift)', kinds.join(','))
  check(kinds.every((kind) => kind !== 'fixed'), 'every shortcut is editable', kinds.join(','))
  const ids = registry.map((entry) => entry.id)
  check(new Set(ids).size === ids.length, 'registry ids are unique', ids.join(','))

  // 全部命令都由插件自己持有：DSH 的「编辑快捷键」列表里一条都不出现
  check(mode.record.shortcuts.length === 0, 'nothing is registered in DSH\'s catalog', JSON.stringify(mode.record.shortcuts.map((entry) => entry.id)))

  // 双击 Shift：键与窗口来自注册表，用户可改
  const sequence = registry.find((entry) => entry.action === 'palette')
  check(sequence?.defaults?.desktop?.key === 'Shift' && sequence?.windowMs === 400,
    'double Shift is declared in the registry', JSON.stringify(sequence?.defaults?.desktop))
  check(sequence?.kind === 'sequence', 'double Shift is recordable', String(sequence?.kind))

  // 搜索框定位不再占用 ⌘P：窗口级派发器在文件树没挂载时也会吃掉这个键，
  // 用户看到的只是「按了没反应」。入口改成直接点输入框。
  check(registry.every((entry) => entry.action !== 'focus-filter'), 'no shortcut claims the file filter box')

  const hit = new Function(`${grabSource('ideSequenceHit', '05-shortcut-registry.js')}\nreturn ideSequenceHit`)()
  check(hit({ key: '', at: 0 }, { key: 'Shift' }, { key: 'Shift' }, 400).hit === false, 'one press does not fire the sequence')
  const firstPress = hit({ key: '', at: 0 }, { key: 'Shift' }, { key: 'Shift' }, 400)
  check(hit(firstPress.next, { key: 'Shift' }, { key: 'Shift' }, 400).hit === true, 'the second press fires it')
  check(hit(firstPress.next, { key: 'Control' }, { key: 'Shift' }, 400).hit === false, 'a different key does not fire it')
  check(hit(firstPress.next, { key: 'Shift', repeat: true }, { key: 'Shift' }, 400).hit === false, 'auto-repeat does not fire it')
  check(hit(firstPress.next, { key: 'Shift' }, { key: 'Control' }, 400).hit === false, 'a rebound key no longer fires the old one')
  const shiftThenSpace = hit({ key: '', at: 0 }, { key: 'Shift' }, { key: 'Shift' }, 400)
  const afterSpace = hit(shiftThenSpace.next, { key: ' ' }, { key: 'Shift' }, 400)
  check(hit(afterSpace.next, { key: 'Shift' }, { key: 'Shift' }, 400).hit === false,
    'Shift+Space does not arm the double-Shift sequence')
  const panelText = readFileSync(new URL('../src/client/40-panel.js', import.meta.url), 'utf8')
  check(!panelText.includes('DOUBLE_SHIFT_MS') && !panelText.includes("addEventListener('keyup'"),
    'only the global dispatcher owns the double-press sequence')

  const sequenceLabel = new Function(`${grabSource('ideSequenceLabel', '05-shortcut-registry.js')}\nreturn ideSequenceLabel`)()
  check(sequenceLabel({ key: 'Shift' }) === '双击 Shift', 'a sequence is labelled 双击 <key>', sequenceLabel({ key: 'Shift' }))
  check(sequenceLabel({ key: 'Control' }) === '双击 Control', 'a rebound sequence is labelled too', sequenceLabel({ key: 'Control' }))

  // 按钮悬停提示里的快捷键走同一份登记表，并且跟随当前系统与用户改键。
  const tipScope = new Function([
    grabSource('IDE_SHORTCUTS', '05-shortcut-registry.js'),
    grabSource('IDE_KEYCAPS', '05-shortcut-registry.js'),
    grabSource('ideRuntimeContext', '05-shortcut-registry.js'),
    sourceFunction('idePlatformOf', '06-platform.js'),
    sourceFunction('ideBindingKeys', '05-shortcut-registry.js'),
    sourceFunction('ideShortcutDefault', '05-shortcut-registry.js'),
    sourceFunction('ideSequenceDefault', '05-shortcut-registry.js'),
    sourceFunction('ideSequenceLabel', '05-shortcut-registry.js'),
    sourceFunction('ideBindingLabel', '05-shortcut-registry.js'),
    sourceFunction('ideShortcutLabel', '05-shortcut-registry.js'),
    sourceFunction('ideShortcutTip', '05-shortcut-registry.js'),
    sourceFunction('ideShortcutTipAttributes', '05-shortcut-registry.js'),
    'return { ideBindingLabel, ideShortcutLabel, ideShortcutTip, ideShortcutTipAttributes }',
  ].join('\n'))()
  const tipTr = (key, params) => (key === 'shortcutTip'
    ? `${params.label} [${params.shortcut}]`
    : key === 'gestureDouble' ? '双击' : key)
  check(tipScope.ideBindingLabel({ code: 'Digit2', modifiers: ['primary'] }, 'macos') === '⌘2',
    'macOS keycap text is compact', String(tipScope.ideBindingLabel({ code: 'Digit2', modifiers: ['primary'] }, 'macos')))
  check(tipScope.ideBindingLabel({ code: 'Digit2', modifiers: ['primary'] }, 'windows') === 'Ctrl+2',
    'Windows keycap text uses Ctrl and plus separators', String(tipScope.ideBindingLabel({ code: 'Digit2', modifiers: ['primary'] }, 'windows')))
  check(tipScope.ideShortcutLabel('toggle', {}, tipTr, 'macos', 'desktop') === '⌘2',
    'the default toggle binding reaches a tooltip')
  check(tipScope.ideShortcutLabel('toggle', {}, tipTr, 'macos', 'web') === '⌥⌘I',
    'the web runtime uses its own toggle binding', String(tipScope.ideShortcutLabel('toggle', {}, tipTr, 'macos', 'web')))
  check(tipScope.ideShortcutLabel('palette', {}, tipTr, 'macos', 'desktop') === '双击 Shift',
    'a double-press sequence is shown as its own label')
  const rebound = { shortcutBindings: { 'dsh-ide-window.toggle': { code: 'KeyJ', modifiers: ['primary'] } } }
  check(tipScope.ideShortcutLabel('toggle', rebound, tipTr, 'macos', 'desktop') === '⌘J',
    'a rebound shortcut is reflected in the tooltip without a reload')
  check(tipScope.ideShortcutTip('打开代码工作区', 'toggle', rebound, tipTr, 'macos', 'desktop') === '打开代码工作区 [⌘J]',
    'the localized label is wrapped around the live shortcut')
  check(tipScope.ideShortcutTip('Go to definition', 'gesture-definition', {}, tipTr, 'macos', 'desktop') === 'Go to definition',
    'a pointer gesture without a keycap leaves the label alone')
  const attrs = tipScope.ideShortcutTipAttributes('打开代码工作区', 'toggle', rebound, tipTr, 'macos', 'desktop')
  check(attrs.title === '打开代码工作区 [⌘J]' && attrs['data-iw-tip'] === attrs.title,
    'shortcut controls carry both the title fallback and the instant-tip marker')
  check(Object.keys(tipScope.ideShortcutTipAttributes('没有快捷键', undefined, {}, tipTr)).length === 0,
    'a control without a command gets no shortcut tip')
  const buttonCommands = registry.filter((entry) => entry.kind === 'key' || entry.kind === 'sequence')
  check(buttonCommands.every((entry) => tipScope.ideShortcutLabel(entry.action, {}, tipTr, 'macos', 'desktop') !== ''),
    'every button-ownable command is addressable by its action',
    buttonCommands.filter((entry) => tipScope.ideShortcutLabel(entry.action, {}, tipTr, 'macos', 'desktop') === '').map((entry) => entry.action).join(','))

  const hintSites = [
    "ideShortcutTipAttributes(tr('title'), 'toggle', state, tr)",
    "ideShortcutTip(tr('backToChatHint'), 'back', state, tr)",
    "ideShortcutTip(tr('shortcutSearchEverywhere'), 'palette', state, tr)",
    "ideShortcutTipAttributes(gitOpen ? tr('gitWindowClose') : tr('gitWindowOpenAction'), 'git-window', state, tr)",
    "ideShortcutTipAttributes(canOpenTerminal ? tr('floatTerminal') : tr('floatTerminalNeedsFull'), 'float-terminal', state, tr)",
    "ideShortcutTipAttributes(tr('floatCollapse'), 'float-toggle', state, tr)",
  ]
  check(hintSites.every((snippet) => bundle.includes(snippet)),
    'every shortcut-owned button puts its live binding in the hover title',
    hintSites.filter((snippet) => !bundle.includes(snippet)).join(' | '))

  // 插件左上角的「返回对话」：对话泡泡图标 + 当前快捷键；桌面端借窗口条留白定位。
  const panelSource = readFileSync(new URL('../src/client/40-panel.js', import.meta.url), 'utf8')
  const cssSource = readFileSync(new URL('../src/client/00-css.js', import.meta.url), 'utf8')
  check(panelSource.includes("className: 'iw-back-chat'")
    && panelSource.includes("h(IdeWindowChatIcon, { size: 16 })")
    && panelSource.includes("ideShortcutTipAttributes(tr('backToChatHint'), 'back', state, tr)"),
  'the toolbar has a chat-bubble back button with its live shortcut')
  const iconSource = sourceFunction('IdeWindowChatIcon', '05-icons.js')
  check(iconSource.includes('scale(1.25)')
    && iconSource.includes('M2.6 4.2c0-.8.6-1.4 1.4-1.4h8')
    && iconSource.includes('vectorEffect'),
  'the top-left chat bubble is the enlarged 13px tab icon, not a different round glyph')
  check(panelSource.includes("onToggleSidebar, onBackToChat, onOpenChangelog: () => setChangelogOpen(true), onOpenFeedback: () => setFeedbackOpen(true), treeOpen, onToggleTree: toggleTree }),"),
    'the toolbar back button is wired to the panel back action')
  check(panelSource.includes('function IdeFeedbackDialog')
    && panelSource.includes('template=bug_report.yml')
    && panelSource.includes('template=feedback.yml')
    && panelSource.includes("tr('feedbackExisting')"),
  'the top-left feedback button opens the GitHub issue forms')
  for (const name of ['bug_report.yml', 'feedback.yml']) {
    const template = readFileSync(new URL(`../.github/ISSUE_TEMPLATE/${name}`, import.meta.url), 'utf8')
    check(template.includes('description:') && template.includes('body:'),
      `the ${name} GitHub issue form is present`)
  }
  check(panelSource.includes('function IdeChangelogDialog')
    && panelSource.includes('IDE_CHANGELOG')
    && panelSource.includes("tr('changelogTitle')")
    && panelSource.includes("kind: 'changelog'"),
  'the toolbar changelog button opens the inlined changelog dialog')
  const changelogDocument = readFileSync(new URL('../CHANGELOG.md', import.meta.url), 'utf8')
  const releaseVersion = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version
  check(bundle.includes('## [' + releaseVersion + ']') && bundle.includes('### 致谢'),
    'the bundle carries the current changelog section and credits')
  check(changelogDocument.includes('### 致谢')
    && changelogDocument.includes('@JamieYoungYang')
    && changelogDocument.includes('@dafeiyu-games')
    && changelogDocument.includes('@Raysnows')
    && changelogDocument.includes('/issues/1') && changelogDocument.includes('/issues/3')
    && changelogDocument.includes('/pull/2') && changelogDocument.includes('/pull/4'),
  'the changelog credits issue reporters and fix authors')
  check(cssSource.includes("html[data-platform='darwin'] .iw-root .iw-back-chat")
    && cssSource.includes("html[data-windows-titlebar] .iw-root .iw-back-chat")
    && cssSource.includes('--dsh-frame-leading-clearance')
    && cssSource.includes('width: 28px')
    && cssSource.includes('height: 28px'),
  'the desktop back button sits just right of the shell-leading window controls')

  // 提示浮层：快捷键提示不再等浏览器原生 title 的半秒延迟。
  const placeTip = new Function(`${grabSource('ideQuickTipPlace', '90-apply.js')}\nreturn ideQuickTipPlace`)()
  const centered = placeTip({ left: 100, top: 200, width: 28, bottom: 228 }, 80, 26, 800, 600)
  check(centered.left === 74 && centered.top === 166, 'a tooltip with room sits above and centered', JSON.stringify(centered))
  const topEdge = placeTip({ left: 8, top: 6, width: 28, bottom: 34 }, 80, 26, 800, 600)
  check(topEdge.top === 42, 'a top-edge button gets its tooltip below instead of off-screen', JSON.stringify(topEdge))
  const rightEdge = placeTip({ left: 780, top: 200, width: 28, bottom: 228 }, 80, 26, 800, 600)
  check(rightEdge.left === 712, 'a right-edge tooltip is clamped inside the viewport', JSON.stringify(rightEdge))
  check(bundle.includes('function IdeQuickTip') && bundle.includes("document.addEventListener('pointerover', onOver, true)")
    && bundle.includes("host.removeAttribute('title')") && bundle.includes("className: 'iw-quicktip'")
    && bundle.includes('setAttribute(\'title\', active.title)'),
  'the instant tip removes the native title while shown and restores it on leave')
  const quicktip = mode.record.registrations.find((entry) => entry.id === 'dsh-ide-window:quicktip')
  check(quicktip?.name === 'shell.overlay' && quicktip?.component?.name === 'IdeQuickTip',
    'the instant-tip layer is mounted at shell level for every page')

  const updateToast = mode.record.registrations.find((entry) => entry.id === 'dsh-ide-window:lsp-update-toast')
  check(updateToast?.name === 'shell.overlay' && updateToast?.component?.name === 'IdeLspUpdateToast',
    'the language-service update toast is mounted at shell level for every page')
  check(bundle.includes('checkLspUpdateOnEntry()')
    && bundle.includes("const IDE_LSP_UPDATE_NOTICE_PACKAGES = ['dsh-lsp-java', 'dsh-lsp-php', 'dsh-lsp-kotlin']")
    && bundle.includes('Promise.all(IDE_LSP_UPDATE_NOTICE_PACKAGES.map(async (packageName) =>')
    && bundle.includes("ideLspUpdateQuery('status', packageName)")
    && bundle.includes('ideLspUpdateReplyOf(entry.packageName, entry.result)')
    && bundle.includes('value.updateAvailable !== true')
    && bundle.includes('store.setLspUpdateNotices(notices)'),
  'entering the workspace checks the Java, PHP and Kotlin language servers once and raises notices only for new versions')
  check(bundle.includes('const rows = shortcuts?.catalog?.getSnapshot?.()') && bundle.includes("row.id === 'settings.open'")
    && bundle.includes("translate('settingsNav')") && bundle.includes("translate('settingsLspGroup')"),
  'the toast uses the live settings.open binding and opens our language-service tab')
  check(bundle.includes('const registry = shortcuts?.registry')
    && bundle.includes("registry.invoke('settings.open'")
    && bundle.includes('region: \'page\', modal: null, target: null'),
  'the settings jump invokes DSH\'s settings.open command directly, not only via synthetic keydown')
  check(cssSource.includes('.iw-lsp-update-toast')
    && cssSource.includes('position: fixed;')
    && bundle.includes("tr('lspUpdateToastBody', { installed, latest })")
    && bundle.includes("tr('lspUpdateToastClose')"),
  'the top-right update toast has its position, copy, and dismiss control')
  const updateToastSource = sourceFunction('IdeLspUpdateToast', '57-lsp-servers.js')
  check(updateToastSource.includes("ideLspUpdateQuery('update', packageName)")
    && updateToastSource.includes("tr('settingsLspUpdating')")
    && updateToastSource.includes("tr('settingsLspUpdate')")
    && updateToastSource.includes("tr('lspUpdateToastIgnore')")
    && updateToastSource.includes("updateState.busy ? tr('settingsLspUpdating') : tr('settingsLspUpdate')"),
  'the toast has inline Update and Ignore buttons; Update calls the existing update route')
  check((updateToastSource.match(/onClick: dismiss/g) ?? []).length === 2
    && updateToastSource.includes('store.dismissLspUpdateNotice()'),
  'Ignore and the close button share the same dismiss handler')
  check(updateToastSource.includes('ideLspUpdateQuery(\'update\', packageName)')
    && updateToastSource.includes("tr('lspUpdateToastTitle', { package: packageName })")
    && updateToastSource.includes("tr('lspUpdateToastUpdatedTitle', { package: packageName })"),
  'the toast carries the package name through the update request and its title')
  const lspGroupSource = sourceFunction('IdeLspServersGroup', '57-lsp-servers.js')
  check(lspGroupSource.includes('IDE_LSP_UPDATE_PACKAGES.forEach((packageName) => { void checkUpdate(packageName) })')
    && lspGroupSource.includes("updateControlsOf('dsh-lsp-java')")
    && lspGroupSource.includes('showUpdate ? updateControlsOf(entry.server) : []')
    && lspGroupSource.includes('detect.results[entry.id]?.found === true')
    && lspGroupSource.includes("current.loading ? tr('settingsLspChecking') : tr('settingsLspCheck')")
    && lspGroupSource.includes("current.busy ? tr('settingsLspUpdating') : tr('settingsLspUpdate')"),
  'Java always and installed PHP/Kotlin rows share the same Check for updates and Update buttons')
  check(/const installed = detect\.results\[entry\.id\]\?\.found === true[\s\S]*?showUpdate \? null : h\('button', \{\s*key: 'detect'[\s\S]*?\.\.\.\(installed \? \[\] : installControlsOf\(entry\)\)/.test(lspGroupSource),
    'installed rows hide Install, and rows with Check for updates hide Detect')
  check(lspGroupSource.includes("onClick: () => openGuide(IDE_JAVA_LSP_ENTRY, 'remove')")
    && lspGroupSource.includes("const javaInstalled = (javaUpdate.status?.installed ?? '') !== ''")
    && lspGroupSource.includes('javaInstalled ? h(')
    && lspGroupSource.includes('guideNodeOf(IDE_JAVA_LSP_ENTRY)')
    && lspGroupSource.includes('guideNodeOf(entry)'),
  'the Java row offers Uninstall once installed and shares the copied guide panel')
  check(bundle.includes("'data-dsh-theme': ideIsThemeId(state.theme) ? state.theme : undefined")
    && cssSource.includes('font-family: var(--iw-font-mono')
    && cssSource.includes('font-size: var(--iw-font-size')
    && cssSource.includes('width: min(350px, calc(100vw - 24px))')
    && cssSource.includes('var(--dsw-alias-brand-primary, #61aefe)'),
  'the update toast follows the workspace theme and font settings and stays compact')
  const enterSource = sourceFunction('enter', '90-apply.js')
  check(enterSource.includes('store.setLspUpdateNotice(null)'),
    'leaving the code workspace clears the update notice')
}

/** Every fragment `ideFloatTranscript` needs, in one place (two tests build it). */
function floatTranscriptSource() {
  const parts = [
    'IDE_FLOAT_MESSAGES', 'IDE_FLOAT_DETAIL_MAX', 'IDE_FLOAT_CONTEXT_LABELS', 'IDE_FLOAT_SILENT_EVENTS',
    'ideFloatTextOf', 'ideFloatImagesOf', 'ideFloatPreview', 'ideFloatDetail', 'ideFloatArgumentsText',
    'ideFloatToolResults', 'ideFloatAttemptFailure', 'ideFloatTodoText', 'ideFloatNotice',
    'ideFloatAnswers', 'ideFloatQuestionsOf', 'ideFloatStepKind', 'ideFloatCallDetail', 'ideFloatTranscript',
  ]
  return parts.map((name) => grabSource(name, '74-float.js')).join('\n')
}

// ---- the floating assistant card -------------------------------------------
{
  const textOf = new Function(`${grabSource('ideFloatTextOf', '74-float.js')}\nreturn ideFloatTextOf`)()
  const transcriptOf = new Function(`const ideLogRecord = () => {};\n${floatTranscriptSource()}\nreturn ideFloatTranscript`)()

  check(textOf([{ type: 'text', text: 'a' }, { type: 'reasoning', text: 'x' }, { type: 'text', text: 'b' }]) === 'a\nb',
    'only text blocks reach the card')
  const log = [
    { type: 'event', event: { type: 'user/message', seq: 1, data: { source: { kind: 'runtime-context' }, content: [{ type: 'text', text: 'ctx' }] } } },
    { type: 'event', event: { type: 'user/message', seq: 2, data: { source: { kind: 'user' }, content: [{ type: 'text', text: '问题' }] } } },
    { type: 'event', event: { type: 'tool/call', seq: 3, data: {} } },
    { type: 'event', event: { type: 'assistant/message', seq: 4, data: { message: { content: [{ type: 'reasoning', text: '想' }, { type: 'text', text: '答案' }] } } } },
  ]
  const rows = transcriptOf(log)
  check(rows.length === 4, 'context, prompt, reasoning and the reply each keep a row', JSON.stringify(rows.map((row) => row.role)))
  check(rows[0]?.role === 'context' && rows[0]?.kind === 'runtime-context' && rows[0]?.text === 'ctx',
    'a context injection is a row of its kind, not silence', JSON.stringify(rows[0]))
  check(rows[1]?.role === 'user' && rows[1]?.text === '问题', 'the prompt becomes a user row', JSON.stringify(rows[1]))
  check(rows[2]?.role === 'reasoning' && rows[2]?.text === '想', 'the reasoning block becomes its own row', JSON.stringify(rows[2]))
  check(rows[3]?.role === 'assistant' && rows[3]?.text === '答案', 'the reply becomes an assistant row', JSON.stringify(rows[3]))
  check(transcriptOf(log, 1).length === 1, 'the card keeps only the newest rows', String(transcriptOf(log, 1).length))
  check(transcriptOf(undefined).length === 0, 'an empty log renders no rows')

  // 流式增量（transient）不是事件：以前每条 chunk 都变成一行「事件 {attemptId…}」。
  {
    const streamLog = [
      { type: 'transient', event: { type: 'assistant/live-chunk', data: { attemptId: 'a1', chunk: { type: 'text-delta', index: 0, text: '你' } } } },
      { type: 'transient', event: { type: 'assistant/live-chunk', data: { attemptId: 'a1', chunk: { type: 'text-delta', index: 0, text: '好' } } } },
    ]
    check(transcriptOf(streamLog).length === 0, 'a streamed delta never becomes a row', JSON.stringify(transcriptOf(streamLog)))

    const streamOf = new Function(`${grabSource('ideFloatLiveStream', '74-float.js')}\nreturn ideFloatLiveStream`)()
    const activityOf = new Function(`${grabSource('ideFloatLiveStream', '74-float.js')}\n${grabSource('ideFloatLiveStep', '74-float.js')}\n${grabSource('ideFloatLiveActivity', '74-float.js')}\nreturn ideFloatLiveActivity`)()
    const log = [
      { event: { type: 'tool/call', seq: 1, data: { callId: 'c1', name: 'bash', arguments: '{}' } } },
      { type: 'transient', event: { type: 'assistant/live-chunk', data: { attemptId: 'a1', chunk: { type: 'reasoning-delta', index: 0, text: '想一' } } } },
      { type: 'transient', event: { type: 'assistant/live-chunk', data: { attemptId: 'a1', chunk: { type: 'reasoning-delta', index: 0, text: '想二' } } } },
    ]
    const live = streamOf(log)
    check(live?.kind === 'reasoning' && live?.text === '想一想二', 'the live tail joins the newest attempt deltas', JSON.stringify(live))
    const activity = activityOf([{ key: 's1', role: 'step', open: true }], log)
    check(activity?.kind === 'reasoning' && activity?.text === '想一想二',
      'a running stream wins the live line over the batch', JSON.stringify(activity))
    const batchOnly = activityOf([{ key: 's1', role: 'step', open: true, pending: true }], [{ event: { type: 'job/registered', seq: 1, data: {} } }])
    check(batchOnly?.kind === 'tool' && batchOnly?.step?.key === 's1',
      'a batch waiting for its result keeps the line, whatever the newest event is', JSON.stringify(batchOnly))
    const settledBatch = activityOf([{ key: 's1', role: 'step', open: true, pending: false }], [{ event: { type: 'tool/result', seq: 1, data: {} } }])
    check(settledBatch === null, 'a settled batch leaves the live line to the answer', JSON.stringify(settledBatch))

    // 真实的 bash 事件顺序：tool/call 之后还有 job/registered，然后再是 tool/result。
    const liveLog = [
      { event: { type: 'tool/call', seq: 1, data: { callId: 'c1', name: 'bash', arguments: '{}' } } },
      { event: { type: 'job/registered', seq: 2, data: { kind: 'bash', label: 'sleep 30' } } },
    ]
    const liveRows = transcriptOf(liveLog)
    const liveActivity = activityOf(liveRows, liveLog)
    check(liveActivity?.kind === 'tool' && liveActivity?.step?.pending === true,
      'a call in flight is the live line even after job/registered', JSON.stringify(liveActivity))
    const doneLog = [...liveLog, { event: { type: 'tool/result', seq: 3, data: { message: { toolCallId: 'c1', content: [{ type: 'text', text: 'ok' }] } } } }]
    const doneRows = transcriptOf(doneLog)
    check(activityOf(doneRows, doneLog) === null, 'the line clears once the result lands', 'cleared')

    // 没有文字的状态（分析请求、工具行）不能去读 text：读一次整个悬浮层槽位就崩了。
    const tailOf = new Function(`${grabSource('ideFloatPreview', '74-float.js')}\n${grabSource('ideFloatLiveTail', '74-float.js')}\nreturn ideFloatLiveTail`)()
    check(tailOf({ kind: 'analyze' }) === '' && tailOf({ kind: 'tool', step: {} }) === '',
      'a status without text has no tail and does not throw', JSON.stringify([tailOf({ kind: 'analyze' }), tailOf({ kind: 'tool', step: {} })]))
    check(tailOf(null) === '' && tailOf(undefined) === '', 'no status has no tail', 'ok')
    check(tailOf({ kind: 'reasoning', text: '想一想' }) === '想一想', 'a streamed tail is previewed', tailOf({ kind: 'reasoning', text: '想一想' }))
    check(tailOf({ kind: 'text', text: '' }) === '', 'an empty stream has an empty tail', 'ok')

    // 流式正文进正文（对话就是这么做的），不再另出一条「正在输出」状态行。
    const streamRowOf = new Function(`${grabSource('ideFloatStreamRow', '74-float.js')}\nreturn ideFloatStreamRow`)()
    const textRow = streamRowOf({ kind: 'text', text: '正在写的内容' })
    check(textRow?.role === 'assistant' && textRow?.text === '正在写的内容', 'streamed text becomes an assistant row', JSON.stringify(textRow))
    check(streamRowOf({ kind: 'reasoning', text: '想一想' }) === null, 'reasoning is not the message body', 'null')
    check(streamRowOf({ kind: 'text', text: '' }) === null && streamRowOf(null) === null, 'an empty or absent stream has no row', 'null')
    check(streamOf([{ event: { type: 'tool/call', seq: 1, data: {} } }]) === null, 'no stream, no live tail')
    const mixed = streamOf([
      { type: 'transient', event: { type: 'assistant/live-chunk', data: { attemptId: 'a1', chunk: { type: 'text-delta', index: 0, text: '旧' } } } },
      { event: { type: 'assistant/message', seq: 2, data: { message: { content: [{ type: 'text', text: '定稿' }] } } } },
    ])
    check(mixed === null, 'a settled message ends the stream, so no stale tail is painted', JSON.stringify(mixed))
  }

  // 工具批次要把参数和结果一起带上，否则"工具调用"只剩一个名字。
  const toolLog = [
    { event: { type: 'tool/call', seq: 1, data: { callId: 'c1', name: 'bash', arguments: JSON.stringify({ command: 'ls' }) } } },
    { event: { type: 'tool/result', seq: 2, data: { message: { toolCallId: 'c1', content: [{ type: 'text', text: 'a.txt' }] }, meta: {} } } },
    { event: { type: 'assistant/message', seq: 3, data: { message: { content: [{ type: 'text', text: '好了' }] } } } },
  ]
  const toolRows = transcriptOf(toolLog)
  const stepRow = toolRows.find((row) => row.role === 'step')
  check(stepRow?.calls?.length === 1, 'a batch keeps its calls', JSON.stringify(stepRow?.calls))
  check(stepRow?.calls?.[0]?.argumentsText?.includes('"command": "ls"') === true,
    'the call keeps its arguments, pretty printed', String(stepRow?.calls?.[0]?.argumentsText))
  check(stepRow?.calls?.[0]?.resultText === 'a.txt', 'the call keeps its result', String(stepRow?.calls?.[0]?.resultText))
  check(stepRow?.calls?.[0]?.isError === false, 'a settled call is not marked failed', String(stepRow?.calls?.[0]?.isError))

  // 其余事件一律成行：审批、后台作业、重试、压缩、待办、模型/权限切换、未知类型。
  const noticeLog = [
    { event: { type: 'approval/asked', seq: 1, data: { id: 'ap1', toolName: 'bash', reason: '需要写权限' } } },
    { event: { type: 'llm/retry', seq: 2, data: { retry: 1, maxRetries: 5, failure: { code: 'SERVER', message: '500' } } } },
    { event: { type: 'todo/write', seq: 3, data: { todos: [{ content: '写测试', status: 'completed' }, { content: '跑测试', status: 'in_progress' }] } } },
    { event: { type: 'job/settled', seq: 4, data: { kind: 'bash', label: 'ls' } } },
    { event: { type: 'compaction/prune', seq: 5, data: { shadowedTokenCount: 6179 } } },
    { event: { type: 'model/selection', seq: 6, data: { provider: 'p', model: 'm' } } },
    { event: { type: 'turn/end', seq: 7, data: { turn: 1, reason: { kind: 'completed' } } } },
    { event: { type: 'turn/end', seq: 8, data: { turn: 2, reason: { kind: 'aborted' } } } },
    { event: { type: 'step/start', seq: 9, data: { turn: 1, step: 1 } } },
    { event: { type: 'request/header', seq: 10, data: { header: {} } } },
    { event: { type: 'mystery/thing', seq: 11, data: { a: 1 } } },
  ]
  const noticeRows = transcriptOf(noticeLog)
  check(noticeRows[0]?.role === 'approval' && noticeRows.slice(1).every((row) => row.role === 'notice'),
    'an approval is a card, every other readable event is a notice row', JSON.stringify(noticeRows.map((row) => row.role)))
  check(noticeRows.length === 8, 'bookkeeping events and completed turns paint nothing', String(noticeRows.length))
  check(noticeRows[0]?.role === 'approval' && noticeRows[0]?.tool === 'bash',
    'an approval names the tool', JSON.stringify(noticeRows[0]))
  check(noticeRows[1]?.labelKey === 'floatNoticeRetry' && noticeRows[1]?.text.includes('SERVER'),
    'a retry keeps its cause', JSON.stringify(noticeRows[1]))
  check(noticeRows[2]?.text.includes('✓ 写测试') && noticeRows[2]?.text.includes('▸ 跑测试'),
    'a todo write keeps every item and its state', String(noticeRows[2]?.text))
  check(noticeRows[4]?.text.includes('6179'), 'a prune keeps its token count', String(noticeRows[4]?.text))
  check(noticeRows[5]?.labelKey === 'floatNoticeModel' && noticeRows[5]?.text === 'p / m', 'a model switch names both ids', JSON.stringify(noticeRows[5]))
  check(noticeRows[6]?.labelKey === 'floatNoticeTurnAborted', 'an aborted turn is reported, a completed one is not', JSON.stringify(noticeRows[6]))
  check(noticeRows[7]?.labelKey === 'floatEvent' && noticeRows[7]?.kind === 'mystery/thing',
    'an unknown event type still becomes a row', JSON.stringify(noticeRows[7]))

  // ⌥+空格 那种问答：tool/call 是问题，tool/result 是答案，两者合成一张卡。
  const askLog = [
    { event: { type: 'tool/call', seq: 1, data: {
      name: 'ask_user_question',
      arguments: JSON.stringify({ questions: [{ id: 'color', header: '颜色偏好', question: '你喜欢哪个颜色？', options: [{ label: '红色' }, { label: '蓝色' }] }] }),
    } } },
    { event: { type: 'tool/result', seq: 2, data: {
      toolCallId: 'call-1',
      message: { role: 'tool', content: [{ type: 'text', text: JSON.stringify({ answers: [{ id: 'color', selected: ['蓝色'] }] }) }] },
    } } },
  ]
  const asked = transcriptOf(askLog)
  check(asked.length === 1 && asked[0]?.role === 'question', 'ask_user_question becomes one card row', JSON.stringify(asked))
  check(asked[0]?.options?.[1]?.label === '蓝色' && asked[0]?.pending === false,
    'an answered question keeps its options and is no longer pending', JSON.stringify(asked[0]))
  check(transcriptOf(askLog.slice(0, 1))[0]?.pending === true,
    'an open question is marked pending so the card renders', 'pending')
  check(asked[0]?.header === '颜色偏好' && asked[0]?.question === '你喜欢哪个颜色？', 'the card keeps header and question', JSON.stringify(asked[0]))
  check(asked[0]?.answers?.join('、') === '蓝色', 'the picked option lands on the card', JSON.stringify(asked[0]?.answers))
  const unanswered = transcriptOf(askLog.slice(0, 1))
  check(unanswered[0]?.role === 'question' && unanswered[0]?.answers?.length === 0, 'an unanswered question is still a card', JSON.stringify(unanswered[0]))

  // Approvals are their own card: the conversation owns the answer, the card
  // shows what is being asked and (when settled) how it went.
  const approvalLog = [
    { event: { type: 'tool/call', seq: 1, data: { name: 'plugin_manager', callId: 'c1', arguments: '{"action":"list_bundles"}' } } },
    { event: { type: 'approval/asked', seq: 2, data: { id: 'a1', toolName: 'plugin_manager', callId: 'c1', reason: 'escalate sandbox to danger-full-access' } } },
    { event: { type: 'approval/decided', seq: 3, data: { id: 'a1', outcome: 'allowed-once' } } },
  ]
  const approvalRows = transcriptOf(approvalLog)
  const approvalRow = approvalRows.find((row) => row.role === 'approval')
  check(approvalRows[0]?.role === 'step' && approvalRows[1]?.role === 'approval',
    'the waiting command is flushed above the approval card', approvalRows.map((row) => row.role).join(','))
  check(approvalRow?.pending === false && approvalRow?.outcome === 'allowed-once',
    'a decided approval settles on its own row', JSON.stringify(approvalRow))
  check(approvalRow?.tool === 'plugin_manager' && approvalRow.reason.includes('danger-full-access'),
    'the approval row keeps the tool and the reason', JSON.stringify(approvalRow))
  check(transcriptOf(approvalLog.slice(0, 2)).find((row) => row.role === 'approval')?.pending === true,
    'an undecided approval stays pending', 'pending')
  check(approvalRows.every((row) => row.role !== 'notice'),
    'an approval never degrades into a notice row', approvalRows.map((row) => row.role).join(','))

  // No hook may sit below the card's `if (!open) return null`: toggling the card
  // off and on would then change the hook count, and React tears the overlay
  // down instead of re-rendering it (the card never came back after re-enabling
  // it in Settings).
  {
    const floatSource = readFileSync(new URL('../src/client/74-float.js', import.meta.url), 'utf8')
    const guard = floatSource.indexOf('if (!open) return null')
    check(guard > 0, 'the card keeps an open guard', String(guard))
    const tail = floatSource.slice(guard)
    const hookUse = /\b(useState|useEffect|useLayoutEffect|useRef|useMemo|useCallback|useSyncExternalStore)\s*\(/u.exec(tail)
    check(hookUse === null, 'no React hook runs after the open guard', hookUse === null ? '' : hookUse[0])
  }

  // The transcript is the conversation: the Tool log is live status pinned to
  // the card's footer (next to the running clock), so it never scrolls away and
  // never stacks up as a list of 「执行了命令」 rows.
  {
    const visibleOf = new Function(`${grabSource('ideFloatVisibleRows', '74-float.js')}\nreturn ideFloatVisibleRows`)()
    const liveOf = new Function(`${grabSource('ideFloatLiveStep', '74-float.js')}\nreturn ideFloatLiveStep`)()
    const busy = [
      { key: 'u1', role: 'user', text: '发布' },
      { key: 'a1', role: 'assistant', text: '第二步的接口已经找到' },
      { key: 's1', role: 'step', kinds: ['commands'] },
      { key: 'a2', role: 'assistant', text: '现在开始实现' },
      { key: 's2', role: 'step', kinds: ['tools'], open: true },
      { key: 'a3', role: 'assistant', text: '完成了' },
    ]
    const painted = visibleOf(busy)
    check(painted.map((row) => row.key).join(',') === 'u1,a1,a2,a3',
      'the status board keeps every line the agent printed after your message', painted.map((row) => row.key).join(','))
    const twoTurns = [
      { key: 'u1', role: 'user', text: '上一轮' },
      { key: 'a1', role: 'assistant', text: '上一轮的回答' },
      { key: 'u2', role: 'user', text: '这一轮' },
      { key: 'a2', role: 'assistant', text: '先看一下代码' },
      { key: 's1', role: 'step', kinds: ['commands'] },
      { key: 'a3', role: 'assistant', text: '改完了' },
    ]
    check(visibleOf(twoTurns).map((row) => row.key).join(',') === 'u2,a2,a3',
      'only the turn you are in — earlier turns stay in the conversation', visibleOf(twoTurns).map((row) => row.key).join(','))
    const orphan = [
      { key: 'n1', role: 'notice', labelKey: 'floatNoticeJob', text: 'bash · ls' },
      { key: 'a1', role: 'assistant', text: '第一段' },
      { key: 'a2', role: 'assistant', text: '第二段' },
    ]
    check(visibleOf(orphan).map((row) => row.key).join(',') === 'a2',
      'without a user line the newest answer is the anchor', visibleOf(orphan).map((row) => row.key).join(','))
    const detailRows = visibleOf(busy, true, true)
    check(detailRows.map((row) => row.key).join(',') === 'u1,a1,s1,a2,a3',
      'detail mode hides only the running batch', detailRows.map((row) => row.key).join(','))
    check(visibleOf(busy, false, true).length === busy.length, 'detail mode keeps the whole record', String(visibleOf(busy, false, true).length))
    check(liveOf(busy)?.key === 's2', 'the newest Tool batch is the live status line', String(liveOf(busy)?.key))
    check(liveOf([{ key: 'a1', role: 'assistant', text: 'x' }]) === null, 'no Tool batch, no live line')
    check(liveOf(undefined) === null && visibleOf(undefined).length === 0, 'nothing to paint, nothing rendered')

    const asked = [
      { key: 'u1', role: 'user', text: '发布' },
      { key: 'q1', role: 'question', question: '要发吗？', answers: [] },
      { key: 's1', role: 'step', kinds: ['tools'], open: true },
    ]
    check(visibleOf(asked, true).map((row) => row.key).join(',') === 'u1,q1',
      'the live batch is pinned, the question card stays in the transcript', visibleOf(asked, true).map((row) => row.key).join(','))
    const files = [
      { key: 'u1', role: 'user', text: '发布' },
      { key: 'p1', role: 'files', files: [{ path: 'a.js' }] },
      { key: 'a1', role: 'assistant', text: '完成' },
    ]
    check(visibleOf(files).map((row) => row.key).join(',') === 'u1,p1,a1', 'the edited file list stays next to the answer', visibleOf(files).map((row) => row.key).join(','))
    const waiting = [
      { key: 'u1', role: 'user', text: '发布' },
      { key: 'ap1', role: 'approval', tool: 'plugin_manager', reason: 'x', pending: true },
      { key: 'a1', role: 'assistant', text: '等你批一下' },
    ]
    check(visibleOf(waiting).map((row) => row.key).join(',') === 'u1,ap1,a1',
      'a pending approval is never hidden', visibleOf(waiting).map((row) => row.key).join(','))
    const settledOld = [
      { key: 'ap1', role: 'approval', tool: 'plugin_manager', reason: 'x', pending: false, outcome: 'allowed-once' },
      { key: 'u1', role: 'user', text: '第二轮' },
      { key: 'a1', role: 'assistant', text: '好' },
    ]
    check(visibleOf(settledOld).map((row) => row.key).join(',') === 'u1,a1',
      'a settled approval from an earlier turn stays in the conversation', visibleOf(settledOld).map((row) => row.key).join(','))
    // 往回翻历史：整个已加载窗口铺开，过程行仍然不画。
    const browsing = [
      { key: 'u0', role: 'user', text: '更早的话' },
      { key: 'a0', role: 'assistant', text: '更早的回答' },
      { key: 's0', role: 'step', kinds: ['commands'] },
      { key: 'n0', role: 'notice', labelKey: 'floatNoticeJob', text: 'bash · ls' },
      { key: 'u1', role: 'user', text: '这一轮' },
      { key: 'a1', role: 'assistant', text: '现在的回答' },
    ]
    check(visibleOf(browsing, false, false, true).map((row) => row.key).join(',') === 'u0,a0,u1,a1',
      'scrolling back turns the card into the conversation, without the process rows',
      visibleOf(browsing, false, false, true).map((row) => row.key).join(','))
    check(visibleOf(browsing).map((row) => row.key).join(',') === 'u1,a1',
      'the status board stays the default until you scroll back')
    const noise = [
      { key: 'u1', role: 'user', text: '发布' },
      { key: 'n1', role: 'notice', labelKey: 'floatNoticeJob', text: 'bash · ls' },
      { key: 'a1', role: 'assistant', text: '好' },
    ]
    check(visibleOf(noise, false, false).map((row) => row.key).join(',') === 'u1,a1',
      'system events stay hidden until the switch is on', visibleOf(noise, false, false).map((row) => row.key).join(','))
    check(visibleOf(noise, false, true).map((row) => row.key).join(',') === 'u1,n1,a1',
      'the switch brings them back in order', visibleOf(noise, false, true).map((row) => row.key).join(','))

    const liveText = new Function(
      `${grabSource('IDE_FLOAT_ACTIVITY', '74-float.js')}\n${grabSource('ideFloatProgressKey', '74-float.js')}\n${grabSource('ideFloatStepTitle', '74-float.js')}\n${grabSource('ideFloatLiveText', '74-float.js')}\nreturn ideFloatLiveText`,
    )()
    const liveTr = (key) => ({
      floatProgressCommand: '正在运行命令',
      floatProgressTool: '正在使用工具',
      'floatStepDone.commands': '执行了命令',
    })[key] ?? key
    check(liveText({ names: ['bash'], detail: '查找措辞' }, liveTr) === '正在运行命令 · 查找措辞',
      'the pinned line names the running Tool', liveText({ names: ['bash'], detail: '查找措辞' }, liveTr))
    check(liveText({ names: [], kinds: ['commands'], detail: '' }, liveTr) === '执行了命令',
      'a batch without a name falls back to the finished wording', liveText({ names: [], kinds: ['commands'], detail: '' }, liveTr))
    check(liveText({ names: ['browser_evaluate'], kinds: ['tools'], detail: '' }, liveTr) === '正在使用工具 · browser_evaluate',
      'a tool without a readable argument still names itself', liveText({ names: ['browser_evaluate'], kinds: ['tools'], detail: '' }, liveTr))
    check(liveText({ names: ['bash'], kinds: ['commands'], detail: 'sleep 25' }, liveTr) === '正在运行命令 · sleep 25',
      'a readable argument still wins over the tool name', liveText({ names: ['bash'], kinds: ['commands'], detail: 'sleep 25' }, liveTr))

    const floatSource = readFileSync(new URL('../src/client/74-float.js', import.meta.url), 'utf8')
    check(floatSource.includes('visibleEntries.map((row)'), 'the body paints the folded rows, not the raw transcript', 'render target')
    check(/key: 'live'/.test(floatSource) && floatSource.indexOf("key: 'live'") < floatSource.indexOf("key: 'think'"),
      'the live line is pinned above the running clock', 'live placement')
  }

  // The queue strip reads the same projection the conversation's own strip does,
  // and keeps a just-sent message visible until the Host admits it.
  {
    const queueOf = new Function(
      `${grabSource('ideFloatQueueAttachments', '74-float.js')}\n${grabSource('ideFloatPendingAttachments', '74-float.js')}\n${grabSource('ideFloatQueueRows', '74-float.js')}\nreturn ideFloatQueueRows`,
    )()
    const inbox = {
      'next-turn': [
        { id: 'm1', source: { kind: 'user', rpcId: 'r1' }, content: [{ type: 'text', text: '第一条' }] },
        { id: 'm2', source: { kind: 'runtime-context' }, content: [{ type: 'text', text: '不是我的话' }] },
        { id: 'm3', source: { kind: 'user' }, content: [{ type: 'image', attachment: { attachmentId: 'a' } }] },
        { id: 'm4', source: { kind: 'user' }, content: [{ type: 'text', text: '第二条' }] },
      ],
    }
    const rows = queueOf(inbox, [])
    check(rows.length === 3 && rows[0]?.text === '第一条' && rows[2]?.text === '第二条',
      'only what the user queued becomes a row (and an image-only one still counts)', JSON.stringify(rows.map((row) => row.text)))
    check(rows.every((row) => row.sending === false), 'an admitted row is not sending', JSON.stringify(rows))

    const pending = [
      { requestId: 'r1', placement: 'queued', text: '第一条' },
      { requestId: 'r9', placement: 'queued', text: '刚发的' },
      { requestId: 'r8', placement: 'transcript', text: '已经在对话里' },
    ]
    const withPending = queueOf(inbox, pending)
    check(withPending.length === 4, 'a message in flight joins the queue', String(withPending.length))
    check(withPending[3]?.text === '刚发的' && withPending[3]?.sending === true, 'the in-flight row is marked sending', JSON.stringify(withPending[3]))
    check(withPending.filter((row) => row.text === '第一条').length === 1, 'the echo does not duplicate the admitted row', JSON.stringify(withPending))
    check(queueOf(undefined, undefined).length === 0, 'no projection and no snapshot renders no queue')
    check(queueOf({ 'next-turn': [{ id: 'x', source: { kind: 'user' }, content: [{ type: 'text', text: '   ' }] }] }, []).length === 0,
      'a blank queue row is not a message')

    // 排队里的图片/文件也要进队列行，纯图片消息不能被当成空行丢掉。
    const mediaInbox = {
      'next-turn': [
        { id: 'm1', source: { kind: 'user' }, content: [{ type: 'image', attachment: { attachmentId: 'att-1', name: 'shot.png' } }] },
        { id: 'm2', source: { kind: 'user' }, content: [{ type: 'text', text: '看这张' }, { type: 'image', attachment: { attachmentId: 'att-2' } }] },
        { id: 'm3', source: { kind: 'user' }, content: [{ type: 'file', attachment: { attachmentId: 'att-3', name: 'report.pdf' } }] },
      ],
    }
    const mediaRows = queueOf(mediaInbox, [])
    check(mediaRows.length === 3, 'an image-only message is still a queued row', String(mediaRows.length))
    check(mediaRows[0]?.text === '' && mediaRows[0]?.attachments?.[0]?.kind === 'image' && mediaRows[0]?.attachments?.[0]?.id === 'att-1',
      'an image-only row carries its attachment', JSON.stringify(mediaRows[0]))
    check(mediaRows[1]?.text === '看这张' && mediaRows[1]?.attachments?.[0]?.id === 'att-2',
      'text and image travel together', JSON.stringify(mediaRows[1]))
    check(mediaRows[2]?.attachments?.[0]?.kind === 'file' && mediaRows[2]?.attachments?.[0]?.name === 'report.pdf',
      'a file attachment keeps its name', JSON.stringify(mediaRows[2]))

    const pendingMedia = queueOf(undefined, [
      { requestId: 'r1', placement: 'queued', text: '', attachments: [{ type: 'image', value: { previewUrl: 'blob:x', name: 'a.png' } }] },
      { requestId: 'r2', placement: 'queued', text: '', attachments: [{ type: 'file', value: { name: 'b.txt' } }] },
    ])
    check(pendingMedia.length === 2, 'a just-queued picture is not dropped either', String(pendingMedia.length))
    check(pendingMedia[0]?.attachments?.[0]?.preview === 'blob:x', 'an echo keeps the preview URL it was given', JSON.stringify(pendingMedia[0]))
    check(pendingMedia[1]?.attachments?.[0]?.kind === 'file' && pendingMedia[1]?.attachments?.[0]?.name === 'b.txt',
      'an echo keeps its file name', JSON.stringify(pendingMedia[1]))
  }

  // Which `/` rows the card runs itself, and which belong to the Conversation UI.
  const slashSource = readFileSync(new URL('../src/client/74-float.js', import.meta.url), 'utf8')
  const setOf = (name) => {
    const at = slashSource.indexOf(`const ${name} = new Set([`)
    if (at < 0) return []
    const open = at + `const ${name} = new Set(`.length
    const close = slashSource.indexOf('])', open)
    if (close < 0) return []
    return slashSource.slice(open + 1, close)
      .split(',')
      .map((part) => part.trim().replace(/'/g, ''))
      .filter((part) => part !== '')
  }
  const slashSets = { chat: setOf('IDE_FLOAT_CHAT_COMMANDS'), host: setOf('IDE_FLOAT_HOST_COMMANDS') }
  check(slashSets.chat.join(',') === 'goal,plan,feedback', 'dialog commands are routed to the composer', slashSets.chat.join(','))
  check(slashSets.chat.every((name) => !slashSets.host.includes(name)), 'a command is either a dialog or a host command, never both', JSON.stringify(slashSets))

  // Tool calls collapse into one 「执行了命令」 line per batch, like the conversation.
  const stepKind = new Function(`${grabSource('ideFloatStepKind', '74-float.js')}\nreturn ideFloatStepKind`)()
  check(stepKind('bash') === 'commands' && stepKind('grep') === 'search' && stepKind('mystery') === 'tools',
    'tool names map to step kinds', [stepKind('bash'), stepKind('grep'), stepKind('mystery')].join(','))
  const stepTitle = new Function(`${grabSource('ideFloatStepTitle', '74-float.js')}\nreturn ideFloatStepTitle`)()
  const stepTr = (key) => ({
    'floatStepDone.commands': '执行了命令', 'floatStepDone.search': '已搜索代码', 'floatStepDone.tools': '已调用工具', 'floatStepDone.read': '已读取文件', 'floatStepDone.write': '修改了文件',
    floatStepJoinTwo: '{first}并{second}', floatStepComma: '，', floatStepSharedPrefix: '已', floatStepMore: '{title}等',
  })[key] ?? key
  check(stepTitle(['commands'], stepTr) === '执行了命令', 'one kind reads as its done label', stepTitle(['commands'], stepTr))
  check(stepTitle(['commands', 'search'], stepTr) === '执行了命令并搜索代码', 'two kinds join with 并', stepTitle(['commands', 'search'], stepTr))
  check(stepTitle(['read', 'search', 'write'], stepTr) === '已读取文件，搜索代码，修改了文件', 'three kinds join with a comma', stepTitle(['read', 'search', 'write'], stepTr))
  check(stepTitle(['read', 'search', 'write', 'web'], stepTr).endsWith('等'), 'a fourth kind is summarised', stepTitle(['read', 'search', 'write', 'web'], stepTr))
  const batchLog = [
    { event: { type: 'user/message', seq: 1, data: { source: { kind: 'user' }, content: [{ type: 'text', text: '跑一下' }] } } },
    { event: { type: 'tool/call', seq: 2, data: { name: 'bash', arguments: JSON.stringify({ command: 'ls' }) } } },
    { event: { type: 'tool/call', seq: 3, data: { name: 'grep', arguments: JSON.stringify({ pattern: 'x' }) } } },
    { event: { type: 'tool/result', seq: 4, data: {} } },
    { event: { type: 'assistant/message', seq: 5, data: { message: { content: [{ type: 'text', text: '好了' }] } } } },
  ]
  const batchRows = transcriptOf(batchLog)
  check(batchRows.map((row) => row.role).join(',') === 'user,step,assistant', 'the batch sits between prompt and reply', batchRows.map((row) => row.role).join(','))
  check(batchRows[1].kinds.join(',') === 'commands,search', 'the batch keeps both kinds', batchRows[1].kinds.join(','))
  check(batchRows[1].open === false, 'a closed batch is rendered as done', String(batchRows[1].open))
  const liveRows = transcriptOf([{ event: { type: 'tool/call', seq: 1, data: { name: 'bash', arguments: JSON.stringify({ command: 'sleep 9' }) } } }])
  check(liveRows[0].open === true && liveRows[0].detail === 'sleep 9', 'the trailing batch stays open with its detail', JSON.stringify(liveRows[0].detail))

  // The `/` menu keeps the conversation's order and sections.
  const slashItems = new Function(`${grabSource('IDE_FLOAT_SLASH', '74-float.js')}\n${grabSource('ideFloatSlashItems', '74-float.js')}\nreturn ideFloatSlashItems`)()
  const trSlash = (key) => ({ floatCmdFile: '文件', floatCmdGoal: '目标', floatCmdModel: '模型', floatCmdCompact: '压缩', floatCmdGoalDesc: 'g', floatCmdModelDesc: 'm', floatCmdCompactDesc: 'c' })[key] ?? key
  const slashCatalog = [{ name: 'compact', description: 'Compact' }, { name: 'goal', description: 'Goal' }, { name: 'export', description: 'Export' }, { name: 'extra', description: 'Extra' }]
  const slash = slashItems(slashCatalog, [{ name: 'office', description: 'Office' }], '', trSlash)
  check(slash[0].kind === 'mention' && slash[0].id === 'file', 'the file row opens the @ list', JSON.stringify(slash[0]))
  check(slash.map((item) => item.id).join(',') === 'file,goal,compact,model,export,extra,office', 'builtins keep the conversation order, then extras and skills', slash.map((item) => item.id).join(','))
  check(slash.find((item) => item.id === 'model').kind === 'model', 'the model row is a composer action', JSON.stringify(slash.find((item) => item.id === 'model')))
  check(slash.find((item) => item.id === 'office').section === 'skill', 'skills live in their own section', JSON.stringify(slash.find((item) => item.id === 'office')))
  check(slashItems(slashCatalog, [], '压缩', trSlash).length === 1, 'filtering matches the localized label too', String(slashItems(slashCatalog, [], '压缩', trSlash).length))
  check(slashItems([], [], '', trSlash).map((item) => item.id).join(',') === 'file,model', 'a command missing from the catalog is not offered', JSON.stringify(slashItems([], [], '', trSlash).map((item) => item.id)))

  // Arrow keys must drag the popup with them: a highlighted row that scrolled
  // out of the box leaves the user unable to see what Enter would pick.
  const suggestScroll = new Function(`${grabSource('ideFloatSuggestScroll', '74-float.js')}\nreturn ideFloatSuggestScroll`)()
  const popupBox = { top: 100, bottom: 340 }
  check(suggestScroll(popupBox, { top: 120, bottom: 154 }) === 0, 'a row inside the popup needs no scroll', String(suggestScroll(popupBox, { top: 120, bottom: 154 })))
  check(suggestScroll(popupBox, { top: 320, bottom: 354 }) === 14, 'a row past the bottom scrolls by exactly the overshoot', String(suggestScroll(popupBox, { top: 320, bottom: 354 })))
  check(suggestScroll(popupBox, { top: 60, bottom: 94 }) === -40, 'a row above the top scrolls back up', String(suggestScroll(popupBox, { top: 60, bottom: 94 })))
  check(suggestScroll(null, { top: 1, bottom: 2 }) === 0 && suggestScroll(popupBox, null) === 0, 'a missing node is not an error', String(suggestScroll(null, { top: 1, bottom: 2 })))

  // 卡片自己的上限：正好到界不算截断，多一行才截断并留下最新那批。这句话决定
  // 提示是「到会话开头了」还是「只保留最近 N 行」——混用就会「明明还有历史却说没有」。
  const transcriptWindow = new Function(`${grabSource('IDE_FLOAT_ROW_LIMIT_DEFAULT', '10-core.js')}\n${grabSource('ideFloatTranscriptWindow', '74-float.js')}\nreturn ideFloatTranscriptWindow`)()
  const atCap = Array.from({ length: 2000 }, (_, index) => ({ key: `r${index}` }))
  const exact = transcriptWindow(atCap)
  check(exact.capped === false && exact.rows.length === 2000, 'a transcript exactly at the default cap is not truncated', `${String(exact.rows.length)}:${String(exact.capped)}`)
  const over = transcriptWindow([...atCap, { key: 'extra' }])
  check(over.capped === true && over.rows.length === 2000 && over.rows[1999].key === 'extra', 'one row past the cap keeps the newest 2000 and reports the cut', `${String(over.rows.length)}:${over.rows[1999].key}`)
  const raised = transcriptWindow([...atCap, { key: 'extra' }], 3000)
  check(raised.capped === false && raised.rows.length === 2001, 'a raised limit keeps every row', `${String(raised.rows.length)}:${String(raised.capped)}`)

  // The progress line reads the current turn's Tool calls, not the whole log.
  const activityOf = new Function(`${grabSource('IDE_FLOAT_ACTIVITY', '74-float.js')}\n${grabSource('ideFloatCallDetail', '74-float.js')}\n${grabSource('ideFloatActivityOf', '74-float.js')}\nreturn ideFloatActivityOf`)()
  const turnLog = [
    { event: { type: 'tool/call', seq: 1, data: { name: 'read', arguments: JSON.stringify({ file_path: 'old/Old.java' }) } } },
    { event: { type: 'user/message', seq: 2, data: { source: { kind: 'user' }, content: [{ type: 'text', text: '做点事' }] } } },
    { event: { type: 'tool/call', seq: 3, data: { name: 'bash', arguments: JSON.stringify({ command: 'npm test' }) } } },
    { event: { type: 'tool/call', seq: 4, data: { name: 'grep', arguments: JSON.stringify({ pattern: 'floatRunning' }) } } },
  ]
  const activity = activityOf(turnLog)
  check(activity.names.join(',') === 'bash,grep', 'only this turn tool calls count', JSON.stringify(activity.names))
  // Newest call wins: here that is the grep, not the earlier bash.
  check(activity.detail === 'floatRunning', 'the newest call names its detail', JSON.stringify(activity.detail))
  const bashOnly = activityOf([{ event: { type: 'tool/call', seq: 1, data: { name: 'bash', arguments: JSON.stringify({ command: 'npm test' }) } } }])
  check(bashOnly.detail === 'npm test', 'a bash call shows its command', JSON.stringify(bashOnly.detail))
  // A bash call's own description is what the conversation shows ("Push to origin main").
  const described = activityOf([{ event: { type: 'tool/call', seq: 1, data: { name: 'bash', arguments: JSON.stringify({ command: 'git push origin main', description: 'Push to origin main' }) } } }])
  check(described.detail === 'Push to origin main', 'the tool description wins over the raw command', JSON.stringify(described.detail))
  check(described.current === 'bash', 'the current step names its tool', JSON.stringify(described.current))
  const progressKey = new Function(`${grabSource('IDE_FLOAT_ACTIVITY', '74-float.js')}\n${grabSource('ideFloatProgressKey', '74-float.js')}\nreturn ideFloatProgressKey`)()
  check(progressKey('bash') === 'floatProgressCommand', 'bash reads as a running command', progressKey('bash'))
  check(progressKey('unknown_tool') === 'floatProgressTool', 'an unknown tool falls back', progressKey('unknown_tool'))
  check(activityOf([]).names.length === 0 && activityOf([]).detail === '', 'no calls means no progress detail', 'empty')
  const elapsedOf = new Function(`${grabSource('ideFloatElapsed', '74-float.js')}\nreturn ideFloatElapsed`)()
  const fakeTr = (key) => ({ floatElapsedMin: '用时 {m} 分 {s} 秒', floatElapsedSec: '用时 {s} 秒' })[key] ?? key
  check(elapsedOf(146000, fakeTr) === '用时 2 分 26 秒', 'minutes and seconds read like the footer', elapsedOf(146000, fakeTr))
  check(elapsedOf(26000, fakeTr) === '用时 26 秒', 'under a minute drops the minute part', elapsedOf(26000, fakeTr))

  // `/` and `@` in the float composer parse the same way the conversation does.
  const triggerOf = new Function(`${grabSource('ideFloatTrigger', '74-float.js')}\nreturn ideFloatTrigger`)()
  const mentionOf = new Function(`${grabSource('ideFloatMentionQuery', '74-float.js')}\nreturn ideFloatMentionQuery`)()
  const entryOf = new Function(`${grabSource('ideFloatEntryOf', '74-float.js')}\nreturn ideFloatEntryOf`)()

  check(triggerOf('/goal', 5)?.sign === '/' && triggerOf('/goal', 5)?.body === 'goal',
    'a slash token reaches the menu', JSON.stringify(triggerOf('/goal', 5)))
  check(triggerOf('hi @src', 7)?.sign === '@' && triggerOf('hi @src', 7)?.body === 'src',
    'a mention token after text still opens the menu', JSON.stringify(triggerOf('hi @src', 7)))
  check(triggerOf('/goal done', 10) === null, 'a space closes the token', String(triggerOf('/goal done', 10)))
  check(triggerOf('no trigger', 10) === null, 'plain text opens nothing', String(triggerOf('no trigger', 10)))
  check(mentionOf('a/b/c')?.dir === 'a/b' && mentionOf('a/b/c')?.query === 'c',
    'a mention splits into directory and prefix', JSON.stringify(mentionOf('a/b/c')))
  check(mentionOf('src')?.dir === '' && mentionOf('src')?.query === 'src', 'a bare mention lists the root', JSON.stringify(mentionOf('src')))
  check(entryOf({ name: 'src', type: 'directory' }, '')?.path === 'src' && entryOf({ name: 'src', type: 'directory' }, '')?.isDir === true,
    'a directory entry keeps its path', JSON.stringify(entryOf({ name: 'src', type: 'directory' }, '')))
  check(entryOf({ name: 'Server.java', type: 'file' }, 'src/main')?.path === 'src/main/Server.java',
    'a nested entry joins the listed directory', JSON.stringify(entryOf({ name: 'Server.java', type: 'file' }, 'src/main')))
  check(entryOf(null, '') === null, 'a malformed entry is dropped', 'null')

  // The terminal face folds ANSI chunks into plain text for the card.
  const termOf = new Function(`${grabSource('IDE_FLOAT_TERM_LINES', '74-float.js')}\n${grabSource('ideTerminalFold', '74-float.js')}\nreturn ideTerminalFold`)()
  check(termOf('', '\u001b[31mred\u001b[0m') === 'red', 'terminal colours are stripped', JSON.stringify(termOf('', '\u001b[31mred\u001b[0m')))
  check(termOf('', 'a\rb') === 'b', 'a carriage return rewrites the current line', JSON.stringify(termOf('', 'a\rb')))
  check(termOf('', 'ab\bc') === 'ac', 'a backspace erases one character', JSON.stringify(termOf('', 'ab\bc')))
  check(termOf('old', '\u001b[2Jnew') === 'new', 'clear-screen starts over', JSON.stringify(termOf('old', '\u001b[2Jnew')))
  check(termOf('', 'a\nb') === 'a\nb', 'newlines keep both rows', JSON.stringify(termOf('', 'a\nb')))
  const long = Array.from({ length: 700 }, (_, index) => `l${index}`).join('\n')
  check(termOf('', long).split('\n').length === 600, 'the plain-text screen keeps a bounded last 600 lines', String(termOf('', long).split('\n').length))

  // The session switcher lists conversations, newest first, without subagents
  // and without DSH's blank New Session slots (the sidebar hides those too).
  const sessionsOf = new Function(`${grabSource('ideFloatSessions', '74-float.js')}\nreturn ideFloatSessions`)()
  const listing = sessionsOf({
    ids: ['a', 'b', 'c', 'd', 'e'],
    byId: {
      a: { title: '旧会话', updatedAt: 10, running: false, cwd: '/w' },
      b: { title: '最新会话', updatedAt: 30, running: true, cwd: '/w' },
      c: { origin: 'subagent', title: '子代理', updatedAt: 50 },
      d: { title: '只有标题', updatedAt: 20 },
      e: { blank: true, displayTitle: 'dsh-ide-window', updatedAt: 60, cwd: '/w' },
    },
  })
  check(listing.length === 3, 'subagent and blank sessions stay out of the switcher', JSON.stringify(listing.map((row) => row.title)))
  check(listing[0]?.title === '最新会话' && listing[0]?.running === true, 'the newest conversation comes first', JSON.stringify(listing[0]))
  check(listing[1]?.title === '只有标题', 'a bare title is still a switchable row', JSON.stringify(listing[1]))
  check(listing[2]?.title === '旧会话', 'the durable title is used, not the directory fallback', JSON.stringify(listing[2]))
  check(sessionsOf({}).length === 0, 'an empty session list renders no rows')
  // `displayTitle` falls back to the project directory; an untitled Session must
  // not look like a second copy of its workspace (the menu says 「未命名」).
  const untitled = sessionsOf({
    ids: ['u'],
    byId: { u: { displayTitle: 'dsh-ide-window', updatedAt: 5, cwd: '/w/dsh-ide-window' } },
  })
  check(untitled.length === 1 && untitled[0].title === '',
    'an untitled session keeps an empty title for the localized label', JSON.stringify(untitled))
  // Archived conversations are still rows in the list, but not in the switcher.
  const withArchived = sessionsOf({
    ids: ['a', 'b', 'c'],
    byId: {
      a: { title: '活的', updatedAt: 30, cwd: '/w' },
      b: { title: '已归档', updatedAt: 20, cwd: '/w' },
      c: { title: '也归档', updatedAt: 10, cwd: '/w' },
    },
  }, new Set(['b', 'c']))
  check(withArchived.length === 1 && withArchived[0].title === '活的',
    'archived sessions stay out of the switcher', JSON.stringify(withArchived.map((row) => row.title)))

  // A prompt with an image carries it into the card.
  const pictureTranscript = new Function(`${floatTranscriptSource()}\nreturn ideFloatTranscript`)()
  const pictureLog = [
    { event: { type: 'user/message', seq: 1, data: { source: { kind: 'user' }, content: [
      { type: 'image', attachment: { attachmentId: 'att-1', mediaType: 'image/png', bytes: 9, width: 2, height: 2 } },
      { type: 'text', text: '看这张图' },
    ] } } },
    { event: { type: 'user/message', seq: 2, data: { source: { kind: 'user' }, content: [
      { type: 'image', attachment: { attachmentId: 'att-2', mediaType: 'image/jpeg' } },
    ] } } },
    { event: { type: 'assistant/message', seq: 3, data: { message: { content: [{ type: 'text', text: '收到' }] } } } },
  ]
  const pictureRows = pictureTranscript(pictureLog)
  check(pictureRows.length === 3, 'a picture prompt is still a row', String(pictureRows.length))
  check(pictureRows[0].images.length === 1 && pictureRows[0].images[0].attachmentId === 'att-1',
    'an image part keeps its attachment reference', JSON.stringify(pictureRows[0].images))
  check(pictureRows[0].text === '看这张图', 'the text beside an image is kept', pictureRows[0].text)
  check(pictureRows[1].text === '' && pictureRows[1].images.length === 1,
    'an image-only prompt has no text but keeps its picture', JSON.stringify(pictureRows[1]))
  check(pictureRows[2].images.length === 0, 'assistant rows carry no pictures')

  // Files the card hands to the workspace opener.
  const bundle = readFileSync(new URL('../client.js', import.meta.url), 'utf8')
  check(bundle.includes('openInWorkspace: (path) =>'),
    'the floating card opens files through the workspace opener')
  check(bundle.includes('iw-float-changes') === false,
    'the removed changed-files card leaves no styles behind')

  // Markdown files are recognised by extension, whatever the caller's case.
  const isMd = new Function(`${grabSource('ideIsMarkdownPath', '30-code.js')}\nreturn ideIsMarkdownPath`)()
  check(isMd('docs/AGENTS.md') && isMd('README.MD') && isMd('a/b.markdown'), 'markdown paths are detected')
  check(isMd('x.mdx') === true, 'mdx counts as markdown too')
  check(isMd('a/Main.java') === false && isMd('') === false && isMd(undefined) === false, 'other paths are not markdown')

  // Markdown: every construct the card claims to render.
  const markdownOf = new Function(`${grabSource('ideFloatSafeUrl', '74-float.js')}\n${grabSource('ideFloatTableCells', '74-float.js')}\n${grabSource('ideFloatTableAlign', '74-float.js')}\n${grabSource('ideFloatMarkdownBlocks', '74-float.js')}\nreturn ideFloatMarkdownBlocks`)()
  const tableSource = ['| 项 | 内容 | 右对齐 |', '| --- | :---: | ---: |', '| 分支 | `feature/v1.1-bill` | 3 |', '| 提交 | 6212b6e5 **feat** | 4 |'].join('\n')
  const tableBlock = markdownOf(tableSource)[0]
  check(tableBlock.type === 'table', 'a pipe table becomes a table', tableBlock.type)
  check(tableBlock.align.join(',') === ',center,right', 'alignment markers are kept', tableBlock.align.join(','))
  check(tableBlock.head.join('|') === '项|内容|右对齐', 'the header row is split', tableBlock.head.join('|'))
  check(tableBlock.rows.length === 2 && tableBlock.rows[1][2] === '4', 'body rows are split', JSON.stringify(tableBlock.rows))
  const escaped = markdownOf('| a | b |\n| --- | --- |\n| x \\| y | z |')[0]
  check(escaped.rows[0][0] === 'x \\| y', 'an escaped pipe stays in its cell', JSON.stringify(escaped.rows[0]))
  const taskBlock = markdownOf('- [ ] 未完成\n- [x] 已完成').at(0)
  check(taskBlock.items[0].task === false && taskBlock.items[1].task === true, 'task list markers are read', JSON.stringify(taskBlock.items))
  const nested = markdownOf('- 一级\n  - 二级\n    - 三级').at(0)
  check(nested.items.map((item) => item.depth).join(',') === '0,1,2', 'nested items keep their depth', JSON.stringify(nested.items.map((item) => item.depth)))
  const ordered = markdownOf('1. 甲\n2. 乙').at(0)
  check(ordered.type === 'ol' && ordered.items.length === 2, 'ordered lists stay ordered', ordered.type)
  const setext = markdownOf('标题\n===').at(0)
  check(setext.type === 'heading' && setext.level === 1, 'a setext underline makes a heading', JSON.stringify(setext))
  const quoteBlock = markdownOf('> 引用\n> 第二行').at(0)
  check(quoteBlock.type === 'quote' && quoteBlock.text === '引用\n第二行', 'a quote keeps its lines', JSON.stringify(quoteBlock))
  const hardBreak = markdownOf('第一行  \n第二行').at(0)
  check(hardBreak.text === '第一行\n第二行', 'two trailing spaces keep a line break', JSON.stringify(hardBreak.text))
  const softBreak = markdownOf('第一行\n第二行').at(0)
  check(softBreak.text === '第一行 第二行', 'a soft break becomes a space', JSON.stringify(softBreak.text))
  const fence = markdownOf('```java\nint a = 1;\n```').at(0)
  check(fence.type === 'code' && fence.lang === 'java' && fence.text === 'int a = 1;', 'a fence keeps its language', JSON.stringify(fence))
  const heading6 = markdownOf('###### 小标题').at(0)
  check(heading6.level === 6, 'a level 6 heading is recognised', JSON.stringify(heading6))
  check(markdownOf('---').at(0).type === 'hr', 'a rule is a rule')
  const paragraphInTable = markdownOf('| **a** | b |\n| --- | --- |')[0]
  check(paragraphInTable.head[0] === '**a**', 'inline markers inside a cell survive parsing', paragraphInTable.head[0])

  // A local image has to go through DSH's own file route: a bare `/tmp/x.jpg` in
  // `<img src>` resolves against the page origin and renders as a broken icon with
  // the alt text (the card showed 「⧉ 选择数据库（深色）」 instead of the screenshot).
  {
    const savedDocument = globalThis.document
    globalThis.document = { baseURI: 'http://127.0.0.1:57999/' }
    try {
      const fileUrlOf = new Function(`${grabSource('ideFloatFileUrl', '74-float.js')}\nreturn ideFloatFileUrl`)()
      const inlineOf = new Function('h', 'useState', `${grabSource('ideFloatSafeUrl', '74-float.js')}\n${grabSource('ideFloatFileUrl', '74-float.js')}\n${grabSource('IdeFloatImage', '74-float.js')}\n${grabSource('ideFloatInline', '74-float.js')}\nreturn ideFloatInline`)(
        (type, props, ...children) => ({ type, props, children }),
        (initial) => [initial, () => {}],
      )
      // 图片现在是组件（加载失败要换成一行说明），组件名通过 props 判断。
      const localImage = inlineOf('![选择数据库（深色）](/tmp/dw-schema-picker.jpg)', 'b', (key) => key)[0]
      check(localImage?.type?.name === 'IdeFloatImage'
        && localImage.props.src === 'http://127.0.0.1:57999/api/file?path=%2Ftmp%2Fdw-schema-picker.jpg'
        && localImage.props.path === '/tmp/dw-schema-picker.jpg',
        'a local image is served by the DSH file route', String(localImage?.props?.src))
      const remoteImage = inlineOf('![x](https://cdn.example.com/a.png)', 'b', (key) => key)[0]
      check(remoteImage?.props?.src === 'https://cdn.example.com/a.png', 'a remote image is untouched', String(remoteImage?.props?.src))
      check(fileUrlOf('./shot.jpg') === '' && fileUrlOf('https://a/b.png') === '', 'only absolute paths take the file route')
      check(fileUrlOf('C:\\shots\\a.png').includes('api/file?path=C%3A%5Cshots%5Ca.png'),
        'a Windows path is encoded the same way', fileUrlOf('C:\\shots\\a.png'))
      const localLink = inlineOf('[截图](/tmp/dw-schema-picker.jpg)', 'b', (key) => key)[0]
      check(localLink?.type === 'a' && localLink.props.href.includes('api/file?path=%2Ftmp%2F'),
        'a local link opens the same route', String(localLink?.props?.href))
      const boldCode = inlineOf('**报 `invalid-revision`**', 'c', (key) => key)[0]
      const nestedCode = Array.isArray(boldCode?.children?.[0]) ? boldCode.children[0].find((node) => node?.type === 'code') : undefined
      check(boldCode?.type === 'strong' && nestedCode?.children?.[0] === 'invalid-revision',
        'inline code inside bold is rendered as code')
    } finally {
      globalThis.document = savedDocument
    }
  }

  // 悬浮卡的消息渲染函数拿不到 IdeFloatingAsk 的 props：`openInWorkspace` 必须
  // 从 io 里传进来。直接引用会抛 ReferenceError，而那一行在**渲染时**执行，
  // 于是每条消息都被兜底的 catch 换成纯文本（markdown 全变原样，用户实测）。
  {
    const floatSource = readFileSync(new URL('../src/client/74-float.js', import.meta.url), 'utf8')
    check(/const \{[^}]*openInWorkspace[^}]*\} = io/.test(floatSource),
      'ideFloatRow takes openInWorkspace from io instead of referencing the prop directly')
    check(/ideFloatRow\(row, tr, \{[^}]*openInWorkspace/.test(floatSource),
      'the row renderer passes openInWorkspace down to ideFloatRow')
  }

  // DSH 自己产出的引用是 `[名字](</带空格的绝对路径>)`：目标被尖括号包住。
  // 不认这种写法时，整条链接会退化成一段原始 markdown 文本（用户实测）。
  {
    const savedDocument = globalThis.document
    globalThis.document = { baseURI: 'http://127.0.0.1:57999/' }
    try {
      const lib = new Function('h', 'useState', [
        grabSource('ideFloatSafeUrl', '74-float.js'),
        grabSource('ideFloatFileUrl', '74-float.js'),
        grabSource('ideFloatLinkTarget', '74-float.js'),
        grabSource('IDE_FLOAT_BINARY_EXT', '74-float.js'),
        grabSource('ideFloatOpensInWorkspace', '74-float.js'),
        grabSource('ideFloatLinkClick', '74-float.js'),
        grabSource('IdeFloatImage', '74-float.js'),
        grabSource('ideFloatInline', '74-float.js'),
        'return { inlineOf: ideFloatInline, workspaceOf: ideFloatOpensInWorkspace }',
      ].join('\n'))(
        (type, props, ...children) => ({ type, props, children }),
        (initial) => [initial, () => {}],
      )
      // 真实的写法带尖括号且路径里有空格（DSH 安装目录就叫 DeepSeek Harness.app）。
      const angle = lib.inlineOf('[参考文档](</Applications/DeepSeek Harness.app/README.md>)', 'b', (key) => key)[0]
      check(angle?.type === 'a' && angle.props.href.includes('api/file?path=%2FApplications%2FDeepSeek%20Harness.app%2FREADME.md'),
        'a link target in angle brackets with spaces still renders as a link', String(angle?.props?.href))
      check(lib.workspaceOf('/ws/src/main/A.java') === true, 'a source file opens in the workspace')
      check(lib.workspaceOf('/ws/notes.md') === true, 'a markdown file opens in the workspace')
      check(lib.workspaceOf('/ws/Makefile') === true, 'a file without extension counts as text')
      check(lib.workspaceOf('/tmp/shot.png') === false, 'an image goes to the browser')
      check(lib.workspaceOf('/tmp/pack.zip') === false, 'an archive goes to the browser')
      check(lib.workspaceOf('https://x/a.java') === false && lib.workspaceOf('mailto:a@b.c') === false,
        'a url never goes through the workspace')
      check(lib.workspaceOf('src/A.java') === false, 'a relative target stays on the file route')
    } finally {
      globalThis.document = savedDocument
    }
  }

  const approvalOutcomeOf = new Function(`${grabSource('ideFloatApprovalOutcome', '74-float.js')}\nreturn ideFloatApprovalOutcome`)()
  const approvalTr = (key) => key
  check(approvalOutcomeOf('allowed-once', approvalTr) === 'floatApprovalAllowed', 'an allowed approval says so')
  check(approvalOutcomeOf('rejected', approvalTr) === 'floatApprovalRejected', 'a rejection says so')
  check(approvalOutcomeOf('cancelled', approvalTr) === 'floatApprovalCancelled', 'a cancelled request says so')
  check(approvalOutcomeOf('brand-new', approvalTr).includes('brand-new'), 'an unknown outcome is shown verbatim', approvalOutcomeOf('brand-new', approvalTr))
  const pendingCountOf = new Function(`${grabSource('ideFloatPendingApprovals', '74-float.js')}\nreturn ideFloatPendingApprovals`)()
  check(pendingCountOf([
    { role: 'approval', pending: true },
    { role: 'approval', pending: false },
    { role: 'assistant' },
  ]) === 1, 'the collapsed ball only counts approvals that are still waiting')
  check(pendingCountOf(undefined) === 0 && pendingCountOf([]) === 0, 'no rows means nothing waiting')
  check(bundle.includes('iw-float-ball-dot') && bundle.includes('floatApprovalBallHint'),
    'the collapsed ball carries the waiting-approval dot and its tooltip')

  // 表头：标题最多 20 个字、按工作区取色；滚到顶往回补历史。
  {
    const titleOf = new Function(`${grabSource('IDE_FLOAT_TITLE_CHARS', '74-float.js')}\n${grabSource('ideFloatTitleText', '74-float.js')}\nreturn ideFloatTitleText`)()
    check(titleOf('短标题') === '短标题', 'a short title is shown whole')
    check(titleOf('一'.repeat(20)) === '一'.repeat(20), '20 characters still fit')
    check(titleOf('一'.repeat(21)) === `${'一'.repeat(20)}…`, 'the 21st character becomes an ellipsis', titleOf('一'.repeat(21)))
    check(titleOf('  ') === '' && titleOf(undefined) === '', 'a blank title stays blank')
    const hueOf = new Function(`${grabSource('ideFloatWorkspaceHue', '74-float.js')}\nreturn ideFloatWorkspaceHue`)()
    const hueA = hueOf('/ws/alpha')
    check(hueA === hueOf('/ws/alpha'), 'one workspace keeps one hue', String(hueA))
    check(hueA !== hueOf('/ws/beta'), 'two workspaces differ', `${hueA} vs ${hueOf('/ws/beta')}`)
    check(hueA >= 0 && hueA < 360, 'a hue stays in range', String(hueA))
    check(hueOf('') === 214, 'no workspace falls back to a neutral hue', String(hueOf('')))
    // 同一个工作区的不同写法必须同色：菜单行的 key 去掉了尾斜杠，会话的 cwd
    // 可能还带着；Windows 上还有反斜杠。
    check(hueOf('/ws/alpha/') === hueA, 'a trailing slash keeps the same hue', String(hueOf('/ws/alpha/')))
    check(hueOf('C:\\ws\\alpha') === hueOf('C:/ws/alpha'), 'backslashes and slashes agree', String(hueOf('C:\\ws\\alpha')))

    // 标题色相属于「卡片里这个会话的工作区」：面板换工作区不该给没换会话的
    // 卡片换颜色（用户实测反馈：每次切工作区，悬浮框会话没变、颜色却变了）。
    const titleHueOf = new Function(`${grabSource('ideFloatWorkspaceHue', '74-float.js')}\n${grabSource('ideFloatTitleHue', '74-float.js')}\nreturn ideFloatTitleHue`)()
    const cardGroups = [
      { cwd: '/ws/alpha', hue: hueA, ungrouped: false, sessions: [{ sessionId: 's1' }, { sessionId: 's2' }] },
      { cwd: '/ws/beta', hue: hueOf('/ws/beta'), ungrouped: false, sessions: [{ sessionId: 's3' }] },
      { cwd: '', hue: null, ungrouped: true, sessions: [{ sessionId: 's4' }] },
    ]
    check(titleHueOf(cardGroups, { sessionId: 's1', cwd: '/ws/alpha' }, '/ws/beta') === hueA,
      '标题跟卡片里的会话的工作区走，不跟面板走', String(titleHueOf(cardGroups, { sessionId: 's1', cwd: '/ws/alpha' }, '/ws/beta')))
    check(titleHueOf(cardGroups, { sessionId: 's3', cwd: '/ws/beta' }, '/ws/alpha') === hueOf('/ws/beta'),
      '换到别的工作区的会话，颜色才跟着换', String(titleHueOf(cardGroups, { sessionId: 's3', cwd: '/ws/beta' }, '/ws/alpha')))
    check(titleHueOf(cardGroups, { sessionId: 's4', cwd: '/ws/alpha' }, '/ws/beta') === hueA,
      '未分组的会话按自己的目录取色，不退回面板', String(titleHueOf(cardGroups, { sessionId: 's4', cwd: '/ws/alpha' }, '/ws/beta')))
    check(titleHueOf(cardGroups, undefined, '/ws/beta') === hueOf('/ws/beta'),
      '会话行还没加载时退回面板根目录', String(titleHueOf(cardGroups, undefined, '/ws/beta')))
    check(titleHueOf(cardGroups, undefined, '/ws/beta', '/ws/alpha') === hueA,
      '会话行不在当前列表里时按工作区账本取色（切工作区不变色）', String(titleHueOf(cardGroups, undefined, '/ws/beta', '/ws/alpha')))

    // 会话行会从列表里消失（切到别的工作区后列表只列当前工作区的会话），工作区
    // 账本是这时候唯一还知道「这个会话属于谁」的地方。
    const sessionWsOf = new Function(`${grabSource('ideFloatSessionWorkspace', '74-float.js')}\nreturn ideFloatSessionWorkspace`)()
    const ledger = [
      { path: '/ws/alpha', title: 'A', sessionIds: ['s1', 's2'] },
      { path: '/ws/beta', title: 'B', sessionIds: ['s3'] },
      null,
      { path: '', sessionIds: ['s5'] },
    ]
    check(sessionWsOf(ledger, 's3') === '/ws/beta', '工作区账本能给出会话所属目录', String(sessionWsOf(ledger, 's3')))
    check(sessionWsOf(ledger, 's9') === '', '账本里没有的会话返回空串', String(sessionWsOf(ledger, 's9')))
    check(sessionWsOf(ledger, '') === '' && sessionWsOf(undefined, 's1') === '', '空会话 / 没有账本都不炸')
    check(sessionWsOf(ledger, 's5') === '', '账本里的空路径当作没有', String(sessionWsOf(ledger, 's5')))
    check(bundle.includes('session.loadOlder()') && bundle.includes('floatLoadingOlder'),
      'the card asks the session for one older page and says so while loading')
    // 「已经到会话开头」只有在窗口没有更早的页、且卡片上限也没截掉东西时才成立。
    const stepOf = new Function(`${grabSource('ideFloatOlderStep', '74-float.js')}\nreturn ideFloatOlderStep`)()
    check(stepOf({ hasMore: true, total: 900, limit: 200, history: false }) === 'load', 'more pages → load one')
    check(stepOf({ hasMore: false, total: 900, limit: 200, history: true }) === 'raise',
      'the row cap still hides older rows → raise it instead of claiming the start')
    check(stepOf({ hasMore: false, total: 120, limit: 200, history: false }) === 'expand',
      'the window is complete but the board shows one turn → expand the loaded history')
    check(stepOf({ hasMore: false, total: 120, limit: 200, history: true }) === 'start', 'only then is it the start')
    check(stepOf({ hasMore: false, total: 5000, limit: 5000, history: true }) === 'start', 'a complete window is the start')
    check(stepOf({ hasMore: true, loadable: false, total: 10, limit: 200 }) === 'none', 'a session without paging does nothing')
    // 00-css.js 整体是模板字符串：正文里出现反引号会把字面量断开，构建产物直接语法错误。
    const cssFileText = readFileSync(new URL('../src/client/00-css.js', import.meta.url), 'utf8')
    const cssBody = cssFileText.slice(cssFileText.indexOf('const IDE_CSS = `') + 'const IDE_CSS = `'.length, cssFileText.lastIndexOf('`'))
    check(!cssBody.includes('`'), '00-css.js 的样式正文里没有反引号')

    check(bundle.includes('menuFind') && bundle.includes('setFindRequest'),
      '代码右键菜单里有「在文件中查找」')
    check(bundle.includes("addEventListener('keydown', onKey, true)"),
      '查找条开着时用捕获阶段的 Esc 关掉（焦点在按钮上也生效）')
    check(bundle.includes('floatStartReached') && !bundle.includes('floatRowsTrimmed'),
      '走到尽头只给一句话，并把人引到会话框')

    // 分词：关键字按语言分开取，参数名不该被当成关键字。
    const coreText = readFileSync(new URL('../src/client/10-core.js', import.meta.url), 'utf8')
    const setsBlock = coreText.slice(
      coreText.indexOf('function ideKeywordSet'),
      coreText.indexOf('/** Call one `workspaceFiles` method'),
    )
    check(setsBlock.includes('IDE_KEYWORDS_JAVA') && setsBlock.includes('function ideKeywordsOf'),
      'per-language keyword tables exist')
    const tracked = new Function(`${setsBlock}
      return { ideTokenize, ideTokenizeTracked }`)()
    const tokenize = tracked.ideTokenize
    const runsOf = (line, lang) => tokenize(line, lang)
      .filter((run) => run.text.trim() !== '')
      .map((run) => `${run.text}:${run.cls}`)
    const signature = 'BillTypeEnum type, Long objectId, String periodCode, String currency'
    const java = runsOf(signature, 'java')
    check(!java.includes('type:iw-kw') && java.includes('type:iw-param'),
      'Java 里 type 只是形参（形参色），不再染成关键字')
    check(java.includes('objectId:iw-param'), 'Java 形参统一走形参色')
    check(runsOf('SupplierEntity object = repo.get();', 'java').includes('object:'),
      'Java 里叫 object 的变量不被当成关键字')
    check(runsOf('ReconPeriodRangeDto range = validator.resolve();', 'java').includes('range:'),
      'Java 里叫 range 的变量不被当成关键字')
    check(runsOf('type Foo = string;', 'ts').includes('type:iw-kw'), 'TypeScript 里 type 是关键字')
    check(runsOf('map range select', 'go').every((run) => run.endsWith(':iw-kw')), 'Go 的关键字来自 Go 那张表')
    check(runsOf('def foo(self):', 'py').includes('def:iw-kw'), 'Python 的关键字来自 Python 那张表')
    check(runsOf('val x = 1', 'kotlin').includes('val:iw-kw'), 'Kotlin 有关键字 val')
    check(runsOf('List<String> names = new ArrayList<>();', 'java').includes('List:iw-type'), '首字母大写仍是类型色')
    check(runsOf('.map(OrderEntity::getCurrency)', 'java').includes('getCurrency:iw-fn'),
      '方法引用 A::b 里的 b 上方法色')
    check(runsOf('private void doGenerate(', 'java').includes('doGenerate:iw-fn'), '名字后面跟 ( 仍是方法色')
    check(runsOf('type', 'conf').every((run) => !run.endsWith(':iw-kw')), '没关键字的语言不瞎染色')
    // 形参单独一色；调用实参保持无色。
    check(runsOf('public void run(String billType, Long objectId) {', 'java').includes('billType:iw-param'),
      '方法签名里的形参有自己的颜色')
    check(runsOf('  String currency, String generateMode) {', 'java').includes('currency:iw-param'),
      '签名换行后的形参同样上色')
    check(runsOf('assertNoDuplicateBill(type, objectId, periodCode);', 'java')
      .filter((run) => run.includes(':iw-param')).length === 0, '调用实参不会被当成形参')
    check(runsOf('String lockKey = prefix + type.getCode();', 'java').every((run) => !run.endsWith(':iw-param')),
      '本地变量声明不是形参')
    // 括号按嵌套层级分色，闭合括号和开括号同层。
    const level = (line, depth) => tracked.ideTokenizeTracked(line, 'java', depth)
    const braces = level('  if (ready) {', 1)
    check(braces.runs.some((run) => run.text === '(' && run.cls === 'iw-pa level-1'),
      '圆括号按层级取色')
    check(braces.runs.some((run) => run.text === '{' && run.cls === 'iw-br level-1'),
      '花括号按层级取色')
    check(braces.depth === 2, '一行结束时把层级带到下一行')
    const closing = level('}', 2)
    check(closing.runs.some((run) => run.text === '}' && run.cls === 'iw-br level-1'),
      '闭合括号和它的开括号同一层')
    check(closing.depth === 1, '闭合括号把层级还回去')
    check(level('  x = list[0];', 12).runs.some((run) => run.text === '[' && run.cls.includes('level-2')),
      '方括号也参与层级（10 档一轮回，12 → 2）')
    // 括号层级色：每套主题定义 10 个 --iw-br-N，必须两两不同，否则相邻层级撞色。
    const themeDir = new URL('../themes/', import.meta.url)
    const themeFiles = readdirSync(themeDir).filter((name) => name.endsWith('.css'))
    check(themeFiles.length >= 10, '每套主题都在', String(themeFiles.length))
    const collisions = []
    for (const name of themeFiles) {
      const css = readFileSync(new URL(name, themeDir), 'utf8')
      const palette = Array.from({ length: 10 }, (_, index) => {
        const color = new RegExp(`--iw-br-${index}:\\s*([^;]+);`).exec(css)?.[1] ?? ''
        return color.trim().toLowerCase()
      })
      if (palette.some((color) => color === '')) collisions.push(`${name}:missing`)
      else if (new Set(palette).size !== 10) collisions.push(`${name}:${palette.join('/')}`)
    }
    check(collisions.length === 0, '括号 10 档颜色在每套主题里都互不相同', collisions.join(' '))
    const cssSource = readFileSync(new URL('../src/client/00-css.js', import.meta.url), 'utf8')
    const bound = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].filter((index) => !cssSource.includes(
      `.iw-br.level-${index}, .iw-pa.level-${index} { color: var(--iw-br-${index}`,
    ))
    check(bound.length === 0, '每个 level-N 都绑定 --iw-br-N', JSON.stringify(bound))
    // 形参作用域：同一个形参在签名与正文里同色，别的方法里的同名标识符不受影响。
    const markScopes = new Function(`${setsBlock}
      ${grabSource('ideMarkParamScopes', '10-core.js')}
      return { ideTokenizeTracked, ideMarkParamScopes }`)()
    const scopeLines = [
      'public List<X> generate(String billType, Long objectId,',
      '    String currency) {',
      '    log.info("x", billType, objectId, currency);',
      '    BillTypeEnum type = BillTypeEnum.getEnum(billType);',
      '}',
      'private void third() {',
      '    use(billType);',
      '}',
    ]
    let scopeDepth = 0
    const scopeRuns = scopeLines.map((line) => {
      const tracked = markScopes.ideTokenizeTracked(line, 'java', scopeDepth)
      scopeDepth = tracked.depth
      return tracked.runs
    })
    const scopeMarked = markScopes.ideMarkParamScopes(scopeLines, scopeRuns)
    // Material 语义：常量 = 数字色、静态成员斜体
    const staticApi = new Function(`${setsBlock}
      ${grabSource('ideMarkParamScopes', '10-core.js')}
      ${grabSource('ideMarkStatics', '10-core.js')}
      return { ideTokenizeTracked, ideMarkParamScopes, ideMarkStatics }`)()
    const staticLines = [
      'public class Foo {',
      '    private static final String LOCK_KEY = "x";',
      '    public static void run(String a) {',
      '        StringUtils.isBlank(a);',
      '        service.run(a);',
      '    }',
      '}',
    ]
    let staticDepth = 0
    const staticRuns = staticLines.map((line) => {
      const tracked = staticApi.ideTokenizeTracked(line, 'java', staticDepth)
      staticDepth = tracked.depth
      return tracked.runs
    })
    const staticMarked = staticApi.ideMarkStatics(staticLines, staticApi.ideMarkParamScopes(staticLines, staticRuns))
    const clsAt = (row, text) => (staticMarked[row] ?? []).filter((run) => run.text === text).map((run) => run.cls)
    check(clsAt(1, 'LOCK_KEY').some((cls) => cls.includes('iw-const') && cls.includes('iw-static')),
      'static final 常量标成 iw-const + iw-static')
    check(clsAt(2, 'run').some((cls) => cls.includes('iw-static')), 'static 方法声明标成 iw-static')
    check(clsAt(3, 'isBlank').some((cls) => cls.includes('iw-static')), 'Upper.member 访问标成 iw-static')
    check(!clsAt(4, 'run').some((cls) => cls.includes('iw-static')), '小写接收者（实例调用）不加斜体')

    const paramsAt = (row) => scopeMarked[row].filter((run) => run.cls === 'iw-param').map((run) => run.text)
    check(paramsAt(0).includes('billType') && paramsAt(2).includes('billType') && paramsAt(3).includes('billType'),
      '形参在正文里保持同一种颜色（签名跨行也对）')
    check(paramsAt(2).includes('currency'), '换行后的形参也进同一个作用域')
    check(paramsAt(6).length === 0, '别的方法里同名标识符不会被当成形参')
    // hooks 顺序：代码视图在「空文件/加载中」时提前 return，之后的 hook 会让
    // 加载态与就绪态的 hook 数量不一致（React #310，整个面板崩掉）。
    const codeSource = readFileSync(new URL('../src/client/30-code.js', import.meta.url), 'utf8')
    const earlyReturn = codeSource.indexOf("if (lines.length === 0 && tab.text === '')")
    const runsHook = codeSource.indexOf('const runsByLine = useMemo(')
    check(earlyReturn > 0 && runsHook > 0 && runsHook < earlyReturn,
      '代码视图的每一处 useMemo 都在提前 return 之前（否则 #310 崩面板）')
    const afterReturn = codeSource.slice(earlyReturn, codeSource.indexOf('const findCommand', earlyReturn))
    check(!/\buse(Memo|State|Effect|LayoutEffect|Ref|Callback)\(/.test(afterReturn),
      '提前 return 之后不再出现任何 hook')

    // 文件内查找：纯文本 / 正则 / 大小写 / 整词 / 非法正则 / 命中切段。
    const findFns = new Function(`${setsBlock}
      ${grabSource('ideFindMatcher', '10-core.js')}
      ${grabSource('ideFindScan', '10-core.js')}
      ${grabSource('ideFindSegments', '10-core.js')}
      return { ideFindMatcher, ideFindScan, ideFindSegments }`)()
    const sample = ['String lockKey = a.b();', 'if (x.y()) {', 'x = 1.0 + 2.5']
    const plain = findFns.ideFindScan(sample, { query: '.' })
    check(plain.total === 4, '不开正则时点号按纯文本匹配', String(plain.total))
    const digits = findFns.ideFindScan(sample, { query: '\\d+', regex: true })
    check(digits.total === 4, '正则 \\d+ 找到四段数字', String(digits.total))
    check(findFns.ideFindScan(sample, { query: '(', regex: true }).invalid === true, '正则写错时标记为无效')
    check(findFns.ideFindScan(['type typed type'], { query: 'type', whole: true }).total === 2, '整词匹配只算两个 type')
    check(findFns.ideFindScan(['Type type'], { query: 'type', caseSensitive: true }).total === 1, '区分大小写')
    check(findFns.ideFindScan(['aaa'], { query: 'a*', regex: true }).total === 1, '零宽匹配不会死循环')
    const hit = findFns.ideFindScan(['String lockKey = 1;'], { query: 'lockKey' })
    const segs = findFns.ideFindSegments(
      [{ text: 'String ', cls: 'iw-type', at: 0 }, { text: 'lockKey', cls: '', at: 7 }, { text: ' = 1;', cls: '', at: 14 }],
      hit.perLine[0],
    )
    check(segs.some((seg) => seg.text === 'lockKey' && seg.find === 0 && seg.cls === ''),
      '命中切段保留原来的语法类名')
    check(segs.map((seg) => seg.text).join('') === 'String lockKey = 1;', '切段后整行文本不变')


    // 会话模式：读 agentPreset 投影，内置模式用 DSH 自己的文案，自定义用预设名字。
    const presetOf = new Function(`${grabSource('ideFloatPresetId', '74-float.js')}\nreturn ideFloatPresetId`)()
    check(presetOf('standard') === 'standard', 'a string projection is the mode')
    check(presetOf({ currentValue: 'ptc' }) === 'ptc', 'a view projection carries the mode too', String(presetOf({ currentValue: 'ptc' })))
    check(presetOf(null) === '' && presetOf(undefined) === '', 'no mode stays blank')
    const nameOf = new Function(`${grabSource('ideFloatPresetName', '74-float.js')}\nreturn ideFloatPresetName`)()
    const builtin = (id) => (id === 'standard' ? '标准模式' : '')
    check(nameOf([], 'standard', builtin) === '标准模式', 'a built-in mode uses the translated name')
    check(nameOf([{ id: 'review', name: '代码评审' }], 'review', builtin) === '代码评审', 'a custom mode shows its own name')
    check(nameOf([], 'weird', builtin) === 'weird', 'an unknown mode falls back to its id')
    check(nameOf([], '', builtin) === '', 'no mode renders nothing')
    check(bundle.includes("faceOf('agentPreset')") && bundle.includes('agentPresets.list'),
      'the card follows the session mode projection and reads the preset list')
    check(bundle.includes('iw-float-puller') && bundle.includes('floatPullOlder') && bundle.includes('floatPullArmed'),
      'pulling past the top shows a rubber-band line and loads by itself')
    check(bundle.includes("addEventListener('wheel', onWheel, { passive: false })") && bundle.includes('IDE_FLOAT_PULL_TRIGGER'),
      'the wheel accumulator runs with a non-passive listener so it can intercept at the top')
    check(bundle.includes('setOlderAvailable(snapshot?.hasMore === true)'),
      'the entry appears only while the window really has older history')
    check(bundle.includes('iw-float-head-right') && bundle.includes('iw-float-older'),
      'the header cluster and the loading row ship their styles')
  }
  check(bundle.includes('iw-float-approval') && bundle.includes('floatApprovalHint'),
    'the approval card ships its styles and its 「go to the conversation」 hint')

  // 图片文件不在（助手写了 ![](/tmp/xxx.jpg) 但文件早被清理）：给一行说明，不留裂图标。
  {
    const imageSource = grabSource('IdeFloatImage', '74-float.js')
    let failed = false
    const h = (type, props, ...children) => ({ type, props: props ?? {}, children: children.flat(4) })
    // 状态由测试自己持有：第二次渲染要看到 onError 之后的值。
    const useState = () => [failed, (next) => { failed = next }]
    const tr = (key) => (key === 'floatImageMissing' ? '图片无法加载' : key)
    const imageOf = new Function('h', 'useState', `${imageSource}\nreturn IdeFloatImage`)(h, useState)
    const first = imageOf({ src: 'api/file?path=%2Ftmp%2Fgone.jpg', alt: '横向滚动', path: '/tmp/gone.jpg', tr })
    check(first.type === 'img', 'a loadable image is an img', String(first.type))
    check(typeof first.props.onError === 'function', 'the image reports its own load failure')
    first.props.onError()
    const second = imageOf({ src: 'api/file?path=%2Ftmp%2Fgone.jpg', alt: '横向滚动', path: '/tmp/gone.jpg', tr })
    check(second.type === 'span' && String(second.children[0]).includes('图片无法加载'), 'a missing file becomes one line of text', JSON.stringify(second.children))
    check(String(second.children[0]).includes('gone.jpg'), 'the line names the file', String(second.children[0]))
    check(second.props.title === '/tmp/gone.jpg', 'hovering shows the full path', String(second.props.title))
    check(bundle.includes('floatImageMissing') && bundle.includes('iw-float-img-missing'),
      'the placeholder ships its text and its style')
  }

  // 渲染路径也要过一遍：审批卡在卡片里长什么样、按钮把人送回对话。
  {
    const rowSource = grabSource('ideFloatRow', '74-float.js')
    const referenced = [...new Set([...rowSource.matchAll(/\b((?:Ide|ide)[A-Z]\w*)/g)].map((match) => match[1]))]
    const declared = new Set([...rowSource.matchAll(/(?:function|const|let|class)\s+((?:Ide|ide)\w+)/g)].map((match) => match[1]))
    const stubs = referenced.filter((name) => !declared.has(name))
    let chats = 0
    const h = (type, props, ...children) => ({ type, props: props ?? {}, children: children.flat(4) })
    const rowOf = new Function('h', 'tr', 'io', `${stubs.map((name) => `const ${name} = () => null`).join('\n')}\n${rowSource}\nreturn ideFloatRow`)(
      h,
      (key) => key,
      { setViewing: () => {}, store: { setNotice: () => {} }, pictures: {}, detail: false, goToChat: () => { chats += 1 } },
    )
    const tree = rowOf({ key: 'ap1', role: 'approval', tool: 'plugin_manager', reason: '需要 danger-full-access', pending: true }, (key) => key, {
      setViewing: () => {},
      store: { setNotice: () => {} },
      pictures: {},
      detail: false,
      goToChat: () => { chats += 1 },
    })
    const flatten = (node, out = []) => {
      if (node === null || node === undefined || typeof node !== 'object') return out
      if (node.$$el !== true && node.type === undefined) return out
      out.push(node)
      for (const child of node.children ?? []) flatten(child, out)
      return out
    }
    const nodes = flatten(tree)
    const textOfNode = (node) => (node.children ?? []).map((child) => (typeof child === 'string' ? child : '')).join('')
    const labels = nodes.map(textOfNode).filter((text) => text !== '')
    check(labels.includes('floatApprovalPending'), 'a pending approval is labelled as waiting', labels.join('|'))
    check(labels.some((text) => text.includes('plugin_manager')), 'the approval card names the tool', labels.join('|'))
    check(labels.includes('需要 danger-full-access'), 'the approval card shows the reason', labels.join('|'))
    check(labels.includes('floatApprovalHint'), 'the card says approvals are answered in the conversation', labels.join('|'))
    const goButton = nodes.find((node) => node.type === 'button' && textOfNode(node) === 'floatApprovalGo')
    check(goButton !== undefined, 'the pending approval offers the way back', labels.join('|'))
    goButton?.props?.onClick?.()
    check(chats === 1, 'the button switches to the conversation', String(chats))
    const settledTree = rowOf({ key: 'ap2', role: 'approval', tool: 'plugin_manager', reason: 'x', pending: false, outcome: 'allowed-once' }, (key) => key, {
      setViewing: () => {},
      store: { setNotice: () => {} },
      pictures: {},
      detail: false,
      goToChat: () => { chats += 1 },
    })
    const settledLabels = flatten(settledTree).map(textOfNode)
    check(!settledLabels.includes('floatApprovalGo'), 'a decided approval has nothing left to answer', settledLabels.join('|'))
  }

  // Reasoning efforts come from the model's own catalog entry.
  const effortsOf = new Function(`${grabSource('ideFloatModelEfforts', '74-float.js')}\nreturn ideFloatModelEfforts`)()
  const catalog = {
    current: { provider: 'deepseek', model: 'v4-flash' },
    groups: [{ id: 'deepseek', models: [
      { id: 'v4-flash', name: 'Flash', reasoning: { defaultEffort: 'low', efforts: [{ id: 'low', name: 'Low' }, { id: 'high', name: 'High' }] } },
      { id: 'plain', name: 'Plain' },
    ] }],
  }
  const efforts = effortsOf(catalog)
  check(efforts.length === 2 && efforts[1].label === 'High', 'the selected model lists its efforts', JSON.stringify(efforts))
  check(effortsOf({ current: { provider: 'deepseek', model: 'plain' }, groups: catalog.groups }).length === 0,
    'a model without reasoning metadata offers no efforts')
  check(effortsOf({ current: { provider: 'other', model: 'x' }, groups: catalog.groups }).length === 0,
    'a foreign provider offers no efforts')

  // Permission label and prompt parts: the two pieces the card composes itself.
  const permOf = new Function(`${grabSource('IDE_FLOAT_PERMISSIONS', '74-float.js')}\n${grabSource('ideFloatPermissionLabel', '74-float.js')}\nreturn ideFloatPermissionLabel`)()
  const label = (preset) => permOf(preset, (key) => key)
  check(label('read-only') === 'floatPermissionReadOnly', 'a known preset keeps its label key', label('read-only'))
  check(label('danger-full-access') === 'floatPermissionFull', 'the full-access preset is labelled', label('danger-full-access'))
  check(label('weird-mode') === 'weird-mode', 'an unknown preset is shown verbatim', label('weird-mode'))
  check(label('') === 'floatPermission', 'no preset yet falls back to the plain label', label(''))

  const presetOf = new Function(`${grabSource('ideFloatPermissionOf', '74-float.js')}\nreturn ideFloatPermissionOf`)()
  const presetLog = [
    { type: 'event', event: { type: 'permission/preset', seq: 1, data: { preset: 'workspace-write' } } },
    { type: 'event', event: { type: 'turn/start', seq: 2, data: {} } },
    { type: 'event', event: { type: 'permission/preset', seq: 3, data: { preset: 'danger-full-access' } } },
  ]
  check(presetOf(presetLog) === 'danger-full-access', 'the newest preset event wins', presetOf(presetLog))
  check(presetOf([]) === '', 'a log without a switch has no preset', presetOf([]))

  const partsOf = new Function(`${grabSource('ideFloatPromptParts', '74-float.js')}\nreturn ideFloatPromptParts`)()
  const parts = partsOf('看看这个', ['@a.md', '@b/c.java'], [{ mediaType: 'image/png', data: 'AAA', name: 'p.png' }])
  check(parts.length === 2 && parts[0].type === 'image' && parts[0].data === 'AAA', 'a pasted image becomes an image part', JSON.stringify(parts[0]))
  check(parts[1].type === 'text' && parts[1].text === '@a.md @b/c.java 看看这个', 'references lead the text', JSON.stringify(parts[1]))
  const refsOnly = partsOf('', ['@a.md'], [])
  check(refsOnly.length === 1 && refsOnly[0].text === '@a.md', 'references alone are still a prompt', JSON.stringify(refsOnly))
  check(partsOf('', [], []).length === 0, 'an empty composer sends nothing')

  // The switcher groups by workspace and opens on the current one.
  const groupsOf = new Function(`${grabSource('ideBasename', '10-core.js')}\n${grabSource('ideFloatWorkspaceHue', '74-float.js')}\n${grabSource('ideFloatSessionGroups', '74-float.js')}\nreturn ideFloatSessionGroups`)()
  const groups = groupsOf([
    { sessionId: 'a', title: '工作区B-旧', cwd: '/work/b', updatedAt: 10 },
    { sessionId: 'b', title: '工作区A-新', cwd: '/work/a', updatedAt: 40 },
    { sessionId: 'c', title: '工作区A-旧', cwd: '/work/a', updatedAt: 20 },
    { sessionId: 'd', title: '工作区B-新', cwd: '/work/b/', updatedAt: 30 },
  ], '/work/a')
  check(groups.length === 2, 'sessions group per workspace', JSON.stringify(groups.map((group) => group.title)))
  check(groups[0].current === true && groups[0].cwd === '/work/a', 'the current workspace comes first', JSON.stringify(groups[0].title))
  check(groups[0].sessions.length === 2, 'a trailing slash does not split a workspace', String(groups[0].sessions.length))
  check(groups[1].title === 'b' && groups[1].current === false, 'other workspaces follow', JSON.stringify(groups[1]))
  const noCwd = groupsOf([{ sessionId: 'x', title: '无目录', cwd: '', updatedAt: 1 }], '/work/a')
  check(noCwd.length === 1 && noCwd[0].current === false, 'a session without a workspace stays out of the current group')

  // Grouping follows the registry's Workspace accounting, not the directory:
  // a Session the sidebar calls 「未分组」 must not reappear under a Workspace.
  const registry = [
    { workspaceId: 'wa', path: '/work/a', title: '工作区 A', sessionIds: ['b', 'c'] },
    { workspaceId: 'wb', path: '/work/b', title: '工作区 B', sessionIds: ['a', 'd'] },
  ]
  const byWorkspace = groupsOf([
    { sessionId: 'a', title: 'B-旧', cwd: '/work/b', updatedAt: 10 },
    { sessionId: 'b', title: 'A-新', cwd: '/work/a', updatedAt: 40 },
    { sessionId: 'c', title: 'A-旧', cwd: '/work/a', updatedAt: 20 },
    { sessionId: 'd', title: 'B-新', cwd: '/work/b/', updatedAt: 30 },
    { sessionId: 'e', title: '未归组', cwd: '/work/a', updatedAt: 99 },
  ], '/work/a', registry)
  check(byWorkspace.length === 3, 'the registry adds the ungrouped bucket', JSON.stringify(byWorkspace.map((group) => group.title)))
  check(byWorkspace[0]?.title === '工作区 A' && byWorkspace[0]?.current === true,
    'the current workspace keeps its registry title', JSON.stringify(byWorkspace[0]))
  check(byWorkspace[2]?.ungrouped === true && byWorkspace[2]?.sessions.length === 1 && byWorkspace[2].sessions[0].sessionId === 'e',
    'a session the registry does not account for stays ungrouped, even with a matching cwd', JSON.stringify(byWorkspace[2]))

  // Workspace rows reuse the same hue the card title wears, so the header and
  // the current workspace row are one colour. 「未分组」 is a bucket and stays
  // neutral (no hue).
  const hueOf = new Function(`${grabSource('ideFloatWorkspaceHue', '74-float.js')}\nreturn ideFloatWorkspaceHue`)()
  check(byWorkspace[0]?.hue === hueOf('/work/a'), 'a workspace row takes its own hue', String(byWorkspace[0]?.hue))
  check(byWorkspace[1]?.hue === hueOf('/work/b'), 'another workspace row takes a different hue', String(byWorkspace[1]?.hue))
  check(byWorkspace[2]?.hue === null, 'the ungrouped bucket carries no workspace hue', String(byWorkspace[2]?.hue))

  // The switcher opens the card's own workspace expanded; every other group is
  // one click away, and a card outside the list still opens something.
  const openOf = new Function(`${grabSource('ideFloatSessionOpen', '74-float.js')}\nreturn ideFloatSessionOpen`)()
  check(openOf(groups, '/work/a') === '/work/a', 'the card opens on its own workspace', openOf(groups, '/work/a'))
  check(openOf(groups, '/work/b/') === '/work/b', 'a trailing slash still matches the workspace', openOf(groups, '/work/b/'))
  check(openOf(groups, '/work/c') === '/work/a', 'an unknown workspace falls back to the first group', openOf(groups, '/work/c'))
  check(openOf(groups, '') === '/work/a', 'no current workspace still opens the first group', openOf(groups, ''))
  check(openOf([], '/work/a') === '', 'no groups leaves nothing to expand', openOf([], '/work/a'))

  // The model menu is the composer's own catalog, flattened for a narrow card.
  const optionsOf = new Function(`${grabSource('ideFloatModelOptions', '74-float.js')}\nreturn ideFloatModelOptions`)()
  const models = optionsOf({ groups: [{ id: 'deepseek', name: 'DeepSeek', models: [{ id: 'v4-flash', name: 'V4 Flash', reasoning: { defaultEffort: 'max' } }] }] })
  check(models.length === 1 && models[0].provider === 'deepseek' && models[0].model === 'v4-flash',
    'the model menu lists provider models', JSON.stringify(models[0]))
  check(models[0]?.effort === 'max', 'the reasoning default travels with the option', String(models[0]?.effort))
  check(optionsOf({}).length === 0, 'an unloaded catalog renders no options')

  // Dragging: the shipped corner, a remembered point, and the viewport clamp.
  const pointOf = new Function(`${grabSource('ideClamp', '10-core.js')}\n${grabSource('ideFloatPoint', '74-float.js')}\nreturn ideFloatPoint`)()
  const corner = pointOf({ floatX: null, floatY: null }, 1200, 800, 340, 430)
  check(corner.left === 848 && corner.top === 358, 'an untouched card sits in the bottom-right corner', JSON.stringify(corner))
  const dragged = pointOf({ floatX: 40, floatY: 60 }, 1200, 800, 340, 430)
  check(dragged.left === 40 && dragged.top === 60, 'a dragged card keeps its point', JSON.stringify(dragged))
  const offscreen = pointOf({ floatX: -500, floatY: 5000 }, 1200, 800, 340, 430)
  check(offscreen.left === 12 && offscreen.top === 358, 'a point outside the viewport is pulled back in', JSON.stringify(offscreen))

  // The corner grip: shipped size, remembered size, and both directions of the cap.
  const sizeOf = new Function(`const IDE_FLOAT_DEFAULT_WIDTH = 744;\nconst IDE_FLOAT_DEFAULT_HEIGHT = 560;\nconst IDE_FLOAT_MIN_WIDTH = 280;\nconst IDE_FLOAT_MIN_HEIGHT = 220;\nconst IDE_FLOAT_MAX_WIDTH = 1200;\nconst IDE_FLOAT_MAX_HEIGHT = 900;\n${grabSource('ideClamp', '10-core.js')}\n${grabSource('ideFloatSize', '74-float.js')}\nreturn ideFloatSize`)()
  const shipped = sizeOf({ floatWidth: null, floatHeight: null }, 1200, 800)
  check(shipped.width === 744 && shipped.height === 560, 'an untouched card has the shipped size', JSON.stringify(shipped))
  const resized = sizeOf({ floatWidth: 520, floatHeight: 360 }, 1200, 800)
  check(resized.width === 520 && resized.height === 360, 'a resized card keeps its size', JSON.stringify(resized))
  const tiny = sizeOf({ floatWidth: 40, floatHeight: 10 }, 1200, 800)
  check(tiny.width === 280 && tiny.height === 220, 'the card cannot shrink under its controls', JSON.stringify(tiny))
  const huge = sizeOf({ floatWidth: 9999, floatHeight: 9999 }, 1200, 800)
  check(huge.width === 1176 && huge.height === 776, 'the card cannot grow past the viewport', JSON.stringify(huge))

  // Each edge drags the side it names, and the opposite side stays put.
  const stepOf = new Function(`const IDE_FLOAT_DEFAULT_WIDTH = 744;\nconst IDE_FLOAT_DEFAULT_HEIGHT = 560;\nconst IDE_FLOAT_MIN_WIDTH = 280;\nconst IDE_FLOAT_MIN_HEIGHT = 220;\nconst IDE_FLOAT_MAX_WIDTH = 1200;\nconst IDE_FLOAT_MAX_HEIGHT = 900;\n${grabSource('ideClamp', '10-core.js')}\n${grabSource('ideFloatResizeStep', '74-float.js')}\nreturn ideFloatResizeStep`)()
  const base = { left: 400, top: 300, width: 340, height: 430, x: 500, y: 400 }
  const east = stepOf(base, 'e', 560, 400, 1200, 800)
  check(east.width === 400 && east.left === 400, 'the east edge grows rightwards only', JSON.stringify(east))
  const west = stepOf(base, 'w', 440, 400, 1200, 800)
  check(west.width === 400 && west.left === 340, 'the west edge grows leftwards and moves the card', JSON.stringify(west))
  const south = stepOf(base, 's', 500, 430, 1200, 800)
  check(south.height === 460 && south.top === 300, 'the south edge grows downwards only', JSON.stringify(south))
  const north = stepOf(base, 'n', 500, 320, 1200, 800)
  check(north.height === 510 && north.top === 220, 'the north edge grows upwards and moves the card', JSON.stringify(north))
  const cornerStep = stepOf(base, 'se', 560, 470, 1200, 800)
  check(cornerStep.width === 400 && cornerStep.height === 500, 'the corner grows both ways', JSON.stringify(cornerStep))
  const floored = stepOf(base, 'w', 900, 400, 1200, 800)
  check(floored.width === 280 && floored.left === 460, 'a collapse stops at the minimum and keeps the right edge', JSON.stringify(floored))
}

// ---- conversation file cards open the workspace ----------------------------
{
  // 三种卡片都必须在捕获阶段被拦下，并且交付卡的“操作按钮”不能被顺手劫持。
  const source = readFileSync(new URL('../src/client/90-apply.js', import.meta.url), 'utf8')
  for (const [needle, label] of [
    ['[data-changed-files="true"] .vdszpW_row', 'a row of the multi-file card'],
    ['[data-changed-files="true"][data-single]', 'the single-file card'],
    ['[data-presented-file]', 'a delivered file card'],
  ]) {
    check(source.includes(needle), `${label} is claimed`, needle)
  }
  check(source.includes('clicked !== cardButton'), 'a delivered card\'s own action buttons keep their job')
  check(source.includes("addEventListener('click', onChangedFileClick, true)"), 'the claim runs in the capture phase')
  check(source.includes("openSidebarWorkspace(path, { revealChange: true })"),
    'changed and presented file cards open the right-Sidebar workspace', 'file card entry')
  check(source.includes("openSidebarWorkspace(parsed.path, { line })"),
    'file addresses open the right-Sidebar workspace', 'file address entry')
}

// ---- mouse gestures -------------------------------------------------------
{
  const choices = grabSource('IDE_GESTURE_CHOICES', '05-shortcut-registry.js')
  const ring = grabSource('ideNextGesture', '59-gesture-settings.js')
  const next = new Function(`${choices}\n${ring}\nreturn ideNextGesture`)()
  check(next('double', 'meta') === 'alt', 'the gesture ring skips the one already taken', next('double', 'meta'))
  check(next('alt', 'double') === 'meta', 'the ring wraps around', next('alt', 'double'))

  const names = mode.record.registrations.map((entry) => entry.name)
  check(names.includes('settings.section'), 'registers its own settings section', names.join(','))
  const row = mode.record.registrations
    .filter((entry) => entry.name === 'settings.section')
    .find((entry) => String(entry.id ?? '') === 'dsh-ide-window')
  check(row !== undefined, 'the settings section is namespaced')
  check(typeof row?.label === 'function' || typeof row?.label === 'string', 'the section carries a nav label', String(row?.label))

  const injected = row?.inject?.() ?? {}
  const registry = new Function(`${grabSource('IDE_SHORTCUTS', '05-shortcut-registry.js')}\nreturn IDE_SHORTCUTS`)()
  check(injected.store?.getState().gestures.definition === 'double', 'double click goes to definition by default', JSON.stringify(injected.store?.getState().gestures))

  // The dropdown offers Ctrl+click on macOS and keeps gestures distinct.
  const gestureOfRow = new Function(`${sourceFunction('ideGestureOf', '30-code.js')}\nreturn ideGestureOf`)()
  check(gestureOfRow({ metaKey: true }) === 'meta', 'meta is its own gesture', gestureOfRow({ metaKey: true }))
  check(gestureOfRow({ ctrlKey: true }) === 'ctrl', 'ctrl is its own gesture', gestureOfRow({ ctrlKey: true }))
  check(gestureOfRow({ altKey: true }) === 'alt', 'alt is its own gesture', gestureOfRow({ altKey: true }))
  check(gestureOfRow({}) === 'plain', 'a plain click stays plain', gestureOfRow({}))
  const matches = new Function(`${sourceFunction('ideGestureMatches', '30-code.js')}\nreturn ideGestureMatches`)()
  check(matches('ctrl', 'ctrl', 'macos') === true, 'ctrl matches on macOS', String(matches('ctrl', 'ctrl', 'macos')))
  check(matches('meta', 'ctrl', 'macos') === false, 'meta does not swallow ctrl on macOS', String(matches('meta', 'ctrl', 'macos')))
  check(matches('meta', 'ctrl', 'windows') === true, 'meta means Ctrl off macOS', String(matches('meta', 'ctrl', 'windows')))
  check(injected.store?.setGesture('definition', 'ctrl') === true, 'definition can take Ctrl+click', JSON.stringify(injected.store?.getState().gestures))
  check(injected.store?.setGesture('usages', 'ctrl') === false, 'two actions cannot share a gesture', JSON.stringify(injected.store?.getState().gestures))
  injected.store?.setGesture('definition', 'double')

  // The call chain: a third, distinct gesture, and the tree helpers.
  check(new Function(`${grabSource('IDE_SHORTCUTS', '05-shortcut-registry.js')}\nreturn IDE_SHORTCUTS`)()
    .some((entry) => entry.kind === 'gesture' && entry.action === 'chain'), 'the call chain has its own gesture entry')
  check(injected.store?.getState().gestures.chain === 'alt', 'the call chain defaults to Alt+click', String(injected.store?.getState().gestures.chain))
  check(injected.store?.setGesture('definition', 'alt') === false, 'Alt belongs to the call chain', JSON.stringify(injected.store?.getState().gestures))
  check(injected.store?.setGesture('chain', 'ctrl') === true, 'the call chain can take another gesture', JSON.stringify(injected.store?.getState().gestures))
  injected.store?.setGesture('chain', 'alt')

  const chainSrc = [
    sourceFunction('ideDeclarations', '30-code.js'),
    sourceFunction('ideLangOf', '10-core.js'),
    sourceFunction('ideJavaFallbacksApply', '65-lsp.js'),
    sourceFunction('ideChainGenericAdapter', '66-callchain.js'),
    sourceFunction('ideChainLanguageAdapterOf', '66-callchain.js'),
    sourceFunction('ideEnclosingDeclaration', '66-callchain.js'),
    sourceFunction('ideChainDeclaresAt', '66-callchain.js'),
    sourceFunction('ideChainCount', '66-callchain.js'),
    'return { ideEnclosingDeclaration, ideChainDeclaresAt, ideChainCount }',
  ].join('\n')
  const chain = new Function(chainSrc)()
  const chainLines = [
    'public class Demo extends Base {',
    '    private int a;',
    '',
    '    public void first() {',
    '        helper();',
    '    }',
    '',
    '    public void second() {',
    '        helper();',
    '    }',
    '}',
  ]
  check(chain.ideEnclosingDeclaration(chainLines, 9)?.name === 'second', 'the enclosing method is the one above the call', JSON.stringify(chain.ideEnclosingDeclaration(chainLines, 9)))
  check(chain.ideEnclosingDeclaration(chainLines, 1) === undefined, 'above every method there is no caller', JSON.stringify(chain.ideEnclosingDeclaration(chainLines, 1)))
  const contractNames = new Function(`${sourceFunction('ideContractNames', '66-callchain.js')}\nreturn ideContractNames`)()
  check(JSON.stringify(contractNames(['public class A implements X, Y {'])) === '["X","Y"]', 'an implements clause lists its contracts', JSON.stringify(contractNames(['public class A implements X, Y {'])))
  check(JSON.stringify(contractNames(['class B extends C implements D<E> {'])) === '["D"]', 'a generic contract keeps its simple name', JSON.stringify(contractNames(['class B extends C implements D<E> {'])))
  check(contractNames(['public interface I {']).length === 0, 'an interface itself implements nothing', JSON.stringify(contractNames(['public interface I {'])))
  check(chain.ideChainDeclaresAt(chainLines, 4) === true, 'a declaration line is recognised as a declaration', String(chain.ideChainDeclaresAt(chainLines, 4)))
  check(chain.ideChainDeclaresAt(chainLines, 5) === false, 'a call line is not a declaration', String(chain.ideChainDeclaresAt(chainLines, 5)))
  const chainTree = { name: 'root', children: [{ name: 'a', children: [] }, { name: 'b', children: [{ name: 'c', children: [] }] }] }
  check(chain.ideChainCount(chainTree) === 4, 'the tree counts every node', String(chain.ideChainCount(chainTree)))
  const invert = new Function([
    'const idePlatform = { toPosix: (path) => String(path) }',
    sourceFunction('ideBasename', '10-core.js'),
    sourceFunction('ideChainFileOf', '66-callchain.js'),
    sourceFunction('ideChainCompareBranches', '66-callchain.js'),
    sourceFunction('ideChainInverted', '66-callchain.js'),
    'return ideChainInverted',
  ].join('\n'))()
  const callerTree = {
    name: 'generate',
    focus: true,
    children: [
      { name: 'regenerate', children: [] },
      { name: 'generateOneBill', children: [{ name: 'generateAndPickBill', children: [] }] },
    ],
  }
  // A diamond: one entry reaches the clicked method through two routes. The
  // entry must be drawn once (it used to be one root per route, repeating every
  // shared prefix), while the clicked method still sits under both routes.
  const diamond = {
    name: 'root',
    path: 'R.java',
    line: 1,
    children: [
      { name: 'a', path: 'A.java', line: 2, children: [{ name: 'entry', path: 'E.java', line: 3, children: [] }] },
      { name: 'b', path: 'B.java', line: 4, children: [{ name: 'entry', path: 'E.java', line: 3, children: [] }] },
    ],
  }
  const diamondForest = invert(diamond)
  check(diamondForest.length === 1, 'one entry point is drawn once, not once per route', JSON.stringify(diamondForest.map((entry) => entry.name)))
  check(diamondForest[0].children.length === 2, 'both routes hang under that single entry', JSON.stringify(diamondForest[0].children.map((child) => child.name)))
  check(diamondForest[0].children.every((child) => child.children[0]?.name === 'root'), 'each route ends at the clicked method', JSON.stringify(diamondForest[0].children.map((child) => [child.name, child.children[0]?.name])))

  const forest = invert(callerTree)
  check(forest.length === 2, 'every entry caller starts a branch', JSON.stringify(forest.map((entry) => entry.name)))
  check(forest[0].name === 'regenerate' && forest[0].children[0]?.name === 'generate', 'a caller sits above the method it calls', JSON.stringify(forest[0].name))
  check(forest[1].children[0]?.children[0]?.name === 'generate', 'the clicked method ends every branch', JSON.stringify(forest[1]))
  check(forest[1].children[0]?.children[0]?.focus === true, 'the clicked method is the highlighted one', JSON.stringify(forest[1].children[0]?.children[0]))
  check(forest[0].children[0]?.children.length === 0, 'the clicked method has no caller below it', JSON.stringify(forest[0].children[0]?.children))

  // The walk itself: no depth cap, recursion is the only early stop, and a
  // caller reached through two routes is drawn on both.
  const chainWalk = new Function('refsOf', [
    'const IDE_CHAIN_NODES = 40',
    'const IDE_CHAIN_CHILDREN = 6',
    'const ideAbs = (root, path) => path',
    'const ideBasename = (path) => path.split("/").pop()',
    'const ideClassName = (path) => ideBasename(path).replace(/\\.java$/, "")',
    'const ideLspPayload = (store, operation, path, position) => ({ path, position })',
    'const ideLspQuery = async (payload) => ({ locations: refsOf(payload.path, payload.position.line + 1) })',
    'const ideLspFailureText = () => "lsp-failed"',
    'const ideJavaFallbacksApply = () => true',
    'const ideContractReferences = async () => []',
    'const ideTextualCallers = async () => []',
    sourceFunction('ideLangOf', '10-core.js'),
    sourceFunction('ideDeclarations', '30-code.js'),
    sourceFunction('ideRegexEscape', '65-lsp.js'),
    sourceFunction('ideAccessorProperty', '65-lsp.js'),
    sourceFunction('ideIsFieldDeclaration', '65-lsp.js'),
    sourceFunction('ideChainCodeLines', '66-callchain.js'),
    sourceFunction('ideChainBodyRange', '66-callchain.js'),
    sourceFunction('ideChainPropertyAccessor', '66-callchain.js'),
    sourceFunction('ideChainJavaAccessorBody', '66-callchain.js'),
    sourceFunction('ideChainJavaPropertyAccessor', '66-callchain.js'),
    sourceFunction('ideChainGenericAdapter', '66-callchain.js'),
    sourceFunction('ideChainJavaAdapter', '66-callchain.js'),
    sourceFunction('ideChainLanguageAdapterOf', '66-callchain.js'),
    sourceFunction('ideContractNames', '66-callchain.js'),
    sourceFunction('ideEnclosingDeclaration', '66-callchain.js'),
    sourceFunction('ideChainDeclaresAt', '66-callchain.js'),
    sourceFunction('ideParenIndex', '65-lsp.js'),
    sourceFunction('ideArityAt', '65-lsp.js'),
    `async ${sourceFunction('ideCallChain', '66-callchain.js')}`,
    'return ideCallChain',
  ].join('\n'))
  const declOf = (lines, path, name) => {
    const index = lines.findIndex((line) => new RegExp(`\\b(?:void|int|String|boolean)\\s+${name}\\s*\\(`).test(line))
    return { name, path, line: index + 1, position: { line: index, character: lines[index].indexOf(`${name}(`) } }
  }
  const walk = async (lines, path, name, calls, options = {}) => {
    const store = { getState: () => ({ rootPath: '/ws' }), readLines: async (file) => (file === path ? lines : []) }
    return chainWalk((file, line) => calls[`${file}:${line}`] ?? [])(store, declOf(lines, path, name), options)
  }
  const nodeNames = (node) => [node.name, ...node.children.flatMap(nodeNames)]

  const deepLines = [
    'public class Svc {',
    '    public void a() {',
    '        b();',
    '    }',
    '    public void b() {',
    '        c();',
    '    }',
    '    public void c() {',
    '        d();',
    '    }',
    '    public void d() {',
    '        e();',
    '    }',
    '    public void e() {',
    '    }',
    '}',
  ]
  const deepTree = await walk(deepLines, 'Svc.java', 'e', {
    'Svc.java:14': [{ path: 'Svc.java', line: 12 }],
    'Svc.java:11': [{ path: 'Svc.java', line: 9 }],
    'Svc.java:8': [{ path: 'Svc.java', line: 6 }],
    'Svc.java:5': [{ path: 'Svc.java', line: 3 }],
  })
  check(nodeNames(deepTree).join(',') === 'e,d,c,b,a', 'the walk climbs past three levels to the real entry', JSON.stringify(nodeNames(deepTree)))
  check(deepTree.truncated === false, 'a chain that ran out of callers is not truncated', String(deepTree.truncated))
  const shallowTree = await walk(deepLines, 'Svc.java', 'e', {
    'Svc.java:14': [{ path: 'Svc.java', line: 12 }],
    'Svc.java:11': [{ path: 'Svc.java', line: 9 }],
    'Svc.java:8': [{ path: 'Svc.java', line: 6 }],
  }, { levels: 1 })
  check(nodeNames(shallowTree).join(',') === 'e,d', 'levels: 1 stops after the direct callers', JSON.stringify(nodeNames(shallowTree)))

  const loopLines = ['public class R {', '    public void loop() {', '        loop();', '    }', '}']
  const loopTree = await walk(loopLines, 'R.java', 'loop', { 'R.java:2': [{ path: 'R.java', line: 3 }] })
  check(loopTree.children.length === 1 && loopTree.children[0].recursive === true, 'a self call becomes a recursion leaf', JSON.stringify(loopTree.children))
  check(loopTree.children[0].children.length === 0 && nodeNames(loopTree).length === 2, 'recursion ends the branch instead of looping', JSON.stringify(nodeNames(loopTree)))

  const routeLines = [
    'public class D {',
    '    public void m() {',
    '    }',
    '    public void a() {',
    '        m();',
    '    }',
    '    public void b() {',
    '        m();',
    '    }',
    '    public void entry() {',
    '        a();',
    '        b();',
    '    }',
    '}',
  ]
  const routeTree = await walk(routeLines, 'D.java', 'm', {
    'D.java:2': [{ path: 'D.java', line: 5 }, { path: 'D.java', line: 8 }],
    'D.java:4': [{ path: 'D.java', line: 11 }],
    'D.java:7': [{ path: 'D.java', line: 12 }],
  })
  check(routeTree.children.length === 2, 'both callers of the clicked method are kept', JSON.stringify(nodeNames(routeTree)))
  check(routeTree.children.every((child) => child.children[0]?.name === 'entry'), 'an entry that reaches the method twice is drawn on both routes', JSON.stringify(routeTree.children.map(nodeNames)))

  const wideLines = ['public class W {', '    public void m() {', '    }']
  const wideCalls = { 'W.java:2': [] }
  for (let index = 0; index < 7; index += 1) {
    wideLines.push(`    public void c${index}() {`, '        m();', '    }')
    wideCalls[`W.java:${4 + index * 3}`] = []
    wideCalls['W.java:2'].push({ path: 'W.java', line: 5 + index * 3 })
  }
  wideLines.push('}')
  const wideTree = await walk(wideLines, 'W.java', 'm', wideCalls)
  check(wideTree.children.length === 6, 'one row holds at most six callers', String(wideTree.children.length))
  check(wideTree.truncated === true, 'a capped tree says so instead of looking complete', String(wideTree.truncated))

  // Overloads: the same call site must land under one declaration, not both.
  const overloadLines = [
    'public class O {',
    '    public void target(String a) {',
    '    }',
    '    public void target(String a, String b) {',
    '    }',
    '    public void one() {',
    '        target("x");',
    '    }',
    '    public void two() {',
    '        target("x", "y");',
    '    }',
    '}',
  ]
  const overloadChain = chainWalk((file, line) => (line === 2 || line === 4 ? [{ path: 'O.java', line: 7 }, { path: 'O.java', line: 10 }] : []))
  const overloadStore = { getState: () => ({ rootPath: '/ws' }), readLines: async () => overloadLines }
  const rootAt = (line) => ({ name: 'target', path: 'O.java', line, position: { line: line - 1, character: overloadLines[line - 1].indexOf('target(') } })
  const oneParam = await overloadChain(overloadStore, rootAt(2))
  const twoParam = await overloadChain(overloadStore, rootAt(4))
  check(nodeNames(oneParam).join(',') === 'target,one', 'a 1-argument call is not attached to the 2-parameter overload', JSON.stringify(nodeNames(oneParam)))
  check(nodeNames(twoParam).join(',') === 'target,two', 'a 2-argument call is not attached to the 1-parameter overload', JSON.stringify(nodeNames(twoParam)))

  const chainShape = (path, line, site, children = []) => ({ path, line, callSite: { path, line: site }, children })
  // An indented call used to look like `type name(` and was dropped as a
  // declaration — every caller of every method disappeared with it.
  const isDecl = new Function([
    sourceFunction('ideRegexEscape', '65-lsp.js'),
    sourceFunction('ideTextualIsDeclaration', '65-lsp.js'),
    'return ideTextualIsDeclaration',
  ].join('\n'))()
  check(isDecl('        advance(billId, from);', 'advance') === false, 'an indented call is not a declaration', String(isDecl('        advance(billId, from);', 'advance')))
  check(isDecl('    private void advance(Long billId) {', 'advance') === true, 'a method declaration still is one', String(isDecl('    private void advance(Long billId) {', 'advance')))
  check(isDecl('    private List<Bill> advance(Long billId) {', 'advance') === true, 'a generic return type is still a declaration', String(isDecl('    private List<Bill> advance(Long billId) {', 'advance')))
  check(isDecl('        return advance(billId);', 'advance') === false, 'a return statement is a call', String(isDecl('        return advance(billId);', 'advance')))
  check(isDecl('        Foo foo = advance(billId);', 'advance') === false, 'an assignment is a call', String(isDecl('        Foo foo = advance(billId);', 'advance')))
  check(isDecl('        service.advance(billId);', 'advance') === false, 'a receiver call is a call', String(isDecl('        service.advance(billId);', 'advance')))

  // A private method can only be called from the file that declares it, and a
  // bare call there is its own — unless another overload owns the arguments.
  const textualCallers = new Function('grepOf', [
    'const IDE_MAX_TEXTUAL_FILES = 12',
    'const IDE_CODE_EXTENSIONS = []',
    'const ideGrepQuery = async (root, pattern) => grepOf(pattern)',
    'const idePlatform = { toPosix: (path) => String(path) }',
    sourceFunction('ideBasename', '10-core.js'),
    sourceFunction('ideDeclarations', '30-code.js'),
    sourceFunction('ideRegexEscape', '65-lsp.js'),
    sourceFunction('ideReceiverChain', '65-lsp.js'),
    sourceFunction('ideDeclaredType', '65-lsp.js'),
    sourceFunction('ideParenIndex', '65-lsp.js'),
    sourceFunction('ideArityAt', '65-lsp.js'),
    sourceFunction('ideTextualIsDeclaration', '65-lsp.js'),
    sourceFunction('ideTextualIsCall', '65-lsp.js'),
    sourceFunction('ideTextualIsReceiverCall', '65-lsp.js'),
    sourceFunction('ideLangOf', '10-core.js'),
    sourceFunction('ideJavaFallbacksApply', '65-lsp.js'),
    sourceFunction('ideIsCommentLine', '65-lsp.js'),
    sourceFunction('ideCodeOnly', '65-lsp.js'),
    `async ${sourceFunction('ideTextualCallers', '65-lsp.js')}`,
    'return ideTextualCallers',
  ].join('\n'))
  const callImpl = [
    'public class Impl {',
    '    private void advance(Long billId, BillStatusEnum from, BillStatusEnum to) {',
    '    }',
    '    private void advance(Long billId, BillStatusEnum from, BillStatusEnum to,',
    '                         PortalConfirmStatusEnum portal, BillAuditStatusEnum audit) {',
    '    }',
    '    private void confirm(Long billId) {',
    '        advance(billId, DRAFT, PENDING, null, null);',
    '    }',
    '    private void dispute(Long billId) {',
    '        advance(billId, DRAFT, VOIDED);',
    '    }',
    '}',
  ]
  const callOther = ['class Other {', '    void run(Object a, Object b, Object c) {', '        advance(a, b, c);', '    }', '}']
  const callFiles = { '/ws/Impl.java': callImpl, '/ws/Other.java': callOther }
  const callStore = {
    getState: () => ({ rootPath: '/ws', sessionId: 's' }),
    readText: async (sessionId, root, path) => ({ ok: true, value: (callFiles[path] ?? []).join('\n') }),
  }
  const callMatches = [
    { path: '/ws/Impl.java', line: 2, text: callImpl[1] },
    { path: '/ws/Impl.java', line: 4, text: callImpl[3] },
    { path: '/ws/Impl.java', line: 8, text: callImpl[7] },
    { path: '/ws/Impl.java', line: 11, text: callImpl[10] },
    { path: '/ws/Other.java', line: 3, text: callOther[2] },
  ]
  const callersOf = textualCallers(() => ({ ok: true, matches: callMatches }))
  const fiveParam = await callersOf(callStore, '/ws/Impl.java', { line: 3, character: 17 }, 'advance', 10, { requireReceiver: true, ownerNames: ['Impl'] })
  const threeParam = await callersOf(callStore, '/ws/Impl.java', { line: 1, character: 17 }, 'advance', 10, { requireReceiver: true, ownerNames: ['Impl'] })
  check(JSON.stringify(fiveParam.map((row) => row.line)) === '[8]', 'a bare call in the declaring file counts, and the other overload does not', JSON.stringify(fiveParam.map((row) => row.line)))
  check(JSON.stringify(threeParam.map((row) => row.line)) === '[11]', 'each overload keeps its own bare call', JSON.stringify(threeParam.map((row) => row.line)))
  check(fiveParam.every((row) => row.path === '/ws/Impl.java'), 'a bare call in another file is not a caller', JSON.stringify(fiveParam.map((row) => row.path)))

  // 注释里的调用不是调用方。
  const commentMatches = [
    { path: '/ws/Doc.java', line: 3, text: '// advance(billId, DRAFT, VOIDED) 旧写法' },
    { path: '/ws/Impl.java', line: 8, text: callImpl[7] },
  ]
  const commentOf = textualCallers(() => ({ ok: true, matches: commentMatches }))
  const commentRows = await commentOf(callStore, '/ws/Impl.java', { line: 3, character: 17 }, 'advance', 10, { requireReceiver: true, ownerNames: ['Impl'] })
  check(commentRows.length === 1 && commentRows[0].path === '/ws/Impl.java',
    '注释里的调用不算调用方', JSON.stringify(commentRows.map((row) => `${row.path}:${row.line}`)))

  const distinct = new Function([
    sourceFunction('ideChainSignature', '66-callchain.js'),
    sourceFunction('ideChainDistinct', '66-callchain.js'),
    'return ideChainDistinct',
  ].join('\n'))()
  const drawnTwice = [
    chainShape('/ws/A.java', 10, 20, [chainShape('/ws/B.java', 5, 6)]),
    chainShape('/ws/A.java', 10, 20, [chainShape('/ws/B.java', 5, 6)]),
    chainShape('/ws/A.java', 10, 21, [chainShape('/ws/B.java', 5, 6)]),
  ]
  check(distinct(drawnTwice).length === 2, 'two branches that draw the same rows appear once', String(distinct(drawnTwice).length))

  // Branch order: the caller's file name, so one file's branches sit together.
  const branchOrder = new Function([
    'const idePlatform = { toPosix: (path) => String(path).replace(/\\\\/g, "/") }',
    sourceFunction('ideBasename', '10-core.js'),
    sourceFunction('ideChainFileOf', '66-callchain.js'),
    sourceFunction('ideChainCompareBranches', '66-callchain.js'),
    'return ideChainCompareBranches',
  ].join('\n'))()
  const branch = (path, line) => ({ path, line })
  check(branchOrder(branch('/ws/controller/OrderController.java', 164), branch('/ws/service/OrderServiceImpl.java', 281)) < 0,
    'branches are ordered by the caller file name', String(branchOrder(branch('/ws/controller/OrderController.java', 164), branch('/ws/service/OrderServiceImpl.java', 281))))
  check(branchOrder(branch('/ws/a/OrderController.java', 164), branch('/ws/b/OrderController.java', 86)) < 0,
    'a shared file name falls back to the path', String(branchOrder(branch('/ws/a/OrderController.java', 164), branch('/ws/b/OrderController.java', 86))))
  check(branchOrder(branch('/ws/x/Svc.java', 300), branch('/ws/x/Svc.java', 95)) > 0,
    'one file keeps its branches in line order', String(branchOrder(branch('/ws/x/Svc.java', 300), branch('/ws/x/Svc.java', 95))))
  check(branchOrder(branch('/ws/a/alpha.java', 1), branch('/ws/b/Zulu.java', 1)) < 0,
    'file names compare case-insensitively', String(branchOrder(branch('/ws/a/alpha.java', 1), branch('/ws/b/Zulu.java', 1))))

  // 键盘绑定由插件自己存：默认值来自注册表，改键写入偏好
  const defaults = new Function(`${grabSource('ideShortcutDefault', '05-shortcut-registry.js')}\nreturn ideShortcutDefault`)()
  const toggle = registry.find((entry) => entry.action === 'toggle')
  check(defaults(toggle, 'desktop').code === 'Digit2', 'desktop default opens the workspace on 2', JSON.stringify(defaults(toggle, 'desktop')))
  check(defaults(toggle, 'web').code === 'KeyI', 'web default avoids the browser digit rows', JSON.stringify(defaults(toggle, 'web')))
  injected.store?.setShortcutBinding(toggle.id, { code: 'KeyJ', modifiers: ['primary'] })
  check(injected.store?.getState().shortcutBindings?.[toggle.id]?.code === 'KeyJ', 'a rebound key is stored', JSON.stringify(injected.store?.getState().shortcutBindings))
  injected.store?.setShortcutBinding(toggle.id, null)
  check(injected.store?.getState().shortcutBindings?.[toggle.id] === undefined, 'resetting drops the override')

  const matcher = new Function(`${grabSource('ideBindingMatches', '05-shortcut-registry.js')}\nreturn ideBindingMatches`)()
  const digitTwo = { code: 'Digit2', modifiers: ['primary'] }
  check(matcher(digitTwo, { code: 'Digit2', metaKey: true }, 'macos') === true, 'an exact combination matches')
  check(matcher(digitTwo, { code: 'Digit2', metaKey: true, shiftKey: true }, 'macos') === false, 'an extra modifier does not match')
  check(injected.store?.getState().gestures.usages === 'meta', 'meta click lists usages by default')
  check(injected.store?.setGesture('definition', 'meta') === false, 'a gesture already in use is refused')
  check(injected.store?.setGesture('definition', 'ctrl') === true, 'a free gesture is accepted')
  check(injected.store?.getState().gestures.definition === 'ctrl', 'the accepted gesture is stored', injected.store?.getState().gestures.definition)
  check(injected.store?.setGesture('definition', 'double') === true, 'it can be put back')

  const gestureOf = new Function(`${grabSource('ideGestureOf', '30-code.js')}\nreturn ideGestureOf`)()
  check(gestureOf({ metaKey: true }) === 'meta', '⌘ maps to the meta gesture')
  check(gestureOf({ ctrlKey: true }) === 'ctrl', 'Ctrl is its own physical gesture')
  check(gestureOf({ altKey: true }) === 'alt', '⌥ maps to the alt gesture')
  check(gestureOf({}) === 'plain', 'a bare click is plain')
}



// ---- call-chain mind map: callers left, selected method middle, callees right
{
  const chainFragment = readFileSync(new URL('../src/client/66-callchain.js', import.meta.url), 'utf8')
  const wordsAt = chainFragment.indexOf('const IDE_CHAIN_CALL_WORDS = new Set([')
  const wordsSource = chainFragment.slice(wordsAt, chainFragment.indexOf('])', wordsAt) + 2)
  const constLine = (name) => {
    const start = chainFragment.indexOf(`const ${name} = `)
    return chainFragment.slice(start, chainFragment.indexOf('\n', start))
  }
  const siteApi = new Function([
    sourceFunction('ideLangOf', '10-core.js'),
    sourceFunction('ideRegexEscape', '65-lsp.js'),
    sourceFunction('ideTextualIsDeclaration', '65-lsp.js'),
    sourceFunction('ideJavaFallbacksApply', '65-lsp.js'),
    wordsSource,
    sourceFunction('ideDeclarations', '30-code.js'),
    sourceFunction('ideChainCodeLines', '66-callchain.js'),
    sourceFunction('ideChainCallCandidates', '66-callchain.js'),
    sourceFunction('ideChainCallSites', '66-callchain.js'),
    sourceFunction('ideJsDeclarations', '66-callchain.js'),
    sourceFunction('ideChainJsCallSites', '66-callchain.js'),
    sourceFunction('ideKotlinDeclarations', '66-callchain.js'),
    sourceFunction('ideChainKotlinCallSites', '66-callchain.js'),
    sourceFunction('ideChainKotlinTrailingLambdaCandidates', '66-callchain.js'),
    sourceFunction('ideKotlinHasExpressionBody', '66-callchain.js'),
    sourceFunction('ideChainGenericAdapter', '66-callchain.js'),
    sourceFunction('ideChainJavaAdapter', '66-callchain.js'),
    sourceFunction('ideChainJsAdapter', '66-callchain.js'),
    sourceFunction('ideChainKotlinAdapter', '66-callchain.js'),
    sourceFunction('ideChainLanguageAdapterOf', '66-callchain.js'),
    sourceFunction('ideChainBodyRange', '66-callchain.js'),
    sourceFunction('ideChainMethodReferenceCandidates', '66-callchain.js'),
    'return { ideChainCallSites, ideChainCodeLines, ideChainBodyRange, ideChainLanguageAdapterOf, ideKotlinDeclarations }',
  ].join('\n'))()
  const bodyLines = [
    'public class Service {',
    '    public Result confirmByPlatform(Request req) {',
    '        String hint = "fakeCall(1) // still a string";',
    '        // ghost();',
    '        /* ghost2();',
    '           ghost3(); */',
    '        if (req == null) { return null; }',
    '        requireBill(req);',
    '        confirm(req);',
    '        this.confirmByPlatform(req);',
    '        nobody(req);',
    '        requireBill(req);',
    '    }',
    '    private void requireBill(Request req) {}',
    '    private void confirm(Request req) {}',
    '}',
  ]
  const sites = siteApi.ideChainCallSites(bodyLines, 1, 12)
  check(sites.map((site) => site.name).join(',') === 'requireBill,confirm,confirmByPlatform,nobody,requireBill',
    'the body scan finds calls but not keywords, declarations, comments or strings',
    JSON.stringify(sites.map((site) => site.name)))
  check(sites[0].position.line === 7 && sites[0].position.character === bodyLines[7].indexOf('requireBill'),
    'a call site keeps its 0-based line and name column', JSON.stringify(sites[0]))
  check(siteApi.ideChainCodeLines(bodyLines, 1, 15).every((line, offset) => line.length === bodyLines[offset + 1].length),
    'blanking comments and strings preserves every offset')
  const body = siteApi.ideChainBodyRange(bodyLines, 1)
  check(body?.from === 1 && body?.to === 12, 'the brace scan stops at the method body', JSON.stringify(body))
  const braceLines = [
    'void f() {',
    '    String s = "}";',
    '    // }',
    '    if (x) { y(); }',
    '}',
  ]
  check(siteApi.ideChainBodyRange(braceLines, 0)?.to === 4,
    'a brace in a string or comment does not end the body early', JSON.stringify(siteApi.ideChainBodyRange(braceLines, 0)))
  check(siteApi.ideChainBodyRange(['interface I {', '    void run();', '}'], 1) === undefined,
    'an abstract method without braces has no body range')
  const tsSignatureLines = [
    'interface Greeter {',
    '  greet(name: string): void',
    '}',
    '',
    'class GreeterImpl implements Greeter {',
    '  greet(name: string): void {',
    '    helperOne(name)',
    '  }',
    '}',
  ]
  check(siteApi.ideChainBodyRange(tsSignatureLines, 1) === undefined,
    'a TS interface signature without a semicolon does not borrow the next class body')
  const jsBodyLines = [
    'function ideRequestBlame(store, tab, done, options = {}) {',
    '  ideVisionPruneCache(ideBlames, key)',
    '  const id = `${key}|blame`',
    '  void ideBlameQuery(state.rootPath, tab.path)',
    '}',
  ]
  check(siteApi.ideChainBodyRange(jsBodyLines, 0)?.to === 4,
    'a JS default parameter object does not cut the body off at the declaration line',
    JSON.stringify(siteApi.ideChainBodyRange(jsBodyLines, 0)))
  const jsAdapter = siteApi.ideChainLanguageAdapterOf('src/30-code.js')
  const jsSites = jsAdapter.callSites(jsBodyLines, 0, 4)
  check(jsSites.map((site) => site.name).join(',') === 'ideVisionPruneCache,ideBlameQuery',
    'JS `void foo()` stays a call, not a declaration (the old Java-shaped regex dropped it)',
    JSON.stringify(jsSites))
  check(jsAdapter.callSites(jsBodyLines, 0, 4)[1]?.position?.line === 3,
    'the JS call position points at the void expression line')
  check(siteApi.ideChainLanguageAdapterOf('src/30-code.js').name === 'js'
    && siteApi.ideChainLanguageAdapterOf('src/30-code.ts').name === 'js'
    && siteApi.ideChainLanguageAdapterOf('src/A.java').name === 'java'
    && siteApi.ideChainLanguageAdapterOf('src/A.kt').name === 'kotlin'
    && siteApi.ideChainLanguageAdapterOf('src/A.go').name === 'generic',
    'a specific language adapter wins; an unadapted language falls back to the generic adapter')
  const referenceLines = [
    'class A {',
    '  void run() {',
    '    items.stream().map(service::createApsOrder).findFirst()',
    '    service.createApsOrder(value)',
    '    this::finish',
    '    Other::new',
    '  }',
    '}',
  ]
  const referenceSites = siteApi.ideChainLanguageAdapterOf('src/A.java').callSites(referenceLines, 0, referenceLines.length - 1)
  const methodReferenceHit = referenceSites.find((site) => site.name === 'createApsOrder' && site.position.line === 2)
  check(methodReferenceHit?.position.character === referenceLines[2].indexOf('createApsOrder'),
    'a Java method reference is a callee candidate at the referenced method name')
  check(referenceSites.filter((site) => site.name === 'createApsOrder').length === 2
    && referenceSites.some((site) => site.name === 'finish' && site.position.line === 4)
    && !referenceSites.some((site) => site.name === 'new'),
    'method references join ordinary calls without duplicating calls or treating ::new as a method')
  const kotlinDeclLines = [
    'package demo',
    'interface Greeter {',
    '    fun greet(name: String): String',
    '}',
    'class DefaultGreeter(private val prefix: String) : Greeter {',
    '    override fun greet(name: String): String = "$prefix, $name"',
    '    suspend fun <T> transform(value: T): T = value',
    '    fun List<String>.joined(separator: String = ","): String = joinToString(separator)',
    '    private fun helper(value: Int): String = value.toString()',
    '}',
    'fun topHelper(): String = "top"',
  ]
  const kotlinDecls = siteApi.ideKotlinDeclarations(kotlinDeclLines, 0, kotlinDeclLines.length)
  check(kotlinDecls.map((entry) => entry.name).join(',') === 'greet,greet,transform,joined,helper,topHelper',
    'Kotlin declarations cover interface methods, overrides, generics, extensions and top-level functions',
    JSON.stringify(kotlinDecls))
  check(kotlinDecls.find((entry) => entry.name === 'joined')?.column === kotlinDeclLines[7].indexOf('joined'),
    'a Kotlin declaration column points at the function name, not its extension receiver')
  const kotlinCallLines = [
    'class Demo {',
    '    fun runAll(items: List<Int>) {',
    '        items.forEach { value -> useValue(value) }',
    '        runWith { useValue(7) }',
    '        val callback = ::useValue',
    '        items.map(::toLabel).list.forEach { log(it) }',
    '        val klass = Demo::class',
    '    }',
    '}',
  ]
  const kotlinSites = siteApi.ideChainLanguageAdapterOf('src/Demo.kt').callSites(kotlinCallLines, 1, 7)
  const kotlinSiteNames = kotlinSites.map((site) => site.name)
  check(['runWith', 'forEach', 'useValue', 'toLabel', 'map', 'log'].every((name) => kotlinSiteNames.includes(name)),
    'Kotlin calls include trailing-lambda calls, calls inside lambdas and callable references',
    JSON.stringify(kotlinSiteNames))
  check(!kotlinSiteNames.includes('runAll') && !kotlinSiteNames.includes('class'),
    'Kotlin declarations and ::class are not call candidates', JSON.stringify(kotlinSiteNames))
  const runWithSite = kotlinSites.find((site) => site.name === 'runWith')
  check(runWithSite?.position.line === 3
    && runWithSite?.position.character === kotlinCallLines[3].indexOf('runWith'),
    'a trailing-lambda call keeps the name position', JSON.stringify(runWithSite))
  const kotlinAdapter = siteApi.ideChainLanguageAdapterOf('src/Demo.kt')
  const kotlinBodyLines = [
    'fun greet(name: String): String = prefix + name',
    'fun withDefault(name: String, prefix: String = "Hi"): String = prefix + name',
    'fun block(name: String): String { return name }',
    'fun abstractGreet(name: String): String',
  ]
  check(kotlinAdapter.hasExpressionBody(kotlinBodyLines, 0) === true
    && kotlinAdapter.hasExpressionBody(kotlinBodyLines, 1) === true
    && kotlinAdapter.hasExpressionBody(kotlinBodyLines, 2) === false
    && kotlinAdapter.hasExpressionBody(kotlinBodyLines, 3) === false,
    'Kotlin expression bodies are distinguished from block bodies and interface signatures')
  const jsDecls = new Function([
    sourceFunction('ideLangOf', '10-core.js'),
    sourceFunction('ideDeclarations', '30-code.js'),
    sourceFunction('ideJavaFallbacksApply', '65-lsp.js'),
    sourceFunction('ideChainCodeLines', '66-callchain.js'),
    wordsSource,
    sourceFunction('ideJsDeclarations', '66-callchain.js'),
    sourceFunction('ideChainGenericAdapter', '66-callchain.js'),
    sourceFunction('ideChainJsAdapter', '66-callchain.js'),
    sourceFunction('ideChainLanguageAdapterOf', '66-callchain.js'),
    sourceFunction('ideEnclosingDeclaration', '66-callchain.js'),
    sourceFunction('ideChainDeclaresAt', '66-callchain.js'),
    'return { ideJsDeclarations, ideEnclosingDeclaration, ideChainDeclaresAt, ideChainLanguageAdapterOf }',
  ].join('\n'))()
  const jsFuncLines = [
    'function ideRequestBlame(store, tab, done, options = {}) {',
    '  const state = store.state',
    '  void ideBlameQuery(state.rootPath, tab.path)',
    '}',
    '',
    'const prune = (a) => {',
    '  helper()',
    '}',
  ]
  check(jsDecls.ideJsDeclarations(jsFuncLines, 0, jsFuncLines.length).map((entry) => entry.name).join(',') === 'ideRequestBlame,prune',
    'function declarations and const arrow functions are recognised as JS declarations',
    JSON.stringify(jsDecls.ideJsDeclarations(jsFuncLines, 0, jsFuncLines.length)))
  check(jsDecls.ideEnclosingDeclaration(jsFuncLines, 3, 'src/30-code.js')?.name === 'ideRequestBlame'
    && jsDecls.ideEnclosingDeclaration(jsFuncLines, 7, 'src/30-code.js')?.name === 'prune',
    'a JS call line is attributed to the enclosing JS function, not to a fallback file node')
  check(jsDecls.ideChainDeclaresAt(jsFuncLines, 1, 'src/30-code.js') === true
    && jsDecls.ideChainDeclaresAt(jsFuncLines, 3, 'src/30-code.js') === false,
    'a JS function declaration is filtered as a declaration while `void foo()` stays a caller')
  const inlineArrowLines = [
    'function outer() {',
    '  const onFocus = () => ideRequestBlame(store, tab, bump, { force: true })',
    '}',
  ]
  check(jsDecls.ideChainDeclaresAt(inlineArrowLines, 2, 'src/30-code.js', 'ideRequestBlame') === false
    && jsDecls.ideChainDeclaresAt(inlineArrowLines, 2, 'src/30-code.js', 'onFocus') === true,
    'a one-line arrow declaration is not treated as a declaration of the function it calls')
  check(jsDecls.ideChainLanguageAdapterOf('src/30-code.js').enclosing(inlineArrowLines, 3)?.name === 'onFocus',
    'an inline arrow call belongs to the arrow function declared on the same line')

  const calleeApi = new Function('lsp', 'outline', [
    "const IDE_ENCLOSING_KINDS = new Set(['method', 'constructor', 'initializer', 'field', 'function', 'constant'])",
    'const ideSymbolsOf = async () => outline',
    'const ideLspQuery = async (payload) => lsp(payload)',
    'const ideLspDefinitionBatch = async (store, tabPath, positions) => Promise.all(positions.map(async (position) => { try { const answer = await ideLspQuery({ operation: "goToDefinition", path: tabPath, position }); return { locations: answer?.locations ?? [] }; } catch (error) { return { failed: true }; } }))',
    'const ideLspPayload = (store, operation, path, position) => ({ operation, path, position })',
    constLine('IDE_CHAIN_MAP_CALLEES'),
    constLine('IDE_CHAIN_MAP_CALLS'),
    wordsSource,
    sourceFunction('ideLangOf', '10-core.js'),
    sourceFunction('ideJavaFallbacksApply', '65-lsp.js'),
    sourceFunction('ideRegexEscape', '65-lsp.js'),
    sourceFunction('ideTextualIsDeclaration', '65-lsp.js'),
    sourceFunction('ideEnclosingSymbolOf', '65-lsp.js'),
    sourceFunction('ideAccessorProperty', '65-lsp.js'),
    sourceFunction('ideIsFieldDeclaration', '65-lsp.js'),
    sourceFunction('ideParenIndex', '65-lsp.js'),
    sourceFunction('ideArityAt', '65-lsp.js'),
    sourceFunction('ideChainCodeLines', '66-callchain.js'),
    sourceFunction('ideChainPropertyAccessor', '66-callchain.js'),
    sourceFunction('ideChainJavaAccessorBody', '66-callchain.js'),
    sourceFunction('ideChainJavaPropertyAccessor', '66-callchain.js'),
    sourceFunction('ideChainCallCandidates', '66-callchain.js'),
    sourceFunction('ideChainCallSites', '66-callchain.js'),
    sourceFunction('ideJsDeclarations', '66-callchain.js'),
    sourceFunction('ideChainJsCallSites', '66-callchain.js'),
    sourceFunction('ideChainGenericAdapter', '66-callchain.js'),
    sourceFunction('ideChainJavaAdapter', '66-callchain.js'),
    sourceFunction('ideChainJsAdapter', '66-callchain.js'),
    sourceFunction('ideKotlinDeclarations', '66-callchain.js'),
    sourceFunction('ideKotlinSameFileCalleeOf', '66-callchain.js'),
    sourceFunction('ideChainKotlinCallSites', '66-callchain.js'),
    sourceFunction('ideChainKotlinTrailingLambdaCandidates', '66-callchain.js'),
    sourceFunction('ideKotlinHasExpressionBody', '66-callchain.js'),
    sourceFunction('ideChainKotlinAdapter', '66-callchain.js'),
    sourceFunction('ideChainLanguageAdapterOf', '66-callchain.js'),
    sourceFunction('ideChainBodyRange', '66-callchain.js'),
    sourceFunction('ideChainMethodReferenceCandidates', '66-callchain.js'),
    `async ${sourceFunction('ideChainImplementationCalleesOf', '66-callchain.js')}`,
    `async ${sourceFunction('ideChainCalleesOf', '66-callchain.js')}`,
    'return ideChainCalleesOf',
  ].join('\n'))
  const asked = []
  const target = 'src/ReconBillServiceImpl.java'
  const root = { name: 'confirmByPlatform', path: target, line: 2, position: { line: 1, character: 21 } }
  const store = {
    getState: () => ({ rootPath: '/ws' }),
    readLines: async (path) => (path === target ? bodyLines : []),
  }
  const answer = (payload) => {
    asked.push(payload)
    if (payload.position.line === 7 || payload.position.line === 11) return { locations: [{ path: target, line: 40, character: 8 }] }
    if (payload.position.line === 8) return { locations: [{ path: target, line: 50, character: 8 }] }
    if (payload.position.line === 9) return { locations: [{ path: target, line: 2, character: 21 }] }
    return { locations: [] }
  }
  const outline = {
    ok: true,
    symbols: [{ name: 'confirmByPlatform', kind: 'method', startLine: 1, endLine: 12, selectionLine: 1 }],
  }
  const callees = await calleeApi(answer, outline)(store, root)
  check(callees.callees.map((entry) => entry.name).join(',') === 'requireBill,confirm',
    'callees resolve through goToDefinition: duplicates and self-calls are dropped',
    JSON.stringify(callees.callees))
  check(callees.callees[0].path === target && callees.callees[0].line === 40
    && callees.callees[1].line === 50
    && callees.callees[0].callSite?.path === target
    && callees.callees[0].callSite?.line === 8
    && callees.callees[0].callSite?.character === bodyLines[7].indexOf('requireBill')
    && callees.callees[1].callSite?.line === 9,
    'a callee keeps its declaration location and the call-site line inside the current method',
    JSON.stringify(callees.callees))
  check(callees.callees[0].position?.line === 39 && callees.callees[0].position?.character === 8,
    'a callee also keeps its declaration position for expanding its own body',
    JSON.stringify(callees.callees[0].position))
  check(callees.missed === 1, 'a call with no definition is counted as unresolved', String(callees.missed))
  check(callees.missedCalls?.length === 1 && callees.missedCalls[0].name === 'nobody'
    && callees.missedCalls[0].path === target && callees.missedCalls[0].line === 11,
    'an unresolved call keeps its name and call-site line for the details list',
    JSON.stringify(callees.missedCalls))
  check(asked.length === 5 && asked.every((payload) => payload.operation === 'goToDefinition'),
    'every call expression gets its own definition query', String(asked.length))
  check(asked[0]?.position?.character === bodyLines[7].indexOf('requireBill'),
    'the query points at the method name, not the call paren', JSON.stringify(asked[0]))
  const fallback = await calleeApi(answer, { ok: false })(store, root)
  check(fallback.callees.length === 2, 'without a symbols outline the brace range still finds callees', JSON.stringify(fallback.callees))
  let inFlight = 0
  let peak = 0
  const concurrent = await calleeApi(async () => {
    inFlight += 1
    peak = Math.max(peak, inFlight)
    await new Promise((resolve) => setTimeout(resolve, 5))
    inFlight -= 1
    return { locations: [] }
  }, outline)(store, root)
  check(peak > 1 && peak <= 8 && concurrent.missed === 5,
    'callee definitions are queried in bounded parallel batches while missed counts stay intact',
    JSON.stringify({ peak, missed: concurrent.missed }))
  const lazyReads = []
  const lazyResult = await calleeApi((payload) => (payload.position.line === 7
    ? { locations: [{ path: 'src/Other.java', line: 30, character: 8 }] }
    : { locations: [] }), outline)({
    getState: () => ({ rootPath: '/ws' }),
    readLines: async (path) => {
      lazyReads.push(path)
      return path === target ? bodyLines : []
    },
  }, root)
  check(lazyResult.callees.length === 1
    && lazyReads.filter((path) => path === 'src/Other.java').length === 0,
    'a resolved call whose name cannot be an accessor does not read the target file',
    JSON.stringify(lazyReads))

  const jsLines = [
    'function ideRequestBlame(store, tab, done, options = {}) {',
    '  const state = store.getState()',
    '  ideVisionPruneCache(ideBlames, key)',
    '  const id = `${key}|blame`',
    '  void ideBlameQuery(state.rootPath, tab.path)',
    '}',
  ]
  const jsRoot = { name: 'ideRequestBlame', path: 'src/30-code.js', line: 1, position: { line: 0, character: 6 } }
  const jsAnswer = (payload) => {
    if (payload.position.line === 2) return { locations: [{ path: 'src/vision.js', line: 50, character: 8 }] }
    if (payload.position.line === 4) return { locations: [{ path: 'src/blame.js', line: 70, character: 8 }] }
    return { locations: [] }
  }
  const jsCallees = await calleeApi(jsAnswer, { ok: false })(
    { getState: () => ({ rootPath: '/ws' }), readLines: async () => jsLines },
    jsRoot,
  )
  check(jsCallees.callees.map((entry) => entry.name).join(',') === 'ideVisionPruneCache,ideBlameQuery',
    'a JS function with a default object parameter still finds both calls in its body',
    JSON.stringify(jsCallees.callees))
  check(jsCallees.callees[0]?.callSite?.line === 3 && jsCallees.callees[1]?.callSite?.line === 5,
    'JS callees carry the call-site lines inside the function body', JSON.stringify(jsCallees.callees))

  const wideLines = ['public class Wide {', '    public void root() {']
  for (let index = 0; index < 18; index += 1) wideLines.push(`        m${index}();`)
  wideLines.push('    }', '}')
  const wideRoot = { name: 'root', path: 'src/Wide.java', line: 2, position: { line: 1, character: 16 } }
  const wideStore = {
    getState: () => ({ rootPath: '/ws' }),
    readLines: async () => wideLines,
  }
  const wideAnswer = (payload) => {
    const index = payload.position.line - 2
    if (index < 0 || index >= 18) return { locations: [] }
    return { locations: [{ path: 'src/Wide.java', line: 100 + index, character: 8 }] }
  }
  const wide = await calleeApi(wideAnswer, {
    ok: true,
    symbols: [{ name: 'root', kind: 'method', startLine: 1, endLine: 20, selectionLine: 1 }],
  })(wideStore, wideRoot)
  check(wide.callees.length === 18 && wide.truncated === false,
    'a method with 18 callees lists all of them — the old 12-node display cap is gone', String(wide.callees.length))

  const interfaceLines = [
    'public interface OrderService {',
    '    void manufacturingOrderCreate(String msg);',
    '}',
  ]
  const implementationLines = [
    'public class OrderServiceImpl implements OrderService {',
    '    @Override',
    '    public void manufacturingOrderCreate(String msg) {',
    '        helperOne(msg);',
    '        helperTwo(msg);',
    '    }',
    '    private void helperOne(String msg) {}',
    '    private void helperTwo(String msg) {}',
    '}',
  ]
  const interfaceAsked = []
  const interfaceStore = {
    getState: () => ({ rootPath: '/ws' }),
    readLines: async (path) => path === 'src/OrderServiceImpl.java' ? implementationLines : interfaceLines,
  }
  const interfaceAnswer = (payload) => {
    interfaceAsked.push(payload)
    if (payload.operation === 'goToImplementation') {
      return { locations: [{ path: 'src/OrderServiceImpl.java', line: 3, character: 16 }] }
    }
    if (payload.position.line === 3) return { locations: [{ path: 'src/OrderServiceImpl.java', line: 7, character: 16 }] }
    if (payload.position.line === 4) return { locations: [{ path: 'src/OrderServiceImpl.java', line: 8, character: 16 }] }
    return { locations: [] }
  }
  const interfaceResult = await calleeApi(interfaceAnswer, { ok: false })(interfaceStore, {
    name: 'manufacturingOrderCreate',
    path: 'src/OrderService.java',
    line: 2,
    position: { line: 1, character: 9 },
  })
  check(interfaceResult.callees.map((entry) => entry.name).join(',') === 'helperOne,helperTwo',
    'expanding a bodyless interface method scans its implementation instead of reporting none',
    JSON.stringify(interfaceResult.callees))
  check(interfaceAsked.filter((payload) => payload.operation === 'goToImplementation').length === 1
    && interfaceAsked.find((payload) => payload.operation === 'goToImplementation')?.position?.character === 9,
    'the implementation query points at the interface method name')
  check(interfaceResult.callees.every((entry) => entry.callSite?.path === 'src/OrderServiceImpl.java')
    && interfaceResult.callees[0]?.callSite?.line === 4,
    'callees found through an implementation keep their call-site lines in the implementation')

  const tsInterfaceLines = [
    'interface Greeter {',
    '  greet(name: string): void',
    '}',
  ]
  const tsImplementationLines = [
    'class GreeterImpl implements Greeter {',
    '  greet(name: string): void {',
    '    this.helperOne(name)',
    '  }',
    '  private helperOne(name: string): void {}',
    '}',
  ]
  const tsInterfaceAnswer = (payload) => {
    if (payload.operation === 'goToImplementation') {
      return { locations: [{ path: 'src/greeter-impl.ts', line: 2, character: 2 }] }
    }
    if (payload.position.line === 2) return { locations: [{ path: 'src/greeter-impl.ts', line: 5, character: 10 }] }
    return { locations: [] }
  }
  const tsInterfaceResult = await calleeApi(tsInterfaceAnswer, { ok: false })({
    getState: () => ({ rootPath: '/ws' }),
    readLines: async (path) => path === 'src/greeter-impl.ts' ? tsImplementationLines : tsInterfaceLines,
  }, {
    name: 'greet',
    path: 'src/greeter.ts',
    line: 2,
    position: { line: 1, character: 2 },
  })
  check(tsInterfaceResult.callees.map((entry) => entry.name).join(',') === 'helperOne',
    'the same implementation fallback works for a TS interface without a semicolon',
    JSON.stringify(tsInterfaceResult.callees))

  {
    const kotlinTarget = 'src/main/kotlin/demo/FileExportUtils.kt'
    const kotlinCalleeLines = [
      'package demo',
      'class FileExportUtils {',
      '    fun exportExcelEntity() {',
      '        writeOutputStream(response, fileName) { os ->',
      '            os.close()',
      '        }',
      '    }',
      '    fun writeOutputStream(response: Any, fileName: String, consumer: (Any) -> Unit) {',
      '    }',
      '}',
    ]
    const kotlinCallees = await calleeApi(async () => ({ locations: [] }), { ok: false })({
      getState: () => ({ rootPath: '/ws' }),
      readLines: async (path) => path === kotlinTarget ? kotlinCalleeLines : [],
    }, {
      name: 'exportExcelEntity',
      path: kotlinTarget,
      line: 3,
      position: { line: 2, character: 8 },
    })
    check(kotlinCallees.callees.length === 1
      && kotlinCallees.callees[0].name === 'writeOutputStream'
      && kotlinCallees.callees[0].path === kotlinTarget
      && kotlinCallees.callees[0].line === 8,
      'a Kotlin call missed by the language server falls back to its unique same-file declaration',
      JSON.stringify(kotlinCallees.callees))
    check(kotlinCallees.missed === 1 && kotlinCallees.missedCalls?.[0]?.name === 'close',
      'a qualified Kotlin call without a definition stays in the unresolved list',
      JSON.stringify(kotlinCallees.missedCalls))
  }

  const accessorDtoLines = [
    'public class Dto {',
    '    private String name;',
    '    public String getName() {',
    '        return name;',
    '    }',
    '    public void setName(String name) {',
    '        this.name = name;',
    '    }',
    '    public Object get() {',
    '        return name;',
    '    }',
    '    public void compute() {',
    '    }',
    '    public String getSizeByOrderId() {',
    '        return orderRepository.countByOrderId();',
    '    }',
    '    public String getDetailByManufacturingOrderId() {',
    '        return orderRepository.detailByOrderId();',
    '    }',
    '    public void setFlag(boolean flag) {',
    '        if (flag) {',
    '            this.enabled = true;',
    '        }',
    '    }',
    '}',
  ]
  const accessorOf = new Function([
    sourceFunction('ideLangOf', '10-core.js'),
    sourceFunction('ideJavaFallbacksApply', '65-lsp.js'),
    sourceFunction('ideChainCodeLines', '66-callchain.js'),
    sourceFunction('ideChainBodyRange', '66-callchain.js'),
    sourceFunction('ideChainPropertyAccessor', '66-callchain.js'),
    sourceFunction('ideChainJavaAccessorBody', '66-callchain.js'),
    sourceFunction('ideChainJavaPropertyAccessor', '66-callchain.js'),
    sourceFunction('ideRegexEscape', '65-lsp.js'),
    sourceFunction('ideAccessorProperty', '65-lsp.js'),
    sourceFunction('ideIsFieldDeclaration', '65-lsp.js'),
    sourceFunction('ideChainGenericAdapter', '66-callchain.js'),
    sourceFunction('ideChainJavaAdapter', '66-callchain.js'),
    sourceFunction('ideChainJsAdapter', '66-callchain.js'),
    sourceFunction('ideChainKotlinAdapter', '66-callchain.js'),
    sourceFunction('ideChainLanguageAdapterOf', '66-callchain.js'),
    'return ideChainPropertyAccessor',
  ].join('\n'))()
  const accessorDecl = (lines, name) => ({
    name,
    index: lines.findIndex((line) => new RegExp(`\\b${name}\\s*\\(`).test(line)),
  })
  const dtoDecl = (name) => accessorDecl(accessorDtoLines, name)
  check(accessorOf(accessorDtoLines, dtoDecl('getName'), 'src/Dto.java') === true
    && accessorOf(accessorDtoLines, dtoDecl('setName'), 'src/Dto.java') === true,
    'a Java method whose body is only a field return or assignment is a property accessor')
  check(accessorOf(accessorDtoLines, dtoDecl('getSizeByOrderId'), 'src/Dto.java') === false
    && accessorOf(accessorDtoLines, dtoDecl('getDetailByManufacturingOrderId'), 'src/Dto.java') === false,
    'a no-arg getXxx whose body performs a query is not a property accessor')
  check(accessorOf(accessorDtoLines, dtoDecl('setFlag'), 'src/Dto.java') === false,
    'a setter-shaped method with a real conditional body is not filtered')
  check(accessorOf(accessorDtoLines, dtoDecl('getName'), 'src/Dto.ts') === false
    && accessorOf(accessorDtoLines, dtoDecl('getName'), 'src/Dto.kt') === false
    && accessorOf(accessorDtoLines, dtoDecl('getName'), '#jar#com.x.Dto') === true,
    'the accessor body rule applies only to Java / jar sources')
  const accessorInterfaceLines = [
    'public interface OrderQuery {',
    '    String getName();',
    '}',
  ]
  check(accessorOf(accessorInterfaceLines, { name: 'getName', index: 1 }, 'src/OrderQuery.java') === false,
    'a bodyless interface getter is not filtered as a property accessor')
  const lombokLines = [
    'public class LombokOrder {',
    '    private String amount;',
    '    private boolean active;',
    '}',
  ]
  check(accessorOf(lombokLines, { name: 'getAmount', index: 1 }, 'src/LombokOrder.java') === true
    && accessorOf(lombokLines, { name: 'setAmount', index: 1 }, 'src/LombokOrder.java') === true
    && accessorOf(lombokLines, { name: 'isActive', index: 2 }, 'src/LombokOrder.java') === true
    && accessorOf(lombokLines, { name: 'getMissing', index: 1 }, 'src/LombokOrder.java') === false,
    'a Lombok accessor call resolves to its matching field and is filtered')

  const accessorLines = [
    'public class AccessorDemo {',
    '    public void run(Dto dto) {',
    '        dto.getName();',
    '        dto.setName("x");',
    '        dto.get();',
    '        dto.compute();',
    '        dto.getSizeByOrderId();',
    '        dto.getDetailByManufacturingOrderId();',
    '    }',
    '}',
  ]
  const accessorCallNames = ['getName', 'setName', 'get', 'compute', 'getSizeByOrderId', 'getDetailByManufacturingOrderId']
  const accessorAsked = []
  const accessorResult = await calleeApi((payload) => {
    accessorAsked.push(payload.position.line)
    const targetName = accessorCallNames[payload.position.line - 2]
    const targetLine = accessorDecl(accessorDtoLines, targetName).index + 1
    return { locations: [{ path: 'src/Dto.java', line: targetLine, character: 8 }] }
  }, { ok: false })(
    {
      getState: () => ({ rootPath: '/ws' }),
      readLines: async (path) => path === 'src/Dto.java' ? accessorDtoLines : accessorLines,
    },
    { name: 'run', path: 'src/AccessorDemo.java', line: 2, position: { line: 1, character: 16 } },
  )
  check(accessorResult.callees.map((entry) => entry.name).join(',')
    === 'get,compute,getSizeByOrderId,getDetailByManufacturingOrderId',
    'a Java chain drops simple field accessors but keeps no-arg get-by-order query methods',
    JSON.stringify(accessorResult.callees.map((entry) => entry.name)))
  check(accessorAsked.join(',') === '2,3,4,5,6,7',
    'every candidate is resolved before the implementation decides whether it is an accessor',
    JSON.stringify(accessorAsked))

  const centerOf = new Function(`${sourceFunction('ideChainCenterOf', '66-callchain.js')}\nreturn ideChainCenterOf`)()
  const clicked = { name: 'confirmByPlatform', path: 'src/ReconBillWebApiTest.java', line: 20, position: { line: 19, character: 15 } }
  const atCall = centerOf(clicked, 'confirmByPlatform', [{ path: 'src/ReconBillServiceImpl.java', line: 5, character: 8 }], false)
  check(atCall.root.path === 'src/ReconBillServiceImpl.java' && atCall.root.line === 5
    && atCall.root.position.line === 4 && atCall.root.position.character === 8
    && atCall.canScanBody === true && atCall.unresolved === false,
    'clicking a call site centres the map on the declaration it resolves to, not the enclosing test method',
    JSON.stringify(atCall))
  const atDeclaration = centerOf(clicked, 'confirmByPlatform', [], true)
  check(atDeclaration.root === clicked && atDeclaration.canScanBody === true && atDeclaration.unresolved === false,
    'a declaration click still centres on itself without a definition hit', JSON.stringify(atDeclaration))
  const noDefinition = centerOf(clicked, 'confirmByPlatform', [], false)
  check(noDefinition.canScanBody === false && noDefinition.unresolved === true,
    'without a definition the enclosing method body is not mistaken for callees', JSON.stringify(noDefinition))

  const childrenOfApi = new Function('ideCallChain', 'ideChainCalleesOf', 'ideChainPropertyAccessor', [
    `async ${sourceFunction('ideChainChildrenOf', '66-callchain.js')}`,
    'return ideChainChildrenOf',
  ].join('\n'))
  const callerQueries = []
  const childrenOf = childrenOfApi(
    async (store, node, options) => {
      callerQueries.push({ node, options })
      return {
        children: [
          { name: 'up', path: 'U.java', line: 5, position: { line: 4, character: 2 }, callSite: { path: 'C1.java', line: 28 } },
          { name: 'getX', path: 'C1.java', line: 30, position: { line: 29, character: 2 } },
        ],
      }
    },
    async () => ({ callees: [] }),
    (name) => name === 'getX',
  )
  const c1 = { name: 'c1', path: 'C1.java', line: 10, position: { line: 9, character: 4 } }
  const callerKids = await childrenOf({}, c1, 'callers')
  check(callerKids.length === 2 && callerKids[0].name === 'up' && callerKids[0].position?.line === 4
    && callerKids[0].callSite?.line === 28 && callerKids[1].name === 'getX',
    'asking for a node\'s callers passes through the filtered children produced by ideCallChain',
    JSON.stringify(callerKids))
  check(callerQueries.length === 1 && callerQueries[0].node.name === 'c1'
    && callerQueries[0].options?.levels === 1,
    'loading children queries only the clicked node, one level')

  const calleeQueries = []
  const calleeChildrenOf = childrenOfApi(
    async () => ({ children: [] }),
    async (store, node) => {
      calleeQueries.push(node)
      return {
        callees: [
          {
            name: 'down',
            path: 'D2.java',
            line: 7,
            position: { line: 6, character: 3 },
            callSite: { path: 'D1.java', line: 31 },
          },
        ],
      }
    },
    () => false,
  )
  const d1 = { name: 'd1', path: 'D1.java', line: 20 }
  const calleeKids = await calleeChildrenOf({}, d1, 'callees')
  check(calleeKids.length === 1 && calleeKids[0].name === 'down' && calleeKids[0].callSite?.line === 31
    && calleeKids[0].position?.line === 6
    && calleeQueries.length === 1 && calleeQueries[0].name === 'd1',
    'asking for a node\'s callees queries that node and returns its children', JSON.stringify(calleeKids))
  const emptyChildrenOf = childrenOfApi(
    async () => ({ children: [] }),
    async () => ({ callees: [] }),
    () => false,
  )
  const noneKids = await emptyChildrenOf({}, d1, 'callees')
  check(Array.isArray(noneKids) && noneKids.length === 0,
    'a leaf node returns an empty children array so the UI can show 无')

  const treeTools = new Function([
    sourceFunction('ideChainNodeAt', '66-callchain.js'),
    sourceFunction('ideChainUpdateNode', '66-callchain.js'),
    sourceFunction('ideChainCountTree', '66-callchain.js'),
    sourceFunction('ideChainLoadedCount', '66-callchain.js'),
    sourceFunction('ideChainLeafNode', '66-callchain.js'),
    'return { ideChainNodeAt, ideChainUpdateNode, ideChainCountTree, ideChainLoadedCount, ideChainLeafNode }',
  ].join('\n'))()
  const leafA = treeTools.ideChainLeafNode({ name: 'a', path: 'A.java', line: 1, position: { line: 0, character: 0 } })
  const leafB = treeTools.ideChainLeafNode({ name: 'b', path: 'B.java', line: 2 })
  const tree = [{ ...leafA, children: [leafB] }]
  check(treeTools.ideChainNodeAt(tree, [0, 0])?.name === 'b'
    && treeTools.ideChainNodeAt(tree, [0, 1]) === undefined
    && treeTools.ideChainNodeAt(tree, []) === undefined,
    'the node lookup follows the index path and rejects missing/empty paths')
  const opened = treeTools.ideChainUpdateNode(tree, [0], (node) => ({ ...node, loaded: true }))
  check(opened !== tree && opened[0].loaded === true && tree[0].loaded === false
    && opened[0].children === tree[0].children,
    'updating a node copies only the path and leaves untouched siblings shared')
  check(treeTools.ideChainUpdateNode(tree, [9], { name: 'x' }) === tree,
    'an invalid path leaves the tree unchanged')
  check(treeTools.ideChainCountTree(tree) === 2,
    'the column count includes loaded child nodes')
  check(treeTools.ideChainLoadedCount(tree) === 0 && treeTools.ideChainLoadedCount(opened) === 1,
    'opening a node (even a childless one) counts as a visible expansion for the scroll-to-edge effect')

  const curvePath = new Function(`${sourceFunction('ideChainCurvePath', '66-callchain.js')}\nreturn ideChainCurvePath`)()
  check(curvePath(100, 50, 180, 120) === 'M 100 50 C 140 50, 140 120, 180 120',
    'a branch uses a cubic Bezier from the parent edge to the child edge', curvePath(100, 50, 180, 120))
  check(curvePath(100, 50, 180, 50) === 'M 100 50 C 140 40, 140 60, 180 50'
    && curvePath(180, 60, 100, 60) === 'M 180 60 C 140 50, 140 70, 100 60',
    'aligned nodes still get a soft S curve, and the left side curves the other way')

  const callTarget = new Function(`${sourceFunction('ideChainCallTarget', '66-callchain.js')}\nreturn ideChainCallTarget`)()
  check(callTarget({ path: 'A.java', line: 10, callSite: { path: 'B.java', line: 206 } }).line === 206
    && callTarget({ path: 'A.java', line: 10, callSite: { path: 'B.java', line: 206 } }).path === 'B.java'
    && callTarget({ path: 'A.java', line: 10 }).line === 10
    && callTarget({ path: 'A.java', line: 10 }).path === 'A.java',
    'a card displays and jumps to its call-site line, falling back to the declaration when no site exists')

  const wireSource = readFileSync(new URL('../src/client/30-code.js', import.meta.url), 'utf8')
  check(wireSource.includes('const showChainMap = async (name, position, event) =>'),
    'the method branch opens the mind-map loader')
  const centerAt = wireSource.indexOf('ideChainCenterOf(root, name, located, declaresHere)')
  const callersAt = wireSource.indexOf('ideCallChain(store, center, { levels: 1 })')
  const calleesAt = wireSource.indexOf('ideChainCalleesOf(store, center)')
  check(centerAt >= 0 && callersAt > centerAt && calleesAt > centerAt,
    'both sides are queried from the declaration the click resolved to')
  check(!wireSource.includes('ideChainPropertyAccessor('),
    'the left side no longer re-filters callers after ideCallChain has already classified accessors')
  check(wireSource.includes('ideLspDefinition(store, tab.path, position, name, undefined, { implementationFallback: declaresHere })'),
    'the click is resolved through goToDefinition before the chain is built')
  check(wireSource.includes('const expandChainNode = async (side, path) =>')
    && wireSource.includes('ideChainChildrenOf(store, node, side)')
    && wireSource.includes('ideChainUpdateNode(current[side], path')
    && wireSource.includes('ideChainLeafNode'),
    'each node expands by its own index path through one-level children lookup')
  check(wireSource.includes('ancestors.has(`${child.path}:${child.line}`)'),
    'children on the current ancestor path are filtered out, so a call cycle cannot load forever')
  check(wireSource.includes('onExpand: (side, path) => void expandChainNode(side, path)'),
    'the mind map receives the per-node expand handler')
  check(!wireSource.includes('ideChainExpandLevel') && !wireSource.includes('callerLevels'),
    'the one-click expand-all layer list is gone')
  check(wireSource.includes("popup.kind === 'chainmap'"), 'the mind map has its own popup branch')
  check(!wireSource.includes("showUsages(name, position, event, { tree: true, chainOnly: true })"),
    'a method no longer opens the old usage tree from the chain gesture')
  const cssSource = readFileSync(new URL('../src/client/00-css.js', import.meta.url), 'utf8')
  check(cssSource.includes('.iw-cmap-stage') && cssSource.includes('.iw-cmap-top')
    && cssSource.includes('.iw-cmap-branch') && cssSource.includes('.iw-cmap-children')
    && cssSource.includes('.iw-cmap-branch.left { flex-direction: row-reverse; }')
    && cssSource.includes('.iw-cmap-edges')
    && !cssSource.includes('iw-cmap-children.left::after') && !cssSource.includes('iw-cmap-node::after'),
    'children stay in an outward column and the old straight pseudo-element lines are gone')
  const chainSource = readFileSync(new URL('../src/client/66-callchain.js', import.meta.url), 'utf8')
  check(chainSource.includes('function IdeChainMapNode')
    && chainSource.includes('h(IdeChainMapNode')
    && chainSource.includes("onExpand(side === 'left' ? 'callers' : 'callees', path)")
    && chainSource.includes("side === 'left' ? [arrow, card] : [card, arrow]"),
    'every node row owns its own expander on the outer edge of the card')
  check(chainSource.includes("className: 'iw-cmap-spinner'")
    && chainSource.includes("'aria-busy': busy ? 'true' : 'false'")
    && chainSource.includes("busy ? ' loading' : ''")
    && cssSource.includes('.iw-cmap-arrow.loading:disabled')
    && cssSource.includes('.iw-cmap-spinner')
    && cssSource.includes('animation: iw-cmap-spin 0.75s linear infinite')
    && cssSource.includes('@keyframes iw-cmap-spin')
    && cssSource.includes('@media (prefers-reduced-motion: reduce)'),
    'a loading expander disables itself and shows a spinning icon instead of the arrow glyph')
  check(chainSource.includes("className: 'iw-cmap-missed'")
    && chainSource.includes("className: 'iw-cmap-missed-list'")
    && chainSource.includes("className: 'iw-cmap-missed-item'")
    && chainSource.includes('onClick: () => onPick(call.path, call.line)')
    && wireSource.includes('calleesMissedCalls:')
    && cssSource.includes('.iw-cmap-missed summary')
    && cssSource.includes('.iw-cmap-missed-list'),
    'the unresolved count opens a list of call names and call-site lines')
  check(chainSource.includes("const { path: targetPath, line: targetLine } = ideChainCallTarget(node)")
    && chainSource.includes("className: 'iw-cmap-line'")
    && chainSource.includes('onClick: () => onPick(targetPath, targetLine)'),
    'each card shows its call-site line and navigates to that line when clicked')
  check(chainSource.includes('function ideChainLanguageAdapterOf(path)')
    && chainSource.includes('const adapter = ideChainLanguageAdapterOf(path)')
    && chainSource.includes('adapter.isDeclarationLine(lines, line, name)')
    && chainSource.includes('const declaration = adapter.enclosing(lines, line + 1)'),
    'caller attribution resolves one language adapter and asks its declaration methods')
  check(chainSource.includes('const adapter = ideChainLanguageAdapterOf(root.path)')
    && chainSource.includes('const calls = adapter.callSites(lines, range.from, range.to)')
    && chainSource.includes('ideChainLanguageAdapterOf(path).isPropertyAccessor(lines, declaration)'),
    'callee candidate filtering and the accessor classifier also go through the adapter')
  check(chainSource.includes("if (ideChainPropertyAccessor(lines, declaration, path)) return 'accessor'")
    && chainSource.includes("caller === 'declaration' || caller === 'accessor'")
    && chainSource.includes('function ideChainJavaAccessorBody')
    && chainSource.includes('function ideChainJavaPropertyAccessor'),
    'caller and callee accessors are both filtered by the method-body classifier')
  const lspSource = readFileSync(new URL('../src/client/65-lsp.js', import.meta.url), 'utf8')
  const hostBatchSource = readFileSync(new URL('../index.js', import.meta.url), 'utf8')
  check(chainSource.includes('ideLspDefinitionBatch(store, root.path, calls.slice(0, callsLimit)')
    && chainSource.includes('preloaded === null ? 8 : callsLimit')
    && lspSource.includes('async function ideLspDefinitionBatch')
    && hostBatchSource.includes('async function queryDefinitionBatch')
    && hostBatchSource.includes('service.definition({ textDocument: { uri }, position })'),
    'Java callees use one Host batch definition request so dsh-lsp-java shares one index refresh')
  check(chainSource.includes('function ideChainCurvePath')
    && chainSource.includes("className: 'iw-cmap-edges'")
    && chainSource.includes('strokeWidth: 1.5'),
    'the popup overlays an SVG path layer built from cubic Bezier segments')
  check(chainSource.includes('counts.callers > previous.callers')
    && chainSource.includes('body.scrollLeft = body.scrollWidth'),
    'after an expansion the viewport moves to the corresponding side end')
  check(!chainSource.includes('\u25be'),
    'an expanded node never turns into a collapse arrow')
  check(cssSource.includes('.iw-cmap-current') && cssSource.includes('--dsw-alias-brand-primary')
    && cssSource.includes('var(--dsw-alias-bg-layer-2'), 'the map follows the workspace theme tokens')
  check(cssSource.includes('.iw-cmap-line'), 'the call-site line has its own muted, tabular-numeral style')
  const bundleText = readFileSync(new URL('../client.js', import.meta.url), 'utf8')
  check(bundleText.includes('IdeChainMapPopup') && bundleText.includes('ideChainCalleesOf'),
    'the mind map and its callee resolver are in the built bundle')
  const zh = JSON.parse(readFileSync(new URL('../locale/zh.json', import.meta.url), 'utf8'))
  check(zh.chainMapCallers === '调用方' && zh.chainMapCallees === '被调用方'
    && zh.chainMapEmptyCallers === '无' && zh.chainMapNone === '无',
    'the columns are labelled callers / callees and an exhausted direction reads 无')
  check(zh.chainMapLoadCallers === '继续加载调用方' && zh.chainMapLoadCallees === '继续加载被调用方',
    'the arrow buttons name what they load')
  check(!('chainMapCollapse' in zh),
    'the collapse label was removed with the collapse control')
}

// ---- shortcuts are the plugin's own -----------------------------------------
{
  // 一条也不注册进 DSH 的目录：DSH 的「编辑快捷键」弹窗里不应出现本插件
  check(mode.record.shortcuts.length === 0, 'no shortcut reaches DSH\'s catalog', String(mode.record.shortcuts.length))

  const names = mode.record.registrations.map((entry) => entry.name)
  check(names.includes('settings.section'), 'the shortcuts live in the plugin\'s own settings section', names.join(','))
  const row = mode.record.registrations
    .filter((entry) => entry.name === 'settings.section')
    .find((entry) => String(entry.id ?? '') === 'dsh-ide-window')
  check(row !== undefined, 'the row is namespaced', String(row?.id))
  const injected = row?.inject?.() ?? {}
  check(typeof injected.onRecord === 'function' && typeof injected.onReset === 'function',
    'the row can record and reset a binding')
  check(injected.platform === 'macos' || injected.platform === 'windows' || injected.platform === 'linux',
    'the row knows the platform', String(injected.platform))
}

check(!modeLog.some((entry) => entry[0] === 'openTab'), 'open never opens a right-column tab', JSON.stringify(modeLog.filter((entry) => entry[0] === 'openTab')))
check(!modeLog.some((entry) => entry[0] === 'toggleExpanded'), 'open never expands the right column')

// A reference opened elsewhere now routes here: the claiming body forwards the
// address and its line to the right-Sidebar code workspace, closes its own tab
// and never steals the main column.
// The claim is per registration, so the one that matters here is this
// context's own definition.
const modeFileType = mode.record.chatTypes.find((entry) => entry.id === 'dsh-ide-window:file')
check(modeFileType.canOpen(claimAddress) === true, 'the file claim turns on once the workspace is used')
check(modeFileType.canOpen('dsh-resource://file/session/session-1/assets/logo.png') === false, 'images still keep their own viewer')
check(modeFileType.canOpen('dsh-resource://file/session/session-1/README.md') === false, 'markdown keeps its rendered preview')
check(modeFileType.canOpen('dsh-resource://file/session/session-1/report.html') === false, 'html keeps its rendered preview')
check(modeFileType.canOpen('dsh-resource://file/session/session-1/data.csv') === false, 'csv keeps its own viewer')
check(modeFileType.canOpen('dsh-resource://file/session/session-1/src/App.ts') === true, 'source files are claimed')
// The toolbar toggle must actually gate the claim, since the band outranks
// other viewers.
modeStore.setJumpEnabled(false)
check(modeFileType.canOpen(claimAddress) === false, 'the toolbar toggle gates the claim')
modeStore.setJumpEnabled(true)
check(modeFileType.canOpen(claimAddress) === true, 'the claim returns when the toggle is on again')
const fileBody = mode.record.registrations.find((entry) => entry.key === 'dsh-ide-window:file')
// The claiming tab exists in the real flow: the type was opened, then its body
// forwards and closes it. Model that by opening one first.
mode.ctx.sidebarRight.openTab('dsh-ide-window-file')
const claimTabId = mode.ctx.sidebarRight.tabsIn().at(-1)?.id
const selectedBeforeJump = mode.record.selected
const openTabsBeforeJump = modeLog.filter((entry) => entry[0] === 'openTab').length
fileBody.inject().jump(claimTabId, claimAddress, { line: 2 })
await tick()
const jumpedByReference = modeStore.getState()
const referenceOpens = modeLog.filter((entry) => entry[0] === 'openTab').slice(openTabsBeforeJump)
check(referenceOpens.length === 1 && referenceOpens[0][1] === 'dsh-ide-window-workspace',
  'a reference opens the sidebar code workspace tab', JSON.stringify(referenceOpens))
check(referenceOpens[0]?.[2]?.params?.path === 'src/App.ts' && referenceOpens[0]?.[2]?.params?.line === 2,
  'the reference path and line travel in the navigation params', JSON.stringify(referenceOpens[0]?.[2]))
check(mode.record.selected === selectedBeforeJump, 'a reference does not select the main code panel', String(mode.record.selected))
check(jumpedByReference.activePath === null, 'the main store is left to the sidebar tab body', String(jumpedByReference.activePath))
check(modeLog.some((entry) => entry[0] === 'close' && entry[1] === claimTabId), 'the claiming tab is closed again', String(claimTabId))
// The sidebar body's own effect performs the open using the navigation params.
const referenceOpen = modeStore.openAt(referenceOpens[0][2].params.path, referenceOpens[0][2].params.line)
check(referenceOpen === true && modeStore.getState().activePath === 'src/App.ts',
  'the sidebar body can open the file from the params', String(modeStore.getState().activePath))
check(modeStore.getState().tabs.find((entry) => entry.path === 'src/App.ts')?.reveal === 2,
  'the reference line is applied to the tab', JSON.stringify(modeStore.getState().tabs.find((entry) => entry.path === 'src/App.ts')))
const openTabsBeforeOutside = modeLog.filter((entry) => entry[0] === 'openTab').length
fileBody.inject().jump('tab-78', 'dsh-resource://file/absolute/etc/hosts', undefined)
check(modeStore.getState().activePath === 'src/App.ts', 'a path outside the workspace does not steal the editor')
check(modeLog.filter((entry) => entry[0] === 'openTab').length === openTabsBeforeOutside,
  'a path outside the workspace opens no sidebar workspace tab')

// The sidebar code workspace is its own page type; it never registers resource
// patterns and ships a body under its own id.
const sidebarWorkspaceType = mode.record.chatTypes.find((entry) => entry.id === 'dsh-ide-window:workspace')
check(sidebarWorkspaceType?.kind === 'dsh-ide-window-workspace' && (sidebarWorkspaceType?.patterns ?? []).length === 0,
  'the sidebar code workspace is a page type', JSON.stringify(sidebarWorkspaceType ?? null))
check(typeof sidebarWorkspaceType?.title === 'function', 'the sidebar workspace type carries a title')
const sidebarWorkspaceBody = mode.record.registrations.find((entry) => entry.key === 'dsh-ide-window:workspace')
check(typeof sidebarWorkspaceBody?.component === 'function', 'the sidebar workspace body is registered')
check(sidebarWorkspaceBody?.inject?.().store === modeStore, 'the body shares the panel store')
const sidebarSource = readFileSync(new URL('../src/client/61-sidebar-workspace.js', import.meta.url), 'utf8')
check(sidebarSource.includes('surface: \'sidebar\', onEnter: undefined')
  && sidebarSource.includes('store.openAt(path, line)'),
  'the body reuses the panel in sidebar mode and opens the navigation target')
const panelSourceText = readFileSync(new URL('../src/client/40-panel.js', import.meta.url), 'utf8')
check(panelSourceText.includes("sidebar ? 'iw-root iw-root--sidebar' : 'iw-root'")
  && panelSourceText.includes('treeOpen ? h(IdeTree')
  && panelSourceText.includes('sidebarGitWindowOpen === true'),
  'the sidebar surface has its own default-collapsed tree and Git window')

// The sidebar workspace starts with both panes collapsed and does not touch the
// main panel's layout preferences when they are toggled there.
const mainTreeBefore = modeStore.getState().treeVisible
const mainGitBefore = modeStore.getState().gitWindowOpen
modeStore.enterSidebarView()
check(modeStore.getState().sidebarViews === 1
  && modeStore.getState().sidebarTreeVisible === false
  && modeStore.getState().sidebarGitWindowOpen === false,
  'the sidebar workspace starts with the tree and Git window collapsed', JSON.stringify(modeStore.getState().sidebarGitWindowOpen))
modeStore.setSidebarTreeVisible(true)
modeStore.setSidebarGitWindowOpen(true)
check(modeStore.getState().sidebarTreeVisible === true && modeStore.getState().sidebarGitWindowOpen === true,
  'the sidebar panes can be expanded on demand')
check(modeStore.getState().treeVisible === mainTreeBefore && modeStore.getState().gitWindowOpen === mainGitBefore,
  'sidebar toggles leave the main panel preferences untouched')
modeStore.toggleSidebarGitWindow()
check(modeStore.getState().sidebarGitWindowOpen === false, 'the sidebar Git window toggles independently')
modeStore.leaveSidebarView()
check(modeStore.getState().sidebarViews === 0, 'leaving the sidebar workspace releases its mount count')
modeStore.setSidebarTreeVisible(false)
modeStore.setSidebarGitWindowOpen(false)

// The mount effect folds the navigation column and never re-selects.
const selectionsBeforeMount = mode.record.selected
const leave = mainInject.onEnter()
check(mode.record.sidebarToggles === 1, 'entering hides the navigation column', String(mode.record.sidebarToggles))
check(sandbox.document.documentElement.getAttribute('data-iw-code-open') === '1',
  '打开代码工作区时给外壳打标记（CSS 据此藏掉导航窄条）', String(sandbox.document.documentElement.getAttribute('data-iw-code-open')))
check(column.collapsed === true, 'the column really is collapsed after entering')
check(frameEl.style.gridTemplateColumns === '0px minmax(0px, 1fr) minmax(0px, 0px)',
  '进入时把收起态导航占的 56px 轨道也收掉（其余轨道原样保留）', frameEl.style.gridTemplateColumns)
check(mode.record.selected === selectionsBeforeMount, 'entering never re-selects a panel', String(mode.record.selected))
check(typeof mainInject.onEnter() === 'function', 'a repeated mount effect is a no-op cleanup')
mainInject.onEnter()()

leave()
// 还原是延后一拍的：切换面板时兄弟插件会在同一拍里认领中栏，先让出这一拍。
await tick()
check(mode.record.sidebarToggles === 2, 'leaving restores the navigation column', String(mode.record.sidebarToggles))
check(column.collapsed === false, 'the column really is expanded again after leaving')
check(sandbox.document.documentElement.getAttribute('data-iw-code-open') === null,
  '离开后撤掉标记，导航栏按原样显示', String(sandbox.document.documentElement.getAttribute('data-iw-code-open')))

// 换到另一个插件面板（数据窗口）时不能还原：它认领了中栏，导航栏继续收起。
const leaveForSibling = mainInject.onEnter()
check(mode.record.sidebarToggles === 3, 'entering again hides it', String(mode.record.sidebarToggles))
// 面板跑在 vm 沙箱里，认领标记也落在沙箱的 globalThis 上。
sandbox.__DSH_ACTIVE_PANEL__ = 'dsh-data-window:database'
leaveForSibling()
await tick()
check(mode.record.sidebarToggles === 3, 'switching to another plugin panel keeps the column folded', String(mode.record.sidebarToggles))
check(sandbox.__DSH_PANEL_SIDEBAR_FOLDED__ === true, 'the fold ledger survives the switch, so the sibling can hand it back', String(sandbox.__DSH_PANEL_SIDEBAR_FOLDED__))
sandbox.__DSH_ACTIVE_PANEL__ = ''
// 从兄弟面板回到本面板再回对话：栏一直收着（进场不再重复折叠），离开时才还原。
const leaveBack = mainInject.onEnter()
check(mode.record.sidebarToggles === 3, 'returning from a sibling panel does not fold twice', String(mode.record.sidebarToggles))
leaveBack()
await tick()
check(mode.record.sidebarToggles === 4, 'leaving to the conversation restores it again', String(mode.record.sidebarToggles))

// 用户本来就收着导航栏：进入照样收掉那条 56px 轨道，离开只还原轨道、不展开栏。
column.collapsed = true
sandbox.__DSH_PANEL_SIDEBAR_FOLDED__ = false
frameEl.style.gridTemplateColumns = '56px minmax(0px, 1fr) minmax(0px, 0px)'
const togglesBeforeAlready = mode.record.sidebarToggles
const leaveAlready = mainInject.onEnter()
check(frameEl.style.gridTemplateColumns.startsWith('0px '),
  '导航栏本来就收着时进入也收掉轨道', frameEl.style.gridTemplateColumns)
leaveAlready()
await tick()
check(mode.record.sidebarToggles === togglesBeforeAlready,
  '本来就收着时离开不展开导航栏', String(mode.record.sidebarToggles))
check(frameEl.style.gridTemplateColumns === '56px minmax(0px, 1fr) minmax(0px, 0px)',
  '离开后把 56px 轨道还回去', frameEl.style.gridTemplateColumns)
column.collapsed = false



// ---- narrow layout --------------------------------------------------------
// Below the shell's collapse breakpoint `toggleSidebar` flips the drawer, so
// folding the column there would later raise a drawer overlay over the
// conversation. The panel must leave the column alone.
sandbox.innerWidth = 900
const narrow = stubContext(stubRemote([]), [])
moduleExports.apply(narrow.ctx)
const narrowInject = narrow.record.registrations.find((entry) => entry.name === 'main').inject()
narrowInject.store.rememberSession('session-1')
narrowInject.store.setRoot('/tmp/workspace-only')
await tick()
const narrowLeave = narrowInject.onEnter()
check(narrow.record.sidebarToggles === undefined, 'a narrow layout never folds the navigation column', String(narrow.record.sidebarToggles))
narrowLeave()
check(narrow.record.sidebarToggles === undefined, 'a narrow layout never restores it either', String(narrow.record.sidebarToggles))
narrowInject.store.dispose()
sandbox.innerWidth = 1440

// ---- 默认收起侧边栏：关闭设置后进入工作区保持导航栏展开 ----------------------
{
  check(modeStore.getState().sidebarDefaultCollapsed === true, '侧边栏默认收起（默认开启）')
  check(column.collapsed === false, '这一步开始前导航栏是展开的')
  const togglesBeforeOff = mode.record.sidebarToggles ?? 0
  modeStore.setSidebarDefaultCollapsed(false)
  check(modeStore.getState().sidebarDefaultCollapsed === false, '设置可以关闭默认收起')
  const savedPrefs = JSON.parse(sandbox.localStorage.getItem('dsh-ide-window:v1') ?? '{}')
  check(savedPrefs.sidebarDefaultCollapsed === false, '关闭默认收起写进偏好')
  const leaveDefaultOff = mainInject.onEnter()
  check((mode.record.sidebarToggles ?? 0) === togglesBeforeOff,
    '关闭默认收起后进入工作区不折叠导航栏', String(mode.record.sidebarToggles))
  check(column.collapsed === false, '关闭默认收起后导航栏保持展开')
  leaveDefaultOff()
  await tick()
  check((mode.record.sidebarToggles ?? 0) === togglesBeforeOff,
    '关闭默认收起后离开工作区不还原导航栏', String(mode.record.sidebarToggles))
  check(column.collapsed === false, '关闭默认收起后导航栏依然展开')
  modeStore.setSidebarDefaultCollapsed(true)
  check(modeStore.getState().sidebarDefaultCollapsed === true, '设置可以重新开启默认收起')
  const leaveDefaultOn = mainInject.onEnter()
  check(mode.record.sidebarToggles === togglesBeforeOff + 1,
    '重新开启默认收起后进入工作区自动收起导航栏', String(mode.record.sidebarToggles))
  check(column.collapsed === true, '重新开启默认收起后导航栏收起')
  leaveDefaultOn()
  await tick()
  check(mode.record.sidebarToggles === togglesBeforeOff + 2,
    '重新开启默认收起后离开工作区还原导航栏', String(mode.record.sidebarToggles))
  check(column.collapsed === false, '离开工作区后导航栏恢复展开')
}

// 设置弹层盖在工作区上时，改设置要立即收起/展开，不必等下一次进入。
{
  const settingsRow = mode.record.registrations
    .filter((entry) => entry.name === 'settings.section')
    .find((entry) => String(entry.id ?? '') === 'dsh-ide-window')
  const settingsInject = settingsRow?.inject?.() ?? {}
  check(typeof settingsInject.onSidebarDefaultChange === 'function', '设置页把侧边栏默认值接到工作区')
  const togglesBeforeImmediate = mode.record.sidebarToggles ?? 0
  const leaveImmediate = mainInject.onEnter()
  check(column.collapsed === true, '即时生效测试：进入工作区先收起导航栏')
  settingsInject.onSidebarDefaultChange(false)
  check(column.collapsed === false, '当前在工作区时关闭默认收起，立即展开导航栏')
  check(mode.record.sidebarToggles === togglesBeforeImmediate + 2,
    '展开导航栏确实经过了切换', String(mode.record.sidebarToggles))
  settingsInject.onSidebarDefaultChange(true)
  check(column.collapsed === true, '当前在工作区时重新开启默认收起，立即收起导航栏')
  check(mode.record.sidebarToggles === togglesBeforeImmediate + 3,
    '收起导航栏确实经过了切换', String(mode.record.sidebarToggles))
  leaveImmediate()
  await tick()
  check(column.collapsed === false, '离开工作区后导航栏恢复展开')
  check(mode.record.sidebarToggles === togglesBeforeImmediate + 4,
    '恢复展开也经过了切换', String(mode.record.sidebarToggles))
}

// ---- textual caller classification -----------------------------------------
{
  const api = new Function([
    sourceFunction('ideRegexEscape', '65-lsp.js'),
    sourceFunction('ideTextualIsDeclaration', '65-lsp.js'),
    sourceFunction('ideTextualIsCall', '65-lsp.js'),
    sourceFunction('ideTextualIsReceiverCall', '65-lsp.js'),
  ].join('\n') + '\nreturn { ideTextualIsDeclaration, ideTextualIsCall, ideTextualIsReceiverCall }')()

  const chainOf = new Function(`${sourceFunction('ideReceiverChain', '65-lsp.js')}\nreturn ideReceiverChain`)()
  const enumCall = '    Assert.isTrue(OrderStatusEnum.TO_PURCHASE.matches(status), "x");'
  check(chainOf([enumCall], 0, enumCall.indexOf('matches')) === 'OrderStatusEnum.TO_PURCHASE',
    'a dotted receiver keeps every segment', chainOf([enumCall], 0, enumCall.indexOf('matches')))
  const broken = ['    list = paymentRecordOrderRelationRepository', '        .listByPaymentTradeNos(set).stream()']
  check(chainOf(broken, 1, broken[1].indexOf('listByPaymentTradeNos')) === 'paymentRecordOrderRelationRepository',
    'a broken chain takes the receiver from the line above', chainOf(broken, 1, broken[1].indexOf('listByPaymentTradeNos')))

  const declaration = '    ReconFundDocDetailResp detail(Long docId);'
  check(api.ideTextualIsDeclaration(declaration, 'detail') === true, 'an interface method declaration is not a call', declaration)
  check(api.ideTextualIsCall(declaration, 'detail') === false, 'a declaration is excluded from callers', String(api.ideTextualIsCall(declaration, 'detail')))

  const receiverCall = '        ReconFundDocStatisticsResp resp = reconFundDocQueryService.statistics(query);'
  check(api.ideTextualIsCall(receiverCall, 'statistics') === true, 'a receiver call counts as a caller', receiverCall)
  check(api.ideTextualIsReceiverCall(receiverCall, 'statistics') === true, 'a receiver call names its receiver', String(api.ideTextualIsReceiverCall(receiverCall, 'statistics')))

  const bareCall = '        ReconFundDocDetailResp resp = detail(bill(BillTypeEnum.SUPPLIER, "1"),'
  check(api.ideTextualIsCall(bareCall, 'detail') === true && api.ideTextualIsReceiverCall(bareCall, 'detail') === false,
    'a bare helper call has no receiver', String(api.ideTextualIsReceiverCall(bareCall, 'detail')))

  const getDetail = '        return DataResponse.ok(orderClearingService.getDetail(clearingRecordId));'
  check(api.ideTextualIsCall(getDetail, 'detail') === false, 'getDetail is not a call of detail', String(api.ideTextualIsCall(getDetail, 'detail')))
  check(api.ideTextualIsCall(getDetail, 'getDetail') === true && api.ideTextualIsReceiverCall(getDetail, 'getDetail') === true,
    'getDetail is its own call', getDetail)
}

// ---- definition text fallback ----------------------------------------------
{
  const isDeclaration = new Function(`${sourceFunction('ideIsMethodDeclaration', '30-code.js')}\nreturn ideIsMethodDeclaration`)()
  check(isDeclaration('    OrderClearingDetailResp getDetail(Long clearingRecordId);', 'getDetail') === true, 'an interface method reads as a declaration', String(isDeclaration('    OrderClearingDetailResp getDetail(Long clearingRecordId);', 'getDetail')))
  check(isDeclaration('    public DataResponse<OrderClearingDetailResp> getDetail(@PathVariable Long id) {', 'getDetail') === true, 'an annotated public method reads as a declaration', String(isDeclaration('    public DataResponse<OrderClearingDetailResp> getDetail(@PathVariable Long id) {', 'getDetail')))
  check(isDeclaration('        return DataResponse.ok(orderClearingService.getDetail(clearingRecordId));', 'getDetail') === false, 'a call is not a declaration', String(isDeclaration('        return DataResponse.ok(orderClearingService.getDetail(clearingRecordId));', 'getDetail')))
  check(isDeclaration('    private final OrderClearingService orderClearingService;', 'getDetail') === false, 'a field is not a declaration', String(isDeclaration('    private final OrderClearingService orderClearingService;', 'getDetail')))
  // 本类里的裸调用：前面只有缩进，不是声明（否则双击会被当成「当前位置就是定义」）。
  check(isDeclaration('        fillJobOperatorIfAbsent();', 'fillJobOperatorIfAbsent') === false,
    'a bare same-class call is not a declaration', String(isDeclaration('        fillJobOperatorIfAbsent();', 'fillJobOperatorIfAbsent')))
  check(isDeclaration('    private void fillJobOperatorIfAbsent() {', 'fillJobOperatorIfAbsent') === true,
    'its declaration still reads as one', String(isDeclaration('    private void fillJobOperatorIfAbsent() {', 'fillJobOperatorIfAbsent')))
  check(isDeclaration('        Map<String, List<X>> build(Map<String, X> input) {', 'build') === true,
    'a generic return type is still a declaration', String(isDeclaration('        Map<String, List<X>> build(Map<String, X> input) {', 'build')))
  check(isDeclaration('        page = service.detail(id);', 'detail') === false,
    'an assignment is not a declaration', String(isDeclaration('        page = service.detail(id);', 'detail')))
}

// ---- tree VCS colouring ----------------------------------------------------
{
  const vcs = new Function(`${sourceFunction('ideVcsClass', '20-tree.js')}\nreturn ideVcsClass`)()
  check(vcs('??') === 'vcs-added', 'an untracked file reads as new', vcs('??'))
  check(vcs('A ') === 'vcs-added', 'a staged addition reads as new', vcs('A '))
  check(vcs('AM') === 'vcs-added', 'an added-then-modified file still reads as new', vcs('AM'))
  check(vcs(' M') === 'vcs-modified', 'a modified file reads as changed', vcs(' M'))
  check(vcs('R ') === 'vcs-modified', 'a rename reads as changed', vcs('R '))
  check(vcs('') === '', 'a clean file carries no colour', vcs(''))
}

// ---- tree ordering ---------------------------------------------------------
{
  const order = new Function(`${sourceFunction('ideTreeOrder', '20-tree.js')}\nreturn ideTreeOrder`)()
  const entries = [
    { name: 'pom.xml', type: 'file' },
    { name: 'src', type: 'directory' },
    { name: 'AGENTS.md', type: 'file' },
    { name: 'docs', type: 'directory' },
    { name: 'client.js', type: 'file' },
  ]
  const names = entries.slice().sort(order).map((entry) => entry.name)
  check(names.join(',') === 'docs,src,AGENTS.md,client.js,pom.xml', 'folders sort before files, each group by name', names.join(','))
  const caseFold = [{ name: 'b.js', type: 'file' }, { name: 'A.js', type: 'file' }].sort(order).map((entry) => entry.name)
  check(caseFold.join(',') === 'A.js,b.js', 'names sort case-insensitively', caseFold.join(','))
  const numeric = [{ name: 'file10.txt', type: 'file' }, { name: 'file2.txt', type: 'file' }].sort(order).map((entry) => entry.name)
  check(numeric.join(',') === 'file2.txt,file10.txt', 'numbers sort naturally', numeric.join(','))
}

// ---- floating card: follow the current conversation ------------------------
{
  const targetOf = new Function(
    `${sourceFunction('ideFloatTargetSession', '74-float.js')}\nreturn ideFloatTargetSession`,
  )()
  check(targetOf({ sessionId: 's-panel', floatFollow: true, floatSessionId: 's-pin' }) === 's-panel',
    'following shows the panel conversation, pinned or not')
  check(targetOf({ sessionId: 's-panel' }) === 's-panel', 'the default is to follow')
  check(targetOf({ sessionId: 's-panel', floatFollow: false, floatSessionId: 's-pin' }) === 's-pin',
    'not following keeps the conversation the card pinned', targetOf({ sessionId: 's-panel', floatFollow: false, floatSessionId: 's-pin' }))
  check(targetOf({ sessionId: 's-panel', floatFollow: false, floatSessionId: null }) === 's-panel',
    'before anything is pinned the card starts from the panel conversation')

  const before = store.getState()
  check(before.floatFollow === true, 'follow starts on', String(before.floatFollow))
  store.setFloatFollow(false)
  check(store.getState().floatFollow === false, 'the switch turns following off')
  store.setFloatSessionId('s-card')
  check(store.getState().floatSessionId === 's-card', 'the card can pin its own conversation', String(store.getState().floatSessionId))
  check(targetOf(store.getState()) === 's-card', 'the pinned conversation wins while following is off')
  store.setFloatFollow(true)
  check(store.getState().floatFollow === true && store.getState().floatSessionId === null,
    'turning following back on clears the pin', JSON.stringify({ follow: store.getState().floatFollow, pinned: store.getState().floatSessionId }))

  // 行数上限：设置项，默认 2000，越界夹回范围、非数字回默认。
  check(store.getState().floatRowLimit === 2000, 'the row limit starts at 2000', String(store.getState().floatRowLimit))
  store.setFloatRowLimit(500)
  check(store.getState().floatRowLimit === 500, 'a typed limit is kept', String(store.getState().floatRowLimit))
  store.setFloatRowLimit(10)
  check(store.getState().floatRowLimit === 200, 'a limit below the floor is clamped up', String(store.getState().floatRowLimit))
  store.setFloatRowLimit(999999)
  check(store.getState().floatRowLimit === 20000, 'a limit above the ceiling is clamped down', String(store.getState().floatRowLimit))
  store.setFloatRowLimit('abc')
  check(store.getState().floatRowLimit === 2000, 'a non-numeric limit falls back to the default', String(store.getState().floatRowLimit))
  store.setFloatRowLimit(2000)

  const bundleText = readFileSync(new URL('../client.js', import.meta.url), 'utf8')
  check(bundleText.includes('settingsFloatGroup') && bundleText.includes('settingsFloatFollow'),
    'the settings page ships the card group and the follow switch')
  check(bundleText.includes('settingsFloatRows'), 'the settings page ships the row limit field')
  check(bundleText.includes('floatPinnedHint'), 'the card menu explains why it is not following DSH')
}

console.log('\nsidebar handoff: 切到另一个插件面板时不要把导航栏还回去')
{
  const api = new Function(`
    const IDE_PANEL_ID = 'dsh-ide-window:code'
    const IDE_PANEL_OWNER_KEY = '__DSH_ACTIVE_PANEL__'
    ${grabSource('ideClaimPanel', '90-apply.js')}
    ${grabSource('ideReleasePanel', '90-apply.js')}
    ${grabSource('idePanelTakenByOther', '90-apply.js')}
    return { ideClaimPanel, ideReleasePanel, idePanelTakenByOther }
  `)()
  const saved = globalThis.__DSH_ACTIVE_PANEL__
  api.ideClaimPanel()
  check(!api.idePanelTakenByOther(), '自己认领时不算被接手', String(globalThis.__DSH_ACTIVE_PANEL__))
  globalThis.__DSH_ACTIVE_PANEL__ = 'dsh-data-window:database'
  check(api.idePanelTakenByOther(), '兄弟插件面板接手后算被接手', String(globalThis.__DSH_ACTIVE_PANEL__))
  globalThis.__DSH_ACTIVE_PANEL__ = ''
  check(!api.idePanelTakenByOther(), '没人认领时按「回对话」处理', String(globalThis.__DSH_ACTIVE_PANEL__))
  api.ideClaimPanel()
  api.ideReleasePanel()
  check(globalThis.__DSH_ACTIVE_PANEL__ === '', '让出后标记清空')
  globalThis.__DSH_ACTIVE_PANEL__ = saved
}

console.log('\nshortcuts: 输入框里的组合键（含 Shift）照常生效')
{
  const api = new Function(`
    ${grabSource('ideShortcutAllowedInInput', '05-shortcut-registry.js')}
    return { ideShortcutAllowedInInput }
  `)()
  const plain = { code: 'KeyF', modifiers: [] }
  const shiftSpace = { code: 'Space', modifiers: ['shift'] }
  const altSpace = { code: 'Space', modifiers: ['alt'] }
  check(api.ideShortcutAllowedInInput(plain, 'find-in-file', false), 'a plain key is allowed outside inputs')
  check(!api.ideShortcutAllowedInInput(plain, 'find-in-file', true), 'a plain key yields to the input')
  // 用户实测：悬浮框开关绑成 Shift+空格后，光标在输入框里就叫不出来。
  check(api.ideShortcutAllowedInInput(shiftSpace, 'float-toggle', true), 'Shift+Space still fires inside an input')
  check(api.ideShortcutAllowedInInput(altSpace, 'float-toggle', true), 'Option+Space still fires inside an input')
  check(api.ideShortcutAllowedInInput(plain, 'back', true), 'the back-to-chat key fires even inside an input')
  check(!api.ideShortcutAllowedInInput(null, 'find-in-file', true), 'a missing binding never fires')
}

console.log('\nGit window: 是否显示是设置里的一项，默认开')
{
  const bundleText = readFileSync(new URL('../client.js', import.meta.url), 'utf8')
  // 默认跟随偏好：`prefs.gitWindowOpen !== false`，缺失即开
  check(bundleText.includes('gitWindowDefault: prefs.gitWindowDefault !== false'), '默认打开，除非偏好里明确关掉')
  check(bundleText.includes('ideWritePrefs({ gitWindowDefault:'), '设置写进偏好')
  check(bundleText.includes('setGitWindowDefault'), '设置页改的是默认值')
  check(bundleText.includes('setGitWindowOpen(store.getState().gitWindowDefault)'), '进工作区按默认值展开')
  // 换工作区不再强行打开：patch 里不该再出现 gitWindowOpen: true
  const resets = bundleText.split('rootPath: nextRoot').slice(1)
  check(resets.length >= 2, '换工作区的两处 patch 都在')
  check(resets.every((tail) => tail.slice(0, 400).includes('gitWindowOpen: state.gitWindowDefault')),
    '换工作区按默认值决定')
  const zh = JSON.parse(readFileSync(new URL('../locale/zh.json', import.meta.url), 'utf8'))
  check(typeof zh.settingsGitWindowOpen === 'string', '设置页有「显示 Git 窗口」')
  check(typeof zh.settingsGitWindowOpenHint === 'string', '有说明文案')
}

console.log('\nGit window: 左右两栏的宽度可以拖')
{
  const bundleText = readFileSync(new URL('../client.js', import.meta.url), 'utf8')
  check(bundleText.includes('setGitWindowLeftWidth'), '左栏宽度有 setter')
  check(bundleText.includes('setGitWindowRightWidth'), '右栏宽度有 setter')
  check(bundleText.includes("'--iw-gw-left'"), '宽度以 CSS 变量下发到三栏容器')
  check(bundleText.includes("'--iw-gw-right'"), '右侧同理')
  check(bundleText.includes('iw-gw-split'), '两栏与中栏之间有分隔条')
  // 窗口变窄时两栏自己收窄，不会把中栏的提交信息挤没
  check(bundleText.includes('min(var(--iw-gw-left, 210px), 42%)'), '左栏宽度带百分比上限')
  check(bundleText.includes('min(var(--iw-gw-right, 318px), 48%)'), '右栏宽度带百分比上限')
  const zh = JSON.parse(readFileSync(new URL('../locale/zh.json', import.meta.url), 'utf8'))
  check(typeof zh.gitWindowSplitLeft === 'string' && zh.gitWindowSplitLeft !== '', '分隔条有提示文案')
}

console.log('\nGit window: 回滚选中的未提交文件')
{
  const bundleText = readFileSync(new URL('../client.js', import.meta.url), 'utf8')
  const rollbackStart = bundleText.indexOf('function IdeGitRollbackDialog')
  const rollbackSource = rollbackStart < 0 ? '' : bundleText.slice(rollbackStart, rollbackStart + 6500)
  check(rollbackSource !== '', '回滚弹窗的组件进了 bundle')
  check(bundleText.includes("if (dialog.kind === 'rollback')"), '回滚弹窗按 gitDialog.kind 挂载')
  check(bundleText.includes("ideGitRequest(root, 'rollback', { paths })"), '回滚把选中的路径交给宿主动作')
  check(bundleText.includes("tr('gitWindowRollback')"), '右键菜单有回滚入口')
  check(rollbackSource.includes("if (event.target?.tagName === 'INPUT') return"), '回滚列表里的复选框仍然可点')
  check(rollbackSource.includes("tr('gitRollbackHint')"), '回滚弹窗说明了 HEAD 与不可撤销')
  check(bundleText.includes("'git-rollback-stale': 'gitRollbackStale'"), '过期的回滚选择有独立提示')
  const menuAt = bundleText.indexOf("label: tr('gitWindowRollback')")
  const menu = menuAt < 0 ? '' : bundleText.slice(menuAt - 120, menuAt + 240)
  check(menu.includes('disabled: git.repo !== true || git.dirty === 0'), '没有未提交改动时回滚菜单项是灰的')
  const zh = JSON.parse(readFileSync(new URL('../locale/zh.json', import.meta.url), 'utf8'))
  check(zh.gitWindowRollback === '回滚…' && zh.gitRollbackConfirm === '确认回滚', '中文回滚文案已登记')
}

console.log('\nGit window: 右键哪个分支，「更新」就针对哪个分支')
{
  const planOf = new Function(`${sourceFunction('ideGitWindowUpdatePlan', '43-git-window.js')}\nreturn ideGitWindowUpdatePlan`)()
  const git = {
    branch: 'feature/v1.2',
    detached: false,
    upstream: 'origin/feature/v1.2',
    branches: [
      { name: 'feature/v1.2', kind: 'local', upstream: 'origin/feature/v1.2', current: true },
      { name: 'master', kind: 'local', upstream: 'origin/master', current: false },
      { name: 'scratch', kind: 'local', upstream: '', current: false },
      { name: 'origin/master', kind: 'remote', upstream: '', current: false },
    ],
  }
  const onMaster = planOf(git, { branch: 'master', kind: 'local' })
  check(onMaster.branch === 'master' && onMaster.dialog === false && onMaster.disabled === false,
    '右键 master → 直接更新 master，不打开当前分支的对话框', JSON.stringify(onMaster))
  const onCurrent = planOf(git, { branch: 'feature/v1.2', kind: 'local' })
  check(onCurrent.branch === 'feature/v1.2' && onCurrent.dialog === true && onCurrent.disabled === false,
    '右键当前分支 → 走当前分支的「更新项目」对话框', JSON.stringify(onCurrent))
  const onBlank = planOf(git, null)
  check(onBlank.branch === '' && onBlank.dialog === true && onBlank.disabled === false,
    '空白处右键仍然是更新当前分支', JSON.stringify(onBlank))
  const onRemote = planOf(git, { branch: 'origin/master', kind: 'remote' })
  check(onRemote.disabled === true && onRemote.reason === 'gitOnlyLocal',
    '远端分支不能直接更新 → 置灰并说明原因', JSON.stringify(onRemote))
  const onNoUpstream = planOf(git, { branch: 'scratch', kind: 'local' })
  check(onNoUpstream.disabled === true && onNoUpstream.reason === 'gitNoUpstreamShort',
    '没有上游的本地分支置灰并说明原因', JSON.stringify(onNoUpstream))
  const onMissing = planOf(git, { branch: 'gone', kind: 'local' })
  check(onMissing.disabled === true && onMissing.reason === 'gitUnknownBranch',
    '找不到被右键的分支时不会退回当前分支', JSON.stringify(onMissing))

  const noticeOf = new Function(`
    ${sourceFunction('ideGitBranchUpdateNotice', '42-git.js')}
    return ideGitBranchUpdateNotice
  `)()
  const updatedNotice = noticeOf({ updated: true, branch: 'master', to: 'abc1234', behind: 2 }, (key, args) => `${key}:${JSON.stringify(args)}`)
  check(updatedNotice.includes('gitBranchUpdated') && updatedNotice.includes('"count":2')
    && updatedNotice.includes('master') && updatedNotice.includes('abc1234'),
    '直接更新的结果文案用更新前落后的数量，不是固定 1 条', updatedNotice)
  const upToDateNotice = noticeOf({ updated: false, branch: 'master' }, (key, args) => `${key}:${JSON.stringify(args)}`)
  check(upToDateNotice.includes('gitBranchUpToDate') && upToDateNotice.includes('master'),
    '没有更新时提示该分支已是最新', upToDateNotice)

  const windowSource = readFileSync(new URL('../src/client/43-git-window.js', import.meta.url), 'utf8')
  check(windowSource.includes("'data-branch-kind': row.kind"), '分支行带上了 kind，本地 / 远端同名也不会串台')
  check(windowSource.includes("kind: row?.getAttribute('data-branch-kind') ?? ''"), '右键时一并记住被点分支的 kind')
  check(windowSource.includes('ideGitWindowUpdatePlan(git, contextMenu)'), '菜单的更新项读的是被右键的那一行')
  check(windowSource.includes('if (updatePlan.dialog) dialog(\'update\')')
    && windowSource.includes('else void updateOtherBranch(updatePlan.branch)'),
    '只有对话框路径才打开「更新项目」，其他分支走直接更新')
  check(windowSource.includes("ideGitRequest(root, 'update-branch', { branch: name })"),
    '非当前分支交给宿主的 update-branch（fetch 后只移动引用，不切分支）')
  const bundleText = readFileSync(new URL('../client.js', import.meta.url), 'utf8')
  check(bundleText.includes('ideGitWindowUpdatePlan') && bundleText.includes('gitWindowUpdateBranch'),
    '新增的分支级更新逻辑与文案都进了 bundle')
  const zh = JSON.parse(readFileSync(new URL('../locale/zh.json', import.meta.url), 'utf8'))
  const en = JSON.parse(readFileSync(new URL('../locale/en.json', import.meta.url), 'utf8'))
  check(zh.gitWindowUpdateBranch === '更新 {branch}' && en.gitWindowUpdateBranch === 'Update {branch}',
    '分支级更新的文案在两个语言里都有分支占位符')
}

console.log('\nsetup guide: 引导页交给 AI，而不是让用户自己跑脚本')
{
  const bundleText = readFileSync(new URL('../client.js', import.meta.url), 'utf8')
  check(bundleText.includes('IDE_GUIDES'), 'the guides are inlined into the bundle')
  check(bundleText.includes('ideGuideText'), 'the client reads the inlined guide')
  check(!bundleText.includes('dsh-ide/guide'), 'the client no longer needs a guide route')
  check(bundleText.includes('setupCopyGuide'), 'the dialog offers the copy-for-AI button')
  // CHANGELOG 会原样展示历史版本，里面本来就会提到已下线的旧脚本；
  // 这里只检查除它之外的客户端代码不再打印这个路径。
  const clientWithoutChangelog = bundleText.replace(/^  const IDE_CHANGELOG = .*$\n?/mu, '')
  check(!clientWithoutChangelog.includes('enable-navigation'), 'the dialog no longer prints the removed script path')
  check(!bundleText.includes('setupStepScript'), 'the old step-by-step command keys are gone')
  check(bundleText.includes('setupServerNoteJava'), 'the dialog explains the Java server it installs in a note')
  check(!bundleText.includes('setupStepLicence'), 'the licence step is gone from the dialog')

  const zh = JSON.parse(readFileSync(new URL('../locale/zh.json', import.meta.url), 'utf8'))
  const en = JSON.parse(readFileSync(new URL('../locale/en.json', import.meta.url), 'utf8'))
  const parity = Object.keys(zh).filter((key) => !(key in en)).concat(Object.keys(en).filter((key) => !(key in zh)))
  check(parity.length === 0, 'the two locales carry the same keys', parity.slice(0, 4).join(','))
  const translator = new Function([
    "const IDE_TEXT_ZH = { floatStartCapped: '卡片只保留最近 {count} 行，更早的请看会话框' }",
    "const IDE_TEXT_EN = { floatStartCapped: 'keeps the newest {count} rows' }",
    'let ideLocaleService',
    sourceFunction('ideLocaleIdOf', '10-core.js'),
    sourceFunction('ideMakeTranslator', '10-core.js'),
    "return ideMakeTranslator({ locale: { getSnapshot: () => ({ active: 'zh' }) } }, undefined)",
  ].join('\n'))()
  check(translator('floatStartCapped', { count: 7 }).includes('7')
    && !translator('floatStartCapped', { count: 7 }).includes('{count}'),
    'a placeholder is filled from the parameters', translator('floatStartCapped', { count: 7 }))
  check(translator('floatStartCapped').includes('{count}'),
    'without parameters the template is untouched')

  // 插件热更新后命名空间字典还是旧的：框架 t 会把键名原样吐回来，界面就露原始键名。
  // 这个座位必须回落到 bundle 自带的字典，并且照常填占位符。
  const seatOf = (frameworkT) => new Function('frameworkT', [
    "const IDE_TEXT_ZH = { settingsDepsGroup: '依赖与源码', settingsVersionNew: '有新版本 {version}' }",
    "const IDE_TEXT_EN = { settingsDepsGroup: 'Dependencies & sources', settingsVersionNew: 'New version {version}' }",
    "let ideLocaleService = { getSnapshot: () => ({ active: 'zh' }) }",
    sourceFunction('ideLocaleIdOf', '10-core.js'),
    sourceFunction('ideActiveLang', '10-core.js'),
    sourceFunction('ideOwnText', '10-core.js'),
    sourceFunction('ideOwnTranslate', '10-core.js'),
    'const ideTranslateWrappers = new WeakMap()',
    'const IDE_NO_OWN_TRANSLATE = {}',
    sourceFunction('ideTranslateWrapper', '10-core.js'),
    sourceFunction('ideTranslateOf', '10-core.js'),
    'return ideTranslateOf({ t: frameworkT })',
  ].join('\n'))(frameworkT)
  const staleSeat = seatOf((key) => key)
  check(staleSeat('settingsDepsGroup') === '依赖与源码',
    'a stale namespace falls back to the bundle dictionary', staleSeat('settingsDepsGroup'))
  check(staleSeat('settingsVersionNew', { version: '0.5.17' }) === '有新版本 0.5.17',
    'the fallback fills placeholders too', staleSeat('settingsVersionNew', { version: '0.5.17' }))
  const liveSeat = seatOf((key) => (key === 'settingsDepsGroup' ? '框架译文' : key))
  check(liveSeat('settingsDepsGroup') === '框架译文',
    'a working namespace still wins', liveSeat('settingsDepsGroup'))
  for (const key of ['setupStepGuide', 'setupStepRestart', 'setupCopyGuide', 'setupGuideCopied', 'setupGuideFailed', 'setupGuidePrefix',
    'setupChooseLanguage', 'setupChooseLanguageHint', 'setupLanguageJava', 'setupLanguageOther', 'setupLanguageOtherHint', 'setupLanguagePlaceholder', 'setupServerNote', 'setupServerNoteJava']) {
    check(typeof zh[key] === 'string' && zh[key] !== '' && typeof en[key] === 'string' && en[key] !== '', `locale key ${key} exists in both`)
  }
  // 序号交给 <ol>，文案里不要再写「第 1 步」，否则会 1. 第 1 步：重复。
  check(!zh.setupStepGuide.startsWith('第') && !zh.setupStepRestart.startsWith('第'),
    'the list owns the numbering')
  check(zh.setupStepGuide.includes('复制安装引导') && zh.setupStepRestart.includes('退出 DSH'),
    'the steps name the copy button and the restart in order')
  check(!zh.setupStepRestart.includes('重新检测') && !en.setupStepRestart.includes('Check again'),
    'the restart step does not ask the user to verify the installation')
  check(!zh.setupGuidePrefix.includes('验证') && !zh.setupGuideCopied.includes('验证')
    && !/\bverify\b/i.test(en.setupGuidePrefix) && !/\bverifies\b/i.test(en.setupGuideCopied),
  'the copied installation prompt does not ask the AI to verify for the user')
  check(bundleText.includes('setupChooseLanguage') && bundleText.includes('setupLanguageOther'),
    'the first-run dialog asks for a main language first')
  check(bundleText.includes('iw-setup-menu') && bundleText.includes('iw-setup-select'), 'the language picker is a dropdown')
  check(bundleText.includes("const [lang, setLang] = useState('')"),
    'no language is preselected in the dialog')
  check(zh.setupBody.includes('主语言') && !zh.setupBody.includes('Java 语言服务器'),
    'the dialog body no longer assumes Java', zh.setupBody)
  check(!('setupLicence' in zh) && !('setupLicence' in en), 'the old licence-entry key is gone')
  check(!zh.setupBody.includes('账号') && !en.setupBody.includes('account'),
    'the dialog body does not ask for an account')
  check(zh.setupServerNoteJava.includes('dsh-lsp-java') && en.setupServerNoteJava.includes('dsh-lsp-java'),
    'the note explains the server that gets installed')
  check(!zh.setupGuidePrefix.includes('--eula') && !en.setupGuidePrefix.includes('--eula'),
    'the copied prompt does not ask for licensing flags')
  for (const key of ['setupStepScript', 'setupCopyAll', 'setupCopying']) {
    check(!(key in zh), `locale key ${key} removed`)
  }
}

console.log('\nLSP 管道包：版本不一致时一键更新')
{
  const updatableOf = new Function(`${sourceFunction('ideLspPipelineUpdatable', '68-grep.js')}\nreturn ideLspPipelineUpdatable`)()
  const base = {
    mounted: false,
    dsh: '0.4.1-alpha.1',
    profile: '/Users/x/.dsh/profiles/desktop',
    stale: true,
    packages: [
      { name: '@deepseek-ai/dsh-lsp', version: '0.4.0-rc.1' },
      { name: '@deepseek-ai/dsh-lsp-stdio', version: '0.4.0-rc.1' },
      { name: '@deepseek-ai/dsh-tool-lsp', version: '' },
    ],
  }
  check(updatableOf(base) === true, '已装管道包且版本不一致时可以一键更新')
  check(updatableOf({ ...base, stale: false }) === false, '版本已对齐时不再显示一键更新')
  check(updatableOf({ ...base, packages: base.packages.map((entry) => ({ ...entry, version: '' })) }) === false,
    '一个管道包都没装时仍走安装引导')
  check(updatableOf({ ...base, dsh: '' }) === false && updatableOf({ ...base, profile: '' }) === false,
    '检测不到 DSH 版本或 profile 时不提供一键更新')
  check(updatableOf(null) === false, '没有检测结果时不提供一键更新')

  const errorTextOf = new Function(`${sourceFunction('ideLspPipelineUpdateErrorText', '68-grep.js')}\nreturn ideLspPipelineUpdateErrorText`)()
  const seen = []
  const trOf = (key, args) => {
    seen.push([key, args])
    return args && args.version ? `${key}:${args.version}` : key
  }
  check(errorTextOf({ code: 'lsp-pipeline-update-stale', details: { expected: '0.4.1-alpha.1' } }, trOf) === 'setupPipelineErrorStale:0.4.1-alpha.1',
    '更新后仍不一致的失败码按当前语言翻译并带上目标版本', JSON.stringify(seen.at(-1)))
  check(errorTextOf({ code: 'lsp-pipeline-update-failed', error: 'ERR_PNPM_FETCH_404' }, trOf).startsWith('setupPipelineErrorFailedDetail')
    && JSON.stringify(seen.at(-1)?.at(1)).includes('ERR_PNPM_FETCH_404'),
  'pnpm 的真实诊断会留在失败文案里', JSON.stringify(seen.at(-1)))
  check(errorTextOf({ code: 'network' }, trOf) === 'setupPipelineErrorNetwork', '网络错误有兜底文案')

  const dialogSource = sourceFunction('IdeSetupDialog', '40-panel.js')
  check(dialogSource.includes('ideLspPipelineUpdateQuery()') && dialogSource.includes('setPipelineNow'),
    '一键更新按钮调用宿主更新并刷新显示版本')
  check(dialogSource.includes('setupPipelineUpdate') && dialogSource.includes('setupPipelineUpdating'),
    '弹窗有一键更新与更新中的文案')
  check(dialogSource.includes('ideLspPipelineUpdatable(pipelineNow)'), '弹窗按版本比对结果决定是否展示一键更新')
  check(dialogSource.indexOf("key: 'pipeline-update'") > dialogSource.indexOf("key: 'close'"),
    '一键更新按钮排在底部操作区最右侧，不藏在说明文字下面')
  const cssText = readFileSync(new URL('../src/client/00-css.js', import.meta.url), 'utf8')
  check(cssText.includes('.iw-btn.iw-setup-cta') && cssText.includes('--dsw-alias-button-primary-fill')
    && cssText.includes('--dsw-alias-label-primary-foreground'),
  '一键更新用 DSH 主按钮的实心样式，看起来是一个明确的主操作')
  check(dialogSource.includes('const showLanguageUI = langInstall.done !== true && (pipelineUpdating ? guideFallback : (!aligned || !hasServers))')
    && dialogSource.includes("const showInstallGuide = showLanguageUI && lang !== '' && lang !== 'other' && (pipelineUpdating || manualGuideOpen)")
    && dialogSource.includes("key: 'lang-manual'") && dialogSource.includes('lspManualInstall'),
  '正常展示一键安装和手动安装两个按钮；手动安装或安装失败才展开复制安装引导')
  const alignedOf = new Function(`${sourceFunction('ideLspPipelineAligned', '68-grep.js')}\nreturn ideLspPipelineAligned`)()
  check(alignedOf({ ...base, stale: false, packages: base.packages.map((entry) => ({ ...entry, version: entry.version === '' ? '' : '0.4.1-alpha.1' })) }) === true,
    '必需的管道包已对齐、可选包未装时视为已对齐')
  check(alignedOf({ ...base, stale: false, packages: base.packages.map((entry, index) => ({ ...entry, version: index === 1 ? '' : '0.4.1-alpha.1' })) }) === false,
    '少一个必需管道包时不视为已对齐，仍然给安装引导')
  check(alignedOf({ ...base, stale: false }) === false, '版本仍不一致时不视为已对齐')

  const pipelineOf = new Function(`${sourceFunction('ideLspPipelineOf', '68-grep.js')}\nreturn ideLspPipelineOf`)()
  const parsedPipeline = pipelineOf({ mounted: false, dsh: '0.4.1-alpha.1', profile: '/p', stale: false, packages: [], servers: ['java', 'python', 7] })
  check(parsedPipeline.servers.join(',') === 'java,python', '管道包报告带出已配置的语言服务列表')

  const installErrorOf = new Function(`
    ${sourceFunction('ideLspPipelineUpdateErrorText', '68-grep.js')}
    ${sourceFunction('ideLspInstallErrorText', '57-lsp-servers.js')}
    return ideLspInstallErrorText
  `)()
  const installSeen = []
  const installTr = (key, args) => {
    installSeen.push([key, args])
    return key
  }
  check(installErrorOf({ code: 'lsp-install-toolchain-missing' }, installTr) === 'lspInstallErrorToolchain',
    '一键安装缺少工具链时按当前语言提示')
  check(installErrorOf({ code: 'lsp-install-failed', error: 'npm EACCES' }, installTr) === 'lspInstallErrorFailedDetail'
    && JSON.stringify(installSeen.at(-1)?.at(1)).includes('npm EACCES'), '一键安装失败会带上真实诊断')
  check(installErrorOf({ code: 'lsp-pipeline-update-failed', error: 'ERR_PNPM_FETCH_404' }, installTr).startsWith('setupPipelineErrorFailedDetail'),
    '一键安装中的管道包失败复用已有翻译')
  check(installErrorOf({ code: 'lsp-config-failed', error: 'locked' }, installTr) === 'lspInstallErrorConfigDetail',
    '写配置失败按配置失败提示')

  const dialogSourceNow = sourceFunction('IdeSetupDialog', '40-panel.js')
  check(dialogSourceNow.includes('ideLspInstallQuery(lang)') && dialogSourceNow.includes("key: 'lang-install'")
    && dialogSourceNow.includes('setLangInstall') && dialogSourceNow.includes("key: 'lang-manual'"),
  '弹窗有语言服务的一键安装和手动安装按钮')
  check(sourceFunction('IdeSetupDetected', '40-panel.js').includes('setupDetectedNoServer'),
    '管道包已对齐但没有语言服务时，检测区提示去安装')
  const groupSourceNow = sourceFunction('IdeLspServersGroup', '57-lsp-servers.js')
  check(groupSourceNow.includes('ideLspInstallQuery(entry.id)') && groupSourceNow.includes('installControlsOf(entry)')
    && groupSourceNow.includes("openGuide(entry, 'install')") && groupSourceNow.includes("key: 'install-manual'"),
  '设置页每行也提供一键安装和手动安装，失败时展开安装引导')
  const promptSourceNow = sourceFunction('IdeLspPromptDialog', '57-lsp-servers.js')
  check(promptSourceNow.includes('ideLspInstallQuery(entry.id)') && promptSourceNow.includes('lspInstallButton')
    && promptSourceNow.includes("key: 'manual-install'"),
  '点符号发现没有语言服务时，引导弹窗也提供一键安装和手动安装')

  const zhUpdate = JSON.parse(readFileSync(new URL('../locale/zh.json', import.meta.url), 'utf8'))
  const enUpdate = JSON.parse(readFileSync(new URL('../locale/en.json', import.meta.url), 'utf8'))
  for (const key of ['setupBodyPipeline', 'setupPipelineUpdate', 'setupPipelineUpdating', 'setupPipelineUpdated', 'setupPipelineGuideShow',
    'setupPipelineGuideHide', 'setupPipelineErrorLayout', 'setupPipelineErrorNoPackages', 'setupPipelineErrorStale',
    'setupPipelineErrorStaleGeneric', 'setupPipelineErrorFailed', 'setupPipelineErrorFailedDetail', 'setupPipelineErrorNetwork']) {
    check(typeof zhUpdate[key] === 'string' && zhUpdate[key] !== '' && typeof enUpdate[key] === 'string' && enUpdate[key] !== '',
      `locale key ${key} exists in both`)
  }
  check(!zhUpdate.setupDetectedStale.includes('按下面的引导') && !/guide below/i.test(enUpdate.setupDetectedStale),
    '过期的提示不再要求用户去看安装引导')
  for (const key of ['setupDetectedNoServer', 'lspInstallButton', 'lspManualInstall', 'lspManualInstallHide', 'lspInstallBusy', 'lspInstallSuccess',
    'lspInstallErrorUnsupported', 'lspInstallErrorLayout', 'lspInstallErrorRuntime', 'lspInstallErrorToolchain',
    'lspInstallErrorStale', 'lspInstallErrorFailed', 'lspInstallErrorFailedDetail', 'lspInstallErrorConfig',
    'lspInstallErrorConfigDetail', 'lspInstallErrorNetwork']) {
    check(typeof zhUpdate[key] === 'string' && zhUpdate[key] !== '' && typeof enUpdate[key] === 'string' && enUpdate[key] !== '',
      `locale key ${key} exists in both`)
  }
}

// ---- markdown 里的 mermaid 图 ----
{
  const kinds = grabSource('IDE_MERMAID_KINDS', '74-float.js')
  const isMermaid = new Function(`
    ${kinds}
    ${grabSource('ideIsMermaidFence', '74-float.js')}
    return ideIsMermaidFence
  `)()
  check(isMermaid('mermaid', 'flowchart TD\nA --> B'), 'a mermaid fence is recognised')
  check(isMermaid('flowchart TD', 'A --> B'), 'a diagram keyword as info string is recognised')
  check(isMermaid('', 'sequenceDiagram\nA->>B: hi'), 'a diagram keyword on the first line is recognised')
  check(!isMermaid('java', 'class A { }'), 'java is not a diagram')
  check(!isMermaid('', 'hello\nworld'), 'plain text is not a diagram')
  const bundleText = readFileSync(new URL('../client.js', import.meta.url), 'utf8')
  check(bundleText.includes('ideMermaid') && bundleText.includes('iw-float-md-mermaid'),
    'the bundle carries the mermaid renderer')
}

// ---- 语言服务目录：设置页的「语言服务」与「点了没服务的语言」的引导 ----
{
  const lspInstallTemplate = readFileSync(new URL('../docs/guides/lsp-install.md', import.meta.url), 'utf8')
  const lspRemoveTemplate = readFileSync(new URL('../docs/guides/lsp-remove.md', import.meta.url), 'utf8')
  const lspJavaRemoveTemplate = readFileSync(new URL('../docs/guides/lsp-java-remove.md', import.meta.url), 'utf8')
  const sandbox = new Function(`
    ${grabSource('IDE_LSP_SERVERS', '57-lsp-servers.js')}
    ${grabSource('IDE_JAVA_LSP_ENTRY', '57-lsp-servers.js')}
    ${grabSource('ideLangOf', '10-core.js')}
    ${grabSource('ideLspServerOfLang', '57-lsp-servers.js')}
    ${grabSource('ideLspNoProvider', '57-lsp-servers.js')}
    ${grabSource('ideLspSetupHint', '57-lsp-servers.js')}
    ${grabSource('ideLspStateOf', '57-lsp-servers.js')}
    const IDE_GUIDES = { 'lsp-install': ${JSON.stringify(lspInstallTemplate)}, 'lsp-remove': ${JSON.stringify(lspRemoveTemplate)}, 'lsp-java-remove': ${JSON.stringify(lspJavaRemoveTemplate)} }
    function ideGuideText(id) { return IDE_GUIDES[id] ?? '' }
    ${grabSource('ideLspGuideField', '57-lsp-servers.js')}
    ${grabSource('ideLspGuide', '57-lsp-servers.js')}
    return { IDE_LSP_SERVERS, IDE_JAVA_LSP_ENTRY, ideLangOf, ideLspServerOfLang, ideLspNoProvider, ideLspSetupHint, ideLspGuide, ideLspStateOf }
  `)()

  check(sandbox.IDE_LSP_SERVERS.length === 9, 'the catalog lists the nine circled languages', String(sandbox.IDE_LSP_SERVERS.length))
  check(sandbox.IDE_LSP_SERVERS.every((entry) => entry.langs.every((lang) => sandbox.ideLspServerOfLang(lang) === entry)),
    'every language id maps back to its own entry')
  check(sandbox.ideLspServerOfLang('lua') === undefined, 'a language outside the catalog has no entry')
  const lspUpdateReplyOf = new Function(`
    ${grabSource('ideLspUpdateReplyOf', '57-lsp-servers.js')}
    return ideLspUpdateReplyOf
  `)()
  check(lspUpdateReplyOf('dsh-lsp-php', { ok: true, value: { package: 'dsh-lsp-php', installed: '0.0.1' } })?.installed === '0.0.1',
    'the PHP version reply is accepted for its own package')
  check(lspUpdateReplyOf('dsh-lsp-kotlin', { ok: true, value: { package: 'dsh-lsp-kotlin', installed: '0.0.7' } })?.installed === '0.0.7',
    'the Kotlin version reply is accepted for its own package')
  check(lspUpdateReplyOf('dsh-lsp-php', { ok: true, value: { package: 'dsh-lsp-java', installed: '0.0.6' } }) === null,
    'an old host answering with the Java package for PHP is ignored')
  check(lspUpdateReplyOf('dsh-lsp-kotlin', { ok: false, error: 'failed' }) === null,
    'a failed version reply has no status')
  for (const [path, lang] of Object.entries({
    'a.ts': 'ts', 'a.tsx': 'ts', 'a.js': 'js', 'a.py': 'py', 'a.go': 'go', 'a.c': 'c', 'a.cpp': 'cpp',
    'a.sh': 'sh', 'a.sql': 'sql', 'a.json': 'json', 'a.html': 'html', 'a.css': 'css',
    'a.kt': 'kotlin', 'a.kts': 'kotlin',
  })) {
    check(sandbox.ideLangOf(path) === lang && sandbox.ideLspServerOfLang(lang) !== undefined,
      `${path} resolves to a cataloged language server`, sandbox.ideLangOf(path))
  }
  check(sandbox.ideLangOf('a.yaml') === 'yaml' && sandbox.ideLspServerOfLang('yaml') === undefined,
    'yaml keeps its own tokenizer language but is no longer offered as a server', String(sandbox.ideLspServerOfLang('yaml')))
  check(sandbox.ideLangOf('a.md') === 'md' && sandbox.ideLspServerOfLang('md') === undefined,
    'markdown keeps its preview language but is no longer offered as a server', String(sandbox.ideLspServerOfLang('md')))

  const zhDoc = JSON.parse(readFileSync(new URL('../locale/zh.json', import.meta.url), 'utf8'))
  const trZh = (key, params) => {
    const text = zhDoc[key] ?? key
    return params === undefined ? text : String(text).replace(/\{(\w+)\}/g, (match, name) => (name in params ? String(params[name]) : match))
  }
  const typescript = sandbox.IDE_LSP_SERVERS.find((entry) => entry.id === 'typescript')
  const install = sandbox.ideLspGuide(typescript, 'install', trZh)
  check(install.includes('npm install -g typescript@6 typescript-language-server'), 'the install guide turns the install command into the pinned one')
  check(install.includes('extensionToLanguage:') && install.includes("'.ts': typescript"), 'the install guide carries the servers snippet')
  check(install.includes(trZh(typescript.noteKey)), 'the install guide carries the entry\'s own caveat')
  // 两个踩过的坑：npm 上的 typescript 7.x 没有 lib/tsserver.js；全局那份要靠 tsserver.path 指过去。
  check(install.includes("path: '<npm 全局包目录>/typescript/lib/tsserver.js'"), 'the snippet points tsserver at the global install')
  check(install.includes('7.x') && install.includes('tsserver.js'), 'the guide explains why typescript is pinned to 6')
  check(!install.includes('<npm 全局前缀>'), 'the snippet no longer calls the package directory an npm prefix')
  check(install.includes('npm root -g') && install.includes("'<npm 全局包目录>/typescript-language-server/lib/cli.mjs'"),
    'the snippet resolves the server entry under the package directory')
  check(!install.includes('"capabilities"') && !install.includes('Content-Length'),
    'the install guide skips the protocol self-test before restarting')
  check(install.includes('用户不需要验证'), 'the install guide explicitly skips user verification')
  check(!install.includes('{{'), 'no placeholder survives the install guide')
  const remove = sandbox.ideLspGuide(typescript, 'remove', trZh)
  check(remove.includes('npm uninstall -g typescript typescript-language-server'), 'the remove guide carries the removal command')
  check(remove.includes('typescript') && !remove.includes('{{'), 'the remove guide names the server and has no placeholder')

  const kotlin = sandbox.IDE_LSP_SERVERS.find((entry) => entry.id === 'kotlin')
  check(kotlin.server === 'dsh-lsp-kotlin' && kotlin.license === 'MIT' && kotlin.bin === 'dsh-lsp-kotlin',
    'the Kotlin entry points at dsh-lsp-kotlin')
  const kotlinInstall = sandbox.ideLspGuide(kotlin, 'install', trZh)
  check(kotlinInstall.includes('npm install -g dsh-lsp-kotlin'), 'the Kotlin guide installs dsh-lsp-kotlin from npm')
  check(kotlinInstall.includes("'.kt': kotlin") && kotlinInstall.includes("'.kts': kotlin"),
    'the Kotlin guide maps both extensions to the kotlin language id')
  check(kotlinInstall.includes("'<npm 全局包目录>/dsh-lsp-kotlin/bin/dsh-lsp-kotlin.mjs'"),
    'the snippet resolves the Kotlin server entry under the package directory')
  check(kotlinInstall.includes(trZh(kotlin.noteKey)), 'the Kotlin guide carries the entry\'s own caveat')
  check(!kotlinInstall.includes('{{') && !kotlinInstall.includes('JetBrains'), 'the Kotlin guide has no placeholder and no JetBrains leftovers')
  const kotlinRemove = sandbox.ideLspGuide(kotlin, 'remove', trZh)
  check(kotlinRemove.includes('npm uninstall -g dsh-lsp-kotlin') && !kotlinRemove.includes('{{'),
    'the Kotlin remove guide carries the removal command')
  const javaRemove = sandbox.ideLspGuide(sandbox.IDE_JAVA_LSP_ENTRY, 'remove', trZh)
  check(javaRemove.includes('dsh-lsp-java') && javaRemove.includes('config.servers')
    && javaRemove.includes('npm uninstall --prefix "$HOME/.local/lib/dsh-lsp" dsh-lsp-java')
    && !javaRemove.includes('{{'),
  'Java uses its own remove guide with the per-user prefix cleanup')

  const noProvider = Object.assign(new Error('failed'), { code: 'LSP_UNAVAILABLE', detail: 'no LSP provider handles "a.py"' })
  check(sandbox.ideLspNoProvider(noProvider) === true, 'a mounted seam without a provider counts as missing')
  check(sandbox.ideLspNoProvider('LSP_UNAVAILABLE — no LSP provider handles "a.py" (goToDefinition)') === true,
    'the browse failure text counts as missing too')
  check(sandbox.ideLspNoProvider('lsp-unavailable') === false, 'an unmounted seam is not "missing server"')
  check(sandbox.ideLspNoProvider(Object.assign(new Error('x'), { code: 'LSP_SERVER_ERROR' })) === false,
    'a server error is not "missing server"')

  const knownLog = []
  const fakeStore = { setLspKnown: (lang, status) => knownLog.push([lang, status]) }
  const hint = sandbox.ideLspSetupHint(fakeStore, 'a.py', noProvider)
  check(hint?.id === 'python', 'a Python click points at the python entry', hint?.id)
  check(knownLog.some(([lang, status]) => lang === 'py' && status === 'missing'), 'the python language is marked as not configured')
  const kotlinHint = sandbox.ideLspSetupHint(fakeStore, 'a.kt', noProvider)
  check(kotlinHint?.id === 'kotlin', 'a Kotlin click points at the kotlin entry', kotlinHint?.id)
  check(knownLog.some(([lang, status]) => lang === 'kotlin' && status === 'missing'), 'the Kotlin language is marked as not configured')
  check(sandbox.ideLspSetupHint(fakeStore, 'a.lua', noProvider) === undefined, 'a language outside the catalog gets no guide')

  check(sandbox.ideLspStateOf({ langs: ['ts', 'js'] }, { ts: 'ok' }) === 'ok', 'one connected language is enough to show connected')
  check(sandbox.ideLspStateOf({ langs: ['ts', 'js'] }, { ts: 'missing', js: 'missing' }) === 'missing', 'all missing shows not configured')
  check(sandbox.ideLspStateOf({ langs: ['ts', 'js'] }, {}) === '', 'never queried shows not checked')
  // 检测把「未检测」变成可行动的结论：命令不在 → 未安装；命令在但没接 → 未配置。
  check(sandbox.ideLspStateOf({ id: 'python', langs: ['py'] }, {}, { python: { found: false } }) === 'absent',
    'a missing command shows "not installed"')
  check(sandbox.ideLspStateOf({ id: 'python', langs: ['py'] }, {}, { python: { found: true, path: '/usr/bin/pyright-langserver' } }) === 'installed',
    'an installed command that was never queried shows "installed"')
  check(sandbox.ideLspStateOf({ id: 'python', langs: ['py'] }, { py: 'missing' }, { python: { found: true } }) === 'missing',
    'installed but unconfigured stays "not configured"')
  check(sandbox.ideLspStateOf({ id: 'python', langs: ['py'] }, { py: 'missing' }, { python: { found: false } }) === 'absent',
    'an uninstalled command wins over "not configured"')
  check(sandbox.ideLspStateOf({ id: 'python', langs: ['py'] }, { py: 'ok' }, { python: { found: false } }) === 'ok',
    'a working connection stays connected even if the command is not on PATH')
}

// ---- 用法列表：按行合并，次数按出现次数（IDEA 口径）----
{
  const usageRows = new Function(`${grabSource('ideUsageRows', '65-lsp.js')}\nreturn ideUsageRows`)()
  const keyOf = (location) => `${location.path}:${location.line}`
  const merged = usageRows([
    { path: 'A.java', line: 10 },
    { path: 'A.java', line: 10 },
    { path: 'B.java', line: 5 },
    { path: 'B.java', line: 5 },
    { path: 'B.java', line: 5 },
  ], keyOf)
  check(merged.total === 5, 'the total counts every occurrence', String(merged.total))
  check(merged.rows.length === 2, 'the rows stay one per line', String(merged.rows.length))
  check(merged.rows[0].uses === 2 && merged.rows[1].uses === 3, 'each row carries its own occurrence count',
    `${merged.rows[0].uses}/${merged.rows[1].uses}`)
  check(usageRows([], keyOf).total === 0 && usageRows([], keyOf).rows.length === 0, 'no references is no rows')

  // 行合并后次数不能丢：读片段的那一步必须把 uses 带过去。
  // grabSource 从 `function` 开始截，`async` 前缀要自己补回来。
  const withSnippets = new Function(`
    const ideEnclosingDeclaration = () => undefined
    const ideSymbolsOf = async () => ({ ok: false, reason: 'unavailable' })
    const ideUsageFileParts = (path) => ({ module: '', package: '', className: String(path).replace(/\\.java$/, '') })
    const ideMethodSignatureOf = () => ''
    ${grabSource('IDE_ENCLOSING_KINDS', '65-lsp.js')}
    ${grabSource('ideEnclosingSymbolOf', '65-lsp.js')}
    async ${grabSource('ideLineText', '65-lsp.js')}
    async ${grabSource('ideWithSnippets', '65-lsp.js')}
    return ideWithSnippets
  `)()
  const fakeStore = {
    getState: () => ({ sessionId: 's', rootPath: '/ws' }),
    readText: async () => ({ ok: true, value: 'one\ntwo\nthree' }),
  }
  const rows = await withSnippets(fakeStore, [{ path: 'A.java', line: 2, uses: 3 }])
  check(rows.length === 1 && rows[0].uses === 3 && rows[0].snippet === 'two', 'the snippet step keeps the occurrence count',
    JSON.stringify(rows[0]))

  // 用法树：IDEA 的「模块 → 包 → 类 → 方法 → 用法」，只分组、不递归。
  // 归属来自语法树：方法/构造器/初始化块/字段里取范围最小者，比正则可靠。
  const enclosingOf = new Function(`
    ${grabSource('IDE_ENCLOSING_KINDS', '65-lsp.js')}
    ${grabSource('ideEnclosingSymbolOf', '65-lsp.js')}
    return ideEnclosingSymbolOf
  `)()
  const outline = [
    { name: 'C', kind: 'class', startLine: 0, endLine: 40 },
    { name: 'CACHE', kind: 'field', startLine: 3, endLine: 3 },
    { name: 'selectPage(Query)', kind: 'method', startLine: 10, endLine: 14 },
    { name: 'static {}', kind: 'initializer', startLine: 20, endLine: 22 },
    { name: 'inner()', kind: 'method', startLine: 30, endLine: 32 },
  ]
  check(enclosingOf(outline, 12)?.name === 'selectPage(Query)', '方法体里的行归属该方法', JSON.stringify(enclosingOf(outline, 12)))
  check(enclosingOf(outline, 3)?.name === 'CACHE', '字段初始化器里的行归属该字段', JSON.stringify(enclosingOf(outline, 3)))
  check(enclosingOf(outline, 21)?.name === 'static {}', '静态块里的行归属静态块', JSON.stringify(enclosingOf(outline, 21)))
  check(enclosingOf([{ name: 'helper', kind: 'function', startLine: 5, endLine: 7 }], 6)?.name === 'helper',
    'PHP 顶层函数也算归属')
  check(enclosingOf([{ name: 'PAGE_SIZE', kind: 'constant', startLine: 2, endLine: 2 }], 2)?.name === 'PAGE_SIZE',
    'PHP 常量初始化器也算归属')
  check(enclosingOf(outline, 7) === undefined, '类本身不算归属（否则会显示类名冒充方法）')
  check(enclosingOf(outline, 99) === undefined, '范围外的行没有归属')
  check(enclosingOf(undefined, 1) === undefined, '没有大纲时安全返回')

  // 大纲命中时，方法标签直接用语法树给的签名，不再读文本猜。
  const withOutline = new Function(`
    const ideEnclosingDeclaration = () => { throw new Error('不该退回文本扫描') }
    const ideSymbolsOf = async () => ({ ok: true, symbols: [
      { name: 'C', kind: 'class', startLine: 0, endLine: 30 },
      { name: 'selectPage(PageQuery)', kind: 'method', startLine: 12, endLine: 16, selectionLine: 13 },
    ] })
    const ideUsageFileParts = () => ({ module: '', package: 'a', className: 'C' })
    const ideMethodSignatureOf = () => '不该用我'
    ${grabSource('IDE_ENCLOSING_KINDS', '65-lsp.js')}
    ${grabSource('ideEnclosingSymbolOf', '65-lsp.js')}
    async ${grabSource('ideLineText', '65-lsp.js')}
    async ${grabSource('ideWithSnippets', '65-lsp.js')}
    return ideWithSnippets
  `)()
  const outlineText = Array.from({ length: 20 }, (_, index) => `line ${index + 1}`).join('\n')
  const outlineRows = await withOutline({
    getState: () => ({ rootPath: '/ws' }),
    readText: async () => ({ ok: true, value: outlineText }),
  }, [{ path: 'C.java', line: 14, uses: 1 }])
  check(outlineRows[0].method === 'selectPage(PageQuery)' && outlineRows[0].methodLine === 14,
    '跳转行取语法树的 selectionLine（名字那一行），不是注解行', JSON.stringify({ method: outlineRows[0].method, methodLine: outlineRows[0].methodLine }))
  // 老服务器没有 selectionLine 时退回范围起始行，不能让点击落空。
  const legacyRows = await withOutline({
    getState: () => ({ rootPath: '/ws' }),
    readText: async () => ({ ok: true, value: outlineText }),
  }, [{ path: 'C.java', line: 14, uses: 1 }])
  check(typeof legacyRows[0].methodLine === 'number', '没有 selectionLine 时仍有可用的行号', String(legacyRows[0].methodLine))
  check(outlineRows[0].methodScope === 'method', '方法归属的 scope 是 method', outlineRows[0].methodScope)

  const treeHelpers = new Function([
    sourceFunction('ideUsageFileParts', '65-lsp.js'),
    sourceFunction('ideMethodSignatureOf', '65-lsp.js'),
    sourceFunction('ideGroupUsageRows', '65-lsp.js'),
    'return { ideUsageFileParts, ideMethodSignatureOf, ideGroupUsageRows }',
  ].join('\n'))()
  const parts = treeHelpers.ideUsageFileParts('order-service-application/src/main/java/com/a/b/C.java')
  check(parts.module === 'order-service-application', 'the first segment is the module', JSON.stringify(parts))
  check(parts.package === 'com.a.b', 'the package is the path after src/main/java', JSON.stringify(parts))
  check(parts.className === 'C', 'the file name without .java is the class', JSON.stringify(parts))
  const roots = treeHelpers.ideUsageFileParts('src/main/java/com/a/B.java')
  check(roots.module === '' && roots.package === 'com.a', 'a file at the workspace root has no module', JSON.stringify(roots))
  check(treeHelpers.ideMethodSignatureOf(['public Resp create(Req req, SourceEnum source) {'], 0, 'create') === 'create(Req, SourceEnum)',
    'the method label keeps the parameter types only', treeHelpers.ideMethodSignatureOf(['public Resp create(Req req, SourceEnum source) {'], 0, 'create'))
  check(treeHelpers.ideMethodSignatureOf(['private void m(Map<String, List<Foo>> map, int n) {'], 0, 'm') === 'm(Map<String, List<Foo>>, int)',
    'generic parameter commas do not split the list')
  check(treeHelpers.ideMethodSignatureOf(['void m(@Nullable String name) {'], 0, 'm') === 'm(String)', 'annotations are stripped from the label')
  check(treeHelpers.ideMethodSignatureOf(['public R create(Req req,', '        Source source) {'], 0, 'create') === 'create(Req, Source)',
    'a signature wrapped over two lines keeps its parameters')
  const flat = [
    { path: 'm/src/main/java/a/One.java', line: 10, method: 'create(Req)', methodLine: 5, className: 'One', module: 'm', package: 'a', snippet: 'x()', uses: 1 },
    { path: 'm/src/main/java/a/One.java', line: 20, method: 'create(Req)', methodLine: 5, className: 'One', module: 'm', package: 'a', snippet: 'y()', uses: 2 },
    { path: 'm/src/main/java/a/Two.java', line: 30, method: 'process(E)', methodLine: 8, className: 'Two', module: 'm', package: 'a', snippet: 'z()', uses: 1 },
  ]
  const grouped = treeHelpers.ideGroupUsageRows(flat)
  check(grouped.length === 1 && grouped[0].kind === 'module' && grouped[0].label === 'm', 'rows group under their module', JSON.stringify(grouped.map((node) => [node.kind, node.label, node.count])))
  check(grouped[0].children.length === 1 && grouped[0].children[0].kind === 'package', 'a module holds its packages')
  const classes = grouped[0].children[0].children
  check(classes.length === 2 && classes[0].count === 3 && classes[1].count === 1, 'classes carry their own result counts',
    JSON.stringify(classes.map((node) => [node.label, node.count])))
  const methods = classes[0].children
  check(methods.length === 1 && methods[0].label === 'create(Req)' && methods[0].children.length === 2, 'two usages in one method fold into one method node',
    JSON.stringify(methods.map((node) => [node.label, node.children.length])))
  check(methods[0].children[1].uses === 2, 'the usage row keeps its occurrence count')
}

// ---- 用法弹层：片段高亮、可缩放 ----
{
  const usageSnippet = new Function(`
    const ideTokenizeTracked = () => ({ runs: [{ text: 'public ', cls: 'iw-kw' }, { text: 'void', cls: '' }] })
    function ideLangOf() { return 'java' }
    const h = (type, props, child) => ({ cls: props.className, text: child })
    ${grabSource('ideUsageSnippet', '30-code.js')}
    return ideUsageSnippet
  `)()
  const nodes = usageSnippet('public void', 'A.java')
  check(Array.isArray(nodes) && nodes.length === 2, 'a snippet is split into tokenized runs', JSON.stringify(nodes))
  check(nodes?.[0]?.cls === 'iw-kw' && nodes[0].text === 'public ', 'a keyword run keeps its colour class')
  check(nodes?.[1] === 'void', 'an unstyled run stays plain text')
  check(usageSnippet('', 'A.java') === '', 'an empty snippet renders nothing')
}

// ---- 文本兜底只在 Java 里成立 ----
{
  const gateOf = new Function(`${grabSource('ideLangOf', '10-core.js')}\n${grabSource('ideJavaFallbacksApply', '65-lsp.js')}\nreturn ideJavaFallbacksApply`)()
  check(gateOf('src/main/java/demo/AfterSaleService.java') === true, 'Java 文件允许文本兜底')
  check(gateOf('src/main/resources/bootstrap.yml') === false, 'YAML 文件不跑 Java 文本兜底')
  check(gateOf('web/style.css') === false, 'CSS 文件不跑 Java 文本兜底')
  check(gateOf('package.json') === false, 'JSON 文件不跑 Java 文本兜底')
  check(gateOf('AGENTS.md') === false, 'Markdown 文件不跑 Java 文本兜底')
  check(gateOf('pom.xml') === false, 'XML 文件不跑 Java 文本兜底')

  // YAML 里的 `active` 不能被推成 `isActive(` 再去 Java 源码里找调用方。
  const textualOf = new Function(`
    ${grabSource('ideLangOf', '10-core.js')}
    ${grabSource('ideJavaFallbacksApply', '65-lsp.js')}
    ${sourceFunction('ideIsCommentLine', '65-lsp.js')}
    ${sourceFunction('ideCodeOnly', '65-lsp.js')}
    async ${sourceFunction('ideTextualCallers', '65-lsp.js')}
    const ideGrepQuery = async () => { throw new Error('非 Java 文件不应搜索工作区') }
    return ideTextualCallers
  `)()
  const rows = await textualOf(
    { getState: () => ({ rootPath: '/ws' }) },
    '/ws/src/main/resources/bootstrap.yml',
    { line: 20, character: 12 },
    'active',
    10,
  )
  check(Array.isArray(rows) && rows.length === 0, 'YAML 属性不产生 Java 调用方', JSON.stringify(rows))

  // 依赖源码标签（`#jar#<全限定名>`）也是 Java：文本兜底必须生效。
  check(gateOf('#jar#org.mybatis.spring.annotation.MapperScan') === true, 'jar 源码标签按 Java 跑文本兜底')

  const classNameOf = new Function(`
    ${sourceFunction('ideBasename', '10-core.js')}
    ${sourceFunction('ideClassName', '70-palette.js')}
    return ideClassName
  `)()
  check(classNameOf('#jar#org.mybatis.spring.annotation.MapperScan') === 'MapperScan',
    'jar 路径的类名取全限定名的最后一段', classNameOf('#jar#org.mybatis.spring.annotation.MapperScan'))
  check(classNameOf('src/main/java/demo/B.java') === 'B', '普通路径仍然去掉扩展名')

  // 语义查询绝不把合成路径发给语言服务：发了就是一条 LSP_UNAVAILABLE 横幅。
  const probe = new Function(`
    const ideLspUnsupported = new Set()
    let fetches = 0
    const fetch = async () => { fetches += 1; return { json: async () => ({ ok: true, value: {} }) } }
    const ideLspUrl = () => 'http://dsh.internal/dsh-ide/lsp'
    const ideLspUnsupportedBy = () => false
    const ideLogRecord = () => {}
    async ${sourceFunction('ideLspQuery', '65-lsp.js')}
    return { query: ideLspQuery, fetches: () => fetches }
  `)()
  let skippedCode = ''
  try {
    await probe.query({ operation: 'goToDefinition', filePath: '/ws/#jar#demo.B', workspaceRoot: '/ws', position: { line: 1, character: 1 } })
  } catch (error) {
    skippedCode = error?.code ?? ''
  }
  check(skippedCode === 'lsp-jar-source', 'jar 源码的语义查询在本地就停下', skippedCode)
  check(probe.fetches() === 0, '一个请求都不发给语言服务', String(probe.fetches()))

  // 依赖源码里点类型：按整词扫工作区，声明行不算引用。
  const typeRefsOf = new Function(`
    const ideRegexEscape = (text) => String(text)
    ${sourceFunction('ideIsCommentLine', '65-lsp.js')}
    ${sourceFunction('ideCodeOnly', '65-lsp.js')}
    ${grabSource('ideIsTypeDeclaration', '65-lsp.js')}
    ${grabSource('ideIsFieldDeclaration', '65-lsp.js')}
    const ideJavaFallbacksApply = (path) => String(path).endsWith('.java')
    const ideGrepQuery = async () => ({ ok: true, matches: [
      { path: 'src/Application.java', line: 12, text: '@MapperScan("com.x.mapper")' },
      { path: 'src/Config.java', line: 3, text: 'public interface MapperScan {' },
      { path: 'src/Other.java', line: 8, text: 'import org.mybatis.spring.annotation.MapperScan;' },
      { path: 'src/Doc.java', line: 5, text: ' * 通过 MapperScan 扫描' },
    ] })
    async ${sourceFunction('ideTextualTypeReferences', '65-lsp.js')}
    return ideTextualTypeReferences
  `)()
  const typeRows = await typeRefsOf({ getState: () => ({ rootPath: '/ws' }) }, '/ws/src/X.java', 'MapperScan', 10)
  check(typeRows.length === 2, '类型引用排除了声明行', JSON.stringify(typeRows.map((row) => `${row.path}:${row.line}`)))
  const nonJavaTypeRows = await typeRefsOf({ getState: () => ({ rootPath: '/ws' }) }, '/ws/src/X.ts', 'MapperScan', 10)
  check(nonJavaTypeRows.length === 0, '类型引用文本扫描不处理非 Java 文件', JSON.stringify(nonJavaTypeRows))
  check(typeRows[0]?.line === 12 && typeRows[1]?.line === 8, '注解与 import 都算类型引用', JSON.stringify(typeRows))

  // 方法参数的类型没有写在行首：jar 源码里 `importingClassMetadata.getX()` 也要能定位。
  const parameterTypeOf = new Function(`
    ${sourceFunction('ideRegexEscape', '65-lsp.js')}
    ${grabSource('ideParameterTypeOf', '65-lsp.js')}
    return ideParameterTypeOf
  `)()
  check(parameterTypeOf(['    public void run(AnnotationMetadata importingClassMetadata, int n) {'], 'importingClassMetadata') === 'AnnotationMetadata',
    '方法参数的类型来自签名', parameterTypeOf(['    public void run(AnnotationMetadata importingClassMetadata, int n) {'], 'importingClassMetadata'))
  check(parameterTypeOf(['        importingClassMetadata.getX();'], 'importingClassMetadata') === '',
    '调用行不算参数声明')

  // jar 里的注解属性按「注解被用在哪」找，不按方法名找。
  const annotationFiles = {
    'src/Application.java': [
      '@EnableFeignClients(basePackages = "com.x")',
      'class Application {}',
    ],
    'src/Config.java': [
      '@OperateLog(operateType = "X")',
      'class Config {}',
    ],
    'src/Multi.java': [
      '@OperateLog(',
      '    module = "order",',
      '    bizNo = "N1"',
      ')',
      'class Multi {}',
    ],
    'src/Comment.java': [
      '// @OperateLog(operateType = "OLD") 是历史写法',
      '/**',
      ' * @OperateLog(operateType = "DOC")',
      ' */',
      'class Comment {}',
    ],
    'src/Shorthand.java': [
      '@EnableFeignClients("com.y")',
      'class Shorthand {}',
    ],
    // 缩进的方法级注解：grep 回的是 trim 过的行，列号必须按原行算。
    'src/Indented.java': [
      'class Indented {',
      '    @OperateLog(operateType = "Y")',
      '    void run() {}',
      '}',
    ],
  }
  const annotationOf = new Function(`
    const IDE_MAX_TEXTUAL_FILES = 12
    const ideJavaFallbacksApply = (path) => String(path).startsWith('#jar#')
    const annotationFiles = ${JSON.stringify(annotationFiles)}
    const ideGrepQuery = async () => ({ ok: true, matches: [
      { path: 'src/Application.java', line: 1, text: '@EnableFeignClients(basePackages = "com.x")' },
      { path: 'src/Config.java', line: 1, text: '@OperateLog(operateType = "X")' },
      { path: 'src/Multi.java', line: 1, text: '@OperateLog(' },
      { path: 'src/Comment.java', line: 1, text: '// @OperateLog(operateType = "OLD") 是历史写法' },
      { path: 'src/Comment.java', line: 3, text: ' * @OperateLog(operateType = "DOC")' },
      { path: 'src/Shorthand.java', line: 1, text: '@EnableFeignClients("com.y")' },
      { path: 'src/Indented.java', line: 2, text: '@OperateLog(operateType = "Y")' },
    ] })
    const store = {
      getState: () => ({ rootPath: '/ws', sessionId: 's' }),
      readText: async (sessionId, root, path) => ({ ok: true, value: (annotationFiles[path] ?? []).join('\\n') }),
    }
    const lineOf = (rows, line) => rows[line - 1] ?? ''
    ${sourceFunction('ideRegexEscape', '65-lsp.js')}
    ${sourceFunction('ideIsCommentLine', '65-lsp.js')}
    ${sourceFunction('ideCodeOnly', '65-lsp.js')}
    ${sourceFunction('ideAnnotationBlock', '65-lsp.js')}
    ${sourceFunction('ideAnnotationSetsAttribute', '65-lsp.js')}
    ${grabSource('ideLineDeclaresMethod', '65-lsp.js')}
    ${grabSource('ideAnnotationDeclaredName', '65-lsp.js')}
    async ${sourceFunction('ideTextualAnnotationUses', '65-lsp.js')}
    return (tabPath, lines, position, name, limit) => ideTextualAnnotationUses(store, tabPath, lines, position, name, limit)
  `)()
  const enableLines = ['public @interface EnableFeignClients {', '    String[] value() default {};', '}']
  const enableRows = await annotationOf(
    '#jar#org.springframework.cloud.openfeign.EnableFeignClients',
    enableLines,
    { line: 1, character: 17 },
    'value',
    10,
  )
  check(enableRows.length === 1 && enableRows[0].path === 'src/Shorthand.java', 'value 只列简写用法，设置了别的属性不算', JSON.stringify(enableRows.map((row) => `${row.path}:${row.line}`)))

  const operateLines = [
    'public @interface OperateLog {',
    '    String operateType();',
    '    String bizNo() default "";',
    '}',
  ]
  const operateRows = await annotationOf(
    '#jar#com.x.log.OperateLog',
    operateLines,
    { line: 1, character: 11 },
    'operateType',
    10,
  )
  check(operateRows.length === 2 && operateRows[0].path === 'src/Config.java' && operateRows[1].path === 'src/Indented.java',
    'operateType 只列设置了它的注解（含缩进的方法级注解）', JSON.stringify(operateRows.map((row) => `${row.path}:${row.line}`)))

  const bizNoRows = await annotationOf(
    '#jar#com.x.log.OperateLog',
    operateLines,
    { line: 2, character: 11 },
    'bizNo',
    10,
  )
  check(bizNoRows.length === 1 && bizNoRows[0].path === 'src/Multi.java' && bizNoRows[0].line === 3,
    'bizNo 只列真正赋值的地方，且落到赋值行', JSON.stringify(bizNoRows.map((row) => `${row.path}:${row.line}`)))
}

// ---- ⌘+单击：YAML 不跑 Java 兜底，Java 仍然跑 ----
{
  const makeBrowse = (calls) => new Function('calls', `
    const ideAbs = (root, path) => root + '/' + path
    const ideNow = () => 0
    const ideLangOf = (path) => String(path).endsWith('.java') ? 'java' : 'yaml'
    const ideJavaFallbacksApply = (path) => ideLangOf(path) === 'java'
    const ideLspPayload = () => ({})
    const ideLspQuery = async () => ({ locations: [] })
    const ideContractNames = () => []
    const ideClassName = () => ''
    const ideLocationKey = (location) => location.path + ':' + location.line
    const ideUsageRows = (list) => ({ rows: [], total: 0 })
    const ideReferenceIsDeclaration = () => false
    const ideWithSnippets = async (store, list) => list
    const ideLspFailureText = () => ''
    const ideContractReferences = async () => { calls.push('contract'); return [] }
    const ideTextualCallers = async () => { calls.push('textual'); return [] }
    const ideTextualImplementations = async () => { calls.push('implText'); return [] }
    async ${sourceFunction('ideLspBrowse', '65-lsp.js')}
    return ideLspBrowse
  `)(calls)
  const fakeStore = {
    getState: () => ({ rootPath: '/ws' }),
    readLines: async () => ['spring:', '  profiles:', '    active: dev'],
    setLspKnown: () => {},
  }
  const limits = { callers: 10, implementations: 10 }
  const position = { line: 2, character: 8 }

  const yamlCalls = []
  const yaml = await makeBrowse(yamlCalls)(fakeStore, '/ws/bootstrap.yml', position, limits, undefined, undefined, 'active')
  check(Array.isArray(yaml?.callers) && yaml.callers.length === 0 && Array.isArray(yaml?.textual) && yaml.textual.length === 0,
    'YAML 的用法弹层不返回任何行', JSON.stringify(yaml?.callers))
  check(yamlCalls.length === 0, 'YAML 不调用访问器/文本调用方/implements 扫描', yamlCalls.join(','))

  const javaCalls = []
  const java = await makeBrowse(javaCalls)(fakeStore, '/ws/src/A.java', position, limits, undefined, undefined, 'active')
  check(javaCalls.includes('textual') && javaCalls.includes('implText'),
    'Java 文件仍然走文本兜底', javaCalls.join(','))
  check(Array.isArray(java?.textual) && java.textual.length === 0, 'Java 的文本兜底结果如实为空', JSON.stringify(java?.textual))
}

console.log('\nGit bar: 常驻底栏的高度')

// 脱离后是一条贴底的条，高度与停靠态共用 gitWindowHeight，只在渲染时按视口
// 再夹一次（窗口比上次小的时候，存下来的高度可能已经摆不下）。
const gitBarAt = (viewportHeight) => new Function(
  'globalThis',
  [
    grabSource('ideClamp', '10-core.js'),
    grabSource('ideGitBarHeight', '10-core.js'),
    'return ideGitBarHeight',
  ].join('\n'),
)({ innerHeight: viewportHeight })

const barOnDesktop = gitBarAt(900)
check(barOnDesktop({ gitWindowHeight: 280 }) === 280,
  '默认沿用停靠态的高度', String(barOnDesktop({ gitWindowHeight: 280 })))
check(barOnDesktop({ gitWindowHeight: 10 }) === 140,
  '再矮也停在 140px', String(barOnDesktop({ gitWindowHeight: 10 })))
check(barOnDesktop({ gitWindowHeight: 9999 }) === Math.floor(900 * 0.55),
  '再高也停在 55vh', String(barOnDesktop({ gitWindowHeight: 9999 })))
check(barOnDesktop({}) === 280,
  '没有高度时按默认 280', String(barOnDesktop({})))
check(gitBarAt(400)({ gitWindowHeight: 280 }) === 220,
  '矮窗口按 55vh 收回来', String(gitBarAt(400)({ gitWindowHeight: 280 })))
check(gitBarAt(200)({ gitWindowHeight: 280 }) === 140,
  '更矮的窗口不会把底栏压到看不见', String(gitBarAt(200)({ gitWindowHeight: 280 })))

store.dispose()
console.log(failures === 0 ? '\nall checks passed' : `\n${failures} check(s) failed`)
process.exit(failures === 0 ? 0 : 1)
