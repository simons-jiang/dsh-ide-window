/**
 * The workspace file tree: lazy directories, a name filter over loaded
 * directories, and the column resizer.
 *
 * Only expanded directories are listed, so the first paint costs one Host call.
 * Expansion also subscribes that directory to the change stream (the store owns
 * the subscription), which is what makes a file the agent just wrote appear
 * without a manual refresh.
 */

/** Indentation per depth level, in px. */
const IDE_INDENT = 14

/**
 * Java declaration kinds learned from the Host, keyed by `${root}|${path}`.
 *
 * The tree is file-based, but the Java badge says what the file declares;
 * the Host reads the first few KB of each file, and this cache keeps a redraw
 * from asking twice. `''` means "asked, no declaration found".
 */
const ideJavaKinds = new Map()
const ideJavaKindsPending = new Set()
const IDE_JAVA_KINDS_TTL_MS = 30000
const IDE_JAVA_KINDS_LIMIT = 2000

/** 文件树和标签页共用的 Java 类型读音：缓存存的是 `{ kind, at }`。 */
function ideJavaKindOf(root, path) {
  return ideJavaKinds.get(`${root}|${path}`)?.kind ?? ''
}

/**
 * Ask the Host for the Java kinds of `paths` that are not cached yet.
 *
 * Both the tree and the tab strip use this: the cache is shared, so a file the
 * tree already identified costs the tabs nothing.
 */
function ideRequestJavaKinds(root, paths, done) {
  const wanted = new Set()
  const pendingKeys = []
  for (const path of paths) {
    if (typeof path !== 'string' || !path.endsWith('.java')) continue
    const key = `${root}|${path}`
    const cached = ideJavaKinds.get(key)
    if (cached !== undefined && Date.now() - cached.at < IDE_JAVA_KINDS_TTL_MS) continue
    if (ideJavaKindsPending.has(key)) continue
    ideJavaKindsPending.add(key)
    pendingKeys.push(key)
    wanted.add(path)
  }
  if (wanted.size === 0) return
  const missing = [...wanted]
  // One directory can hold hundreds of long package paths; the Host caps the body,
  // so ask in batches instead of losing the whole directory to a 413.
  const batches = []
  for (let index = 0; index < missing.length; index += 120) batches.push(missing.slice(index, index + 120))
  void (async () => {
    let answered = false
    try {
      for (const batch of batches) {
        const found = await ideKindsQuery(root, batch)
        if (found.ok !== true) continue
        answered = true
        for (const rel of batch) {
          ideJavaKinds.set(`${root}|${rel}`, {
            kind: typeof found.kinds[rel] === 'string' ? found.kinds[rel] : '',
            at: Date.now(),
          })
          while (ideJavaKinds.size > IDE_JAVA_KINDS_LIMIT) {
            const oldest = ideJavaKinds.keys().next()
            if (oldest.done === true) break
            ideJavaKinds.delete(oldest.value)
          }
        }
      }
    } finally {
      for (const key of pendingKeys) ideJavaKindsPending.delete(key)
      if (answered) done()
    }
  })()
}

/**
 * Directory listing order: folders first, then files, each group by name.
 *
 * The Host lists a directory the way the filesystem hands it over; an IDE
 * groups directories ahead of files so the shape of a module stays readable.
 */
function ideTreeOrder(left, right) {
  const leftDir = left?.type === 'directory' ? 0 : 1
  const rightDir = right?.type === 'directory' ? 0 : 1
  if (leftDir !== rightDir) return leftDir - rightDir
  return String(left?.name ?? '').localeCompare(String(right?.name ?? ''), undefined, {
    numeric: true,
    sensitivity: 'base',
  })
}

/**
 * The name class for one porcelain status code, the way an IDE paints it:
 * changed files in blue-green, new ones in brown-red.
 */
function ideVcsClass(status) {
  const text = String(status ?? '')
  if (text === '') return ''
  if (text === '??' || text.includes('A')) return 'vcs-added'
  if (text.includes('M') || text.includes('R') || text.includes('C') || text.includes('T')) return 'vcs-modified'
  return ''
}

