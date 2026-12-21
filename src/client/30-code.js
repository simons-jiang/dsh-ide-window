/**
 * The editor column: the tab strip, the breadcrumb and the source view.
 */

/** Fallback row height when the CSS variable or a mounted row cannot be read. */
const IDE_LINE_HEIGHT = 20

/** Tab width used when measuring the widest line. */
const IDE_TAB_COLUMNS = 4

/** The pinned conversation chip at the head of the tab strip. */
/**
 * The modifier class of a pointer event: `meta` (⌘ on macOS, Ctrl elsewhere),
 * `alt`, `shift`, or `plain` when nothing is held.
 */
function ideGestureOf(event) {
  if (event.metaKey === true) return 'meta'
  if (event.ctrlKey === true) return 'ctrl'
  if (event.altKey === true) return 'alt'
  if (event.shiftKey === true) return 'shift'
  return 'plain'
}

/**
 * Whether a pointer gesture is the one a preference names.
 *
 * Windows and Linux use Ctrl as the primary modifier, so a stored `meta` there
 * means the Ctrl click rather than a second, distinct gesture.
 */
function ideGestureMatches(configured, detected, platform) {
  if (configured === detected) return true
  return platform !== 'macos' && configured === 'meta' && detected === 'ctrl'
}

function IdeChatTab({ onOpen, title, tr }) {
  const label = title ?? tr('backToChatHint')
  return h('div', {
    className: 'iw-tab chat',
    title: label,
    'data-iw-tip': label,
    role: 'tab',
    tabIndex: 0,
    onClick: onOpen,
    onKeyDown: (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault()
        onOpen()
      }
    },
  }, [
    h('span', { key: 'ic', style: { display: 'inline-flex', opacity: 0.75 } }, h(IdeChatIcon, { size: 13 })),
    h('span', { key: 'lb', className: 'iw-tab-label' }, tr('backToChat')),
  ])
}

/** One file tab. */
function IdeFileTab({ tab, kind, active, store, tr }) {
  return h('div', {
    className: `iw-tab${active ? ' active' : ''}`,
    title: tab.path,
    role: 'tab',
    tabIndex: 0,
    'aria-selected': active ? 'true' : 'false',
    onClick: () => store.activateTab(tab.path),
    onAuxClick: (event) => {
      if (event.button === 1) store.closeTab(tab.path)
    },
    // Right click opens the same menu an editor tab has.
    onContextMenu: (event) => {
      event.preventDefault()
      const box = event.currentTarget.getBoundingClientRect()
      store.setTabMenu({ path: tab.path, x: box.left, y: box.bottom + 2 })
    },
  }, [
    h('span', { key: 'ic', style: { display: 'inline-flex' } }, h(IdeEntryIcon, { name: tab.name, kind })),
    h('span', { key: 'lb', className: 'iw-tab-label' }, tab.name),
    h('button', {
      key: 'cl',
      type: 'button',
      className: 'iw-tab-close',
      title: tr('closeTab'),
      'aria-label': `${tr('closeTab')} ${tab.name}`,
      onClick: (event) => {
        event.stopPropagation()
        store.closeTab(tab.path)
      },
    }, h(IdeCloseIcon, { size: 12 })),
  ])
}

/** The tab strip, led by the conversation chip. */
function IdeTabStrip({ store, state, tr, onBackToChat }) {
  // A file opened from the palette never went through the tree, so the tabs ask
  // for its Java kind themselves; the cache is shared, so this stays one request.
  const [, setKindStamp] = useState(0)
  useEffect(() => {
    const root = state.rootPath
    if (root === '') return undefined
    let cancelled = false
    ideRequestJavaKinds(root, state.tabs.map((tab) => tab.path), () => {
      if (!cancelled) setKindStamp((value) => value + 1)
    })
    return () => { cancelled = true }
  }, [state.tabs, state.rootPath])
  const tabs = state.tabs.map((tab) => h(IdeFileTab, {
    key: tab.path,
    tab,
    kind: ideJavaKindOf(state.rootPath, tab.path),
    active: tab.path === state.activePath,
    store,
    tr,
  }))
  return h('div', { className: 'iw-tabs', role: 'tablist' }, [h(IdeChatTab, {
    key: 'chat',
    onOpen: onBackToChat,
    title: ideShortcutTip(tr('backToChatHint'), 'back', state, tr),
    tr,
  }), ...tabs])
}

/** Dimmable path breadcrumb; the file name is the only non-shrinking part. */
function IdeCrumbs({ path }) {
  const split = ideSplitPath(path)
  const parts = split.dir === '' ? [] : split.dir.replace(/\/$/, '').split('/')
  const directories = []
  parts.forEach((part, index) => {
    directories.push(h('span', { key: `d${index}` }, index === 0 ? part : `/${part}`))
  })
  return h('div', { className: 'iw-crumbs' }, [
    h('span', { key: 'dirs', className: 'iw-crumb-dirs' }, directories),
    parts.length === 0 ? null : h('span', { key: 'sep' }, '/'),
    h('span', { key: 'file', className: 'iw-crumb-file' }, split.name),
  ])
}

/** Measure the widest visual line so the horizontal scrollbar is honest. */
function ideColumnsOf(lines) {
  let widest = 0
  for (const line of lines) {
    const width = line.length + (line.split('\t').length - 1) * (IDE_TAB_COLUMNS - 1)
    if (width > widest) widest = width
    if (widest > 400) return 400
  }
  return widest
}

/** Whether one tokenizer run is a plain identifier the user can follow. */
const IDE_SYMBOL_RUN = /^[A-Za-z_$][\w$]{0,63}$/

/**
 * The clickable symbol inside one tokenizer run.
 *
 * Annotations arrive as a single `@Type` (or `@a.b.Type`) run, so the click has to
 * strip the `@` and point at the simple name: the language server wants the
 * identifier's own position, and without this an annotation is not clickable at
 * all — neither ⌘+click nor double click reaches it.
 *
 * @returns `{ name, offset }` — the symbol and its column inside the run — or
 * `undefined` when the run is not a followable identifier.
 */
function ideSymbolOfRun(run) {
  if (run === undefined || typeof run?.text !== 'string') return undefined
  if (run.cls === 'iw-ann') {
    const raw = run.text.replace(/^@/, '')
    const simple = raw.split('.').pop() ?? ''
    if (!IDE_SYMBOL_RUN.test(simple)) return undefined
    return { name: simple, offset: run.text.length - simple.length }
  }
  const classes = String(run.cls ?? '').split(' ')
  const symbolic = run.cls === '' || classes.includes('iw-fn') || classes.includes('iw-type')
    || classes.includes('iw-param') || classes.includes('iw-field')
  if (symbolic) {
    if (!IDE_SYMBOL_RUN.test(run.text)) return undefined
    return { name: run.text, offset: 0 }
  }
  return undefined
}

/** Stable empty values keep memoized rows from re-rendering on every state patch. */
const IDE_EMPTY_HITS = []
const IDE_EMPTY_ANNOTATE = { label: '', band: 0 }

/** One rendered source row. */
const IdeCodeLine = React.memo(function IdeCodeLine({ index, runs, hit, vcs, vision, annotate, hits, current }) {
  let column = 0
  const segments = ideFindSegments(runs, hits)
  const rendered = segments.map((run, order) => {
    const at = column
    column += run.text.length
    // 命中只加类名与 data，不改 `cls` 本身：符号识别靠原来的类。
    const marked = run.find === undefined
      ? run.cls
      : `${run.cls === '' ? '' : `${run.cls} `}iw-find-hit${run.find === current ? ' current' : ''}`
    const symbol = ideSymbolOfRun(run)
    if (symbol !== undefined) {
      // An identifier (or an annotation's type name): the container's click
      // handler resolves it through LSP.
      return h('span', {
        key: order,
        className: `${marked} iw-sym`,
        'data-iw-sym': symbol.name,
        'data-iw-col': at + symbol.offset,
        'data-iw-line': String(index + 1),
        ...(run.find === undefined ? {} : { 'data-iw-find-order': String(run.find) }),
      }, run.text)
    }
    if (run.cls === '' && run.find === undefined) return run.text
    return h('span', {
      key: order,
      className: marked,
      ...(run.find === undefined ? {} : { 'data-iw-find-order': String(run.find) }),
    }, run.text)
  })
  return h('div', {
    key: index,
    className: `iw-line${hit === true ? ' hit' : ''}`,
    'data-iw-line': index,
  }, [
    h('span', { key: 'vcs', className: `iw-vcs${vcs === undefined ? '' : ` ${vcs}`}` }),
    annotate === undefined
      ? null
      : h('span', { key: 'ann', className: `iw-blame${annotate.band === 1 ? ' b' : ''}` }, annotate.label),
    h('span', { key: 'ln', className: 'iw-ln' }, String(index + 1)),
    h('span', { key: 'src', className: 'iw-src' }, rendered),
    vision === undefined ? null : h('span', { key: 'vision', className: 'iw-vision' }, vision),
  ])
})

/** Width of the usage popup, matching `.iw-pop` in the stylesheet. */
const IDE_USAGE_POPUP_WIDTH = 500

/** 代码片段按语言分词，弹层里的关键字/字符串/注释和编辑器同一个配色。 */
function ideUsageSnippet(text, path, needle = '') {
  if (typeof text !== 'string' || text === '') return ''
  const runs = ideTokenizeTracked(text, ideLangOf(path), 0).runs
  const word = String(needle ?? '').trim()
  if (word === '') {
    return runs.map((run, index) => (run.cls === ''
      ? run.text
      : h('span', { key: index, className: run.cls }, run.text)))
  }
  // 被查的名字在片段里整词命中：加粗 + 品牌色底，调用点一眼可见；
  // 命中片段保留原来的语法色类，颜色不变、只强调。
  const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const pattern = new RegExp(`\\b${escaped}\\b`, 'g')
  const nodes = []
  runs.forEach((run, runIndex) => {
    let cursor = 0
    pattern.lastIndex = 0
    let match = pattern.exec(run.text)
    while (match !== null) {
      if (match.index > cursor) {
        const piece = run.text.slice(cursor, match.index)
        nodes.push(run.cls === '' ? piece : h('span', { key: `${runIndex}:${cursor}`, className: run.cls }, piece))
      }
      nodes.push(h('span', {
        key: `${runIndex}:${match.index}:hit`,
        className: run.cls === '' ? 'iw-usage-hit' : `iw-usage-hit ${run.cls}`,
      }, match[0]))
      cursor = match.index + match[0].length
      match = pattern.exec(run.text)
    }
    if (cursor < run.text.length) {
      const piece = run.text.slice(cursor)
      nodes.push(run.cls === '' ? piece : h('span', { key: `${runIndex}:${cursor}`, className: run.cls }, piece))
    }
  })
  return nodes
}

/** One row of the usage popup. */
function IdeUsageRow({ item, kind, onPick, needle }) {
  return h('button', {
    type: 'button',
    className: `iw-usage${kind === 'def' ? ' def' : ''}`,
    title: `${item.path}:${item.line}`,
    onClick: () => onPick(item.path, item.line),
  }, [
    h('span', { key: 'f', className: 'iw-usage-file' }, `${ideBasename(item.path)} ${item.line}`),
    item.uses > 1 ? h('span', { key: 'u', className: 'iw-usage-uses' }, `×${item.uses}`) : null,
    h('span', { key: 's', className: 'iw-usage-text' }, ideUsageSnippet(item.snippet, item.path, needle)),
  ])
}

/**
 * One titled group inside the popup: implementations, then callers.
 *
 * The usage tree is grouped here rather than when the answer arrives, so its
 * sentinel labels（未分类 / 默认包 / 字段块）follow the active language.
 */
function IdeUsageSection({ section, onPick, needle, tr }) {
  const tree = section.tree === true ? ideGroupUsageRows(section.rows, tr) : undefined
  return h('div', { className: 'iw-pop-section' }, [
    h('div', { key: 'h', className: 'iw-pop-section-head' }, section.title),
    tree === undefined
      ? section.rows.map((item) => h(IdeUsageRow, {
        key: `${section.key}:${item.path}:${item.line}`,
        item,
        kind: section.key === 'callers' ? 'use' : 'def',
        onPick,
        needle,
      }))
      : h(IdeUsageTree, { key: 'tree', tree, onPick, needle }),
  ])
}

/** 用法树的一行：行号 + 代码片段（类/方法已经在树上，不再重复文件名）。 */
function IdeUsageTreeRow({ row, depth, onPick, needle }) {
  return h('button', {
    type: 'button',
    className: 'iw-usage iw-usage-tree-row',
    style: { paddingLeft: `${16 + (depth ?? 0) * 12}px` },
    title: `${row.path}:${row.line}`,
    onClick: () => onPick(row.path, row.line),
  }, [
    h('span', { key: 'ln', className: 'iw-usage-ln' }, String(row.line)),
    row.uses > 1 ? h('span', { key: 'u', className: 'iw-usage-uses' }, `×${row.uses}`) : null,
    h('span', { key: 's', className: 'iw-usage-text' }, ideUsageSnippet(row.snippet, row.path, needle)),
  ])
}

