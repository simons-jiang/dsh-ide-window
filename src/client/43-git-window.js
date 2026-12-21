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

/**
 * Git 窗口右键菜单的「更新」指向哪个分支。
 *
 * 右键哪一行分支，更新就落到那个分支上；右键空白处仍更新当前分支。
 * 当前分支走「更新项目」对话框（合并 / 变基可选）；其他本地分支走宿主
 * 的 update-branch（fetch 上游后快进或无工作区合并），无需先切过去。
 * 远端分支没有可直接更新的上游，需要给出禁用原因。
 *
 * @returns `{ branch, dialog, disabled, reason }`；reason 是禁用原因的字典键。
 */
function ideGitWindowUpdatePlan(git, contextMenu) {
  const name = typeof contextMenu?.branch === 'string' ? contextMenu.branch : ''
  if (name === '') {
    return {
      branch: '',
      dialog: true,
      disabled: git.detached === true || git.upstream === '',
      reason: git.upstream === '' ? 'gitNoUpstreamShort' : '',
    }
  }
  const branches = Array.isArray(git.branches) ? git.branches : []
  const row = branches.find((item) => item.name === name && item.kind === (contextMenu?.kind ?? 'local'))
  if (row === undefined) return { branch: name, dialog: false, disabled: true, reason: 'gitUnknownBranch' }
  if (row.current === true) {
    return {
      branch: row.name,
      dialog: true,
      disabled: git.detached === true || row.upstream === '',
      reason: row.upstream === '' ? 'gitNoUpstreamShort' : '',
    }
  }
  if (row.kind !== 'local') return { branch: row.name, dialog: false, disabled: true, reason: 'gitOnlyLocal' }
  if (row.upstream === '') return { branch: row.name, dialog: false, disabled: true, reason: 'gitNoUpstreamShort' }
  return { branch: row.name, dialog: false, disabled: false, reason: '' }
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
function IdeGitWindow({ store, state, tr, detached }) {
  // 脱离成浮窗时高度由外层容器给（可拖右下角缩放），停靠时才是固定的像素高度。
  const floating = detached === true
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
  const targetBranch = contextMenu?.branch ?? ''
  // 右键菜单认的是被右键的那一行分支，不是当前分支，也不是历史区的筛选分支。
  const targetRow = contextMenu === null || targetBranch === ''
    ? null
    : (git.branches ?? []).find((row) => row.name === targetBranch && row.kind === contextMenu.kind) ?? null
  const updatePlan = ideGitWindowUpdatePlan(git, contextMenu)

  /**
   * 签出分支：本地分支直接切；远程分支由宿主自动建一个跟踪它的本地分支。
   * 结果照例走通知（窗口头部那条），失败时把 git 原文一并带出来。
   */
  const checkoutBranch = async (name) => {
    if (name === '' || name === currentBranch) return
    const result = await ideGitRequest(root, 'switch', { name })
    if (result.ok !== true) {
      store.setGitNotice(ideGitErrorText(result, tr))
      return
    }
    store.setGitInfo(result.value.info)
    store.setGitWindowBranch(result.value.branch)
    store.afterGitWrite()
    store.setGitNotice(tr('gitSwitchSuccess', { branch: result.value.branch }))
  }

  /**
   * 更新被右键的非当前分支：宿主的 update-branch 会 fetch 上游，然后只移动
   * 该分支的引用（快进，或生成无工作区的合并提交）——不切换当前分支。
   */
  const updateOtherBranch = async (name) => {
    const result = await ideGitRequest(root, 'update-branch', { branch: name })
    if (result.ok !== true) {
      store.setGitNotice(ideGitErrorText(result, tr))
      return
    }
    store.setGitInfo(result.value.info)
    store.afterGitWrite()
    store.setGitNotice(ideGitBranchUpdateNotice(result.value, tr))
  }

  // The header no longer carries Git write actions; they live in the window's
  // context menu so the title, filter and close button keep the full width.
  const menuItems = [
    // 只在右键落在具体分支行上时出现；当前分支没什么可签出的。
    ...(targetRow !== null && targetRow.current !== true
      ? [{
        key: 'checkout',
        icon: IdeBranchIcon,
        label: tr('gitWindowCheckoutBranch', { branch: targetBranch }),
        disabled: git.repo !== true,
        run: () => void checkoutBranch(targetBranch),
      }]
      : []),
    {
      key: 'update',
      icon: IdePullIcon,
      // 指明了更新的是哪一个分支：右键哪一行，就是哪一行。
      label: updatePlan.branch === '' ? tr('gitWindowUpdate') : tr('gitWindowUpdateBranch', { branch: updatePlan.branch }),
      title: updatePlan.reason === ''
        ? ''
        : tr(updatePlan.reason, { name: updatePlan.branch, branch: updatePlan.branch }),
      disabled: git.repo !== true || updatePlan.disabled,
      run: () => {
        if (updatePlan.dialog) dialog('update')
        else void updateOtherBranch(updatePlan.branch)
      },
    },
    {
      key: 'commit',
      icon: IdeCommitIcon,
      label: tr('gitWindowCommit'),
      disabled: git.repo !== true || git.dirty === 0,
      run: () => dialog('commit'),
    },
    {
      key: 'rollback',
      icon: IdeRollbackIcon,
      label: tr('gitWindowRollback'),
      disabled: git.repo !== true || git.dirty === 0,
      run: () => dialog('rollback'),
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
    // 右键落在某个分支行上时记住它，菜单里才有「签出」这一项；
    // 落在空白处就是通用的那几项。
    const row = event.target?.closest?.('[data-branch]')
    setContextMenu({
      x: event.clientX,
      y: event.clientY,
      branch: row?.getAttribute('data-branch') ?? '',
      kind: row?.getAttribute('data-branch-kind') ?? '',
    })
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
    const controller = new AbortController()
    const stop = () => controller.abort()
    const move = (moveEvent) => store.setGitWindowHeight(startHeight - (moveEvent.clientY - startY))
    document.addEventListener('mousemove', move, { signal: controller.signal })
    document.addEventListener('mouseup', stop, { signal: controller.signal })
    globalThis.addEventListener('blur', stop, { signal: controller.signal })
  }

  /**
   * 拖动三栏之间的分隔条：分支树宽度、提交详情宽度。
   *
   * 中线不是等分的——中间那栏要放提交图与说明，所以两侧各拖到「中栏还剩
   * 320px」为止；再往外的上限交给 CSS 的 min(…, %) 兜底，窗口缩小时两栏
   * 自己收窄，不会把提交信息挤成一列字。
   */
  const beginSplit = (side) => (event) => {
    event.preventDefault()
    const startX = event.clientX
    const startLeft = Number(state.gitWindowLeftWidth) || 210
    const startRight = Number(state.gitWindowRightWidth) || 318
    const total = event.currentTarget.parentElement?.getBoundingClientRect().width ?? 0
    // 中间那栏至少留 320px；多算 4px 抵消两栏各自的 1px 分隔线与像素取整。
    const reserved = 324
    const controller = new AbortController()
    let nextWidth = side === 'left' ? startLeft : startRight
    const move = (moveEvent) => {
      const dx = moveEvent.clientX - startX
      if (side === 'left') {
        const max = Math.max(160, total - startRight - reserved)
        nextWidth = startLeft + dx > max ? max : startLeft + dx
        store.setGitWindowLeftWidth(nextWidth, false)
      } else {
        const max = Math.max(200, total - startLeft - reserved)
        const next = startRight - dx
        nextWidth = next > max ? max : next
        store.setGitWindowRightWidth(nextWidth, false)
      }
    }
    const stop = () => {
      if (controller.signal.aborted) return
      controller.abort()
      document.body.style.cursor = ''
      if (side === 'left') store.setGitWindowLeftWidth(nextWidth, true)
      else store.setGitWindowRightWidth(nextWidth, true)
    }
    document.body.style.cursor = 'col-resize'
    document.addEventListener('mousemove', move, { signal: controller.signal })
    document.addEventListener('mouseup', stop, { signal: controller.signal })
    globalThis.addEventListener('blur', stop, { signal: controller.signal })
  }

  /** 三栏之间的分隔条；左右各一条，样式相同。 */
  const splitter = (side) => h('div', {
    key: `split-${side}`,
    className: 'iw-gw-split',
    role: 'separator',
    'aria-orientation': 'vertical',
    title: tr(side === 'left' ? 'gitWindowSplitLeft' : 'gitWindowSplitRight'),
    onMouseDown: beginSplit(side),
  })

  const branchRow = (row) => h('div', {
    key: `${row.kind}:${row.name}`,
    className: `iw-gw-branch${row.name === branch ? ' active' : ''}${row.current === true ? ' current' : ''}`,
    title: row.name,
    // 右键菜单靠它认出「要签出 / 更新哪个分支」；kind 避免本地与远端同名串台。
    'data-branch': row.name,
    'data-branch-kind': row.kind,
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

  // 浮窗可能被拖到面板外，那时菜单得按视口定位，否则会被 `.iw-root` 的矩形夹回去。
  // 菜单宽度按最长那一项估：加了「签出 <分支名>」之后 190px 常常不够，
  // 估算偏小会让靠近右边缘的菜单被误判成放得下、结果被裁掉。
  const menuWidth = Math.min(340, Math.max(190,
    menuItems.reduce((max, item) => Math.max(max, String(item.label).length), 0) * 9 + 52))
  const menuPlacement = useMenuPlacement(contextMenu?.x ?? 0, contextMenu?.y ?? 0, menuWidth, floating)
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
    title: item.title === undefined || item.title === '' ? undefined : item.title,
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
    className: floating ? 'iw-gw iw-gw-detached' : 'iw-gw',
    style: floating ? undefined : { height: `${state.gitWindowHeight}px` },
    'aria-label': tr('gitWindowTitle'),
  }, [
    // 停靠和底栏都保留这条抓手：两种形态改的是同一个高度。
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
      // 操作结果就地显示在标题右边那块空白里：更新 / 提交 / 推送 / 合并成没成功、
      // 失败原因是什么。面板的状态栏 toast 在脱离态下根本不在页面上，用户点完
      // 按钮会以为没反应。没有消息时换回 spacer，把工具栏推到右边。
      state.liveNotice === '' || state.noticeSource !== 'git'
        ? h('div', { key: 'spacer', className: 'iw-gw-spacer' })
        : h('div', {
          key: 'flash',
          className: `iw-gw-flash ${state.noticeTone}`,
          role: 'status',
          title: state.liveNotice,
        }, state.liveNotice),
      h('input', {
        key: 'filter',
        className: 'iw-gw-filter',
        type: 'text',
        value: filter,
        placeholder: tr('gitWindowFilter'),
        spellCheck: false,
        onChange: (event) => setFilter(event.target.value),
      }),
      // 「是否脱离代码工作区」是设置页里的一项偏好，不在窗口上放开关：
      // 它是一个长期生效的模式，不该顺手点一下就改掉。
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
        ...ideShortcutTipAttributes(tr('gitWindowClose'), 'git-window', state, tr),
        'aria-label': tr('gitWindowClose'),
        onClick: () => store.setGitWindowOpen(false),
      }, h(IdeCloseIcon, { size: 11 })),
    ]),
    h('div', {
      key: 'body',
      className: 'iw-gw-body',
      style: {
        '--iw-gw-left': `${Number(state.gitWindowLeftWidth) || 210}px`,
        '--iw-gw-right': `${Number(state.gitWindowRightWidth) || 318}px`,
      },
    }, [
      h('div', {
        key: 'branches',
        className: 'iw-gw-branches',
        // 右键菜单只挂在分支树上：提交列表里右键是选文字 / 复制提交信息的场景，
        // 弹一屏 Git 操作会挡住内容（用户要求）。
        onContextMenu: openContextMenu,
      }, [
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
      splitter('left'),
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
      splitter('right'),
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
              store.setGitNotice(tr('gitWindowCopied'))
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
  // 固定到窗口底部时由 shell 层的 IdeGitWindowOverlay 渲染，这里不再占位置。
  if (state.gitWindowDetached === true) return null
  return h(IdeGitWindow, { store, state, tr })
}

/**
 * 脱离后的 Git 窗口：横在窗口最底部的条，挂在 shell.overlay 上。
 *
 * 它不是浮窗——位置始终是「贴着视口底边、左右拉满」，高度沿用停靠态那个
 * `gitWindowHeight`（拖上边缘照旧可调）。这样切到对话、数据窗口或任何别处，
 * 它都还在同一个位置，看起来就是 DSH 自己的一条底栏。
 *
 * 为什么必须挂 shell 层：代码工作区的面板会裁掉自己的子元素，而且面板本身
 * 只占中栏——「在其他页面也留在底部」只有挂在面板外才做得到。代价是内嵌与
 * 脱离是两个组件实例，切换时提交历史会重读一次、选中项清空。
 */
function IdeGitWindowOverlay({ store, t, translate }) {
  const tr = ideTranslateOf({ t, translate })
  const state = useSyncExternalStore(store.subscribe, store.getState, store.getState)
  const height = ideGitBarHeight(state)
  const visible = state.gitWindowDetached === true && state.gitWindowOpen === true && state.rootPath !== ''

  /**
   * 让整个应用让出这条底栏的高度。
   *
   * 底栏是 fixed 的覆盖层。只让插件自己的面板让位不够——DSH 的右侧栏、底部
   * 行仍然压在这条底下（用户实测：设置按钮被挡）。真正该让位的是外壳那一层：
   * `[data-shell-overlay]` 的父元素是一个撑满窗口的 grid（导航列 / 中栏 /
   * 右侧栏 / 底行），给它加 `padding-bottom`，整个应用就整体上移，底栏正好
   * 落在让出来的那条里，谁也不盖谁。
   *
   * 找不到外壳时（结构变了）退回「只让面板让位」，至少不会盖住面板自己的
   * 状态栏；用 `html` 上的属性区分两种模式，面板卸载重挂也不会丢。
   */
  useEffect(() => {
    const html = typeof document === 'undefined' ? null : document.documentElement
    if (html === null) return undefined
    const layer = visible ? document.querySelector('[data-shell-overlay]') : null
    const frame = layer === null ? null : layer.parentElement
    if (visible) {
      html.setAttribute('data-iw-gitbar', frame === null ? 'panel' : 'shell')
      html.style.setProperty('--iw-gitbar-height', `${height}px`)
    }
    const previous = frame === null ? '' : frame.style.paddingBottom
    if (frame !== null) frame.style.paddingBottom = `${height}px`
    return () => {
      html.removeAttribute('data-iw-gitbar')
      html.style.removeProperty('--iw-gitbar-height')
      if (frame !== null) frame.style.paddingBottom = previous
    }
  }, [visible, height])

  // 差异 / 历史 / 选择器弹层与 Git 的各个对话框**统一由这一层渲染**，面板那边
  // 不再画它们。原因不是「面板不在就没人画」，而是层级：shell.overlay 整层压在
  // 代码工作区面板之上，面板内的 fixed 弹层 z-index 再大也出不来——于是差异窗口
  // 的下半截被这条底栏盖住（用户实测）。放到 shell 层才和底栏同一个坐标系。
  const popupPending = state.treePopup !== null && state.treePopup !== undefined
  const dialogPending = state.gitDialog !== null && state.gitDialog !== undefined

  // 关掉窗口（⌥1）时一起收起；固定状态本身留着，下次打开还在这条底栏上。
  // 但弹层 / 对话框还开着时必须继续渲染，否则会跟着底栏一起消失。
  if (!visible && !popupPending && !dialogPending) return null

  return h('div', {
    key: 'gitshell',
    className: 'iw-gw-shell',
    // 底栏和它补的那份弹层共用这一套变量：外层带属性、两者都继承。
    'data-dsh-theme': ideIsThemeId(state.theme) ? state.theme : undefined,
  }, [
    visible ? h('div', {
      key: 'gitbar',
      className: 'iw-gw-bar',
      role: 'region',
      'aria-label': tr('gitWindowTitle'),
      style: { height: `${height}px` },
    }, h(IdeGitWindow, { key: 'window', store, state, tr, detached: true })) : null,
    popupPending ? h(IdeTreePopup, { key: 'popup', store, state, tr }) : null,
    dialogPending ? h(IdeGitDialog, { key: 'gitdialog', store, state, tr }) : null,
  ])
}