/** One tree row. */
function IdeTreeRow({ entry, depth, node, state, store, tr }) {
  const isDir = entry.type === 'directory'
  const open = isDir && state.expanded.includes(entry.path)
  const active = !isDir && state.activePath === entry.path
  const javaKind = isDir ? '' : ideJavaKindOf(state.rootPath, entry.path)
  const vcs = isDir ? '' : ideVcsClass(state.vcs?.[entry.path])
  const depthPx = 8 + depth * IDE_INDENT
  return h('div', {
    className: `iw-row${active ? ' active' : ''}${isDir && !open ? ' dim' : ''}`,
    style: { paddingLeft: `${depthPx}px` },
    role: 'treeitem',
    'data-iw-path': entry.path,
    'aria-expanded': isDir ? (open ? 'true' : 'false') : undefined,
    'aria-selected': active ? 'true' : 'false',
    title: entry.path,
    onClick: () => {
      if (isDir) store.toggleDir(entry.path)
      else store.openFile(entry.path)
    },
    onContextMenu: (event) => {
      event.preventDefault()
      store.setTreeMenu({ path: entry.path, isDir, x: event.clientX, y: event.clientY })
    },
  }, [
    h('span', { key: 'tw', className: 'iw-twisty' }, isDir ? h(IdeChevron, { open, size: 12 }) : null),
    h('span', { key: 'ic', className: 'iw-icon' }, isDir
      ? h(IdeFolderIcon, { open, size: IDE_FOLDER_ICON_SIZE })
      : h(IdeEntryIcon, { name: entry.name, kind: javaKind })),
    h('span', { key: 'nm', className: `iw-name${vcs === '' ? '' : ` ${vcs}`}` }, entry.name),
  ])
}

/** Child rows of one loaded directory. */
function IdeTreeBranch({ path, depth, state, store, tr, rows }) {
  const node = state.dirs[path]
  if (node === undefined) return null
  if (node.status === 'loading' && (node.entries ?? []).length === 0) {
    rows.push(h('div', {
      key: `${path}#loading`,
      className: 'iw-hint',
      style: { paddingLeft: `${8 + depth * IDE_INDENT}px` },
    }, tr('loadingTree')))
    return null
  }
  if (node.status === 'error') {
    rows.push(h('div', {
      key: `${path}#error`,
      className: 'iw-hint error',
      style: { paddingLeft: `${8 + depth * IDE_INDENT}px` },
    }, `${tr('errorPrefix')}${node.error}`))
    return null
  }
  const entries = node.entries ?? []
  if (entries.length === 0 && path === '') {
    rows.push(h('div', { key: 'empty', className: 'iw-hint' }, tr('emptyDir')))
    return null
  }
  const ordered = entries.filter((entry) => !ideIsHiddenEntry(entry)).sort(ideTreeOrder)
  for (const entry of ordered) {
    rows.push(h(IdeTreeRow, {
      key: entry.path,
      entry,
      depth,
      node,
      state,
      store,
      tr,
    }))
    if (entry.type === 'directory' && state.expanded.includes(entry.path)) {
      IdeTreeBranch({ path: entry.path, depth: depth + 1, state, store, tr, rows })
    }
  }
  if (node.truncated === true) {
    rows.push(h('div', {
      key: `${path}#truncated`,
      className: 'iw-hint',
      style: { paddingLeft: `${8 + depth * IDE_INDENT}px` },
    }, tr('truncated')))
  }
  return null
}

/**
 * Metadata other tools drop beside the sources.
 *
 * Eclipse's project model forces `.project`, `.classpath`, `.settings` and
 * `.factorypath` next to each imported Maven module — unavoidable for a Java
 * language server, and noise for someone who already lives in an IDE. They stay
 * on disk; the tree simply does not show them.
 */
const IDE_HIDDEN_NAMES = new Set(['.project', '.classpath', '.factorypath', '.settings', '.dsh-tmp'])

/** Whether one directory entry is tool metadata the tree suppresses. */
function ideIsHiddenEntry(entry) {
  return IDE_HIDDEN_NAMES.has(entry.name)
}

/** One workspace-search result: file name with its directory beside it. */
function IdeSearchRow({ match, store, tr }) {
  const split = ideSplitPath(match.path)
  return h('button', {
    type: 'button',
    className: 'iw-result',
    title: match.path,
    onClick: () => {
      store.setFilter('')
      store.openAt(match.path)
    },
  }, [
    h('span', { key: 'n', className: 'iw-result-name' }, split.name),
    h('span', { key: 'd', className: 'iw-result-dir' }, split.dir),
  ])
}