/** 树的展开/折叠节点：模块 / 包 / 类 / 方法，点一下展开或收起。 */
function IdeUsageTreeNode({ node, depth, onPick, collapsed, onToggle, needle }) {
  if (node.kind === 'usage') return h(IdeUsageTreeRow, { row: node, depth, onPick, needle })
  const open = !collapsed.has(node.key)
  // 一眼分清「文件夹 / 类 / 方法」：文件名那一列已经说明了模块和包，但纯文字
  // 读起来要一行行看路径（用户反馈）。图标沿用文件树的同一套字形。
  const icon = node.kind === 'module' || node.kind === 'package'
    ? h(IdeFolderIcon, { open, size: 15 })
    : node.kind === 'class'
      ? h(IdeEntryIcon, { name: node.path ?? node.label, kind: 'class', size: 16 })
      : h(IdeMethodIcon, { size: 15 })
  return h('div', { className: `iw-usage-group iw-usage-group-${node.kind}` }, [
    h('button', {
      key: 'head',
      type: 'button',
      className: 'iw-usage-group-head',
      style: { paddingLeft: `${4 + depth * 12}px` },
      onClick: () => onToggle(node.key),
      title: node.path ?? '',
    }, [
      h('span', { key: 'c', className: 'iw-usage-caret' }, open ? '▾' : '▸'),
      h('span', { key: 'i', className: 'iw-usage-icon' }, icon),
      h('span', { key: 'l', className: 'iw-usage-group-label' }, node.label),
      h('span', { key: 'n', className: 'iw-usage-group-count' }, `(${node.count})`),
    ]),
    open
      ? h('div', { key: 'kids', className: 'iw-usage-group-body' }, node.children.map((child) => h(IdeUsageTreeNode, {
        key: child.key,
        node: child,
        depth: depth + 1,
        onPick,
        collapsed,
        onToggle,
        needle,
      })))
      : null,
  ])
}

/** 用法树本身：默认全展开，收起状态只记展开过又被点掉的节点。 */
function IdeUsageTree({ tree, onPick, needle }) {
  const [collapsed, setCollapsed] = React.useState(() => new Set())
  const toggle = (key) => setCollapsed((previous) => {
    const next = new Set(previous)
    if (next.has(key)) next.delete(key)
    else next.add(key)
    return next
  })
  return h(React.Fragment, null, tree.map((node) => h(IdeUsageTreeNode, {
    key: node.key,
    node,
    depth: 0,
    onPick,
    needle,
    collapsed,
    onToggle: toggle,
  })))
}

/**
 * The usage popup: definition candidates, then call sites.
 *
 * It is `position: fixed` so it stays where the pointer is instead of scrolling
 * with the source it describes.
 */
function IdeUsagePopup({ popup, onPick, onClose, store, tr }) {
  // The popup is `position: fixed` inside the panel, so the panel's own edges
  // clip it: opened near the bottom, the last caller was cut off with no way to
  // reach it. Placement therefore goes through the same helper as the menus —
  // clamped into the panel, flipped upwards when the space below is too small.
  const placement = useMenuPlacement(popup.x, popup.y, IDE_USAGE_POPUP_WIDTH)
  const ref = placement.ref
  // 尺寸来自偏好（用户上次拖出来的大小），拖右下角时先本地跟手、松手再落盘。
  const saved = store?.getState()?.usageSize
  const [size, setSize] = React.useState(saved ?? {
    width: IDE_USAGE_POPUP_WIDTH,
    height: IDE_USAGE_POPUP_HEIGHT_DEFAULT,
  })
  const drag = React.useRef(null)
  const startResize = (event) => {
    if (event.button !== 0) return
    event.preventDefault()
    event.stopPropagation()
    const rect = ref.current?.getBoundingClientRect()
    drag.current = {
      startX: event.clientX,
      startY: event.clientY,
      width: rect?.width ?? size.width,
      height: rect?.height ?? size.height,
    }
    const onMove = (moveEvent) => {
      const current = drag.current
      if (current === null) return
      current.width = Math.max(IDE_USAGE_POPUP_MIN_WIDTH, Math.min(IDE_USAGE_POPUP_MAX_WIDTH, current.width + moveEvent.clientX - current.startX))
      current.height = Math.max(IDE_USAGE_POPUP_MIN_HEIGHT, Math.min(IDE_USAGE_POPUP_MAX_HEIGHT, current.height + moveEvent.clientY - current.startY))
      current.startX = moveEvent.clientX
      current.startY = moveEvent.clientY
      setSize({ width: Math.round(current.width), height: Math.round(current.height) })
    }
    const onUp = () => {
      globalThis.removeEventListener('pointermove', onMove, true)
      globalThis.removeEventListener('pointerup', onUp, true)
      const current = drag.current
      drag.current = null
      if (current !== null) store?.setUsageSize(current.width, current.height)
    }
    globalThis.addEventListener('pointermove', onMove, true)
    globalThis.addEventListener('pointerup', onUp, true)
  }
  useEffect(() => {
    if (ref.current !== null && typeof ref.current.focus === 'function') ref.current.focus()
  }, [])
  useEffect(() => {
    const onDown = (event) => {
      const element = event.target
      if (element instanceof Element && element.closest('.iw-pop') !== null) return
      onClose()
    }
    const onKey = (event) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      onClose()
    }
    globalThis.addEventListener('pointerdown', onDown, true)
    globalThis.addEventListener('keydown', onKey, true)
    return () => {
      globalThis.removeEventListener('pointerdown', onDown, true)
      globalThis.removeEventListener('keydown', onKey, true)
    }
  }, [onClose])

  const sections = popup.sections ?? []
  // 标题同时按行（列表）和按出现次数（数字）说话：头部的总数跟标题口径一致。
  const total = sections.reduce((sum, section) => sum + (typeof section.count === 'number' ? section.count : section.rows.length), 0)
  return h('div', {
    ref,
    tabIndex: -1,
    className: 'iw-pop iw-pop-usage',
    style: {
      ...placement.style,
      width: `${size.width}px`,
      height: `${size.height}px`,
      maxHeight: `${size.height}px`,
    },
    role: 'dialog',
    'aria-label': popup.name,
    onKeyDown: (event) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      onClose()
    },
  }, [
    h('div', { key: 'head', className: 'iw-pop-head' }, [
      h('span', { key: 'n', className: 'iw-pop-name' }, popup.name),
      h('span', {
        key: 'c',
        className: 'iw-pop-count',
        title: popup.phases ?? '',
      }, `${total}${typeof popup.ms === 'number' ? ` · ${popup.ms}ms` : ''}${popup.phases === undefined ? '' : ` (${popup.phases})`}`),
    ]),
    h('div', {
      key: 'resize',
      className: 'iw-pop-resize',
      title: tr('usageResize'),
      onPointerDown: startResize,
    }),
    h('div', { key: 'body', className: 'iw-pop-body' }, total === 0
      ? h('div', { key: 'none', className: 'iw-hint' }, popup.empty ?? '')
      : sections.map((section) => h(IdeUsageSection, { key: section.key, section, onPick, needle: popup.name, tr }))),
  ])
}

/**
 * Line index → change kind, for the gutter bars.
 *
 * `untracked` means git does not know the file yet, which an editor shows as a
 * wholly added file. A pure deletion has no lines of its own, so it marks the
 * boundary after the line that preceded it.
 */
function ideChangeKinds(changes, lineCount) {
  const kinds = new Map()
  if (changes === undefined || changes === null) return kinds
  if (changes.untracked === true) {
    for (let index = 0; index < lineCount; index += 1) kinds.set(index, 'a')
    return kinds
  }
  for (const hunk of Array.isArray(changes.hunks) ? changes.hunks : []) {
    if (typeof hunk?.start !== 'number') continue
    if (hunk.kind === 'deleted') {
      const at = hunk.start - 2
      if (at >= 0) kinds.set(at, 'd')
      continue
    }
    const kind = hunk.kind === 'modified' ? 'm' : 'a'
    for (let line = hunk.start; line <= hunk.end; line += 1) {
      const index = line - 1
      if (index >= 0 && index < lineCount) kinds.set(index, kind)
    }
  }
  return kinds
}

// ---- Code Vision ----------------------------------------------------------
//
// A line's facts sit next to the declaration: how many places use it,
// how many classes implement it, and who last touched the line. The counts come
// from the LSP seam (two queries per declaration), the author from `git blame`;
// both are cached per file version and fetched only for declarations that are
// on screen, so a scroll costs nothing after the first visit.

/**
 * Method declaration lines between two line indexes, as positions the language
 * server understands.
 *
 * Methods only: a call-site count answers "who uses this behaviour", which is
 * the question a reader has about a method; a field's count would only repeat
 * its accessors. The shape is the symbol search's: a type, then the name. That
 * is what keeps `return foo(` a statement, a constructor (`public Foo(`) out of
 * the list, and a comment or an annotation from ever matching. The leading type
 * is case-sensitive on purpose — a case-insensitive one would accept `return`.
 *
 * @returns `{ index, name, column }`; `index` is 0-based.
 */
function ideDeclarations(lines, from, to) {
  const modifiers = '(?:(?:public|private|protected|static|final|abstract|synchronized|native|transient|volatile|default|strictfp)\\s+)*'
  const type = '(?:[A-Z][\\w$]*(?:<[^>]*>)?(?:\\[\\])*|void|int|long|short|byte|char|boolean|float|double)'
  // Methods live at the class-body level; a local variable inside a method body
  // is indented once more and must not earn a hint.
  const memberIndent = '^[ \t]{0,4}'
  const methodShape = new RegExp(`${memberIndent}${modifiers}(?:${type}\\s+)+([A-Za-z_$][\\w$]*)\\s*\\(`)
  const found = []
  const last = Math.min(to, lines.length)
  for (let index = Math.max(0, from); index < last; index += 1) {
    const text = lines[index]
    const trimmed = text.trimStart()
    if (trimmed === '' || trimmed.startsWith('//') || trimmed.startsWith('*') || trimmed.startsWith('/*') || trimmed.startsWith('@')) continue
    // 嵌套泛型（`DataResponse<PageRespVo<X>>`）会让「类型 + 名字」的形状匹配
    // 不到声明，调用点就被归到「字段或静态块」（用户实测）。先把尖括号里的
    // 内容抹成空格——长度不变，match 的下标仍然对得上原行；只保留最外层
    // 那一对尖括号，否则 `>>` 会剩下一个多余的 `>`。
    let shape = ''
    let angle = 0
    for (const char of text) {
      if (char === '<') {
        shape += angle === 0 ? char : ' '
        angle += 1
        continue
      }
      if (char === '>') {
        shape += angle === 1 ? char : ' '
        angle = Math.max(0, angle - 1)
        continue
      }
      shape += angle > 0 ? ' ' : char
    }
    const match = methodShape.exec(shape)
    if (match === null) continue
    const name = match[1]
    found.push({
      index,
      name,
      // The name's own column, not the type's: `Foo Foo(` points at the second.
      column: match.index + match[0].lastIndexOf(name),
    })
  }
  return found
}

/**
 * How the counts read next to a declaration.
 *
 * The label is composed with the active translator at render time (not cached
 * as text): switching DSH's language must change it without re-querying LSP.
 */
function ideVisionLabel(usages, implementations, tr) {
  const translate = typeof tr === 'function' ? tr : (key) => key
  // 英文里 1 要读「1 usage」：单数单独一条文案，中文两种键值相同。
  const parts = [translate(usages === 1 ? 'visionUsagesOne' : 'visionUsages', { count: usages })]
  if (implementations > 0) parts.push(translate(implementations === 1 ? 'visionImplementationsOne' : 'visionImplementations', { count: implementations }))
  return parts.join(' · ')
}

/** Distinct locations of one query, without the declaration itself. */
function ideVisionCount(locations, path, line) {
  const seen = new Set()
  let count = 0
  for (const location of Array.isArray(locations) ? locations : []) {
    if (typeof location?.path !== 'string') continue
    if (location.path === path && location.line === line) continue
    const key = `${location.path}:${location.line}`
    if (seen.has(key)) continue
    seen.add(key)
    count += 1
  }
  return count
}

/** Counts and blame for one file version, keyed by `${root}|${path}|${version}`. */
const ideVisionCounts = new Map()
const ideBlames = new Map()
const IDE_VISION_CACHE_LIMIT = 48
const IDE_VISION_RETRY_MS = 30000

/** Queries already issued, so scrolling never repeats one. */
const ideVisionPending = new Set()

/** The LSP seam was absent; retry after a pause instead of disabling for the page lifetime. */
let ideVisionDisabledUntil = 0

/** Drop older versions of the same file and keep the module cache bounded. */
function ideVisionPruneCache(cache, key) {
  const prefix = key.slice(0, key.lastIndexOf('|') + 1)
  for (const existing of [...cache.keys()]) {
    if (existing !== key && existing.startsWith(prefix)) cache.delete(existing)
  }
  while (cache.size > IDE_VISION_CACHE_LIMIT) {
    const oldest = cache.keys().next()
    if (oldest.done === true) break
    cache.delete(oldest.value)
  }
}

/** Two declarations enriched at a time: the provider serialises queries anyway. */
let ideVisionSlots = 2
const ideVisionQueue = []

function ideVisionPump() {
  while (ideVisionSlots > 0 && ideVisionQueue.length > 0) {
    ideVisionSlots -= 1
    const task = ideVisionQueue.shift()
    void task().finally(() => {
      ideVisionSlots += 1
      ideVisionPump()
    })
  }
}

/** Run one enrichment task when a slot frees up. */
function ideVisionSchedule(task) {
  return new Promise((resolve) => {
    ideVisionQueue.push(() => task().then(resolve, resolve))
    ideVisionPump()
  })
}

/** The cache key of one file version. */
function ideVisionKey(root, tab) {
  return `${root}|${tab.path}|${tab.version}`
}

/**
 * `line → label` already known for this file, counts and blame merged.
 *
 * The usage/implementation sentence is built here, from the cached counts, so it
 * follows the active language; only the numbers are cached.
 */
function ideVisionRows(root, tab, uncommittedLabel, tr) {
  const key = ideVisionKey(root, tab)
  const rows = new Map()
  for (const [line, counts] of ideVisionCounts.get(key) ?? []) {
    rows.set(line, ideVisionLabel(counts?.usages ?? 0, counts?.implemented ?? 0, tr))
  }
  for (const [line, blame] of ideBlames.get(key)?.rows ?? []) {
    const label = blame.uncommitted ? uncommittedLabel : blame.label
    rows.set(line, [rows.get(line), label].filter(Boolean).join('  '))
  }
  return rows
}

