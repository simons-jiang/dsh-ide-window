/**
 * 工具栏的 Git 分支按钮。
 *
 * 参照 IDEA 的 Git 部件：工作区旁边显示当前分支，点开后是「搜索分支和操作」、
 * 更新 / 提交 / 推送 / 新建 / 合并，以及最近、本地、远程三组分支。所有写操作
 * 走宿主 `/dsh-ide/git`，参数校验和只读会话的拒绝都在宿主；这里只负责界面、
 * 进度与错误文案。
 */

/** 弹层宽度；与 `.iw-git-pop` 的宽度一致，定位时要提前知道。 */
const IDE_GIT_POPUP_WIDTH = 460

/** Git 状态为空时的形状，保证界面永远拿得到字段。 */
function ideEmptyGit() {
  return {
    loaded: false,
    repo: false,
    root: '',
    branch: '',
    detached: false,
    upstream: '',
    ahead: 0,
    behind: 0,
    dirty: 0,
    total: 0,
    files: [],
    conflicts: [],
    conflictCount: 0,
    branches: [],
    lastCommit: null,
    merging: false,
    rebasing: false,
    incoming: [],
    outgoing: [],
    error: '',
  }
}

/** `/dsh-ide/git` 的地址。 */
function ideGitUrl() {
  const base = typeof document !== 'undefined' && typeof document.baseURI === 'string'
    ? document.baseURI
    : 'http://dsh.internal/'
  return new URL('dsh-ide/git', base).href
}

/**
 * 发一个 Git 请求。
 *
 * @returns `{ ok: true, value }` 或 `{ ok: false, code, message, details }`；
 *   网络与路由错误都归一成同一种失败形状，界面只写一套错误渲染。
 */
async function ideGitRequest(root, action, extra = {}) {
  if (root === '') return { ok: false, code: 'no-workspace', message: '' }
  let response
  try {
    response = await fetch(ideGitUrl(), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(ideSessionBody({ workspaceRoot: root, action, ...extra })),
    })
  } catch (error) {
    void error
    ideLogRecord('warn', 'route', `git ${action} → network`, '')
    return { ok: false, code: 'network', message: '' }
  }
  const parsed = await response.json().catch(() => null)
  if (parsed === null) {
    ideLogRecord('warn', 'route', `git ${action} → http-${response.status}`, '')
    return { ok: false, code: `http-${response.status}`, message: '' }
  }
  if (parsed.ok !== true) {
    const code = typeof parsed.error?.code === 'string' ? parsed.error.code : 'git-failed'
    const message = typeof parsed.error?.message === 'string' ? parsed.error.message : ''
    ideLogRecord('warn', 'route', `git ${action} → ${code}`, message)
    return { ok: false, code, message, details: parsed.error?.details, command: parsed.error?.command ?? '' }
  }
  return { ok: true, value: parsed.value }
}

/** 宿主错误码 → 字典键。 */
const IDE_GIT_ERROR_KEYS = {
  'no-workspace': 'gitNoWorkspace',
  network: 'gitNetworkError',
  'git-no-upstream': 'gitNoUpstream',
  'git-no-remote': 'gitNoRemote',
  'git-empty-message': 'gitCommitEmptyMessage',
  'git-no-paths': 'gitCommitNone',
  'git-rollback-stale': 'gitRollbackStale',
  'git-invalid-branch-name': 'gitInvalidBranch',
  'git-branch-exists': 'gitBranchExists',
  'git-unknown-branch': 'gitUnknownBranch',
  'git-same-branch': 'gitSameBranch',
  'git-detached-head': 'gitDetachedHint',
  'not-a-repository': 'gitNoRepo',
  'read-only-session': 'gitReadOnly',
  'git-conflicts-unresolved': 'gitConflictStillUnresolved',
  'git-unresolved': 'gitConflictRemainingLeft',
  'git-conflict-markers': 'gitConflictMarkersLeft',
  'git-file-too-large': 'gitConflictTooLarge',
  'git-nothing-to-finish': 'gitNoMergeInProgress',
  'git-no-merge': 'gitNoMergeInProgress',
  'git-current-branch-update': 'gitCurrentBranchUpdate',
  'git-branch-diverged': 'gitBranchDiverged',
  'git-branch-update-conflicts': 'gitBranchUpdateConflicts',
  'git-branch-checked-out': 'gitBranchCheckedOut',
  'git-update-in-progress': 'gitUpdateInProgress',
}

/** 失败步骤 → 字典键（`git-failed` 的 details.step）。 */
const IDE_GIT_STEP_KEYS = {
  add: 'gitStepAdd',
  commit: 'gitStepCommit',
  rollback: 'gitStepRollback',
  push: 'gitStepPush',
  fetch: 'gitStepFetch',
  pull: 'gitStepPull',
  merge: 'gitStepMerge',
  switch: 'gitStepSwitch',
  'create-branch': 'gitStepCreateBranch',
  'abort-merge': 'gitStepAbortMerge',
  'update-branch': 'gitStepUpdateBranch',
}

/** 把一次 Git 失败翻成当前语言；认不出来的码沿用宿主英文说明。 */
function ideGitErrorText(error, tr) {
  const code = typeof error?.code === 'string' ? error.code : ''
  const details = error?.details ?? {}
  if (code === 'git-failed') {
    if (details.step === 'merge' && details.merging === true) return tr('gitMergeConflict')
    const key = IDE_GIT_STEP_KEYS[details.step]
    return key === undefined ? tr('gitOpFailed') : tr('gitOpFailedStep', { step: tr(key) })
  }
  const key = IDE_GIT_ERROR_KEYS[code]
  if (key !== undefined) {
    return tr(key, {
      branch: details.branch ?? '',
      name: details.name ?? '',
      upstream: details.upstream ?? '',
      remote: details.remote ?? '',
      remaining: details.remaining ?? 0,
      count: details.count ?? 0,
      ahead: details.ahead ?? 0,
      behind: details.behind ?? 0,
    })
  }
  return typeof error?.message === 'string' && error.message !== '' ? error.message : tr('gitOpFailed')
}

/** 「更新其他分支」成功后的结果文案：分支名、更新到的提交与拉取数量。 */
function ideGitBranchUpdateNotice(value, tr) {
  if (value?.updated !== true) return tr('gitBranchUpToDate', { branch: value?.branch ?? '' })
  return tr('gitBranchUpdated', {
    branch: value.branch,
    to: value.to,
    count: Number(value.behind) || 0,
  })
}

/** 失败提示：一句当前语言的说明，加上 git 自己输出的原文。 */
function IdeGitError({ error, tr }) {
  if (error === null || error === undefined) return null
  const output = typeof error.details?.output === 'string' ? error.details.output : ''
  return h('div', { className: 'iw-git-error' }, [
    h('div', { key: 'm', className: 'iw-git-errortext' }, ideGitErrorText(error, tr)),
    output === '' ? null : h('pre', { key: 'o', className: 'iw-git-output' }, output),
  ])
}

/** 提交列表：待推送 / 传入的提交共用。 */
function IdeGitCommitList({ rows, tr, emptyKey }) {
  return h('div', { className: 'iw-git-log' }, rows.length === 0
    ? h('div', { key: 'empty', className: 'iw-git-log-empty' }, tr(emptyKey))
    : rows.map((row, index) => h('div', { key: `${row.sha}:${index}`, className: 'iw-git-log-row' }, [
      h('span', { key: 'sha', className: 'iw-git-log-sha' }, row.sha),
      h('span', { key: 's', className: 'iw-git-log-subject' }, row.subject),
      h('span', { key: 'm', className: 'iw-git-log-meta' }, `${row.author} · ${row.date}`),
    ])))
}

/** 分支徽标：工作区旁边的一颗小按钮。 */
function IdeGitChip({ store, state, tr }) {
  const git = state.git ?? ideEmptyGit()
  const [anchor, setAnchor] = useState(null)
  const buttonRef = useRef(null)

  // 弹层是瞬态的：点外面、按 Esc 都关；弹层自己在 `.iw-git` 里面，所以点
  // 搜索框和按钮不会被这条监听误伤。
  useEffect(() => {
    if (anchor === null) return undefined
    const onDown = (event) => {
      const element = event.target
      if (element instanceof Element && element.closest('.iw-git') !== null) return
      setAnchor(null)
    }
    const onKey = (event) => {
      if (event.key !== 'Escape') return
      setAnchor(null)
    }
    globalThis.addEventListener('pointerdown', onDown, true)
    globalThis.addEventListener('keydown', onKey, true)
    return () => {
      globalThis.removeEventListener('pointerdown', onDown, true)
      globalThis.removeEventListener('keydown', onKey, true)
    }
  }, [anchor])

  // 不是仓库时没有可操作的东西，别在工具栏放一个永远点不动的按钮。
  if (git.loaded !== true || git.repo !== true) return null
  const branch = git.detached === true ? tr('gitDetached') : (git.branch === '' ? tr('gitDetached') : git.branch)
  const title = tr('gitBranchTitle', { branch })
  const toggle = () => {
    if (anchor !== null) {
      setAnchor(null)
      return
    }
    const rect = buttonRef.current?.getBoundingClientRect()
    if (rect === undefined) return
    setAnchor({ x: Math.round(rect.left), y: Math.round(rect.bottom + 6) })
    void store.refreshGit?.({ force: true })
  }

  return h('div', { className: 'iw-git' }, [
    h('button', {
      key: 'btn',
      ref: buttonRef,
      type: 'button',
      className: `iw-git-btn${anchor !== null ? ' open' : ''}`,
      title,
      'aria-label': title,
      'aria-haspopup': 'menu',
      'aria-expanded': anchor !== null,
      onClick: toggle,
    }, [
      h(IdeBranchIcon, { key: 'ic', size: 14 }),
      h('span', { key: 'b', className: 'iw-git-branch' }, branch),
      git.ahead > 0
        ? h('span', { key: 'a', className: 'iw-git-sync up', title: tr('gitAhead', { count: git.ahead }) }, `\u2191${git.ahead}`)
        : null,
      git.behind > 0
        ? h('span', { key: 'd', className: 'iw-git-sync down', title: tr('gitBehind', { count: git.behind }) }, `\u2193${git.behind}`)
        : null,
      git.dirty > 0
        ? h('span', { key: 'm', className: 'iw-git-dirty', title: tr('gitDirty', { count: git.dirty }) })
        : null,
      h('span', { key: 'caret', className: 'iw-git-caret', 'aria-hidden': 'true' }),
    ]),
    anchor === null
      ? null
      : h(IdeGitPopup, { key: 'pop', store, git, tr, anchor, onClose: () => setAnchor(null) }),
  ])
}