/** The result list shown while the search box has a query. */
function IdeSearchRows({ store, state, tr }) {
  const search = state.search ?? { status: 'idle', matches: [] }
  const total = (search.matches ?? []).length
  const header = search.status === 'loading'
    ? tr('searching')
    : search.status === 'error'
      ? `${tr('searchFailed')}: ${search.error}`
      : `${total} ${tr('searchResults')}${search.truncated === true ? ` ${tr('searchTruncated')}` : ''}`
  const rows = [h('div', { key: 'head', className: 'iw-hint' }, header)]
  if (search.status === 'ready' && total === 0) {
    rows.push(h('div', { key: 'none', className: 'iw-hint' }, tr('noSearchResults')))
  }
  for (const match of search.matches ?? []) {
    rows.push(h(IdeSearchRow, { key: `s:${match.path}`, match, store, tr }))
  }
  return rows
}

/** The tree column. */
function IdeTree({ store, state, tr }) {
  const inputRef = useRef(null)
  const searching = state.filter.trim() !== ''
  // Ask once per loaded directory for the Java kinds it does not know yet; the
  // stamp re-paints the rows when answers arrive.
  const [, setKindStamp] = useState(0)
  useEffect(() => {
    const root = state.rootPath
    if (root === '') return undefined
    const paths = []
    for (const node of Object.values(state.dirs ?? {})) {
      for (const entry of node?.entries ?? []) {
        if (entry?.type === 'file') paths.push(entry.path)
      }
    }
    let cancelled = false
    ideRequestJavaKinds(root, paths, () => {
      if (!cancelled) setKindStamp((value) => value + 1)
    })
    return () => { cancelled = true }
  }, [state.dirs, state.rootPath])

  // Reveal: scroll the row the store asked for. The effect also runs when a
  // directory finishes loading, so it lands after the ancestors are painted.
  const treeRef = useRef(null)
  useEffect(() => {
    const signal = state.revealFile
    const container = treeRef.current
    if (signal === null || signal === undefined || container === null) return undefined
    let row
    for (const candidate of container.querySelectorAll('[data-iw-path]')) {
      if (candidate.getAttribute('data-iw-path') === signal.path) {
        row = candidate
        break
      }
    }
    if (row === undefined) return undefined
    row.scrollIntoView({ block: 'center' })
    row.classList.add('flash')
    const timer = setTimeout(() => row.classList.remove('flash'), 1200)
    return () => {
      clearTimeout(timer)
      row.classList.remove('flash')
    }
  }, [state.revealFile, state.dirs])

  // Escape clears the filter box while it holds focus, without touching the open
  // tabs. There is deliberately **no** shortcut that jumps to the box: such a
  // binding lives in the window-level dispatcher, which fires even when the tree
  // is not mounted (then it swallows the key and does nothing), so clicking the
  // input is the only way in.
  useEffect(() => {
    const onKey = (event) => {
      if (event.key !== 'Escape') return
      if (globalThis.document?.activeElement !== inputRef.current) return
      store.setFilter('')
    }
    globalThis.addEventListener('keydown', onKey)
    return () => globalThis.removeEventListener('keydown', onKey)
  }, [store])

  const rows = searching ? IdeSearchRows({ store, state, tr }) : []
  if (!searching) {
    IdeTreeBranch({ path: '', depth: 0, state, store, tr, rows })
  }
  return h('div', {
    className: 'iw-tree',
    ref: treeRef,
    style: { width: `${state.treeWidth}px` },
    role: 'tree',
    'aria-label': tr('files'),
  }, [
    h('div', { key: 'tools', className: 'iw-tree-tools' }, [
      h('button', {
        key: 'reveal',
        type: 'button',
        className: 'iw-tree-tool',
        title: tr('treeLocate'),
        'aria-label': tr('treeLocate'),
        onClick: () => {
          if (!store.revealActive()) store.setNotice(tr('treeRevealNone'))
        },
      }, h(IdeLocateIcon, { size: 14 })),
      h('button', {
        key: 'expand',
        type: 'button',
        className: 'iw-tree-tool',
        title: tr('treeExpandAll'),
        'aria-label': tr('treeExpandAll'),
        onClick: () => {
          void store.expandAll().then((capped) => {
            if (capped === true) store.setNotice(tr('treeExpandLimit'))
          })
        },
      }, h(IdeExpandAllIcon, { size: 14 })),
      h('button', {
        key: 'collapse',
        type: 'button',
        className: 'iw-tree-tool',
        title: tr('treeCollapseAll'),
        'aria-label': tr('treeCollapseAll'),
        onClick: () => store.collapseAll(),
      }, h(IdeCollapseAllIcon, { size: 14 })),
    ]),
    h('div', { key: 'search', className: 'iw-search' }, [
      h('input', {
        key: 'input',
        ref: inputRef,
        type: 'search',
        value: state.filter,
        placeholder: tr('searchPlaceholder'),
        'aria-label': tr('searchPlaceholder'),
        onChange: (event) => store.setFilter(event.target.value),
      }),
      state.filter === ''
        ? null
        : h('button', {
          key: 'clear',
          type: 'button',
          className: 'iw-btn',
          style: { height: '18px', minWidth: '18px', padding: '0' },
          title: tr('close'),
          onClick: () => store.setFilter(''),
        }, h(IdeCloseIcon, { size: 9 })),
    ]),
    h('div', { key: 'scroll', className: 'iw-tree-scroll' }, rows),
  ])
}

