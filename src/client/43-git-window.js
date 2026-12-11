/**
 * Git 窗口：代码工作区底部的提交历史 / 分支 / 提交详情。
 *
 * 这是原文 dsh-git-window 工具窗的轻量融合版：只读数据走 /dsh-ide/git 的
 * history / commit-detail；签出、更新、提交、推送、合并、解决冲突全部复用
 * 42-git 的同一组对话框，写权限也继续由宿主 GIT_READ_ACTIONS 与会话模式控制。
 */

/** 分支图的车道颜色，按提交哈希稳定分配。 */
const IDE_GIT_GRAPH_COLORS = [
  '#5b9cf6', '#5fb85f', '#d6a04a', '#c76b9a', '#57c3c9',
  '#a98bf0', '#e0725e', '#8fbc5a', '#c9a3e8', '#79b8d1',
]

/** 经典「每个车道等一个提交」的图分配算法。 */
function ideGitGraph(commits) {
  const waiting = []
  const colors = new Map()
  let colorCursor = 0
  const colorOf = (hash) => {
    if (hash === undefined) return undefined
    let color = colors.get(hash)
    if (color === undefined) {
      color = IDE_GIT_GRAPH_COLORS[colorCursor % IDE_GIT_GRAPH_COLORS.length]
      colorCursor += 1
      colors.set(hash, color)
    }
    return color
  }
  const rows = []
  let lanes = 1
  for (const commit of commits) {
    let lane = waiting.indexOf(commit.hash)
    if (lane < 0) {
      lane = waiting.indexOf(undefined)
      if (lane < 0) lane = waiting.length
    }
    const before = waiting.slice()
    const beforeColors = before.map((hash) => colorOf(hash))
    const color = colorOf(commit.hash)
    const parents = Array.isArray(commit.parents) ? commit.parents : []
    waiting[lane] = parents[0]
    for (let index = 1; index < parents.length; index += 1) {
      if (waiting.indexOf(parents[index]) >= 0) continue
      let slot = waiting.indexOf(undefined)
      if (slot < 0) slot = waiting.length
      waiting[slot] = parents[index]
    }
    const seen = new Map()
    for (let index = 0; index < waiting.length; index += 1) {
      const hash = waiting[index]
      if (hash === undefined) continue
      if (seen.has(hash)) waiting[index] = undefined
      else seen.set(hash, index)
    }
    while (waiting.length > 0 && waiting[waiting.length - 1] === undefined) waiting.pop()
    const after = waiting.slice()
    const afterColors = after.map((hash) => colorOf(hash))
    const parentLanes = []
    for (const parent of parents) {
      const slot = after.indexOf(parent)
      if (slot >= 0) parentLanes.push(slot)
    }
    lanes = Math.max(lanes, lane + 1, before.length, after.length)
    rows.push({ hash: commit.hash, lane, before, beforeColors, after, afterColors, parentLanes, color })
  }
  return { rows, lanes }
}

function IdeGitGraphCell({ row, lanes }) {
  const step = 13
  const pad = 7
  const height = 24
  const middle = 12
  const x = (lane) => pad + lane * step
  const width = Math.max(lanes * step + pad, 26)
  const children = []
  row.before.forEach((hash, lane) => {
    if (hash === undefined) return
    children.push(h('line', {
      key: `b${lane}`, x1: x(lane), y1: 0, x2: x(lane), y2: middle,
      stroke: row.beforeColors[lane] ?? row.color, strokeWidth: 2, strokeLinecap: 'round',
    }))
  })
  row.after.forEach((hash, lane) => {
    if (hash === undefined) return
    children.push(h('line', {
      key: `a${lane}`, x1: x(lane), y1: middle, x2: x(lane), y2: height,
      stroke: row.afterColors[lane] ?? row.color, strokeWidth: 2, strokeLinecap: 'round',
    }))
  })
  row.parentLanes.forEach((lane, index) => {
    if (lane === row.lane) return
    children.push(h('line', {
      key: `p${index}`, x1: x(row.lane), y1: middle, x2: x(lane), y2: height,
      stroke: row.color, strokeWidth: 2, strokeLinecap: 'round',
    }))
  })
  children.push(h('circle', {
    key: 'dot', cx: x(row.lane), cy: middle, r: 4, fill: row.color,
    stroke: 'var(--dsw-alias-bg-base, #1b1d21)', strokeWidth: 1.5,
  }))
  return h('svg', { className: 'iw-gw-graph', width, height, viewBox: `0 0 ${width} ${height}`, 'aria-hidden': true }, children)
}