/** 分支弹层：搜索 + 操作 + 最近 / 本地 / 远程分支。 */
function IdeGitPopup({ store, git, tr, anchor, onClose }) {
  const [query, setQuery] = useState('')
  const [cursor, setCursor] = useState(0)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState(null)
  const [branchMenu, setBranchMenu] = useState(null)
  const inputRef = useRef(null)
  const placement = useMenuPlacement(anchor.x, anchor.y, IDE_GIT_POPUP_WIDTH)

  // 分支操作菜单挂在主弹层右侧，避免盖住分支名；右侧放不下才翻到左侧。
  const menuAnchor = (element) => {
    const popup = placement.ref.current?.getBoundingClientRect()
    const rect = element.getBoundingClientRect()
    const width = 340
    const gap = 0
    const root = typeof document === 'undefined' ? null : document.querySelector('.iw-root')
    const boundary = root === null ? (globalThis.innerWidth || 1280) : root.getBoundingClientRect().right
    let x = (popup?.right ?? rect.right) + gap
    if (x + width > boundary - gap) x = (popup?.left ?? rect.left) - width - gap
    return { x: Math.max(8, Math.round(x)), y: Math.max(8, Math.round(rect.top)) }
  }

  // 弹层定位前祖先还是 visibility:hidden，立刻 focus 会被浏览器忽略；等定位
  // 落地后再补一次，用户打开就能直接输入（IDEA 的行为）。
  useEffect(() => {
    const focus = () => inputRef.current?.focus()
    const first = setTimeout(focus, 0)
    const retry = setTimeout(focus, 60)
    return () => {
      clearTimeout(first)
      clearTimeout(retry)
    }
  }, [])

  const root = store.getState().rootPath
  const detached = git.detached === true
  const upstream = typeof git.upstream === 'string' ? git.upstream : ''
  const hasUpstream = upstream !== ''
  const needle = query.trim().toLowerCase()
  const hit = (text) => needle === '' || String(text ?? '').toLowerCase().includes(needle)

  const actions = [
    {
      id: 'update',
      labelKey: 'gitUpdate',
      icon: IdePullIcon,
      detail: hasUpstream && git.behind === 0 ? tr('gitUpToDate') : (hasUpstream ? '' : tr('gitNoUpstreamShort')),
      sync: hasUpstream && git.behind > 0 ? { kind: 'down', count: git.behind } : null,
      disabled: detached || !hasUpstream,
    },
    {
      id: 'commit',
      labelKey: 'gitCommit',
      icon: IdeCommitIcon,
      // 有改动时只留一枚数量胶囊（和更新 / 推送那两行的 ↑N ↓N 一致，一眼就能
      // 看出「这里有事要做」）；没改动才用文字说明。
      detail: git.dirty > 0 ? '' : tr('gitNoChanges'),
      badge: git.dirty > 0 ? { kind: 'changes', count: git.dirty } : null,
      disabled: git.dirty === 0,
    },
    {
      id: 'push',
      labelKey: 'gitPush',
      icon: IdePushIcon,
      detail: !hasUpstream
        ? tr('gitPublishHintShort')
        : (git.ahead === 0 ? tr('gitUpToDate') : ''),
      sync: hasUpstream && git.ahead > 0 ? { kind: 'up', count: git.ahead } : null,
      disabled: detached || (hasUpstream && git.ahead === 0),
    },
    { id: 'create', labelKey: 'gitNewBranch', icon: IdePlusIcon, detail: '', disabled: false },
    { id: 'merge', labelKey: 'gitMerge', icon: IdeMergeIcon, detail: '', disabled: detached },
  ]
  if (git.conflictCount > 0) {
    actions.push({
      id: 'conflicts',
      labelKey: 'gitResolveConflicts',
      icon: IdeMergeIcon,
      detail: tr('gitConflictFiles', { count: git.conflictCount }),
      disabled: false,
      danger: true,
    })
  } else if (git.merging === true || git.rebasing === true) {
    actions.push({ id: 'finish', labelKey: 'gitFinishMerge', icon: IdeCheckIcon, detail: '', disabled: false })
  }
  if (git.merging === true || git.rebasing === true) {
    actions.push({ id: 'abort', labelKey: 'gitAbortMerge', icon: IdeStopMarkIcon, detail: '', disabled: false, danger: true })
  }

  const visibleActions = actions.filter((action) => hit(tr(action.labelKey)))
  const localRows = (git.branches ?? []).filter((row) => row.kind === 'local'
    && (hit(row.name) || hit(row.upstream)))
  const remoteRows = (git.branches ?? []).filter((row) => row.kind === 'remote' && hit(row.name))

  const flat = []
  const actionEntries = visibleActions.map((action) => {
    const index = action.disabled === true ? -1 : flat.length
    if (index >= 0) flat.push({ kind: 'action', action })
    return { action, index }
  })
  const groupOf = (rows, groupKey) => rows.map((row) => {
    const index = flat.length
    flat.push({ kind: 'branch', row })
    return { row, index, group: groupKey }
  })
  const localEntries = groupOf(localRows, 'local')
  const remoteEntries = groupOf(remoteRows, 'remote')
  const activeIndex = Math.min(cursor, Math.max(0, flat.length - 1))

  useEffect(() => {
    setCursor((value) => (value >= flat.length ? Math.max(0, flat.length - 1) : value))
  }, [flat.length])

  const runAction = (id) => {
    if (busy !== '') return
    if (id === 'abort') {
      void abortMerge()
      return
    }
    if (id === 'conflicts' || id === 'finish') {
      onClose()
      store.setGitDialog({ kind: 'conflicts' })
      return
    }
    onClose()
    store.setGitDialog({ kind: id })
  }

  const switchTo = async (row) => {
    if (busy !== '') return
    setBranchMenu(null)
    if (row.current === true) {
      onClose()
      return
    }
    setBusy('switch')
    setError(null)
    const result = await ideGitRequest(root, 'switch', { name: row.name })
    if (result.ok !== true) {
      setBusy('')
      setError(result)
      return
    }
    store.setGitInfo(result.value.info)
    store.setGitWindowBranch(result.value.branch)
    store.afterGitWrite()
    onClose()
    store.setGitNotice(tr('gitSwitchSuccess', { branch: result.value.branch }))
  }

  const updateBranch = async (row) => {
    if (busy !== '') return
    setBranchMenu(null)
    if (row.kind !== 'local' || row.upstream === '') return
    if (row.current === true) {
      onClose()
      store.setGitDialog({ kind: 'update' })
      return
    }
    if (detached) return
    setBusy('update-branch')
    setError(null)
    const result = await ideGitRequest(root, 'update-branch', { branch: row.name })
    setBusy('')
    if (result.ok !== true) {
      setError(result)
      store.setGitNotice(ideGitErrorText(result, tr))
      return
    }
    store.setGitInfo(result.value.info)
    store.afterGitWrite()
    store.setGitNotice(ideGitBranchUpdateNotice(result.value, tr))
  }

  const mergeBranch = async (row) => {
    if (busy !== '' || row.current === true || detached) return
    setBranchMenu(null)
    setBusy('merge')
    setError(null)
    const current = git.branch
    const result = await ideGitRequest(root, 'merge', { name: row.name })
    if (result.ok !== true) {
      if (result.details?.merging === true || result.details?.rebasing === true) {
        onClose()
        void store.refreshGit?.({ force: true })
        store.setGitDialog({ kind: 'conflicts' })
        store.setGitNotice(tr('gitConflictNotice'))
        return
      }
      setBusy('')
      setError(result)
      void store.refreshGit?.({ force: true })
      return
    }
    store.setGitInfo(result.value.info)
    store.setGitDialog(null)
    store.afterGitWrite()
    store.setGitNotice(tr('gitMergeSuccess', { name: result.value.merged }))
    onClose()
  }

  const pushBranch = async (row) => {
    if (busy !== '' || detached || row.kind !== 'local') return
    setBranchMenu(null)
    setBusy('push')
    setError(null)
    const result = await ideGitRequest(root, 'push', { branch: row.name, setUpstream: true })
    if (result.ok !== true) {
      setBusy('')
      setError(result)
      void store.refreshGit?.({ force: true })
      return
    }
    store.setGitInfo(result.value.info)
    store.afterGitWrite()
    store.setGitNotice(result.value.published === true
      ? tr('gitPushPublished', { branch: result.value.branch, remote: result.value.remote })
      : tr('gitPushSuccess', { branch: result.value.branch }))
    onClose()
  }

  const abortMerge = async () => {
    if (busy !== '') return
    setBusy('abort')
    setError(null)
    const result = await ideGitRequest(root, 'abort-merge', {})
    setBusy('')
    if (result.ok !== true) {
      setError(result)
      return
    }
    store.setGitInfo(result.value.info)
    store.afterGitWrite()
    store.setGitNotice(tr('gitAbortSuccess'))
  }

  const refresh = async () => {
    if (busy !== '') return
    setBusy('refresh')
    setError(null)
    const result = await ideGitRequest(root, 'info', {})
    setBusy('')
    if (result.ok !== true) {
      setError(result)
      return
    }
    store.setGitInfo(result.value)
  }

  const move = (delta) => {
    if (flat.length === 0) return
    setCursor((value) => (value + delta + flat.length) % flat.length)
  }

  const activate = () => {
    if (busy !== '') return
    const item = flat[activeIndex]
    if (item === undefined) return
    if (item.kind === 'action') {
      runAction(item.action.id)
      return
    }
    const rowElement = document.querySelector(`.iw-git-pop [data-git-row="${activeIndex}"]`)
    if (rowElement !== null) {
      setBranchMenu({ row: item.row, ...menuAnchor(rowElement) })
      return
    }
    void switchTo(item.row)
  }

  const onKeyDown = (event) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      move(1)
      return
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault()
      move(-1)
      return
    }
    if (event.key === 'Enter') {
      event.preventDefault()
      activate()
      return
    }
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      onClose()
    }
  }

  const actionRow = (entry) => {
    const action = entry.action
    const disabled = action.disabled === true
    const className = `iw-git-row${disabled ? ' iw-git-row--disabled' : ''}${action.danger === true ? ' iw-git-row--danger' : ''}${!disabled && entry.index === activeIndex ? ' active' : ''}`
    const children = [
      h('span', { key: 'ic', className: 'iw-git-row-icon' }, h(action.icon, { size: 14 })),
      h('span', { key: 'l', className: 'iw-git-row-label' }, tr(action.labelKey)),
      action.detail === '' ? null : h('span', { key: 'd', className: 'iw-git-row-detail' }, action.detail),
      action.sync === undefined || action.sync === null ? null : h('span', {
        key: 'sync',
        className: `iw-git-sync-badge ${action.sync.kind}`,
        title: tr(action.sync.kind === 'up' ? 'gitAhead' : 'gitBehind', { count: action.sync.count }),
        'aria-label': tr(action.sync.kind === 'up' ? 'gitAhead' : 'gitBehind', { count: action.sync.count }),
      }, `${action.sync.kind === 'up' ? '\u2191' : '\u2193'}${action.sync.count}`),
      action.badge === undefined || action.badge === null ? null : h('span', {
        key: 'badge',
        className: `iw-git-sync-badge ${action.badge.kind}`,
        title: tr('gitChanges', { count: action.badge.count }),
        'aria-label': tr('gitChanges', { count: action.badge.count }),
      }, String(action.badge.count)),
    ]
    if (disabled) return h('div', { key: action.id, className }, children)
    return h('button', {
      key: action.id,
      type: 'button',
      className,
      onClick: () => runAction(action.id),
      onPointerMove: () => { if (entry.index !== activeIndex) setCursor(entry.index) },
    }, children)
  }

  const branchRow = (entry) => {
    const row = entry.row
    const current = row.current === true
    const openMenu = (element) => {
      // Git 窗口跟着分支操作走：打开哪一行分支的菜单，就把历史切到那个分支。
      store.setGitWindowBranch(row.name)
      setBranchMenu({ row, ...menuAnchor(element) })
    }
    const detail = row.kind === 'local' && row.upstream !== '' ? row.upstream : ''
    const ahead = row.kind === 'local' ? (Number(row.ahead) || (current ? Number(git.ahead) || 0 : 0)) : 0
    const behind = row.kind === 'local' ? (Number(row.behind) || (current ? Number(git.behind) || 0 : 0)) : 0
    const sync = ahead > 0 || behind > 0
      ? h('span', { key: 'sync', className: 'iw-git-branch-sync' }, [
        ahead > 0 ? h('span', {
          key: 'a',
          className: 'iw-git-sync up',
          title: tr('gitAhead', { count: ahead }),
        }, `\u2191${ahead}`) : null,
        behind > 0 ? h('span', {
          key: 'b',
          className: 'iw-git-sync down',
          title: tr('gitBehind', { count: behind }),
        }, `\u2193${behind}`) : null,
      ])
      : null
    return h('button', {
      key: `${entry.group}:${row.kind}:${row.name}`,
      type: 'button',
      className: `iw-git-row${current ? ' current' : ''}${entry.index === activeIndex ? ' active' : ''}`,
      'data-git-row': entry.index,
      title: row.name,
      disabled: busy !== '',
      onClick: (event) => openMenu(event.currentTarget),
      onPointerMove: () => { if (entry.index !== activeIndex) setCursor(entry.index) },
    }, [
      h('span', { key: 'tick', className: 'iw-git-tick' }, current ? h(IdeCheckIcon, { size: 12 }) : null),
      h('span', { key: 'ic', className: 'iw-git-row-icon' }, h(IdeBranchIcon, { size: 13 })),
      h('span', { key: 'l', className: 'iw-git-row-label' }, row.name),
      sync,
      detail === '' ? null : h('span', { key: 'd', className: 'iw-git-row-detail' }, detail),
      h('span', { key: 'menu', className: 'iw-git-row-menu', 'aria-hidden': 'true' }, '\u203a'),
    ])
  }

  const section = (key, title, entries) => (entries.length === 0 ? null : h('div', { key, className: 'iw-git-section' }, [
    h('div', { key: 'h', className: 'iw-git-group' }, title),
    ...entries.map((entry) => branchRow(entry)),
  ]))

  return h('div', {
    className: 'iw-pop iw-git-pop',
    ref: placement.ref,
    style: placement.style,
    role: 'menu',
    'aria-label': tr('gitBranchTitle', { branch: git.branch }),
    onPointerDown: (event) => event.stopPropagation(),
  }, [
    h('div', { key: 'search', className: 'iw-git-search' }, [
      h(IdeSearchIcon, { key: 'ic', size: 13 }),
      h('input', {
        key: 'q',
        ref: inputRef,
        className: 'iw-git-searchinput',
        type: 'text',
        value: query,
        placeholder: tr('gitSearchPlaceholder'),
        'aria-label': tr('gitSearchPlaceholder'),
        onChange: (event) => setQuery(event.target.value),
        onKeyDown,
      }),
      busy === ''
        ? null
        : h('span', { key: 'busy', className: 'iw-git-busy' }, tr('gitBusy')),
    ]),
    h('div', { key: 'body', className: 'iw-git-body' }, [
      error === null ? null : h(IdeGitError, { key: 'err', error, tr }),
      ...actionEntries.map(actionRow),
      section('local', tr('gitLocal'), localEntries),
      section('remote', tr('gitRemote'), remoteEntries),
      localEntries.length === 0 && remoteEntries.length === 0 && visibleActions.length === 0
        ? h('div', { key: 'none', className: 'iw-git-empty' }, tr('gitNoMatches'))
        : null,
    ]),
    h('div', { key: 'foot', className: 'iw-git-foot' }, [
      h('span', { key: 'repo', className: 'iw-git-foot-repo', title: git.root }, ideBasename(git.root === '' ? root : git.root)),
      h('span', { key: 'last', className: 'iw-git-foot-last' },
        git.lastCommit === null ? '' : `${git.lastCommit.sha} ${git.lastCommit.subject}`),
      h('button', {
        key: 'refresh',
        type: 'button',
        className: 'iw-git-iconbtn',
        title: tr('gitRefresh'),
        'aria-label': tr('gitRefresh'),
        disabled: busy !== '',
        onClick: () => void refresh(),
      }, h(IdeRefreshIcon, { size: 13 })),
    ]),
    branchMenu === null ? null : h(IdeGitBranchMenu, {
      key: 'bmenu',
      menu: branchMenu,
      git,
      tr,
      onDismiss: () => setBranchMenu(null),
      onCheckout: (row) => {
        setBranchMenu(null)
        void switchTo(row)
      },
      onUpdate: (row) => void updateBranch(row),
      onMerge: (row) => void mergeBranch(row),
      onPush: (row) => void pushBranch(row),
    }),
  ])
}