/** The drag handle between the tree and the editor. */
function IdeResizer({ store, state, tr }) {
  const dragRef = useRef(null)
  useEffect(() => () => dragRef.current?.abort(), [])
  const begin = (event) => {
    event.preventDefault()
    const startX = event.clientX
    const startWidth = state.treeWidth
    let nextWidth = startWidth
    const controller = new AbortController()
    dragRef.current?.abort()
    dragRef.current = controller
    const move = (moveEvent) => {
      nextWidth = startWidth + (moveEvent.clientX - startX)
      store.setTreeWidth(nextWidth, false)
    }
    const stop = () => {
      if (controller.signal.aborted) return
      controller.abort()
      if (dragRef.current === controller) dragRef.current = null
      store.setTreeWidth(nextWidth, true)
    }
    globalThis.addEventListener('pointermove', move, { signal: controller.signal })
    globalThis.addEventListener('pointerup', stop, { signal: controller.signal })
    globalThis.addEventListener('pointercancel', stop, { signal: controller.signal })
  }
  return h('div', {
    className: 'iw-resizer',
    role: 'separator',
    'aria-orientation': 'vertical',
    title: tr('treeWidthHint'),
    onPointerDown: begin,
  })
}

/* ── the file context menu ───────────────────────────────────────────── */

/** POST one Host route and unwrap its value. */
async function ideTreeRoute(name, body) {
  const base = typeof document !== 'undefined' && typeof document.baseURI === 'string'
    ? document.baseURI
    : 'http://dsh.internal/'
  const url = new URL(`dsh-ide/${name}`, base).href
  const report = (failure, detail) => {
    ideLogRecord('error', 'route', `${name} ${failure}`, detail)
    return failure
  }
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(ideSessionBody(body)),
    })
    const parsed = await response.json().catch(() => null)
    if (parsed === null) {
      // An unknown route is answered by the carrier, not by this plugin: the
      // running Host predates the route.
      if (response.status === 404 || response.status === 405) {
        return { ok: false, error: 'route-missing' }
      }
      return report(`http-${response.status}`, 'the route answered without JSON')
    }
    if (parsed.ok !== true) {
      return report(parsed.error?.code ?? 'route-failed', parsed.error?.message ?? '')
    }
    return { ok: true, value: parsed.value }
  } catch (error) {
    return report('network', error?.message ?? 'fetch failed')
  }
}

/** Put text on the clipboard, falling back to a selection copy. */
function ideCopyToClipboard(text) {
  // 同步路径先走：`execCommand('copy')` 只要在用户手势里调用就生效，不需要
  // 剪贴板权限，也能立刻拿到成败。`navigator.clipboard.writeText` 在权限被拒
  // 时只会异步 reject——返回值是 Promise，调用方当时看到的是「成功」，等拦截
  // 到了已经晚了：用户看到「已复制」，剪贴板里其实什么都没有（踩过）。
  try {
    const area = document.createElement('textarea')
    area.value = text
    area.setAttribute('readonly', '')
    area.style.position = 'fixed'
    area.style.top = '-1000px'
    area.style.opacity = '0'
    document.body.append(area)
    area.select()
    const copied = document.execCommand('copy')
    area.remove()
    if (copied) return true
  } catch {
    // 继续试异步接口
  }
  // 异步接口只在窗口有焦点时用：没焦点时它会弹系统的剪贴板权限确认，用户
  // 以为卡住了；有焦点时执行到这里说明 execCommand 失败，试一次还有意义。
  const focused = typeof document.hasFocus === 'function' ? document.hasFocus() : true
  const clip = globalThis.navigator?.clipboard
  if (focused && clip !== undefined && typeof clip.writeText === 'function') {
    void clip.writeText(text).catch(() => undefined)
    return true
  }
  return false
}

/** Absolute path of one workspace-relative path, in the platform's own form. */
function ideAbsolutePath(root, path) {
  const base = idePlatform.toPosix(root).replace(/\/+$/, '')
  const joined = path === '' ? base : `${base}/${idePlatform.toPosix(path)}`
  return idePlatform.toNative(joined)
}