/**
 * Whether the symbol at this position names a **type**, not a method.
 *
 * `ideIsMethodDeclaration` reads `类型 名字(` off the line, and `extends
 * ServiceImpl<…>` looks exactly like that shape — so a double click on a class
 * name in an `extends`/`implements`/`class`/generic/new position was treated as a
 * declaration click, and the "go to its implementation" step then answered with
 * every subclass in the workspace.
 */
function ideTypePositionAt(line, character, name) {
  if (typeof line !== 'string' || typeof name !== 'string' || name === '') return false
  const at = typeof character === 'number' && character >= 0 ? character : -1
  // Only the text before the symbol says what role it plays.
  const prefix = at >= 0 && at <= line.length ? line.slice(0, at + name.length) : line
  if (new RegExp(`\\b(?:extends|implements|new)\\s+${ideRegexEscape(name)}\\b`).test(prefix)) return true
  if (new RegExp(`\\b(?:class|interface|enum|record)\\s+${ideRegexEscape(name)}\\b`).test(prefix)) return true
  // A generic argument: `ServiceImpl<A, B>` / `List<Entity>`.
  const before = prefix.slice(0, prefix.length - name.length)
  if (/[<,]\s*$/.test(before) && /^[A-Z]/.test(name)) return true
  if (!/^[A-Z]/.test(name)) return false
  // Field / local / parameter / return types (`private final Client client;`,
  // `Client make()`), imports, annotations, static access, class literals and
  // casts are type positions too. Without these a double click on a dependency
  // type was mistaken for a method call and skipped its jar-source location.
  const after = at >= 0 && at + name.length <= line.length ? line.slice(at + name.length) : ''
  if (/^\s*(?:\.|::|<)/.test(after)) return true
  if (/^\s*(?:\[\s*\]|\.\.\.)*\s+[A-Za-z_$][\w$]*/.test(after)) return true
  if (/\b(?:instanceof|throws)\s+$/.test(before)) return true
  if (/\bimport\s+(?!static\b)[\w.]+\.$/.test(before)) return true
  if (/(?:^|\s)@\s*$/.test(before)) return true
  return false
}

/**
 * The Lombok annotations that generate accessors for a field.
 *
 * A field itself has no call chain, but `@Data` / `@Getter` / `@Setter` on its
 * class (or on the field) may generate accessors worth naming. This reads only
 * the annotations in the declaring class and immediately above the field; it is
 * not a general fallback for missing language-server answers.
 *
 * @returns `{ annotation, accessors }`, or undefined when no accessor is generated.
 */
function ideLombokFieldInfo(lines, name, lineIndex) {
  if (!Array.isArray(lines) || typeof name !== 'string' || name === '') return undefined
  const at = Math.max(0, Math.min(lines.length - 1, Number(lineIndex) || 0))
  let classIndex = -1
  for (let index = at; index >= 0; index -= 1) {
    if (/\b(?:class|interface|enum|record)\b/.test(String(lines[index] ?? ''))) {
      classIndex = index
      break
    }
  }
  if (classIndex < 0) return undefined
  const names = []
  const add = (text) => {
    for (const match of String(text ?? '').matchAll(/@(Data|Getter|Setter|Value|Accessors)\b/g)) {
      if (!names.includes(match[1])) names.push(match[1])
    }
  }
  for (let index = Math.max(0, classIndex - 60); index < classIndex; index += 1) add(lines[index])
  for (let index = Math.max(0, at - 6); index < at; index += 1) add(lines[index])
  if (names.length === 0) return undefined
  const has = (nameOf) => names.includes(nameOf)
  const getter = has('Data') || has('Value') || has('Getter')
  const setter = has('Data') || has('Setter')
  if (!getter && !setter) return undefined
  const capitalized = name.charAt(0).toUpperCase() + name.slice(1)
  const accessors = []
  if (getter) accessors.push(`get${capitalized}`)
  if (setter) accessors.push(`set${capitalized}`)
  return { annotation: `@${names[0]}`, accessors }
}

/**
 * One Git annotate cell per line, banded by commit.
 *
 * @param blames - `line → { author, date, time, uncommitted }` (1-based).
 * @param lineCount - how many lines the file has.
 * @param uncommittedLabel - what to write for lines git cannot attribute yet.
 * @returns `line → { label, band }` (`band` is 0 or 1, so adjacent commits can
 *   alternate a tint the way an editor's annotate view does).
 */
function ideAnnotateRows(blames, lineCount, uncommittedLabel, untracked) {
  const rows = new Map()
  if (blames === undefined) return rows
  // A file git knows nothing about (never committed, or untracked) has no rows
  // at all: every line is uncommitted, and an empty column reads like a bug.
  if (untracked === true) {
    for (let line = 1; line <= lineCount; line += 1) rows.set(line, { label: uncommittedLabel ?? '', band: 0 })
    return rows
  }
  let band = 0
  let previous
  for (let line = 1; line <= lineCount; line += 1) {
    const blame = blames.get(line)
    if (blame === undefined) {
      rows.set(line, { label: '', band: 0 })
      previous = undefined
      continue
    }
    const key = blame.uncommitted === true ? 'uncommitted' : `${blame.author}|${blame.time}`
    if (key !== previous) {
      band = band === 0 ? 1 : 0
      previous = key
    }
    const label = blame.uncommitted === true
      ? (uncommittedLabel ?? '')
      : [blame.date, blame.author].filter(Boolean).join(' ')
    rows.set(line, { label, band })
  }
  return rows
}

/** Fetch usage and implementation counts for the given declarations. */
function ideRequestVision(store, tab, declarations, done) {
  const state = store.getState()
  if (Date.now() < ideVisionDisabledUntil || tab.kind === 'jar' || state.sessionId === null || state.rootPath === '') return
  const key = ideVisionKey(state.rootPath, tab)
  ideVisionPruneCache(ideVisionCounts, key)
  if (!ideVisionCounts.has(key)) ideVisionCounts.set(key, new Map())
  const filePath = ideAbs(state.rootPath, tab.path)
  for (const declaration of declarations) {
    const line = declaration.index + 1
    if (ideVisionCounts.get(key).has(line)) continue
    const id = `${key}|${declaration.index}:${declaration.name}`
    if (ideVisionPending.has(id)) continue
    ideVisionPending.add(id)
    const position = { line: declaration.index, character: declaration.column }
    void ideVisionSchedule(async () => {
      let failed = false
      const fail = (error) => {
        failed = true
        if (error?.code === 'lsp-unavailable') ideVisionDisabledUntil = Date.now() + IDE_VISION_RETRY_MS
        return { locations: [] }
      }
      try {
        const [references, implementations] = await Promise.all([
          ideLspQuery({ operation: 'findReferences', filePath, workspaceRoot: state.rootPath, position }).catch(fail),
          ideLspQuery({ operation: 'goToImplementation', filePath, workspaceRoot: state.rootPath, position }).catch(fail),
        ])
        // A failed query is not a zero: leave the line uncached so it can be
        // answered when the server is available again.
        if (!failed) {
          // A caller that holds the interface never names the implementation;
          // without the contract's references every override looks unused.
          const contract = ideJavaFallbacksApply(tab.path)
            ? await ideContractReferences(store, tab.path, tab.text.split('\n'), declaration.name)
            : []
          const usages = ideVisionCount([...(references?.locations ?? []), ...contract], tab.path, line)
          const implemented = ideVisionCount(implementations?.locations, tab.path, line)
          // 缓存的是数字，不是句子：语言切换后同一份计数要能换成另一种文案。
          const bucket = ideVisionCounts.get(key)
          if (bucket !== undefined) {
            bucket.set(line, { usages, implemented })
            done()
          }
        }
      } finally {
        ideVisionPending.delete(id)
      }
    })
  }
}

/**
 * Whether an interface is a MyBatis mapper, i.e. its methods have a statement in
 * an XML file instead of an implementation in Java.
 *
 * The annotation is authoritative when it is there; otherwise the file name is
 * the convention every MyBatis project follows.
 */
function ideMapperLooksLikeMapper(source, fileName) {
  if (typeof source !== 'string' || typeof fileName !== 'string') return false
  if (!/\binterface\s+\w+/.test(source)) return false
  return /@Mapper\b/.test(source) || /Mapper$/.test(fileName)
}

/** Pattern matching the XML statement a mapper method is bound to. */
function ideMapperStatementPattern(methodName) {
  return `<[a-zA-Z]+[^>]*\\bid\\s*=\\s*"${ideRegexEscape(methodName)}"`
}

/**
 * How long a blame answer stays fresh.
 *
 * Committing changes no file content, so no workspace change arrives; without a
 * lifetime the annotate column would keep saying "Not Committed" forever.
 */
const IDE_BLAME_TTL_MS = 30000

/** Whether a cached blame answer is still inside its lifetime. */
function ideBlameIsFresh(cached, now) {
  return cached !== undefined && now - cached.at < IDE_BLAME_TTL_MS
}

/**
 * Fetch the last commit that touched each line.
 *
 * @param options.force - refetch even when the cached answer is fresh.
 */
function ideRequestBlame(store, tab, done, options = {}) {
  const state = store.getState()
  if (tab.kind === 'jar' || state.rootPath === '') return
  const key = ideVisionKey(state.rootPath, tab)
  ideVisionPruneCache(ideBlames, key)
  const id = `${key}|blame`
  const cached = ideBlames.get(key)
  if (options.force !== true && ideBlameIsFresh(cached, Date.now())) return
  if (ideVisionPending.has(id)) return
  ideVisionPending.add(id)
  void ideBlameQuery(state.rootPath, tab.path)
    .then((found) => {
      if (found.ok !== true) return
      const rows = new Map()
      for (const row of found.lines) {
        if (!Number.isFinite(row?.line) || typeof row?.author !== 'string' || row.author === '') continue
        const when = Number.isFinite(row.time) && row.time > 0 ? new Date(row.time * 1000) : undefined
        const date = when === undefined ? '' : `${when.getFullYear()}/${when.getMonth() + 1}/${when.getDate()}`
        const uncommitted = row.uncommitted === true
        rows.set(row.line, {
          author: row.author,
          date,
          time: row.time,
          uncommitted,
          label: uncommitted ? '' : [row.author, date].filter(Boolean).join(' · '),
        })
      }
      // `lines` is empty when git refused the file (untracked): record that, so
      // the column can say「未提交」instead of rendering blank cells.
      ideBlames.set(key, { at: Date.now(), rows, untracked: found.failed === true || rows.size === 0 })
      done()
    })
    .catch(() => undefined)
    .finally(() => ideVisionPending.delete(id))
}

/** The source view. */
/** Markdown files get a rendered view instead of the raw source. */
function ideIsMarkdownPath(path) {
  return /\.(?:md|markdown|mdx)$/i.test(String(path ?? ''))
}