/** 具体分支的操作菜单：签出、合并到当前分支、推送当前分支。 */
function IdeGitBranchMenu({ menu, git, tr, onDismiss, onUpdate, onCheckout, onMerge, onPush }) {
  const placement = useMenuPlacement(menu.x, menu.y, 340)
  const row = menu.row
  const current = row.current === true
  const detached = git.detached === true
  const currentBranch = detached ? tr('gitDetached') : git.branch

  useEffect(() => {
    const onDown = (event) => {
      const target = event.target
      if (target instanceof Element && target.closest('.iw-git-branchmenu') !== null) return
      onDismiss()
    }
    const onKey = (event) => {
      if (event.key === 'Escape') onDismiss()
    }
    globalThis.addEventListener('pointerdown', onDown, true)
    globalThis.addEventListener('keydown', onKey, true)
    return () => {
      globalThis.removeEventListener('pointerdown', onDown, true)
      globalThis.removeEventListener('keydown', onKey, true)
    }
  }, [onDismiss])

  const item = (key, icon, label, detail, disabled, run) => h('button', {
    key,
    type: 'button',
    className: `iw-git-row${disabled ? ' iw-git-row--disabled' : ''}`,
    disabled,
    onClick: () => { if (!disabled) run() },
  }, [
    h('span', { key: 'ic', className: 'iw-git-row-icon' }, h(icon, { size: 13 })),
    h('span', { key: 'l', className: 'iw-git-row-label' }, label),
    detail === '' ? null : h('span', { key: 'd', className: 'iw-git-row-detail' }, detail),
  ])

  return h('div', {
    className: 'iw-pop iw-git-branchmenu',
    ref: placement.ref,
    style: placement.style,
    role: 'menu',
    'aria-label': tr('gitBranchActions'),
    onPointerDown: (event) => event.stopPropagation(),
  }, [
    h('div', { key: 'head', className: 'iw-git-branchmenu-head' }, row.name),
    item('update', IdePullIcon, tr('gitBranchUpdate'),
      row.kind === 'remote' ? tr('gitOnlyLocal') : (row.upstream === '' ? tr('gitNoUpstreamShort') : ''),
      row.kind !== 'local' || detached || row.upstream === '', () => onUpdate(row)),
    item('checkout', IdeBranchIcon, tr('gitBranchCheckout'), current ? tr('gitCurrentBranch') : '', current, () => onCheckout(row)),
    item('merge', IdeMergeIcon, tr('gitBranchMergeInto', { branch: row.name, current: currentBranch }), '', current || detached, () => onMerge(row)),
    item('push', IdePushIcon, tr('gitBranchPush'), row.kind === 'remote' ? tr('gitOnlyLocal') : '', row.kind === 'remote' || detached, () => onPush(row)),
  ])
}

/** 对话框外壳：遮罩、可拖标题、正文与底部按钮。 */
function IdeGitDialogCard({ title, subtitle, tr, onClose, busy, children, footer, className = 'iw-git-dialog', bodyClass = 'iw-git-dialog-body' }) {
  useEffect(() => {
    const onKey = (event) => {
      if (event.key !== 'Escape' || busy === true) return
      // A diff opened from this dialog owns Escape; keep the dialog and its
      // unsaved message underneath until that overlay closes.
      if (typeof document !== 'undefined' && document.querySelector('.iw-overlay-top') !== null) return
      event.preventDefault()
      event.stopPropagation()
      onClose()
    }
    globalThis.addEventListener('keydown', onKey, true)
    return () => globalThis.removeEventListener('keydown', onKey, true)
  }, [busy, onClose])
  return h('div', {
    className: 'iw-overlay',
    onPointerDown: () => { if (busy !== true) onClose() },
    onContextMenu: (event) => {
      event.preventDefault()
      if (busy !== true) onClose()
    },
  }, h('div', {
    key: 'card',
    className: `iw-pop ${className}`,
    onPointerDown: (event) => event.stopPropagation(),
  }, [
    h('div', { key: 'head', className: 'iw-pop-head' }, [
      h('span', { key: 't', className: 'iw-pop-name' }, title),
      h('button', {
        key: 'x',
        type: 'button',
        className: 'iw-pop-close',
        title: tr('close'),
        disabled: busy === true,
        onClick: onClose,
      }, '\u00d7'),
    ]),
    subtitle === '' ? null : h('div', { key: 'sub', className: 'iw-git-dialog-sub' }, subtitle),
    h('div', { key: 'body', className: bodyClass }, children),
    footer === null ? null : h('div', { key: 'foot', className: 'iw-git-dialog-actions' }, footer),
  ]))
}

/** 提交：选文件、写信息，可顺手推送。 */
function IdeGitCommitDialog({ store, state, tr, onClose }) {
  const git = state.git ?? ideEmptyGit()
  const files = Array.isArray(git.files) ? git.files : []
  const [selected, setSelected] = useState(() => new Set(files.map((file) => file.path)))
  const [message, setMessage] = useState('')
  const [amend, setAmend] = useState(false)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState(null)
  const textareaRef = useRef(null)

  useEffect(() => {
    textareaRef.current?.focus()
  }, [])

  const root = store.getState().rootPath
  const allSelected = files.length > 0 && selected.size === files.length
  const toggleAll = () => {
    setSelected(allSelected ? new Set() : new Set(files.map((file) => file.path)))
  }
  const toggle = (path) => {
    const next = new Set(selected)
    if (next.has(path)) next.delete(path)
    else next.add(path)
    setSelected(next)
  }

  const submit = async (andPush) => {
    if (busy !== '') return
    const paths = files.filter((file) => selected.has(file.path)).map((file) => file.path)
    if (paths.length === 0) {
      setError({ code: 'git-no-paths' })
      return
    }
    if (message.trim() === '') {
      setError({ code: 'git-empty-message' })
      return
    }
    setError(null)
    setBusy(andPush ? 'push' : 'commit')
    const result = await ideGitRequest(root, 'commit', { message, paths, amend })
    if (result.ok !== true) {
      setBusy('')
      setError(result)
      return
    }
    store.setGitInfo(result.value.info)
    store.setGitDialog(null)
    store.afterGitWrite()
    store.setGitNotice(tr('gitCommitSuccess', { sha: result.value.sha, subject: result.value.subject }))
    if (!andPush) return
    const info = result.value.info ?? ideEmptyGit()
    const push = await ideGitRequest(root, 'push', info.upstream === '' ? { setUpstream: true } : {})
    if (push.ok !== true) {
      store.setGitNotice(tr('gitCommitPushFailed', { sha: result.value.sha }))
      store.setGitDialog({ kind: 'push', error: push })
      return
    }
    store.setGitInfo(push.value.info)
    store.afterGitWrite()
    store.setGitNotice(push.value.published === true
      ? tr('gitPushPublished', { branch: push.value.branch, remote: push.value.remote })
      : tr('gitPushSuccess', { branch: push.value.branch }))
  }

  const footer = [
    h('button', {
      key: 'cancel',
      type: 'button',
      className: 'iw-btn',
      disabled: busy !== '',
      onClick: onClose,
    }, tr('gitCancel')),
    git.detached === true ? null : h('button', {
      key: 'commit-push',
      type: 'button',
      className: 'iw-btn',
      disabled: busy !== '',
      onClick: () => void submit(true),
    }, busy === 'push' ? tr('gitBusy') : tr('gitCommitAndPush')),
    h('button', {
      key: 'commit',
      type: 'button',
      className: 'iw-btn primary',
      disabled: busy !== '',
      onClick: () => void submit(false),
    }, busy === 'commit' ? tr('gitBusy') : tr('gitCommitButton')),
  ]

  return h(IdeGitDialogCard, {
    title: tr('gitCommitTitle'),
    subtitle: tr('gitCommitOn', { branch: git.detached === true ? tr('gitDetached') : git.branch }),
    tr,
    onClose,
    busy: busy !== '',
    footer,
  }, [
    h('textarea', {
      key: 'message',
      ref: textareaRef,
      className: 'iw-git-message',
      value: message,
      placeholder: tr('gitCommitPlaceholder'),
      'aria-label': tr('gitCommitMessage'),
      spellCheck: false,
      onChange: (event) => setMessage(event.target.value),
    }),
    h('label', { key: 'amend', className: 'iw-git-check' }, [
      h('input', {
        key: 'c',
        type: 'checkbox',
        checked: amend,
        onChange: (event) => setAmend(event.target.checked),
      }),
      h('span', { key: 'l' }, tr('gitCommitAmend')),
    ]),
    h('div', { key: 'files-head', className: 'iw-git-files-head' }, [
      h('label', { key: 'all', className: 'iw-git-check' }, [
        h('input', {
          key: 'c',
          type: 'checkbox',
          checked: allSelected,
          onChange: toggleAll,
        }),
        h('span', { key: 'l' }, tr('gitCommitSelected', { count: selected.size, total: files.length })),
      ]),
    ]),
    h('div', { key: 'files', className: 'iw-git-filelist' }, files.map((file) => h('label', {
      key: file.path,
      className: 'iw-git-filerow',
      title: `${file.path} · ${tr('treeDiff')}`,
      // The checkbox toggles selection; clicking anywhere else opens the diff.
      // Keep the dialog mounted behind the overlay so the message/selection
      // survive while the user inspects the patch.
      onClick: (event) => {
        if (event.target?.tagName === 'INPUT') return
        event.preventDefault()
        if (root !== '') ideShowPatch(store, tr, root, file.path, 'HEAD', '')
      },
    }, [
      h('input', {
        key: 'c',
        type: 'checkbox',
        checked: selected.has(file.path),
        onChange: () => toggle(file.path),
      }),
      h('span', { key: 's', className: 'iw-git-filestatus' }, file.status),
      h('span', { key: 'p', className: 'iw-git-filename' }, file.path),
    ]))),
    h(IdeGitError, { key: 'err', error, tr }),
  ])
}