/** Copy a value and say so in the banner. */
function ideCopyWithNotice(store, tr, text) {
  if (!ideCopyToClipboard(text)) {
    store.setNotice(tr('treeCopyFailed'))
    return
  }
  const shown = text.length > 90 ? `${text.slice(0, 87)}…` : text
  store.setNotice(`${tr('treeCopied')}: ${shown}`)
}

/** 路由守卫的拒绝码 → 文案键：宿主只回英文诊断，界面按当前语言说话。 */
const IDE_GUARD_ERROR_KEYS = {
  unauthenticated: 'guardUnauthenticated',
  'unknown-session': 'guardUnknownSession',
  'workspace-mismatch': 'guardWorkspaceMismatch',
  'read-only-session': 'guardReadOnly',
  'path-outside-workspace': 'guardOutsideWorkspace',
}

/** The banner text for one failed route call. */
function ideRouteErrorText(tr, result) {
  if (result.error === 'route-missing') return tr('treeRouteMissing')
  const guardKey = IDE_GUARD_ERROR_KEYS[result.error]
  if (guardKey !== undefined) return tr(guardKey)
  return String(result.message || result.error)
}

/** Fetch one file's patch and show it in the overlay. */
function ideShowPatch(store, tr, root, path, base, target) {
  void ideTreeRoute('patch', { workspaceRoot: root, path, base, target, context: 1000000 }).then((result) => {
    if (result.ok !== true) {
      store.setNotice(`${tr('treeDiffFailed')}: ${ideRouteErrorText(tr, result)}`)
      return
    }
    const value = result.value ?? {}
    if (value.untracked === true) {
      store.setNotice(tr('treeUntracked'))
      return
    }
    // Comparing a commit shows `<sha>^` as the base; the caret is noise.
    const reference = typeof value.base === 'string' && value.base !== 'HEAD'
      ? value.base.replace(/\^$/, '')
      : ''
    const title = `${ideBasename(path)}${reference === '' ? '' : ` · ${reference}`}`
    store.setTreePopup({
      kind: 'diff',
      title,
      base: typeof value.base === 'string' ? value.base : base,
      target: typeof value.target === 'string' ? value.target : target,
      text: typeof value.text === 'string' ? value.text : '',
      truncated: value.truncated === true,
    })
  })
}

/** Commits that touched a file, shown in the picker. */
function ideShowLog(store, tr, root, path, mode) {
  void ideTreeRoute('log', { workspaceRoot: root, path }).then((result) => {
    if (result.ok !== true) {
      store.setNotice(`${tr('treeLogFailed')}: ${ideRouteErrorText(tr, result)}`)
      return
    }
    const rows = Array.isArray(result.value?.rows) ? result.value.rows : []
    if (rows.length === 0) {
      store.setNotice(tr('treeNoHistory'))
      return
    }
    store.setTreePopup({ kind: 'pick', mode, path, title: `${ideBasename(path)} · ${tr('treeHistory')}`, rows })
  })
}

/** Branches and tags of the repository, shown in the picker. */
function ideShowRefs(store, tr, root, path) {
  void ideTreeRoute('refs', { workspaceRoot: root }).then((result) => {
    if (result.ok !== true) {
      store.setNotice(`${tr('treeRefsFailed')}: ${ideRouteErrorText(tr, result)}`)
      return
    }
    const rows = Array.isArray(result.value?.rows) ? result.value.rows : []
    if (rows.length === 0) {
      store.setNotice(tr('treeNoRefs'))
      return
    }
    store.setTreePopup({ kind: 'pick', mode: 'ref', path, title: `${ideBasename(path)} · ${tr('treeCompareRef')}`, rows })
  })
}