function IdeCodeView({ tab, tr, store, navigate }) {
  const scrollRef = useRef(null)
  // The scrolling element is not the same element for the whole life of this
  // view: a freshly opened tab first paints the "loading" placeholder and only
  // then the source, and the Markdown preview swaps the container too. Effects
  // that read `scrollRef.current` once would keep listening to an element that
  // is no longer on screen (the scroll listener never attached at all for a
  // file opened in this session), so the offset was never remembered and
  // returning to the window put the reader back at line 1. Mirroring the
  // element into state gives those effects a dependency that changes whenever
  // the real container does.
  const [scrollHost, setScrollHost] = useState(null)
  const holdScroll = useCallback((element) => {
    scrollRef.current = element
    setScrollHost(element)
  }, [])
  // While this view is on screen, the page outside it is not selectable, so
  // Cmd+A answers with the file instead of the whole shell.
  useEffect(() => {
    if (typeof document === 'undefined') return undefined
    document.documentElement.classList.add('iw-select-code')
    return () => document.documentElement.classList.remove('iw-select-code')
  }, [])

  // Cmd+A belongs to the file when the focus is anywhere else in the panel.
  // An input keeps the shortcut for itself — selecting the query you are typing
  // is what that focus means — and so does the command palette.
  useEffect(() => {
    if (typeof document === 'undefined') return undefined
    const onSelectAll = (event) => {
      if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey) return
      if (typeof event.key !== 'string' || event.key.toLowerCase() !== 'a') return
      const editable = (element) => element instanceof Element
        && element.closest('input, textarea, [contenteditable="true"]') !== null
      const target = event.target
      if (editable(target) || editable(document.activeElement)) return
      if (target instanceof Element && target.closest('.iw-palette') !== null) return
      const element = scrollRef.current
      if (element === null) return
      event.preventDefault()
      element.focus({ preventScroll: true })
      const selection = globalThis.getSelection?.()
      if (selection === null || selection === undefined) return
      const range = document.createRange()
      range.selectNodeContents(element)
      selection.removeAllRanges()
      selection.addRange(range)
    }
    document.addEventListener('keydown', onSelectAll, true)
    return () => document.removeEventListener('keydown', onSelectAll, true)
  }, [])

  // Every loaded line is mounted. A windowed renderer was tried here and its
  // first measurement could leave the rest of the file unrendered — the scroll
  // container is the browser's own, and a few thousand rows are cheap enough.
  const lines = useMemo(() => (tab.text === '' ? [] : tab.text.split('\n')), [tab.text])

  // ---- 文件内查找（⌘F）：输入、正则/大小写/整词三个开关、命中序号 ----
  const [findOpen, setFindOpen] = useState(false)
  const [findQuery, setFindQuery] = useState('')
  const [findRegex, setFindRegex] = useState(false)
  const [findCase, setFindCase] = useState(false)
  const [findWhole, setFindWhole] = useState(false)
  const [findIndex, setFindIndex] = useState(0)
  const findInputRef = useRef(null)
  // 分词只跑一遍：括号层级要跨行累计，所以整份文件一起折，行组件拿现成的 runs。
  // 注意：**所有 hook 必须在「空文件/加载中」那次提前 return 之前**，否则加载态和
  // 就绪态里 hook 数量不一致，React 直接抛 #310（整个面板崩掉、看起来像「进不去」）。
  // 这里用 `tab.text` 直接算语言，不依赖下面才声明的 `lang`。
  const runsByLine = useMemo(() => {
    const out = []
    let depth = 0
    const language = ideLangOf(tab.name)
    for (const text of lines) {
      const tracked = ideTokenizeTracked(text, language, depth)
      out.push(tracked.runs)
      depth = tracked.depth
    }
    return out
  }, [lines, tab.name])

  // 形参在签名与正文里要同色：分词只认签名，这里按方法体作用域补齐。
  // 同样是 hook，必须留在「空文件/加载中」那次提前 return 之前。
  const markedRuns = useMemo(() => ideMarkStatics(lines, ideMarkParamScopes(lines, runsByLine)), [lines, runsByLine])

  const scan = useMemo(() => {
    if (!findOpen) return { invalid: false, perLine: [], total: 0 }
    return ideFindScan(lines, {
      query: findQuery,
      regex: findRegex,
      caseSensitive: findCase,
      whole: findWhole,
    })
  }, [lines, findOpen, findQuery, findRegex, findCase, findWhole])

  // 改查询或开关就回到第一个命中。
  useEffect(() => {
    setFindIndex(0)
  }, [findQuery, findRegex, findCase, findWhole])

  // 右键菜单「在文件中查找」：读一次性请求，打开查找条并带上选中文本。
  useEffect(() => {
    const read = () => {
      const request = store.getState().findRequest
      if (request === null || request === undefined) return
      store.setFindRequest(null)
      setFindOpen(true)
      setFindQuery(String(request.query ?? ''))
      globalThis.requestAnimationFrame?.(() => {
        findInputRef.current?.focus()
        findInputRef.current?.select()
      })
    }
    read()
    return store.subscribe(read)
  }, [store])

  // 查找条开着时 Esc 一定要能关掉——焦点可能已经从输入框跑到 ↑/↓ 按钮上了。
  useEffect(() => {
    if (!findOpen) return undefined
    const onKey = (event) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      setFindOpen(false)
      setFindQuery('')
    }
    globalThis.addEventListener('keydown', onKey, true)
    return () => globalThis.removeEventListener('keydown', onKey, true)
  }, [findOpen])

  // 当前命中滚进视野（切换标签页后元素会被换掉，所以跟着 scan 一起重跑）。
  useEffect(() => {
    if (!findOpen || scan.total === 0) return
    const host = scrollRef.current
    const node = host === null || host === undefined
      ? null
      : host.querySelector(`[data-iw-find-order="${findIndex}"]`)
    if (node !== null && typeof node.scrollIntoView === 'function') node.scrollIntoView({ block: 'center' })
  }, [findOpen, scan, findIndex])

  const findStep = (delta) => {
    if (scan.total === 0) return
    setFindIndex((value) => (value + delta + scan.total) % scan.total)
  }

  // 快捷键走登记处，用户改键后即时生效（和文件树筛选同一条路子）。
  const findCommand = IDE_SHORTCUTS.find((entry) => entry.action === 'find-in-file')
  useEffect(() => {
    const onKey = (event) => {
      const stored = store.getState().shortcutBindings?.[findCommand?.id]
      const binding = stored ?? (findCommand === undefined
        ? { code: 'KeyF', modifiers: ['primary'] }
        : ideShortcutDefault(findCommand, ideRuntimeContext.runtime))
      if (!ideBindingMatches(binding, event, ideRuntimeContext.platform)) return
      event.preventDefault()
      setFindOpen(true)
      globalThis.requestAnimationFrame?.(() => {
        findInputRef.current?.focus()
        findInputRef.current?.select()
      })
    }
    globalThis.addEventListener('keydown', onKey)
    return () => globalThis.removeEventListener('keydown', onKey)
  }, [store, findCommand])
  const columns = useMemo(() => ideColumnsOf(lines), [lines])
  const changeKinds = useMemo(() => ideChangeKinds(tab.changes, lines.length), [tab.changes, lines.length])
  // Code Vision rows for this file version; a stamp re-renders the view when a
  // background query answers.
  const [visionStamp, setVisionStamp] = useState(0)
  const rootPath = store.getState().rootPath
  // Blame answers for every line; the hint belongs on declarations only.
  const declarationRows = useMemo(
    () => new Set(ideDeclarations(lines, 0, lines.length).map((item) => item.index + 1)),
    [lines],
  )
  const visionRows = useMemo(() => {
    if (tab.status !== 'ready' || tab.kind === 'jar' || rootPath === '') return new Map()
    const rows = ideVisionRows(rootPath, tab, tr('annotateUncommitted'), tr)
    for (const line of [...rows.keys()]) {
      if (!declarationRows.has(line)) rows.delete(line)
    }
    return rows
  }, [rootPath, tab.path, tab.version, tab.status, tab.kind, visionStamp, declarationRows, tr])
  // Git annotate: every line carries its commit, so it is a per-file mode.
  const annotateOn = store.getState().annotate?.[tab.path] === true
  const annotateRows = useMemo(() => {
    if (!annotateOn || tab.status !== 'ready' || tab.kind === 'jar' || rootPath === '') return undefined
    const cached = ideBlames.get(ideVisionKey(rootPath, tab))
    return ideAnnotateRows(cached?.rows, lines.length, tr('annotateUncommitted'), cached?.untracked === true)
  }, [annotateOn, rootPath, tab.path, tab.version, tab.status, tab.kind, lines, visionStamp, tr])

  // ---- symbol navigation --------------------------------------------------
  const [popup, setPopup] = useState(undefined)
  // 新的调用链请求会覆盖旧的：晚回来的旧结果不能盖住用户刚点的那一个。
  const chainMapSeq = useRef(0)
  // Markdown files open rendered; the source stays one click away. A jump to a
  // changed line has no rendered anchor, so it opens the source view once.
  const [mdSource, setMdSource] = useState(false)
  useEffect(() => {
    setMdSource(false)
    if (typeof tab.reveal === 'number' && tab.reveal > 0) setMdSource(true)
  }, [tab.path, tab.reveal])

  const pick = useCallback((path, line) => {
    setPopup(undefined)
    const opened = store.openAt(path, line)
    if (opened) {
      store.setNotice(`→ ${ideBasename(path)}:${line}`)
      return
    }
    // 重载候选来自 sources jar 时（例如多个 `JSONUtil.toJsonStr`），路径是
    // 外部 jar-sources 绝对路径，openAt 必然失败；和单结果一样走 jar 标签。
    if (ideJarFqnOfLspSource({ path }) !== '') {
      void openLspJarLocation({ path, line }).then((openedJar) => {
        if (!openedJar) store.setNotice(`${tr('jumpFailed')}: ${path}`)
      })
      return
    }
    store.setNotice(`${tr('jumpFailed')}: ${path}`)
  }, [store, tr])

  const closePopup = useCallback(() => setPopup(undefined), [])

  /** The symbol under the pointer, with its 0-based LSP position. */
  const resolveSymbolAt = (event) => {
    const target = event.target
    if (!(target instanceof Element)) return undefined
    const name = target.getAttribute('data-iw-sym')
    if (name === null) return undefined
    const row = target.closest('.iw-line')
    const line = row === null ? undefined : Number(row.getAttribute('data-iw-line'))
    const column = Number(target.getAttribute('data-iw-col'))
    if (!Number.isFinite(line) || !Number.isFinite(column)) return undefined
    return { name, position: { line, character: column } }
  }

  // The popup is positioned inside the panel, so pointer coordinates become
  // panel-relative and an overlay can never paint over the app shell's composer.
  // Viewport coordinates: the popup is `position: fixed`, so it lands next to the
  // pointer and never scrolls with the source.
  const popupAt = (event, width = 520) => ({
    x: Math.min(Math.max(8, event.clientX), Math.max(8, (globalThis.innerWidth || 1200) - width)),
    y: Math.min(Math.max(8, event.clientY), Math.max(8, (globalThis.innerHeight || 800) - 360)),
  })

  /** Jump to the declaration of `name` (double click). */
  const jumpToDefinition = async (name, position, event) => {
    if (navigate === undefined) {
      store.setNotice(`${tr('lspFailed')}: lsp-unavailable`)
      return
    }
    // A language server's first answer can take seconds while it indexes; the
    // banner is the only signal this read-only view can give without blocking.
    store.setNotice(tr('querying'))
    try {
      const lineText = lines[position.line] ?? ''
      // 声明判定、jar 查找和文本声明搜索都只对 Java 成立；配置类文件里
      // 别处的同名 Java 成员不是这个符号的定义。
      const javaFallbacks = ideJavaFallbacksApply(tab.path)
      // A click that lands on a declaration asks for the implementation; a click
      // on a call asks for the declaration. The line itself says which one it is
      // — except in a type position (`extends ServiceImpl<…>`), where "the
      // declaration" is the class itself and its "implementations" are every
      // subclass, which is not what the click means.
      const typePosition = javaFallbacks && ideTypePositionAt(lineText, position.character, name)
      const declaresHere = javaFallbacks && ideIsMethodDeclaration(lineText, name) && !typePosition
      let outcome
      let setupHint
      try {
        // Implementation means "the body of this method" only. For a type the
        // same query returns every subclass, which is not what a double click
        // on `ServiceImpl` in an `extends` clause is asking for.
        outcome = await navigate.definition(tab.path, position, name, { implementationFallback: declaresHere })
      } catch (error) {
        // No language server, or it failed: dependency jars are still readable,
        // so fall through instead of stopping at the error.
        setupHint = ideLspSetupHint(store, tab.path, error)
        outcome = undefined
      }
      const locations = outcome?.locations ?? []
      // The query time is only a hint in the banner; a missing value is fine.
      const queryMs = typeof outcome?.ms === 'number' ? outcome.ms : undefined
      store.setNotice('')
      // A field's own line is the definition; jumping to another class's
      // same-named member is never what that click means.
      const declaresFieldHere = javaFallbacks && !declaresHere && ideIsFieldDeclaration(lineText, name)

      if (locations.length > 1) {
        setPopup({
          name,
          ms: queryMs,
          sections: [{ key: 'impl', title: `${tr('tabDeclaration')} (${locations.length})`, rows: locations.slice(0, 8) }],
          ...popupAt(event),
        })
        return
      }
      if (locations.length === 1) {
        // The server points at the click itself: this is the declaration of a
        // contract method, so the useful destination is its implementation.
        const sameAsClick = locations[0].path === tab.path && locations[0].line === position.line + 1
        if (sameAsClick && declaresHere) {
          if (await openMapperStatement(name, position)) return
          if (await openImplementation(name, position, event)) return
          store.setNotice(`${tr('alreadyAtDefinition')}: ${name}`)
          return
        }
        // 命中同一个 jar 源码标签（访问器落到字段）：openAt 只认工作区路径，
        // 直接在标签里滚到那一行，别再走一遍打开流程。
        if (String(locations[0].path).startsWith('#jar#') && store.revealJarTab(locations[0].path, locations[0].line)) {
          store.setNotice(`\u2192 ${ideBasename(locations[0].path)}:${locations[0].line}`)
          return
        }
        // Say where the jump went: a wrong answer is then one glance away
        // instead of a mystery about whether the gesture did anything.
        if (store.openAt(locations[0].path, locations[0].line)) {
          const loadMs = store.getState().lastLoadMs
          store.setNotice(`\u2192 ${ideBasename(locations[0].path)}:${locations[0].line} \u00b7 \u67e5\u8be2 ${queryMs ?? '?'}ms \u00b7 \u8f7d\u5165 ${loadMs ?? '?'}ms`)
          return
        }
        // 路径含 `jar-sources/` 就是 dsh-lsp-java 给出的 jar 源码位置：FQN 和
        // 行号都已经由 LSP 确定，直接开对应 jar 标签。类型、访问器和普通调用
        // 走同一个入口，不再按访问器/typePosition 拆成多条 jar 分支；只有
        // 普通调用点仍保留「先找实现」的规则（接口有实现时先跳到实现）。
        if (javaFallbacks && ideJarFqnOfLspSource(locations[0]) !== '') {
          const accessor = ideAccessorProperty(name) !== ''
          if (!declaresHere && !typePosition && !accessor && await openImplementation(name, position, event)) return
          if (await openLspJarLocation(locations[0])) return
        }
      }

      // An annotation attribute (`@Log(name = "x")`) is a method on the annotation
      // type, so the symbol alone resolves nothing.
      const annotationType = ideAnnotationTypeAt(lines, position)
      if (javaFallbacks && annotationType !== '' && await openAnnotationAttribute(annotationType, name, position)) return
      // A declaration click without a server answer still means "the code that
      // runs", not "the first same-named method in the workspace".
      if (declaresHere) {
        if (await openMapperStatement(name, position)) return
        if (await openImplementation(name, position, event)) return
        store.setNotice(`${tr('alreadyAtDefinition')}: ${name}`)
        return
      }
      if (declaresFieldHere) {
        store.setNotice(`${tr('alreadyAtDefinition')}: ${name}`)
        return
      }
      // A type name: the workspace declaration wins over a published jar copy.
      if (javaFallbacks && await openLocalType(name)) return
      // A type from a dependency: its source is readable when the artifact ships
      // `-sources`, which is true for everything this workspace imports.
      // The server's project model can miss the declaring module; the file is
      // still in the workspace, so the declaration is one search away. This
      // comes before the jar copy: the workspace file is the real source.
      if (javaFallbacks && await openLocalDeclaration(name, position)) return
      if (javaFallbacks && await openFromJar(name, position, typePosition)) return
      // 这个语言在「语言服务」目录里、但还没接服务器：把安装引导直接摆出来，
      // 比「未找到定义」有用得多（用户点了没反应时，缺的是服务而不是索引）。
      if (setupHint !== undefined) {
        store.setLspPrompt({ id: setupHint.id })
        return
      }
      // 依赖源码没有语义索引：说清楚这一跳只能落到工作区或本机 Maven 源码里。
      if (String(tab.path).startsWith('#jar#')) {
        store.setNotice(`${tr('jarSourceNoDefinition')}: ${name}`)
        return
      }
      store.setNotice(`${tr('noDefinition')}: ${name}`)
    } catch (error) {
      store.setNotice(`${tr('lspFailed')}: ${error?.code ?? error?.message ?? 'unknown'}`)
    }
  }

  /**
   * The fully qualified name an import binds, for `simpleName`.
   *
   * A class from a dependency is used by its simple name; the import is the only
   * place the package is stated.
   */
  const ideImportedFqn = (simpleName) => {
    const pattern = new RegExp(`^\\s*import\\s+(?:static\\s+)?([\\w.]+\\.${simpleName});`)
    for (const text of lines) {
      const match = pattern.exec(text)
      if (match !== null) return match[1]
    }
    return ''
  }

  /**
   * Last resort: find a method declaration by text in the workspace.
   *
   * @returns whether a tab was opened.
   */
  /**
   * Jump from a mapper method to the statement that implements it.
   *
   * A MyBatis interface method has no Java body: the SQL lives in the mapper XML,
   * bound by `namespace` + statement `id`. Answering "this IS the definition"
   * leaves the reader with nothing to open, so the XML is where the click should
   * land. The XML is found by namespace first (exact) and by file name second.
   */
  const openMapperStatement = async (name, position) => {
    const root = store.getState().rootPath
    if (root === '' || typeof name !== 'string' || name === '') return false
    if (!String(tab.path).endsWith('.java')) return false
    const fileName = ideBasename(tab.path).replace(/\.java$/, '')
    if (!ideMapperLooksLikeMapper(tab.text ?? '', fileName)) return false
    if (!ideIsMethodDeclaration(lines[position.line] ?? '', name)) return false
    const packageLine = lines.find((text) => /^\s*package\s+[\w.]+\s*;/.test(text ?? '')) ?? ''
    const packageName = packageLine.replace(/^\s*package\s+/, '').replace(/\s*;.*$/, '').trim()
    const fqn = packageName === '' ? fileName : `${packageName}.${fileName}`
    const xmlOnly = (found) => (found.ok === true
      ? found.matches.filter((match) => String(match?.path ?? '').toLowerCase().endsWith('.xml'))
      : [])
    const byNamespace = xmlOnly(await ideGrepQuery(root, `namespace\\s*=\\s*"${ideRegexEscape(fqn)}"`, { extensions: ['xml'], caseSensitive: true }))
    const byName = byNamespace.length > 0
      ? []
      : xmlOnly(await ideGrepQuery(root, `<mapper\\b[^>]*namespace`, { extensions: ['xml'] }))
        .filter((match) => ideBasename(match.path) === `${fileName}.xml`)
    const xmlPath = (byNamespace[0] ?? byName[0])?.path ?? ''
    if (xmlPath === '') return false
    const statements = xmlOnly(await ideGrepQuery(root, ideMapperStatementPattern(name), {
      path: xmlPath,
      extensions: ['xml'],
      caseSensitive: true,
    }))
    const hit = statements.find((match) => match.path === xmlPath) ?? undefined
    if (hit === undefined) return false
    if (!store.openAt(xmlPath, hit.line)) return false
    store.setNotice(`\u2192 ${ideBasename(xmlPath)}:${hit.line}`)
    return true
  }

  const openLocalDeclaration = async (name, position) => {
    const root = store.getState().rootPath
    if (root === '' || typeof name !== 'string' || name === '') return false
    const lineText = lines[position.line] ?? ''
    // `OrderStatusEnum.TO_PURCHASE.matches(...)` names its owner in the
    // leftmost segment; `field.matches(...)` states a variable whose type is
    // declared in this file.
    const chain = ideReceiverChain(lines, position.line, position.character)
    const head = chain.split('.')[0]
    const declared = head === '' ? '' : ideDeclaredType(lines, head)
    const owner = declared !== '' ? declared : (/^[A-Z]/.test(head) ? head : '')
    // A bare name overflows the route's match cap for common names (`detail`,
    // `get`), cutting the declaration itself; a declaration-shaped pattern keeps
    // the answer small and precise.
    const found = await ideGrepQuery(root, ideDeclarationPattern(name), { extensions: ['java'] })
    if (found.ok !== true) return false
    const declarations = found.matches.filter((match) => ideIsMethodDeclaration(match?.text, name))
    const inThisFile = declarations.filter((match) => match.path === tab.path)
    const byOwner = owner === ''
      ? []
      : declarations.filter((match) => String(match?.path ?? '').split('/').pop() === `${owner}.java`)
    // 接收者的声明类型在工作区里没有对应文件（外部依赖）时，候选必须为空，
    // 让后面的 jar 兜底接手；退回本文件的同名方法只会停在另一个类的方法上。
    const candidates = ideDeclarationCandidates(owner, byOwner, inThisFile)
    // 同名重载时按**实参个数**挑声明：`generate(a, b, c, d, e)` 必须落到 5 个形参
    // 那条，而不是本文件里第一个同名方法（踩过：落到了外层的 4 参签名上）。
    const open = ideParenIndex(lineText, name)
    const callArity = open < 0 ? -1 : ideArityAt(lines, position.line, open)
    const arityOf = (match) => {
      const text = match.path === tab.path ? lines[match.line - 1] : undefined
      if (typeof text !== 'string') return -1
      const at = ideParenIndex(text, name)
      // 形参列表可能跨行：`generate` 的参数写到下一行才收括号。从本文件的行里
      // 往后数，别只看 grep 命中的那一行。注释里不能出现半角括号，grabSource 会数错。
      return at < 0 ? -1 : ideArityAt(lines, match.line - 1, at)
    }
    const pick = idePickDeclaration(candidates, arityOf, callArity)
    if (pick === undefined) return false
    if (!store.openAt(pick.path, pick.line)) return false
    store.setNotice(`\u2192 ${ideBasename(pick.path)}:${pick.line}`)
    return true
  }