/** 回滚：勾选要放弃的未提交文件，恢复它们到 HEAD。 */
function IdeGitRollbackDialog({ store, state, tr, onClose }) {
  const git = state.git ?? ideEmptyGit()
  const files = Array.isArray(git.files) ? git.files : []
  const [selected, setSelected] = useState(() => new Set(files.map((file) => file.path)))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const root = store.getState().rootPath
  const selectedCount = files.filter((file) => selected.has(file.path)).length
  const allSelected = files.length > 0 && selectedCount === files.length

  const toggleAll = () => {
    setSelected(allSelected ? new Set() : new Set(files.map((file) => file.path)))
  }
  const toggle = (path) => {
    const next = new Set(selected)
    if (next.has(path)) next.delete(path)
    else next.add(path)
    setSelected(next)
  }

  const submit = async () => {
    if (busy) return
    const paths = files.filter((file) => selected.has(file.path)).map((file) => file.path)
    if (paths.length === 0) {
      setError({ code: 'git-no-paths' })
      return
    }
    setError(null)
    setBusy(true)
    const result = await ideGitRequest(root, 'rollback', { paths })
    if (result.ok !== true) {
      setBusy(false)
      setError(result)
      return
    }
    store.setGitInfo(result.value.info)
    store.setGitDialog(null)
    store.afterGitWrite()
    store.setGitNotice(tr('gitRollbackDone', { count: result.value.files ?? paths.length }))
  }

  const footer = [
    h('button', {
      key: 'cancel',
      type: 'button',
      className: 'iw-btn',
      disabled: busy,
      onClick: onClose,
    }, tr('gitCancel')),
    h('button', {
      key: 'rollback',
      type: 'button',
      className: 'iw-btn primary',
      disabled: busy || files.length === 0,
      onClick: () => void submit(),
    }, busy ? tr('gitBusy') : tr('gitRollbackConfirm')),
  ]

  return h(IdeGitDialogCard, {
    title: tr('gitRollbackTitle'),
    subtitle: tr('gitCommitOn', { branch: git.detached === true ? tr('gitDetached') : git.branch }),
    tr,
    onClose,
    busy,
    footer,
  }, [
    h('div', { key: 'hint', className: 'iw-git-note' }, tr('gitRollbackHint')),
    h('div', { key: 'files-head', className: 'iw-git-files-head' }, [
      h('label', { key: 'all', className: 'iw-git-check' }, [
        h('input', {
          key: 'c',
          type: 'checkbox',
          checked: allSelected,
          disabled: files.length === 0,
          onChange: toggleAll,
        }),
        h('span', { key: 'l' }, tr('gitCommitSelected', { count: selectedCount, total: files.length })),
      ]),
    ]),
    files.length === 0
      ? h('div', { key: 'empty', className: 'iw-git-note' }, tr('gitNoChanges'))
      : h('div', { key: 'files', className: 'iw-git-filelist' }, files.map((file) => h('label', {
        key: file.path,
        className: 'iw-git-filerow',
        title: `${file.path} · ${tr('treeDiff')}`,
        onClick: (event) => {
          if (event.target?.tagName === 'INPUT') return
          event.preventDefault()
          if (root !== '') ideShowPatch(store, tr, root, file.path, 'HEAD', '')
        },
      }, [
        h('input', {
          key: 'c',
          type: 'checkbox',
          checked: selected.has(file.path),
          onChange: () => toggle(file.path),
        }),
        h('span', { key: 's', className: 'iw-git-filestatus' }, file.status),
        h('span', { key: 'p', className: 'iw-git-filename' }, file.path),
      ]))),
    h(IdeGitError, { key: 'err', error, tr }),
  ])
}

/** 推送：列待推送提交；没有上游时是「发布分支」。 */
function IdeGitPushDialog({ store, state, tr, onClose }) {
  const git = state.git ?? ideEmptyGit()
  const dialog = state.gitDialog ?? {}
  const [busy, setBusy] = useState('')
  const [error, setError] = useState(dialog.error ?? null)
  const publishing = git.upstream === ''
  const outgoing = Array.isArray(git.outgoing) ? git.outgoing : []
  const root = store.getState().rootPath

  const submit = async () => {
    if (busy !== '') return
    setBusy('push')
    setError(null)
    const result = await ideGitRequest(root, 'push', publishing ? { setUpstream: true } : {})
    if (result.ok !== true) {
      setBusy('')
      setError(result)
      return
    }
    store.setGitInfo(result.value.info)
    store.setGitDialog(null)
    store.afterGitWrite()
    store.setGitNotice(result.value.published === true
      ? tr('gitPushPublished', { branch: result.value.branch, remote: result.value.remote })
      : tr('gitPushSuccess', { branch: result.value.branch }))
  }

  const footer = [
    h('button', { key: 'cancel', type: 'button', className: 'iw-btn', disabled: busy !== '', onClick: onClose }, tr('gitCancel')),
    h('button', {
      key: 'push',
      type: 'button',
      className: 'iw-btn primary',
      disabled: busy !== '',
      onClick: () => void submit(),
    }, busy === 'push' ? tr('gitBusy') : publishing ? tr('gitPublishBranch') : tr('gitPushButton')),
  ]

  return h(IdeGitDialogCard, {
    title: publishing ? tr('gitPublishTitle') : tr('gitPushTitle'),
    subtitle: publishing
      ? tr('gitPublishConfirm', { branch: git.branch })
      : tr('gitPushTo', { target: git.upstream }),
    tr,
    onClose,
    busy: busy !== '',
    footer,
  }, [
    h(IdeGitCommitList, {
      key: 'commits',
      rows: outgoing,
      tr,
      emptyKey: publishing ? 'gitPublishNoCommits' : 'gitPushNothing',
    }),
    h(IdeGitError, { key: 'err', error, tr }),
  ])
}

/** 更新项目：看传入的提交，选合并或变基。 */
function IdeGitUpdateDialog({ store, state, tr, onClose }) {
  const git = state.git ?? ideEmptyGit()
  const [strategy, setStrategy] = useState('merge')
  const [busy, setBusy] = useState(false)
  const [fetching, setFetching] = useState(true)
  const [error, setError] = useState(null)
  const incoming = Array.isArray(git.incoming) ? git.incoming : []
  const behind = Number(git.behind) || 0
  const root = store.getState().rootPath

  // 打开时先 fetch：分支徽标里的 ahead/behind 是上一次读取时缓存的，直接拿
  // 它当「传入的提交」会漏掉别人刚推上来的东西。
  useEffect(() => {
    let cancelled = false
    void ideGitRequest(root, 'fetch', {}).then((result) => {
      if (cancelled) return
      setFetching(false)
      if (result.ok === true) store.setGitInfo(result.value.info)
      else setError(result)
    })
    return () => { cancelled = true }
  }, [root, store])

  const submit = async () => {
    if (busy) return
    setBusy(true)
    setError(null)
    const result = await ideGitRequest(root, 'pull', { strategy })
    if (result.ok !== true) {
      if (result.details?.merging === true || result.details?.rebasing === true) {
        void store.refreshGit?.({ force: true })
        store.setGitDialog({ kind: 'conflicts' })
        store.setGitNotice(tr('gitConflictNotice'))
        return
      }
      setBusy(false)
      setError(result)
      void store.refreshGit?.({ force: true })
      return
    }
    store.setGitInfo(result.value.info)
    store.setGitDialog(null)
    store.afterGitWrite()
    store.setGitNotice(behind > 0
      ? tr('gitPullDone', { branch: result.value.branch, count: behind })
      : tr('gitUpToDate'))
  }

  // 打开对话框时先 fetch，这一步**不改本地**，按钮不能写「执行中…」——用户会以为
  // 它已经在更新了（实际在等网络，还以为卡住）。三个状态分开说清楚。
  const upToDate = fetching === false && behind === 0
  const pullLabel = fetching
    ? tr('gitChecking')
    : (busy ? tr('gitBusy') : (upToDate ? tr('gitUpToDate') : tr('gitUpdateButton')))
  const footer = [
    h('button', { key: 'cancel', type: 'button', className: 'iw-btn', disabled: busy, onClick: onClose }, tr('gitCancel')),
    h('button', {
      key: 'pull',
      type: 'button',
      className: 'iw-btn primary',
      disabled: busy || fetching || upToDate,
      onClick: () => void submit(),
    }, pullLabel),
  ]

  const choice = (id, labelKey) => h('label', { key: id, className: 'iw-git-choice' }, [
    h('input', {
      key: 'r',
      type: 'radio',
      name: 'iw-git-strategy',
      checked: strategy === id,
      onChange: () => setStrategy(id),
    }),
    h('span', { key: 'l' }, tr(labelKey)),
  ])

  return h(IdeGitDialogCard, {
    title: tr('gitUpdateTitle'),
    subtitle: tr('gitUpdateHint', { branch: git.branch, upstream: git.upstream }),
    tr,
    onClose,
    busy,
    footer,
  }, [
    h('div', { key: 'behind', className: 'iw-git-note' }, fetching
      ? tr('gitFetching')
      : (behind > 0 ? tr('gitUpdateIncoming', { count: behind }) : tr('gitUpToDate'))),
    h('div', { key: 'choices', className: 'iw-git-choices' }, [
      choice('merge', 'gitStrategyMerge'),
      choice('rebase', 'gitStrategyRebase'),
    ]),
    h(IdeGitCommitList, { key: 'incoming', rows: incoming, tr, emptyKey: 'gitUpToDate' }),
    h(IdeGitError, { key: 'err', error, tr }),
  ])
}

/** 新建分支：从当前 HEAD 创建，可选立刻切过去。 */
function IdeGitCreateDialog({ store, state, tr, onClose }) {
  const git = state.git ?? ideEmptyGit()
  const [name, setName] = useState('')
  const [checkout, setCheckout] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const root = store.getState().rootPath
  const nameRef = useRef(null)

  useEffect(() => {
    nameRef.current?.focus()
  }, [])

  const submit = async () => {
    if (busy) return
    if (name.trim() === '') {
      setError({ code: 'git-invalid-branch-name', details: { name: '' } })
      return
    }
    setBusy(true)
    setError(null)
    const result = await ideGitRequest(root, 'create-branch', { name, checkout })
    if (result.ok !== true) {
      setBusy(false)
      setError(result)
      return
    }
    store.setGitInfo(result.value.info)
    store.setGitDialog(null)
    if (checkout) store.afterGitWrite()
    else void store.refreshGit?.({ force: true })
    store.setGitNotice(checkout
      ? tr('gitCreateSuccess', { branch: result.value.branch })
      : tr('gitCreateDone', { branch: result.value.branch }))
  }

  const footer = [
    h('button', { key: 'cancel', type: 'button', className: 'iw-btn', disabled: busy, onClick: onClose }, tr('gitCancel')),
    h('button', {
      key: 'create',
      type: 'button',
      className: 'iw-btn primary',
      disabled: busy || name.trim() === '',
      onClick: () => void submit(),
    }, busy ? tr('gitBusy') : tr('gitCreateButton')),
  ]

  return h(IdeGitDialogCard, {
    title: tr('gitCreateTitle'),
    subtitle: tr('gitCreateFrom', { branch: git.detached === true ? tr('gitDetached') : git.branch }),
    tr,
    onClose,
    busy,
    footer,
  }, [
    h('input', {
      key: 'name',
      ref: nameRef,
      className: 'iw-git-input',
      type: 'text',
      value: name,
      placeholder: tr('gitCreatePlaceholder'),
      'aria-label': tr('gitCreateTitle'),
      spellCheck: false,
      onChange: (event) => setName(event.target.value),
      onKeyDown: (event) => { if (event.key === 'Enter') void submit() },
    }),
    h('label', { key: 'checkout', className: 'iw-git-check' }, [
      h('input', {
        key: 'c',
        type: 'checkbox',
        checked: checkout,
        onChange: (event) => setCheckout(event.target.checked),
      }),
      h('span', { key: 'l' }, tr('gitCreateCheckout')),
    ]),
    h(IdeGitError, { key: 'err', error, tr }),
  ])
}