/** The file tree's context menu. */
function IdeTreeMenu({ store, state, tr, onReferenceToChat }) {
  const menu = state.treeMenu
  const placement = useMenuPlacement(menu?.x ?? 0, menu?.y ?? 0, 268)
  if (menu === null || menu === undefined) return null
  const path = menu.path
  const isDir = menu.isDir === true
  const root = state.rootPath
  const close = () => store.setTreeMenu(null)
  const then = (action) => () => {
    close()
    action()
  }
  const items = []
  if (!isDir) {
    items.push({ key: 'open', icon: IdeFileIcon, label: tr('treeOpen'), run: then(() => store.openFile(path)) })
  }
  items.push({ key: 'sep1', separator: true })
  if (!isDir) {
    items.push({
      key: 'copy-content',
      icon: IdeCopyIcon,
      label: tr('treeCopyContent'),
      run: then(() => {
        void ideTreeRoute('text', { workspaceRoot: root, path }).then((result) => {
          if (result.ok !== true) {
            store.setNotice(`${tr('treeCopyFailed')}: ${ideRouteErrorText(tr, result)}`)
            return
          }
          const value = result.value ?? {}
          if (value.truncated === true) store.setNotice(tr('treeTruncated'))
          ideCopyWithNotice(store, tr, typeof value.text === 'string' ? value.text : '')
        })
      }),
    })
  }
  items.push({
    key: 'copy-ref-chat',
    icon: IdeAtIcon,
    label: tr('treeReferenceToChat'),
    shortcut: 'copy-reference',
    run: then(() => {
      // 文件级引用就是类名（com.x.Y）；不是源码时交给 @路径 兜底。
      const reference = ideCodeReferenceOf(path, '')
      void (typeof onReferenceToChat === 'function' ? onReferenceToChat(path, isDir, '', reference) : undefined)
    }),
  })
  items.push({ key: 'copy-absolute', icon: IdeCopyIcon, label: tr('treeCopyPath'), run: then(() => ideCopyWithNotice(store, tr, ideAbsolutePath(root, path))) })
  items.push({ key: 'copy-relative', icon: IdeCopyIcon, label: tr('treeCopyRelative'), run: then(() => ideCopyWithNotice(store, tr, path)) })
  if (!isDir && /\.(java|kt|kts|scala|groovy)$/i.test(path)) {
    items.push({ key: 'copy-fqn', icon: IdeLinkIcon, label: tr('treeCopyFqn'), run: then(() => ideCopyWithNotice(store, tr, ideFqnOf(path))) })
  }
  if (!isDir && /\.(java|kt)$/i.test(path) && ideDataWindowAvailable()) {
    items.push({
      key: 'data-window',
      icon: IdeLinkIcon,
      label: tr('treeOpenInDataWindow'),
      shortcut: 'open-table',
      run: then(() => { void ideDataWindowOpenEntity(store, tr, root, path) }),
    })
  }
  if (!isDir) {
    items.push({ key: 'sep2', separator: true })
    items.push({ key: 'git', section: tr('treeGitSection') })
    items.push({
      key: 'annotate',
      icon: IdeDotIcon,
      label: tr('treeAnnotate'),
      run: then(() => {
        store.openFile(path)
        if ((store.getState().annotate ?? {})[path] !== true) store.toggleAnnotate(path)
      }),
    })
    items.push({ key: 'diff', icon: IdeLayersIcon, label: tr('treeDiff'), run: then(() => ideShowPatch(store, tr, root, path, 'HEAD', '')) })
    items.push({ key: 'history', icon: IdeClockIcon, label: tr('treeHistory'), run: then(() => ideShowLog(store, tr, root, path, 'history')) })
    items.push({ key: 'revision', icon: IdeMenuArrowLeftIcon, label: tr('treeCompareRevision'), run: then(() => ideShowLog(store, tr, root, path, 'revision')) })
    items.push({ key: 'ref', icon: IdeStackIcon, label: tr('treeCompareRef'), run: then(() => ideShowRefs(store, tr, root, path)) })
  }
  // A directory now leads the menu with a separator, which would be a stray line.
  const visible = items.filter((item, index) => item.separator !== true || (index > 0 && items[index - 1]?.separator !== true))
  const rows = visible.map((item) => {
    if (item.separator === true) return h('div', { key: item.key, className: 'iw-menu-sep' })
    if (item.section !== undefined) return h('div', { key: item.key, className: 'iw-menu-section' }, item.section)
    return h('button', {
      key: item.key,
      type: 'button',
      role: 'menuitem',
      className: 'iw-menu-item',
      ...ideShortcutTipAttributes(item.label, item.shortcut, state, tr),
      onClick: item.run,
    }, [
      h('span', { key: 'ic', className: 'iw-menu-icon' }, h(item.icon, { size: 13 })),
      h('span', { key: 'lb', className: 'iw-menu-label' }, item.label),
    ])
  })
  return h(React.Fragment, null, [
    h(IdeStyles, { key: 'style' }),
    h('div', {
      key: 'backdrop',
      className: 'iw-menu-backdrop',
      onPointerDown: close,
      onContextMenu: (event) => {
        event.preventDefault()
        close()
      },
    }, h('div', {
      key: 'menu',
      className: 'iw-menu',
      role: 'menu',
      'aria-label': tr('treeMenuLabel'),
      ref: placement.ref,
      style: placement.style,
      onPointerDown: (event) => event.stopPropagation(),
    }, rows)),
  ])
}

