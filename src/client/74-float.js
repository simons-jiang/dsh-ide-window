/**
 * The floating quick-ask card of the code workspace.
 *
 * Doubao puts a small assistant over whatever you are reading; this card does
 * the same for the workspace: it opens when the code workspace takes the centre
 * column, it talks to **the Session the workspace is bound to** (so the model is
 * whatever that Session already uses), and it carries the composer's own
 * controls — model, permission preset, a reference to the open file, and stop.
 *
 * Data comes from the Client `sessions` service (prompt, cancel, log window) and
 * `modelDirectories` (the same directory the composer's model chip renders from),
 * so nothing here guesses at the conversation's DOM or re-implements selection.
 */

/** How many messages the card keeps on screen. */
// How many event rows the card keeps. This used to be 6, which silently cut
// everything but the last few rows off a long turn; the card scrolls, so the
// whole tail of the log is worth keeping.
const IDE_FLOAT_MESSAGES = 200
/** 上拉回弹：到阈值自动加载更早一页（像素）。 */
const IDE_FLOAT_PULL_TRIGGER = 64
/** 回弹最多拉这么高，再多也没有意义。 */
const IDE_FLOAT_PULL_MAX = 96
/** 停止滚动这么久后回弹归零。 */
const IDE_FLOAT_PULL_IDLE_MS = 420

/** 表头标题最多显示多少个字（超出加省略号）。 */
const IDE_FLOAT_TITLE_CHARS = 20
/** Longest text a folded row shows once opened; longer payloads are clipped. */
const IDE_FLOAT_DETAIL_MAX = 6000
/** How long after `compositionend` an Enter still counts as "confirm the IME". */
const IDE_FLOAT_IME_SETTLE_MS = 80
/** Collapsed card: a 44px ball plus the 4px padding the shell adds. */
const IDE_FLOAT_BALL = 52
/** Gap between the collapsed ball and the window corner. */
const IDE_FLOAT_BALL_INSET = 44
/** Re-ask delays after a turn, while its summary is still being recorded. */
// A turn's summary is written after the reply lands, and a long turn can take
// tens of seconds to get there: keep asking instead of showing an older turn.
/** DSH's own body size: the card reads at the same measure as the chat. */
const IDE_FLOAT_FONT_SIZE = 14

/** Permission presets the workspace switch offers, in DSH's own order. */
const IDE_FLOAT_PERMISSIONS = [
  { id: 'read-only', labelKey: 'floatPermissionReadOnly' },
  { id: 'workspace-write', labelKey: 'floatPermissionWorkspace' },
  { id: 'danger-full-access', labelKey: 'floatPermissionFull' },
]

/** Text blocks of one message content array. */
function ideFloatTextOf(content) {
  if (!Array.isArray(content)) return ''
  const parts = []
  for (const block of content) {
    if (block !== null && typeof block === 'object' && block.type === 'text' && typeof block.text === 'string') {
      parts.push(block.text)
    }
  }
  return parts.join('\n').trim()
}

/** Files one `deliverables/presented` event declared, in order and de-duplicated. */
function ideFloatPresentedFilesOf(data) {
  const files = Array.isArray(data?.files) ? data.files : []
  const rows = []
  const seen = new Set()
  for (const file of files) {
    if (file === null || typeof file !== 'object') continue
    const path = typeof file.path === 'string' ? file.path.trim() : ''
    if (path === '' || seen.has(path)) continue
    seen.add(path)
    rows.push({
      path,
      description: typeof file.description === 'string' ? file.description : '',
    })
  }
  return rows
}

/**
 * One log window as the card's transcript.
 *
 * Only the two message kinds the user wrote and the model answered become rows:
 * tool calls, reasoning blocks and injected context are not a conversation. The
 * newest entries win, because the card is a glance, not the transcript view.
 *
 * @param entries - `SessionEventLikeEntry[]` from the retained binding.
 */
/**
 * The image parts of one message content array.
 *
 * The durable log never keeps raw image bytes: the Host promotes them to an
 * attachment reference (`{type:'image', attachment:{attachmentId,…}}`), and the
 * bytes come back through `session.readAttachment(ref)`.
 */
function ideFloatImagesOf(content) {
  if (!Array.isArray(content)) return []
  const images = []
  for (const part of content) {
    if (part === null || typeof part !== 'object' || part.type !== 'image') continue
    const attachment = part.attachment
    if (attachment === null || typeof attachment !== 'object') continue
    if (typeof attachment.attachmentId !== 'string' || attachment.attachmentId === '') continue
    // Keep the reference intact: the wire schema wants the complete reference
    // (`attachmentId` + `mediaType` + `bytes` + `width` + `height`), not a copy
    // with the fields the card happens to use.
    images.push({
      ...attachment,
      mediaType: typeof attachment.mediaType === 'string' ? attachment.mediaType : 'image/png',
    })
  }
  return images
}

/** `HH:MM` for a user row, the way the conversation stamps its bubble. */
function ideFloatClock(time) {
  if (!Number.isFinite(time) || time <= 0) return ''
  const date = new Date(time)
  const hours = String(date.getHours()).padStart(2, '0')
  const minutes = String(date.getMinutes()).padStart(2, '0')
  return `${hours}:${minutes}`
}

/**
 * One transcript row: a right-aligned bubble for the user with a clock and a
 * copy button underneath, plain full-width markdown for the assistant.
 */
/**
 * One folded row: a single line that opens into the payload behind it.
 *
 * Reasoning, context injections and Tool output are long — a single reasoning
 * block can be thousands of words — so every row keeps its own open state and
 * paints the body only when asked. Row keys are stable, so that state survives
 * the re-renders a running turn causes.
 */
function IdeFloatFold({ tone, icon, label, preview, detail }) {
  const [open, setOpen] = useState(false)
  return h('div', { className: `iw-float-fold iw-float-fold-${tone}${open ? ' open' : ''}` }, [
    h('button', {
      key: 'head',
      type: 'button',
      className: 'iw-float-fold-head',
      'aria-expanded': open,
      title: label,
      onClick: () => setOpen(!open),
    }, [
      h('span', { key: 'i', className: 'iw-float-fold-icon' }, icon),
      h('span', { key: 'l', className: 'iw-float-fold-label' }, label),
      preview === '' ? null : h('span', { key: 'p', className: 'iw-float-fold-preview' }, preview),
      h('span', { key: 'c', className: 'iw-float-fold-chevron' }, h(IdeChevronDownIcon, { size: 12 })),
    ]),
    open === true ? h('div', { key: 'body', className: 'iw-float-fold-body' }, h('pre', { key: 'pre', className: 'iw-float-fold-pre' }, detail)) : null,
  ])
}

/** How a finished Tool batch reads once opened: the call, its arguments, its output. */
function ideFloatCallsDetail(calls) {
  return (Array.isArray(calls) ? calls : []).map((call) => {
    const head = call.isError === true ? `${call.name} ✕ ${call.reason}`.trim() : String(call.name ?? '')
    return [
      `▸ ${head}`,
      String(call.argumentsText ?? ''),
      call.resultText === '' || call.resultText === undefined ? '' : `↳ ${call.resultText}`,
    ].filter((part) => part !== '').join('\n')
  }).join('\n\n')
}

/** 还没决定的审批数量：折叠成球时靠它在球上点一个告警点。 */
function ideFloatPendingApprovals(rows) {
  return Array.isArray(rows) ? rows.filter((row) => row?.role === 'approval' && row.pending === true).length : 0
}

/**
 * 卡片当前展示哪个会话。
 *
 * 默认跟随面板（`state.sessionId`）；设置里关掉「跟随当前会话」后，卡片只认自己
 * 钉住的那个 `state.floatSessionId`，DSH 里怎么切都不动。
 */
function ideFloatTargetSession(state) {
  const panel = typeof state?.sessionId === 'string' ? state.sessionId : ''
  if (state?.floatFollow !== false) return panel
  const pinned = typeof state?.floatSessionId === 'string' ? state.floatSessionId : ''
  return pinned !== '' ? pinned : panel
}

/**
 * 往回翻历史时的下一步。判定与副作用分开，方便测。
 *
 * `hasMore` 只说明窗口里还有没有更早的**页**；卡片自己还有 `rowLimit` 这个渲染上限，
 * 两者不是一回事——早先只看 `hasMore`，于是在「上限截掉了更早的行」时也宣布
 * 「已经到会话开头」，和 DSH 对话显示的开头对不上（用户实测反馈）。
 */
function ideFloatOlderStep(state) {
  const hasMore = state?.hasMore === true
  const total = Number(state?.total ?? 0)
  const limit = Number(state?.limit ?? 0)
  const history = state?.history === true
  if (state?.loadable === false) return 'none'
  if (hasMore) return 'load'
  // 窗口没有更早的页了，但手里的行还没放完：先放开上限。
  if (total > limit) return 'raise'
  // 放完了，但正文还停在「本轮状态板」：先展开整段已加载的历史。
  if (!history) return 'expand'
  return 'start'
}

/** 会话的模式：`agentPreset` 投影的值（字符串或 `{currentValue}`，没配置就是空）。 */
function ideFloatPresetId(value) {
  if (typeof value === 'string') return value
  if (value !== null && typeof value === 'object' && typeof value.currentValue === 'string') return value.currentValue
  return ''
}

/** 模式的名字：自定义预设用自己的名字，内置预设交给调用方翻译，最后兜底 id。 */
function ideFloatPresetName(presets, id, translate) {
  if (typeof id !== 'string' || id === '') return ''
  const entry = Array.isArray(presets) ? presets.find((item) => item?.id === id) : undefined
  const named = typeof entry?.name === 'string' ? entry.name.trim() : ''
  if (named !== '') return named
  const text = typeof translate === 'function' ? translate(id) : ''
  return typeof text === 'string' && text !== '' ? text : id
}

/**
 * 到顶继续上滑的手势：累积回弹距离，到阈值回调 `load`。
 *
 * 返回解绑函数。所有可变输入都走 `api`（`pull` 是同一个对象引用、`setPull` 是稳定的
 * setState），所以监听器不需要随每次渲染重建。
 */
function createOlderGesture(node, api) {
  const settle = (timer) => {
    if (timer !== 0) globalThis.clearTimeout(timer)
  }
  const reset = () => {
    api.pull.value = 0
    api.setPull(0)
  }
  const decay = () => {
    settle(api.pull.timer)
    api.pull.timer = globalThis.setTimeout(reset, IDE_FLOAT_PULL_IDLE_MS)
  }
  const push = (distance) => {
    if (api.isBusy() === true) return
    if (node.scrollTop > 2) return
    const next = Math.min(IDE_FLOAT_PULL_MAX, api.pull.value + distance)
    api.pull.value = next
    api.setPull(next)
    if (next >= IDE_FLOAT_PULL_TRIGGER) {
      settle(api.pull.timer)
      reset()
      api.load({ reveal: true })
      return
    }
    decay()
  }
  const onWheel = (event) => {
    if (event.deltaY >= 0) return
    // 到顶了才拦：否则正常滚动会被吃掉。
    if (node.scrollTop > 2) return
    event.preventDefault()
    push(-event.deltaY)
  }
  let touchY = null
  const onTouchStart = (event) => {
    touchY = event.touches?.[0]?.clientY ?? null
  }
  const onTouchMove = (event) => {
    if (touchY === null) return
    const y = event.touches?.[0]?.clientY ?? touchY
    const delta = y - touchY
    touchY = y
    if (delta <= 0) return
    if (node.scrollTop > 2) return
    push(delta)
  }
  const onTouchEnd = () => {
    touchY = null
    decay()
  }
  node.addEventListener('wheel', onWheel, { passive: false })
  node.addEventListener('touchstart', onTouchStart, { passive: true })
  node.addEventListener('touchmove', onTouchMove, { passive: true })
  node.addEventListener('touchend', onTouchEnd, { passive: true })
  return () => {
    settle(api.pull.timer)
    node.removeEventListener('wheel', onWheel)
    node.removeEventListener('touchstart', onTouchStart)
    node.removeEventListener('touchmove', onTouchMove)
    node.removeEventListener('touchend', onTouchEnd)
  }
}

/** 表头标题最多 `limit` 个字，超出用省略号——再长就分不清是哪个会话了。 */
function ideFloatTitleText(text, limit = IDE_FLOAT_TITLE_CHARS) {
  const value = String(text ?? '').trim()
  const chars = [...value]
  if (chars.length <= limit) return value
  return `${chars.slice(0, limit).join('')}…`
}

/**
 * 一个工作区固定一个色相：同一个目录永远是同一个颜色，不同工作区尽量分开。
 * 只给表头标题上色，且和正文主色混合，浅色/深色主题下都保持可读。
 */
function ideFloatWorkspaceHue(path) {
  // 同一个工作区的写法可能差一个尾斜杠（Windows 还可能用反斜杠）：先归一化，
  // 否则 `/ws/a` 和 `/ws/a/` 会拿到两种颜色，菜单行和标题也会对不上。
  const text = String(path ?? '').trim().replace(/\\/g, '/').replace(/\/+$/, '')
  if (text === '') return 214
  let hash = 0
  for (let index = 0; index < text.length; index += 1) {
    hash = (hash * 33 + text.charCodeAt(index)) % 360
  }
  return hash
}

/**
 * 表头标题的色相属于「卡片里这个会话的工作区」，不是面板当前的工作区。
 *
 * 卡片可以不跟随面板（`floatFollow` 关掉后钉在一个会话上）：这时切面板的
 * 工作区，卡片里的会话没变、颜色却跟着变，那条颜色就没有任何含义了。优先取
 * 这个会话所属的会话分组（会话菜单里那一行用的是同一个 hue），其次是工作区
 * 账本给的目录、会话行自己的 cwd，最后才退回面板根目录。
 *
 * @returns 0–359 的色相。
 */
function ideFloatTitleHue(sessionGroups, currentRow, rootPath, workspacePath = '') {
  const groups = Array.isArray(sessionGroups) ? sessionGroups : []
  const sessionId = typeof currentRow?.sessionId === 'string' ? currentRow.sessionId : ''
  const owner = groups.find((group) => group?.ungrouped !== true
    && Array.isArray(group?.sessions)
    && group.sessions.some((row) => row?.sessionId === sessionId))
  if (owner !== undefined && Number.isInteger(owner.hue)) return owner.hue
  for (const candidate of [workspacePath, currentRow?.cwd]) {
    if (typeof candidate === 'string' && candidate !== '') return ideFloatWorkspaceHue(candidate)
  }
  return ideFloatWorkspaceHue(rootPath ?? '')
}

/**
 * 这个会话属于哪个工作区目录。
 *
 * `sessions.list` 可能只列当前工作区的会话：切到别的工作区之后，卡片钉住的
 * 那个会话就不再有一行，但工作区账本仍然记着它属于谁。没有这份账本，标题
 * 的颜色（和没标题时的兜底名称）只能退回面板根目录，于是「会话没换、颜色
 * 却变了」（用户实测反馈）。
 *
 * @returns 账本里的工作区路径；账本里没有这个会话时是空串。
 */
function ideFloatSessionWorkspace(workspaces, sessionId) {
  if (typeof sessionId !== 'string' || sessionId === '') return ''
  const list = Array.isArray(workspaces) ? workspaces : []
  for (const space of list) {
    if (space === null || typeof space !== 'object') continue
    const ids = Array.isArray(space.sessionIds) ? space.sessionIds : []
    if (!ids.includes(sessionId)) continue
    if (typeof space.path === 'string' && space.path !== '') return space.path
  }
  return ''
}

/** 审批结果的一句话说法；后续版本出现新结果时原样显示，不吞掉。 */
function ideFloatApprovalOutcome(outcome, tr) {
  const value = String(outcome ?? '')
  const labels = {
    'allowed-once': 'floatApprovalAllowed',
    rejected: 'floatApprovalRejected',
    cancelled: 'floatApprovalCancelled',
    unavailable: 'floatApprovalUnavailable',
  }
  const key = labels[value]
  return key === undefined ? `${tr('floatApprovalSettled')} · ${value}`.trim() : tr(key)
}

function ideFloatRow(row, tr, io) {
  // openInWorkspace 必须从 io 里取：它是 IdeFloatingAsk 的 prop，不在这个
  // 模块的作用域里，直接引用会抛 ReferenceError——那一行在渲染时就执行，
  // 整个消息因此被下面的 catch 兜底成纯文本（用户实测：markdown 全变原样）。
  const { setViewing, store, pictures, openInWorkspace, openFile } = io
  // Compact (the default) is about WHICH rows show, not about cutting the text:
  // the answer keeps its full markdown. Your own message is the exception — it
  // renders as plain pre-wrapped text, because the markdown renderer collapses
  // single newlines and a two-line message arrived as one.
  const compact = io.detail !== true
  // A finished Tool batch: 「执行了命令」 (or the finished wording) that opens
  // into every call of the batch with its arguments and output.
  if (row.role === 'step') {
    return h(IdeFloatFold, {
      key: row.key,
      tone: 'step',
      icon: h(IdeTerminalIcon, { size: 15 }),
      label: ideFloatStepTitle(row.kinds ?? [], tr),
      preview: row.detail === undefined || row.detail === '' ? '' : row.detail,
      detail: ideFloatCallsDetail(row.calls),
    })
  }
  // The model's own reasoning, folded: one line, the full text on demand.
  if (row.role === 'reasoning') {
    return h(IdeFloatFold, {
      key: row.key,
      tone: 'reasoning',
      icon: h(IdeThinkIcon, { size: 14 }),
      label: tr('floatThink'),
      preview: ideFloatPreview(row.text),
      detail: ideFloatDetail(row.text, IDE_FLOAT_DETAIL_MAX, tr),
    })
  }
  // Everything the agent was told that a human did not type: AGENTS.md, time,
  // runtime context, skill catalog, compaction checkpoints, job status.
  if (row.role === 'context') {
    const labelKey = IDE_FLOAT_CONTEXT_LABELS[row.kind]
    return h(IdeFloatFold, {
      key: row.key,
      tone: 'context',
      icon: h(IdeContextIcon, { size: 14 }),
      label: `${tr('floatContext')} · ${labelKey === undefined ? row.kind : tr(labelKey)}`,
      preview: ideFloatPreview(row.text),
      detail: ideFloatDetail(row.text, IDE_FLOAT_DETAIL_MAX, tr),
    })
  }
  // Every other event: approvals, background jobs, compaction, retries, todo
  // lists, model and permission changes, tool registry edits, unknown types.
  if (row.role === 'notice') {
    return h(IdeFloatFold, {
      key: row.key,
      tone: 'notice',
      icon: h(IdeNoticeIcon, { size: 14 }),
      label: row.labelKey === undefined || row.labelKey === '' ? row.kind : tr(row.labelKey),
      preview: ideFloatPreview(row.text),
      detail: row.text === '' ? row.kind : ideFloatDetail(`[${row.kind}]\n${row.text}`, IDE_FLOAT_DETAIL_MAX, tr),
    })
  }
  // Questions cannot be answered here: DSH only accepts the answer in the
  // Conversation, so the card's button navigates there instead.
  const goToChat = typeof io.goToChat === 'function' ? io.goToChat : () => {}
  // 审批也一样：`approval/request` 是 waterfall 事件，唯一的作答入口是 DSH 自己的
  // 审批插件（它把审批卡挂在对话的输入区）。插件再抢这份事件会把对话那张卡顶掉，
  // 一旦卡片被收起，审批就彻底没人能答。所以这里只展示 + 把人送回对话。
  if (row.role === 'approval') {
    const settled = row.pending !== true
    return h('div', { key: row.key, className: 'iw-float-row' }, [
      h('div', { key: 'card', className: `iw-float-ask iw-float-approval${settled ? ' iw-float-approval-done' : ''}` }, [
        h('div', { key: 'head', className: 'iw-float-ask-head' }, [
          h('div', { key: 'e', className: 'iw-float-ask-eyebrow' },
            settled ? tr('floatApprovalSettled') : tr('floatApprovalPending')),
          h('div', { key: 't', className: 'iw-float-ask-title' },
            row.tool === '' ? tr('floatApprovalTitle') : `${tr('floatApprovalTool')} · ${row.tool}`),
        ]),
        row.reason === '' ? null : h('div', { key: 'r', className: 'iw-float-approval-reason' }, row.reason),
        h('div', { key: 'foot', className: 'iw-float-ask-foot' }, [
          h('span', { key: 'hint', className: 'iw-float-ask-hint' },
            settled ? ideFloatApprovalOutcome(row.outcome, tr) : tr('floatApprovalHint')),
          settled
            ? null
            : h('button', {
              key: 'go',
              type: 'button',
              className: 'iw-btn primary iw-float-ask-go',
              onClick: () => { goToChat() },
            }, tr('floatApprovalGo')),
        ]),
      ]),
    ])
  }
  if (row.role === 'files') {
    return h('div', { key: row.key, className: 'iw-float-row iw-float-files' }, [
      h('span', { key: 'who', className: 'iw-float-who' }, tr('floatFiles')),
      h('div', { key: 'list', className: 'iw-float-filelist' }, (row.files ?? []).map((file) => h('button', {
        key: file.path,
        type: 'button',
        className: 'iw-float-file',
        title: file.path,
        onClick: () => {
          // Same entry point as the conversation's file cards: open the file in
          // the workspace and switch the panel to it.
          const opened = typeof openInWorkspace === 'function'
            ? openInWorkspace(file.path) === true
            : store.openAt(file.path) === true
          if (opened !== true) store.setNotice(`${tr('floatOpenFailed')}: ${file.path}`)
        },
      }, [
        h('span', { key: 'n', className: 'iw-float-file-name' }, ideBasename(file.path)),
        file.description === '' ? null : h('span', { key: 'd', className: 'iw-float-file-desc' }, file.description),
      ]))),
    ])
  }
  // Shaped like the conversation: the user side is a right-aligned bubble with
  // a clock and a copy button under it, the assistant side is plain full-width
  // markdown. No "you"/"assistant" captions.
  const body = row.text === '' ? null : h(IdeFloatMarkdown, { key: 'text', text: row.text, tr, store, openFile: openFile ?? openInWorkspace })
  const pics = row.images === undefined || row.images.length === 0 ? null : h('div', { key: 'pics', className: 'iw-float-pics' }, row.images.map((image, index) => {
    const url = pictures[image.attachmentId] ?? ''
    // 还没读到用骨架，读失败用一行提示（`''` 是「试过了、失败」的标记）。
    if (url === '') {
      return Object.prototype.hasOwnProperty.call(picturesRef.current, image.attachmentId)
        ? h('div', { key: `pic${index}`, className: 'iw-float-pic iw-float-pic-missing' }, `${tr('floatImageMissing')}${image.name === undefined ? '' : ` · ${image.name}`}`)
        : h('div', { key: `pic${index}`, className: 'iw-float-pic iw-float-pic-wait' })
    }
    return h('img', {
      key: `pic${index}`,
      className: 'iw-float-pic',
      src: url,
      alt: image.name ?? '',
      title: tr('floatPreviewImage'),
      draggable: false,
      // Right-clicking here offers the app's own "Copy", which pastes the file
      // name instead of the picture.
      onContextMenu: (event) => event.preventDefault(),
      onClick: () => setViewing({ url, name: image.name ?? '' }),
    })
  }))
  if (row.role === 'question') {
    const picked = Array.isArray(row.answers) ? row.answers : []
    // Answered: the compact bubble the conversation leaves behind. Open: the
    // full card, so the question is readable without leaving the workspace.
    if (picked.length > 0) {
      return h('div', { key: row.key, className: 'iw-float-row iw-float-user' }, [
        h('div', { key: 'bubble', className: 'iw-float-bubble iw-float-question' }, [
          row.header === '' ? null : h('div', { key: 'h', className: 'iw-float-q-head' }, row.header),
          h('div', { key: 'q', className: 'iw-float-q-ask' }, row.question),
          h('div', { key: 'a', className: 'iw-float-q-answer' }, picked.join(tr('listSeparator'))),
        ]),
      ])
    }
    const options = Array.isArray(row.options) ? row.options : []
    return h('div', { key: row.key, className: 'iw-float-row' }, [
      h('div', { key: 'card', className: 'iw-float-ask' }, [
        h('div', { key: 'head', className: 'iw-float-ask-head' }, [
          row.header === '' ? null : h('div', { key: 'e', className: 'iw-float-ask-eyebrow' }, row.header),
          h('div', { key: 't', className: 'iw-float-ask-title' }, row.question),
        ]),
        options.length === 0 ? null : h('div', { key: 'o', className: 'iw-float-ask-options' },
          options.map((option, index) => h('div', {
            key: `o${index}`,
            className: 'iw-float-ask-option',
          }, [
            h('span', { key: 'n', className: 'iw-float-ask-index' }, String(index + 1)),
            h('span', { key: 'l', className: 'iw-float-ask-label' }, option.label),
            option.description === ''
              ? null
              : h('span', { key: 'd', className: 'iw-float-ask-desc' }, option.description),
          ]))),
        h('div', { key: 'foot', className: 'iw-float-ask-foot' }, [
          h('span', { key: 'hint', className: 'iw-float-ask-hint' }, tr('floatQuestionHint')),
          h('button', {
            key: 'go',
            type: 'button',
            className: 'iw-btn primary iw-float-ask-go',
            onClick: () => { goToChat() },
          }, tr('floatQuestionGo')),
        ]),
      ]),
    ])
  }
  if (row.role === 'user') {
    const clock = ideFloatClock(row.time)
    const said = compact && row.text !== ''
      ? h('div', { key: 'text', className: 'iw-float-pre', title: row.text }, row.text)
      : body
    return h('div', { key: row.key, className: 'iw-float-row iw-float-user' }, [
      h('div', { key: 'bubble', className: 'iw-float-bubble' }, [said, pics].filter((part) => part !== null)),
      h('div', { key: 'meta', className: 'iw-float-meta' }, [
        clock === '' ? null : h('span', { key: 'clock', className: 'iw-float-clock' }, clock),
        row.text === '' ? null : h('button', {
          key: 'copy',
          type: 'button',
          className: 'iw-float-copy',
          title: tr('floatCopyMessage'),
          onClick: () => { ideCopyWithNotice(store, tr, row.text) },
        }, h(IdeCopyIcon, { size: 13 })),
      ].filter((part) => part !== null)),
    ])
  }
  // The answer is the point: it renders whole, exactly as the conversation
  // shows it. Only the activity line above the composer is a summary — that is
  // the one that gets an ellipsis.
  return h('div', { key: row.key, className: 'iw-float-row iw-float-assistant' }, [body, pics].filter((part) => part !== null))
}