/**
 * Whether one line declares `name` as a method.
 *
 * The language server can answer nothing when its project model does not cover
 * the module that declares the method; a text search for the declaration is
 * then the only way to land on it, and it must not mistake a call for one.
 */
function ideIsMethodDeclaration(text, name) {
  if (typeof text !== 'string' || typeof name !== 'string' || name === '') return false
  const trimmed = text.trim()
  if (/^(?:return|if|for|while|switch|throw|new|else|case|yield|assert)\b/.test(trimmed)) return false
  const at = text.indexOf(name)
  if (at < 0) return false
  // 方法名后面必须紧跟 `(`（泛型/数组可以夹在中间）：字段声明的**类型**前面
  // 也像「返回类型 + 名字」（`private final Client client;` 里 `private final`
  // 就是那个「返回类型」），只看前面会把字段类型误判成方法声明，双击类型时
  // 回答「当前位置就是定义」而不是进 jar（用户实测）。
  const after = text.slice(at + name.length).replace(/^\s+/, '')
  if (!after.startsWith('(')) return false
  // A declaration states a return type right before the name. A bare call
  // (`fillJobOperatorIfAbsent();`) has nothing but indentation there, and an
  // assignment or a receiver ends with `=`/`.` instead of a type token.
  const before = text.slice(0, at).trim()
  if (before === '') return false
  // `service.` / `page =` say a call or an assignment, not a return type.
  if (/[.=(,+\-*/&|!?:]$/.test(before)) return false
  return /(?:^|\s)[A-Za-z_$][\w$.]*(?:<[^()]*>)?(?:\[\])?$/.test(before)
}

/**
 * 同名声明里可用作跳转目标的候选。
 *
 * `byOwner` 是声明类型对得上的那些（通常就在 `<Owner>.java` 里）；接收者类型来自
 * 外部依赖时它为空，此时**不能**退回本文件的同名方法——那是另一个类的方法
 * （踩过：双击 `erpClient.upload(…)` 落到了 RemoteHelper 自己的 `upload` 上，
 * 于是永远进不了 jar）。只有读不出接收者类型（`owner` 为空）时，本文件才是唯一
 * 可能的归属。
 *
 * @param owner - 接收者的声明类型；读不出来时是空串。
 * @param byOwner - 按声明类型筛出来的候选。
 * @param inThisFile - 本文件里的同名声明。
 * @returns 候选列表，可信度从高到低。
 */
function ideDeclarationCandidates(owner, byOwner, inThisFile) {
  const local = Array.isArray(inThisFile) ? inThisFile : []
  const owned = Array.isArray(byOwner) ? byOwner : []
  if (owned.length > 0) return [...owned, ...local.filter((match) => !owned.includes(match))]
  return owner === '' ? local : []
}

/**
 * jar 源码里 `name` 的声明行（0 基），找不到返回 -1。
 *
 * jar 里的源码是整份类文件，不能像工作区那样先 grep：先按声明形状认（名字前面有
 * 返回类型），再要求名字后面紧跟括号，把 `service.upload(` / `upload(` 这类调用点
 * 挡在外面——否则会停在类里第一个调用上，而不是方法本身。
 *
 * @param lines - 源码行。
 * @param name - 方法名。
 * @returns 0 基行号；找不到时 -1。
 */
function ideJarDeclarationLine(lines, name) {
  if (!Array.isArray(lines) || typeof name !== 'string' || name === '') return -1
  for (let index = 0; index < lines.length; index += 1) {
    const text = typeof lines[index] === 'string' ? lines[index] : ''
    if (!ideIsMethodDeclaration(text, name)) continue
    const at = text.indexOf(name)
    if (!text.slice(at + name.length).trimStart().startsWith('(')) continue
    return index
  }
  return -1
}

/**
 * jar 源码里类型 `name` 的声明行（0 基），找不到返回 -1。
 *
 * 类型跳转不能复用方法声明判定：`public class X` 的名字后面没有括号。
 */
function ideJarTypeDeclarationLine(lines, name) {
  if (!Array.isArray(lines) || typeof name !== 'string' || name === '') return -1
  for (let index = 0; index < lines.length; index += 1) {
    if (ideIsTypeDeclaration(lines[index] ?? '', name)) return index
  }
  return -1
}

/**
 * Whether a method found in a jar source is a useful navigation target.
 *
 * A call site is looking for the code that runs. An interface/abstract stub
 * (`T getById(...);`) is not that code; neither is a file where the method was
 * not declared at all (the old code opened the file top for inherited methods).
 * A declaration target or a concrete body still opens normally.
 */
function ideJarTargetCanOpen(lines, target) {
  return Array.isArray(lines) && Number.isInteger(target) && target >= 0
}

/**
 * The class FQN of a language-server answer that points at its materialized
 * jar source (`.../jar-sources/<hash>/com/x/Base.java`).
 *
 * The server resolves inherited Lombok fields correctly; the browser only has
 * to turn that external URI into the jar tab it can actually display.
 */
function ideJarFqnOfLspSource(location) {
  const raw = typeof location?.path === 'string' && location.path !== ''
    ? location.path
    : (typeof location?.uri === 'string' ? location.uri : '')
  if (raw === '') return ''
  let path = String(raw).replace(/\\/g, '/')
  if (/^file:/i.test(path)) {
    try {
      path = decodeURIComponent(new URL(path).pathname).replace(/\\/g, '/')
    } catch {
      return ''
    }
  }
  const marker = '/jar-sources/'
  const at = path.indexOf(marker)
  if (at < 0) return ''
  const parts = path.slice(at + marker.length).split('/').filter((part) => part !== '')
  if (parts.length < 2) return ''
  // parts[0] is the content-addressed source jar directory.
  const typePath = parts.slice(1).join('/').replace(/\.java$/i, '')
  return typePath === '' ? '' : typePath.replace(/\//g, '.')
}

function ideJarMethodCanOpen(lines, target, clickedLine, name) {
  if (!ideJarTargetCanOpen(lines, target)) return false
  const declaration = lines[target] ?? ''
  const next = lines[target + 1] ?? ''
  const open = String.fromCharCode(123)
  const hasBody = declaration.includes(open) || (next.includes(open) && /[)]/.test(declaration))
  return hasBody || ideIsMethodDeclaration(clickedLine, name)
}

/**
 * 同名重载里挑一条声明。
 *
 * 参数个数读得出来就取对得上的那条；读不出来（`-1`）或没有对得上的，退回第一条
 * ——和加入重载判定之前的行为一致，绝不让一次点击变成「什么都没找到」。
 *
 * @returns 选中的候选；候选为空时 `undefined`。
 */
function idePickDeclaration(candidates, arityOf, callArity) {
  if (!Array.isArray(candidates) || candidates.length === 0) return undefined
  if (typeof arityOf !== 'function') return candidates[0]
  if (!Number.isInteger(callArity) || callArity < 0) return candidates[0]
  return candidates.find((candidate) => arityOf(candidate) === callArity) ?? candidates[0]
}

  /**
   * The workspace file declaring `name`, with its lines, when there is one.
   *
   * The same module may also be installed in the local Maven repository; its
   * `-sources.jar` copy must never win over the file that is being edited.
   */
  const openWorkspaceTypeDeclaration = async (name) => {
    const root = store.getState().rootPath
    if (root === '' || typeof name !== 'string' || name === '') return undefined
    const found = await ideGrepQuery(root, `\\b(?:class|interface|enum|record|@interface)\\s+${ideRegexEscape(name)}\\b`, {
      extensions: ['java'],
      caseSensitive: true,
    })
    if (found.ok !== true) return undefined
    const match = found.matches.find((row) => ideIsTypeDeclaration(row?.text, name)
      && String(row?.path ?? '').split('/').pop() === `${name}.java`)
    if (match === undefined) return undefined
    const lines = await store.readLines(match.path).catch(() => undefined)
    return Array.isArray(lines) ? { path: match.path, lines } : undefined
  }

  /**
   * Jump from a type name to the file that declares it.
   *
   * A workspace class beats its published `-sources.jar` copy: the module in
   * this workspace is the source of truth, and the jar is only a fallback for
   * dependencies.
   *
   * @returns whether a tab was opened.
   */
  const openLocalType = async (name) => {
    const root = store.getState().rootPath
    if (root === '' || typeof name !== 'string' || name === '') return false
    const found = await ideGrepQuery(root, `\\b(?:class|interface|enum|record|@interface)\\s+${ideRegexEscape(name)}\\b`, {
      extensions: ['java'],
      caseSensitive: true,
    })
    if (found.ok !== true) return false
    const declarations = found.matches.filter((match) => ideIsTypeDeclaration(match?.text, name))
    const pick = declarations.find((match) => String(match?.path ?? '').split('/').pop() === `${name}.java`) ?? declarations[0]
    if (pick === undefined) return false
    if (!store.openAt(pick.path, pick.line)) return false
    store.setNotice(`\u2192 ${ideBasename(pick.path)}:${pick.line}`)
    return true
  }

  /**
   * The implementation of the method declared at the click.
   *
   * A click on an interface (or abstract) method declaration means "take me to
   * the code that runs"; the engine's implementation query answers it, and the
   * textual `implements`/`extends` scan covers the case where it does not.
   *
   * @returns whether something was opened or offered.
   */
  const openImplementation = async (name, position, event) => {
    const root = store.getState().rootPath
    if (root === '') return false
    const implementations = []
    if (navigate !== undefined) {
      const answer = await ideLspQuery({
        operation: 'goToImplementation',
        filePath: ideAbs(root, tab.path),
        workspaceRoot: root,
        position,
      }).catch(() => undefined)
      for (const location of answer?.locations ?? []) {
        if (location?.path === tab.path && location.line === position.line + 1) continue
        implementations.push(location)
      }
    }
    if (implementations.length === 0) {
      const textual = await ideTextualImplementations(store, tab.path, lines, name, 8)
      for (const row of textual) implementations.push({ path: row.path, line: row.line })
    }
    if (implementations.length === 0) return false
    if (implementations.length > 1) {
      setPopup({
        name,
        sections: [{ key: 'impl', title: `${tr('tabImplements')} (${implementations.length})`, rows: implementations.slice(0, 8) }],
        ...popupAt(event),
      })
      return true
    }
    if (!store.openAt(implementations[0].path, implementations[0].line)) return false
    store.setNotice(`\u2192 ${ideBasename(implementations[0].path)}:${implementations[0].line} \u00b7 ${tr('implementationLabel')}`)
    return true
  }

  /**
   * Open the definition from a dependency jar's sources.
   *
   * @returns whether a read-only tab was opened.
   */
  /**
   * Open the declaration of an annotation attribute (`@Log(name = "x")` → `name()`).
   *
   * The attribute is not a symbol of this file: it is a method on the annotation
   * type, which usually comes from a dependency jar. Without this, a click on such
   * an attribute reports 「未找到定义」 even though the source is readable.
   *
   * @returns `true` when the attribute's declaration was opened.
   */
  const openAnnotationAttribute = async (typeName, attribute, position) => {
    const fqn = ideImportedFqn(typeName)
    if (fqn === '') return false
    // An annotation declared in this workspace is the source of truth; the jar
    // copy of the same module only exists because it was installed locally.
    const workspace = await openWorkspaceTypeDeclaration(typeName)
    if (workspace !== undefined) {
      const index = ideAttributeLineIn(workspace.lines, attribute)
      if (index >= 0 && store.openAt(workspace.path, index + 1)) {
        store.setNotice(`\u2192 ${ideBasename(workspace.path)}:${index + 1}`)
        return true
      }
    }
    const found = await ideJarSourceQuery(fqn)
    if (found.ok !== true || found.found !== true) return false
    const index = ideAttributeLineIn(found.text.split('\n'), attribute)
    // 没找到这个属性就不是「点了注解属性」：`@Import(Foo.class)` 里的 `Foo` 是
    // 类型实参，不能把 Import.java 打开当答案（会让后面的类型/jar 兜底失效）。
    if (index < 0) return false
    store.openJarSource({
      className: fqn,
      jar: found.jar,
      text: found.text,
      line: index + 1,
    })
    const jarFile = found.jar.split('/').pop() ?? ''
    store.setNotice(`\u2192 ${jarFile} \u203a ${typeName}.java:${index + 1}`)
    return true
  }

  /** Open an external LSP answer at the line the server named. */
  const openLspJarLocation = async (location) => {
    if (typeof location?.path !== 'string') return false
    const fqn = ideJarFqnOfLspSource(location)
    if (fqn === '') return false
    const found = await ideJarSourceQuery(fqn)
    if (found.ok !== true || found.found !== true) return false
    const lines = found.text.split('\n')
    const index = Math.max(0, Math.min(lines.length - 1, Number(location.line) - 1))
    store.openJarSource({
      className: fqn,
      jar: found.jar,
      text: found.text,
      line: index + 1,
    })
    const jarFile = found.jar.split('/').pop() ?? ''
    store.setNotice(`\u2192 ${jarFile} \u203a ${fqn.split('.').pop()}.java:${index + 1}`)
    return true
  }

  const openFromJar = async (name, position, typePosition = false) => {
    // Where the owner comes from, in order of certainty:
    //   1. `Type::getX` states it in the line;
    //   2. `older.getX()` — the receiver's declared type is in the same file;
    //   3. `captor.getValue().getX()` — ask the engine for the receiver's type;
    //   4. a capitalised symbol is the class itself.
    const lineText = lines[position.line] ?? ''
    const before = lineText.slice(0, Math.max(0, position.character))
    const referenceOwner = /([A-Z][\w$]*)\s*::\s*[\w$]*$/.exec(before)?.[1] ?? ''
    let owner = referenceOwner
    const receiver = ideReceiverToken(before)
    if (owner === '' && receiver !== '') {
      // 字段/局部变量写在行首，方法参数写在签名里；jar 源码里两种都常见。
      const declared = ideDeclaredType(lines, receiver) || ideParameterTypeOf(lines, receiver)
      if (declared !== '') owner = declared
    }
    // `OrderClient.upload(…)`：接收者本身就是类名，说明是外部依赖的静态调用。
    if (owner === '' && /^[A-Z]/.test(receiver)) owner = receiver
    if (owner === '' && receiver !== '') {
      // A generic container: the declaration `ArgumentCaptor<T> captor` answers
      // `captor.getValue()`, so look up the variable, not the method.
      const argument = ideGenericArgument(lines, ideChainBase(before, receiver) || receiver)
      if (argument !== '') owner = argument
    }
    if (owner === '') {
      // A chained receiver: hover the method immediately before the dot.
      const chain = receiver
      if (chain !== '' && before.replace(/\s+$/, '').endsWith(').')) {
        const start = before.lastIndexOf(chain)
        const hovered = await ideLspHoverText(store, tab.path, { line: position.line, character: start + 1 })
        const imported = lines
          .map((text) => /^\s*import\s+(?:static\s+)?[\w.]+\.([A-Z][\w$]*);/.exec(text)?.[1] ?? '')
          .filter((simple) => simple !== '')
        owner = [...hovered.matchAll(/\b([A-Z][\w$]*)\b/g)]
          .map((match) => match[1])
          .filter((simple) => imported.includes(simple))
          .pop() ?? ''
      }
    }
    if (owner === '') owner = name[0] === name[0].toUpperCase() ? name : ''
    if (owner === '') return false
    const imported = ideImportedFqn(owner)
    // 同包类型没有 import：jar 源码里 `@Import(MapperScannerRegistrar.class)`
    // 就是同包引用，按当前文件的 package 补全，否则这类点击永远找不到源码。
    const packageName = (lines.find((text) => /^\s*package\s+[\w.]+\s*;/.test(text ?? '')) ?? '')
      .replace(/^\s*package\s+/, '')
      .replace(/\s*;.*$/, '')
      .trim()
    const fqn = imported !== '' ? imported : (packageName === '' ? '' : `${packageName}.${owner}`)
    if (fqn === '') return false
    // JDK 内置类型的源码不在 Maven 仓库里：别去扫三千个 jar 再报「该 jar 没有源码」。
    if (/^(?:java|javax|jdk|sun)\./.test(fqn) || fqn.startsWith('com.sun.')) {
      store.setNotice(tr('jdkNoSource', { name: owner }))
      return true
    }
    // 点到的就是当前这个 jar 标签：不需要再开一次。
    if (`#jar#${fqn}` === tab.path) {
      store.setNotice(`${tr('alreadyAtDefinition')}: ${name}`)
      return true
    }
    const found = await ideJarSourceQuery(fqn)
    if (found.ok !== true || found.found !== true) {
      if (found.ok === true && imported !== '') {
        store.setNotice(found.reason === 'missing-repository'
          ? `${tr('mavenRepoMissing')}: ${found.repository}`
          : `${tr('noSourceInJar')}: ${owner}`)
      }
      // 同包推断落空不是「已处理」：让调用方给出最终的「未找到定义」。
      return found.ok === true && imported !== ''
    }
    const jarLines = found.text.split('\n')
    const jarFile = found.jar.split('/').pop() ?? ''
    // 类型点击（字段类型、import、泛型参数等）落在类/接口声明，不会带方法
    // 所需的括号。类型位置优先认类型；LSP 没答出来、但能确定是类型时也走这里。
    const methodTarget = ideJarDeclarationLine(jarLines, name)
    const typeTarget = ideJarTypeDeclarationLine(jarLines, name)
    if (typeTarget >= 0 && (typePosition === true || methodTarget < 0)) {
      store.openJarSource({
        className: fqn,
        jar: found.jar,
        text: found.text,
        line: typeTarget + 1,
      })
      store.setNotice(`→ ${jarFile} › ${name}.java:${typeTarget + 1}`)
      return true
    }
    // 访问器不再由 IDE 猜字段；这里只处理真正的方法声明。jar 里的接口/抽象
    // 方法没有方法体，调用点需要的是实现，不能拿接口本身冒充答案。
    const target = methodTarget
    if (!ideJarTargetCanOpen(jarLines, target)) return false
    if (!ideJarMethodCanOpen(jarLines, target, lines[position.line] ?? '', name)) return false
    store.openJarSource({
      className: fqn,
      jar: found.jar,
      text: found.text,
      line: target + 1,
    })
    store.setNotice(`→ ${jarFile} › ${owner}.java:${target + 1}`)
    return true
  }

  /** Which navigation action a pointer gesture is bound to, if any. */
  const gestureActionOf = (gesture) => {
    const actions = store.getState().gestures ?? {}
    return ['definition', 'usages', 'chain'].find((key) => ideGestureMatches(actions[key], gesture, ideRuntimeContext.platform)) ?? ''
  }

  /** Run the action a gesture is bound to against the symbol under the pointer. */
  const runGestureAction = (action, hit, event) => {
    // 「复制引用回对话」 as a keyboard shortcut has no pointer: remember which
    // symbol the last navigation act was about.
    const line = (Number(hit.position?.line) || 0) + 1
    if (typeof store.setLastSymbol === 'function') {
      store.setLastSymbol({ path: tab.path, symbol: hit.name, line })
    }
    // 把「用户此刻这一行」记下来再跳走：回退时要回到这一行，而不是该标签
    // 上一次跳转的落点（用户实测：第 50 行双击，回退选中了第 25 行）。
    if (typeof store.setCursor === 'function') store.setCursor(tab.path, line)
    if (action === 'definition') void jumpToDefinition(hit.name, hit.position, event)
    else if (action === 'usages') void showUsages(hit.name, hit.position, event)
    else if (action === 'chain') void showChain(hit.name, hit.position, event)
  }

  /**
   * Alt+click shows the usage tree (direct callers).
   *
   * It used to recurse: who calls the callers, and so on, until an entry point.
   * That produced a tree as deep as the call graph, with the same methods
   * repeated on every route — reading it needed the call graph, not the method.
   * The usage tree answers a different question, and a
   * caller that itself matters is one more Alt+click away.
   */
  function showChain(name, position, event) {
    // Dependency sources have no semantic index: say so instead of presenting
    // a text match as a call chain.
    if (String(tab.path).startsWith('#jar#')) {
      store.setNotice(tr('jarSourceNoSemantic'))
      return
    }
    const lineText = String(lines[position.line] ?? '')
    const afterName = lineText.slice(position.character + String(name ?? '').length).trimStart()
    if (afterName.startsWith('(')) {
      void showChainMap(name, position, event)
      return
    }
    if (ideJavaFallbacksApply(tab.path) && ideTypePositionAt(lineText, position.character, name)) {
      store.setNotice(tr('chainNoType'))
      return
    }
    const lombok = ideJavaFallbacksApply(tab.path) ? ideLombokFieldInfo(lines, name, position.line) : undefined
    if (lombok !== undefined) {
      // A Lombok field has no direct call chain, but its generated accessors
      // do. Let the normal semantic reference query collect those call sites.
      return showUsages(name, position, event, {
        tree: true,
        chainOnly: true,
        fieldChain: true,
        lombok,
      })
    }
    store.setNotice(tr('chainNoField'))
  }

  /**
   * 以选中方法为中心的调用链：左边是直接调用它的方法，右边是它调用的方法。
   *
   * 左边沿用 `ideCallChain` 的 semantic + contract + textual 兜底，只走一层；
   * 右边先扫方法体里的调用形，再逐个问 goToDefinition（重载、接口都由语言
   * 服务判定），不凭同名猜。两边节点都带声明位置，点击仍然走同一个 `pick`。
   */
  const showChainMap = async (name, position, event) => {
    if (navigate === undefined) {
      store.setNotice(`${tr('lspFailed')}: lsp-unavailable`)
      return
    }
    store.setNotice('')
    const seq = chainMapSeq.current + 1
    chainMapSeq.current = seq
    const root = { name, path: tab.path, line: position.line + 1, position }
    const anchor = popupAt(event, IDE_CHAIN_MAP_WIDTH)
    setPopup({
      kind: 'chainmap',
      seq,
      name,
      root,
      callers: [],
      callees: [],
      state: 'loading',
      ...anchor,
    })
    const started = ideNow()
    // 手势多半落在一个「调用点」而不是声明上。此时 findReferences 查到的调用方
    // 属于被调用的方法，而按点击行找方法体却会落到包含这个调用点的方法上——
    // 左右两边就会来自两个不同的方法（用户实测）。先把点击点解析成它的真实
    // 声明位置，再以这个声明为中心查左右两边。
    const clickedLine = String(lines[position.line] ?? '')
    const declaresHere = ideJavaFallbacksApply(tab.path)
      && ideIsMethodDeclaration(clickedLine, name)
      && !ideTypePositionAt(clickedLine, position.character, name)
    let located = []
    try {
      located = await ideLspDefinition(store, tab.path, position, name, undefined, { implementationFallback: declaresHere })
    } catch (error) {
      void error
    }
    const centered = ideChainCenterOf(root, name, located, declaresHere)
    const center = centered.root
    const canScanBody = centered.canScanBody
    const [tree, callee] = await Promise.all([
      ideCallChain(store, center, { levels: 1 }).catch((error) => ({
        children: [],
        textual: false,
        truncated: false,
        failed: String(error?.code ?? error?.message ?? 'lsp-failed'),
      })),
      canScanBody
        ? ideChainCalleesOf(store, center).catch(() => ({ callees: [], missed: 0, missedCalls: [], truncated: false }))
        : Promise.resolve({ callees: [], missed: 0, missedCalls: [], truncated: false }),
    ])
    const callers = (Array.isArray(tree.children) ? tree.children : [])
      .map(ideChainLeafNode)
    const callees = (Array.isArray(callee.callees) ? callee.callees : []).map(ideChainLeafNode)
    setPopup((current) => (current?.kind === 'chainmap' && current.seq === seq
      ? {
        ...current,
        // 中心节点用解析后的声明位置：点击调用点也能落在真正的方法上。
        root: center,
        callers,
        callees,
        rootUnresolved: centered.unresolved,
        callersTextual: tree.textual === true,
        callersTruncated: tree.truncated === true,
        calleesTruncated: callee.truncated === true,
        calleesMissed: Number(callee.missed) || 0,
        calleesMissedCalls: Array.isArray(callee.missedCalls) ? callee.missedCalls : [],
        state: 'ready',
        ms: Math.round(ideNow() - started),
      }
      : current))
    if (callers.length === 0 && callees.length === 0
      && typeof tree.failed === 'string' && tree.failed !== '') {
      const setupHint = ideLspSetupHint(store, tab.path, tree.failed)
      if (setupHint !== undefined) store.setLspPrompt({ id: setupHint.id })
    }
  }

  /**
   * 点开树上的一个节点：只查它自己的下一层（调用方 / 被调用方）。
   *
   * path 是它在 side 数组里的下标路径。加载过的节点再次点击只折叠 / 展开，
   * 不重新查询；已加载且没有子节点时，节点下面显示「无」。
   */
  const expandChainNode = async (side, path) => {
    const snap = popup
    if (snap?.kind !== 'chainmap' || snap.state !== 'ready') return
    const list = Array.isArray(snap[side]) ? snap[side] : []
    const node = ideChainNodeAt(list, path)
    if (node === undefined || node.recursive === true) return
    const seq = snap.seq
    if (node.loaded === true || node.loading === true) return
    setPopup((current) => (current?.kind === 'chainmap' && current.seq === seq
      ? {
        ...current,
        [side]: ideChainUpdateNode(current[side], path, (old) => ({ ...old, loading: true })),
      }
      : current))
    const ancestors = new Set([`${snap.root.path}:${snap.root.line}`])
    let walk = list
    for (const index of path) {
      const ancestor = Array.isArray(walk) ? walk[index] : undefined
      if (ancestor === undefined) break
      ancestors.add(`${ancestor.path}:${ancestor.line}`)
      walk = Array.isArray(ancestor.children) ? ancestor.children : []
    }
    const children = await ideChainChildrenOf(store, node, side).catch(() => [])
    const next = children
      .filter((child) => !ancestors.has(`${child.path}:${child.line}`))
      .map(ideChainLeafNode)
    setPopup((current) => (current?.kind === 'chainmap' && current.seq === seq
      ? {
        ...current,
        [side]: ideChainUpdateNode(current[side], path, (old) => ({
          ...old,
          loading: false,
          loaded: true,
          children: next,
        })),
      }
      : current))
  }

  /** 旧的递归调用链已停用（保留就地回滚的余地）。 */
  const showChainLegacy = async (name, position, event) => {
    if (navigate === undefined) {
      store.setNotice(`${tr('lspFailed')}: lsp-unavailable`)
      return
    }
    // A notice left by an earlier action would sit next to a working chain and
    // contradict it ("没有已知调用点" while the tree lists five).
    store.setNotice('')
    const anchor = popupAt(event, 620)
    const started = ideNow()
    const root = { name, path: tab.path, line: position.line + 1, position }
    const emptyText = () => tr('chainNone')
    const paint = (tree, state, ms) => setPopup({
      kind: 'chain',
      name,
      tree,
      state,
      ms,
      empty: emptyText(tree),
      ...anchor,
    })
    paint({ ...root, children: [] }, 'loading', 0)
    const tree = await ideCallChain(store, root, { onPartial: (partial) => paint(partial, 'loading', 0) })
    paint(tree, 'ready', Math.round(ideNow() - started))
  }

  /** Show implementations and callers of `name` (⌘/Ctrl + click). */
  const showUsages = async (name, position, event, options = {}) => {
    if (navigate === undefined) {
      store.setNotice(`${tr('lspFailed')}: lsp-unavailable`)
      return
    }
    // The language server indexes workspace files only; a jar tab has no
    // semantic references. Do not dress text matches up as semantic results.
    if (String(tab.path).startsWith('#jar#')) {
      store.setNotice(tr('jarSourceNoSemantic'))
      return
    }
    try {
      // An interface, an abstract method and a concrete one all answer here:
      // implementations and callers are separated so a click on the contract
      // shows both, exactly as the editor would.
      //
      // The reference sweep is the slowest of the three queries, so the popup is
      // painted with the implementations first and completed when callers arrive.
      const anchor = popupAt(event)
      const sectionsOf = (grouped) => {
        const sections = []
        if (options.chainOnly === true) {
          const callers = (grouped.callers ?? []).filter((row) => row.methodScope !== 'import')
          if (callers.length === 0) return []
          const count = callers.reduce((sum, row) => sum + (Number(row.uses) || 1), 0)
          return [{
            key: 'callers',
            title: `${tr('tabCallers')} (${count})`,
            rows: callers,
            count,
            tree: true,
          }]
        }
        if ((grouped.implementations ?? []).length > 0) {
          sections.push({ key: 'impl', title: `${tr('tabImplements')} (${grouped.implementations.length})`, rows: grouped.implementations })
        }
        if ((grouped.implementationsText ?? []).length > 0) {
          sections.push({ key: 'implText', title: `${tr('tabImplementsText')} (${grouped.implementationsText.length})`, rows: grouped.implementationsText })
        }
        if ((grouped.callers ?? []).length > 0) {
          // 口径是「出现次数」；列表按行合并，所以标题用次数、行尾标 ×N。
          const label = grouped.isMethod === false ? tr('tabUsages') : tr('tabCallers')
          // 调用链只关心「谁调用了它」：import 不是调用点，树上不列；
          // 引用列表照旧保留 import（那确实是引用）。
          const chain = options.tree === true
            ? grouped.callers.filter((row) => row.methodScope !== 'import')
            : grouped.callers
          if (chain.length > 0) {
            const count = options.tree === true
              ? chain.reduce((sum, row) => sum + (Number(row.uses) || 1), 0)
              : (typeof grouped.callerUses === 'number' ? grouped.callerUses : chain.length)
            // 引用列表保持平铺（用法树只在调用链那一侧用）。
            sections.push({
              key: 'callers',
              title: `${label} (${count})`,
              rows: chain,
              count,
              ...(options.tree === true ? { tree: true } : {}),
            })
          }
        }
        if ((grouped.declaration ?? []).length > 0) {
          sections.push({ key: 'def', title: tr('tabDeclaration'), rows: grouped.declaration })
        }
        if ((grouped.textual ?? []).length > 0) {
          // 方法的结果是「调用方」，类型/字段是「引用」；两边都标明文本匹配。
          const textLabel = grouped.isMethod === true ? tr('tabCallersText') : tr('tabUsagesText')
          sections.push({ key: 'text', title: `${textLabel} (${grouped.textual.length})`, rows: grouped.textual })
        }
        return sections
      }

      const grouped = await navigate.browse(tab.path, position, name, (partial) => {
        const partialSections = sectionsOf(partial)
        if (partialSections.length === 0) return
        setPopup({ name, sections: partialSections, ms: partial.ms, phases: partial.phases, ...anchor })
      })
      const sections = sectionsOf(grouped)
      if (options.chainOnly === true) {
        if (sections.length === 0) {
          const setupHint = ideLspSetupHint(store, tab.path, typeof grouped.failed === 'string' ? grouped.failed : '')
          if (setupHint !== undefined) {
            store.setLspPrompt({ id: setupHint.id })
            return
          }
          if (options.fieldChain === true) {
            if (options.lombok !== undefined) {
              store.setNotice(tr('chainLombokField', {
                annotation: options.lombok.annotation,
                accessors: options.lombok.accessors.join(' / '),
              }))
            } else {
              store.setNotice(tr('chainNoFieldCallers'))
            }
            return
          }
          store.setNotice(tr('chainNoCallers'))
          return
        }
        store.setNotice('')
        setPopup({ name, sections, ms: grouped.ms, phases: grouped.phases, ...anchor })
        return
      }
      if (sections.length === 0) {
        // 服务器根本没接上这个语言：给安装引导，而不是「没有已知调用点」。
        const setupHint = ideLspSetupHint(store, tab.path, typeof grouped.failed === 'string' ? grouped.failed : '')
        if (setupHint !== undefined) {
          store.setLspPrompt({ id: setupHint.id })
          return
        }
        // A failed server is not an answer: say so instead of implying the
        // symbol has no usages. An operation the server does not implement is
        // not an outage either — it just means this answer is text-only.
        if (typeof grouped.failed === 'string' && grouped.failed.startsWith('lsp-unsupported')) {
          store.setNotice(`${tr('lspUnsupported')}: ${name}`)
        } else if (String(tab.path).startsWith('#jar#')) {
          // 依赖源码没有语义索引，文本匹配也空：别让读者等一个不会来的索引。
          store.setNotice(`${tr('jarSourceNoUsages')}: ${name}`)
        } else {
          store.setNotice(grouped.failed
            ? `${tr('lspFailed')}: ${grouped.failed}`
            : `${tr('noUsages')}: ${name}${tr('maybeIndexing')}`)
        }
        return
      }
      store.setNotice('')
      setPopup({ name, sections, ms: grouped.ms, phases: grouped.phases, ...anchor })
    } catch (error) {
      store.setNotice(`${tr('lspFailed')}: ${error?.code ?? error?.message ?? 'unknown'}`)
    }
  }

  // Scroll placement has two owners: a jump asks for a line, and a remount has
  // to put the reader back where they were. Only a *new* jump line overrides the
  // remembered offset — otherwise returning to a tab would always jump to the top.
  const reveal = tab.reveal
  useEffect(() => {
    // Read the ref rather than the state: the ref is attached during commit,
    // so the first paint already lands on the remembered line.
    const element = scrollRef.current
    if (element === null || tab.status !== 'ready') return
    if (typeof reveal === 'number' && reveal > 0 && tab.revealApplied !== reveal) {
      const state = store.getState()
      const rowHeight = element.querySelector('.iw-line')?.getBoundingClientRect().height
        || ideCodeLineHeightPx(state.codeFontSize, state.codeLineHeight)
        || IDE_LINE_HEIGHT
      element.scrollTop = Math.max(0, (reveal - 1) * rowHeight - Math.round(element.clientHeight / 3))
      store.setRevealApplied(tab.path, reveal)
      store.rememberScroll(tab.path, element.scrollTop)
      return
    }
    element.scrollTop = store.getState().scroll[tab.path] ?? 0
  }, [tab.path, reveal, tab.revealApplied, tab.status, store, scrollHost, mdSource])

  // Persist the offset while reading, throttled so a scroll does not re-render
  // the whole panel on every frame.
  useEffect(() => {
    const element = scrollHost
    if (element === null) return undefined
    let timer
    const onScroll = () => {
      if (timer !== undefined) return
      timer = setTimeout(() => {
        timer = undefined
        store.rememberScroll(tab.path, element.scrollTop)
      }, 150)
    }
    element.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      if (timer !== undefined) clearTimeout(timer)
      element.removeEventListener('scroll', onScroll)
    }
  }, [tab.path, store, scrollHost])

  // Enrich the declarations on screen (counts) and the file once (blame). Both
  // are cached per file version, so scrolling back costs nothing.
  useEffect(() => {
    if (tab.status !== 'ready' || tab.kind === 'jar' || tab.text === '') return undefined
    const element = scrollRef.current
    if (element === null) return undefined
    const bump = () => setVisionStamp((value) => value + 1)
    const request = () => {
      const lineHeight = element.querySelector('.iw-line')?.getBoundingClientRect().height || IDE_LINE_HEIGHT
      const start = Math.max(0, Math.floor(element.scrollTop / lineHeight) - 6)
      const end = Math.min(lines.length, Math.ceil((element.scrollTop + element.clientHeight) / lineHeight) + 6)
      ideRequestVision(store, tab, ideDeclarations(lines, start, end), bump)
    }
    request()
    ideRequestBlame(store, tab, bump)
    let timer
    const onScroll = () => {
      if (timer !== undefined) return
      timer = setTimeout(() => {
        timer = undefined
        request()
      }, 250)
    }
    element.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      if (timer !== undefined) clearTimeout(timer)
      element.removeEventListener('scroll', onScroll)
    }
  }, [store, tab.path, tab.version, tab.status, tab.kind, tab.text, lines])

  // Annotate is an explicit mode: re-read the blame when it is switched on (a
  // commit changed no file content, so no change event would), and again when
  // the window regains focus. No timer runs while it stays open.
  useEffect(() => {
    if (!annotateOn || tab.status !== 'ready' || tab.kind === 'jar') return undefined
    const bump = () => setVisionStamp((value) => value + 1)
    ideRequestBlame(store, tab, bump, { force: true })
    // Coming back to the window is the user asking "is this still true?".
    const onFocus = () => ideRequestBlame(store, tab, bump, { force: true })
    globalThis.addEventListener('focus', onFocus)
    return () => globalThis.removeEventListener('focus', onFocus)
  }, [annotateOn, store, tab.path, tab.version, tab.status, tab.kind])

  if (lines.length === 0 && tab.text === '') {
    return h('div', { className: 'iw-empty' }, tr(tab.status === 'error' ? 'fileNotText' : 'loading'))
  }

  const lang = ideLangOf(tab.name)
  const hitIndex = typeof reveal === 'number' && reveal > 0 ? reveal - 1 : -1
  const rendered = lines.map((text, index) => h(IdeCodeLine, {
    key: index,
    index,
    runs: markedRuns[index],
    hits: scan.perLine[index] ?? IDE_EMPTY_HITS,
    current: findIndex,
    lang,
    hit: index === hitIndex,
    vcs: changeKinds.get(index),
    vision: annotateRows === undefined ? visionRows.get(index + 1) : undefined,
    annotate: annotateRows === undefined ? undefined : (annotateRows.get(index + 1) ?? IDE_EMPTY_ANNOTATE),
  }))

  const code = h('div', {
    className: 'iw-code',
    ref: holdScroll,
    tabIndex: 0,
    onClick: (event) => {
      // A licence page parked after an LSP refusal opens on the next gesture.
      // A plain click deliberately does nothing unless the user assigns it one.
      // Selecting and copying source is a more frequent gesture than navigating,
      // and a drag that ends on an identifier must not be mistaken for a request.
      // 普通点击也要记住这一行：用户可能只是点到某一行再双击旁边的符号跳走。
      const lineElement = typeof event.target?.closest === 'function' ? event.target.closest('.iw-line') : null
      if (lineElement !== null && typeof store.setCursor === 'function') {
        store.setCursor(tab.path, Number(lineElement.getAttribute('data-iw-line')) + 1)
      }
      const gesture = ideGestureOf(event)
      if (gesture === 'plain' || gesture === 'shift') return
      // macOS turns Ctrl+click into a secondary click; the context menu handler
      // runs that gesture, so it is not also acted on here.
      if (gesture === 'ctrl' && ideRuntimeContext.platform === 'macos') return
      const action = gestureActionOf(gesture)
      if (action === '') return
      const hit = resolveSymbolAt(event)
      if (hit === undefined) return
      event.preventDefault()
      runGestureAction(action, hit, event)
    },
    onDoubleClick: (event) => {
      // A double click with a modifier belongs to the single-click gestures above.
      if (ideGestureOf(event) !== 'plain') return
      const action = gestureActionOf('double')
      if (action === '') return
      const hit = resolveSymbolAt(event)
      if (hit === undefined) return
      event.preventDefault()
      runGestureAction(action, hit, event)
    },
    onContextMenu: (event) => {
      // The gutter — change bar, annotate column, line numbers — is where an
      // editor offers Git annotate. On the source itself the platform menu stays.
      const target = event.target
      if (typeof target?.closest !== 'function') return
      const gutter = target.closest('.iw-vcs, .iw-blame, .iw-ln')
      if (gutter === null) {
        // macOS delivers Ctrl+click as a secondary click. When that gesture is
        // configured for navigation it belongs to the source — checked before
        // the symbol menu, otherwise Ctrl+click on a symbol only opens the menu.
        // A real right click has `button === 2` and must keep the menu.
        const ctrlGesture = event.ctrlKey === true
          && event.button === 0
          && ideRuntimeContext.platform === 'macos'
          ? gestureActionOf('ctrl')
          : ''
        if (ctrlGesture !== '') {
          const hit = resolveSymbolAt(event)
          if (hit !== undefined) {
            event.preventDefault()
            runGestureAction(ctrlGesture, hit, event)
            return
          }
        }
        // A symbol under the pointer gets the editor menu: name, reference,
        // and the reference handed to the conversation.
        const symbol = target.closest('[data-iw-sym]')
        if (symbol !== null) {
          event.preventDefault()
          // Remember it for the shortcuts that act on "the symbol you meant".
          store.setLastSymbol({
            path: tab.path,
            symbol: symbol.getAttribute('data-iw-sym') ?? '',
            line: Number(symbol.getAttribute('data-iw-line')) || 0,
          })
          store.setCodeSymbolMenu({
            path: tab.path,
            symbol: symbol.getAttribute('data-iw-sym') ?? '',
            line: Number(symbol.getAttribute('data-iw-line')) || 0,
            jar: tab.kind === 'jar',
            x: event.clientX,
            y: event.clientY,
          })
          return
        }
        // 源码上右键：有选中文本时给「在文件中查找」，没选中就留给平台菜单。
        const selection = String(globalThis.getSelection?.() ?? '').trim()
        if (selection !== '') {
          event.preventDefault()
          store.setCodeMenu({
            path: tab.path,
            x: event.clientX,
            y: event.clientY,
            selection: selection.slice(0, 200),
            source: 'source',
          })
        }
        return
      }
      if (tab.kind === 'jar') return
      event.preventDefault()
      // 右键那一刻的选中文本随菜单一起带上：菜单点开后再读选区就没有了。
      const selection = typeof globalThis.getSelection === 'function'
        ? String(globalThis.getSelection() ?? '').trim()
        : ''
      store.setCodeMenu({
        path: tab.path,
        x: event.clientX,
        y: event.clientY,
        selection: selection.slice(0, 200),
      })
    },
    onKeyDown: (event) => {
      if (event.key === 'Escape') closePopup()
    },
  }, [
    h('div', {
      key: 'inner',
      className: 'iw-code-inner',
      style: { width: `max(100%, ${Math.max(columns, 24)}ch)` },
    }, rendered),
  ])

  // The popup is a sibling of the scrolling container, not a child: inside it,
  // it would both scroll with the source and position against that container.
  const popupView = popup === undefined
    ? null
    : popup.kind === 'chainmap'
      ? h(IdeChainMapPopup, {
        key: 'popup',
        popup,
        tr,
        onPick: pick,
        onClose: closePopup,
        onExpand: (side, path) => void expandChainNode(side, path),
      })
      : popup.kind === 'chain'
        ? h(IdeChainPopup, { key: 'popup', popup, tr, onPick: pick, onClose: closePopup })
        : h(IdeUsagePopup, { key: 'popup', popup, onPick: pick, onClose: closePopup, store, tr })
  const isMarkdown = tab.kind !== 'jar' && ideIsMarkdownPath(tab.path)
  const markdownBar = isMarkdown && tab.status === 'ready'
    ? h('div', { key: 'mdbar', className: 'iw-md-bar' }, [
      // 文件名不在这里重复：上面的面包屑已经写着同一个名字
      h('button', {
        key: 'preview',
        type: 'button',
        className: `iw-btn${mdSource ? '' : ' on'}`,
        onClick: () => setMdSource(false),
      }, tr('mdPreview')),
      h('button', {
        key: 'source',
        type: 'button',
        className: `iw-btn${mdSource ? ' on' : ''}`,
        onClick: () => setMdSource(true),
      }, tr('mdSource')),
    ])
    : null
  const markdownView = isMarkdown && tab.status === 'ready' && mdSource !== true
    ? h('div', { key: 'md', className: 'iw-md', ref: holdScroll, tabIndex: 0 }, h('div', {
      key: 'body',
      className: 'iw-md-body',
    }, h(IdeFloatMarkdown, { text: tab.text, tr, store })))
    : null
  const findBar = findOpen && markdownView === null && tab.status === 'ready'
    ? h(IdeFindBar, {
      key: 'find',
      tr,
      inputRef: findInputRef,
      query: findQuery,
      regex: findRegex,
      caseSensitive: findCase,
      whole: findWhole,
      invalid: scan.invalid,
      total: scan.total,
      index: findIndex,
      onChange: setFindQuery,
      onToggle: (name) => {
        if (name === 'regex') setFindRegex((value) => !value)
        if (name === 'case') setFindCase((value) => !value)
        if (name === 'whole') setFindWhole((value) => !value)
      },
      onNext: () => findStep(1),
      onPrev: () => findStep(-1),
      onClose: () => {
        setFindOpen(false)
        setFindQuery('')
      },
    })
    : null
  const body = findBar === null
    ? code
    : h('div', { key: 'codeview', className: 'iw-code-view' }, [code, findBar])
  return h(React.Fragment, null, [markdownBar, markdownView === null ? body : markdownView, popupView])
}