/**
 * Split a unified diff into side-by-side rows.
 *
 * Deleted and added runs are paired by position so a line that changed keeps
 * its old and new text on the same row; leftovers get an empty cell. Hunk
 * headers stay as separators. Metadata headers (`diff --git`, `---`, `+++`,
 * `index`) are consumed by the line-number walk and never rendered.
 */
function idePatchRows(text) {
  const rows = []
  let oldNo = 0
  let newNo = 0
  let deleted = []
  let added = []
  const flush = () => {
    const count = Math.max(deleted.length, added.length)
    for (let index = 0; index < count; index += 1) {
      const left = deleted[index] ?? null
      const right = added[index] ?? null
      rows.push({
        kind: left !== null && right !== null ? 'mod' : (left !== null ? 'del' : 'add'),
        left,
        right,
      })
    }
    deleted = []
    added = []
  }
  for (const raw of String(text ?? '').split('\n')) {
    if (raw.startsWith('diff --git ') || raw.startsWith('--- ') || raw.startsWith('+++ ') || raw.startsWith('index ')) continue
    if (raw.startsWith('@@')) {
      flush()
      const match = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(raw)
      if (match !== null) {
        oldNo = Number(match[1])
        newNo = Number(match[2])
      }
      rows.push({ kind: 'hunk', text: raw })
      continue
    }
    if (raw.startsWith('\\ No newline')) continue
    if (raw.startsWith('-')) {
      if (added.length > 0) flush()
      deleted.push({ no: oldNo, text: raw.slice(1) })
      oldNo += 1
      continue
    }
    if (raw.startsWith('+')) {
      added.push({ no: newNo, text: raw.slice(1) })
      newNo += 1
      continue
    }
    if (raw.startsWith(' ')) {
      flush()
      const line = raw.slice(1)
      rows.push({
        kind: 'context',
        left: { no: oldNo, text: line },
        right: { no: newNo, text: line },
      })
      oldNo += 1
      newNo += 1
    }
  }
  flush()
  return rows
}

/** One side's tone for a row: deletions red, additions green, modifications blue. */
function ideDiffTone(row, side) {
  if (row.kind === 'mod') return 'mod'
  if (row.kind === 'del' && side === 'old') return 'del'
  if (row.kind === 'add' && side === 'new') return 'add'
  return ''
}

/** Side-by-side diff body used by both the file tree and the Git window. */
function IdePatchDiff({ popup, tr }) {
  // Hunk headers are noise once the whole file is shown; the coloured rows and
  // aligned line numbers already say where the change is.
  const rows = idePatchRows(popup.text).filter((row) => row.kind !== 'hunk')
  const lang = ideLangOf(popup.path)
  const gridRef = useRef(null)
  // Open on the first changed row instead of the top of the file. The whole
  // diff is one vertical scroller, so both panes and their gutters stay locked.
  // Query the rendered rows rather than the `rows` array: the overlay may grow
  // after its first paint, and the first rendered change is the source of truth.
  useEffect(() => {
    const grid = gridRef.current
    if (grid === null) return undefined
    let frame = 0
    let timer = 0
    const apply = () => {
      const target = grid.querySelector('.iw-diff-code-row.add, .iw-diff-code-row.del, .iw-diff-code-row.mod')
      if (target === null) return
      const top = target.getBoundingClientRect().top - grid.getBoundingClientRect().top + grid.scrollTop
      grid.scrollTop = Math.max(0, top - Math.round(grid.clientHeight / 3))
    }
    const schedule = () => {
      globalThis.cancelAnimationFrame(frame)
      globalThis.clearTimeout(timer)
      frame = globalThis.requestAnimationFrame(apply)
      timer = globalThis.setTimeout(apply, 180)
    }
    const observer = typeof MutationObserver === 'function' ? new MutationObserver(schedule) : null
    observer?.observe(grid, { childList: true, subtree: true })
    schedule()
    return () => {
      globalThis.cancelAnimationFrame(frame)
      globalThis.clearTimeout(timer)
      observer?.disconnect()
    }
  }, [popup.path, popup.text])
  if (rows.length === 0) return h('div', { key: 'empty', className: 'iw-hint' }, tr('treeNoDiff'))
  const pane = (side) => {
    const gutter = []
    const code = []
    const key = side === 'old' ? 'left' : 'right'
    rows.forEach((row, index) => {
      const cell = row[key]
      const tone = ideDiffTone(row, side)
      gutter.push(h('div', {
        key: index,
        className: `iw-diff-no-cell${tone === '' ? '' : ` ${tone}`}`,
      }, cell === null || cell === undefined ? '' : String(cell.no)))
      code.push(h('div', {
        key: index,
        className: `iw-diff-code-row${tone === '' ? '' : ` ${tone}`}`,
        'data-iw-diff-row': index,
      }, cell === null || cell === undefined || cell.text === ''
        ? ' '
        : ideConflictRuns(ideTokenize(cell.text, lang))))
    })
    return h('div', { key: side, className: `iw-diff-pane ${side}` }, [
      h('div', { key: 'gutter', className: 'iw-diff-gutter' }, gutter),
      h('div', { key: 'code', className: 'iw-diff-code-scroll' }, code),
    ])
  }
  return h('div', { key: 'body', className: 'iw-diff-grid', ref: gridRef },
    h('div', { key: 'panes', className: 'iw-diff-panes' }, [pane('old'), pane('new')]))
}