/**
 * The questions inside an `ask_user_question` call. `arguments` is a JSON string
 * on the wire; anything unparseable yields no rows rather than a broken card.
 */
function ideFloatQuestionsOf(argumentText) {
  let parsed
  try {
    parsed = typeof argumentText === 'string' ? JSON.parse(argumentText) : argumentText
  } catch (error) {
    ideLogRecord('warn', 'float', 'question arguments unreadable', { error: String(error) })
    return []
  }
  const list = Array.isArray(parsed?.questions) ? parsed.questions : []
  return list.map((entry) => ({
    id: String(entry?.id ?? ''),
    header: String(entry?.header ?? ''),
    question: String(entry?.question ?? ''),
    multiSelect: entry?.multiSelect === true || entry?.multi_select === true,
    options: (Array.isArray(entry?.options) ? entry.options : []).map((option) => ({
      label: String(option?.label ?? ''),
      description: String(option?.description ?? ''),
    })).filter((option) => option.label !== ''),
  })).filter((entry) => entry.question !== '')
}

/** Question id → the labels the user picked, read off the tool results. */
function ideFloatAnswers(entries) {
  const answers = new Map()
  if (!Array.isArray(entries)) return answers
  for (const entry of entries) {
    const event = entry?.event
    if (event?.type !== 'tool/result') continue
    const text = ideFloatTextOf(event.data?.message?.content)
    if (!text.includes('answers')) continue
    let parsed
    try {
      parsed = JSON.parse(text)
    } catch (error) {
      continue
    }
    for (const answer of Array.isArray(parsed?.answers) ? parsed.answers : []) {
      const picked = [
        ...(Array.isArray(answer?.selected) ? answer.selected.map(String) : []),
        ...(typeof answer?.custom === 'string' && answer.custom !== '' ? [answer.custom] : []),
      ]
      if (picked.length > 0) answers.set(String(answer?.id ?? ''), picked)
    }
  }
  return answers
}

/** Where a `user/message` that no human typed came from, as a label key. */
const IDE_FLOAT_CONTEXT_LABELS = {
  'agent-instructions': 'floatCtxAgentInstructions',
  'time-context': 'floatCtxTime',
  'runtime-context': 'floatCtxRuntime',
  'skill-catalog': 'floatCtxSkills',
  'compact-checkpoint': 'floatCtxCompact',
  'tool-jobs': 'floatCtxJobs',
  'user-approval': 'floatCtxApproval',
}

/**
 * Events that carry no user-visible content: turn/step bookkeeping, the
 * log-only request header, the seed marker, a retry that already prints its
 * cause, and an inbox splice the queue strip already shows. Painting them would
 * add ~14 000 empty rows to a long session.
 */
const IDE_FLOAT_SILENT_EVENTS = new Set([
  'turn/start', 'step/start', 'step/end', 'request/header',
  'session/end-seed', 'llm/retry-started', 'agent/inbox/spliced',
  // The session-log upload ack: one per flush, no human-readable content.
  'session-log-deepseek/delivery-accepted',
])

/** One line of an event for the collapsed row: whitespace folded, tail clipped. */
function ideFloatPreview(text, max = 160) {
  const flat = String(text ?? '').replace(/\s+/gu, ' ').trim()
  return flat.length > max ? `${flat.slice(0, max)}…` : flat
}

/**
 * The body of an opened row: line breaks kept, runaway payloads clipped.
 *
 * The truncation note is as localized as the rest of the card — the row text is
 * data, but「已截断」is copy.
 */
function ideFloatDetail(text, max = IDE_FLOAT_DETAIL_MAX, tr) {
  const body = String(text ?? '').trim()
  if (body.length <= max) return body
  const translate = typeof tr === 'function' ? tr : (key) => key
  return `${body.slice(0, max)}\n${translate('floatTruncated', { count: body.length })}`
}

/** `tool/call.arguments` is the model's raw JSON string; pretty-print when it parses. */
function ideFloatArgumentsText(raw) {
  try {
    return JSON.stringify(JSON.parse(String(raw ?? '')), null, 2)
  } catch (error) {
    return String(raw ?? '')
  }
}

/** `callId` → the settled Tool result, so a batch can carry what it produced. */
function ideFloatToolResults(entries) {
  const results = new Map()
  if (!Array.isArray(entries)) return results
  for (const entry of entries) {
    const event = entry?.event
    if (event?.type !== 'tool/result') continue
    const callId = String(event.data?.message?.toolCallId ?? '')
    if (callId === '') continue
    results.set(callId, {
      text: ideFloatTextOf(event.data?.message?.content),
      isError: event.data?.message?.isError === true,
      reason: String(event.data?.error?.reason ?? event.data?.error?.code ?? ''),
    })
  }
  return results
}

/** The last failure inside an `assistant/attempt` stream, as readable text. */
function ideFloatAttemptFailure(stream) {
  const records = Array.isArray(stream) ? stream : []
  for (let index = records.length - 1; index >= 0; index -= 1) {
    const chunk = records[index]?.chunk
    if (chunk?.type !== 'finish') continue
    const failure = chunk.reason?.failure
    if (failure === undefined || failure === null) return String(chunk.reason?.kind ?? '')
    return `${failure.code ?? ''} ${failure.message ?? ''}`.trim()
  }
  return ''
}

/** A todo list as plain lines, marked by state. */
function ideFloatTodoText(todos) {
  return (Array.isArray(todos) ? todos : [])
    .map((todo) => {
      const mark = todo?.status === 'completed' ? '✓' : todo?.status === 'in_progress' ? '▸' : '·'
      return `${mark} ${String(todo?.content ?? '')}`
    })
    .join('\n')
}

/**
 * Everything else that lands in the log, as `{ labelKey, text }`; null means the
 * event says nothing a person can read (a completed turn end).
 */
function ideFloatNotice(event, tr) {
  const translate = typeof tr === 'function' ? tr : (key) => key
  const detail = (text) => ideFloatDetail(text, IDE_FLOAT_DETAIL_MAX, translate)
  const data = event?.data ?? {}
  switch (event?.type) {
    case 'turn/end':
      if (data.reason?.kind === 'completed') return null
      return { labelKey: 'floatNoticeTurnAborted', text: detail(JSON.stringify(data.reason ?? {}, null, 2)) }
    case 'assistant/attempt':
      return { labelKey: 'floatNoticeAttempt', text: detail(ideFloatAttemptFailure(data.stream)) }
    case 'llm/retry':
      return {
        labelKey: 'floatNoticeRetry',
        text: detail(`${translate('floatRetryCount', { retry: data.retry ?? '?', max: data.maxRetries ?? '?' })}\n${data.failure?.code ?? ''} ${data.failure?.message ?? ''}`.trim()),
      }
    case 'approval/policy':
      return { labelKey: 'floatNoticeApprovalPolicy', text: String(data.policy ?? '') }
    case 'workspace/changes':
      return { labelKey: 'floatNoticeWorkspace', text: Number.isFinite(data.turn) ? translate('floatTurnCount', { turn: data.turn }) : '' }
    case 'job/registered':
      return { labelKey: 'floatNoticeJob', text: detail(`${data.kind ?? ''} · ${data.label ?? ''}`) }
    case 'job/settled':
      return { labelKey: 'floatNoticeJobDone', text: detail(`${data.kind ?? ''} · ${data.label ?? ''}`) }
    case 'compaction/start':
      return { labelKey: 'floatNoticeCompaction', text: translate('floatCompactionStart') }
    case 'compaction/end':
      return { labelKey: 'floatNoticeCompaction', text: translate('floatCompactionEnd') }
    case 'compaction/summary':
      return { labelKey: 'floatNoticeCompactionSummary', text: detail(ideFloatTextOf(data.summary)) }
    case 'compaction/prune':
      return { labelKey: 'floatNoticePrune', text: `${Number(data.shadowedTokenCount ?? 0)} tokens` }
    case 'todo/write':
      return { labelKey: 'floatNoticeTodo', text: detail(ideFloatTodoText(data.todos)) }
    case 'model/selection':
      return { labelKey: 'floatNoticeModel', text: `${data.provider ?? ''} / ${data.model ?? ''}` }
    case 'permission/preset':
      return { labelKey: 'floatNoticePermission', text: String(data.preset ?? '') }
    case 'sandbox/mode':
      return { labelKey: 'floatNoticeSandbox', text: String(data.mode ?? '') }
    case 'request/context':
      return {
        labelKey: 'floatNoticeRequest',
        text: `${data.provider ?? ''} / ${data.model ?? ''}\ncontextWindow: ${data.contextWindow ?? ''}\nsystemPromptUpdate: ${data.systemPromptUpdate ?? ''}`,
      }
    case 'session/title':
      return { labelKey: 'floatNoticeTitle', text: `${data.title ?? ''}\n(${data.source?.kind ?? ''})` }
    case 'session/title-llm-request':
      return {
        labelKey: 'floatNoticeTitleRequest',
        text: `${data.titleProvider ?? ''}\n${data.route?.provider ?? ''} / ${data.route?.model ?? ''}`,
      }
    case 'system/message':
      return { labelKey: 'floatNoticeSystem', text: detail(ideFloatTextOf(data.message?.content)) }
    case 'developer/message': {
      const blocks = Array.isArray(data.message?.content) ? data.message.content : []
      const lines = blocks.map((block) => {
        const sign = block?.type === 'tool-addition' ? '+' : block?.type === 'tool-removal' ? '-' : '·'
        return `${sign} ${String(block?.toolName ?? block?.type ?? '')}`
      })
      return { labelKey: 'floatNoticeTools', text: detail(lines.join('\n')) }
    }
    default:
      return { labelKey: 'floatEvent', text: detail(JSON.stringify(data, null, 2)) }
  }
}

function ideFloatTranscript(entries, limit = IDE_FLOAT_MESSAGES, tr) {
  if (!Array.isArray(entries)) return []
  const answers = ideFloatAnswers(entries)
  const results = ideFloatToolResults(entries)
  const rows = []
  // Tool calls collapse into one line per batch, in the order they ran. The last
  // batch stays `open` until the Session stops, so the card can word it as
  // 「正在运行命令」 and pin it under the clock.
  let batch = { calls: [], seq: 0, ids: new Set() }
  const flushBatch = () => {
    if (batch.calls.length === 0) return
    const names = batch.calls.map((call) => call.name)
    const kinds = []
    for (const name of names) {
      const kind = ideFloatStepKind(name)
      if (!kinds.includes(kind)) kinds.push(kind)
    }
    const detail = batch.calls[batch.calls.length - 1]?.summary ?? ''
    // A call with no `tool/result` yet means this batch is still executing; the
    // live line keys off that instead of off "the newest event is tool/call",
    // because a run emits job/registered, workspace notices and more meanwhile.
    const pending = batch.calls.some((call) => call.callId === '' || results.get(call.callId) === undefined)
    rows.push({ key: `s${batch.seq}`, role: 'step', kinds, names, calls: batch.calls, detail, open: true, pending, seq: batch.seq })
    batch = { calls: [], seq: 0, ids: new Set() }
  }
  for (const entry of entries) {
    // A transient entry is one streamed delta of the message being written, not
    // an event: painting them produced dozens of identical 「事件 {attemptId…}」
    // rows during a single answer. The settled `assistant/message` carries the
    // whole text, and the live tail is painted in the card's footer instead.
    if (entry?.type === 'transient') continue
    const event = entry?.event
    if (event === null || typeof event !== 'object') continue
    if (event.type === 'tool/call') {
      const name = String(event.data?.name ?? '')
      // The question card is its own row, so it never joins a Tool batch.
      if (name !== '' && name !== 'ask_user_question') {
        // A replayed call can appear twice in the stream; one row per call.
        const callId = String(event.data?.callId ?? '')
        if (callId !== '' && batch.ids.has(callId)) continue
        if (callId !== '') batch.ids.add(callId)
        if (batch.seq === 0) batch.seq = event.seq
        const settled = results.get(callId)
        batch.calls.push({
          callId,
          name,
          argumentsText: ideFloatArgumentsText(event.data?.arguments),
          summary: ideFloatCallDetail(name, event.data?.arguments),
          resultText: settled?.text ?? '',
          isError: settled?.isError ?? false,
          reason: settled?.reason ?? '',
        })
        continue
      }
    }
    // Only a row that actually renders closes the batch: step boundaries emit
    // empty assistant messages, and flushing on those would split one batch
    // into a line per call.
    const renders = event.type === 'user/message'
      ? true
      : event.type === 'assistant/message'
        ? event.data?.message?.content?.some?.((part) => part?.type === 'text' ? String(part.text ?? '') !== ''
          : part?.type === 'image' || part?.type === 'reasoning') === true
        : event.type === 'deliverables/presented' || (event.type === 'tool/call' && event.data?.name === 'ask_user_question')
    if (renders) flushBatch()
    if (event.type === 'user/message') {
      const source = String(event.data?.source?.kind ?? 'user')
      const content = event.data?.content
      const text = ideFloatTextOf(content)
      if (source !== 'user') {
        // A synthetic context injection: the card shows it instead of dropping
        // it, because "the agent was told something" is part of the record.
        if (text !== '') {
          rows.push({ key: `c${event.seq}`, role: 'context', kind: source, text, time: Number(event.time ?? 0), seq: event.seq })
        }
        continue
      }
      // A prompt can be images only, so a row exists when either part exists.
      const images = ideFloatImagesOf(content)
      if (text !== '' || images.length > 0) {
        rows.push({ key: `u${event.seq}`, role: 'user', text, images, time: Number(event.time ?? 0), seq: event.seq })
      }
      continue
    }
    if (event.type === 'assistant/message') {
      const content = event.data?.message?.content
      const text = ideFloatTextOf(content)
      const images = ideFloatImagesOf(content)
      const reasoning = (Array.isArray(content) ? content : [])
        .filter((part) => part?.type === 'reasoning')
        .map((part) => String(part.text ?? '').trim())
        .filter((part) => part !== '')
        .join('\n\n')
      if (reasoning !== '') {
        rows.push({ key: `r${event.seq}`, role: 'reasoning', text: reasoning, time: Number(event.time ?? 0), seq: event.seq })
      }
      if (text !== '' || images.length > 0) {
        rows.push({ key: `a${event.seq}`, role: 'assistant', text, images, time: Number(event.time ?? 0), seq: event.seq })
      }
      continue
    }
    // 审批请求自成一卡：它发生在某个工具调用「等批」期间，先把这一批收口，
    // 免得「等待审批」跑到那条命令上面去。
    if (event.type === 'approval/asked') {
      flushBatch()
      rows.push({
        key: `ap${event.seq}`,
        role: 'approval',
        text: '',
        images: [],
        tool: String(event.data?.toolName ?? ''),
        reason: String(event.data?.reason ?? ''),
        approvalId: String(event.data?.id ?? ''),
        pending: true,
        time: Number(event.time ?? 0),
        seq: event.seq,
      })
      continue
    }
    if (event.type === 'approval/decided') {
      const approvalId = String(event.data?.id ?? '')
      const settled = rows.find((row) => row.role === 'approval' && row.approvalId === approvalId)
      if (settled !== undefined) {
        settled.pending = false
        settled.outcome = String(event.data?.outcome ?? '')
      }
      continue
    }
    // The conversation's own question card: `ask_user_question` is a tool call,
    // and its answer comes back as the tool result with matching ids.
    if (event.type === 'tool/call' && event.data?.name === 'ask_user_question') {
      const questions = ideFloatQuestionsOf(event.data?.arguments)
      questions.forEach((question, index) => {
        const picked = answers.get(String(question.id)) ?? []
        rows.push({
          key: `q${event.seq}:${index}`,
          role: 'question',
          text: '',
          images: [],
          time: Number(event.time ?? 0),
          seq: event.seq,
          header: question.header,
          question: question.question,
          options: question.options,
          multiSelect: question.multiSelect,
          answers: picked,
          pending: picked.length === 0,
        })
      })
      continue
    }
    if (event.type === 'deliverables/presented') {
      const files = ideFloatPresentedFilesOf(event.data)
      if (files.length > 0) rows.push({ key: `p${event.seq}`, role: 'files', text: '', images: [], files, seq: event.seq })
      continue
    }
    // Tool calls that joined no batch (no name) and every result are not rows.
    if (event.type === 'tool/result' || event.type === 'tool/call') continue
    if (IDE_FLOAT_SILENT_EVENTS.has(String(event.type))) continue
    const notice = ideFloatNotice(event, tr)
    if (notice !== null) {
      rows.push({
        key: `n${event.seq}`,
        role: 'notice',
        labelKey: notice.labelKey,
        text: notice.text,
        kind: String(event.type),
        time: Number(event.time ?? 0),
        seq: event.seq,
      })
    }
  }
  flushBatch()
  for (const row of rows) if (row.role === 'step') row.open = row === rows[rows.length - 1]
  return rows.slice(-limit)
}

/**
 * What the transcript paints while a turn runs: everything except the batch that
 * is executing right now.
 *
 * That batch is the live status line pinned under the clock (`ideFloatLiveStep`),
 * so painting it in the transcript too would show it twice — once where it
 * scrolls away, once where it stays. Finished batches stay in the transcript,
 * folded, because they are part of the record.
 */
function ideFloatVisibleRows(rows, running, detail, history) {
  if (!Array.isArray(rows)) return []
  // 还没作答的问题卡片、还没决定的审批不管在哪个位置都要露出来，否则用户永远
  // 看不到「要你选 / 要你批」。
  const pendingQuestion = (row) => row?.role === 'question' && !(Array.isArray(row?.answers) && row.answers.length > 0)
  const pendingApproval = (row) => row?.role === 'approval' && row.pending === true
  // 用户主动往回翻（滚到顶）：把整个已加载窗口里的对话铺开，否则补进来的历史会
  // 被「只画本轮」过滤掉，看起来像什么都没加载。过程行（工具批次/思考/上下文/
  // notice）仍然不画——那是对话的事。
  if (detail !== true && history === true) {
    return rows.filter((row) => row?.role !== 'step' && row?.role !== 'reasoning' && row?.role !== 'context' && row?.role !== 'notice')
  }
  if (detail !== true) {
    // The card is a status board for the current turn: what you last said, then
    // every line the agent printed after it. An agent narrates between Tool calls
    // ("改完了，再补个用例"), and the conversation prints each narration as its own
    // message — keeping only the newest one dropped everything said before it,
    // which is exactly what the card used to do.
    let lastUser = -1
    for (let index = rows.length - 1; index >= 0; index -= 1) {
      if (rows[index]?.role === 'user') {
        lastUser = index
        break
      }
    }
    if (lastUser < 0) {
      // 没有 user 行可以锚定（历史被截断或会话是种子消息）：退回「最新一条输出」。
      const keep = new Set()
      for (let index = rows.length - 1; index >= 0; index -= 1) {
        if (rows[index]?.role === 'assistant') {
          keep.add(index)
          break
        }
      }
      for (let index = rows.length - 1; index >= 0; index -= 1) {
        if (rows[index]?.role === 'files') {
          keep.add(index)
          break
        }
      }
      rows.forEach((row, index) => {
        if (pendingQuestion(row) || pendingApproval(row)) keep.add(index)
      })
      return [...keep].sort((left, right) => left - right).map((index) => rows[index])
    }
    const keep = new Set([lastUser])
    rows.forEach((row, index) => {
      if (index > lastUser && (row?.role === 'assistant' || row?.role === 'files' || row?.role === 'approval' || pendingQuestion(row))) keep.add(index)
      else if (index < lastUser && (pendingQuestion(row) || pendingApproval(row))) keep.add(index)
    })
    return [...keep].sort((left, right) => left - right).map((index) => rows[index])
  }
  // Detail mode: the whole record. The batch that is still running is pinned
  // under the clock, so it leaves the transcript to avoid showing it twice.
  const kept = rows
  if (running !== true) return kept
  let liveIndex = -1
  for (let index = kept.length - 1; index >= 0; index -= 1) {
    if (kept[index]?.role === 'step' && kept[index].open === true) {
      liveIndex = index
      break
    }
  }
  return liveIndex < 0 ? kept : kept.filter((row, index) => index !== liveIndex)
}

/**
 * The message being written right now: the tail of the newest streamed delta.
 *
 * Only ever one line — the card is not a transcript of chunks. `index` is the
 * entry position, so the caller can tell whether the stream is newer than the
 * newest Tool batch and paint exactly one live line.
 */
function ideFloatLiveStream(entries) {
  if (!Array.isArray(entries) || entries.length === 0) return null
  const chunkOf = (entry) => (entry?.type === 'transient' ? entry.event?.data?.chunk : undefined)
  const head = chunkOf(entries[entries.length - 1])
  // The newest entry has to be a delta: a settled message ends the stream, and
  // painting the deltas before it would show text the transcript already has.
  if (head?.type !== 'text-delta' && head?.type !== 'reasoning-delta') return null
  const kind = head.type === 'reasoning-delta' ? 'reasoning' : 'text'
  const attempt = String(entries[entries.length - 1]?.event?.data?.attemptId ?? '')
  const parts = []
  // The newest position is what "newer than the Tool batch" compares to; the
  // loop only walks back to collect the text of this attempt.
  const index = entries.length - 1
  for (let position = entries.length - 1; position >= 0; position -= 1) {
    const entry = entries[position]
    if (entry?.type !== 'transient') break
    const data = entry.event?.data
    const chunk = data?.chunk
    if (chunk?.type !== head.type) break
    if (String(data?.attemptId ?? '') !== attempt) break
    parts.unshift(String(chunk.text ?? ''))
  }
  return { index, kind, text: parts.join('') }
}


/**
 * The one live line: what the card says right now.
 *
 * Priority is "newest wins": a streamed delta beats everything (the model is
 * writing), a Tool call or its result means a batch is executing, and a settled
 * message means there is nothing live to report — the old batch line used to
 * linger here through an entire new turn.
 */
function ideFloatLiveActivity(rows, raw) {
  const stream = ideFloatLiveStream(raw)
  if (stream !== null) return { kind: stream.kind, text: stream.text }
  // The newest batch that still waits for a result is what is running now. A
  // settled batch stays silent: the answer already says what happened.
  for (let index = rows.length - 1; index >= 0; index -= 1) {
    const row = rows[index]
    if (row?.role !== 'step') continue
    return row.pending === true ? { kind: 'tool', step: row } : null
  }
  return null
}

/**
 * The message that is being written right now, as a transcript row. The
 * conversation prints streamed text straight into the message instead of
 * showing a 「正在输出」 step, so the body grows here too — the pinned status line
 * stays for Tool work and the analysis phase only.
 */
function ideFloatStreamRow(stream) {
  if (stream === null || stream === undefined) return null
  if (stream.kind !== 'text') return null
  const text = String(stream.text ?? '')
  if (text === '') return null
  return { key: 'stream', role: 'assistant', text, streaming: true }
}

/**
 * The one-line tail under a live status, or '' when that status has no text of
 * its own. `analyze` and `tool` carry no text at all — reading `live.text`
 * there crashed the whole overlay slot, so every kind stays on this path.
 */
function ideFloatLiveTail(live) {
  if (live === null || live === undefined) return ''
  if (live.kind === 'analyze' || live.kind === 'tool') return ''
  return ideFloatPreview(String(live.text ?? '').slice(-220), 140)
}

/** The newest Tool batch, or null when the log carries none. */
function ideFloatLiveStep(rows) {
  if (!Array.isArray(rows)) return null
  for (let index = rows.length - 1; index >= 0; index -= 1) {
    if (rows[index]?.role === 'step') return rows[index]
  }
  return null
}

/**
 * How a live Tool batch reads in the pinned status line: 「正在运行命令 · <描述>」
 * while the batch is open, the finished wording otherwise.
 */
function ideFloatLiveText(row, tr) {
  const translate = typeof tr === 'function' ? tr : (key) => key
  const names = Array.isArray(row?.names) ? row.names : []
  const last = names.length === 0 ? '' : names[names.length - 1]
  const detail = String(row?.detail ?? '')
  // The tool's own name when it has no readable argument (browser_evaluate,
  // todo_write, …): 「正在使用工具 · browser_evaluate」 says what the conversation
  // says, and a bare 「正在使用工具」 does not.
  const suffix = detail !== '' ? detail : last
  const progress = last === '' ? '' : `${translate(ideFloatProgressKey(last))}${suffix === '' ? '' : ` · ${suffix}`}`
  return progress !== '' ? progress : ideFloatStepTitle(Array.isArray(row?.kinds) ? row.kinds : [], translate)
}

/**
 * The messages waiting for the next turn.
 *
 * `inbox` is the Host projection the conversation's own queue strip reads
 * (`next-turn`), so the card and that strip can never disagree. `pending` adds a
 * submission this Client just sent that the Host has not admitted yet: without
 * it the message would blink out between sending and being queued.
 */
/** Attachments of one queued item, the two shapes the wire actually uses. */
function ideFloatQueueAttachments(content) {
  const items = []
  for (const block of Array.isArray(content) ? content : []) {
    if (block?.type === 'image' && block.attachment !== undefined) {
      items.push({ kind: 'image', id: String(block.attachment.attachmentId ?? ''), ref: block.attachment })
    }
    if (block?.type === 'file' && block.attachment !== undefined) {
      items.push({ kind: 'file', id: String(block.attachment.attachmentId ?? ''), name: String(block.attachment.name ?? '') })
    }
  }
  return items.filter((item) => item.kind === 'file' || item.id !== '')
}

/** Attachments of a submission this Client just queued (it carries a preview URL). */
function ideFloatPendingAttachments(attachments) {
  const items = []
  for (const entry of Array.isArray(attachments) ? attachments : []) {
    if (entry?.type === 'image') {
      items.push({ kind: 'image', id: '', preview: String(entry.value?.previewUrl ?? ''), name: String(entry.value?.name ?? '') })
    }
    if (entry?.type === 'file') {
      items.push({ kind: 'file', id: '', name: String(entry.value?.name ?? '') })
    }
  }
  return items
}