/** 合并分支：从本地或远端分支里挑一个。 */
function IdeGitMergeDialog({ store, state, tr, onClose }) {
  const git = state.git ?? ideEmptyGit()
  const [pick, setPick] = useState('')
  const [query, setQuery] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const root = store.getState().rootPath
  const needle = query.trim().toLowerCase()
  const candidates = (git.branches ?? []).filter((row) => {
    if (row.kind === 'local' && row.current === true) return false
    if (row.name === git.branch) return false
    // 当前分支自己的远端镜像也不用列：把它合进自己只会得到「Already up to date」。
    if (row.kind === 'remote' && git.branch !== '' && row.name.endsWith(`/${git.branch}`)) return false
    if (needle === '') return true
    return row.name.toLowerCase().includes(needle)
  })

  const submit = async () => {
    if (busy || pick === '') return
    setBusy(true)
    setError(null)
    const result = await ideGitRequest(root, 'merge', { name: pick })
    if (result.ok !== true) {
      // 冲突不是「失败」结束，而是进入解决冲突流程：直接把列表弹出来。
      if (result.details?.merging === true || result.details?.rebasing === true) {
        void store.refreshGit?.({ force: true })
        store.setGitDialog({ kind: 'conflicts' })
        store.setGitNotice(tr('gitConflictNotice'))
        return
      }
      setBusy(false)
      setError(result)
      void store.refreshGit?.({ force: true })
      return
    }
    store.setGitInfo(result.value.info)
    store.setGitDialog(null)
    store.afterGitWrite()
    store.setGitNotice(tr('gitMergeSuccess', { name: result.value.merged }))
  }

  const footer = [
    h('button', { key: 'cancel', type: 'button', className: 'iw-btn', disabled: busy, onClick: onClose }, tr('gitCancel')),
    h('button', {
      key: 'merge',
      type: 'button',
      className: 'iw-btn primary',
      disabled: busy || pick === '',
      onClick: () => void submit(),
    }, busy ? tr('gitBusy') : tr('gitMergeButton')),
  ]

  return h(IdeGitDialogCard, {
    title: tr('gitMergeTitle'),
    subtitle: tr('gitMergeInto', { branch: git.detached === true ? tr('gitDetached') : git.branch }),
    tr,
    onClose,
    busy,
    footer,
  }, [
    h('input', {
      key: 'search',
      className: 'iw-git-input',
      type: 'text',
      value: query,
      placeholder: tr('gitSearchPlaceholder'),
      'aria-label': tr('gitSearchPlaceholder'),
      spellCheck: false,
      onChange: (event) => setQuery(event.target.value),
    }),
    h('div', { key: 'list', className: 'iw-git-picklist' }, candidates.length === 0
      ? h('div', { key: 'empty', className: 'iw-git-empty' }, tr('gitNoMatches'))
      : candidates.map((row) => h('button', {
        key: `${row.kind}:${row.name}`,
        type: 'button',
        className: `iw-git-row${pick === row.name ? ' active' : ''}`,
        disabled: busy,
        onClick: () => setPick(row.name),
      }, [
        h('span', { key: 'tick', className: 'iw-git-tick' }, pick === row.name ? h(IdeCheckIcon, { size: 12 }) : null),
        h('span', { key: 'ic', className: 'iw-git-row-icon' }, h(IdeBranchIcon, { size: 13 })),
        h('span', { key: 'l', className: 'iw-git-row-label' }, row.name),
        h('span', { key: 'd', className: 'iw-git-row-detail' }, row.kind === 'remote' ? tr('gitRemote') : row.date),
      ]))),
    h(IdeGitError, { key: 'err', error, tr }),
  ])
}

/** 面板级入口：按 `state.gitDialog.kind` 挂一个对话框。 */
function IdeGitDialog({ store, state, tr }) {
  const dialog = state.gitDialog
  if (dialog === null || dialog === undefined) return null
  const close = () => store.setGitDialog(null)
  if (dialog.kind === 'commit') return h(IdeGitCommitDialog, { store, state, tr, onClose: close })
  if (dialog.kind === 'rollback') return h(IdeGitRollbackDialog, { store, state, tr, onClose: close })
  if (dialog.kind === 'push') return h(IdeGitPushDialog, { store, state, tr, onClose: close })
  if (dialog.kind === 'update') return h(IdeGitUpdateDialog, { store, state, tr, onClose: close })
  if (dialog.kind === 'create') return h(IdeGitCreateDialog, { store, state, tr, onClose: close })
  if (dialog.kind === 'merge') return h(IdeGitMergeDialog, { store, state, tr, onClose: close })
  if (dialog.kind === 'conflicts') return h(IdeGitConflictsDialog, { store, state, tr, onClose: close })
  if (dialog.kind === 'merged') return h(IdeGitMergedDialog, { store, state, tr, onClose: close })
  if (dialog.kind === 'conflict-editor') return h(IdeGitConflictEditorDialog, { store, state, tr, onClose: close })
  return null
}

/** 冲突状态码 → 字典键。 */
const IDE_GIT_CONFLICT_STATUS_KEYS = {
  UU: 'gitConflictStatusBoth',
  AA: 'gitConflictStatusBothAdded',
  DU: 'gitConflictStatusDeletedByThem',
  UD: 'gitConflictStatusDeletedByUs',
  AU: 'gitConflictStatusAddedByUs',
  UA: 'gitConflictStatusAddedByThem',
  DD: 'gitConflictStatusBothDeleted',
}

/** 某一侧的冲突范围；该侧在冲突里没有内容时返回 null。 */
function ideConflictSideRange(conflict, side) {
  const range = side === 'ours' ? conflict.oursRange : conflict.theirsRange
  return range === undefined ? null : range
}

/** 该侧的行号 → 冲突 id。 */
function ideConflictLineMap(conflicts, side) {
  const map = new Map()
  for (const conflict of conflicts) {
    const range = ideConflictSideRange(conflict, side)
    if (range === null) continue
    for (let line = range.start; line <= range.end; line += 1) map.set(line, conflict.id)
  }
  return map
}

/** 把分词结果渲染成带语法色的节点。 */
function ideConflictRuns(runs) {
  return runs.map((run, index) => (run.cls === ''
    ? run.text
    : h('span', { key: index, className: run.cls }, run.text)))
}

/** 行内词元，用于判断一对删除/新增算「修改」还是互不相关的两行。 */
function ideLineTokens(text) {
  return String(text).toLowerCase().match(/[a-z_$][\w$]*|\d+|"[^"]*"|'[^']*'/g) ?? []
}

/** 两行是否足够像：像的配成「修改」（蓝），不像的拆成删除（红）+ 新增（绿）。 */
function ideLinesSimilar(left, right) {
  const a = ideLineTokens(left)
  const b = ideLineTokens(right)
  if (a.length === 0 || b.length === 0) return left.trim() === right.trim()
  const leftSet = new Set(a)
  let common = 0
  for (const token of new Set(b)) if (leftSet.has(token)) common += 1
  if (common === 0) return false
  if (common >= 2) return common / Math.max(leftSet.size, new Set(b).size) >= 0.4
  return Math.max(leftSet.size, new Set(b).size) <= 2
}

/**
 * 行级 diff（base → 某一侧），用于给合并工具染新增/删除/修改色。
 *
 * 返回 `{ status, deletionsAt }`：
 * - `status[i]`：side 第 i 行是 'equal' / 'added' / 'modified'；
 * - `deletionsAt`：side 行号（0 基，插在这一行前面）→ 被删掉的 base 行。
 *
 * 文件太大（DP 超过 200 万格）时返回 null，界面退回纯冲突高亮，不会卡住。
 */
function ideLineDiff(baseLines, sideLines) {
  const n = baseLines.length
  const m = sideLines.length
  if (n === 0) return { status: new Array(m).fill('added'), deletionsAt: new Map() }
  if (m === 0) {
    const deletionsAt = new Map()
    deletionsAt.set(0, baseLines.slice())
    return { status: [], deletionsAt }
  }
  if (n * m > 2_000_000) return null
  const width = m + 1
  const dp = new Uint32Array((n + 1) * width)
  for (let i = n - 1; i >= 0; i -= 1) {
    const row = i * width
    const next = (i + 1) * width
    for (let j = m - 1; j >= 0; j -= 1) {
      dp[row + j] = baseLines[i] === sideLines[j]
        ? dp[next + j + 1] + 1
        : Math.max(dp[next + j], dp[row + j + 1])
    }
  }
  const ops = []
  let i = 0
  let j = 0
  while (i < n && j < m) {
    if (baseLines[i] === sideLines[j]) {
      ops.push({ kind: 'equal' })
      i += 1
      j += 1
    } else if (dp[(i + 1) * width + j] >= dp[i * width + j + 1]) {
      ops.push({ kind: 'del', base: i })
      i += 1
    } else {
      ops.push({ kind: 'add', side: j })
      j += 1
    }
  }
  while (i < n) {
    ops.push({ kind: 'del', base: i })
    i += 1
  }
  while (j < m) {
    ops.push({ kind: 'add', side: j })
    j += 1
  }
  const status = new Array(m).fill('equal')
  const deletionsAt = new Map()
  let k = 0
  let sidePos = 0
  while (k < ops.length) {
    if (ops[k].kind === 'equal') {
      sidePos += 1
      k += 1
      continue
    }
    const dels = []
    const adds = []
    while (k < ops.length && ops[k].kind !== 'equal') {
      if (ops[k].kind === 'del') dels.push(ops[k].base)
      else adds.push(ops[k].side)
      k += 1
    }
    const used = new Set()
    for (let p = 0; p < adds.length; p += 1) {
      let match = -1
      for (let q = 0; q < dels.length; q += 1) {
        if (used.has(q)) continue
        if (ideLinesSimilar(baseLines[dels[q]], sideLines[adds[p]])) {
          match = q
          break
        }
      }
      if (match >= 0) {
        status[adds[p]] = 'modified'
        used.add(match)
      } else {
        status[adds[p]] = 'added'
      }
    }
    const extra = dels.filter((_, q) => !used.has(q)).map((q) => baseLines[q])
    if (extra.length > 0) deletionsAt.set(sidePos, extra)
    sidePos += adds.length
  }
  return { status, deletionsAt }
}

/**
 * 左/右栏：整份文件 + 每个 change 的操作。
 *
 * IDEA Merge Revisions 把每一处相对 base 的改动都当成可接受/忽略的 change；
 * 两侧改到同一段的 change 归为一个冲突组。行号与按钮共用内侧窄栏。
 */