function ideGitWindowDate(seconds) {
  const value = Number(seconds) || 0
  if (value === 0) return ''
  const date = new Date(value * 1000)
  const now = new Date()
  const pad = (number) => (number < 10 ? `0${number}` : String(number))
  const clock = `${pad(date.getHours())}:${pad(date.getMinutes())}`
  return date.toDateString() === now.toDateString()
    ? clock
    : `${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

function ideGitWindowFullDate(seconds) {
  const value = Number(seconds) || 0
  if (value === 0) return ''
  const date = new Date(value * 1000)
  const pad = (number) => (number < 10 ? `0${number}` : String(number))
  return `${date.getFullYear()}/${pad(date.getMonth() + 1)}/${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

function IdeGitFileStatus({ status }) {
  const color = status === 'A' || status === 'U' || status === '?'
    ? '#5fb85f'
    : status === 'D'
      ? '#e0725e'
      : status === 'R' || status === 'C'
        ? '#a98bf0'
        : '#5b9cf6'
  return h('span', { className: 'iw-gw-status', style: { color } }, status)
}

/** 底部 Git 窗口。 */
function IdeGitWindow({ store, state, tr }) {
  const root = state.rootPath
  const branch = typeof state.gitWindowBranch === 'string' ? state.gitWindowBranch : ''
  const rev = Number(state.gitWindowRev) || 0
  const [commits, setCommits] = useState([])
  const [hasMore, setHasMore] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [filter, setFilter] = useState('')
  const [selected, setSelected] = useState(null)
  const [detail, setDetail] = useState(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [collapsed, setCollapsed] = useState({ local: false, remote: true })
  const [contextMenu, setContextMenu] = useState(null)

  useEffect(() => {
    if (root === '') return undefined
    let cancelled = false
    setLoading(true)
    setError('')
    setSelected(null)
    setDetail(null)
    void ideGitRequest(root, 'history', { ref: branch, limit: 120, skip: 0 }).then((result) => {
      if (cancelled) return
      setLoading(false)
      if (result.ok !== true) {
        setCommits([])
        setHasMore(false)
        setError(ideGitErrorText(result, tr))
        return
      }
      setCommits(Array.isArray(result.value?.commits) ? result.value.commits : [])
      setHasMore(result.value?.hasMore === true)
    })
    return () => { cancelled = true }
  }, [root, branch, rev, tr])

  useEffect(() => {
    if (contextMenu === null) return undefined
    const onPointer = (event) => {
      // A press outside the menu dismisses it; the menu's own press is ignored.
      if (event.target?.closest?.('.iw-gw-menu') !== null) return
      setContextMenu(null)
    }
    const onKey = (event) => {
      if (event.key === 'Escape') setContextMenu(null)
    }
    document.addEventListener('pointerdown', onPointer)
    document.addEventListener('keydown', onKey, true)
    return () => {
      document.removeEventListener('pointerdown', onPointer)
      document.removeEventListener('keydown', onKey, true)
    }
  }, [contextMenu])

  useEffect(() => {
    if (selected === null || selected.kind !== 'commit' || root === '') {
      setDetail(null)
      return undefined
    }
    let cancelled = false
    setDetailLoading(true)
    void ideGitRequest(root, 'commit-detail', { hash: selected.hash }).then((result) => {
      if (cancelled) return
      setDetailLoading(false)
      setDetail(result.ok === true ? result.value : null)
      if (result.ok !== true) setError(ideGitErrorText(result, tr))
    })
    return () => { cancelled = true }
  }, [selected, root, rev, tr])

  const graph = useMemo(() => ideGitGraph(commits), [commits])
  const git = state.git ?? ideEmptyGit()
  const currentBranch = git.branch ?? ''
  const worktree = selected?.kind === 'worktree'
  const localBranches = (git.branches ?? []).filter((row) => row.kind === 'local')
  const remoteBranches = (git.branches ?? []).filter((row) => row.kind === 'remote' && !row.name.endsWith('/HEAD'))
  const needle = filter.trim().toLowerCase()
  const visible = needle === ''
    ? commits
    : commits.filter((commit) => (
      String(commit.subject ?? '').toLowerCase().includes(needle)
      || String(commit.author ?? '').toLowerCase().includes(needle)
      || String(commit.hash ?? '').toLowerCase().includes(needle)
    ))
  const files = worktree
    ? (git.files ?? []).map((file) => ({ path: file.path, status: file.status?.[0] ?? 'M' }))
    : (detail?.files ?? [])
  const dialog = (kind) => { if (git.repo === true) store.setGitDialog({ kind }) }

  // The header no longer carries Git write actions; they live in the window's
  // context menu so the title, filter and close button keep the full width.
  const menuItems = [
    {
      key: 'update',
      icon: IdePullIcon,
      label: tr('gitWindowUpdate'),
      disabled: git.repo !== true || git.upstream === '' || git.detached === true,
      run: () => dialog('update'),
    },
    {
      key: 'commit',
      icon: IdeCommitIcon,
      label: tr('gitWindowCommit'),
      disabled: git.repo !== true || git.dirty === 0,
      run: () => dialog('commit'),
    },
    {
      key: 'push',
      icon: IdePushIcon,
      label: tr('gitWindowPush'),
      disabled: git.repo !== true || git.detached === true || (git.upstream !== '' && git.ahead === 0),
      run: () => dialog('push'),
    },
    {
      key: 'merge',
      icon: IdeMergeIcon,
      label: tr('gitWindowMerge'),
      disabled: git.repo !== true || git.detached === true,
      run: () => dialog('merge'),
    },
  ]
  if (git.conflictCount > 0) {
    menuItems.push({
      key: 'conflicts',
      icon: IdeNoticeIcon,
      label: tr('gitConflictFiles', { count: git.conflictCount }),
      disabled: false,
      danger: true,
      run: () => dialog('conflicts'),
    })
  } else if (git.merging === true || git.rebasing === true) {
    menuItems.push({
      key: 'finish',
      icon: IdeCheckIcon,
      label: tr('gitFinishMerge'),
      disabled: false,
      run: () => dialog('conflicts'),
    })
  }

  const openContextMenu = (event) => {
    // Let the filter input keep the browser's text menu.
    if (event.target?.closest?.('input, textarea') !== null) return
    event.preventDefault()
    event.stopPropagation()
    setContextMenu({ x: event.clientX, y: event.clientY })
  }

  const loadMore = async () => {
    if (loading) return
    setLoading(true)
    const result = await ideGitRequest(root, 'history', { ref: branch, limit: 120, skip: commits.length })
    setLoading(false)
    if (result.ok !== true) {
      setError(ideGitErrorText(result, tr))
      return
    }
    const next = Array.isArray(result.value?.commits) ? result.value.commits : []
    setCommits((existing) => [...existing, ...next])
    setHasMore(result.value?.hasMore === true)
  }

  const beginResize = (event) => {
    event.preventDefault()
    const startY = event.clientY
    const startHeight = state.gitWindowHeight
    const move = (moveEvent) => store.setGitWindowHeight(startHeight - (moveEvent.clientY - startY))
    const up = () => {
      document.removeEventListener('mousemove', move)
      document.removeEventListener('mouseup', up)
    }
    document.addEventListener('mousemove', move)
    document.addEventListener('mouseup', up)
  }

  const branchRow = (row) => h('div', {
    key: `${row.kind}:${row.name}`,
    className: `iw-gw-branch${row.name === branch ? ' active' : ''}${row.current === true ? ' current' : ''}`,
    title: row.name,
    onClick: () => store.setGitWindowBranch(row.name === branch ? '' : row.name),
  }, [
    h('span', { key: 'tick', className: 'iw-gw-tick' }, row.current === true ? h(IdeCheckIcon, { size: 10 }) : null),
    h('span', { key: 'name', className: 'iw-gw-branch-name' }, row.name),
    row.ahead > 0 ? h('span', { key: 'ahead', className: 'iw-gw-sync up' }, `↑${row.ahead}`) : null,
    row.behind > 0 ? h('span', { key: 'behind', className: 'iw-gw-sync down' }, `↓${row.behind}`) : null,
  ])

  const fileRow = (file) => h('div', {
    key: `${file.oldPath ?? ''}:${file.path}`,
    className: 'iw-gw-file',
    title: file.oldPath === undefined ? file.path : `${file.oldPath} → ${file.path}`,
    onClick: () => {
      const base = worktree ? 'HEAD' : (detail?.parents?.length > 0 ? `${detail.hash}^1` : `${detail?.hash ?? ''}^`)
      ideShowPatch(store, tr, root, file.path, base, worktree ? '' : (detail?.hash ?? ''))
    },
  }, [
    h(IdeGitFileStatus, { key: 's', status: file.status }),
    h('span', { key: 'p', className: 'iw-gw-file-name' }, file.path.slice(file.path.lastIndexOf('/') + 1)),
    typeof file.additions === 'number' && file.additions > 0 ? h('span', { key: 'a', className: 'iw-gw-add' }, `+${file.additions}`) : null,
    typeof file.deletions === 'number' && file.deletions > 0 ? h('span', { key: 'd', className: 'iw-gw-del' }, `-${file.deletions}`) : null,
  ])

  const menuPlacement = useMenuPlacement(contextMenu?.x ?? 0, contextMenu?.y ?? 0, 190)
  const menu = contextMenu === null ? null : h('div', {
    key: 'menu',
    ref: menuPlacement.ref,
    className: 'iw-menu iw-gw-menu',
    role: 'menu',
    'aria-label': tr('gitWindowActions'),
    style: menuPlacement.style,
    onPointerDown: (event) => event.stopPropagation(),
    onContextMenu: (event) => {
      event.preventDefault()
      event.stopPropagation()
    },
  }, menuItems.map((item) => h('button', {
    key: item.key,
    type: 'button',
    role: 'menuitem',
    className: `iw-menu-item${item.danger === true ? ' danger' : ''}`,
    disabled: item.disabled,
    onClick: () => {
      setContextMenu(null)
      item.run()
    },
  }, [
    h('span', { key: 'ic', className: 'iw-menu-icon' }, h(item.icon, { size: 13 })),
    h('span', { key: 'lb', className: 'iw-menu-label' }, item.label),
  ])))

  const windowNode = h('div', {
    key: 'window',
    className: 'iw-gw',
    style: { height: `${state.gitWindowHeight}px` },
    'aria-label': tr('gitWindowTitle'),
    onContextMenu: openContextMenu,
  }, [
    h('div', { key: 'resize', className: 'iw-gw-resizer', onMouseDown: beginResize, title: tr('gitWindowResize') }),
    h('div', { key: 'head', className: 'iw-gw-head' }, [
      h('span', { key: 'title', className: 'iw-gw-title' }, [
        h(IdeBranchIcon, { key: 'icon', size: 13 }),
        h('span', { key: 'text' }, tr('gitWindowTitle')),
        currentBranch === '' ? null : h('span', { key: 'branch', className: 'iw-gw-current' }, currentBranch),
        branch !== '' && branch !== currentBranch
          ? h('button', {
            key: 'filterchip',
            type: 'button',
            className: 'iw-gw-filterchip',
            title: tr('gitWindowClearFilter'),
            onClick: () => store.setGitWindowBranch(''),
          }, `${branch} ×`)
          : null,
      ]),
      h('div', { key: 'spacer', className: 'iw-gw-spacer' }),
      h('input', {
        key: 'filter',
        className: 'iw-gw-filter',
        type: 'text',
        value: filter,
        placeholder: tr('gitWindowFilter'),
        spellCheck: false,
        onChange: (event) => setFilter(event.target.value),
      }),
      h('button', {
        key: 'refresh',
        type: 'button',
        className: 'iw-gw-icon',
        title: tr('gitRefresh'),
        'aria-label': tr('gitRefresh'),
        onClick: () => store.afterGitWrite(),
      }, h(IdeRefreshIcon, { size: 13 })),
      h('button', {
        key: 'close',
        type: 'button',
        className: 'iw-gw-icon',
        title: tr('gitWindowClose'),
        'aria-label': tr('gitWindowClose'),
        onClick: () => store.setGitWindowOpen(false),
      }, h(IdeCloseIcon, { size: 11 })),
    ]),
    h('div', { key: 'body', className: 'iw-gw-body' }, [
      h('div', { key: 'branches', className: 'iw-gw-branches' }, [
        h('div', { key: 'head', className: 'iw-gw-branches-head' }, tr('gitWindowBranches')),
        h('div', { key: 'scroll', className: 'iw-gw-branch-scroll' }, [
          h('div', {
            key: 'all',
            className: `iw-gw-branch${branch === '' ? ' active' : ''}`,
            onClick: () => store.setGitWindowBranch(''),
          }, [h('span', { key: 'name', className: 'iw-gw-branch-name' }, tr('gitWindowAll'))]),
          h('div', {
            key: 'local',
            className: 'iw-gw-group',
            onClick: () => setCollapsed({ ...collapsed, local: !collapsed.local }),
          }, `${collapsed.local ? '▸' : '▾'} ${tr('gitLocal')} (${localBranches.length})`),
          collapsed.local ? null : localBranches.map(branchRow),
          h('div', {
            key: 'remote',
            className: 'iw-gw-group',
            onClick: () => setCollapsed({ ...collapsed, remote: !collapsed.remote }),
          }, `${collapsed.remote ? '▸' : '▾'} ${tr('gitRemote')} (${remoteBranches.length})`),
          collapsed.remote ? null : remoteBranches.map(branchRow),
        ]),
      ]),
      h('div', { key: 'log', className: 'iw-gw-log' }, [
        h('div', {
          key: 'head',
          className: 'iw-gw-log-head',
          style: { '--iw-gw-graph': `${Math.max(26, graph.lanes * 13 + 14)}px` },
        }, [
          h('span', { key: 'g' }, ''),
          h('span', { key: 's' }, tr('gitWindowSubject')),
          h('span', { key: 'a' }, tr('gitWindowAuthor')),
          h('span', { key: 'd' }, tr('gitWindowDate')),
        ]),
        h('div', { key: 'scroll', className: 'iw-gw-log-scroll' }, [
          git.dirty > 0 ? h('div', {
            key: 'worktree',
            className: `iw-gw-row${worktree ? ' active' : ''}`,
            style: { '--iw-gw-graph': '26px' },
            onClick: () => setSelected({ kind: 'worktree' }),
          }, [
            h('span', { key: 'g', className: 'iw-gw-dot' }),
            h('span', { key: 's', className: 'iw-gw-subject' }, `${tr('gitWindowLocalChanges')} (${git.dirty})`),
            h('span', { key: 'a' }, ''),
            h('span', { key: 'd' }, ''),
          ]) : null,
          visible.length === 0 && loading === false
            ? h('div', { key: 'empty', className: 'iw-gw-empty' }, error || tr('gitWindowNoCommits'))
            : null,
          visible.map((commit) => h('div', {
            key: commit.hash,
            className: `iw-gw-row${selected?.kind === 'commit' && selected.hash === commit.hash ? ' active' : ''}`,
            style: { '--iw-gw-graph': `${Math.max(26, graph.lanes * 13 + 14)}px` },
            title: `${commit.hash}\n${commit.author}`,
            onClick: () => setSelected({ kind: 'commit', hash: commit.hash }),
          }, [
            h('span', { key: 'g', className: 'iw-gw-graphcell' }, h(IdeGitGraphCell, {
              row: graph.rows[commits.indexOf(commit)] ?? { lane: 0, before: [], beforeColors: [], after: [], afterColors: [], parentLanes: [], color: '#5b9cf6' },
              lanes: graph.lanes,
            })),
            h('span', { key: 's', className: 'iw-gw-subject' }, [
              ...(commit.refs ?? []).slice(0, 3).map((ref) => h('span', {
                key: ref,
                className: `iw-gw-ref${ref.includes('/') ? ' remote' : ''}${ref.startsWith('HEAD') ? ' head' : ''}`,
              }, ref.replace(/^HEAD -> /, ''))),
              h('span', { key: 't' }, commit.subject),
            ]),
            h('span', { key: 'a', className: 'iw-gw-author' }, commit.author),
            h('span', { key: 'd', className: 'iw-gw-date' }, ideGitWindowDate(commit.authorTime)),
          ])),
          loading ? h('div', { key: 'loading', className: 'iw-gw-empty' }, tr('gitWindowLoading')) : null,
          hasMore && loading === false ? h('button', {
            key: 'more', type: 'button', className: 'iw-gw-more', onClick: () => void loadMore(),
          }, tr('gitWindowLoadMore')) : null,
        ]),
      ]),
      h('div', { key: 'detail', className: 'iw-gw-detail' }, [
        h('div', { key: 'head', className: 'iw-gw-detail-head' }, worktree
          ? tr('gitWindowLocalChanges')
          : (detail?.subject ?? tr('gitWindowSelectCommit'))),
        worktree || detail === null ? null : h('div', { key: 'meta', className: 'iw-gw-detail-meta' }, [
          h('span', {
            key: 'hash',
            className: 'iw-gw-hash',
            title: tr('gitWindowCopyHash'),
            onClick: () => {
              void globalThis.navigator?.clipboard?.writeText(detail.hash).catch(() => undefined)
              store.setNotice(tr('gitWindowCopied'))
            },
          }, String(detail.hash).slice(0, 7)),
          h('span', { key: 'author' }, detail.author),
          h('span', { key: 'time' }, ideGitWindowFullDate(detail.authorTime)),
        ]),
        worktree || detail?.body === undefined || detail.body === '' ? null : h('div', { key: 'body', className: 'iw-gw-message' }, detail.body),
        h('div', { key: 'files-head', className: 'iw-gw-files-head' }, tr('gitWindowFiles', { count: files.length })),
        h('div', { key: 'files', className: 'iw-gw-files' }, [
          detailLoading ? h('div', { key: 'loading', className: 'iw-gw-empty' }, tr('gitWindowLoading')) : null,
          files.length === 0 && detailLoading === false ? h('div', { key: 'none', className: 'iw-gw-empty' }, tr('gitWindowNoFiles')) : null,
          ...files.map(fileRow),
        ]),
      ]),
    ]),
  ])
  return h(React.Fragment, null, [windowNode, menu])
}

/** 工具栏和快捷键共用的 Git 窗口开关。 */
function IdeGitWindowSlot({ store, state, tr }) {
  if (state.gitWindowOpen !== true || state.rootPath === '') return null
  return h(IdeGitWindow, { store, state, tr })
}