/**
 * 文件内查找条：查询框 + `.*` / `Aa` / `W` 开关 + 命中计数
 * + 上下跳转 + 关闭。回车下一个、Shift+回车上一个、Esc 关闭。
 */
function IdeFindBar(props) {
  const tr = props.tr
  const toggle = (name, on, label) => h('button', {
    key: name,
    type: 'button',
    className: `iw-find-tool${on ? ' on' : ''}`,
    title: label,
    'aria-pressed': on ? 'true' : 'false',
    onClick: () => props.onToggle(name),
  }, name === 'regex' ? '.*' : name === 'case' ? 'Aa' : 'W')
  const count = props.invalid
    ? tr('findInvalid')
    : props.total === 0
      ? tr('findNothing')
      : `${props.index + 1}/${props.total}`
  return h('div', {
    key: 'bar',
    className: `iw-find-bar${props.invalid ? ' invalid' : ''}`,
    role: 'search',
  }, [
    h('input', {
      key: 'input',
      ref: props.inputRef,
      className: 'iw-find-input',
      type: 'text',
      value: props.query,
      placeholder: tr('findPlaceholder'),
      spellCheck: false,
      autoFocus: true,
      onChange: (event) => props.onChange(event.target.value),
      onKeyDown: (event) => {
        if (event.key === 'Escape') {
          event.preventDefault()
          props.onClose()
          return
        }
        if (event.key === 'Enter') {
          event.preventDefault()
          if (event.shiftKey) props.onPrev()
          else props.onNext()
        }
      },
    }),
    toggle('regex', props.regex, tr('findRegex')),
    toggle('case', props.caseSensitive, tr('findCase')),
    toggle('whole', props.whole, tr('findWhole')),
    h('span', { key: 'count', className: 'iw-find-count' }, count),
    h('button', {
      key: 'prev',
      type: 'button',
      className: 'iw-find-tool',
      title: tr('findPrev'),
      'aria-label': tr('findPrev'),
      onClick: () => props.onPrev(),
    }, '↑'),
    h('button', {
      key: 'next',
      type: 'button',
      className: 'iw-find-tool',
      title: tr('findNext'),
      'aria-label': tr('findNext'),
      onClick: () => props.onNext(),
    }, '↓'),
    h('button', {
      key: 'close',
      type: 'button',
      className: 'iw-find-tool',
      title: tr('close'),
      'aria-label': tr('close'),
      onClick: () => props.onClose(),
    }, '×'),
  ])
}