function ideFloatQueueRows(inbox, pending) {
  const rows = []
  const list = Array.isArray(inbox?.['next-turn']) ? inbox['next-turn'] : []
  const admitted = new Set()
  for (const row of list) {
    if (row?.source?.kind !== 'user') continue
    const text = (Array.isArray(row.content) ? row.content : [])
      .filter((block) => block?.type === 'text')
      .map((block) => String(block.text ?? ''))
      .join('')
      .trim()
    const attachments = ideFloatQueueAttachments(row.content)
    // An image-only message is still a message: dropping it would make the
    // queue lie about what is waiting.
    if (text === '' && attachments.length === 0) continue
    if (typeof row?.source?.rpcId === 'string') admitted.add(row.source.rpcId)
    rows.push({ id: String(row.id ?? ''), text, attachments, sending: false })
  }
  for (const item of Array.isArray(pending) ? pending : []) {
    if (item?.placement !== 'queued') continue
    const requestId = String(item.requestId ?? '')
    if (requestId !== '' && admitted.has(requestId)) continue
    const text = String(item.text ?? '').trim()
    const attachments = ideFloatPendingAttachments(item.attachments)
    if (text === '' && attachments.length === 0) continue
    rows.push({ id: requestId, text, attachments, sending: true })
  }
  return rows
}

/**
 * The label of a permission preset id.
 *
 * The session log carries `permission/preset` events; the id is the sandbox mode
 * (`read-only` / `workspace-write` / `danger-full-access`). Unknown ids are shown
 * verbatim rather than guessed.
 */
/** How a Tool call reads in the card's progress line. */
const IDE_FLOAT_ACTIVITY = [
  { pattern: /^(bash|shell|terminal)$/u, key: 'floatActivityCommand', progressKey: 'floatProgressCommand' },
  { pattern: /^grep$/u, key: 'floatActivitySearch', progressKey: 'floatProgressSearch' },
  { pattern: /^read$/u, key: 'floatActivityRead', progressKey: 'floatProgressRead' },
  { pattern: /^(write|edit|patch)$/u, key: 'floatActivityWrite', progressKey: 'floatProgressWrite' },
  { pattern: /^(web_search|web_fetch)$/u, key: 'floatActivityWeb', progressKey: 'floatProgressWeb' },
  { pattern: /^ask_user_question$/u, key: 'floatActivityAsk', progressKey: 'floatProgressAsk' },
  { pattern: /^(todo_write|task|workflow)$/u, key: 'floatActivityTask', progressKey: 'floatProgressTask' },
]

/** The progress wording for a Tool name, falling back to the generic line. */
function ideFloatProgressKey(name) {
  const entry = IDE_FLOAT_ACTIVITY.find((item) => item.pattern.test(String(name ?? '')))
  return entry === undefined ? 'floatProgressTool' : entry.progressKey
}

/**
 * What the current turn has done so far: the Tool calls since the newest human
 * prompt, newest first, plus a one-line detail of the newest one. Pure so the
 * progress line is testable without a Session.
 */
function ideFloatActivityOf(entries) {
  const names = new Set()
  let detail = ''
  let current = ''
  if (!Array.isArray(entries)) return { names: [], detail, current }
  for (let index = entries.length - 1; index >= 0; index -= 1) {
    const event = entries[index]?.event
    if (event?.type === 'user/message' && event.data?.source?.kind === 'user') break
    if (event?.type !== 'tool/call') continue
    const name = String(event.data?.name ?? '')
    if (name === '') continue
    if (detail === '') {
      detail = ideFloatCallDetail(name, event.data?.arguments)
      current = name
    }
    names.add(name)
  }
  return { names: [...names].reverse(), detail, current }
}

/** The one line under the progress label: what the newest call is doing. */
function ideFloatCallDetail(name, argumentText) {
  let args
  try {
    args = typeof argumentText === 'string' ? JSON.parse(argumentText) : argumentText
  } catch (error) {
    return ''
  }
  const text = (value) => (typeof value === 'string' && value.trim() !== '' ? value.trim().replace(/\s+/gu, ' ') : '')
  // bash carries a human `description` ("Push to origin main"); the raw command
  // is the fallback when the model wrote none.
  if (/^(bash|shell|terminal)$/u.test(name)) return text(args?.description) || text(args?.command)
  if (/^(read|write|edit|patch)$/u.test(name)) return text(args?.file_path ?? args?.path)
  if (name === 'grep') return text(args?.pattern ?? args?.query)
  if (name === 'web_search') return Array.isArray(args?.queries) ? text(args.queries[0]) : ''
  return ''
}

/** `用时 2 分 26 秒` / `用时 26 秒`, the way the conversation's footer reads. */
function ideFloatElapsed(ms, translate) {
  const tr = typeof translate === 'function' ? translate : (key) => key
  const seconds = Math.max(0, Math.floor((Number(ms) || 0) / 1000))
  const minutes = Math.floor(seconds / 60)
  const rest = seconds % 60
  return minutes > 0
    ? tr('floatElapsedMin').replace('{m}', String(minutes)).replace('{s}', String(rest))
    : tr('floatElapsedSec').replace('{s}', String(rest))
}

/**
 * The `/` or `@` token the caret sits in, or null. A token starts after
 * whitespace and runs to the caret without spaces, exactly like the command
 * trigger in the conversation composer.
 */
function ideFloatTrigger(text, caret) {
  const head = String(text ?? '').slice(0, Math.max(0, Number(caret) || 0))
  const match = /(^|\s)([/@][^\s]*)$/u.exec(head)
  if (match === null) return null
  const token = match[2]
  return {
    sign: token[0],
    body: token.slice(1),
    start: head.length - token.length,
    end: Math.max(0, Number(caret) || 0),
  }
}

/** `@a/b/c` → the directory to list and the prefix to match inside it. */
function ideFloatMentionQuery(body) {
  const text = String(body ?? '')
  const slash = text.lastIndexOf('/')
  return slash < 0
    ? { dir: '', query: text }
    : { dir: text.slice(0, slash), query: text.slice(slash + 1) }
}

/**
 * One `workspaceFiles.list` entry. The Host answers with `{name, type}` relative
 * to the directory that was listed, so the caller's directory makes the path.
 */
function ideFloatEntryOf(raw, dir) {
  if (raw === null || typeof raw !== 'object') return null
  const name = String(raw.name ?? raw.path ?? '')
  if (name === '') return null
  const kind = String(raw.kind ?? raw.type ?? '')
  const isDir = raw.isDirectory === true || kind === 'directory' || kind === 'dir' || kind === 'folder'
  const prefix = String(dir ?? '').replace(/\/+$/, '')
  const path = prefix === '' ? name : `${prefix}/${name}`
  return { path, name, isDir }
}

/**
 * The `/` menu, in the conversation's own order. `action` rows are composer
 * features (insert an `@`, open the model picker); the rest are Host commands.
 */
/**
 * Commands whose visible half lives in the Conversation (a goal dialog, a plan
 * banner, the compact divider). Running them from the card and staying put
 * looks like nothing happened, so picking one also navigates back.
 */
const IDE_FLOAT_CHAT_COMMANDS = new Set(['goal', 'plan', 'feedback'])
/** Host commands the card runs itself; the rest belong to the Conversation UI. */
const IDE_FLOAT_HOST_COMMANDS = new Set(['compact', 'export', 'permission'])

const IDE_FLOAT_SLASH = [
  { name: 'file', labelKey: 'floatCmdFile', section: 'add', action: 'mention' },
  { name: 'goal', labelKey: 'floatCmdGoal', descKey: 'floatCmdGoalDesc', section: 'add' },
  { name: 'plan', labelKey: 'floatCmdPlan', descKey: 'floatCmdPlanDesc', section: 'add' },
  { name: 'feedback', labelKey: 'floatCmdFeedback', descKey: 'floatCmdFeedbackDesc', section: 'add' },
  { name: 'compact', labelKey: 'floatCmdCompact', descKey: 'floatCmdCompactDesc', section: 'command' },
  { name: 'permission', labelKey: 'floatCmdPermission', descKey: 'floatCmdPermissionDesc', section: 'command' },
  { name: 'model', labelKey: 'floatCmdModel', descKey: 'floatCmdModelDesc', section: 'command', action: 'model' },
  { name: 'export', labelKey: 'floatCmdExport', descKey: 'floatCmdExportDesc', section: 'command' },
]

/**
 * The `/` menu rows: the fixed builtins (localized the way the conversation
 * shows them), then anything else the Host registered, then the Skills. Pure so
 * ordering and filtering are testable.
 */
function ideFloatSlashItems(catalog, skills, query, translate) {
  const tr = typeof translate === 'function' ? translate : (key) => key
  const needle = String(query ?? '').toLowerCase()
  const names = new Set((Array.isArray(catalog) ? catalog : []).map((raw) => String(raw?.name ?? '')))
  const items = []
  for (const entry of IDE_FLOAT_SLASH) {
    if (entry.action === undefined && !names.has(entry.name)) continue
    const label = tr(entry.labelKey)
    const description = entry.descKey === undefined ? '' : tr(entry.descKey)
    if (needle !== '' && !`${entry.name} ${label}`.toLowerCase().includes(needle)) continue
    items.push({
      kind: entry.action === undefined ? 'command' : entry.action,
      id: entry.name,
      label,
      alias: entry.name,
      description,
      section: entry.section,
      icon: entry.name,
    })
  }
  const builtin = new Set(IDE_FLOAT_SLASH.map((entry) => entry.name))
  for (const raw of Array.isArray(catalog) ? catalog : []) {
    const name = String(raw?.name ?? '')
    if (name === '' || builtin.has(name)) continue
    if (needle !== '' && !name.toLowerCase().includes(needle)) continue
    items.push({ kind: 'command', id: name, label: name, alias: '', description: String(raw?.description ?? ''), section: 'command', icon: 'command' })
  }
  for (const raw of Array.isArray(skills) ? skills : []) {
    const name = String(raw?.name ?? '')
    if (name === '' || (needle !== '' && !name.toLowerCase().includes(needle))) continue
    items.push({ kind: 'skill', id: name, label: name, alias: '', description: String(raw?.description ?? ''), section: 'skill', icon: 'skill' })
  }
  return items
}

/** The section title key for a row's section, or '' when it has none. */
function ideFloatSectionKey(section) {
  if (section === 'add') return 'floatMenuAdd'
  if (section === 'command') return 'floatMenuCommands'
  if (section === 'skill') return 'floatMenuSkills'
  if (section === 'file') return 'floatMenuFiles'
  if (section === 'chat') return 'floatMenuChats'
  return ''
}

/**
 * 键盘选中项要替列表滚动多少像素。
 *
 * `/` 和 `@` 的列表有 max-height 和 overflow，方向键把光标移到底部看不见的行
 * 上时，选中高亮会一起滑出可视区——用户就看不到回车到底会执行哪一条。这里只
 * 在真的越界时给位移，两边界内返回 0，免得每按一次键都把列表抖一下。
 *
 * @returns 正数向下滚、负数向上滚；不需要滚动时是 0。
 */
function ideFloatSuggestScroll(listBox, rowBox) {
  if (listBox === null || listBox === undefined || rowBox === null || rowBox === undefined) return 0
  if (rowBox.top < listBox.top) return rowBox.top - listBox.top
  if (rowBox.bottom > listBox.bottom) return rowBox.bottom - listBox.bottom
  return 0
}

/**
 * 卡片实际能画的行。
 *
 * 超过上限只留最近 `max` 行，并**说明这是被卡片自己截断的**：真到会话开头说
 * 「没有更早的消息」，被自己截断说「只保留最近 N 行」——两句话不能混用，混了
 * 就是「明明还有历史却说没有」。
 *
 * @returns `{ rows, capped }`；`capped` 为 true 时 `rows` 已经是尾部切片。
 */
function ideFloatTranscriptWindow(rows, max = IDE_FLOAT_ROW_LIMIT_DEFAULT) {
  const capped = rows.length > max
  return { rows: capped ? rows.slice(-max) : rows, capped }
}

/** Which step kind a Tool belongs to; drives the 「执行了命令」 wording. */
function ideFloatStepKind(name) {
  const tool = String(name ?? '')
  if (/^(bash|shell|terminal)$/u.test(tool)) return 'commands'
  if (tool === 'read') return 'read'
  if (/^(write|edit|patch)$/u.test(tool)) return 'write'
  if (tool === 'grep') return 'search'
  if (/^(web_search|web_fetch)$/u.test(tool)) return 'web'
  if (tool === 'ask_user_question') return 'questions'
  if (/^(todo_write|task|workflow)$/u.test(tool)) return 'plan'
  return 'tools'
}

/**
 * One finished tool batch, worded the way the conversation words it:
 * 「执行了命令」 / 「执行了命令并搜索了代码」 / 「执行了命令，搜索了代码等」.
 * Labels come from this plugin's locale because the Host's catalogue only
 * carries names and descriptions.
 */
function ideFloatStepTitle(kinds, translate) {
  const tr = typeof translate === 'function' ? translate : (key) => key
  const list = Array.isArray(kinds) ? kinds : []
  const labels = list.slice(0, 3).map((kind) => tr(`floatStepDone.${kind}`))
  const first = labels[0]
  if (first === undefined) return tr('floatStepDone.tools')
  const shared = tr('floatStepSharedPrefix')
  const strip = (label) => (shared !== '' && label.startsWith(shared) ? label.slice(shared.length) : label)
  const second = labels[1]
  if (second === undefined) return first
  if (labels.length === 2) return tr('floatStepJoinTwo').replace('{first}', first).replace('{second}', strip(second))
  const title = [first, ...labels.slice(1).map(strip)].join(tr('floatStepComma'))
  return list.length > 3 ? tr('floatStepMore').replace('{title}', title) : title
}

function ideFloatPermissionLabel(preset, translate) {
  const tr = typeof translate === 'function' ? translate : (key) => key
  const known = IDE_FLOAT_PERMISSIONS.find((entry) => entry.id === preset)
  if (known !== undefined) return tr(known.labelKey)
  return typeof preset === 'string' && preset !== '' ? preset : tr('floatPermission')
}

/** The preset named by the newest `permission/preset` event, or ''. */
function ideFloatPermissionOf(entries) {
  if (!Array.isArray(entries)) return ''
  for (let index = entries.length - 1; index >= 0; index -= 1) {
    const event = entries[index]?.event
    if (event === null || typeof event !== 'object') continue
    if (event.type !== 'permission/preset') continue
    const preset = event.data?.preset
    if (typeof preset === 'string' && preset !== '') return preset
  }
  return ''
}

/**
 * The prompt parts for one submission: the referenced files first, then the text.
 *
 * References are kept as chips in the composer but a Session takes text, so they
 * travel as `@path` mentions in front of what the user typed — the same shape the
 * conversation's own composer produces.
 */
function ideFloatPromptParts(text, refs, images) {
  const parts = []
  for (const image of Array.isArray(images) ? images : []) {
    if (image === null || typeof image !== 'object') continue
    if (typeof image.mediaType !== 'string' || typeof image.data !== 'string') continue
    parts.push({ type: 'image', mediaType: image.mediaType, data: image.data, ...image.name === undefined ? {} : { name: image.name } })
  }
  const mentions = (Array.isArray(refs) ? refs : []).filter((ref) => typeof ref === 'string' && ref !== '')
  const body = `${mentions.join(' ')}${mentions.length > 0 && text !== '' ? ' ' : ''}${text}`.trim()
  if (body !== '') parts.push({ type: 'text', text: body })
  return parts
}

/**
 * The Sessions the card can switch to, newest first.
 *
 * `sessions.list` is the same directory the sidebar renders, so titles match
 * what the user sees there. Subagent Sessions are skipped: they are not a place
 * a person talks, and switching to one would break the workspace binding.
 */
function ideFloatSessions(snapshot, archivedIds) {
  const byId = snapshot?.byId ?? {}
  const ids = Array.isArray(snapshot?.ids) ? snapshot.ids : []
  // Archived Sessions keep a row in the list but not a place in the switcher.
  const archived = archivedIds instanceof Set ? archivedIds : new Set(Array.isArray(archivedIds) ? archivedIds : [])
  const rows = []
  for (const id of ids) {
    const row = byId[id]
    if (row === null || typeof row !== 'object') continue
    if (row.origin === 'subagent') continue
    // A blank Session is DSH's reusable New Session slot, not a conversation:
    // the sidebar hides every blank but the selected one, so listing them here
    // invented rows the user could not find anywhere. The card has its own
    // 「＋ 新建会话」 action for the same job.
    if (row.blank === true) continue
    if (archived.has(id)) continue
    if (row.archived === true) continue
    // The row label is the durable title only. `displayTitle` falls back to
    // the project directory, which made an untitled Session look like a second
    // copy of its workspace; the menu localizes the empty title as 「未命名」.
    const title = typeof row.title === 'string' ? row.title.trim() : ''
    rows.push({
      sessionId: id,
      title,
      cwd: typeof row.cwd === 'string' ? row.cwd : '',
      running: row.running === true,
      updatedAt: typeof row.updatedAt === 'number' ? row.updatedAt : 0,
    })
  }
  rows.sort((left, right) => right.updatedAt - left.updatedAt)
  return rows
}

/**
 * Group the switchable Sessions by workspace.
 *
 * `workspaces` is the registry list the sidebar groups by, so each group
 * carries the name the user gave that Workspace, and a Session nobody
 * accounts for stays 「未分组」 — the directory fallback used to pull such
 * rows back under a workspace the sidebar never showed them in. Without the
 * registry (still loading), the directory itself is the grouping key.
 *
 * The group holding the panel's current workspace comes first (`current`),
 * then the registry order, with 「未分组」 last.
 *
 * @returns `[{cwd, title, current, ungrouped, sessions}]`.
 */
function ideFloatSessionGroups(rows, currentCwd, workspaces) {
  const current = typeof currentCwd === 'string' ? currentCwd.replace(/\/+$/, '') : ''
  const spaces = Array.isArray(workspaces)
    ? workspaces.filter((space) => space !== null && typeof space === 'object' && typeof space.path === 'string')
    : []
  const rank = new Map(spaces.map((space, index) => [space.path.replace(/\/+$/, ''), index]))
  // Session → owning Workspace, from the same accounting the sidebar uses.
  const ownerOf = new Map()
  for (const space of spaces) {
    for (const id of Array.isArray(space.sessionIds) ? space.sessionIds : []) {
      if (!ownerOf.has(id)) ownerOf.set(id, space)
    }
  }
  const groups = new Map()
  const ensure = (key, title) => {
    if (!groups.has(key)) groups.set(key, { key, title, sessions: [] })
    return groups.get(key)
  }
  for (const row of Array.isArray(rows) ? rows : []) {
    const space = spaces.length === 0 ? undefined : ownerOf.get(row?.sessionId)
    if (space !== undefined) {
      const key = space.path.replace(/\/+$/, '')
      ensure(key, space.title || ideBasename(key)).sessions.push(row)
      continue
    }
    if (spaces.length > 0) {
      ensure('', '').sessions.push(row)
      continue
    }
    const key = typeof row?.cwd === 'string' ? row.cwd.replace(/\/+$/, '') : ''
    ensure(key, ideBasename(key) || key.split('/').filter(Boolean).slice(-1)[0] || key).sessions.push(row)
  }
  const list = []
  for (const group of groups.values()) {
    list.push({
      cwd: group.key,
      title: group.title,
      hue: group.key === '' ? null : ideFloatWorkspaceHue(group.key),
      current: group.key !== '' && group.key === current,
      ungrouped: group.key === '',
      newest: group.sessions.reduce((top, row) => Math.max(top, row?.updatedAt ?? 0), 0),
      sessions: group.sessions,
    })
  }
  list.sort((left, right) => {
    if (left.current !== right.current) return left.current ? -1 : 1
    if (left.ungrouped !== right.ungrouped) return left.ungrouped ? 1 : -1
    const leftRank = rank.get(left.cwd) ?? Number.MAX_SAFE_INTEGER
    const rightRank = rank.get(right.cwd) ?? Number.MAX_SAFE_INTEGER
    if (leftRank !== rightRank) return leftRank - rightRank
    return right.newest - left.newest
  })
  return list
}

/**
 * The workspace whose Sessions the switcher opens expanded.
 *
 * The card starts on the workspace holding the conversation it is bound to:
 * that is the list a person is most likely to pick from next. A card bound to
 * a blank Session (no row in the list) or to a Session outside every listed
 * workspace falls back to the first group, so the menu never opens empty.
 *
 * @returns the expanded `cwd`, or `''` when there is nothing to expand.
 */
function ideFloatSessionOpen(groups, currentCwd) {
  const list = Array.isArray(groups) ? groups : []
  if (list.length === 0) return ''
  const current = typeof currentCwd === 'string' ? currentCwd.replace(/\/+$/, '') : ''
  if (current !== '') {
    const exact = list.find((group) => group?.cwd === current)
    if (exact !== undefined) return exact.cwd
    const holder = list.find((group) => Array.isArray(group?.sessions)
      && group.sessions.some((row) => typeof row?.cwd === 'string' && row.cwd.replace(/\/+$/, '') === current))
    if (holder !== undefined) return holder.cwd
  }
  return typeof list[0]?.cwd === 'string' ? list[0].cwd : ''
}

/** Every model of a directory snapshot as one flat list of options. */
function ideFloatModelOptions(snapshot) {
  const groups = Array.isArray(snapshot?.groups) ? snapshot.groups : []
  const options = []
  for (const group of groups) {
    const models = Array.isArray(group?.models) ? group.models : []
    for (const model of models) {
      options.push({
        key: `${group.id}:${model.id}`,
        provider: group.id,
        model: model.id,
        label: model.name ?? model.id,
        group: group.name ?? group.id,
        effort: model.reasoning?.defaultEffort,
      })
    }
  }
  return options
}

/**
 * The reasoning efforts the selected model offers.
 *
 * The directory snapshot carries each model's `reasoning` metadata, so the list
 * is the same catalog the conversation's own effort control reads. A model
 * without reasoning metadata yields an empty list — no chip, no guessing.
 */
function ideFloatModelEfforts(snapshot) {
  const current = snapshot?.current
  if (current === null || current === undefined) return []
  const groups = Array.isArray(snapshot?.groups) ? snapshot.groups : []
  for (const group of groups) {
    if (group?.id !== current.provider) continue
    for (const model of Array.isArray(group?.models) ? group.models : []) {
      if (model?.id !== current.model) continue
      const efforts = Array.isArray(model.reasoning?.efforts) ? model.reasoning.efforts : []
      return efforts.map((effort) => ({ id: String(effort.id), label: effort.name ?? String(effort.id) }))
    }
  }
  return []
}

/**
 * The card's size: the stored one clamped to the viewport, or the shipped one.
 *
 * @returns `{width, height}` in CSS pixels.
 */
function ideFloatSize(state, viewportWidth, viewportHeight) {
  const margin = 12
  const minWidth = IDE_FLOAT_MIN_WIDTH
  const minHeight = IDE_FLOAT_MIN_HEIGHT
  const maxWidth = Math.max(minWidth, (Number(viewportWidth) || 0) - margin * 2)
  const maxHeight = Math.max(minHeight, (Number(viewportHeight) || 0) - margin * 2)
  const storedWidth = typeof state?.floatWidth === 'number' && Number.isFinite(state.floatWidth) ? state.floatWidth : IDE_FLOAT_DEFAULT_WIDTH
  const storedHeight = typeof state?.floatHeight === 'number' && Number.isFinite(state.floatHeight) ? state.floatHeight : IDE_FLOAT_DEFAULT_HEIGHT
  return {
    width: ideClamp(Math.round(storedWidth), minWidth, maxWidth),
    height: ideClamp(Math.round(storedHeight), minHeight, maxHeight),
  }
}

/**
 * One resize step from an edge or the corner.
 *
 * `mode` names the grabbed edge (`e`, `w`, `n`, `s`) or the corner (`se`). The
 * opposite edge stays put: dragging the left edge grows the card leftwards and
 * moves it, dragging the right edge only grows it. The result is clamped to the
 * control's minimum and to the viewport, and a clamped left/top edge is pulled
 * back so the card never slides out of bounds.
 *
 * @returns `{left, top, width, height}` in CSS pixels.
 */
function ideFloatResizeStep(start, mode, clientX, clientY, viewportWidth, viewportHeight) {
  const margin = 12
  const minWidth = IDE_FLOAT_MIN_WIDTH
  const minHeight = IDE_FLOAT_MIN_HEIGHT
  const dx = clientX - start.x
  const dy = clientY - start.y
  const grabsWest = mode.includes('w')
  const grabsNorth = mode.includes('n')
  const maxWidth = Math.max(minWidth, (Number(viewportWidth) || 0) - margin * 2)
  const maxHeight = Math.max(minHeight, (Number(viewportHeight) || 0) - margin * 2)
  let width = grabsWest ? start.width - dx : start.width + dx
  let height = grabsNorth ? start.height - dy : start.height + dy
  width = ideClamp(Math.round(width), minWidth, maxWidth)
  height = ideClamp(Math.round(height), minHeight, maxHeight)
  // A west/north grab keeps the opposite edge fixed even after clamping.
  const left = grabsWest ? start.left + start.width - width : start.left
  const top = grabsNorth ? start.top + start.height - height : start.top
  return {
    left: Math.max(margin, Math.min(left, Math.max(margin, (Number(viewportWidth) || 0) - width - margin))),
    top: Math.max(margin, Math.min(top, Math.max(margin, (Number(viewportHeight) || 0) - height - margin))),
    width,
    height,
  }
}

/** Where the card sits: the stored point, clamped into the viewport. */
function ideFloatPoint(state, viewportWidth, viewportHeight, cardWidth, cardHeight) {
  const margin = 12
  const maxLeft = Math.max(margin, viewportWidth - cardWidth - margin)
  const maxTop = Math.max(margin, viewportHeight - cardHeight - margin)
  const width = Number(viewportWidth) || 0
  const height = Number(viewportHeight) || 0
  // `Number(null)` is 0, so an untouched card must be detected by type first.
  const placedX = typeof state?.floatX === 'number' && Number.isFinite(state.floatX) ? state.floatX : maxLeft
  const placedY = typeof state?.floatY === 'number' && Number.isFinite(state.floatY) ? state.floatY : maxTop
  const left = placedX
  const top = placedY
  return {
    left: ideClamp(left, margin, width > 0 ? maxLeft : left),
    top: ideClamp(top, margin, height > 0 ? maxTop : top),
  }
}