function IdeConflictSidePane({
  side, title, lines, runsByLine, diff, lang, plan, conflictSides, conflictDropped, appliedHunks,
  currentId, locked, paneRef, tr, onConflict, onHunk, onFocus,
}) {
  const groups = plan?.groups ?? []
  const actionAt = new Map()
  const ownerAt = new Map()
  const ownerRange = new Map()
  const orphans = []
  for (const group of groups) {
    const hunks = side === 'ours' ? group.oursHunks : group.theirsHunks
    if (hunks.length === 0) {
      if (group.conflict) orphans.push(group)
      continue
    }
    if (hunks.every((hunk) => hunk.sideStart === hunk.sideEnd)) {
      orphans.push(group)
      continue
    }
    for (const hunk of hunks) {
      actionAt.set(hunk.sideStart, group)
      for (let index = hunk.sideStart; index < hunk.sideEnd; index += 1) ownerAt.set(index, group)
    }
    const first = Math.min(...hunks.map((hunk) => hunk.sideStart))
    const last = Math.max(...hunks.map((hunk) => hunk.sideEnd))
    ownerRange.set(group.id, { start: first, end: last })
  }

  const conflictActions = (group) => {
    const sides = conflictSides[group.id] ?? []
    const taken = sides.includes(side)
    const buttons = []
    if (taken) {
      buttons.push(h('button', {
        key: 'undo',
        type: 'button',
        className: 'iw-cf-undo',
        title: tr(side === 'ours' ? 'gitConflictUndoOurs' : 'gitConflictUndoTheirs'),
        'aria-label': tr(side === 'ours' ? 'gitConflictUndoOurs' : 'gitConflictUndoTheirs'),
        disabled: locked,
        onClick: (event) => {
          event.stopPropagation()
          onConflict(group.id, side, false)
        },
      }, '\u21ba'))
      return buttons
    }
    const takeKey = side === 'ours' ? 'gitConflictTakeOurs' : 'gitConflictTakeTheirs'
    const dropKey = side === 'ours' ? 'gitConflictDropOurs' : 'gitConflictDropTheirs'
    const take = h('button', {
      key: 'take',
      type: 'button',
      className: 'iw-cf-take',
      title: tr(takeKey),
      'aria-label': tr(takeKey),
      disabled: locked,
      onClick: (event) => {
        event.stopPropagation()
        onConflict(group.id, side, true)
      },
    }, side === 'ours' ? '>>' : '<<')
    const drop = h('button', {
      key: 'drop',
      type: 'button',
      className: 'iw-cf-drop',
      title: tr(dropKey),
      'aria-label': tr(dropKey),
      disabled: locked,
      onClick: (event) => {
        event.stopPropagation()
        onConflict(group.id, side, false)
      },
    }, '\u00d7')
    return side === 'ours' ? [drop, take] : [take, drop]
  }

  const hunkActions = (group) => {
    if (appliedHunks[group.id] === true) {
      return [h('button', {
        key: 'undo',
        type: 'button',
        className: 'iw-cf-undo',
        title: tr('gitConflictUndoHunk'),
        'aria-label': tr('gitConflictUndoHunk'),
        disabled: locked,
        onClick: (event) => {
          event.stopPropagation()
          onHunk(group.id, false)
        },
      }, '\u21ba')]
    }
    const take = h('button', {
      key: 'take',
      type: 'button',
      className: 'iw-cf-take',
      title: tr('gitConflictTakeHunk'),
      'aria-label': tr('gitConflictTakeHunk'),
      disabled: locked,
      onClick: (event) => {
        event.stopPropagation()
        onHunk(group.id, true)
      },
    }, side === 'ours' ? '>>' : '<<')
    const drop = h('button', {
      key: 'drop',
      type: 'button',
      className: 'iw-cf-drop',
      title: tr('gitConflictDropHunk'),
      'aria-label': tr('gitConflictDropHunk'),
      disabled: locked,
      onClick: (event) => {
        event.stopPropagation()
        onHunk(group.id, false)
      },
    }, '\u00d7')
    return side === 'ours' ? [drop, take] : [take, drop]
  }

  const actionsFor = (group) => (group.conflict ? conflictActions(group) : hunkActions(group))
  const gutter = (number, actions) => h('span', { key: 'g', className: 'iw-cf-gutter' }, side === 'ours'
    ? [...(actions ?? []), number]
    : [number, ...(actions ?? [])])

  const gutterRef = useRef(null)
  const syncGutter = () => {
    const code = paneRef.current
    const gutter = gutterRef.current
    if (code !== null && gutter !== null) gutter.scrollTop = code.scrollTop
  }
  const codeRows = []
  const gutterRows = []
  for (let index = 0; index < lines.length; index += 1) {
    const lineNo = index + 1
    const line = lines[index]
    const owner = ownerAt.get(index)
    const acceptedSides = owner !== undefined && owner.conflict === true ? conflictSides[owner.id] : undefined
    const sourceGroup = acceptedSides !== undefined && acceptedSides.includes(side) ? owner.id : ''
    const status = diff === null ? undefined : diff.status[index]
    const classes = ['iw-cf-line', side === 'ours' ? 'side-ours' : 'side-theirs']
    if (status === 'added') classes.push('added')
    else if (status === 'modified') classes.push('modified')
    // 未解决：整块红底；已接受：红框标出来源，但不铺红底。
    if (owner !== undefined && owner.conflict === true) {
      const sides = conflictSides[owner.id] ?? []
      const accepted = sides.includes(side)
      const dropped = (conflictDropped[owner.id] ?? []).includes(side)
      if (!accepted && !dropped) {
        classes.push('conflict')
      } else if (accepted) {
        classes.push('provenance')
        const range = ownerRange.get(owner.id)
        if (range !== undefined && index === range.start) classes.push('provenance-start')
        if (range !== undefined && index === range.end - 1) classes.push('provenance-end')
      }
    }
    const runs = runsByLine[index] ?? [{ text: line, cls: '' }]
    const number = h('span', { key: 'n', className: 'iw-cf-ln' }, lineNo)
    const code = h('span', { key: 'c', className: 'iw-cf-code' }, line === '' ? ' ' : ideConflictRuns(runs))
    const actions = actionAt.has(index) ? actionsFor(actionAt.get(index)) : null
    const focus = () => { if (owner !== undefined) onFocus(owner.id) }
    codeRows.push(h('div', {
      key: index,
      className: classes.join(' '),
      'data-cf-source-group': sourceGroup,
      'data-cf-source-side': sourceGroup === '' ? '' : side,
      onClick: focus,
    }, [code]))
    const gutterClasses = ['iw-cf-gutter-line', side === 'ours' ? 'side-ours' : 'side-theirs']
    if (status === 'added') gutterClasses.push('added')
    else if (status === 'modified') gutterClasses.push('modified')
    if (classes.includes('conflict')) gutterClasses.push('conflict')
    gutterRows.push(h('div', {
      key: index,
      className: gutterClasses.join(' '),
      onClick: focus,
    }, [gutter(number, actions)]))
  }
  const codePane = h('div', {
    key: 'code',
    className: 'iw-cf-code-scroll',
    ref: paneRef,
    'data-cf-side-scroll': side,
    onScroll: syncGutter,
    onWheel: (event) => {
      if (paneRef.current !== null) paneRef.current.scrollTop += event.deltaY
    },
  }, lines.length === 0 ? h('div', { key: 'empty', className: 'iw-cf-empty' }, tr('gitConflictNoContent')) : codeRows)
  const gutterPane = h('div', {
    key: 'gutter',
    className: 'iw-cf-gutter-column',
    ref: gutterRef,
  }, gutterRows)
  const bodyChildren = side === 'ours' ? [codePane, gutterPane] : [gutterPane, codePane]
  return h('div', { className: 'iw-cf-pane', 'data-cf-side-pane': side }, [
    h('div', { key: 'head', className: 'iw-cf-pane-head' }, title),
    orphans.length === 0 ? null : h('div', { key: 'orphans', className: 'iw-cf-orphans' }, orphans.map((group) => {
      const index = groups.indexOf(group) + 1
      const label = group.conflict
        ? tr('gitConflictBlock', { index })
        : tr('gitConflictDeletedBlock', { count: group.baseEnd - group.baseStart })
      const sides = conflictSides[group.id] ?? []
      const accepted = group.conflict && sides.includes(side)
      const dropped = group.conflict && (conflictDropped[group.id] ?? []).includes(side)
      return h('div', {
        key: group.id,
        className: `iw-cf-orphan${group.conflict && !accepted && !dropped ? ' conflict' : ''}${accepted ? ' provenance' : ''}`,
      }, [
        h('span', { key: 'l', className: 'iw-cf-orphan-label' }, label),
        ...actionsFor(group),
      ])
    })),
    h('div', { key: 'body', className: 'iw-cf-pane-body' }, bodyChildren),
  ])
}

/**
 * 合并/变基完成后的下一步提示。
 *
 * 完成合并已经在本地建好提交，但远程还看不到；这里把「无需再提交，下一步是
 * 推送」说清楚，并直接打开推送对话框。
 */
function IdeGitMergedDialog({ store, state, tr, onClose }) {
  const dialog = state.gitDialog ?? {}
  const info = state.git ?? {}
  const branch = typeof info.branch === 'string' ? info.branch : ''
  const rebase = dialog.completed === 'rebase'
  const hint = info.upstream === ''
    ? tr('gitMergeDoneNoUpstream', { branch })
    : (info.ahead > 0
      ? tr('gitMergeDoneAhead', { branch, count: info.ahead })
      : tr('gitMergeDoneSynced', { branch }))
  const footer = [
    h('button', {
      key: 'later',
      type: 'button',
      className: 'iw-btn',
      onClick: onClose,
    }, tr('gitMergeDoneLater')),
    h('button', {
      key: 'push',
      type: 'button',
      className: 'iw-btn primary',
      onClick: () => store.setGitDialog({ kind: 'push' }),
    }, info.upstream === '' ? tr('gitPublishBranch') : tr('gitPush')),
  ]
  return h(IdeGitDialogCard, {
    title: tr(rebase ? 'gitMergeDoneRebaseTitle' : 'gitMergeDoneTitle'),
    subtitle: tr('gitMergeDoneBody'),
    tr,
    onClose,
    footer,
  }, [
    h('div', { key: 'line', className: 'iw-git-merge-done' }, [
      h('div', { key: 'branch', className: 'iw-git-merge-branch' }, [
        h(IdeBranchIcon, { key: 'ic', size: 14 }),
        h('span', { key: 'name' }, branch === '' ? tr('gitDetached') : branch),
      ]),
      h('div', { key: 'hint', className: 'iw-git-merge-hint' }, hint),
    ]),
  ])
}

/**
 * 结果栏：base 初始，可编辑，语法高亮由下层 pre 提供。
 *
 * textarea 的文字透明、只留光标，语法色/冲突红底都画在同一个位置的 pre 上；
 * 行号在左侧独立一列，滚动时同步。
 */
function IdeConflictResultPane({
  text, lang, oursLines, ranges, origins, dirty, tr, paneRef, onChange, onRestore,
}) {
  const taRef = useRef(null)
  const preRef = useRef(null)
  const gutterRef = useRef(null)
  const lines = text.split('\n')
  const red = new Set()
  for (const range of ranges ?? []) {
    for (let line = range.start; line < range.end; line += 1) red.add(line)
  }
  // 已接受冲突的来源：结果里对应行画红色线框，和侧栏被选中的版本块对上。
  const provenance = new Set()
  const provenanceStart = new Set()
  const provenanceEnd = new Set()
  const originAt = new Map()
  for (const origin of origins ?? []) {
    for (let line = origin.start; line < origin.end; line += 1) {
      provenance.add(line)
      originAt.set(line, origin)
    }
    provenanceStart.add(origin.start)
    provenanceEnd.add(origin.end - 1)
  }
  const diff = ideLineDiff(oursLines, lines)
  let depth = 0
  const rows = lines.map((line, index) => {
    const tracked = ideTokenizeTracked(line, lang, depth)
    depth = tracked.depth
    const status = diff === null ? undefined : diff.status[index]
    const classes = ['iw-cf-result-line']
    if (red.has(index)) {
      classes.push('conflict')
    } else {
      if (provenance.has(index)) {
        classes.push('provenance')
        if (provenanceStart.has(index)) classes.push('provenance-start')
        if (provenanceEnd.has(index)) classes.push('provenance-end')
      }
      if (status === 'added') classes.push('added')
      else if (status === 'modified') classes.push('modified')
    }
    const origin = originAt.get(index)
    return h('div', {
      key: index,
      className: classes.join(' '),
      'data-cf-result-group': origin === undefined ? '' : origin.groupId,
      'data-cf-result-side': origin === undefined ? '' : origin.side,
    }, line === ''
      ? ' '
      : ideConflictRuns(tracked.runs))
  })

  const sync = () => {
    const input = taRef.current
    if (input === null) return
    if (preRef.current !== null) {
      preRef.current.scrollTop = input.scrollTop
      preRef.current.scrollLeft = input.scrollLeft
    }
    if (gutterRef.current !== null) gutterRef.current.scrollTop = input.scrollTop
  }

  return h('div', { className: 'iw-cf-pane result', 'data-cf-result-pane': 'true' }, [
    h('div', { key: 'head', className: 'iw-cf-pane-head iw-cf-result-head' }, [
      h('span', { key: 't' }, tr('gitConflictResult')),
      dirty ? h('span', { key: 'd', className: 'iw-cf-result-dirty' }, tr('gitConflictManualHint')) : null,
      h('button', {
        key: 'restore',
        type: 'button',
        className: 'iw-cf-result-restore',
        disabled: !dirty,
        onClick: onRestore,
      }, tr('gitConflictRestoreAuto')),
    ]),
    h('div', { key: 'body', className: 'iw-cf-result-wrap', ref: paneRef }, [
      h('div', { key: 'g', className: 'iw-cf-result-gutter', ref: gutterRef }, lines.map((_, index) => h('div', {
        key: index,
        className: `iw-cf-result-ln${red.has(index) ? ' conflict' : ''}`,
      }, index + 1))),
      h('div', { key: 'e', className: 'iw-cf-result-editor' }, [
        h('pre', {
          key: 'pre',
          className: 'iw-cf-result-highlight',
          ref: preRef,
          'aria-hidden': 'true',
        }, rows),
        h('textarea', {
          key: 'ta',
          className: 'iw-cf-result-input',
          ref: taRef,
          value: text,
          spellCheck: false,
          wrap: 'off',
          'aria-label': tr('gitConflictResult'),
          onChange: (event) => onChange(event.target.value),
          onScroll: sync,
        }),
      ]),
    ]),
  ])
}