/** The bottom status bar. */
function IdeStatusBar({ store, state, tab, tr }) {
  const lang = tab === undefined ? '' : ideLangOf(tab.name)
  const total = state.tabs.reduce((sum, entry) => sum + (entry.lines ?? 0), 0)
  return h('div', { className: 'iw-status' }, [
    h('span', {
      key: 'path',
      title: tab?.kind === 'jar' ? `${tab.dir}` : (tab?.path ?? ''),
    }, tab === undefined
      ? tr('title')
      : tab.kind === 'jar' ? `${tab.dir} › ${tab.name}` : `${tab.path}`),
    h('span', { key: 'grow', className: 'iw-grow' }),
    tab === undefined || tab.lines === 0
      ? null
      : h('span', { key: 'lines' }, `${tab.lines} ${tr('linesSuffix')}`),
    tab === undefined || lang === ''
      ? null
      : h('span', { key: 'lang' }, ideLangLabel(lang)),
    h('span', { key: 'enc' }, tr('utf8')),
    h('span', {
      key: 'window',
      title: tr('liveOn'),
      style: { display: 'inline-flex', alignItems: 'center', gap: '5px' },
    }, [h(IdeLiveDot, { key: 'dot', on: state.watching }), tr('live')]),
    h('span', { key: 'ro' }, tr('readOnly')),
    h(IdeThemeButton, { key: 'theme', store, themeId: ideIsThemeId(state.theme) ? state.theme : '', open: state.themeMenu === true, tr }),
    total === 0 ? null : h('span', { key: 'total', style: { opacity: 0.7 } }, `${state.tabs.length}`),
  ])
}