/** Safe href for links and images: http(s), mailto, data:image, or a root-relative route. */
function ideFloatSafeUrl(url, image = false) {
  const text = String(url ?? '').trim()
  if (text === '') return ''
  if (/^https?:\/\//i.test(text) || /^mailto:/i.test(text)) return text
  if (image === true && /^data:image\//i.test(text)) return text
  if (text.startsWith('/') || text.startsWith('./') || text.startsWith('../')) return text
  return ''
}

/**
 * 本地绝对路径的图片走 DSH 自己的 `api/file` 路由——对话里就是这么显示的。
 *
 * 直接把 `/tmp/x.jpg` 塞进 `<img src>` 会变成「相对当前页面」的地址，浏览器只会
 * 拿到 404 和一张裂图标（alt 文字旁边那个 ⧉）。`https?` 与 `dsh-app:` 两种部署
 * 下都能用同一个相对路由，和 DSH 客户端自己的 `fileMediaUrl` 规则一致。
 */
function ideFloatFileUrl(path) {
  const text = String(path ?? '').trim()
  if (text === '') return ''
  // 只认绝对路径：Windows 的 `C:\x`、UNC 的 `\\host\share`、POSIX 的 `/tmp/x`。
  if (!/^(?:\/|[A-Za-z]:[\\/]|\\\\)/.test(text)) return ''
  const base = typeof document !== 'undefined' && typeof document.baseURI === 'string' ? document.baseURI : ''
  if (base === '') return ''
  if (!/^https?:/i.test(base) && !base.startsWith('dsh-app://')) return ''
  try {
    return new URL(`api/file?path=${encodeURIComponent(text)}`, base).href
  } catch (error) {
    return ''
  }
}

/**
 * 点悬浮卡里的引用链接：代码 / 文本交给代码工作区，其余留在浏览器。
 *
 * 只有真的在工作区里开出来了才拦住默认行为；打不开（不在当前工作区、读不到）
 * 就让它走原来的 file 路由，新标签打开，至少能看到内容。
 */
function ideFloatLinkClick(event, target, options) {
  if (!ideFloatOpensInWorkspace(target)) return
  const openFile = options === null || options === undefined ? undefined : options.openFile
  const store = options === null || options === undefined ? undefined : options.store
  // 工作区内的文件走 openAt（会切面板、定位到文件）；工作区外的（插件 README
  // 这类）退回 openExternal——Electron 里 target=_blank 常被直接拦掉，点了会
  // 像是没反应，所以能进代码工作区就别放给浏览器。
  const opened = typeof openFile === 'function'
    ? openFile(target) === true
    : (typeof store?.openAt === 'function' ? store.openAt(target) === true : false)
  const openedExternal = opened || (typeof store?.openExternal === 'function' ? store.openExternal(target) === true : false)
  if (!openedExternal) return
  event.preventDefault()
  event.stopPropagation()
}

/**
 * 链接目标去掉尖括号。CommonMark 允许 `[名字](<带空格的地址>)`，DSH 自己
 * 产出的引用就是这种写法——不认它，整条链接会退化成一段原始 markdown 文本。
 */
function ideFloatLinkTarget(raw) {
  const text = String(raw ?? '').trim()
  if (text.startsWith('<') && text.endsWith('>')) return text.slice(1, -1).trim()
  return text
}

/** 工作区里打开只会是一堆乱码的类型：这些交给浏览器。 */
const IDE_FLOAT_BINARY_EXT = new Set([
  'png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'ico', 'tif', 'tiff', 'avif',
  'pdf', 'zip', 'gz', 'tgz', 'bz2', 'xz', '7z', 'rar',
  'jar', 'war', 'class', 'pyc', 'o', 'a', 'so', 'dylib', 'dll', 'exe', 'bin',
  'mp3', 'mp4', 'mov', 'avi', 'mkv', 'wav', 'flac', 'ogg', 'webm',
  'woff', 'woff2', 'ttf', 'otf', 'eot',
])

/**
 * 这个链接目标该不该用代码工作区打开。
 *
 * 只看「是不是本机绝对路径」和「扩展名像不像文本」——真正的准入由 openAt 决定：
 * 不在当前工作区里的文件它返回 false，调用方再退回浏览器。
 */
function ideFloatOpensInWorkspace(path) {
  const text = ideFloatLinkTarget(path)
  if (text === '') return false
  if (/^[a-z][a-z0-9+.-]*:/i.test(text)) return false
  if (!/^(?:\/|[A-Za-z]:[\\/]|\\\\)/.test(text)) return false
  const name = text.split(/[\\/]/).pop() ?? ''
  const dot = name.lastIndexOf('.')
  if (dot <= 0) return true
  return IDE_FLOAT_BINARY_EXT.has(name.slice(dot + 1).toLowerCase()) === false
}

/** mermaid 的几种写法：info string 可能直接是 diagram 关键字（```flowchart TD）。 */
const IDE_MERMAID_KINDS = [
  'mermaid', 'flowchart', 'graph', 'sequencediagram', 'classdiagram', 'statediagram',
  'statediagram-v2', 'erdiagram', 'gantt', 'pie', 'journey', 'gitgraph', 'mindmap',
  'timeline', 'quadrantchart', 'xychart-beta', 'sankey-beta', 'block-beta', 'packet-beta',
  'requirementdiagram', 'c4context', 'architecture-beta',
]

/** 这个代码块是不是一张 mermaid 图（info string 或正文第一行认 diagram 关键字）。 */
function ideIsMermaidFence(lang, text) {
  const info = String(lang ?? '').trim().toLowerCase()
  if (info !== '') return IDE_MERMAID_KINDS.includes(info.split(/\s+/)[0])
  const head = String(text ?? '').trim().split('\n')[0].trim().toLowerCase()
  return IDE_MERMAID_KINDS.includes(head.split(/\s+/)[0])
}

/** 首次渲染图才去取 mermaid（1.6 MB，不放进插件包）；失败后允许重试。 */
const IDE_MERMAID_CDN = [
  'https://cdn.jsdelivr.net/npm/mermaid@11.4.1/dist/mermaid.esm.min.mjs',
  'https://fastly.jsdelivr.net/npm/mermaid@11.4.1/dist/mermaid.esm.min.mjs',
]
let ideMermaidPending = null
let ideMermaidSeq = 0

function ideMermaid() {
  if (ideMermaidPending === null) {
    ideMermaidPending = (async () => {
      let lastError = null
      for (const url of IDE_MERMAID_CDN) {
        try {
          const module = await import(url)
          const mermaid = module?.default ?? module?.mermaid ?? module
          if (typeof mermaid?.render === 'function') return mermaid
          lastError = new Error('mermaid export missing')
        } catch (error) {
          lastError = error
        }
      }
      throw lastError ?? new Error('mermaid unavailable')
    })().catch((error) => {
      ideMermaidPending = null
      throw error
    })
  }
  return ideMermaidPending
}

/**
 * 深色主题就用 mermaid 的 dark，浅色用 default。
 *
 * 先看 `.iw-root` 上的主题 id（切换主题时样式表是异步加载的，此时读 CSS 变量
 * 还是旧值，会把深色图画成白底）；只有「跟随 DSH」时才去读页面底色。
 */
function ideMermaidTheme() {
  try {
    const root = document.querySelector('.iw-root')
    const themeId = root?.getAttribute('data-dsh-theme') ?? ''
    if (themeId !== '') {
      const entry = IDE_THEMES.find((item) => item.id === themeId)
      if (entry !== undefined) return entry.mode === 'dark' ? 'dark' : 'default'
    }
    const rgb = /^rgb\((\d+),\s*(\d+),\s*(\d+)\)$/i.exec(getComputedStyle(document.body).backgroundColor)
    if (rgb !== null) {
      const sum = Number(rgb[1]) * 299 + Number(rgb[2]) * 587 + Number(rgb[3]) * 114
      return sum / 1000 < 140 ? 'dark' : 'default'
    }
  } catch (error) {
    // 读不到就按深色，至少不会是白底黑字压在浅字上。
  }
  return 'dark'
}

/** 一张 mermaid 图：取不到库或画不出来就退回代码块，不让预览空掉。 */
function IdeFloatMermaid({ code, tr }) {
  const [svg, setSvg] = useState('')
  const [failed, setFailed] = useState(false)
  // 换主题后要重画：mermaid 的配色是渲染时定死的，不重画就会白底图配深色页面。
  const [themeTick, setThemeTick] = useState(0)
  React.useEffect(() => {
    if (typeof MutationObserver !== 'function') return undefined
    const bump = () => setThemeTick((value) => value + 1)
    const observer = new MutationObserver(bump)
    const root = document.querySelector('.iw-root')
    if (root !== null) observer.observe(root, { attributes: true, attributeFilter: ['data-dsh-theme', 'style', 'class'] })
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-dsh-theme', 'class', 'style'] })
    return () => observer.disconnect()
  }, [])
  React.useEffect(() => {
    let cancelled = false
    setSvg('')
    setFailed(false)
    const run = async () => {
      try {
        const mermaid = await ideMermaid()
        mermaid.initialize({
          startOnLoad: false,
          securityLevel: 'strict',
          theme: ideMermaidTheme(),
          fontFamily: 'inherit',
        })
        const id = `iw-mermaid-${ideMermaidSeq}`
        ideMermaidSeq += 1
        const result = await mermaid.render(id, String(code ?? ''))
        if (!cancelled) setSvg(typeof result?.svg === 'string' ? result.svg : '')
      } catch (error) {
        if (!cancelled) setFailed(true)
      }
    }
    void run()
    return () => { cancelled = true }
  }, [code, themeTick])
  if (failed) {
    return h('div', { className: 'iw-float-md-mermaidoff' }, [
      h('div', { key: 'note', className: 'iw-float-md-mermaid-note' }, tr('floatMermaidFailed')),
      h(IdeFloatCodeBlock, { key: 'code', code, lang: 'mermaid', tr }),
    ])
  }
  return h('div', { className: 'iw-float-md-mermaid' }, svg === ''
    ? h('div', { key: 'status', className: 'iw-float-md-mermaid-status' }, tr('floatMermaidLoading'))
    : h('div', { key: 'svg', className: 'iw-float-md-mermaid-svg', dangerouslySetInnerHTML: { __html: svg } }))
}

/**
 * 一张 markdown 图：加载不出来就换成一行提示。
 *
 * 助手有时会写 `![说明](/tmp/xxx.jpg)` 指向已经不存在的文件（临时文件被清理了），
 * 浏览器只会给一枚裂图标 + alt 文字，看着像卡片坏了。这里显式说明「图片无法加载」
 * 并带上文件名，悬停给完整路径。
 */
function IdeFloatImage(props) {
  // 一个 props 参数、不解构：测试里的 grabSource 按花括号配平取函数体，
  // 解构里的 `{ ... }` 会被当成函数结尾。
  const src = props?.src
  const alt = props?.alt
  const path = props?.path
  const tr = props?.tr
  const [failed, setFailed] = useState(false)
  if (failed === true) {
    const name = String(path ?? '').split(/[\\/]/).pop() || String(alt ?? '')
    return h('span', {
      className: 'iw-float-img-missing',
      title: path === undefined ? name : String(path),
    }, name === '' ? tr('floatImageMissing') : `${tr('floatImageMissing')} · ${name}`)
  }
  return h('img', {
    className: 'iw-float-md-img',
    src,
    alt,
    onError: () => setFailed(true),
  })
}

/** One inline markdown run: code, bold, emphasis, strike, links, images, autolinks. */
function ideFloatInline(text, prefix = '', tr, options) {
  const nodes = []
  const pattern = new RegExp([
    '`+[^`]*`+', // inline code, any number of backticks
    '!\\[[^\\]\\n]*\\]\\((?:<[^>\\n]+>|[^)\\s]+)\\)', // image（目标可用尖括号包住带空格的路径）
    '\\[[^\\]\\n]+\\]\\((?:<[^>\\n]+>|[^)\\s]+)\\)', // link
    '<https?://[^>\\s]+>', // autolink
    '\\*\\*[^*\\n]+?\\*\\*', // strong
    '__[^_\\n]+?__',
    '~~[^~\\n]+?~~', // strike
    '\\*[^*\\n]+?\\*', // emphasis
    '_[^_\\n]+?_',
    'https?://[^\\s<>()\\]]+', // bare url
    '\\\\[\\\\`*_{}\\[\\]()#+\\-.!~|>]', // escaped punctuation
  ].join('|'), 'g')
  let last = 0
  let order = 0
  const pushText = (value) => {
    if (value === '') return
    value.split('\n').forEach((chunk, index) => {
      if (index > 0) nodes.push(h('br', { key: `${prefix}n${order++}` }))
      if (chunk !== '') nodes.push(chunk)
    })
  }
  for (const match of String(text ?? '').matchAll(pattern)) {
    if (match.index > last) pushText(String(text).slice(last, match.index))
    const token = match[0]
    const key = `${prefix}i${order}`
    order += 1
    if (token.startsWith('\\')) {
      nodes.push(token.slice(1))
    } else if (token.startsWith('`')) {
      const ticks = /^`+/.exec(token)[0].length
      nodes.push(h('code', { key, className: 'iw-float-md-code' }, token.slice(ticks, -ticks).replace(/^ | $/g, '')))
    } else if (token.startsWith('![')) {
      const image = /^!\[([^\]]*)\]\((?:<([^>\n]+)>|([^)\s]+))\)$/.exec(token)
      const imageTarget = image === null ? '' : (image[2] ?? image[3] ?? '')
      const localImage = imageTarget === '' ? '' : ideFloatFileUrl(imageTarget)
      const src = localImage !== '' ? localImage : imageTarget === '' ? '' : ideFloatSafeUrl(imageTarget, true)
      if (src === '') pushText(image === null ? token : image[1])
      else nodes.push(h(IdeFloatImage, {
        key,
        src,
        alt: image[1],
        // 本地路径的图才可能「文件没了」；网络图加载失败也给同一句提示。
        path: imageTarget,
        tr: typeof tr === 'function' ? tr : (key) => key,
      }))
    } else if (token.startsWith('[')) {
      const link = /^\[([^\]]+)\]\((?:<([^>\n]+)>|([^)\s]+))\)$/.exec(token)
      const target = link === null ? '' : (link[2] ?? link[3] ?? '')
      const localLink = target === '' ? '' : ideFloatFileUrl(target)
      const href = localLink !== '' ? localLink : target === '' ? '' : ideFloatSafeUrl(target)
      if (href === '') pushText(link === null ? token : link[1])
      else nodes.push(h('a', {
        key,
        className: 'iw-float-md-link',
        href,
        target: '_blank',
        rel: 'noreferrer',
        // 代码 / 文本用代码工作区打开；其余（网页、图片、压缩包）保持浏览器。
        onClick: (event) => ideFloatLinkClick(event, target, options),
      }, link[1]))
    } else if (token.startsWith('<http')) {
      const url = token.slice(1, -1)
      nodes.push(h('a', { key, className: 'iw-float-md-link', href: url, target: '_blank', rel: 'noreferrer' }, url))
    } else if (token.startsWith('**') || token.startsWith('__')) {
      nodes.push(h('strong', { key }, ideFloatInline(token.slice(2, -2), `${key}s`, tr, options)))
    } else if (token.startsWith('~~')) {
      nodes.push(h('del', { key }, ideFloatInline(token.slice(2, -2), `${key}s`, tr, options)))
    } else if (/^https?:\/\//.test(token)) {
      const trimmed = token.replace(/[.,;:!?]+$/, '')
      const href = ideFloatSafeUrl(trimmed)
      if (href === '') pushText(token)
      else {
        nodes.push(h('a', { key, className: 'iw-float-md-link', href, target: '_blank', rel: 'noreferrer' }, trimmed))
        if (trimmed !== token) pushText(token.slice(trimmed.length))
      }
    } else {
      nodes.push(h('em', { key }, ideFloatInline(token.slice(1, -1), `${key}s`, tr, options)))
    }
    last = match.index + token.length
  }
  if (last < String(text ?? '').length) pushText(String(text ?? '').slice(last))
  return nodes
}

/** One table row split on unescaped pipes; a trailing pipe is optional. */
function ideFloatTableCells(line) {
  const text = String(line ?? '').trim().replace(/^\|/, '').replace(/\|$/, '')
  const cells = []
  let current = ''
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index]
    if (char === '\\' && text[index + 1] === '|') {
      current += '\\|'
      index += 1
      continue
    }
    if (char === '|') {
      cells.push(current.trim())
      current = ''
      continue
    }
    current += char
  }
  cells.push(current.trim())
  return cells
}

/** The alignment row of a GFM table, or null when the line is not one. */
function ideFloatTableAlign(line) {
  if (!String(line ?? '').includes('|')) return null
  const cells = ideFloatTableCells(line)
  if (cells.length === 0) return null
  const align = []
  for (const cell of cells) {
    const match = /^(:?)-+(:?)$/.exec(cell)
    if (match === null) return null
    align.push(match[1] === ':' && match[2] === ':' ? 'center' : match[2] === ':' ? 'right' : match[1] === ':' ? 'left' : '')
  }
  return align
}

/** Block-level markdown: fences, headings, tables, lists, quotes, rules, paragraphs. */
function ideFloatMarkdownBlocks(text) {
  const lines = String(text ?? '').split(/\r?\n/)
  const blocks = []
  let index = 0
  while (index < lines.length) {
    const line = lines[index]
    if (/^\s*(```|~~~)/.test(line)) {
      const fence = line.trim().slice(0, 3)
      const lang = line.trim().slice(3).trim()
      const body = []
      index += 1
      while (index < lines.length && !lines[index].trim().startsWith(fence)) {
        body.push(lines[index])
        index += 1
      }
      index += 1
      blocks.push({ type: 'code', lang, text: body.join('\n') })
      continue
    }
    if (/^\s*$/.test(line)) {
      index += 1
      continue
    }
    const heading = /^(#{1,6})\s+(.*)$/.exec(line)
    if (heading !== null) {
      blocks.push({ type: 'heading', level: heading[1].length, text: heading[2].replace(/\s+#+\s*$/, '') })
      index += 1
      continue
    }
    if (/^\s*(?:[-*_])\s*(?:[-*_]\s*){2,}$/.test(line)) {
      blocks.push({ type: 'hr' })
      index += 1
      continue
    }
    if (/^\s*>\s?/.test(line)) {
      const body = []
      while (index < lines.length && /^\s*>\s?/.test(lines[index])) {
        body.push(lines[index].replace(/^\s*>\s?/, ''))
        index += 1
      }
      blocks.push({ type: 'quote', text: body.join('\n') })
      continue
    }
    // A table needs a header row and an alignment row right under it.
    if (String(line).includes('|') && index + 1 < lines.length) {
      const align = ideFloatTableAlign(lines[index + 1])
      if (align !== null) {
        const head = ideFloatTableCells(line)
        const rows = []
        index += 2
        while (index < lines.length && String(lines[index]).includes('|') && !/^\s*$/.test(lines[index])) {
          rows.push(ideFloatTableCells(lines[index]))
          index += 1
        }
        blocks.push({ type: 'table', align, head, rows })
        continue
      }
    }
    if (/^\s*(?:[-*+]|\d+[.)])\s+/.test(line)) {
      const ordered = /^\s*\d+[.)]\s+/.test(line)
      const items = []
      while (index < lines.length) {
        const item = /^(\s*)(?:[-*+]|\d+[.)])\s+(.*)$/.exec(lines[index])
        if (item === null) {
          // An indented line continues the item above it.
          if (items.length > 0 && /^\s{2,}\S/.test(lines[index])) {
            items[items.length - 1].text += `\n${lines[index].trim()}`
            index += 1
            continue
          }
          break
        }
        const depth = Math.min(6, Math.floor(item[1].replace(/\t/g, '  ').length / 2))
        let body = item[2]
        let task = null
        const checkbox = /^\[([ xX])\]\s+(.*)$/.exec(body)
        if (checkbox !== null) {
          task = checkbox[1].toLowerCase() === 'x'
          body = checkbox[2]
        }
        items.push({ text: body, depth, task })
        index += 1
      }
      blocks.push({ type: ordered ? 'ol' : 'ul', items })
      continue
    }
    // Paragraph: soft breaks join with a space, a two-space/backslash break keeps a newline.
    const body = [line]
    index += 1
    while (index < lines.length) {
      const next = lines[index]
      if (/^\s*$/.test(next)) break
      // Setext heading: the line under a single paragraph line underlines it.
      if (body.length === 1 && /^\s*(=+|-+)\s*$/.test(next)) {
        blocks.push({ type: 'heading', level: next.trim().startsWith('=') ? 1 : 2, text: body[0].trim() })
        index += 1
        body.length = 0
        break
      }
      if (/^\s*(```|~~~)/.test(next) || /^\s*#{1,6}\s+/.test(next) || /^\s*>\s?/.test(next)
        || /^\s*(?:[-*+]|\d+[.)])\s+/.test(next)) break
      if (String(next).includes('|') && index + 1 < lines.length && ideFloatTableAlign(lines[index + 1]) !== null) break
      body.push(next)
      index += 1
    }
    if (body.length === 0) continue
    let joined = ''
    let hardAt = false
    for (let position = 0; position < body.length; position += 1) {
      const raw = body[position]
      const hard = position < body.length - 1 && (/\s{2,}$/.test(raw) || /\\$/.test(raw))
      const clean = raw.replace(/\\$/, '').replace(/\s+$/, '')
      if (position === 0) joined = clean
      else if (hardAt !== undefined && hardAt === true) joined += `\n${clean}`
      else joined += ` ${clean}`
      hardAt = hard
    }
    blocks.push({ type: 'paragraph', text: joined })
  }
  return blocks
}

/**
 * One fenced code block, shaped like the conversation's: a quiet header with the
 * block name on the left and the wrap/copy controls on the right.
 */
function IdeFloatCodeBlock({ code, lang, tr }) {
  const [copied, setCopied] = useState(false)
  // Long lines are readable in a narrow card only when they wrap, so that is
  // the default and the header offers the switch.
  const [wrap, setWrap] = useState(true)
  const language = ideLangOf(`x.${String(lang ?? '').trim()}`) || ''
  const lines = useMemo(() => String(code ?? '').split('\n'), [code])
  const copy = () => {
    if (ideCopyToClipboard(String(code ?? '')) !== true) return
    setCopied(true)
    setTimeout(() => setCopied(false), 1200)
  }
  return h('div', { className: 'iw-float-md-codeblock' }, [
    h('div', { key: 'head', className: 'iw-float-md-codehead' }, [
      // An unlabelled or plain-text fence is just "代码块", as DSH calls it.
      h('span', {
        key: 'lang',
        className: 'iw-float-md-codelang',
      }, language === '' || language === 'txt' ? tr('floatCode') : ideLangLabel(language) || tr('floatCode')),
      h('span', { key: 'acts', className: 'iw-float-md-codeacts' }, [
        h('button', {
          key: 'wrap',
          type: 'button',
          className: `iw-float-md-codeact${wrap ? ' on' : ''}`,
          title: tr('floatWrap'),
          onClick: () => setWrap(!wrap),
        }, h(IdeWrapIcon, { size: 14 })),
        h('button', {
          key: 'copy',
          type: 'button',
          className: 'iw-float-md-codeact',
          title: copied ? tr('floatCopied') : tr('floatCopy'),
          onClick: copy,
        }, h(IdeCopyIcon, { size: 14 })),
      ]),
    ]),
    h('pre', {
      key: 'pre',
      className: `iw-float-md-pre${wrap ? ' iw-float-md-wrapped' : ''}`,
    }, (() => {
      // 代码块也按行累计括号层级，和代码工作区里看到的一致。
      let depth = 0
      return lines.map((line, lineIndex) => {
        const tracked = ideTokenizeTracked(line, language, depth)
        depth = tracked.depth
        return h('div', {
          key: lineIndex,
          className: 'iw-float-md-line',
        }, tracked.runs.map((run, runIndex) => (run.cls === ''
          ? run.text
          : h('span', { key: runIndex, className: run.cls }, run.text))))
      })
    })()),
  ])
}

/** Assistant text rendered like the conversation: code, tables, lists, links and images. */
function IdeFloatMarkdown({ text, tr, store, openFile }) {
  const blocks = useMemo(() => ideFloatMarkdownBlocks(text), [text])
  const inlineOptions = { store, openFile }
  const cellClass = (align) => (align === '' || align === undefined ? undefined : `iw-float-md-${align}`)
  return h('div', { className: 'iw-float-md' }, blocks.map((block, index) => {
    const key = `b${index}`
    if (block.type === 'code') {
      if (ideIsMermaidFence(block.lang, block.text)) return h(IdeFloatMermaid, { key, code: block.text, tr })
      return h(IdeFloatCodeBlock, { key, code: block.text, lang: block.lang, tr })
    }
    if (block.type === 'heading') return h('div', { key, className: `iw-float-md-h iw-float-md-h${block.level}` }, ideFloatInline(block.text, key, tr, inlineOptions))
    if (block.type === 'hr') return h('div', { key, className: 'iw-float-md-hr' })
    if (block.type === 'quote') return h('blockquote', { key, className: 'iw-float-md-quote' }, ideFloatInline(block.text, key, tr, inlineOptions))
    if (block.type === 'table') {
      return h('div', { key, className: 'iw-float-md-tablewrap' }, h('table', { key: 't', className: 'iw-float-md-table' }, [
        h('thead', { key: 'head' }, h('tr', { key: 'row' }, block.head.map((cell, column) => h('th', {
          key: `c${column}`,
          className: cellClass(block.align[column]),
        }, ideFloatInline(cell, `${key}h${column}`, tr, inlineOptions))))),
        h('tbody', { key: 'body' }, block.rows.map((row, rowIndex) => h('tr', { key: `r${rowIndex}` }, block.head.map((_, column) => h('td', {
          key: `c${column}`,
          className: cellClass(block.align[column]),
        }, ideFloatInline(row[column] ?? '', `${key}r${rowIndex}c${column}`, tr, inlineOptions)))))),
      ]))
    }
    if (block.type === 'ul' || block.type === 'ol') {
      return h(block.type, { key, className: 'iw-float-md-list' }, block.items.map((item, itemIndex) => h('li', {
        key: `${key}l${itemIndex}`,
        className: item.task === null || item.task === undefined
          ? undefined
          : `iw-float-md-task${item.task === true ? ' iw-float-md-done' : ''}`,
        style: item.depth > 0 ? { marginLeft: `${Math.min(item.depth, 6) * 14}px` } : undefined,
      }, [
        item.task === null || item.task === undefined
          ? null
          : h('span', { key: 'check', className: 'iw-float-md-check' }, item.task === true ? '☑' : '☐'),
        ...ideFloatInline(item.text.replace(/\n/g, ' '), `${key}l${itemIndex}`, tr, inlineOptions),
      ])))
    }
    return h('p', { key, className: 'iw-float-md-p' }, ideFloatInline(block.text, key, tr, inlineOptions))
  }))
}

/**
 * The floating card.
 *
 * @param props.sessions - the Client `sessions` service (retention + prompt).
 * @param props.modelDirectories - the model directory service the composer uses.
 */
/** How many plain-text lines the card's terminal keeps before dropping old ones. */
const IDE_FLOAT_TERM_LINES = 600

/**
 * Fold one terminal chunk into the card's plain-text screen.
 *
 * The card shows text, not a full VT emulator: escape sequences are dropped
 * (so colour and cursor moves vanish), `\r` rewrites the current line (progress
 * bars), `\b` erases a character, and a clear-screen sequence starts over.
 * Ordinary commands read fine; a full-screen program (vim, top) belongs in
 * DSH's own terminal, which the card's hint says.
 *
 * @returns the visible screen text, capped at {@link IDE_FLOAT_TERM_LINES} lines.
 */
function ideTerminalFold(screen, data) {
  const source = typeof data === 'string' ? data : ''
  const clear = /\x1b\[[23]J/.test(source)
  const rows = clear || screen === '' ? [] : String(screen).split('\n')
  let line = rows.length === 0 ? '' : rows.pop()
  // A real cursor, not 「clear the row」: PTY echo writes `command\r\n`, so a
  // carriage return must move back to the start and let the next characters
  // overwrite, exactly as a terminal would. Progress bars rely on the same move.
  let cursor = line.length
  let index = 0
  while (index < source.length) {
    const char = source[index]
    if (char === '\x1b') {
      if (source[index + 1] === '[') {
        let end = index + 2
        while (end < source.length && !(source[end] >= '@' && source[end] <= '~')) end += 1
        const final = source[end]
        const params = source.slice(index + 2, end)
        // Erase-in-line: the progress-bar cleanup that follows a rewrite.
        if (final === 'K') {
          if (params === '2') line = ''
          else line = line.slice(0, Math.min(cursor, line.length))
          cursor = Math.min(cursor, line.length)
        }
        index = end + 1
        continue
      }
      if (source[index + 1] === ']') {
        let end = index + 2
        while (end < source.length && source[end] !== '\x07' && !(source[end] === '\x1b' && source[end + 1] === '\\')) end += 1
        index = source[end] === '\x07' ? end + 1 : end + 2
        continue
      }
      index += 2
      continue
    }
    if (char === '\r') { cursor = 0; index += 1; continue }
    if (char === '\b') { cursor = Math.max(0, cursor - 1); index += 1; continue }
    if (char === '\n') { rows.push(line); line = ''; cursor = 0; index += 1; continue }
    if (char === '\t') { line = `${line.slice(0, cursor)}  ${line.slice(cursor)}`; cursor += 2; index += 1; continue }
    if (char.charCodeAt(0) < 32) { index += 1; continue }
    line = `${line.slice(0, cursor)}${char}${line.slice(cursor + 1)}`
    cursor += 1
    index += 1
  }
  rows.push(line)
  return rows.slice(-IDE_FLOAT_TERM_LINES).join('\n')
}

/**
 * The card's terminal face.
 *
 * It borrows DSH's own PTY through the `webTerminals` service that backs the
 * right-side terminal tabs, so the shell, cwd and permissions are the same ones
 * DSH would give that Session. Rendering is the plain-text fold above, and the
 * input line sends a whole command at a time.
 */
/** The package whose lazy chunk carries the real terminal (xterm + TerminalBody). */
const IDE_FLOAT_TERMINAL_PACKAGE = '@deepseek-ai/dsh-client-ui-sidebar-terminal'
const IDE_FLOAT_TERMINAL_CHUNK = '@deepseek-ai/dsh-client-ui-sidebar-terminal/client.terminal.js'

let terminalChunkPromise = null

/**
 * Load DSH's own terminal view (xterm + `TerminalBody`) once.
 *
 * The sidebar terminal ships that view as a package-local lazy chunk, so the
 * page only has it in memory after someone opened a terminal tab. Its factory
 * registers through `__ModuleLoader__`; from then on `require` resolves it.
 * When it is not registered yet the chunk URL is computed exactly the way the
 * client module system computes it and the script registers itself. Failure is
 * not fatal: the card falls back to its plain-text terminal.
 */
function ideFloatTerminalChunk() {
  if (terminalChunkPromise !== null) return terminalChunkPromise
  terminalChunkPromise = (async () => {
    try { return require(IDE_FLOAT_TERMINAL_CHUNK) } catch (error) { void error }
    const entries = Array.isArray(globalThis.__DSH_BOOT__?.entries) ? globalThis.__DSH_BOOT__.entries : []
    const row = entries.find((entry) => entry?.id === IDE_FLOAT_TERMINAL_PACKAGE)
    if (row === undefined || typeof document === 'undefined') return null
    const resourceStart = typeof row.url === 'string' ? row.url.indexOf('/??') : -1
    const revisionStart = resourceStart < 0 ? -1 : row.url.indexOf('&rev=', resourceStart + 3)
    if (resourceStart < 0 || revisionStart < 0) return null
    const url = `${row.url.slice(0, resourceStart)}/${row.id}/client.terminal.js?${row.url.slice(revisionStart + 1)}`
    await new Promise((resolve, reject) => {
      const script = document.createElement('script')
      script.src = url
      script.onload = () => resolve()
      script.onerror = () => reject(new Error('terminal chunk failed'))
      document.head.append(script)
    })
    return require(IDE_FLOAT_TERMINAL_CHUNK)
  })().catch((error) => {
    ideLogRecord('warn', 'float', 'terminal chunk unavailable', error?.message ?? String(error))
    return null
  })
  return terminalChunkPromise
}

/**
 * The card's terminal face.
 *
 * It prefers DSH's own sidebar-terminal view (a real xterm screen: colours,
 * cursor, full-screen programs, keyboard on the PTY), which shares the
 * `webTerminals` service with the right-side terminal tabs. Until that chunk is
 * available the plain-text fold below keeps the face usable.
 */
function IdeFloatTerminal({ webTerminals, sessionId, tr, theme, locale }) {
  const [chunk, setChunk] = useState(undefined)
  useEffect(() => {
    let alive = true
    ideFloatTerminalChunk().then((loaded) => {
      if (alive) setChunk(loaded)
    })
    return () => { alive = false }
  }, [])
  if (chunk === undefined) {
    return h('div', { className: 'iw-float-term-empty' }, tr('floatTerminalConnecting'))
  }
  if (chunk === null || typeof chunk.TerminalBody !== 'function' || theme === undefined || theme === null || locale === undefined || locale === null) {
    ideLogRecord('warn', 'float', 'terminal fallback', JSON.stringify({ loaded: chunk !== null && chunk !== undefined, keys: Object.keys(chunk ?? {}), body: typeof chunk?.TerminalBody, theme: theme !== undefined && theme !== null, locale: locale !== undefined && locale !== null }))
    return h(IdeFloatPlainTerminal, { webTerminals, sessionId, tr })
  }
  return h(IdeFloatDshTerminal, { chunk, webTerminals, sessionId, theme, locale })
}

/**
 * DSH's `TerminalBody` with the slots it expects fabricated for the card:
 * a fixed occurrence key, a theme observable and the sidebar-terminal copy.
 */
function IdeFloatDshTerminal({ chunk, webTerminals, sessionId, theme, locale }) {
  const base = 'dsh-ide-window:float-terminal'
  // Bumped only when the saved terminal behind the content id no longer exists
  // (the process ended): rebind a fresh PTY instead of the sidebar's empty state.
  const [attempt, setAttempt] = useState(0)
  const key = attempt === 0 ? base : `${base}:${attempt}`
  const view = useMemo(() => {
    try {
      return webTerminals.view(sessionId, key, key)
    } catch (error) {
      ideLogRecord('warn', 'float', 'terminal view failed', error?.message ?? String(error))
      return null
    }
  }, [webTerminals, sessionId, key])
  const state = useSyncExternalStore(
    view === null ? () => () => {} : view.state.subscribe,
    view === null ? () => null : view.state.getSnapshot,
    view === null ? () => null : view.state.getSnapshot,
  )
  useEffect(() => {
    if (state?.issue === 'missingTerminal') setAttempt((current) => current + 1)
  }, [state?.issue])
  const tab = useMemo(() => ({ id: key, visible: true, actions: { openTab: () => {} } }), [key])
  const useTabInfo = useMemo(() => () => ({ tab }), [tab])
  const useTerminal = useMemo(() => () => useSyncExternalStore(view.state.subscribe, view.state.getSnapshot), [view])
  const useTheme = useMemo(() => (selector) => useSyncExternalStore(theme.subscribe, () => selector(theme.getSnapshot())), [theme])
  const t = useMemo(() => locale.bind('sidebarTerminal'), [locale])
  const TerminalBody = chunk.TerminalBody
  return h('div', { className: 'iw-float-term-host' }, h(TerminalBody, { useTabInfo, useTerminal, useTheme, view: () => view, t }))
}

function IdeFloatPlainTerminal({ webTerminals, sessionId, tr }) {
  const key = 'dsh-ide-window:float-terminal'
  const usable = webTerminals !== undefined && webTerminals !== null && sessionId !== ''
  const view = useMemo(() => {
    if (!usable) return null
    try {
      return webTerminals.view(sessionId, key, key)
    } catch (error) {
      ideLogRecord('warn', 'float', 'terminal view failed', error?.message ?? String(error))
      return null
    }
  }, [usable, webTerminals, sessionId])
  const [screen, setScreen] = useState('')
  const [draft, setDraft] = useState('')
  const screenRef = useRef(null)
  const subscribe = view === null ? () => () => {} : (listener) => view.state.subscribe(listener)
  const snapshot = view === null ? () => null : () => view.state.getSnapshot()
  const state = useSyncExternalStore(subscribe, snapshot, snapshot)
  useEffect(() => {
    if (view === null) return undefined
    const off = view.mount()
    return typeof off === 'function' ? off : undefined
  }, [view])
  const revision = state?.render?.revision
  useEffect(() => {
    if (view === null) return
    const render = view.state.getSnapshot().render
    if (render === undefined) return
    const frame = render.frame
    setScreen((current) => (frame.type === 'snapshot'
      ? ideTerminalFold('', frame.screen)
      : frame.type === 'output' ? ideTerminalFold(current, frame.data) : current))
    // The stream releases one frame at a time: without this ack it stops after
    // the snapshot and the screen never grows again.
    view.acknowledge(render.revision)
  }, [view, revision])
  useEffect(() => {
    const element = screenRef.current
    if (element !== null) element.scrollTop = element.scrollHeight
  }, [screen])
  useEffect(() => {
    const element = screenRef.current
    if (element === null || view === null) return undefined
    const fit = () => {
      const width = element.clientWidth
      const height = element.clientHeight
      if (width <= 0 || height <= 0) return
      view.resize(Math.max(20, Math.floor(width / 7.2)), Math.max(6, Math.floor(height / 17)))
    }
    fit()
    if (typeof ResizeObserver !== 'function') return undefined
    const observer = new ResizeObserver(fit)
    observer.observe(element)
    return () => observer.disconnect()
  }, [view])
  if (!usable) return h('div', { className: 'iw-float-term-empty' }, tr('floatTerminalNoSession'))
  const phase = state?.phase ?? 'loading'
  const status = phase === 'connected' ? tr('floatTerminalConnected')
    : phase === 'failed' ? tr('floatTerminalFailed')
      : phase === 'closed' ? tr('floatTerminalClosed')
        : phase === 'disconnected' ? tr('floatTerminalDisconnected')
          : tr('floatTerminalConnecting')
  const ready = phase === 'connected'
  const submit = (event) => {
    event.preventDefault()
    if (view === null || !ready || draft === '') return
    view.write(`${draft}\r`, true)
    setDraft('')
  }
  const interrupt = () => {
    if (view !== null && ready) view.write('\u0003', true)
  }
  return h('div', { className: 'iw-float-term' }, [
    h('div', { key: 'bar', className: 'iw-float-term-bar' }, [
      h('span', { key: 's', className: 'iw-float-term-status' }, status),
      h('span', { key: 'h', className: 'iw-float-term-hint' }, tr('floatTerminalHint')),
      h('button', {
        key: 'break',
        type: 'button',
        className: 'iw-float-term-btn',
        disabled: !ready,
        title: tr('floatTerminalInterrupt'),
        onClick: interrupt,
      }, 'Ctrl+C'),
    ]),
    h('pre', { key: 'screen', className: 'iw-float-term-screen', ref: screenRef }, screen),
    h('form', { key: 'form', className: 'iw-float-term-form', onSubmit: submit }, [
      h('input', {
        key: 'input',
        className: 'iw-float-term-input',
        value: draft,
        placeholder: tr('floatTerminalInput'),
        disabled: !ready,
        spellCheck: false,
        autoComplete: 'off',
        onChange: (event) => setDraft(event.target.value),
      }),
      h('button', {
        key: 'send',
        type: 'submit',
        className: 'iw-float-term-send',
        disabled: !ready || draft === '',
        title: tr('floatTerminalRun'),
      }, '\u21b5'),
    ]),
  ])
}

/** The running row has its own one-second clock, so the whole card stays still. */
function IdeFloatRunningClock({ turnStart, tr }) {
  const [, setTick] = useState(0)
  useEffect(() => {
    const timer = globalThis.setInterval(() => setTick((tick) => tick + 1), 1000)
    return () => globalThis.clearInterval(timer)
  }, [])
  return h('div', { className: 'iw-float-thinking' }, [
    h('span', { key: 'i', className: 'iw-float-thinking-icon' }, h(IdeSparkleIcon, { size: 15 })),
    h('span', { key: 't', className: 'iw-float-thinking-text' }, tr('floatRunningElapsed', {
      running: tr('floatRunning'),
      elapsed: ideFloatElapsed(turnStart === 0 ? 0 : Date.now() - turnStart, tr),
    })),
  ])
}

function IdeFloatingAsk({ t, store, sessions, modelDirectories, translate, openSession, startSession, useWorkspaces, openInWorkspace, goToChat, composeText, commandList, workspaceList, skillList, modeList, modeLabel, webTerminals, theme, locale, openPanel }) {
  /**
   * 点悬浮卡里的引用链接：先按工作区文件开，开不了再按绝对路径开（外部文件）。
   * **开出来以后一定要切到代码工作区**——用户常常在对话页点它，标签在面板里
   * 开了却看不到，看起来就是「点了没反应」。
   */
  const openFromLink = (path) => {
    if (path === '') return false
    if (typeof openInWorkspace === 'function' && openInWorkspace(path) === true) return true
    if (typeof store.openExternal !== 'function' || store.openExternal(path) !== true) return false
    store.setNotice('')
    if (typeof openPanel === 'function') openPanel()
    return true
  }
  const tr = ideTranslateOf({ t, translate })
  const state = useSyncExternalStore(store.subscribe, store.getState, store.getState)
  const [binding, setBinding] = useState(null)
  const bodyRef = useRef(null)
  // Whether the transcript should follow the newest line.
  const stickRef = useRef(true)
  // 滚到顶时往回补历史：记录「正在加载」与补完要还原的滚动高度。
  const olderRef = useRef({ busy: false, pending: false, height: 0 })
  // 「＋ 新建会话」之后，不跟随时把卡片收养到新会话上（只认卡片自己发起的创建）。
  const pinnedAdoptRef = useRef(false)
  // 上拉回弹的实时值（不在 state 里累积，避免每帧渲染整个卡片）。
  const pullRef = useRef({ value: 0, timer: 0 })
  // 监听器里要调最新的 loadOlderRows（每次渲染都会重建）。
  const loadOlderRef = useRef(null)
  const olderAvailableRef = useRef(false)
  // 当前窗口折出来的总行数（含被 rowLimit 截掉的部分）。
  const transcriptTotalRef = useRef(0)
  // 窗口本身是否已经超过卡片上限（超过才说「只保留最近 N 行」）。
  const transcriptCappedRef = useRef(false)
  // 回调 ref 挂上的手势清理函数（节点卸载或重新渲染时先解绑）。
  const gestureCleanupRef = useRef(null)
  const [olderBusy, setOlderBusy] = useState(false)
  // 会话窗口里还有没有更早的一页（有才允许上拉加载）。
  const [olderAvailable, setOlderAvailable] = useState(false)
  // 上拉到顶后的「回弹」高度：内容整体往下推，松手/到阈值就加载。
  const [pull, setPull] = useState(0)
  // 拉到顶时的提示（已到开头 / 只保留最近若干行）：一句话，看完自己消失。
  const [startHint, setStartHint] = useState('')
  // 会话的模式（Agent 预设）：DSH 表头显示的就是它，卡片只展示不改。
  const [presetId, setPresetId] = useState('')
  const [presets, setPresets] = useState([])
  // 卡片默认只画最后 200 行；用户主动往回翻时按步长放宽，别让补进来的行被裁掉。
  const [rowLimit, setRowLimit] = useState(IDE_FLOAT_MESSAGES)
  // 滚到顶 = 用户想看历史：整段对话铺开，直到发消息或切会话才回到「本轮状态板」。
  const [historyMode, setHistoryMode] = useState(false)
  const [entries, setEntries] = useState([])
  const [draft, setDraft] = useState('')
  const [sending, setSending] = useState(false)
  const [models, setModels] = useState(null)
  // The label of a selection the Host accepted but has not projected yet.
  const [picked, setPicked] = useState(null)
  const [menu, setMenu] = useState('')
  // 缩略球悬停时的底部窗口列表；收起状态下才用。
  const [dockHover, setDockHover] = useState(false)
  useEffect(() => {
    if (!dockHover) return undefined
    const onKey = (event) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      setDockHover(false)
    }
    globalThis.addEventListener('keydown', onKey, true)
    return () => globalThis.removeEventListener('keydown', onKey, true)
  }, [dockHover])
  // The orange Git bubble shows its live binding; rebinding it in Settings
  // updates the cap without touching the fan.
  const gitBindingLabel = ideShortcutLabel('git-window', state)
  // 第二颗圆钮是终端，键帽和 Git 钮一样实时跟随设置。
  const terminalBindingLabel = ideShortcutLabel('float-terminal', state)
  // 卡片的两副面孔：对话 / 终端。终端借用 DSH 自己的 PTY（右侧终端同一套服务）。
  // 放在 store 里，悬停弧线的终端钮和 Alt+2 才能打开同一面。
  const face = state.floatFace === 'terminal' ? 'terminal' : 'chat'
  const setFace = (next) => store.setFloatFace(next)
  // Which workspace the session menu has expanded: `undefined` means 「open the
  // card's own workspace」 (computed when the menu renders), `null` means every
  // group is collapsed.
  const [sessionOpen, setSessionOpen] = useState(undefined)
  // References and pasted images live as chips between the transcript and the text.
  const [refs, setRefs] = useState([])
  const [images, setImages] = useState([])
  const [preset, setPreset] = useState('')
  const [effort, setEffort] = useState(null)
  // Attachment bytes are fetched on demand: the log only carries references.
  // The `/` and `@` menus: the same Host catalog and the same directory listing
  // the conversation's composer offers, so the two never disagree.
  const [suggest, setSuggest] = useState(null)
  const rawEntries = useRef([])
  const suggestSeq = useRef(0)
  const commandCache = useRef(null)
  const skillCache = useRef(null)
  const [plusItems, setPlusItems] = useState([])
  const directoryCache = useRef(new Map())
  const [pictures, setPictures] = useState({})
  // The picture the user is looking at.
  const [viewing, setViewing] = useState(null)
  const picturesRef = useRef({})
  picturesRef.current = pictures
  const pictureRequestsRef = useRef(new Set())
  // Object URLs own browser-side blobs: revoke them when the Session binding
  // changes or the card unmounts, and drop per-session pictures with it.
  useEffect(() => {
    setPictures({})
    return () => {
      if (typeof URL?.revokeObjectURL === 'function') {
        for (const url of Object.values(picturesRef.current)) {
          if (typeof url === 'string' && url.startsWith('blob:')) {
            try {
              URL.revokeObjectURL(url)
            } catch (error) {
              void error
            }
          }
        }
      }
      picturesRef.current = {}
    }
  }, [binding])
  const [projectedPreset, setProjectedPreset] = useState('')
  const cardRef = useRef(null)
  const titleBtnRef = useRef(null)
  const permChipRef = useRef(null)
  const modelChipRef = useRef(null)
  const effortChipRef = useRef(null)
  const inputRef = useRef(null)
  // Where the `/`, `@` and `+` menu paints. It is fixed to the viewport so a
  // short card cannot clip it down to a single row.
  const [suggestPos, setSuggestPos] = useState(null)
  // Where a popup opens: measured from the trigger, so a menu never lands at the
  // top of the card the way a flex child did.
  const [popup, setPopup] = useState(null)
  // An Enter that confirms an IME candidate must only commit the text, never
  // send: the conversation's composer behaves the same way. Some IMEs fire
  // `compositionend` just before that keydown, so the timestamp covers them.
  const composingRef = useRef(false)
  const composedAtRef = useRef(0)
  const dragRef = useRef(null)
  const menuRef = useRef(null)
  // 弹出列表和「方向键现在停在哪一行」：列表自己会滚，没这两个引用就没法让
  // 选中行跟着滚进可视区。
  const suggestListRef = useRef(null)
  const suggestRowRef = useRef(null)

  // Resolve every referenced image once; failures stay as a placeholder.
  useEffect(() => {
    if (binding === null) return undefined
    const wanted = []
    for (const row of entries) {
      for (const image of Array.isArray(row?.images) ? row.images : []) {
        const id = image?.attachmentId
        if (typeof id !== 'string' || id === '') continue
        if (picturesRef.current[id] !== undefined) continue
        if (pictureRequestsRef.current.has(id)) continue
        if (wanted.some((entry) => entry.attachmentId === id)) continue
        pictureRequestsRef.current.add(id)
        wanted.push(image)
      }
    }
    if (wanted.length === 0) return undefined
    let alive = true
    for (const image of wanted) {
      binding.session.readAttachment(image).then((result) => {
        pictureRequestsRef.current.delete(image.attachmentId)
        if (alive !== true) return
        if (result?.ok !== true) {
          ideLogRecord('warn', 'float', 'attachment failed', {
            code: result?.error?.code ?? 'unknown',
            message: result?.error?.message ?? '',
          })
          // 读不出来就别留一个永远转圈的骨架：标成失败，渲染成「图片无法加载」。
          setPictures((current) => (current[image.attachmentId] !== undefined ? current : { ...current, [image.attachmentId]: '' }))
          return
        }
        const data = result.value?.data
        const mediaType = result.value?.attachment?.mediaType ?? image.mediaType
        if (data === undefined) return
        const bytes = new Uint8Array(data)
        let url = ''
        if (typeof URL?.createObjectURL === 'function') {
          url = URL.createObjectURL(new Blob([bytes], { type: mediaType }))
        } else {
          let binary = ''
          for (const byte of bytes) binary += String.fromCharCode(byte)
          url = `data:${mediaType};base64,${btoa(binary)}`
        }
        setPictures((current) => (current[image.attachmentId] !== undefined ? current : { ...current, [image.attachmentId]: url }))
      }).catch(() => { pictureRequestsRef.current.delete(image.attachmentId) })
    }
    return () => {
      alive = false
      for (const image of wanted) pictureRequestsRef.current.delete(image.attachmentId)
    }
  }, [binding, entries])

  // Coming back into view (conversation → code workspace) shows the newest line
  // again, even if the user had scrolled up before leaving.
  useEffect(() => {
    if (state.floatOpen !== true) return
    stickRef.current = true
  }, [state.floatOpen])

  // 会话的模式：投影一变就跟着变（在 DSH 里换模式，卡片立刻同步）。
  useEffect(() => {
    if (binding === null) {
      setPresetId('')
      return undefined
    }
    const projections = binding.session?.projections
    if (projections === undefined || projections === null) return undefined
    const face = typeof projections.faceOf === 'function' ? projections.faceOf('agentPreset') : undefined
    const read = () => {
      const direct = typeof projections.get === 'function' ? projections.get('agentPreset') : undefined
      const fromFace = typeof face?.getSnapshot === 'function' ? face.getSnapshot() : undefined
      const fromSession = typeof binding.session?.getSnapshot === 'function'
        ? binding.session.getSnapshot()?.projectionValues?.agentPreset
        : undefined
      setPresetId(ideFloatPresetId(direct) || ideFloatPresetId(fromFace) || ideFloatPresetId(fromSession))
    }
    read()
    const off = typeof face?.subscribe === 'function' ? face.subscribe(read) : projections.subscribeAny?.(read)
    return () => {
      if (typeof off === 'function') off()
    }
  }, [binding])

  // 预设列表只为「自定义模式」的名字；拿不到就只显示内置模式的名字。
  useEffect(() => {
    if (typeof modeList !== 'function') return undefined
    let cancelled = false
    Promise.resolve(modeList())
      .then((result) => {
        if (cancelled) return
        if (Array.isArray(result?.value)) setPresets(result.value)
        else if (result?.error !== undefined) ideLogRecord('warn', 'float', 'presets failed', String(result.error))
      })
      .catch((error) => { if (cancelled !== true) ideLogRecord('warn', 'float', 'presets failed', error?.message ?? String(error)) })
    return () => { cancelled = true }
  }, [modeList])

  // 不跟随时，第一次进入就把面板当前会话钉住；之后 DSH 里怎么切都不动。
  useEffect(() => {
    if (state.floatFollow !== false) return
    if (state.floatSessionId !== undefined && state.floatSessionId !== null) return
    if (typeof state.sessionId !== 'string' || state.sessionId === '') return
    store.setFloatSessionId(state.sessionId)
  }, [state.floatFollow, state.floatSessionId, state.sessionId, store])

  // 卡片里点「＋ 新建会话」：新会话属于卡片自己，不跟随时也要跟过去。
  useEffect(() => {
    if (pinnedAdoptRef.current !== true) return
    pinnedAdoptRef.current = false
    if (state.floatFollow !== false) return
    if (typeof state.sessionId !== 'string' || state.sessionId === '') return
    store.setFloatSessionId(state.sessionId)
  }, [state.sessionId, state.floatFollow, store])

  // 滚到「更早」补一页：DSH 的会话窗口是分页的（首屏 ≥50 条消息、最多 500 条），
  // 卡片自己不请求就只能看到那一屏。补完把滚动位置往下推同样高度，视觉上停在原处。
  const loadOlderRows = async (options) => {
    // 点「加载更早的消息」是明确要看旧内容：补完把视图挪到新加载那段的开头。
    // 滚到顶触发时相反——保持原位置，新内容自然出现在上方。
    const reveal = options?.reveal === true
    const session = binding?.session
    const source = binding?.eventSource
    if (olderRef.current.busy) return
    // 往回翻就不再跟着最新一条走：否则补完历史，负责「贴底」的那个 effect 会
    // 立刻把视图拽回底部，用户根本看不到刚加载出来的旧消息。
    stickRef.current = false
    const element = bodyRef.current
    const taller = () => (element === null || element === undefined ? 0 : element.scrollHeight)
    const hasMore = source?.getSnapshot()?.hasMore === true
    const canLoad = session !== undefined && session !== null && typeof session.loadOlder === 'function'
    // 已经到会话开头（或这条会话没有分页）：不用请求，只把历史展开，
    // 让已经拿到的更早内容显示出来。
    const step = ideFloatOlderStep({
      hasMore,
      loadable: canLoad,
      total: transcriptTotalRef.current,
      limit: rowLimit,
      history: historyMode,
    })
    if (step === 'raise') {
      // 上限截掉了更早的行：先把它放出来，绝不在这时候说「已经到开头」。
      olderRef.current.height = taller()
      olderRef.current.top = element === null || element === undefined ? 0 : element.scrollTop
      setRowLimit(Math.min(transcriptTotalRef.current, rowCap))
      olderRef.current.pending = true
      return
    }
    if (step === 'expand') {
      // 展开「已加载但被本轮过滤掉」的历史。
      olderRef.current.height = taller()
      olderRef.current.top = element === null || element === undefined ? 0 : element.scrollTop
      setHistoryMode(true)
      olderRef.current.pending = true
      return
    }
    if (step === 'start' || step === 'none') {
      // 没得加载了就直说，并把人引到会话框——卡片不是阅读器，细节去对话看。
      // 但要说清是「到会话开头了」还是「卡片自己的上限截断了」：后者更早的行
      // 仍然在会话里，只是卡片不画。
      setStartHint(transcriptCappedRef.current
        ? tr('floatStartCapped', { count: rowCap })
        : tr('floatStartReached'))
      globalThis.setTimeout(() => setStartHint(''), 2600)
      return
    }
    olderRef.current.busy = true
    olderRef.current.height = taller()
    olderRef.current.top = element === null || element === undefined ? 0 : element.scrollTop
    setOlderBusy(true)
    if (!historyMode) setHistoryMode(true)
    try {
      await session.loadOlder()
      // 窗口补进来了，但卡片只画最后 N 行；放宽上限，让补进来的行真的出现。
      setRowLimit((current) => Math.min(current + IDE_FLOAT_MESSAGES, rowCap))
      olderRef.current.pending = true
      olderRef.current.reveal = reveal
    } catch (error) {
      ideLogRecord('warn', 'float', 'load older failed', error?.message ?? String(error))
    } finally {
      olderRef.current.busy = false
      setOlderBusy(false)
    }
  }

  // 已经到顶还继续往上滑：内容被「拉」下来一段，到阈值就自动加载更早一页。
  // 监听器挂在 body 节点上，用回调 ref（节点一出现就挂），不依赖 effect 的依赖数组：
  // 收起成球时 body 不存在，靠 effect 重挂很容易错过，手势就整个失效（踩过）。
  const attachBody = (node) => {
    if (typeof gestureCleanupRef.current === 'function') {
      gestureCleanupRef.current()
      gestureCleanupRef.current = null
    }
    bodyRef.current = node
    if (node === null || node === undefined) return
    gestureCleanupRef.current = createOlderGesture(node, {
      isBusy: () => olderRef.current.busy === true,
      load: (options) => {
        if (typeof loadOlderRef.current === 'function') void loadOlderRef.current(options)
      },
      pull: pullRef.current,
      setPull,
    })
  }

  loadOlderRef.current = loadOlderRows
  olderAvailableRef.current = olderAvailable

  // 新行渲染完再量高度：把滚动条往下推「长出来的那一段」，视线不跳。
  useLayoutEffect(() => {
    const older = olderRef.current
    if (older.pending !== true) return
    const element = bodyRef.current
    if (element === null || element === undefined) return
    const grown = element.scrollHeight - older.height
    // 下面这行是自己滚动：滚动事件会再进来一次，别把它当成用户在往回翻。
    older.suppressUntil = Date.now() + 800
    if (older.reveal === true) {
      // 明确点了「加载更早」：直接看到新加载的那段（它的开头就是最上面一行）。
      element.scrollTop = 0
    } else if (grown > 0) {
      // 滚到顶触发的：按点击时看到的位置还原，新内容自然出现在上方。
      element.scrollTop = Math.max(0, Number(older.top ?? 0) + grown)
    }
    older.reveal = false
    older.height = element.scrollHeight
    older.pending = false
  })

  // The transcript shows the newest line: on mount, when it comes back into
  // view, and after every new message. `stickRef` follows the user, so reading
  // older content is not yanked back; sending forces the jump.
  useEffect(() => {
    const element = bodyRef.current
    if (element === null || element === undefined || stickRef.current !== true) return undefined
    // 正在往回补历史：这时候贴到底就等于把刚加载出来的旧消息藏起来。
    if (olderRef.current.busy === true || olderRef.current.pending === true) return undefined
    const toBottom = () => { element.scrollTop = element.scrollHeight }
    toBottom()
    // A picture or a code block grows the transcript after it lays out, which
    // leaves the earlier position short of the real bottom.
    const timers = [60, 200, 600].map((delay) => globalThis.setTimeout(toBottom, delay))
    return () => {
      for (const timer of timers) globalThis.clearTimeout(timer)
    }
  })

  const sessionId = ideFloatTargetSession(state)
  const follow = state.floatFollow !== false
  const open = state.floatOpen === true && state.floatEnabled !== false && state.floatClosed !== true
  const collapsed = state.floatCollapsed === true
  // 行数上限来自设置（默认 2000，存储层已经夹过范围）。
  const rowCap = Number.isFinite(state.floatRowLimit) ? state.floatRowLimit : IDE_FLOAT_ROW_LIMIT_DEFAULT

  // Retain the Session on screen: the face owns the prompt call and the log
  // window, so nothing here needs the composer's DOM.
  useEffect(() => {
    if (sessions === undefined || sessions === null || sessionId === '') return undefined
    let reference
    try {
      reference = sessions.retain(sessionId, { source: 'controllerOperation' })
    } catch (error) {
      ideLogRecord('warn', 'float', 'retain failed', error?.message ?? String(error))
      return undefined
    }
    let cancelled = false
    Promise.resolve(reference.ready)
      .then((next) => { if (!cancelled) setBinding(next ?? null) })
      .catch((error) => {
        ideLogRecord('warn', 'float', 'session not ready', error?.message ?? String(error))
      })
    return () => {
      cancelled = true
      setBinding(null)
      reference.release()
    }
  }, [sessions, sessionId])

  // Committed messages, published by the binding's own event window.
  useEffect(() => {
    if (binding === null) {
      setEntries([])
      setRowLimit((current) => (current === IDE_FLOAT_MESSAGES ? current : IDE_FLOAT_MESSAGES))
      olderRef.current = { busy: false, pending: false, height: 0 }
      setHistoryMode(false)
      setOlderAvailable(false)
      return undefined
    }
    const source = binding.eventSource
    const read = () => {
      const snapshot = source.getSnapshot()
      const raw = snapshot?.entries
      // The transcript drops Tool calls; the progress line needs them.
      rawEntries.current = Array.isArray(raw) ? raw : []
      // 一次折出全部行，再按卡片上限截断。**总数必须是截断前的真实行数**：早先
      // 这里用的 `ideFloatTranscript` 默认只给 200 行，总数跟着被写成 200，
      // 「总数 > rowLimit」永远不成立——上拉到顶只会说「没有可加载的消息」，
      // 其实卡片自己手里还有更早的行没画出来。
      const all = ideFloatTranscript(raw, Number.MAX_SAFE_INTEGER, tr)
      const kept = ideFloatTranscriptWindow(all, rowCap)
      transcriptCappedRef.current = kept.capped
      transcriptTotalRef.current = kept.rows.length
      setEntries(kept.rows.length > rowLimit ? kept.rows.slice(-rowLimit) : kept.rows)
      setOlderAvailable(snapshot?.hasMore === true)
    }
    read()
    return source.subscribe(read)
  }, [binding, rowLimit, rowCap, tr])

  // The session directory, for the switcher in the header. The Workspace snapshot
  // carries the archive set, which is what keeps archived conversations out.
  const [sessionRows, setSessionRows] = useState([])
  const selectWorkspaces = typeof useWorkspaces === 'function' ? useWorkspaces : () => undefined
  const workspaceSnapshot = selectWorkspaces((snapshot) => snapshot)
  const archivedIds = workspaceSnapshot?.archivedSessionIds
  useEffect(() => {
    const list = sessions?.list
    if (list === undefined || list === null) return undefined
    const read = () => setSessionRows(ideFloatSessions(list.getSnapshot(), archivedIds))
    read()
    return list.subscribe(read)
  }, [sessions, archivedIds])

  // The model directory of this Session: the same snapshot the composer's model
  // chip renders, so the two can never disagree.
  useEffect(() => {
    if (modelDirectories === undefined || modelDirectories === null || sessionId === '') {
      setModels(null)
      return undefined
    }
    let directory
    try {
      directory = modelDirectories.directoryFor(sessionId)
    } catch (error) {
      ideLogRecord('warn', 'float', 'model directory failed', error?.message ?? String(error))
      return undefined
    }
    const read = () => setModels(directory.store.getSnapshot())
    read()
    const off = directory.store.subscribe(read)
    try {
      void directory.load?.()
    } catch (error) {
      ideLogRecord('warn', 'float', 'model catalog failed', error?.message ?? String(error))
    }
    return off
  }, [modelDirectories, sessionId])

  // The optimistic label lives until the projection actually moves. Comparing
  // ids is not enough: one provider can expose several labels under one id, so
  // the baseline is what the store said *before* the selection.
  useEffect(() => {
    if (picked === null) return
    const current = models?.current
    const key = current === undefined || current === null ? '' : `${current.provider ?? ''}:${current.model ?? ''}`
    if (key !== picked.baseline) setPicked(null)
  }, [models, picked])

  // A reference handed over by "复制引用回对话" becomes a chip in this card: the
  // card is open, so that is where the user is looking.
  useEffect(() => {
    const pending = state.floatInsert
    if (pending === null || typeof pending !== 'object' || typeof pending.text !== 'string' || pending.text === '') return
    setRefs((current) => (current.includes(pending.text) ? current : [...current, pending.text]))
    store.setFloatInsert(null)
    const area = cardRef.current?.querySelector('.iw-float-textarea')
    if (area instanceof HTMLElement) area.focus()
  }, [state.floatInsert, store])

  // The permission chip mirrors the Session. `permissions` is a Host projection
  // (wire view `{currentValue}`), so this is the same value the conversation's own
  // control reads — not a guess from the log.
  useEffect(() => {
    if (binding === null) {
      setProjectedPreset('')
      return undefined
    }
    const projections = binding.session?.projections
    if (projections === undefined || projections === null) return undefined
    const read = () => {
      const value = typeof projections.get === 'function' ? projections.get('permissions') : undefined
      setProjectedPreset(typeof value?.currentValue === 'string' ? value.currentValue : '')
    }
    read()
    const face = typeof projections.faceOf === 'function' ? projections.faceOf('permissions') : undefined
    const off = typeof face?.subscribe === 'function' ? face.subscribe(read) : projections.subscribeAny?.(read)
    return () => {
      if (typeof off === 'function') off()
    }
  }, [binding])

  useLayoutEffect(() => {
    const open = suggest !== null || menu === 'attach'
    const input = inputRef.current
    if (!open || input === null) { setSuggestPos(null); return }
    const rect = input.getBoundingClientRect()
    const viewportHeight = globalThis.innerHeight ?? 0
    const viewportWidth = globalThis.innerWidth ?? 0
    // A narrow card would squeeze names and descriptions into three words each;
    // the menu may grow wider than the composer as long as it stays on screen.
    const width = Math.round(Math.min(440, Math.max(rect.width, 340)))
    const left = Math.round(Math.min(Math.max(12, rect.left), Math.max(12, viewportWidth - width - 12)))
    setSuggestPos({
      left,
      width,
      bottom: Math.round(viewportHeight - rect.top + 4),
      maxHeight: Math.round(Math.min(320, Math.max(140, rect.top - 16))),
    })
  }, [suggest, menu])

  // 方向键把选中项往下移时，列表得跟着滚：`@` / `/` 一长，高亮就滑出 max-height
  // 之外，用户看不到「回车会执行哪一条」。只滚到刚好露出来，不居中也整屏跳。
  useEffect(() => {
    const list = suggestListRef.current
    const row = suggestRowRef.current
    if (list === null || row === null) return
    // 回到第一项就是回到列表开头：顺手归零，否则上一轮滚过的距离会把首个分组
    // 标题（文件 / 指令 / 技能）留在可视区外。
    if (suggest !== null && suggest.index === 0) {
      list.scrollTop = 0
      return
    }
    const delta = ideFloatSuggestScroll(list.getBoundingClientRect(), row.getBoundingClientRect())
    if (delta !== 0) list.scrollTop += delta
  }, [suggest])

  // Menus are positioned from their trigger every time one opens: the card is
  // resizable and the chips sit at its bottom, so a static offset drifts.
  useLayoutEffect(() => {
    if (menu === '') { setPopup(null); return }
    const card = cardRef.current
    const chip = menu === 'sessions'
      ? titleBtnRef.current
      : (menu === 'model' ? modelChipRef.current : (menu === 'effort' ? effortChipRef.current : null))
    const perm = menu === 'perm' ? permChipRef.current : chip
    const trigger = perm ?? card
    if (card === null || trigger === null) return
    const outer = card.getBoundingClientRect()
    const inner = trigger.getBoundingClientRect()
    setPopup(menu === 'sessions'
      ? { left: Math.round(inner.left - outer.left), top: Math.round(inner.bottom - outer.top + 6) }
      : { right: Math.round(outer.right - inner.right), bottom: Math.round(outer.bottom - inner.top + 6) })
  }, [menu])

  const permission = projectedPreset !== '' ? projectedPreset : (preset !== '' ? preset : ideFloatPermissionOf(entries))
  // 终端会拿到真实 shell，只有完全权限会话才允许打开；快捷键在卡片外，靠
  // 这个镜像值判断。
  const canOpenTerminal = permission === 'danger-full-access'
  const terminalToggleLabel = !canOpenTerminal && face !== 'terminal'
    ? tr('floatTerminalNeedsFull')
    : (face === 'terminal' ? tr('floatBackToChat') : tr('floatTerminal'))
  useEffect(() => {
    store.setFloatPermission(permission)
  }, [permission, store])

  /**
   * The three popups hang off their own trigger (the title, the permission chip,
   * the model chip). Before, they were flex children of the card, so a menu
   * opened at the top of the card — nowhere near the control that opened it.
   */
  const renderSessionsMenu = () => {
    if (menu !== 'sessions' || popup === null) return null
    // The menu opens on the workspace the card's conversation belongs to:
    // that group is expanded, the rest stay one click away. Clicking the
    // open group collapses it, so the bare workspace list is one click too.
    // `null` is 「all collapsed」; an empty string is the ungrouped group's key.
    const openWorkspace = sessionOpen === undefined
      ? ideFloatSessionOpen(sessionGroups, currentRow?.cwd ?? '')
      : sessionOpen
    return h('div', {
      key: 'sessions',
      className: 'iw-float-menu iw-float-sessions',
      ref: menuRef,
      style: { left: `${popup.left ?? 0}px`, top: `${popup.top ?? 0}px`, right: 'auto', bottom: 'auto' },
    }, [
        h('button', {
          key: 'new',
          type: 'button',
          className: 'iw-float-menu-item iw-float-menu-new',
          onClick: () => {
            setMenu('')
            pinnedAdoptRef.current = true
            if (typeof startSession === 'function') startSession(sessionId)
          },
        }, `+ ${tr('floatNewSession')}`),
        follow ? null : h('div', { key: 'pin', className: 'iw-float-menu-head' }, tr('floatPinnedHint')),
        sessionRows.length === 0
          ? h('div', { key: 'empty', className: 'iw-float-menu-empty' }, tr('floatSessionEmpty'))
          : sessionGroups.map((group) => {
            const expanded = group.cwd === openWorkspace
            // The same hue the card title wears: `ideFloatWorkspaceHue(cwd)`,
            // mixed into the body colour so both themes stay readable. This is
            // what makes the header and the workspace row the same colour.
            const hue = Number.isInteger(group.hue) ? group.hue : ideFloatWorkspaceHue(group.cwd)
            return h('div', {
              key: `g:${group.cwd}`,
              className: group.current ? 'iw-float-group-current' : undefined,
              style: group.ungrouped
                ? undefined
                : { '--iw-group-color': `color-mix(in oklab, hsl(${hue} 68% 52%) 72%, var(--dsw-alias-label-primary, currentColor))` },
            }, [
              h('button', {
                key: 'head',
                type: 'button',
                className: 'iw-float-group-head iw-float-group-toggle',
                title: group.ungrouped ? tr('floatUngrouped') : group.cwd,
                'aria-expanded': expanded ? 'true' : 'false',
                onClick: () => setSessionOpen(expanded ? null : group.cwd),
              }, [
                h('span', { key: 'caret', className: `iw-float-group-caret${expanded ? ' open' : ''}` }, expanded ? '▾' : '▸'),
                h('span', { key: 'n', className: 'iw-float-group-name' }, group.ungrouped ? tr('floatUngrouped') : group.title),
                group.current ? h('span', { key: 'c', className: 'iw-float-group-badge' }, tr('floatCurrentWorkspace')) : null,
              ]),
              expanded
                ? h('div', { key: 'list', className: 'iw-float-group-list' }, group.sessions.slice(0, 30).map((row) => h('button', {
                  key: row.sessionId,
                  type: 'button',
                  className: `iw-float-menu-item${row.sessionId === sessionId ? ' on' : ''}`,
                  title: row.cwd === '' ? (row.title || tr('floatUntitled')) : row.cwd,
                  onClick: () => {
                    setMenu('')
                    // 不跟随：只换卡片自己的会话，不动 DSH 面板；跟随：照旧打开那个会话。
                    if (!follow) store.setFloatSessionId(row.sessionId)
                    else if (typeof openSession === 'function') openSession(row.sessionId)
                  },
                }, [
                  h('span', { key: 't', className: 'iw-float-menu-label' }, row.title || tr('floatUntitled')),
                  row.running ? h('span', { key: 'r', className: 'iw-float-menu-group' }, tr('floatRunning')) : null,
                ])))
                : null,
            ])
          }),
      ])
  }

  const renderEffortMenu = () => (menu !== 'effort' || popup === null
    ? null
    : h('div', {
      key: 'efforts',
      className: 'iw-float-menu',
      style: { right: `${popup.right ?? 0}px`, bottom: `${popup.bottom ?? 0}px`, left: 'auto', top: 'auto', minWidth: '140px' },
    }, [
      h('div', { key: 'head', className: 'iw-float-menu-head' }, tr('floatEffort')),
      ...[{ id: '', label: tr('floatEffortDefault') }, ...efforts].map((entry) => h('button', {
        key: `e:${entry.id}`,
        type: 'button',
        className: `iw-float-menu-item${entry.id === (effort ?? '') ? ' on' : ''}`,
        onClick: () => { void chooseEffort(entry.id) },
      }, entry.label)),
    ]))

  const renderPermissionMenu = () => (menu !== 'perm' || popup === null
    ? null
    : h('div', {
      key: 'permmenu',
      className: 'iw-float-menu',
      style: { right: `${popup.right ?? 0}px`, bottom: `${popup.bottom ?? 0}px`, left: 'auto', top: 'auto', minWidth: '160px' },
    },
      IDE_FLOAT_PERMISSIONS.map((entry) => h('button', {
        key: entry.id,
        type: 'button',
        className: `iw-float-menu-item${entry.id === permission ? ' on' : ''}`,
        onClick: () => { void choosePermission(entry.id) },
      }, tr(entry.labelKey)))))

  const renderModelMenu = () => (menu !== 'model' || popup === null
    ? null
    : h('div', {
      key: 'models',
      className: 'iw-float-menu',
      style: { right: `${popup.right ?? 0}px`, bottom: `${popup.bottom ?? 0}px`, left: 'auto', top: 'auto', minWidth: '240px' },
    }, options.length === 0
      ? h('div', { key: 'none', className: 'iw-float-menu-empty' }, tr('floatModelEmpty'))
      : options.map((option) => h('button', {
        key: option.key,
        type: 'button',
        className: `iw-float-menu-item${option.model === models?.current?.model ? ' on' : ''}`,
        onClick: () => { void chooseModel(option) },
      }, [
        h('span', { key: 'l', className: 'iw-float-menu-label' }, option.label),
        h('span', { key: 'g', className: 'iw-float-menu-group' }, option.group),
      ]))))

  // `/` and `@` suggestions, recomputed whenever the draft changes. The lists
  // come from the Host (`commands.list` / `workspaceFiles.list`), which is the
  // same pair the conversation composer reads.
  useEffect(() => {
    // The `+` button opens the same catalogue as typing `/`: DSH words its
    // tooltip 「添加文件或调用指令」 for exactly that reason. No cancellation on
    // re-render here — the io callbacks arrive as fresh closures, so cancelling
    // would keep losing the race with the fetch.
    if (menu !== 'attach') return
    // An empty Session has no catalogue yet: the Host waits for one, so fall
    // back to the rows the card can offer on its own instead of hanging.
    if (sessionId === '' || sessionId === undefined) {
      setPlusItems(ideFloatSlashItems([], [], '', tr))
      return
    }
    const load = async () => {
      if (commandCache.current === null) {
        const result = typeof commandList === 'function' ? await commandList(sessionId) : { value: [] }
        if (result?.error !== undefined) {
          store.setNotice(`${tr('floatSuggestFailed')}: ${String(result.error)}`)
          return
        }
        commandCache.current = Array.isArray(result?.value) ? result.value : []
      }
      if (skillCache.current === null) {
        const result = typeof skillList === 'function' ? await skillList(sessionId) : { value: [] }
        skillCache.current = result?.error === undefined && Array.isArray(result?.value) ? result.value : []
      }
      setPlusItems(ideFloatSlashItems(commandCache.current, skillCache.current, '', tr))
    }
    void load().catch((error) => store.setNotice(`${tr('floatSuggestFailed')}: ${error?.message ?? error}`))
  }, [menu, sessionId])

  useEffect(() => {
    if (binding === null || sessionId === '') { setSuggest(null); return }
    const token = ideFloatTrigger(draft, draft.length)
    if (token === null) { setSuggest(null); return }
    const seq = suggestSeq.current + 1
    suggestSeq.current = seq
    const fresh = () => suggestSeq.current === seq
    if (token.sign === '/') {
      const run = async () => {
        let catalog = commandCache.current
        if (catalog === null) {
          const result = typeof commandList === 'function' ? await commandList(sessionId) : { value: [] }
          if (!fresh()) return
          if (result?.error !== undefined) {
            store.setNotice(`${tr('floatSuggestFailed')}: ${String(result.error)}`)
            setSuggest(null)
            return
          }
          catalog = Array.isArray(result?.value) ? result.value : []
          commandCache.current = catalog
        }
        let skills = skillCache.current
        if (skills === null) {
          const result = typeof skillList === 'function' ? await skillList(sessionId) : { value: [] }
          if (!fresh()) return
          skills = result?.error === undefined && Array.isArray(result?.value) ? result.value : []
          skillCache.current = skills
        }
        if (!fresh()) return
        const items = ideFloatSlashItems(catalog, skills, token.body, tr)
        setSuggest({ sign: '/', token, items, index: 0, dir: '' })
      }
      void run()
      return
    }
    const { dir, query } = ideFloatMentionQuery(token.body)
    const run = async () => {
      let entries = directoryCache.current.get(dir)
      if (entries === undefined) {
        // Paths are relative to the Session's workspace root, and `.` is that
        // root: an empty string is refused with "path is required".
        const result = typeof workspaceList === 'function'
          ? await workspaceList(sessionId, dir === '' ? '.' : dir)
          : { value: [] }
        if (!fresh()) return
        if (result?.error !== undefined) {
          store.setNotice(`${tr('floatSuggestFailed')}: ${String(result.error)}`)
          setSuggest(null)
          return
        }
        entries = (Array.isArray(result?.value) ? result.value : [])
          .map((raw) => ideFloatEntryOf(raw, dir))
          .filter((entry) => entry !== null)
        directoryCache.current.set(dir, entries)
      }
      if (!fresh()) return
      const needle = query.toLowerCase()
      const files = entries
        .filter((entry) => needle === '' || entry.name.toLowerCase().includes(needle))
        .sort((left, right) => (left.isDir === right.isDir ? left.name.localeCompare(right.name) : left.isDir ? -1 : 1))
        .slice(0, 40)
        .map((entry) => ({ kind: entry.isDir ? 'dir' : 'file', id: entry.path, label: entry.name, alias: '', description: '', section: 'file', icon: entry.isDir ? 'folder' : 'file' }))
      // The conversation's `@` list also offers other conversations.
      const chats = sessionRows
        .filter((row) => row.sessionId !== sessionId)
        // An untitled conversation has nothing to match or show here.
        .filter((row) => row.title !== '')
        .filter((row) => needle === '' || String(row.title).toLowerCase().includes(needle))
        .slice(0, 8)
        .map((row) => ({ kind: 'session', id: row.sessionId, label: row.title, alias: '', description: '', section: 'chat', icon: 'chat' }))
      setSuggest({ sign: '@', token, items: [...files, ...chats], index: 0, dir })
    }
    void run()
  }, [draft, binding, sessionId, commandList, workspaceList, skillList, sessionRows])

  // Pick one suggestion: a command runs through the Session's own command line,
  // a file becomes a reference chip — both exactly what the conversation does.
  const pickSuggest = (item) => {
    if (item === undefined) return
    const token = ideFloatTrigger(draft, draft.length)
    const cut = token === null ? draft : `${draft.slice(0, token.start)}${draft.slice(token.end)}`
    setDraft(cut)
    setSuggest(null)
    if (item.kind === 'mention') {
      // The conversation's 「文件」 row opens the `@` list rather than sending.
      setDraft(`${cut}@`)
      return
    }
    if (item.kind === 'model') {
      setMenu('model')
      return
    }
    if (item.kind === 'dir') {
      // Drill in: keep the trigger, append the directory and a slash.
      setDraft(`${cut}@${item.id}/`)
      return
    }
    if (item.kind === 'file') {
      const ref = `@${item.id}`
      setRefs((current) => (current.includes(ref) ? current : [...current, ref]))
      return
    }
    if (item.kind === 'session') {
      // A conversation reference is a navigation, not text: switch this card to
      // that Session the same way the header switcher does.
      if (typeof openSession === 'function') openSession(item.id)
      return
    }
    if (item.kind === 'skill') {
      // A Skill is invoked by name in the prompt; leave the caret after it.
      setDraft(`${cut}/${item.id} `)
      return
    }
    // `/goal`, `/plan` and `/feedback` open DSH's own dialogs: fill the
    // Conversation's composer so its palette takes over.
    if (IDE_FLOAT_CHAT_COMMANDS.has(item.id) && typeof composeText === 'function') {
      Promise.resolve(composeText(`/${item.id}`)).catch((error) => {
        store.setNotice(`${tr('floatCommandFailed')}: ${error?.message ?? error}`)
      })
      return
    }
    const command = binding?.session?.command
    if (typeof command !== 'function') return
    // A dialog-driven command (`/goal`, `/plan`) stays pending until the user
    // closes its UI, so this must not wait on the promise: run it, land on the
    // Conversation where its half lives, and only report an outright rejection.
    Promise.resolve(command(`/${item.id}`)).then((result) => {
      if (result?.ok === false || result?.value?.matched === false) {
        store.setNotice(`${tr('floatCommandFailed')}: ${item.id}`)
      }
    }).catch((error) => {
      store.setNotice(`${tr('floatCommandFailed')}: ${error?.message ?? error}`)
    })
  }

  // Opening the switcher lands on the current workspace's group: the list can
  // be long, and the conversations a person wants are the ones next to them.
  useEffect(() => {
    if (menu !== 'sessions') return
    const menuEl = menuRef.current
    if (menuEl === null) return
    const marker = menuEl.querySelector('.iw-float-group-current')
    if (marker === null) return
    // `offsetTop` is measured against the card (position: fixed), not the
    // scroll box, so the delta is taken between the two rects instead.
    const delta = marker.getBoundingClientRect().top - menuEl.getBoundingClientRect().top
    const head = menuEl.querySelector('.iw-float-menu-new')
    const reserved = head === null ? 0 : head.getBoundingClientRect().height + 4
    menuEl.scrollTop = Math.max(0, menuEl.scrollTop + delta - reserved)
  }, [menu])

  // Esc leaves the picture viewer before anything else.
  useEffect(() => {
    if (viewing === null || typeof globalThis.addEventListener !== 'function') return undefined
    const onKey = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        setViewing(null)
      }
    }
    globalThis.addEventListener('keydown', onKey, true)
    return () => globalThis.removeEventListener('keydown', onKey, true)
  }, [viewing])

  // A click outside the card closes its little menus.
  useEffect(() => {
    if (menu === '') return undefined
    const onDown = (event) => {
      const node = event.target
      if (node instanceof Element && node.closest('.iw-float') !== null) return
      setMenu('')
    }
    document.addEventListener('pointerdown', onDown, true)
    return () => document.removeEventListener('pointerdown', onDown, true)
  }, [menu])

  const running = binding !== null && binding.session.getSnapshot()?.running === true
  // The timer counts this turn, so it starts at the prompt — not at the moment
  // the card happened to notice the Session became busy.
  const turnStart = (() => {
    const raw = rawEntries.current
    for (let index = raw.length - 1; index >= 0; index -= 1) {
      const event = raw[index]?.event
      if (event?.type === 'user/message' && event.data?.source?.kind === 'user') return Number(event.time ?? 0)
    }
    return 0
  })()

  // Maximising the window moves both card and ball: nothing else re-renders
  // this component on resize, so the coordinates would stay at the old size.
  const [, setViewportTick] = useState(0)
  useEffect(() => {
    const onResize = () => setViewportTick((tick) => tick + 1)
    globalThis.addEventListener('resize', onResize)
    return () => globalThis.removeEventListener('resize', onResize)
  }, [])

  // The queue: `inbox.next-turn` is the Host's own list, the same projection the
  // conversation's queue strip reads, and the Session snapshot adds a message
  // this card just sent. Both are observed, so a row never appears late.
  const [sessionSnap, setSessionSnap] = useState(null)
  const [inbox, setInbox] = useState(null)
  const [queueOpen, setQueueOpen] = useState(false)
  const [queueEdit, setQueueEdit] = useState(null)
  const [queueBusy, setQueueBusy] = useState('')
  useEffect(() => {
    if (binding === null || binding.session === undefined || binding.session === null) {
      setSessionSnap(null)
      return undefined
    }
    const read = () => setSessionSnap(binding.session.getSnapshot())
    read()
    return typeof binding.session.subscribe === 'function' ? binding.session.subscribe(read) : undefined
  }, [binding])
  useEffect(() => {
    if (binding === null) {
      setInbox(null)
      return undefined
    }
    const projections = binding.session?.projections
    if (projections === undefined || projections === null) return undefined
    const read = () => setInbox(typeof projections.get === 'function' ? (projections.get('inbox') ?? null) : null)
    read()
    const face = typeof projections.faceOf === 'function' ? projections.faceOf('inbox') : undefined
    const off = typeof face?.subscribe === 'function' ? face.subscribe(read) : projections.subscribeAny?.(read)
    return () => {
      if (typeof off === 'function') off()
    }
  }, [binding])

  // Queued rows are needed before the guard: the thumbnail effect below loads
  // their images, and hooks may not sit under the early return.
  const queueRows = ideFloatQueueRows(inbox, sessionSnap?.pendingSubmissions)
  const queueImageKey = queueRows
    .flatMap((row) => (row.attachments ?? []).filter((item) => item.kind === 'image' && item.preview === undefined).map((item) => item.id))
    .join(',')

  // A queued picture has no URL of its own: resolve it through the Session the
  // same way message attachments are resolved, into the shared picture map.
  useEffect(() => {
    if (binding === null || binding.session === undefined || binding.session === null) return undefined
    if (queueImageKey === '') return undefined
    const wanted = []
    for (const row of queueRows) {
      for (const item of row.attachments ?? []) {
        if (item.kind !== 'image' || item.ref === undefined || item.id === '') continue
        if (picturesRef.current[item.id] !== undefined) continue
        if (pictureRequestsRef.current.has(item.id)) continue
        if (wanted.some((ref) => ref.attachmentId === item.id)) continue
        pictureRequestsRef.current.add(item.id)
        wanted.push(item.ref)
      }
    }
    if (wanted.length === 0) return undefined
    let alive = true
    for (const ref of wanted) {
      binding.session.readAttachment(ref).then((result) => {
        pictureRequestsRef.current.delete(ref.attachmentId)
        if (alive !== true || result?.ok !== true) return
        const data = result.value?.data
        if (data === undefined) return
        const mediaType = result.value?.attachment?.mediaType ?? ref.mediaType
        const bytes = new Uint8Array(data)
        let url = ''
        if (typeof URL?.createObjectURL === 'function') {
          url = URL.createObjectURL(new Blob([bytes], { type: mediaType }))
        } else {
          let binary = ''
          for (const byte of bytes) binary += String.fromCharCode(byte)
          url = `data:${mediaType};base64,${btoa(binary)}`
        }
        setPictures((current) => (current[ref.attachmentId] !== undefined ? current : { ...current, [ref.attachmentId]: url }))
      }).catch(() => { pictureRequestsRef.current.delete(ref.attachmentId) })
    }
    return () => {
      alive = false
      for (const ref of wanted) pictureRequestsRef.current.delete(ref.attachmentId)
    }
  }, [binding, queueImageKey])

  if (!open) return null

  // The header names the conversation, not the folder: that is what the menu
  // switches. The workspace stays available in the tooltip and the empty state.
  //
  // 卡片钉住的会话可能已经不在当前列表里了（切到别的工作区后，列表只列当前
  // 工作区的会话）：这时工作区账本仍然知道它属于谁，标题的颜色与兜底名称都
  // 跟着那条路径走，而不是面板现在打开的工作区。
  const cardWorkspace = ideFloatSessionWorkspace(workspaceSnapshot?.items, sessionId)
  const cardRoot = cardWorkspace !== '' ? cardWorkspace : (state.rootPath ?? '')
  const currentRow = sessionRows.find((row) => row.sessionId === sessionId)
  const sessionGroups = ideFloatSessionGroups(sessionRows, state.rootPath ?? '', workspaceSnapshot?.items)
  const workspace = ideBasename(cardRoot) || tr('floatNoWorkspace')
  const sessionTitle = (currentRow?.title ?? '') !== ''
    ? currentRow.title
    : (workspace === '' || workspace === tr('floatNoWorkspace') ? tr('floatNoSession') : workspace)

  const viewportWidth = typeof window === 'undefined' ? 0 : window.innerWidth
  const viewportHeight = typeof window === 'undefined' ? 0 : window.innerHeight
  const size = ideFloatSize(state, viewportWidth, viewportHeight)
  const point = ideFloatPoint(state, viewportWidth, viewportHeight, size.width, collapsed ? 52 : size.height)

  // The transcript holds the conversation; the Tool log is live status pinned to
  // the card's footer, so it never scrolls away with the history.
  const visibleEntries = ideFloatVisibleRows(entries, running, state.floatEvents === true, historyMode)

  // The live line reads the RAW entries: `entries` is already folded into rows,
  // and the streamed deltas live only in the window (they are not rows).
  // Running with no stream and no Tool in flight means the request is being
  // analysed — the same phase the conversation labels 「正在分析请求」. Without it
  // the card sat silent for tens of seconds before the first token.
  const liveStream = running === true ? ideFloatLiveStream(rawEntries.current) : null
  // Streamed text goes into the body like the conversation; the pinned line is
  // only for Tool work and the analysis phase.
  const streamRow = ideFloatStreamRow(liveStream)
  const activity = running === true ? ideFloatLiveActivity(entries, rawEntries.current) : null
  const live = running !== true || streamRow !== null
    ? null
    : activity !== null && activity.kind === 'text'
      ? null
      : (activity ?? { kind: 'analyze' })
  const liveTail = ideFloatLiveTail(live)
  const queueRunning = sessionSnap?.running === true

  /**
   * One queue action: the Host answers with a result rather than a throw, and a
   * row that started sending meanwhile must say so instead of failing silently.
   */
  const applyQueue = async (id, action, failureKey) => {
    if (binding === null || id === '') return
    setQueueBusy(id)
    if (typeof binding.session.updateQueue !== 'function') return
    try {
      const result = await binding.session.updateQueue(id, action)
      if (result?.ok === false) {
        store.setNotice(`${tr(failureKey)}: ${result.error?.message ?? result.error?.code ?? 'unknown'}`)
        return
      }
      if (action.kind === 'edit') setQueueEdit(null)
    } catch (error) {
      store.setNotice(`${tr(failureKey)}: ${error?.message ?? String(error)}`)
    } finally {
      setQueueBusy('')
    }
  }

  /**
   * The queue strip, shaped like the conversation's: one row shows itself, many
   * collapse under a count header, and every row can be edited, dropped or
   * steered into the running turn. It sits above the composer, where the
   * conversation puts its own.
   */
  const renderQueue = () => {
    if (queueRows.length === 0) return null
    const single = queueRows.length === 1
    const listVisible = single || queueOpen
    const saveEdit = (row) => {
      const text = queueEdit === null ? '' : queueEdit.text.trim()
      if (text === '') return
      void applyQueue(row.id, { kind: 'edit', content: [{ type: 'text', text }] }, 'floatQueueEditFailed')
    }
    const head = single
      ? null
      : h('button', {
        key: 'head',
        type: 'button',
        className: 'iw-float-queue-head',
        'aria-expanded': listVisible,
        onClick: () => setQueueOpen(!queueOpen),
      }, [
        h('span', { key: 'i', className: 'iw-float-queue-icon' }, h(IdeQueueIcon, { size: 14 })),
        h('span', { key: 'n', className: 'iw-float-queue-count' }, `${queueRows.length} ${tr('floatQueueUnit')}`),
        h('span', { key: 'c', className: `iw-float-queue-chevron${listVisible ? ' on' : ''}` }, h(IdeChevronDownIcon, { size: 12 })),
      ])
    return h('div', { key: 'queue', className: 'iw-float-queue' }, [
      head,
      listVisible
        ? h('div', { key: 'list', className: 'iw-float-queue-list' }, queueRows.map((row) => {
          const busy = queueBusy === row.id
          if (queueEdit !== null && queueEdit.id === row.id) {
            return h('div', { key: row.id, className: 'iw-float-queue-row' }, [
              h('input', {
                key: 'e',
                className: 'iw-float-queue-input',
                value: queueEdit.text,
                autoFocus: true,
                'aria-label': tr('floatQueueEdit'),
                onChange: (event) => setQueueEdit({ id: row.id, text: event.target.value }),
                onKeyDown: (event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault()
                    saveEdit(row)
                  }
                  if (event.key === 'Escape') {
                    event.preventDefault()
                    setQueueEdit(null)
                  }
                },
              }),
              h('button', {
                key: 's',
                type: 'button',
                className: 'iw-float-queue-action',
                title: tr('floatQueueSave'),
                'aria-label': tr('floatQueueSave'),
                disabled: busy === true || queueEdit.text.trim() === '',
                onClick: () => saveEdit(row),
              }, h(IdeCheckIcon, { size: 14 })),
              h('button', {
                key: 'c',
                type: 'button',
                className: 'iw-float-queue-action',
                title: tr('floatQueueCancel'),
                'aria-label': tr('floatQueueCancel'),
                disabled: busy === true,
                onClick: () => setQueueEdit(null),
              }, h(IdeCloseIcon, { size: 12 })),
            ])
          }
          return h('div', { key: row.id, className: `iw-float-queue-row${row.sending ? ' sending' : ''}` }, [
            single
              ? h('span', { key: 'q', className: 'iw-float-queue-icon' }, h(IdeQueueIcon, { size: 14 }))
              : null,
            (row.attachments ?? []).length === 0
              ? null
              : h('span', { key: 'media', className: 'iw-float-queue-media' }, (row.attachments ?? []).map((item, index) => {
                if (item.kind === 'file') {
                  return h('span', { key: `f${index}`, className: 'iw-float-queue-file', title: item.name }, [
                    h('span', { key: 'i', className: 'iw-float-queue-file-icon' }, h(IdeFileIcon, { lang: '', size: 14 })),
                    h('span', { key: 'n', className: 'iw-float-queue-file-name' }, item.name),
                  ])
                }
                // The preview of a just-queued item is a URL already; one that
                // came back from the Host has to be read through the Session.
                const url = item.preview !== undefined && item.preview !== '' ? item.preview : (pictures[item.id] ?? '')
                return url === ''
                  ? h('span', { key: `i${index}`, className: 'iw-float-queue-thumb iw-float-queue-thumb-wait' })
                  : h('img', {
                    key: `i${index}`,
                    className: 'iw-float-queue-thumb',
                    src: url,
                    alt: item.name ?? '',
                    draggable: false,
                    onClick: () => setViewing({ url, name: item.name ?? '' }),
                  })
              })),
            row.text === ''
              ? null
              : h('span', { key: 't', className: 'iw-float-queue-text', title: row.text }, row.text),
            row.sending
              ? h('span', { key: 'st', className: 'iw-float-queue-sending' }, tr('floatQueueSending'))
              : h('div', { key: 'a', className: 'iw-float-queue-actions' }, [
                h('button', {
                  key: 'edit',
                  type: 'button',
                  className: 'iw-float-queue-action',
                  title: tr('floatQueueEdit'),
                  'aria-label': tr('floatQueueEdit'),
                  disabled: busy === true,
                  onClick: () => setQueueEdit({ id: row.id, text: row.text }),
                }, h(IdePencilIcon, { size: 14 })),
                h('button', {
                  key: 'remove',
                  type: 'button',
                  className: 'iw-float-queue-action',
                  title: tr('floatQueueRemove'),
                  'aria-label': tr('floatQueueRemove'),
                  disabled: busy === true,
                  onClick: () => { void applyQueue(row.id, { kind: 'remove' }, 'floatQueueRemoveFailed') },
                }, h(IdeTrashIcon, { size: 14 })),
                h('button', {
                  key: 'steer',
                  type: 'button',
                  className: 'iw-float-queue-action',
                  title: queueRunning ? tr('floatQueueSteer') : tr('floatQueueSteerUnavailable'),
                  'aria-label': tr('floatQueueSteer'),
                  disabled: busy === true || queueRunning !== true,
                  onClick: () => { void applyQueue(row.id, { kind: 'steer' }, 'floatQueueSteerFailed') },
                }, h(IdeArrowUpIcon, { size: 14 })),
              ]),
          ])
        }))
        : null,
    ])
  }

  // Drag the header and resize the card from its corner grip.
  //
  // Both listen on the WINDOW for the duration of the gesture: a fast drag
  // leaves the 20px header between two pointermove events, and a handler bound
  // to the header would follow no further (the card "fell off" the pointer).
  // Pointer capture keeps the same guarantee for browsers that deliver it.
  const beginGesture = (event, mode) => {
    if (event.button !== 0) return
    const card = cardRef.current
    if (card === null) return
    event.preventDefault()
    const box = card.getBoundingClientRect()
    const start = {
      mode,
      pointerId: event.pointerId,
      dx: event.clientX - box.left,
      dy: event.clientY - box.top,
      left: box.left,
      top: box.top,
      width: box.width,
      height: box.height,
      x: event.clientX,
      y: event.clientY,
    }
    try {
      event.currentTarget?.setPointerCapture?.(event.pointerId)
    } catch (error) {
      void error
    }
    dragRef.current = start
    const move = (next) => {
      const drag = dragRef.current
      if (drag === null || drag.mode !== mode) return
      if (mode === 'move') {
        store.setFloatPoint(next.clientX - drag.dx, next.clientY - drag.dy)
        return
      }
      const moved = ideFloatResizeStep(drag, mode, next.clientX, next.clientY, window.innerWidth, window.innerHeight)
      store.setFloatSize(moved.width, moved.height)
      // Left and top edges move the card as they resize it.
      if (moved.left !== drag.left || moved.top !== drag.top) store.setFloatPoint(moved.left, moved.top)
    }
    const finish = () => {
      dragRef.current = null
      globalThis.removeEventListener('pointermove', move, true)
      globalThis.removeEventListener('pointerup', finish, true)
      globalThis.removeEventListener('pointercancel', finish, true)
    }
    globalThis.addEventListener('pointermove', move, true)
    globalThis.addEventListener('pointerup', finish, true)
    globalThis.addEventListener('pointercancel', finish, true)
  }
  const onHeaderDown = (event) => {
    if (event.target instanceof Element && event.target.closest('.iw-float-icon, .iw-float-chip, .iw-float-resize, .iw-float-title-btn, .iw-float-new-btn') !== null) return
    beginGesture(event, 'move')
  }
  /** Grab one edge or the corner: the mode says which one. */
  const onGripDown = (mode) => (event) => beginGesture(event, mode)

  const submit = async () => {
    const text = draft.trim()
    const parts = ideFloatPromptParts(text, refs, images)
    if (parts.length === 0 || binding === null || sending) return
    // 发新消息 = 回到实时状态板，不再停在历史视图里。
    setHistoryMode(false)
    // Sending means the user wants to see their own message, wherever they were.
    stickRef.current = true
    setSending(true)
    setDraft('')
    const sentRefs = refs
    const sentImages = images
    setRefs([])
    setImages([])
    try {
      const result = await binding.session.prompt(parts, 'queue')
      if (result?.ok !== true) {
        const reason = result?.error?.message ?? result?.error?.code ?? 'unknown'
        store.setNotice(`${tr('floatFailed')}: ${reason}`)
        setDraft(text)
        setRefs(sentRefs)
        setImages(sentImages)
      }
    } catch (error) {
      store.setNotice(`${tr('floatFailed')}: ${error?.message ?? String(error)}`)
      setDraft(text)
      setRefs(sentRefs)
      setImages(sentImages)
    } finally {
      setSending(false)
    }
  }

  /**
   * Paste an image into the card.
   *
   * A Session takes images as base64 content parts, so the clipboard File is read
   * into a data URL and kept as a pending attachment with a preview; the chips
   * are removable before sending.
   */
  const onPaste = (event) => {
    const items = Array.from(event.clipboardData?.items ?? [])
    const pictures = items.filter((item) => item.kind === 'file' && item.type.startsWith('image/'))
    if (pictures.length === 0) return
    event.preventDefault()
    if (images.length >= 4) {
      store.setNotice(tr('floatImageLimit'))
      return
    }
    for (const item of pictures.slice(0, 4 - images.length)) {
      const file = item.getAsFile()
      if (file === null) continue
      if (file.size > 8 * 1024 * 1024) {
        store.setNotice(tr('floatImageTooLarge'))
        continue
      }
      const reader = new FileReader()
      reader.onload = () => {
        const url = typeof reader.result === 'string' ? reader.result : ''
        const comma = url.indexOf(',')
        if (comma < 0) return
        const data = url.slice(comma + 1)
        setImages((current) => (current.length >= 4
          ? current
          : [...current, {
            key: `img${Date.now()}${current.length}`,
            mediaType: file.type === '' ? 'image/png' : file.type,
            data,
            name: file.name === '' ? undefined : file.name,
            preview: url,
          }]))
      }
      reader.readAsDataURL(file)
    }
  }

  /** Switch the reasoning effort of the model already in use. */
  const chooseEffort = async (id) => {
    setMenu('')
    const current = models?.current
    if (modelDirectories === undefined || modelDirectories === null || sessionId === '' || current === undefined) return
    try {
      const directory = modelDirectories.directoryFor(sessionId)
      const result = await directory.select({
        provider: current.provider,
        model: current.model,
        ...id === '' ? { reasoningEffort: undefined } : { reasoningEffort: id },
      })
      if (result?.ok === false) {
        store.setNotice(`${tr('floatModelFailed')}: ${result.error?.message ?? result.error?.code ?? 'unknown'}`)
        return
      }
      setEffort(id === '' ? tr('floatEffortDefault') : (efforts.find((entry) => entry.id === id)?.label ?? id))
    } catch (error) {
      store.setNotice(`${tr('floatModelFailed')}: ${error?.message ?? String(error)}`)
    }
  }

  const stop = async () => {
    if (binding === null) return
    try {
      await binding.session.cancel()
    } catch (error) {
      store.setNotice(`${tr('floatStopFailed')}: ${error?.message ?? String(error)}`)
    }
  }

  /**
   * Copy one picture to the clipboard.
   *
   * The image may be a JPEG/WebP, but `ClipboardItem` is only portable for PNG,
   * so the loaded bitmap is redrawn on a canvas and exported as PNG first.
   */
  const copyPicture = async (source) => {
    try {
      const img = typeof source === 'string'
        ? await new Promise((resolve) => {
          const loader = new Image()
          loader.onload = () => resolve(loader)
          loader.onerror = () => resolve(null)
          loader.src = source
        })
        : source
      if (img === null || img === undefined) return
      const canvas = globalThis.document?.createElement('canvas')
      if (canvas === null || canvas === undefined) return
      canvas.width = img.naturalWidth
      canvas.height = img.naturalHeight
      const context = canvas.getContext('2d')
      if (context === null) return
      context.drawImage(img, 0, 0)
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'))
      if (blob === null || blob === undefined) return
      if (typeof ClipboardItem !== 'function' || navigator.clipboard?.write === undefined) {
        store.setNotice(tr('floatCopyImageUnsupported'))
        return
      }
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })])
      store.setNotice(tr('floatImageCopied'))
    } catch (error) {
      store.setNotice(`${tr('floatCopyImageFailed')}: ${error?.message ?? String(error)}`)
    }
  }

  /** Add `@path` for the file on screen as a reference chip. */
  const referenceOpenFile = () => {
    const path = state.activePath ?? ''
    setMenu('')
    if (path === '') {
      store.setNotice(tr('floatNeedsFile'))
      return
    }
    const mention = ideReferenceMention(ideRelativeTo(state.rootPath ?? '', path), false)
    if (mention === '') return
    setRefs((current) => (current.includes(mention) ? current : [...current, mention]))
  }

  /** `/permission <preset>` is the documented switch; a refusal says so. */
  const choosePermission = async (preset) => {
    setMenu('')
    if (binding === null) return
    try {
      const result = await binding.session.command(`/permission ${preset}`)
      if (result?.ok !== true || result?.value?.matched !== true) store.setNotice(tr('floatPermissionFailed'))
      else setPreset(preset)
    } catch (error) {
      store.setNotice(`${tr('floatPermissionFailed')}: ${error?.message ?? String(error)}`)
    }
  }

  const chooseModel = async (option) => {
    setMenu('')
    if (modelDirectories === undefined || modelDirectories === null || sessionId === '') return
    try {
      const directory = modelDirectories.directoryFor(sessionId)
      const result = await directory.select({ provider: option.provider, model: option.model, ...option.effort === undefined ? {} : { reasoningEffort: option.effort } })
      if (result?.ok === false) store.setNotice(`${tr('floatModelFailed')}: ${result.error?.message ?? result.error?.code ?? 'unknown'}`)
      else setPicked({
        ...option,
        baseline: models?.current === undefined || models.current === null
          ? ''
          : `${models.current.provider ?? ''}:${models.current.model ?? ''}`,
      })
    } catch (error) {
      store.setNotice(`${tr('floatModelFailed')}: ${error?.message ?? String(error)}`)
    }
  }

  const modelLabel = picked !== null
    ? picked.label
    : models?.current?.model
      ? (models.current.name ?? models.current.model)
      : tr('floatModel')
  const efforts = ideFloatModelEfforts(models)
  const effortLabel = effort !== null
    ? effort
    : efforts.find((entry) => entry.id === String(models?.current?.reasoningEffort ?? ''))?.label ?? tr('floatEffortDefault')
  const options = ideFloatModelOptions(models)
  // The workspace palette drives the card: same attribute, same tokens, same
  // type scale as the panel behind it.
  // The card reads like DSH's own chat: the host's 14px body size and the
  // host font. The workspace's tree size and palette only apply while the card
  // sits inside the workspace.
  const detached = state.floatDetached === true
  const font = `${IDE_FLOAT_FONT_SIZE}px`

  // The stylesheet stays a sibling of the card: a `<style>` inside it would put
  // its text into the card's own text content.
  const styled = (node) => h(React.Fragment, null, [h(IdeStyles, { key: 'style' }), node])

  const shell = (children, extra, box) => styled(h('div', {
    key: 'card',
    ref: cardRef,
    className: extra === undefined ? 'iw-float' : `iw-float ${extra}`,
    // 选中的工作区主题对悬浮卡同样生效；detached 只表示卡片挂在面板外，不是换回 DSH 调色板的理由。
    'data-dsh-theme': state.theme === '' ? undefined : state.theme,
    style: {
      // A box without coordinates is pinned to the bottom-right corner.
      left: box === undefined ? `${point.left}px` : 'auto',
      top: box === undefined ? `${point.top}px` : 'auto',
      right: box === undefined ? 'auto' : `${IDE_FLOAT_BALL_INSET}px`,
      bottom: box === undefined ? 'auto' : `${IDE_FLOAT_BALL_INSET}px`,
      width: `${box?.width ?? size.width}px`,
      height: `${box?.height ?? size.height}px`,
      fontSize: font,
      // 表头标题按「卡片里这个会话的工作区」取色（会话菜单里那一行同色）；
      // 面板切到别的工作区时，一个没换会话的卡片不该跟着变色。
      '--iw-float-hue': String(ideFloatTitleHue(sessionGroups, currentRow, cardRoot, cardWorkspace)),
    },
  }, children))

  if (collapsed) {
    // The ball is anchored to the window's bottom-right corner by CSS, so a
    // window resize can never leave it stranded mid-screen.
    // 收起来时审批不会自己跳出来，球上点一个告警点，别让人错过要批的东西。
    const waiting = ideFloatPendingApprovals(entries)
    const ball = h('button', {
      key: 'b',
      type: 'button',
      className: `iw-float-ball-btn${dockHover ? ' open' : ''}`,
      onClick: () => {
        // 悬停只负责展开弧线；点球始终是打开对话卡片，不把「关闭弧线」
        // 做成第二个含义，否则悬停后点不到对话。
        if (dockHover) setDockHover(false)
        store.setFloatFace('chat')
        store.setFloatCollapsed(false)
      },
      ...ideShortcutTipAttributes(waiting > 0 ? tr('floatApprovalBallHint') : tr('floatExpand'), 'float-toggle', state, tr),
      'aria-label': waiting > 0 ? tr('floatApprovalBallHint') : tr('floatExpand'),
      'aria-haspopup': 'menu',
      'aria-expanded': dockHover,
    }, [
      // 收起后的球是这个插件的「对话」入口，不是通用 AI 标识。
      tr('floatBallLabel'),
      waiting > 0 ? h('span', { key: 'dot', className: 'iw-float-ball-dot' }) : null,
    ])
    // 悬停时四颗彩色圆点从球心沿左上弧线弹开。上方那颗接 Git 窗口；
    // 其余三颗是空位，等有第二个底部窗口再用。圆点始终挂载，靠 open 类
    // 和错开的 spring transition 做「弹出 / 收回」，不会突然闪现。
    const gitOpen = state.gitWindowOpen === true
    // The tile is a switch, not a one-way open: an open Git window closes.
    const toggleGit = () => {
      setDockHover(false)
      if (gitOpen) {
        store.setGitWindowOpen(false)
        return
      }
      store.setGitWindowOpen(true)
      // 脱离开启后它是全局底栏：直接在这一页展示，不用先跳到代码工作区。
      if (state.gitWindowDetached !== true) openPanel?.()
    }
    const emptyTile = (key, className, x, y, index) => h('span', {
      key,
      className: `iw-float-dock-tile ${className} empty`,
      style: {
        '--iw-dock-x': `${x}px`,
        '--iw-dock-y': `${y}px`,
        '--iw-dock-i': String(index),
      },
      title: tr('bottomWindowsEmpty'),
      'aria-hidden': 'true',
    }, '+')
    const dock = h('div', {
      key: 'dock',
      className: `iw-float-radial${dockHover ? ' open' : ''}`,
      role: 'group',
      'aria-label': tr('bottomWindows'),
      'aria-hidden': dockHover ? undefined : 'true',
    }, [
      h('span', { key: 'catch', className: 'iw-float-dock-catch', 'aria-hidden': 'true' }),
      h('button', {
        key: 'git',
        type: 'button',
        tabIndex: dockHover ? 0 : -1,
        className: `iw-float-dock-tile git${gitOpen ? ' active' : ''}`,
        style: {
          '--iw-dock-x': '0px',
          '--iw-dock-y': '-45px',
          '--iw-dock-i': '0',
        },
        onClick: toggleGit,
        ...ideShortcutTipAttributes(gitOpen ? tr('gitWindowClose') : tr('gitWindowOpenAction'), 'git-window', state, tr),
        'aria-label': gitOpen ? tr('gitWindowClose') : tr('gitWindowOpenAction'),
      }, [
        h(IdeBranchIcon, { key: 'ic', size: 15 }),
        gitOpen ? h('span', { key: 'on', className: 'iw-float-dock-on', 'aria-hidden': 'true' }) : null,
        gitBindingLabel === '' ? null : h('span', { key: 'key', className: 'iw-float-dock-key', 'aria-hidden': 'true' }, gitBindingLabel),
      ]),
      h('button', {
        key: 'terminal',
        type: 'button',
        tabIndex: dockHover && canOpenTerminal ? 0 : -1,
        disabled: !canOpenTerminal,
        className: `iw-float-dock-tile terminal${canOpenTerminal ? '' : ' disabled'}`,
        style: {
          '--iw-dock-x': '-32px',
          '--iw-dock-y': '-32px',
          '--iw-dock-i': '1',
        },
        onClick: () => {
          if (!canOpenTerminal) return
          setDockHover(false)
          store.setFloatClosed(false)
          store.setFloatFace('terminal')
          store.setFloatOpen(true)
          store.setFloatCollapsed(false)
        },
        ...ideShortcutTipAttributes(canOpenTerminal ? tr('floatTerminal') : tr('floatTerminalNeedsFull'), 'float-terminal', state, tr),
        'aria-label': canOpenTerminal ? tr('floatTerminal') : tr('floatTerminalNeedsFull'),
      }, [
        h(IdeTerminalIcon, { key: 'ic', size: 15 }),
        terminalBindingLabel === '' ? null : h('span', { key: 'key', className: 'iw-float-dock-key', 'aria-hidden': 'true' }, terminalBindingLabel),
      ]),
      emptyTile('left', 'left', -45, 0, 2),
      emptyTile('lower-left', 'lower-left', -32, 30, 3),
    ])
    return shell([h('div', {
      key: 'dockwrap',
      className: 'iw-float-dockwrap',
      onMouseEnter: () => setDockHover(true),
      onMouseLeave: () => setDockHover(false),
    }, [dock, ball])], 'iw-float-collapsed', { width: IDE_FLOAT_BALL, height: IDE_FLOAT_BALL })
  }

  return shell([
    h('div', {
      key: 'head',
      className: 'iw-float-head',
      onPointerDown: onHeaderDown,
    }, [
      h('span', { key: 'dot', className: 'iw-float-dot', 'aria-hidden': 'true' }),
      h('button', {
        key: 'name',
        type: 'button',
        ref: titleBtnRef,
        className: 'iw-float-title iw-float-title-btn',
        // 悬停给完整标题 + 工作区路径：标题本身最多 20 个字。
        title: `${sessionTitle} · ${cardRoot}`,
        onClick: () => {
          if (menu === 'sessions') {
            setMenu('')
            return
          }
          // Every open starts on the card's own workspace again: the menu is
          // two levels, and the previous expansion is not a preference.
          setSessionOpen(undefined)
          setMenu('sessions')
        },
      }, [
        h('span', { key: 'text', className: 'iw-float-title iw-float-title-text' }, ideFloatTitleText(sessionTitle)),
        h('span', { key: 'caret', className: 'iw-float-title-caret' }, '▾'),
      ]),
      // 右侧按钮组绝对定位，标题才能在表头里真正居中。
      h('div', { key: 'right', className: 'iw-float-head-right' }, [
        webTerminals === undefined || webTerminals === null
          ? null
          : h('button', {
            key: 'terminal',
            type: 'button',
            className: `iw-float-icon${face === 'terminal' ? ' on' : ''}`,
            // 已经在终端面时仍可返回对话；从对话切到终端才受权限限制。
            disabled: !canOpenTerminal && face !== 'terminal',
            ...ideShortcutTipAttributes(terminalToggleLabel, 'float-terminal', state, tr),
            'aria-label': terminalToggleLabel,
            'aria-pressed': face === 'terminal' ? 'true' : 'false',
            onClick: () => {
              setMenu('')
              setFace(face === 'terminal' ? 'chat' : 'terminal')
            },
          }, h(IdeTerminalIcon, { size: 15 })),
        h('button', {
          key: 'new',
          type: 'button',
          className: 'iw-float-new-btn',
          title: tr('floatNewSession'),
          'aria-label': tr('floatNewSession'),
          onClick: () => {
            setMenu('')
            pinnedAdoptRef.current = true
            if (typeof startSession === 'function') startSession(sessionId)
          },
        }, '+'),
        h('div', { key: 'actions', className: 'iw-float-actions' }, [
          h('button', {
            key: 'shrink',
            type: 'button',
            className: 'iw-float-icon',
            ...ideShortcutTipAttributes(tr('floatCollapse'), 'float-toggle', state, tr),
            'aria-label': tr('floatCollapse'),
            onClick: () => store.setFloatCollapsed(true),
          }, '–'),
          h('button', {
            key: 'close',
            type: 'button',
            className: 'iw-float-icon',
            title: tr('floatClose'),
            'aria-label': tr('floatClose'),
            onClick: () => store.setFloatClosed(true),
          }, '×'),
        ]),
      ]),
    ]),
    renderSessionsMenu(),
    renderEffortMenu(),
    renderModelMenu(),
    renderPermissionMenu(),
    h('div', {
      key: 'body',
      className: face === 'terminal' ? 'iw-float-body iw-float-body-term' : 'iw-float-body',
      ref: attachBody,
      onScroll: (event) => {
        const element = event.currentTarget
        stickRef.current = element.scrollTop + element.clientHeight >= element.scrollHeight - 40
        // 加载更早一页不在这里触发：到顶后继续上滑由上面的回弹累积器负责，
        // 否则一碰到顶就立刻翻页，用户根本看不到「拉扯」的那一下。
      },
    }, face === 'terminal'
      ? h(IdeFloatTerminal, { key: 'terminal', webTerminals, sessionId, tr, theme, locale })
      : [
      startHint !== '' && pull === 0
        ? h('div', { key: 'start', className: 'iw-float-older' }, startHint)
        : olderBusy
        ? h('div', { key: 'older', className: 'iw-float-older' }, tr('floatLoadingOlder'))
        : pull > 0
          ? h('div', {
            key: 'older',
            className: `iw-float-puller${pull >= IDE_FLOAT_PULL_TRIGGER * 0.75 ? ' armed' : ''}`,
            // 正文是 flex 列：只写 height 会被 flex-shrink 压回 padding 高度，
            // 必须连 `flex` 一起钉住，回弹才拉得出来。
            style: { height: `${pull}px`, flex: `0 0 ${pull}px`, minHeight: `${pull}px` },
          }, pull >= IDE_FLOAT_PULL_TRIGGER * 0.75 ? tr('floatPullArmed') : tr('floatPullOlder'))
          : olderAvailable
            // 常驻一行提示：让人知道这个方向还有内容（点一下也能加载，手势失灵时的兜底）。
            ? h('button', {
              key: 'older',
              type: 'button',
              className: 'iw-float-older iw-float-older-hint',
              title: tr('floatLoadOlderHint'),
              onClick: () => { void loadOlderRows({ reveal: true }) },
            }, tr('floatLoadOlder'))
            : null,
      visibleEntries.length === 0 && running !== true
      ? h('div', { key: 'empty', className: 'iw-float-empty' }, sessionId === '' ? tr('floatNoSession') : tr('floatEmpty'))
      : visibleEntries.map((row) => {
        // One malformed event must not take the whole card down: a throw inside
        // this map unmounts the overlay, and the user just sees the card vanish.
        try {
          return ideFloatRow(row, tr, { setViewing, store, pictures, openInWorkspace, openFile: openFromLink, goToChat: () => goToChat(sessionId), running, detail: state.floatEvents === true })
        } catch (error) {
          ideLogRecord('warn', 'float', 'row render failed', { key: row.key, error: String(error) })
          return h('div', { key: row.key, className: 'iw-float-row iw-float-assistant' }, String(row.text ?? ''))
        }
      }),
    ]),
    // The in-flight message renders in the transcript, exactly like the one the
    // conversation is printing — no separate 「正在输出」 step.
    streamRow === null
      ? null
      : h('div', { key: 'stream', className: 'iw-float-row iw-float-assistant iw-float-streaming' }, [h(IdeFloatMarkdown, { key: 'md', text: streamRow.text, tr, store, openFile: openInWorkspace })]),
    live === null
      ? null
      : h('div', { key: 'live', className: 'iw-float-step live iw-float-live' }, [
        h('span', { key: 'i', className: 'iw-float-step-icon' }, live.kind === 'tool' ? h(IdeTerminalIcon, { size: 15 }) : (live.kind === 'reasoning' ? h(IdeThinkIcon, { size: 15 }) : h(IdeSparkleIcon, { size: 15 }))),
        live.kind === 'tool'
          ? h('span', { key: 't', className: 'iw-float-step-text', title: ideFloatLiveText(live.step, tr) }, ideFloatLiveText(live.step, tr))
          : live.kind === 'analyze'
            ? h('span', { key: 't', className: 'iw-float-step-text' }, tr('floatLiveAnalyze'))
            : h('span', { key: 't', className: 'iw-float-step-text', title: liveTail }, `${live.kind === 'reasoning' ? tr('floatLiveThinking') : tr('floatLiveWriting')} · ${liveTail}`),
      ]),
    running ? h(IdeFloatRunningClock, { key: 'think', turnStart, tr }) : null,
    viewing === null ? null : h('div', { key: 'viewer', className: 'iw-float-viewer' }, [
      h('img', {
        key: 'img',
        className: 'iw-float-viewer-img',
        src: viewing.url,
        alt: viewing.name,
        draggable: false,
        onContextMenu: (event) => event.preventDefault(),
      }),
      h('div', { key: 'bar', className: 'iw-float-viewer-bar' }, [
        h('span', { key: 'name', className: 'iw-float-viewer-name' }, viewing.name),
        h('button', {
          key: 'copy',
          type: 'button',
          className: 'iw-btn',
          onClick: () => { void copyPicture(viewing.url) },
        }, tr('floatCopyImage')),
        h('button', {
          key: 'close',
          type: 'button',
          className: 'iw-btn',
          onClick: () => setViewing(null),
        }, tr('floatCloseViewer')),
      ]),
    ]),
    face === 'terminal' ? null : renderQueue(),
    face === 'terminal'
      ? null
      : h('div', { key: 'input', className: 'iw-float-input', ref: inputRef }, [
      refs.length === 0 && images.length === 0 ? null : h('div', { key: 'chips', className: 'iw-float-chips' }, [
        ...refs.map((ref, index) => h('span', { key: `ref:${ref}`, className: 'iw-float-chip-ref' }, [
          h('span', { key: 't', className: 'iw-float-chip-ref-text' }, ref.replace(/^@/, '')),
          h('button', {
            key: 'x',
            type: 'button',
            className: 'iw-float-chip-x',
            'aria-label': tr('floatRemove'),
            onClick: () => setRefs((current) => current.filter((_, position) => position !== index)),
          }, '×'),
        ])),
        ...images.map((image) => h('span', { key: image.key, className: 'iw-float-chip-image', title: image.name ?? '' }, [
          // Same as an attachment in the conversation: a click shows it full size.
          h('img', {
            key: 'i',
            src: image.preview,
            alt: '',
            onClick: () => setViewing({ url: image.preview, name: image.name ?? '' }),
          }),
          h('button', {
            key: 'x',
            type: 'button',
            className: 'iw-float-chip-x',
            'aria-label': tr('floatRemove'),
            onClick: () => setImages((current) => current.filter((entry) => entry.key !== image.key)),
          }, '×'),
        ])),
      ]),
      menu === 'attach'
        ? h('div', {
          key: 'attachmenu',
          className: 'iw-float-suggest',
          role: 'listbox',
          style: suggestPos === null ? undefined : { position: 'fixed', left: `${suggestPos.left}px`, width: `${suggestPos.width}px`, bottom: `${suggestPos.bottom}px`, maxHeight: `${suggestPos.maxHeight}px` },
        },
          [
            // The card's own extra: the file currently open in the workspace.
            h('button', {
              key: 'plus-current',
              type: 'button',
              role: 'option',
              className: 'iw-float-suggest-item',
              onMouseDown: (event) => { event.preventDefault(); referenceOpenFile() },
            }, [
              h('span', { key: 'i', className: 'iw-float-suggest-icon' }, h(IdeMenuGlyph, { kind: 'file', size: 14 })),
              h('span', { key: 'n', className: 'iw-float-suggest-name' }, tr('floatAttachReference')),
            ]),
          ].concat(plusItems.map((item, index) => {
            const previous = index === 0 ? '' : (plusItems[index - 1]?.section ?? '')
            const titleKey = item.section !== previous ? ideFloatSectionKey(item.section) : ''
            return h(React.Fragment, { key: `plus:${item.kind}:${item.id}` }, [
              titleKey === ''
                ? null
                : h('div', { key: 'section', className: 'iw-float-suggest-section', role: 'presentation' }, tr(titleKey)),
              h('button', {
                key: 'row',
                type: 'button',
                role: 'option',
                className: 'iw-float-suggest-item',
                onMouseDown: (event) => { event.preventDefault(); setMenu(''); pickSuggest(item) },
              }, [
                h('span', { key: 'i', className: 'iw-float-suggest-icon' }, h(IdeMenuGlyph, { kind: item.icon ?? 'file', size: 14 })),
                h('span', { key: 'n', className: 'iw-float-suggest-name' }, item.label),
                item.alias === '' ? null : h('span', { key: 'a', className: 'iw-float-suggest-alias' }, item.alias),
                h('span', { key: 'desc', className: 'iw-float-suggest-desc' }, item.description),
              ]),
            ])
          })))
        : null,
      suggest === null || suggest.items.length === 0
        ? null
        : h('div', {
          key: 'suggest',
          className: 'iw-float-suggest',
          role: 'listbox',
          ref: suggestListRef,
          style: suggestPos === null ? undefined : { position: 'fixed', left: `${suggestPos.left}px`, width: `${suggestPos.width}px`, bottom: `${suggestPos.bottom}px`, maxHeight: `${suggestPos.maxHeight}px` },
        },
          suggest.items.map((item, index) => {
            const previous = index === 0 ? '' : (suggest.items[index - 1]?.section ?? '')
            const titleKey = item.section !== previous ? ideFloatSectionKey(item.section) : ''
            return h(React.Fragment, { key: `${item.kind}:${item.id}` }, [
              titleKey === ''
                ? null
                : h('div', { key: 'section', className: 'iw-float-suggest-section', role: 'presentation' }, tr(titleKey)),
              h('button', {
                key: 'row',
                type: 'button',
                role: 'option',
                'aria-selected': index === suggest.index,
                className: `iw-float-suggest-item${index === suggest.index ? ' on' : ''}`,
                ref: index === suggest.index ? suggestRowRef : null,
                onMouseDown: (event) => { event.preventDefault(); pickSuggest(item) },
              }, [
                h('span', { key: 'i', className: 'iw-float-suggest-icon' }, h(IdeMenuGlyph, { kind: item.icon ?? 'file', size: 14 })),
                h('span', { key: 'n', className: 'iw-float-suggest-name' }, item.label),
                item.alias === '' ? null : h('span', { key: 'a', className: 'iw-float-suggest-alias' }, item.alias),
                h('span', { key: 'desc', className: 'iw-float-suggest-desc' }, item.description),
                // Directories advertise the Tab key that drills in, like DSH's keycap.
                item.kind !== 'dir'
                  ? null
                  : h('span', { key: 'd', className: 'iw-float-suggest-trailing' }, h('kbd', { key: 'k', className: 'iw-float-suggest-key' }, 'Tab')),
              ]),
            ])
          })),
      h('textarea', {
        key: 't',
        className: 'iw-float-textarea',
        rows: 2,
        value: draft,
        placeholder: binding === null ? tr('floatNoSession') : tr('floatPlaceholder'),
        disabled: binding === null,
        onChange: (event) => setDraft(event.target.value),
        onPaste,
        onCompositionStart: () => { composingRef.current = true },
        onCompositionEnd: () => {
          composingRef.current = false
          composedAtRef.current = Date.now()
        },
        onKeyDown: (event) => {
          if (suggest !== null && suggest.items.length > 0) {
            const count = suggest.items.length
            if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
              event.preventDefault()
              const step = event.key === 'ArrowDown' ? 1 : -1
              setSuggest({ ...suggest, index: (suggest.index + step + count) % count })
              return
            }
            if (event.key === 'Escape') {
              event.preventDefault()
              setSuggest(null)
              return
            }
            if ((event.key === 'Enter' && event.shiftKey !== true) || event.key === 'Tab') {
              // Mid-composition the IME owns the key; the menu must not eat it.
              if (composingRef.current === true || event.nativeEvent?.isComposing === true || event.keyCode === 229) return
              event.preventDefault()
              pickSuggest(suggest.items[suggest.index])
              return
            }
          }
          if (event.key !== 'Enter' || event.shiftKey === true) return
          // Mid-composition (or the keydown that ends one) belongs to the IME.
          if (composingRef.current === true) return
          if (event.nativeEvent?.isComposing === true || event.keyCode === 229) return
          if (Date.now() - composedAtRef.current < IDE_FLOAT_IME_SETTLE_MS) return
          event.preventDefault()
          void submit()
        },
      }),
      h('div', { key: 'foot', className: 'iw-float-foot' }, [
        h('button', {
          key: 'plus',
          type: 'button',
          className: 'iw-float-plus',
          title: tr('floatAttach'),
          'aria-label': tr('floatAttach'),
          onClick: () => setMenu(menu === 'attach' ? '' : 'attach'),
        }, h(IdePlusIcon, { size: 14 })),
        h('button', {
          key: 'perm',
          type: 'button',
          ref: permChipRef,
          className: 'iw-float-perm',
          title: `${tr('floatPermission')}: ${ideFloatPermissionLabel(permission, tr)}`,
          onClick: () => setMenu(menu === 'perm' ? '' : 'perm'),
        }, [
          h(IdeLockIcon, { key: 'i', size: 13 }),
          h('span', { key: 't', className: 'iw-float-perm-text' }, ideFloatPermissionLabel(permission, tr)),
          h(IdeChevronDownIcon, { key: 'c', size: 12 }),
        ]),
        presetId === '' ? null : h('span', {
          key: 'mode',
          className: 'iw-float-mode',
          title: `${tr('floatMode')}: ${ideFloatPresetName(presets, presetId, modeLabel)}`,
        }, ideFloatPresetName(presets, presetId, modeLabel)),
        h('span', { key: 'gap', className: 'iw-float-gap' }),
        efforts.length === 0 ? null : h('button', {
          key: 'effort',
          type: 'button',
          ref: effortChipRef,
          className: 'iw-float-foot-chip',
          title: `${tr('floatEffort')}: ${effortLabel}`,
          onClick: () => setMenu(menu === 'effort' ? '' : 'effort'),
        }, effortLabel),
        h('button', {
          key: 'model',
          type: 'button',
          ref: modelChipRef,
          className: 'iw-float-foot-chip iw-float-foot-model',
          title: tr('floatModelHint'),
          onClick: () => setMenu(menu === 'model' ? '' : 'model'),
        }, [
          h('span', { key: 't', className: 'iw-float-foot-chip-text' }, modelLabel),
          h(IdeChevronDownIcon, { key: 'c', size: 12 }),
        ]),
        running
          ? h('button', {
            key: 'stop',
            type: 'button',
            className: 'iw-float-send iw-float-stop',
            title: tr('floatStop'),
            'aria-label': tr('floatStop'),
            onClick: () => { void stop() },
          }, h(IdeStopMarkIcon, { size: 16 }))
          : h('button', {
            key: 'send',
            type: 'button',
            className: 'iw-float-send',
            title: tr('floatSend'),
            'aria-label': tr('floatSend'),
            // A prompt may be images (or references) only.
            disabled: binding === null || sending || (draft.trim() === '' && refs.length === 0 && images.length === 0),
            onClick: () => { void submit() },
          }, h(IdeArrowUpIcon, { size: 16 })),
      ]),
    ]),
    h('div', { key: 'grip-n', className: 'iw-float-grip iw-float-grip-n', onPointerDown: onGripDown('n') }),
    h('div', { key: 'grip-s', className: 'iw-float-grip iw-float-grip-s', onPointerDown: onGripDown('s') }),
    h('div', { key: 'grip-w', className: 'iw-float-grip iw-float-grip-w', onPointerDown: onGripDown('w') }),
    h('div', { key: 'grip-e', className: 'iw-float-grip iw-float-grip-e', onPointerDown: onGripDown('e') }),
    h('div', {
      key: 'resize',
      className: 'iw-float-resize',
      title: tr('floatResize'),
      onPointerDown: onGripDown('se'),
    }),
  ])
}