/**
 * 「Git 合并 问题」：冲突文件列表。
 *
 * 双击文件进入三栏合并工具；全部解决后「完成合并」才可点。合并被中止或完成
 * 都会刷新整个工作区，和普通的 Git 写操作走同一条收尾。
 */
function IdeGitConflictsDialog({ store, state, tr, onClose }) {
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState('')
  const [selected, setSelected] = useState(0)
  const root = store.getState().rootPath

  const load = async () => {
    const result = await ideGitRequest(root, 'conflicts', {})
    if (result.ok !== true) {
      setError(result)
      return
    }
    setError(null)
    setData(result.value)
    setSelected(0)
  }

  useEffect(() => {
    void load()
  }, [])

  const loaded = data !== null
  const files = Array.isArray(data?.files) ? data.files : []
  const openFile = (path) => {
    if (busy !== '' || path === '') return
    store.setGitDialog({ kind: 'conflict-editor', path })
  }
  const openFirst = () => {
    const file = files[selected] ?? files[0]
    if (file !== undefined) openFile(file.path)
  }
  const finish = async () => {
    if (busy !== '') return
    setBusy('finish')
    setError(null)
    const result = await ideGitRequest(root, 'complete-merge', {})
    if (result.ok !== true) {
      setBusy('')
      setError(result)
      void load()
      return
    }
    store.setGitInfo(result.value.info)
    store.setGitDialog({ kind: 'merged', completed: result.value.completed })
    store.afterGitWrite()
  }
  const abort = async () => {
    if (busy !== '') return
    setBusy('abort')
    setError(null)
    const result = await ideGitRequest(root, 'abort-merge', {})
    if (result.ok !== true) {
      setBusy('')
      setError(result)
      return
    }
    store.setGitInfo(result.value.info)
    store.setGitDialog(null)
    store.afterGitWrite()
    store.setGitNotice(tr('gitAbortSuccess'))
  }

  const footer = [
    h('button', { key: 'abort', type: 'button', className: 'iw-btn', disabled: busy !== '', onClick: () => void abort() }, tr('gitConflictAbort')),
    h('button', {
      key: 'open',
      type: 'button',
      className: 'iw-btn',
      disabled: busy !== '' || files.length === 0,
      onClick: openFirst,
    }, tr('gitConflictSmartMerge')),
    h('button', {
      key: 'finish',
      type: 'button',
      className: 'iw-btn primary',
      disabled: busy !== '' || loaded !== true || files.length > 0,
      onClick: () => void finish(),
    }, busy === 'finish' ? tr('gitBusy') : tr('gitConflictFinish')),
  ]

  return h(IdeGitDialogCard, {
    title: tr('gitConflictsTitle'),
    subtitle: loaded !== true
      ? tr('gitConflictLoading')
      : (files.length === 0 ? tr('gitConflictsResolved') : tr('gitConflictsDesc')),
    tr,
    onClose,
    busy: busy !== '',
    footer,
  }, [
    data === null
      ? h('div', { key: 'loading', className: 'iw-cf-loading' }, tr('gitConflictLoading'))
      : h('div', { key: 'list', className: 'iw-cf-filelist' }, files.map((file, index) => h('div', {
        key: file.path,
        className: `iw-cf-file${index === selected ? ' active' : ''}`,
        role: 'button',
        tabIndex: 0,
        title: tr('gitConflictOpenHint'),
        onClick: () => setSelected(index),
        onDoubleClick: () => openFile(file.path),
        onKeyDown: (event) => {
          if (event.key === 'Enter') openFile(file.path)
          if (event.key === 'ArrowDown') {
            event.preventDefault()
            setSelected(Math.min(index + 1, files.length - 1))
          }
          if (event.key === 'ArrowUp') {
            event.preventDefault()
            setSelected(Math.max(index - 1, 0))
          }
        },
      }, [
        h('span', { key: 's', className: 'iw-cf-status' }, tr(IDE_GIT_CONFLICT_STATUS_KEYS[file.status] ?? 'gitConflictStatusBoth')),
        h('span', { key: 'p', className: 'iw-cf-path' }, file.path),
        h('span', { key: 'h', className: 'iw-cf-hint' }, tr('gitConflictOpenHint')),
      ]))),
    data !== null && files.length === 0
      ? h('div', { key: 'done', className: 'iw-cf-done' }, tr('gitConflictsDoneHint'))
      : null,
    h(IdeGitError, { key: 'err', error, tr }),
  ])
}

/**
 * 结果来源连线：把左右栏被选中的代码块和结果栏对应行连起来。
 *
 * 用一层绝对定位 SVG 覆盖三栏；不拦截鼠标，只负责画线。滚动任一侧或结果栏
 * 时重新量一次块的位置。
 */
function IdeConflictLinks({ origins }) {
  const ref = useRef(null)
  const [paths, setPaths] = useState([])

  useLayoutEffect(() => {
    const svg = ref.current
    if (svg === null) return
    const wrap = svg.parentElement
    const root = typeof svg.closest === 'function' ? svg.closest('.iw-conflict-editor') : null
    if (wrap === null || root === null || (origins ?? []).length === 0) {
      setPaths([])
      return
    }
    let frame = 0
    const measure = () => {
      const wrapRect = wrap.getBoundingClientRect()
      const boxOf = (attribute, groupId, side) => {
        const rows = [...root.querySelectorAll(`[${attribute}]`)].filter((row) => row.getAttribute(attribute) === groupId
          && row.getAttribute(attribute === 'data-cf-source-group' ? 'data-cf-source-side' : 'data-cf-result-side') === side)
        if (rows.length === 0) return null
        let top = Infinity
        let bottom = -Infinity
        let left = Infinity
        let right = -Infinity
        for (const row of rows) {
          const rect = row.getBoundingClientRect()
          top = Math.min(top, rect.top)
          bottom = Math.max(bottom, rect.bottom)
          left = Math.min(left, rect.left)
          right = Math.max(right, rect.right)
        }
        return { top, bottom, left, right }
      }
      const next = []
      for (const origin of origins ?? []) {
        const source = boxOf('data-cf-source-group', origin.groupId, origin.side)
        const target = boxOf('data-cf-result-group', origin.groupId, origin.side)
        const sourceScroll = root.querySelector(`[data-cf-side-scroll="${origin.side}"]`)
        if (source === null || target === null || sourceScroll === null) continue
        const sourceView = sourceScroll.getBoundingClientRect()
        const ours = origin.side === 'ours'
        const sx = (ours ? sourceView.right : sourceView.left) - wrapRect.left
        const tx = (ours ? target.left + 1 : target.right - 1) - wrapRect.left
        const sy = (source.top + source.bottom) / 2 - wrapRect.top
        const ty = (target.top + target.bottom) / 2 - wrapRect.top
        const midX = (sx + tx) / 2
        const bow = Math.max(2, Math.min(5, Math.abs(tx - sx) * 0.08))
        const midY = (sy + ty) / 2 - bow
        const d = `M ${sx.toFixed(1)} ${sy.toFixed(1)} Q ${midX.toFixed(1)} ${midY.toFixed(1)} ${tx.toFixed(1)} ${ty.toFixed(1)}`
        next.push({
          key: `${origin.groupId}:${origin.side}`,
          d,
          source: { x: sourceView.left - wrapRect.left - 1, y: source.top - wrapRect.top - 1, width: sourceView.width + 2, height: source.bottom - source.top + 2 },
          target: { x: target.left - wrapRect.left - 1, y: target.top - wrapRect.top - 1, width: target.right - target.left + 2, height: target.bottom - target.top + 2 },
        })
      }
      setPaths(next)
    }
    const schedule = () => {
      if (frame !== 0) return
      frame = requestAnimationFrame(() => {
        frame = 0
        measure()
      })
    }
    schedule()
    const scrollers = root.querySelectorAll('.iw-cf-code-scroll, .iw-cf-result-input')
    scrollers.forEach((node) => node.addEventListener('scroll', schedule, { passive: true }))
    globalThis.addEventListener('resize', schedule)
    return () => {
      if (frame !== 0) cancelAnimationFrame(frame)
      scrollers.forEach((node) => node.removeEventListener('scroll', schedule))
      globalThis.removeEventListener('resize', schedule)
    }
  }, [origins])

  return h('svg', { className: 'iw-cf-links', ref, 'aria-hidden': 'true' }, paths.flatMap((path) => [
    h('rect', {
      key: `${path.key}:source-frame`,
      className: 'iw-cf-frame',
      x: path.source.x,
      y: path.source.y,
      width: path.source.width,
      height: path.source.height,
      rx: 4,
    }),
    h('rect', {
      key: `${path.key}:target-frame`,
      className: 'iw-cf-frame',
      x: path.target.x,
      y: path.target.y,
      width: path.target.width,
      height: path.target.height,
      rx: 4,
    }),
    h('path', {
      key: `${path.key}:line`,
      className: 'iw-cf-link',
      d: path.d,
    }),
  ]))
}