/** The difference view and the revision pickers used by the tree menu. */
function IdeTreePopup({ store, state, tr }) {
  const popup = state.treePopup
  if (popup === null || popup === undefined) return null
  const close = () => store.setTreePopup(null)
  useEffect(() => {
    const onKey = (event) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      close()
    }
    globalThis.addEventListener('keydown', onKey, true)
    return () => globalThis.removeEventListener('keydown', onKey, true)
  }, [store])
  const card = (children) => h('div', {
    key: 'backdrop',
    className: 'iw-overlay',
    onPointerDown: close,
    onContextMenu: (event) => {
      event.preventDefault()
      close()
    },
  }, h('div', {
    key: 'card',
    className: 'iw-pop',
    onPointerDown: (event) => event.stopPropagation(),
  }, children))
  const head = (title) => h('div', { key: 'head', className: 'iw-pop-head' }, [
    h('span', { key: 't', className: 'iw-pop-name' }, title),
    h('button', { key: 'x', type: 'button', className: 'iw-pop-close', title: tr('close'), onClick: close }, '\u00d7'),
  ])
  if (popup.kind === 'diff') {
    return h('div', {
      key: 'backdrop',
      className: 'iw-overlay iw-overlay-top',
      onPointerDown: close,
      onContextMenu: (event) => {
        event.preventDefault()
        close()
      },
    }, h('div', {
      key: 'card',
      className: 'iw-pop iw-diff-pop',
      onPointerDown: (event) => event.stopPropagation(),
    }, [
      head(`${popup.title}${popup.truncated === true ? ` · ${tr('treeTruncated')}` : ''}`),
      h('div', { key: 'columns', className: 'iw-diff-columns' }, [
        h('span', { key: 'old', className: 'iw-diff-column' }, `${tr('diffOld')}  ${popup.base ?? ''}`),
        h('span', { key: 'new', className: 'iw-diff-column' }, `${tr('diffNew')}  ${popup.target === '' || popup.target === undefined ? tr('diffWorkingTree') : popup.target}`),
      ]),
      h(IdePatchDiff, { key: 'diff', popup, tr }),
    ]))
  }
  const pick = (row) => {
    close()
    const path = popup.path
    if (popup.mode === 'ref') ideShowPatch(store, tr, state.rootPath, path, row.name, '')
    else if (popup.mode === 'revision') ideShowPatch(store, tr, state.rootPath, path, row.sha, '')
    else ideShowPatch(store, tr, state.rootPath, path, `${row.sha}^`, row.sha)
  }
  return card([
    head(popup.title),
    h('div', { key: 'body', className: 'iw-pick-body' }, popup.rows.map((row) => h('button', {
      key: popup.mode === 'ref' ? row.name : row.sha,
      type: 'button',
      className: 'iw-pick-row',
      onClick: () => pick(row),
    }, popup.mode === 'ref'
      ? [
        h('span', { key: 'main', className: 'iw-pick-main' }, row.name),
        h('span', { key: 'sub', className: 'iw-pick-sub' }, row.kind === 'tag' ? tr('treeTag') : tr('treeBranch')),
      ]
      : [
        h('span', { key: 'main', className: 'iw-pick-main' }, `${row.sha} ${row.subject}`),
        h('span', { key: 'sub', className: 'iw-pick-sub' }, `${row.author} · ${row.date}`),
      ]))),
  ])
}