function IdeGitConflictEditorDialog({ store, state, tr, onClose }) {
  const dialog = state.gitDialog ?? {}
  const path = typeof dialog.path === 'string' ? dialog.path : ''
  const root = store.getState().rootPath
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState('')
  const [conflictSides, setConflictSides] = useState({})
  const [conflictDropped, setConflictDropped] = useState({})
  const [appliedHunks, setAppliedHunks] = useState({})
  const [resultText, setResultText] = useState('')
  const [dirty, setDirty] = useState(false)
  const [current, setCurrent] = useState(0)
  const oursRef = useRef(null)
  const theirsRef = useRef(null)
  const middleRef = useRef(null)

  useEffect(() => {
    let cancelled = false
    setData(null)
    setError(null)
    setConflictSides({})
    setAppliedHunks({})
    setDirty(false)
    setCurrent(0)
    void ideGitRequest(root, 'conflict', { path }).then((result) => {
      if (cancelled) return
      if (result.ok !== true) {
        setError(result)
        return
      }
      if (result.value.resolved === true) {
        store.setGitDialog({ kind: 'conflicts' })
        return
      }
      setData(result.value)
    })
    return () => { cancelled = true }
  }, [path])

  const view = useMemo(() => {
    if (data === null) return null
    const lang = ideLangOf(path)
    const split = (value) => (value === null || value === undefined ? [] : String(value).split('\n'))
    const baseLines = split(data.base)
    const oursLines = split(data.ours)
    const theirsLines = split(data.theirs)
    const tokenize = (lines) => {
      let depth = 0
      const runs = lines.map((line) => {
        const tracked = ideTokenizeTracked(line, lang, depth)
        depth = tracked.depth
        return tracked.runs
      })
      return runs
    }
    return {
      lang,
      baseLines,
      oursLines,
      theirsLines,
      oursRuns: tokenize(oursLines),
      theirsRuns: tokenize(theirsLines),
      oursDiff: ideLineDiff(baseLines, oursLines),
      theirsDiff: ideLineDiff(baseLines, theirsLines),
      plan: ideMergePlan(baseLines, oursLines, theirsLines),
    }
  }, [data, path])

  const auto = useMemo(() => (view === null
    ? { lines: [], ranges: [] }
    : ideMergeResult(view.plan, conflictSides, appliedHunks)), [view, conflictSides, appliedHunks])
  const autoText = auto.lines.join('\n')

  useEffect(() => {
    if (view === null || dirty) return
    setResultText(autoText)
  }, [autoText, view, dirty])

  const conflicts = view === null ? [] : view.plan.groups.filter((group) => group.conflict)
  const currentConflict = conflicts[Math.min(current, Math.max(0, conflicts.length - 1))]
  const sideHasHunks = (group, side) => (side === 'ours' ? group.oursHunks : group.theirsHunks).length > 0
  const sideHandled = (group, side) => !sideHasHunks(group, side)
    || (conflictSides[group.id] ?? []).includes(side)
    || (conflictDropped[group.id] ?? []).includes(side)
  const groupHandled = (group) => sideHandled(group, 'ours') && sideHandled(group, 'theirs')
  const groupLine = (group) => Math.min(
    ...(group.oursHunks ?? []).map((hunk) => hunk.sideStart),
    ...(group.theirsHunks ?? []).map((hunk) => hunk.sideStart),
  )
  const locked = dirty
  const scrollLock = useRef(false)
  // 三栏垂直滚动联动：结果栏滚动时，左右版本栏按相同比例跟随。
  // 行数可能因接受/删除而变化，按滚动比例比写死行号更稳。
  useEffect(() => {
    const result = middleRef.current === null
      ? null
      : middleRef.current.querySelector('.iw-cf-result-input')
    const panes = [oursRef.current, result, theirsRef.current].filter((node) => node !== null)
    if (panes.length < 3) return undefined
    let frame = 0
    const rowsOf = (node) => Array.from(node.classList.contains('iw-cf-result-input')
      ? node.parentElement.querySelectorAll('.iw-cf-result-line')
      : node.querySelectorAll('.iw-cf-line'))
    const topRow = (rows, top) => {
      let low = 0
      let high = rows.length
      while (low < high) {
        const middle = Math.floor((low + high) / 2)
        if (rows[middle].offsetTop + rows[middle].offsetHeight <= top) low = middle + 1
        else high = middle
      }
      return Math.min(low, Math.max(0, rows.length - 1))
    }
    const sync = (source) => {
      if (scrollLock.current) return
      const sourceRows = rowsOf(source)
      if (sourceRows.length === 0) return
      const sourceRow = topRow(sourceRows, source.scrollTop)
      const ratio = (sourceRow + 0.5) / sourceRows.length
      scrollLock.current = true
      for (const node of panes) {
        if (node === source) continue
        const rows = rowsOf(node)
        if (rows.length === 0) continue
        const target = rows[Math.min(rows.length - 1, Math.floor(ratio * rows.length))]
        node.scrollTop = Math.max(0, target.offsetTop)
      }
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => { scrollLock.current = false })
    }
    const handlers = panes.map((node) => {
      const handler = () => sync(node)
      node.addEventListener('scroll', handler, { passive: true })
      return [node, handler]
    })
    return () => {
      cancelAnimationFrame(frame)
      for (const [node, handler] of handlers) node.removeEventListener('scroll', handler)
    }
  }, [view])
  const nonConflicting = view === null ? [] : view.plan.groups.filter((group) => !group.conflict)
  const allAutoApplied = nonConflicting.length > 0 && nonConflicting.every((group) => appliedHunks[group.id] === true)

  const goTo = (index) => {
    if (conflicts.length === 0) return
    const next = Math.max(0, Math.min(index, conflicts.length - 1))
    setCurrent(next)
    const group = conflicts[next]
    const scroll = (ref, line) => {
      if (ref.current === null || line === undefined) return
      ref.current.scrollTop = Math.max(0, line * 18 - 60)
    }
    scroll(oursRef, group.oursHunks[0]?.sideStart)
    scroll(theirsRef, group.theirsHunks[0]?.sideStart)
  }

  useEffect(() => {
    if (view !== null) goTo(0)
  }, [view])

  const decideConflict = (id, side, take) => {
    if (locked) return
    const index = conflicts.findIndex((group) => group.id === id)
    if (index >= 0 && index !== current) setCurrent(index)
    const accepted = (conflictSides[id] ?? []).includes(side)
    setConflictSides((previous) => {
      const sides = previous[id] ?? []
      const next = take
        ? (sides.includes(side) ? sides : [...sides, side])
        : sides.filter((entry) => entry !== side)
      return { ...previous, [id]: next }
    })
    setConflictDropped((previous) => {
      const dropped = previous[id] ?? []
      if (take || accepted) return { ...previous, [id]: dropped.filter((entry) => entry !== side) }
      return { ...previous, [id]: dropped.includes(side) ? dropped : [...dropped, side] }
    })
    setError(null)
  }

  const decideHunk = (id, take) => {
    if (locked) return
    setAppliedHunks((previous) => ({ ...previous, [id]: take === true }))
  }

  const decideAll = (side) => {
    if (locked) return
    const next = {}
    const other = side === 'ours' ? 'theirs' : 'ours'
    const dropped = {}
    for (const group of conflicts) {
      next[group.id] = [side]
      dropped[group.id] = [other]
    }
    setConflictSides(next)
    setConflictDropped(dropped)
    setError(null)
    const nextApplied = { ...appliedHunks }
    for (const group of nonConflicting) {
      const groupSide = group.oursHunks.length > 0 ? 'ours' : 'theirs'
      if (groupSide === side) nextApplied[group.id] = true
    }
    setAppliedHunks(nextApplied)
  }

  const applyNonConflicting = () => {
    if (locked) return
    const next = { ...appliedHunks }
    for (const group of nonConflicting) next[group.id] = true
    setAppliedHunks(next)
  }

  const resetAll = () => {
    setConflictSides({})
    setConflictDropped({})
    setAppliedHunks({})
    setDirty(false)
    setError(null)
  }

  const restoreAuto = () => {
    setDirty(false)
    setError(null)
  }

  const apply = async () => {
    if (busy) return
    if (!dirty) {
      const pending = conflicts.filter((group) => !groupHandled(group))
      if (pending.length > 0) {
        const first = pending.reduce((best, group) => (groupLine(group) < groupLine(best) ? group : best))
        const index = conflicts.indexOf(first)
        if (index >= 0) {
          setCurrent(index)
          goTo(index)
        }
        setError({ code: 'git-conflicts-unresolved' })
        return
      }
    }
    setBusy(true)
    setError(null)
    const result = await ideGitRequest(root, 'resolve', { path, text: resultText })
    if (result.ok !== true) {
      setBusy(false)
      setError(result)
      return
    }
    store.setGitInfo(result.value.info)
    store.setGitDialog({ kind: 'conflicts' })
    store.setGitNotice(tr('gitConflictFileResolved', { path }))
    void store.refreshVcs?.()
    void store.refreshTabs?.()
  }

  const applySide = async (side) => {
    if (busy) return
    setBusy(true)
    setError(null)
    const result = await ideGitRequest(root, 'resolve-side', { path, side })
    if (result.ok !== true) {
      setBusy(false)
      setError(result)
      return
    }
    store.setGitInfo(result.value.info)
    store.setGitDialog({ kind: 'conflicts' })
    store.setGitNotice(tr('gitConflictFileResolved', { path }))
    void store.refreshVcs?.()
  }

  const footer = [
    h('button', {
      key: 'all-ours',
      type: 'button',
      className: 'iw-btn',
      disabled: busy || locked,
      onClick: () => decideAll('ours'),
    }, tr('gitConflictAcceptAllOurs')),
    h('button', {
      key: 'all-theirs',
      type: 'button',
      className: 'iw-btn',
      disabled: busy || locked,
      onClick: () => decideAll('theirs'),
    }, tr('gitConflictAcceptAllTheirs')),
    h('span', { key: 'spacer', className: 'iw-cf-bar-spacer' }),
    h('button', { key: 'cancel', type: 'button', className: 'iw-btn', disabled: busy, onClick: onClose }, tr('gitCancel')),
    h('button', {
      key: 'apply',
      type: 'button',
      className: 'iw-btn primary',
      disabled: busy || data === null || data.binary === true || data.tooLarge === true,
      onClick: () => void apply(),
    }, busy ? tr('gitBusy') : tr('gitConflictApply')),
  ]

  const card = (children, extraFooter) => h(IdeGitDialogCard, {
    title: tr('gitConflictEditorTitle', { path }),
    subtitle: tr('gitConflictEditorHint'),
    tr,
    onClose,
    busy,
    className: 'iw-git-dialog iw-conflict-editor',
    bodyClass: 'iw-cf-body',
    footer: extraFooter ?? footer,
  }, children)

  if (data === null) {
    return card([
      h('div', { key: 'loading', className: 'iw-cf-loading' }, error === null ? tr('gitConflictLoading') : ''),
      h(IdeGitError, { key: 'err', error, tr }),
    ])
  }
  if (data.binary === true) {
    return card([
      h('div', { key: 'bin', className: 'iw-cf-message' }, tr('gitConflictBinary')),
      h(IdeGitError, { key: 'err', error, tr }),
    ], [
      h('button', { key: 'cancel', type: 'button', className: 'iw-btn', disabled: busy, onClick: onClose }, tr('gitCancel')),
      h('button', { key: 'ours', type: 'button', className: 'iw-btn', disabled: busy, onClick: () => void applySide('ours') }, tr('gitConflictUseOurs')),
      h('button', { key: 'theirs', type: 'button', className: 'iw-btn primary', disabled: busy, onClick: () => void applySide('theirs') }, tr('gitConflictUseTheirs')),
    ])
  }
  if (data.tooLarge === true) {
    return card([
      h('div', { key: 'big', className: 'iw-cf-message' }, tr('gitConflictTooLarge')),
      h(IdeGitError, { key: 'err', error, tr }),
    ], [
      h('button', { key: 'cancel', type: 'button', className: 'iw-btn', disabled: busy, onClick: onClose }, tr('gitCancel')),
    ])
  }
  if (view === null) {
    return card([h('div', { key: 'none', className: 'iw-cf-message' }, tr('gitConflictNoBlocks'))])
  }

  return card([
    h('div', { key: 'bar', className: 'iw-cf-bar' }, [
      h('span', { key: 'pos', className: 'iw-cf-position' }, tr('gitConflictPosition', {
        current: conflicts.length === 0 ? 0 : current + 1,
        total: conflicts.length,
      })),
      h('button', {
        key: 'prev',
        type: 'button',
        className: 'iw-git-iconbtn',
        title: tr('gitConflictPrev'),
        'aria-label': tr('gitConflictPrev'),
        disabled: current <= 0,
        onClick: () => goTo(current - 1),
      }, '\u2039'),
      h('button', {
        key: 'next',
        type: 'button',
        className: 'iw-git-iconbtn',
        title: tr('gitConflictNext'),
        'aria-label': tr('gitConflictNext'),
        disabled: current >= conflicts.length - 1,
        onClick: () => goTo(current + 1),
      }, '\u203a'),
      h('button', {
        key: 'nonconflict',
        type: 'button',
        className: 'iw-btn iw-cf-toolbar-btn',
        disabled: busy || locked || nonConflicting.length === 0 || allAutoApplied,
        onClick: applyNonConflicting,
      }, tr('gitConflictApplyNonConflicting')),
      h('button', {
        key: 'reset',
        type: 'button',
        className: 'iw-btn iw-cf-toolbar-btn',
        disabled: busy,
        onClick: resetAll,
      }, tr('gitConflictResetAll')),
      h('span', { key: 'sp', className: 'iw-cf-bar-spacer' }),
    ]),
    h('div', { key: 'panes-wrap', className: 'iw-cf-panes-wrap' }, [
      h('div', { key: 'panes', className: 'iw-cf-panes' }, [
        h(IdeConflictSidePane, {
        key: 'ours',
        side: 'ours',
        title: tr('gitConflictLocal'),
        lines: view.oursLines,
        runsByLine: view.oursRuns,
        diff: view.oursDiff,
        lang: view.lang,
        plan: view.plan,
        conflictSides,
        conflictDropped,
        appliedHunks,
        currentId: currentConflict === undefined ? -1 : currentConflict.id,
        locked,
        paneRef: oursRef,
        tr,
        onConflict: decideConflict,
        onHunk: decideHunk,
        onFocus: (id) => {
          const index = conflicts.findIndex((group) => group.id === id)
          if (index >= 0) goTo(index)
        },
      }),
      h(IdeConflictResultPane, {
        key: 'result',
        text: resultText,
        lang: view.lang,
        oursLines: view.oursLines,
        ranges: dirty ? [] : auto.ranges,
        origins: dirty ? [] : (auto.origins ?? []),
        dirty,
        paneRef: middleRef,
        tr,
        onChange: (next) => {
          setResultText(next)
          setDirty(true)
        },
        onRestore: restoreAuto,
      }),
        h(IdeConflictSidePane, {
          key: 'theirs',
          side: 'theirs',
          title: tr('gitConflictRemote'),
          lines: view.theirsLines,
          runsByLine: view.theirsRuns,
          diff: view.theirsDiff,
          lang: view.lang,
          plan: view.plan,
          conflictSides,
          conflictDropped,
          appliedHunks,
          currentId: currentConflict === undefined ? -1 : currentConflict.id,
          locked,
          paneRef: theirsRef,
          tr,
          onConflict: decideConflict,
          onHunk: decideHunk,
          onFocus: (id) => {
            const index = conflicts.findIndex((group) => group.id === id)
            if (index >= 0) goTo(index)
          },
        }),
      ]),
      h(IdeConflictLinks, {
        key: 'links',
        origins: dirty ? [] : (auto.origins ?? []),
      }),
    ]),
    h(IdeGitError, { key: 'err', error, tr }),
  ])
}
