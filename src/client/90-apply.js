/**
 * Client activation.
 *
 * The plugin occupies four seats and drives one mode:
 *
 *  - `main` (keyed `dsh-ide-window:code`) — the code workspace itself.
 *  - `conversation.header.leading` — the entry left of the Session title, so the
 *    workspace is reachable from the top of the window rather than the sidebar.
 *  - (was) `sidebar.panellist` — removed: the workspace no longer seats in the
 *    left column.
 *    sidebar owns the button, its label and its selected state.
 *  - `sidebar.footer.action` — one always-visible control beside Settings, since
 *    nav rows can be folded into the sidebar's More menu.
 *  - `shell.overlay` — a headless tracker that remembers the Session on screen
 *    while the Conversation still holds the main column.
 *  - a right-Sidebar page type + body — the conversation, floated over the panel.
 *
 * Entering the mode selects the panel; the panel's own mount effect hides the
 * navigation column and opens the floating conversation, and its unmount effect
 * puts both back. Because the Conversation then holds no editable composer of
 * its own, the floating occurrence is the only one — which is what the
 * Conversation's single-editor rule requires.
 */

/**
 * Whether the shell's navigation column is collapsed.
 *
 * `ctx.layout.toggleSidebar()` is a bare toggle and the layout service exposes
 * no readable state, so the frame's own `data-sidebar-collapsed` marker is the
 * only way to avoid flipping a column the user already had closed. The probe is
 * tolerant: without the marker it reports "expanded", which is the default.
 */
function ideSidebarCollapsed() {
  try {
    const layer = document.querySelector('[data-shell-overlay]')
    const frame = layer === null ? null : layer.parentElement
    return frame === null ? false : frame.hasAttribute('data-sidebar-collapsed')
  } catch (error) {
    void error
    return false
  }
}

/** Timers of the new-session polling; cleared when the plugin is disposed. */
const ideSessionPollTimers = new Set()

/** MutationObserver 的观察项：只看内联 style 的变化。 */
const IDE_STYLE_WATCH = { attributes: true, attributeFilter: ['style'] }

/**
 * 把收起后那条导航轨道整条收掉。
 *
 * 网页版（浏览器里没有 `data-platform=darwin`）DSH 把收起的导航栏算成一条
 * 56px 宽的网格轨道：只把 sidebarCol 藏掉，轨道照样占位，中栏左边就留一条
 * 白边（桌面 macOS 上这条轨道本来就是 0，所以只有网页版露得出来）。
 *
 * 轨道宽度是外壳按内联 style 算的——`grid-template-columns: <导航>px minmax(…)`——
 * 样式表的 `!important` 会把右侧栏的上限一起压掉，所以这里只替换第一段，其余
 * 原样保留；外壳每次重算都会写回内联样式，用 MutationObserver 盯住再补一次。
 * 返回的函数在离开工作区时解除监听，并把那条轨道还给外壳。
 */
function ideHideSidebarTrack() {
  const layer = document.querySelector('[data-shell-overlay]')
  const frame = layer === null ? null : layer.parentElement
  if (frame === null || frame.style === undefined) return () => {}
  let original = ''
  const apply = () => {
    if (!frame.hasAttribute('data-sidebar-collapsed')) return
    const value = frame.style.gridTemplateColumns
    const gap = value.indexOf(' ')
    if (gap <= 0) return
    if (value.slice(0, gap) === '0px') return
    if (original === '') original = value.slice(0, gap)
    frame.style.gridTemplateColumns = '0px' + value.slice(gap)
  }
  apply()
  // 测试用的 DOM 桩没有 MutationObserver：能补一次就够，别为了观察把调用方打挂。
  const observer = typeof MutationObserver === 'function' ? new MutationObserver(apply) : undefined
  observer?.observe(frame, IDE_STYLE_WATCH)
  return () => {
    observer?.disconnect()
    if (original === '') return
    // 用户自己把导航栏展开时外壳会写回正确宽度，别回写；仍是收起态才还原轨道。
    if (!frame.hasAttribute('data-sidebar-collapsed')) return
    const value = frame.style.gridTemplateColumns
    if (value.slice(0, 4) !== '0px ') return
    frame.style.gridTemplateColumns = original + value.slice(3)
  }
}

/**
 * 导航栏「这一轮是谁收起的」台账（和 dsh-data-window 共用，见 AGENTS.md）。
 *
 * 收起以后可能换到兄弟面板，再切回对话——收起的那个面板实例早就不在了，
 * 「我收的我负责还原」这种实例标志就丢了归属，栏再也不会打开。所以归属记在
 * 两个插件共享的全局标记上：谁把栏收起来就置 true，离开面板家族时由最后
 * 离开的一方还原并清掉。
 */
const IDE_SIDEBAR_FOLD_KEY = '__DSH_PANEL_SIDEBAR_FOLDED__'

/** 面板家族是否把导航栏收起来过。 */
function ideFoldLedger() {
  return globalThis[IDE_SIDEBAR_FOLD_KEY] === true
}

function ideSetFoldLedger(value) {
  globalThis[IDE_SIDEBAR_FOLD_KEY] = value === true
}

/**
 * 中栏面板家族「谁占着」的约定（和 dsh-data-window 共用，见 AGENTS.md）。
 *
 * 面板挂载时把自己的 id 写进 `globalThis.__DSH_ACTIVE_PANEL__`；卸载时**延后一拍**
 * 再看这个值：被别的面板改掉，说明用户是换到了另一个插件面板，导航栏继续收起；
 * 还是自己的 id，说明是回了对话，才把栏还原。
 *
 * 不这么做两个插件会互相打架——各写各的「进入收起 / 离开还原」，两边的收起与还原
 * 时序不定，最后往往停在展开（用户实测：⌘2 再 ⌘3，左边栏又出来了）。
 */
const IDE_PANEL_OWNER_KEY = '__DSH_ACTIVE_PANEL__'

/** 认领中栏：兄弟插件面板挂载时会覆盖它。 */
function ideClaimPanel() {
  globalThis[IDE_PANEL_OWNER_KEY] = IDE_PANEL_ID
}

/** 让出中栏：还原导航栏之前调用，别把过期的认领留给下一次。 */
function ideReleasePanel() {
  globalThis[IDE_PANEL_OWNER_KEY] = ''
}

/** 认领之后另一个面板接手了中栏（换插件，不是回对话）。 */
function idePanelTakenByOther() {
  const owner = globalThis[IDE_PANEL_OWNER_KEY]
  return typeof owner === 'string' && owner !== '' && owner !== IDE_PANEL_ID
}

/**
 * Where the instant tooltip sits: above the anchor when there is room,
 * otherwise below it (toolbar controls live on the top edge). Clamp both axes
 * inside the viewport. 8px matches DSH's own Tooltip gap and margin.
 */
function ideQuickTipPlace(anchor, width, height, viewportWidth, viewportHeight) {
  const margin = 8
  const gap = 8
  const above = anchor.top - gap - height
  const below = anchor.bottom + gap
  const top = above >= margin
    ? above
    : (below + height <= viewportHeight - margin
      ? below
      : Math.max(margin, viewportHeight - margin - height))
  const centered = anchor.left + anchor.width / 2 - width / 2
  const left = Math.max(margin, Math.min(centered, viewportWidth - width - margin))
  return { left, top }
}

/**
 * 插件内 `data-iw-tip` 控件的即时悬停提示。
 *
 * 原生 title 的等待时间由浏览器固定（半秒以上），快捷键说明不能等它。
 * 这个组件挂在 shell 层只监听本插件标记过的控件：进入时立刻用自己的气泡
 * 显示 title 文本，同时临时摘掉 title，避免浏览器稍后又弹一遍；离开、点击、
 * 滚动或失焦时还原。
 */
function IdeQuickTip() {
  const [tip, setTip] = useState(null)
  const activeRef = useRef(null)
  const bubbleRef = useRef(null)
  const seqRef = useRef(0)

  useEffect(() => {
    if (typeof document === 'undefined') return undefined
    const restore = () => {
      const active = activeRef.current
      if (active === null) return
      activeRef.current = null
      if (active.host.isConnected) active.host.setAttribute('title', active.title)
    }
    const hide = () => {
      if (activeRef.current === null) return
      restore()
      setTip(null)
    }
    const onOver = (event) => {
      const target = event.target instanceof Element ? event.target : null
      const host = target === null ? null : target.closest('[data-iw-tip]')
      if (host === activeRef.current?.host) return
      if (host === null) {
        if (activeRef.current !== null) hide()
        return
      }
      const text = host.getAttribute('title') ?? ''
      if (text.trim() === '') return
      restore()
      activeRef.current = { host, title: text }
      host.removeAttribute('title')
      const rect = host.getBoundingClientRect()
      seqRef.current += 1
      setTip({
        id: seqRef.current,
        text,
        anchor: { left: rect.left, top: rect.top, width: rect.width, bottom: rect.bottom },
      })
    }
    const onOut = (event) => {
      const active = activeRef.current
      if (active === null) return
      const next = event.relatedTarget
      if (next instanceof Node && active.host.contains(next)) return
      hide()
    }
    document.addEventListener('pointerover', onOver, true)
    document.addEventListener('pointerout', onOut, true)
    document.addEventListener('pointerdown', hide, true)
    document.addEventListener('keydown', hide, true)
    document.addEventListener('scroll', hide, true)
    globalThis.addEventListener('resize', hide)
    globalThis.addEventListener('blur', hide)
    return () => {
      document.removeEventListener('pointerover', onOver, true)
      document.removeEventListener('pointerout', onOut, true)
      document.removeEventListener('pointerdown', hide, true)
      document.removeEventListener('keydown', hide, true)
      document.removeEventListener('scroll', hide, true)
      globalThis.removeEventListener('resize', hide)
      globalThis.removeEventListener('blur', hide)
      restore()
    }
  }, [])

  useLayoutEffect(() => {
    if (tip === null || tip.left !== undefined) return
    const node = bubbleRef.current
    if (node === null) return
    const width = node.getBoundingClientRect().width
    const height = node.getBoundingClientRect().height
    const placed = ideQuickTipPlace(
      tip.anchor,
      width,
      height,
      Number(globalThis.innerWidth) || 0,
      Number(globalThis.innerHeight) || 0,
    )
    setTip((current) => (current !== null && current.id === tip.id ? { ...current, ...placed } : current))
  }, [tip])

  if (tip === null) return null
  return h('div', {
    key: tip.id,
    ref: bubbleRef,
    className: 'iw-quicktip',
    role: 'tooltip',
    style: tip.left === undefined
      ? { left: '0px', top: '0px', visibility: 'hidden', pointerEvents: 'none' }
      : { left: `${tip.left}px`, top: `${tip.top}px`, pointerEvents: 'none' },
  }, tip.text)
}

/** The always-available sidebar-foot control. */
function IdeFooterAction({ t, wide, store, translate, openPanel, backToChat }) {
  const tr = ideTranslateOf({ t, translate })
  const state = useSyncExternalStore(store.subscribe, store.getState, store.getState)
  const onClick = () => {
    const layout = store.layout()
    const active = layout?.panelInfo?.getSnapshot?.()?.activePanelId
    if (active === IDE_PANEL_ID) backToChat()
    else openPanel()
  }
  return h(React.Fragment, null, [
    h(IdeStyles, { key: 'style' }),
    h('button', {
      key: 'button',
      type: 'button',
      className: 'iw-btn',
      ...ideShortcutTipAttributes(tr('title'), 'toggle', state, tr),
      'aria-label': tr('title'),
      onClick,
      style: wide === true ? { padding: '0 8px', gap: '6px' } : { minWidth: '26px', padding: '0 4px' },
    }, [
      h(IdeTreeIcon, { key: 'ic', size: 15 }),
      wide === true ? h('span', { key: 'lb' }, tr('title')) : null,
    ]),
  ])
}

/** Module entry. */
function apply(ctx) {
  // Host theme observable for the embedded terminal view (same contract the
  // sidebar terminal uses: `getSnapshot()` + `subscribe()`).
  const floatThemeObservable = {
    getSnapshot: () => ctx.get('theme')?.getTheme?.(),
    subscribe: (listener) => ctx.on('theme/change', listener),
  }
  const refs = {
    remote: { current: undefined },
    files: { current: undefined },
    layout: { current: undefined },
    // Used by the address-claim body to close the tab it consumed.
    sidebarRight: { current: undefined },
  }
  const store = ideCreateStore(refs)
  // 字体设置和主题一样对外发布一次：后加载的插件读 localStorage 就能同步。
  idePublishFont(ideFontSnapshot(store.getState()))
  // 刷新/更新后 FontFace 不会自己回来：按保存的字族补下载一次（失败静默）。
  const savedFamily = store.getState().codeFontFamily
  if (typeof savedFamily === 'string' && savedFamily !== '') void ideEnsureWebFont(savedFamily)
  // 语言由 DSH 的「设置 → 通用 → 语言」决定：把 locale 服务交给纯函数用（安装
  // 引导按语言取原文），也把翻译函数交给 store（状态栏里的句子不能写死中文）。
  ideSetLocaleService(typeof ctx.get === 'function' ? (ctx.locale ?? ctx.get('locale')) : ctx.locale)

  let bound
  try {
    if (ctx.locale !== undefined && typeof ctx.locale.register === 'function') {
      ctx.locale.register(IDE_NS, { en: IDE_TEXT_EN, zh: IDE_TEXT_ZH })
      for (const alias of ['zh-CN', 'zh-Hans']) {
        try {
          ctx.locale.register(IDE_NS, alias, IDE_TEXT_ZH)
        } catch (error) {
          void error
        }
      }
      const candidate = ctx.locale.bind(IDE_NS)
      if (typeof candidate === 'function') bound = candidate
    }
  } catch (error) {
    // A host without the locale face still renders: `translate` falls back to
    // the dictionary the bundle carries.
    void error
  }
  const translate = ideMakeTranslator(ctx, bound)
  store.setTranslator(translate)
  // jarBudget 是唯一值：启动时把本地偏好推给 dsh-lsp-java，兼容之前直接改过
  // sourceJarBudget 的 profile（值相同则宿主不会写配置，也不会重启语言服务）。
  void ideLspBudgetQuery('set', store.getState().jarBudget).then((result) => {
    if (result.ok !== true) ideLogRecord('route', 'ui', `jarBudget → sourceJarBudget: ${String(result.error ?? 'failed')}`)
  })
  // 会话模式的标签：内置预设（standard/ptc/minimal/cordis）没有 name，文案在 DSH
  // 自己的 `settings.agentPreset` 命名空间里。借它的文案，和表头显示的一致。
  let presetText
  try {
    presetText = ctx.locale !== undefined && typeof ctx.locale.bind === 'function'
      ? ctx.locale.bind('settings.agentPreset')
      : undefined
  } catch (error) {
    void error
  }

  /**
   * The palette's command list.
   *
   * Only commands this panel actually owns: a searchable list of things that do
   * nothing would be worse than a short one that always works.
   */
  // ---- references handed to the conversation -----------------------------

  /** Poll `probe` until it answers, or give up (the UI is not there yet). */
  const waitForProbe = async (probe, timeout = 1500) => {
    const started = Date.now()
    for (;;) {
      const value = probe()
      if (value !== null && value !== undefined && value !== false) return value
      if (Date.now() - started >= timeout) return null
      await new Promise((resolve) => setTimeout(resolve, 40))
    }
  }

  /** The conversation composer is the only Lexical editor in the shell. */
  const composerEditor = () => (typeof document === 'undefined' ? null : document.querySelector('[data-lexical-editor="true"]'))

  /** Rows of the open mention menu. */
  const composerOptions = () => [...document.querySelectorAll('[role="option"]')].filter((row) => row.offsetParent !== null)

  const composerChips = () => document.querySelectorAll('[data-composer-chip]').length

  const pressKey = (element, key) => {
    element.dispatchEvent(new KeyboardEvent('keydown', { key, code: key, bubbles: true, cancelable: true }))
  }

  const textAfterLastAt = (editor) => {
    const text = String(editor?.textContent ?? '')
    const at = text.lastIndexOf('@')
    return at < 0 ? '' : text.slice(at + 1)
  }

  /** Put the caret at the end of the draft: the mention is appended, never merged. */
  const caretToEnd = (editor) => {
    editor.focus()
    const selection = globalThis.getSelection?.()
    if (selection === null || selection === undefined) return
    const range = document.createRange()
    range.selectNodeContents(editor)
    range.collapse(false)
    selection.removeAllRanges()
    selection.addRange(range)
  }

  /** Replace whatever was typed after the `@` with the canonical mention. */
  const replaceTypedMention = (editor, target) => {
    const typed = textAfterLastAt(editor)
    caretToEnd(editor)
    for (let index = 0; index < typed.length; index += 1) {
      editor.dispatchEvent(new KeyboardEvent('keydown', {
        key: 'Backspace',
        code: 'Backspace',
        keyCode: 8,
        bubbles: true,
        cancelable: true,
      }))
    }
    caretToEnd(editor)
    document.execCommand('insertText', false, target)
  }

  /** Leave the mention as plain text, spelled exactly the way DSH spells it. */
  const finishPlainMention = async (editor, relative, isDir) => {
    const target = isDir === true ? `${relative.replace(/\/+$/, '')}/` : relative
    caretToEnd(editor)
    if (textAfterLastAt(editor) !== target) {
      replaceTypedMention(editor, target)
      // A trailing slash re-opens the mention menu; let it render, then close it.
      await new Promise((resolve) => setTimeout(resolve, 140))
    }
    caretToEnd(editor)
    pressKey(editor, 'Escape')
  }

  /**
   * Type `@relative/path` into the composer and let DSH turn it into a chip.
   *
   * The composer is a Lexical editor with an `@` trigger: typed text only
   * becomes a reference chip when a candidate of its menu is chosen, so the
   * path is entered segment by segment — Tab drills into a folder, the last
   * segment is confirmed with Enter. That is the sequence a person types, and
   * every step is checked against the menu; when a step does not offer the
   * expected candidate the text is left as a plain mention instead of picking
   * the wrong file.
   *
   * @returns 'chip' when a chip was inserted, 'plain' when it stayed text.
   */
  const typeReferenceMention = async (editor, relative, isDir) => {
    const segments = relative.split('/').filter((part) => part !== '')
    if (segments.length === 0) return 'plain'
    const basename = segments[segments.length - 1]
    const dirHint = segments.slice(0, -1).join('/')
    // DSH offers a file by name; the extension only narrows the search.
    const stem = isDir === true ? basename : basename.replace(/\.[^.]*$/, '')
    const before = composerChips()
    // The `@` trigger only fires at the start of a word: separate it from
    // whatever the draft already ends with, the way a person would.
    const draft = String(editor.textContent ?? '')
    if (draft !== '' && !/\s$/u.test(draft)) {
      caretToEnd(editor)
      document.execCommand('insertText', false, ' ')
      await new Promise((resolve) => setTimeout(resolve, 60))
    }
    caretToEnd(editor)
    document.execCommand('insertText', false, '@')
    document.execCommand('insertText', false, stem)
    const rows = await waitForProbe(() => {
      const options = composerOptions()
      return options.length > 0 ? options : null
    }, 1200)
    if (rows === null) {
      ideLogRecord('warn', 'reference', 'mention menu never opened', relative)
      return 'plain'
    }
    const label = (row) => String(row.textContent ?? '').replace(/\s+/gu, '')
    if (isDir === true) {
      // A directory row drills instead of inserting a chip; the typed text is
      // the reference, so the drill row only makes it spell exactly.
      const folder = rows.find((row) => label(row).startsWith(`${basename}/`))
      if (folder === undefined) return 'plain'
      folder.click()
      await waitForProbe(() => (String(editor.textContent ?? '').includes(`${basename}/`) ? true : null), 1200)
      return 'plain'
    }
    // One file only: the label names it and the directory hint (when the menu
    // shows one) must end exactly at the target's directory.
    const candidates = rows.filter((row) => {
      const text = label(row)
      if (!text.startsWith(basename)) return false
      return dirHint === '' ? text === basename : text.endsWith(dirHint)
    })
    if (candidates.length !== 1) {
      ideLogRecord('warn', 'reference', 'mention candidate mismatch', {
        relative,
        dirHint,
        options: rows.map(label).slice(0, 8),
      })
      return 'plain'
    }
    candidates[0].click()
    let chipped = await waitForProbe(() => (composerChips() > before ? true : null), 800)
    if (chipped !== true) {
      // A row can be replaced by a re-render before the click lands; the
      // highlighted row is the same candidate, so Enter finishes the job.
      caretToEnd(editor)
      pressKey(editor, 'Enter')
      chipped = await waitForProbe(() => (composerChips() > before ? true : null), 1200)
    }
    if (chipped !== true) {
      ideLogRecord('warn', 'reference', 'mention candidate did not become a chip', {
        relative,
        options: rows.map(label).slice(0, 8),
      })
    }
    if (chipped === true) {
      const chips = [...document.querySelectorAll('[data-composer-chip]')]
      const got = String(chips[chips.length - 1]?.textContent ?? '').trim()
      // The menu highlights one row; if that was the wrong file the chip says
      // so, and the report keeps the evidence.
      if (got !== basename) ideLogRecord('warn', 'reference', 'a different file was inserted', { relative, got })
    }
    return chipped === true ? 'chip' : 'plain'
  }

  /**
   * Back to the conversation with the reference appended to the draft.
   *
   * The existing draft is never replaced: the caret is moved to its end first,
   * so text and attachments the user already had stay untouched.
   */
  /**
   * DSH executes `/goal`-style commands in the Conversation's own front-end, not
   * through `session.command()` (that promise simply never settles for them).
   * So the card fills the Conversation's composer instead: DSH opens its own
   * palette and the user only presses Enter.
   */
  async function composeInChat(text) {
    backToChat()
    const editor = await waitForProbe(() => composerEditor(), 2000)
    if (editor === null) {
      ideLogRecord('warn', 'compose', 'composer not found', text)
      store.setNotice(translate('floatCommandNoEditor'))
      return false
    }
    await new Promise((resolve) => setTimeout(resolve, 80))
    caretToEnd(editor)
    document.execCommand('insertText', false, text)
    return true
  }

  async function referenceToChat(path, isDir, suffix = '', reference = '') {
    // 引用格式（com.x.Y#member）本身就是一段可读文本，不插 @路径 芯片。
    if (reference !== '') {
      const current = store.getState()
      // 只有卡片真正展开（不是收成小球）时，引用才进卡片草稿；收起时用户看的
      // 是对话，引用应该落到当前对话框里。
      const floatVisible = current.floatOpen === true && current.floatEnabled !== false && current.floatClosed !== true && current.floatCollapsed !== true
      if (floatVisible) {
        store.setFloatInsert({ text: reference, at: Date.now() })
        store.setNotice(`${translate('referenceInserted')}: ${reference}`)
        return
      }
      backToChat()
      const target = await waitForProbe(() => composerEditor(), 2000)
      if (target === null) {
        ideLogRecord('warn', 'reference', 'composer not found', reference)
        store.setNotice(`${translate('referenceNoEditor')}: ${reference}`)
        return
      }
      await new Promise((resolve) => setTimeout(resolve, 80))
      caretToEnd(target)
      document.execCommand('insertText', false, reference)
      store.setNotice(`${translate('referenceInserted')}: ${reference}`)
      return
    }
    const relative = ideRelativeTo(store.getState().rootPath, path)
    const mention = ideReferenceMention(relative, isDir)
    // With the card open, the reference belongs in the card's draft: jumping to
    // the conversation would take the user away from what they were reading.
    const current = store.getState()
    const floatVisible = current.floatOpen === true && current.floatEnabled !== false && current.floatClosed !== true && current.floatCollapsed !== true
    if (floatVisible && mention !== '') {
      store.setFloatInsert({ text: `${mention}${suffix}`, at: Date.now() })
      store.setNotice(`${translate('referenceInserted')}: ${mention}`)
      return
    }
    backToChat()
    const editor = await waitForProbe(() => composerEditor(), 2000)
    if (editor === null) {
      ideLogRecord('warn', 'reference', 'composer not found', mention)
      store.setNotice(`${translate('referenceNoEditor')}: ${mention}`)
      return
    }
    await new Promise((resolve) => setTimeout(resolve, 80))
    caretToEnd(editor)
    const outcome = await typeReferenceMention(editor, relative, isDir)
    if (outcome !== 'chip') await finishPlainMention(editor, relative, isDir)
    // `#L120` is typed *after* the chip: the chip must stay a real reference,
    // and the line is the part that says which member is meant.
    if (suffix !== '') {
      caretToEnd(editor)
      document.execCommand('insertText', false, suffix)
    }
    store.setNotice(outcome === 'chip'
      ? `${translate('referenceInserted')}: ${mention}`
      : `${translate('referenceInsertedPlain')}: ${mention}`)
  }

  /**
   * The `#L<line> <symbol>` tail for a reference, when the last clicked symbol is
   * still the file being referenced.
   *
   * Kept pure so the shortcut's one interesting decision is testable: a symbol
   * from another file, or a file nobody clicked in, must produce no tail at all.
   */
  function ideReferenceSuffix(state, path) {
    const last = state?.lastSymbol
    if (last === null || last === undefined) return ''
    if (typeof path !== 'string' || path === '' || last.path !== path) return ''
    const line = Number(last.line) || 0
    const symbol = typeof last.symbol === 'string' ? last.symbol : ''
    if (line <= 0 || symbol === '') return ''
    return `#L${line} ${symbol}`
  }

  /**
   * 「复制引用回对话」 as a shortcut: the active tab, plus the symbol last clicked
   * in it.
   *
   * The context menu knows which symbol it was opened on; a keystroke does not,
   * so `state.lastSymbol` — written by every symbol gesture and symbol menu — is
   * what makes the two paths produce the same reference.
   */
  async function copyReferenceShortcut() {
    const state = store.getState()
    const path = state.activePath ?? ''
    if (path === '') {
      store.setNotice(translate('shortcutNeedsFile'))
      return
    }
    if (String(state.tabs?.find((tab) => tab.path === path)?.kind) === 'jar') {
      store.setNotice(translate('shortcutJarNoReference'))
      return
    }
    const last = state.lastSymbol
    const reference = last !== null && last !== undefined && last.path === path
      ? await ideSymbolReferenceOf(store, path, String(last.symbol ?? ''), Number(last.line) || 0)
      : ''
    await referenceToChat(path, false, ideReferenceSuffix(state, path), reference)
  }

  /**
   * 「在数据窗口打开表」 as a shortcut: parse `@TableName` off the active tab.
   *
   * It runs the same helper the file-tree menu runs, so both entries behave the
   * same way (including every failure notice).
   */
  function openTableShortcut() {
    const state = store.getState()
    const path = state.activePath ?? ''
    if (path === '') {
      store.setNotice(translate('shortcutNeedsFile'))
      return
    }
    if (!ideDataWindowAvailable()) {
      store.setNotice(translate('dataWindowNotInstalled'))
      return
    }
    if (!/\.(java|kt)$/i.test(path)) {
      store.setNotice(translate('dataWindowNoTableName'))
      return
    }
    void ideDataWindowOpenEntity(store, translate, state.rootPath, path)
  }

  /**
   * Collect both sides of the log and put the report on the clipboard.
   *
   * The client entries are sent first so the Host appends them to its file: a
   * report that is only on the clipboard would vanish with the page.
   */
  const exportDiagnostics = async () => {
    const base = typeof document !== 'undefined' && typeof document.baseURI === 'string'
      ? document.baseURI
      : 'http://dsh.internal/'
    const post = async (body) => {
      const response = await fetch(new URL('dsh-ide/diagnostics', base).href, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(ideSessionBody(body)),
      })
      return response.json().catch(() => null)
    }
    const client = ideLogSnapshot()
    let host = null
    try {
      await post({ action: 'report', entries: client.entries })
      host = (await post({ action: 'read' }))?.value ?? null
    } catch (error) {
      ideLogRecord('error', 'diagnostics', 'report failed', error?.message ?? String(error))
    }
    const report = { generatedAt: new Date().toISOString(), client, host }
    const text = JSON.stringify(report, null, 2)
    const file = host?.logFile ?? '~/.dsh/logs/dsh-ide-window.log'
    // A clipboard write can wait on a permission prompt forever (and does in
    // some embeddings), so it never gates the report: the Host already has it.
    const copied = await (async () => {
      const clipboard = globalThis.navigator?.clipboard
      if (typeof clipboard?.writeText !== 'function') return false
      const timeout = new Promise((resolve) => setTimeout(() => resolve('timeout'), 1500))
      const write = clipboard.writeText(text).then(() => true).catch(() => false)
      return (await Promise.race([write, timeout])) === true
    })()
    store.setNotice(copied ? `${translate('diagCopied')}: ${file}` : `${translate('diagReported')}: ${file}`)
  }

  const paletteActions = [
    { id: 'tree', labelKey: 'paletteActionTree', run: () => store.setTreeVisible(!store.getState().treeVisible) },
    { id: 'refresh', labelKey: 'paletteActionRefresh', run: () => store.refreshAll() },
    { id: 'jump', labelKey: 'paletteActionJump', run: () => store.setJumpEnabled(!store.getState().jumpEnabled) },
    { id: 'closeTabs', labelKey: 'paletteActionCloseTabs', run: () => store.closeAllTabs() },
    { id: 'back', labelKey: 'paletteActionBack', shortcut: 'back', run: () => backToChat() },
    { id: 'diagnostics', labelKey: 'paletteActionDiagnostics', run: () => { void exportDiagnostics() } },
  ]


  // Services arrive on their own schedule; every one of them is optional here so
  // a partially composed client renders the pieces it can.
  try {
    // The namespace is its own inject key on the Remote face: declaring only
    // `remote` and reading `.workspaceFiles` off the proxy throws at the first
    // call. Declare both and keep the namespace object once it is legally
    // readable here.
    ctx.inject(['remote', 'remote.workspaceFiles'], (scoped) => {
      if (scoped.remote === undefined) return
      refs.remote.current = scoped.remote
      refs.files.current = scoped.remote.workspaceFiles
      store.markRemoteReady()
      // Anything read before the face arrived was never answered, and the tree
      // may still hold a placeholder for it: relist from scratch.
      store.refreshAll()
    })
  } catch (error) {
    void error
  }
  try {
    ctx.inject(['layout'], (scoped) => {
      refs.layout.current = scoped.layout
    })
  } catch (error) {
    void error
  }
  try {
    // The claiming address type closes the tab it forwarded, which needs this.
    ctx.inject(['sidebarRight'], (scoped) => {
      refs.sidebarRight.current = scoped.sidebarRight
    })
  } catch (error) {
    void error
  }

  // A circuit breaker on panel selection: no code path in this plugin may turn
  // into a select/unselect storm, whatever state it finds. Six per second is
  // far above any human interaction and far below a visible flash.
  let navigationStamp = 0
  let navigationCount = 0
  /** Outcome of the last panel selection, for the console probe. */
  let lastSelect = 'none'

  /** Select a main panel, or `null` for the Conversation. */
  function selectPanel(panelId) {
    const now = Date.now()
    if (now - navigationStamp > 1000) {
      navigationStamp = now
      navigationCount = 0
    }
    navigationCount += 1
    if (navigationCount > 6) {
      lastSelect = 'throttled'
      return
    }
    const layout = refs.layout.current
    if (layout === undefined) {
      lastSelect = 'no-layout'
      return
    }
    try {
      layout.selectPanel(panelId)
      lastSelect = 'ok'
      // The whole workspace panel takes the centre column. A card the user
      // detached keeps showing in every other panel too.
      const detached = store.getState().floatDetached === true
      store.setFloatOpen(panelId === IDE_PANEL_ID || detached)
    } catch (error) {
      // The main seat registers after this row on a cold load; the button then
      // simply does nothing rather than throwing into the click handler.
      lastSelect = `threw: ${error?.message ?? error}`
    }
  }

  /**
   * Bind the panel to a Session that was just selected in the app.
   *
   * The navigation above moves the app to the Conversation; this puts the
   * workspace back in front a beat later (giving the navigation one frame to
   * settle) with the new Session already adopted, so the card rebinds at once.
   */
  function adoptSession(rootPath, sessionId, options) {
    if (typeof sessionId !== 'string' || sessionId === '') return
    if (typeof rootPath === 'string' && rootPath !== '') store.enterProject(rootPath, sessionId)
    else store.rememberSession(sessionId)
    // 新建会话这条路上，用户本来在看对话就别把中栏抢回来（`panel: false`）。
    if (options?.panel === false) return
    globalThis.setTimeout(() => selectPanel(IDE_PANEL_ID), 140)
  }

  /**
   * 回到对话。
   *
   * 只切主栏是不够的：DSH 的对话可能正停在**另一条会话**上（面板记住的会话与
   * 应用当前打开的会话可以不同，比如卡片不跟随时、或者用户在侧栏换过会话），
   * 这时候用户点「去对话处理」看到的是别的对话，里面根本没有那张审批卡，观感
   * 就是「点了没反应」。所以给了目标会话就先把它打开，再切回对话。
   */
  function backToChat(sessionId) {
    const target = typeof sessionId === 'string' ? sessionId : ''
    if (target !== '' && target !== store.getState().sessionId) {
      const uiWorkspace = ctx.get('uiWorkspace')
      try {
        uiWorkspace?.openSession?.(target)
      } catch (error) {
        // 打开会话失败也要继续切回对话：至少让用户看到当前这条。
        ideLogRecord('warn', 'nav', 'open session for chat failed', String(error?.message ?? error))
      }
    }
    selectPanel(null)
    // 主栏没切过去（layout 还没就绪、或被选中节流拦住）就再试一次：用户点这一
    // 下就是明确要看对话，静默失败比多切一次更糟。
    if (lastSelect !== 'ok') {
      ideLogRecord('warn', 'nav', 'back to chat retried', lastSelect)
      globalThis.setTimeout(() => selectPanel(null), 80)
    }
  }

  // Debug surface: the panel's own actions, callable from DevTools. Reading and
  // driving the panel from the console is the only way to tell "my code did not
  // run" apart from "the shell ignored the request".
  try {
    globalThis.__dshIdeWindow = {
      selectPanel,
      backToChat,
      openPanel,
      store,
      diagnostics: () => ideLogSnapshot(),
      copyDiagnostics: () => exportDiagnostics(),
      probe: () => ({
        iwRoot: typeof document === 'undefined' ? 0 : document.querySelectorAll('.iw-root').length,
        sessionId: store.getState().sessionId,
        rootPath: store.getState().rootPath,
        tabs: store.getState().tabs.length,
        immersive,
        layoutReady: refs.layout.current !== undefined,
        lastSelect,
        mainRegistered,
        panelRenders: idePanelRenders,
        activePanelId: (() => {
          try {
            const service = refs.layout.current
            if (service?.panelInfo?.getSnapshot === undefined) return 'no-panel-info'
            // `null` is the conversation: report it as null instead of masking it.
            return service.panelInfo.getSnapshot().activePanelId
          } catch (error) {
            return `threw: ${error?.message ?? error}`
          }
        })(),
      }),
      // Re-create the main registration and select it; separates a stale slot
      // table from a selection that the shell refuses.
      revive: () => {
        try {
          if (typeof mainDispose === 'function') mainDispose()
        } catch (error) {
          void error
        }
        mainDispose = registerMainPanel()
        mainRegistered = true
        selectPanel(IDE_PANEL_ID)
      },
    }
  } catch (error) {
    void error
  }

  // ---- semantic navigation ------------------------------------------------
  //
  // Both gestures go to the Host's LSP seam through this plugin's own route;
  // the editor never guesses at a symbol.
  const navigate = {
    /**
     * Resolve one symbol. A single destination is returned as is — its line text
     * is only needed when several candidates must be shown, so the common jump
     * pays one language-server query and one file read at most.
     */
    definition: async (tabPath, position, name, options = {}) => {
      const timeline = ideTimeline()
      const located = await ideLspDefinition(store, tabPath, position, name, timeline, options)
      const locations = located.length === 1 ? located : await ideWithSnippets(store, located)
      timeline.report('definition')
      return { locations, ms: timeline.total() }
    },
    /**
     * `onPartial` receives the implementations as soon as they are known, so the
     * popup can appear before the reference sweep finishes.
     */
    browse: async (tabPath, position, name, onPartial) => {
      const timeline = ideTimeline()
      const grouped = await ideLspBrowse(store, tabPath, position, { implementations: 24, callers: 80 }, timeline, (partial) => {
        if (onPartial !== undefined) onPartial({ ...partial, ms: timeline.total(), phases: timeline.phases() })
      }, name)
      timeline.report('browse')
      return { ...grouped, ms: timeline.total(), phases: timeline.phases() }
    },
  }

  // ---- immersive mode -----------------------------------------------------
  //
  // Nothing here may select a panel on its own. The previous revision bounced
  // through the Conversation to create the floating tab from the mount effect;
  // when that failed it re-entered the same path forever and flashed the page.
  // Entering is now purely "fold the column and (from this plugin's own
  // controls) open the float"; the panel never re-selects itself.
  let immersive = false
  /** 页面生命周期内只自动查一次语言服务更新。 */
  let lspUpdateChecked = false

  /**
   * Whether the workspace panel has been opened in this page. The file-address
   * claim stays off until it has, so a user who never uses this panel keeps the
   * shipped preview for every file.
   */
  // Claim file links from the start. This used to wait for the panel's first
  // mount, so a fresh page (or a reinstalled profile) sent every reference to the
  // shipped viewer instead — the behaviour users read as "the jump is broken".
  // The toolbar's link toggle remains the way to turn claiming off.
  let workspaceUsed = true

  /**
   * Below the layout's own collapse breakpoint, `toggleSidebar` flips the
   * narrow drawer rather than the column — and restoring it later would raise a
   * drawer overlay across the conversation. Folding is therefore limited to the
   * wide layout, where the toggle is a plain column collapse.
   */
  const IDE_WIDE_LAYOUT = 1024

  /** Hide the navigation column, unless it is already closed. */
  function hideSidebar() {
    // 「默认收起侧边栏」关掉后，进入工作区保持导航栏现状；手动开关仍走
    // toggleSidebarManually，不受这个默认值影响。
    if (store.getState().sidebarDefaultCollapsed === false) return
    const layout = refs.layout.current
    if (layout === undefined) return
    if ((Number(globalThis.innerWidth) || 0) < IDE_WIDE_LAYOUT) return
    if (ideSidebarCollapsed()) return
    layout.toggleSidebar()
    ideSetFoldLedger(true)
  }

  /**
   * Put the navigation column back when the family is left.
   *
   * 归属看共享台账而不是本实例的标志：收起可能是兄弟面板（数据窗口）做的，
   * 切换过去再回对话时得由最后离开的一方还原。用户自己又展开的情况不动它。
   */
  function restoreSidebar() {
    if (!ideFoldLedger()) return
    ideSetFoldLedger(false)
    if (!ideSidebarCollapsed()) return
    refs.layout.current?.toggleSidebar()
    // Restoring the column changes the shell's geometry; a resize notification
    // is what makes the shell re-measure instead of leaving the composer laid
    // out against the previous width. Non-browser hosts have no events.
    if (typeof Event === 'function' && typeof globalThis.dispatchEvent === 'function') {
      globalThis.dispatchEvent(new Event('resize'))
    }
  }

  /**
   * Open the mode from one of this plugin's own controls.
   *
   * Deliberately does *not* touch the right column: opening a page type there
   * expands the column and floating it leaves state behind, and an early
   * revision that did this on the way in left a residue covering the
   * conversation composer after returning. The floating conversation is opt-in
   * through its own toolbar control.
   */
  function openPanel() {
    workspaceUsed = true
    store.setNotice('')
    // 进工作区时按「默认是否显示 Git 窗口」这个偏好展开；用户临时关掉窗口
    // 不影响那个偏好，下次进来还是按设置。
    store.setGitWindowOpen(store.getState().gitWindowDefault)
    selectPanel(IDE_PANEL_ID)
  }
  /**
   * A file address was opened somewhere in the shell; jump the workspace there.
   *
   * The claiming tab is closed before the panel takes the column, because the
   * right column's writes address the Session "on screen" and selecting a global
   * panel clears that.
   *
   * @param tabId - the claiming tab, closed either way.
   * @param address - the `dsh-resource://file/…` address.
   * @param params - the opener's navigation params; `line` is the shipped
   *   convention for "open at this line".
   */
  function jumpFromAddress(tabId, address, params) {
    const parsed = ideParseFileAddress(address)
    const line = typeof params?.line === 'number' && Number.isFinite(params.line) ? params.line : undefined
    const opened = parsed === undefined || parsed.path === ''
      ? false
      : store.openAt(parsed.path, line)
    if (typeof tabId === 'string') {
      try {
        refs.sidebarRight.current?.close(tabId)
      } catch (error) {
        void error
      }
    }
    if (opened) {
      store.setNotice('')
      selectPanel(IDE_PANEL_ID)
      return
    }
    store.setNotice(translate('jumpFailed'))
  }

  /**
   * File cards in the conversation open this workspace instead of a preview.
   *
   * Three shipped surfaces name a file and open something else — the 「已编辑」
   * card's rows, that same card when it has a single file (the header *is* the
   * file), and the delivered-file card the agent presents:
   *
   *  - `[data-changed-files] .…_row` — the row carries a hidden span with the
   *    absolute path; its siblings' preview still works when it is not claimed.
   *  - `[data-changed-files][data-single]` — one file, so the whole card means
   *    that file; the same hidden span is directly under the card.
   *  - `[data-presented-file]` — the full-card preview button carries the
   *    resolved path in its `title`. The card's own action buttons (a trailing
   *    edit/reveal group) keep their meaning: only the preview surface is taken.
   *
   * The click is swallowed in the capture phase and the panel is selected, so the
   * right pane is never opened on the way.
   */
  ctx.effect(() => {
    if (typeof document === 'undefined' || typeof document.addEventListener !== 'function') return undefined
    // 「已编辑」卡片只带路径；打开后要求 git 给出这块改动从哪一行开始，
    // 落到被编辑的代码上，而不是永远停在文件开头（用户实测）。
    const revealFirstChange = async (path) => {
      const answer = await ideDiffQuery(
        store.getState().rootPath,
        path,
        undefined,
        { historyFallback: true },
      ).catch(() => undefined)
      if (answer === undefined || answer.ok !== true) return
      const line = ideFirstChangedLine(answer.hunks)
      if (line <= 0) return
      // 用户可能已经切到别处了：只在还停在这个文件上时才滚过去。
      if (store.getState().activePath !== path) return
      store.openAt(path, line)
    }
    const openInWorkspace = (path) => {
      if (path === '') return false
      if (!store.openAt(path, undefined)) return false
      store.setNotice('')
      selectPanel(IDE_PANEL_ID)
      void revealFirstChange(path)
      return true
    }
    const cardPath = (card) => ideRelativeWorkspacePath(
      card.querySelector('span[hidden]')?.textContent?.trim() ?? '',
      store.getState().rootPath,
      '',
    )
    const onChangedFileClick = (event) => {
      const target = event.target
      if (!(target instanceof Element)) return

      // A delivered file: take the preview surface, leave its action buttons be.
      const presented = target.closest('[data-presented-file]')
      if (presented !== null) {
        const cardButton = presented.querySelector('button')
        const clicked = target.closest('button')
        if (clicked !== null && clicked !== cardButton) return
        const title = cardButton?.getAttribute('title')?.trim() ?? ''
        const path = ideRelativeWorkspacePath(title, store.getState().rootPath, '')
        if (!openInWorkspace(path)) return
        event.preventDefault()
        event.stopPropagation()
        return
      }

      // One changed file: the card header opens the review, but it means the file.
      const single = target.closest('[data-changed-files="true"][data-single]')
      if (single !== null) {
        const path = cardPath(single)
        if (!openInWorkspace(path)) return
        event.preventDefault()
        event.stopPropagation()
        return
      }

      // Several changed files: only the rows switch target; the header keeps the
      // review, which is the useful thing to do with a list.
      const row = target.closest('[data-changed-files="true"] .vdszpW_row')
      if (row === null || row.parentElement === null) return
      const display = row.querySelector('.vdszpW_path')?.textContent ?? ''
      const path = ideRelativeWorkspacePath(
        row.parentElement.querySelector('span[hidden]')?.textContent?.trim() ?? '',
        store.getState().rootPath,
        display.trim(),
      )
      if (!openInWorkspace(path)) return
      event.preventDefault()
      event.stopPropagation()
    }
    document.addEventListener('click', onChangedFileClick, true)
    return () => document.removeEventListener('click', onChangedFileClick, true)
  }, 'dsh-ide-window: file cards open the workspace')

  /** 等一小会儿，让 DSH 的设置弹层完成一次 React 提交。 */
  function ideWaitForDom(check, timeoutMs) {
    return new Promise((resolve) => {
      const started = Date.now()
      const attempt = () => {
        const value = check()
        if (value !== undefined && value !== null) {
          resolve(value)
          return
        }
        if (Date.now() - started >= timeoutMs) {
          resolve(undefined)
          return
        }
        setTimeout(attempt, 30)
      }
      attempt()
    })
  }

  /**
   * 触发 DSH 的 `settings.open` 命令。
   *
   * 不能只合成 keydown：桌面端快捷键由 native keyboard 接管（`dom.ts` 里
   * `if (native) return`），DOM 分发的键盘事件根本不会进 registry dispatch，
   * 用户点了 toast 只会看到失败提示。`registry.invoke` 是 DSH 自己的菜单
   * 通道（`native.ts` 的 menu 分支也走它），直接按命令 id 调用就能在 Web
   * 与 Desktop 上都生效。旧版没有 registry 时才退回「当前绑定的合成 keydown」。
   */
  function ideInvokeSettingsOpen() {
    const shortcuts = ctx.shortcuts
    const registry = shortcuts?.registry
    if (registry !== undefined && typeof registry.invoke === 'function') {
      try {
        registry.invoke('settings.open', { region: 'page', modal: null, target: null })
        return true
      } catch (error) {
        void error
      }
    }
    const rows = shortcuts?.catalog?.getSnapshot?.()
    const entry = Array.isArray(rows) ? rows.find((row) => row && row.id === 'settings.open') : undefined
    const binding = entry?.binding
    if (!binding || typeof binding.code !== 'string' || binding.secondCode !== undefined) return false
    const modifiers = Array.isArray(binding.modifiers) ? binding.modifiers : []
    const event = new KeyboardEvent('keydown', {
      code: binding.code,
      bubbles: true,
      cancelable: true,
      metaKey: modifiers.includes('meta'),
      ctrlKey: modifiers.includes('control'),
      altKey: modifiers.includes('alt'),
      shiftKey: modifiers.includes('shift'),
    })
    globalThis.dispatchEvent(event)
    return true
  }

  /**
   * 打开 设置 → 代码工作区 → 语言服务。
   *
   * DSH 的 `openSettings` 只通过 `settings.launcher` / `settings.notice` 两个
   * 单例槽的 props 暴露，两处都已经由账号菜单占用。所以走快捷键服务里
   * 已注册的 `settings.open` 命令，再从设置弹层里点开我们自己的分区和
   * 「语言服务」标签。
   * 分区与标签文字取自插件 locales（就是注册给 DSH 的同一份文案），
   * 中英文都不写死。
   */
  async function ideOpenLspSettingsFromToast() {
    if (typeof document === 'undefined') return false
    const findSection = () => {
      const label = translate('settingsNav')
      const dialogs = document.querySelectorAll('[role="dialog"]')
      for (const dialog of dialogs) {
        for (const button of dialog.querySelectorAll('button')) {
          if ((button.innerText || '').trim() === label) return button
        }
      }
      return undefined
    }
    let section = findSection()
    if (section === undefined) {
      if (!ideInvokeSettingsOpen()) return false
      section = await ideWaitForDom(findSection, 5000)
    }
    if (section === undefined) return false
    section.click()

    const findTab = () => {
      const label = translate('settingsLspGroup')
      const dialogs = document.querySelectorAll('[role="dialog"]')
      for (const dialog of dialogs) {
        for (const tab of dialog.querySelectorAll('[role="tab"]')) {
          if ((tab.innerText || '').trim().startsWith(label)) return tab
        }
      }
      return undefined
    }
    const tab = await ideWaitForDom(findTab, 5000)
    if (tab === undefined) return false
    tab.click()
    return true
  }

  /** 启动后第一次进入代码工作区时，问一次已安装的 Java 语言服务有没有新版。 */
  function checkLspUpdateOnEntry() {
    if (lspUpdateChecked) return
    lspUpdateChecked = true
    void ideLspUpdateQuery('status').then((result) => {
      if (result?.ok !== true) return
      const value = result.value ?? {}
      if (value.updateAvailable !== true) return
      const installed = typeof value.installed === 'string' ? value.installed : ''
      const latest = typeof value.latest === 'string' ? value.latest : ''
      if (installed === '' || latest === '') return
      store.setLspUpdateNotice({ installed, latest })
    }).catch(() => {})
  }

  /** Mount effect of the panel: fold the navigation column, nothing else. */
  function enter() {
    // 先认领中栏：兄弟面板的延后判断靠这个值区分「换插件」和「回对话」。
    ideClaimPanel()
    checkLspUpdateOnEntry()
    if (immersive) return () => {}
    immersive = true
    workspaceUsed = true
    // Switching to the code workspace brings the assistant card and the Git window
    // with it — the latter only when the preference says so.
    store.setFloatOpen(true)
    store.setGitWindowOpen(store.getState().gitWindowDefault)
    hideSidebar()
    // 收起后的窄条交给 CSS 藏掉（规则见 00-css.js）：它只看「代码工作区打开 +
    // 导航栏已收起」两个条件，用户自己展开导航栏时规则自然失效。
    if (typeof document !== 'undefined') document.documentElement.setAttribute('data-iw-code-open', '1')
    // 内容藏掉了，它占的那条 56px 轨道也一并收掉（网页版才有）。
    const restoreSidebarTrack = ideHideSidebarTrack()
    return () => {
      if (!immersive) return
      immersive = false
      if (typeof document !== 'undefined') document.documentElement.removeAttribute('data-iw-code-open')
      restoreSidebarTrack()
      // 更新提示属于代码工作区，离开时一起收起；下次重启进入再重新检查。
      store.setLspUpdateNotice(null)
      // Back to the conversation: the card leaves with the workspace unless the
      // user asked it to live on its own.
      if (store.getState().floatDetached !== true) store.setFloatOpen(false)
      // 让出一拍再看中栏归谁：兄弟面板会在同一拍里认领，那就别把导航栏还回去。
      setTimeout(() => {
        if (idePanelTakenByOther()) return
        ideReleasePanel()
        restoreSidebar()
      }, 0)
    }
  }

  /** Toolbar control: the user takes over the column, so this mode stops owning it. */
  function toggleSidebarManually() {
    ideSetFoldLedger(false)
    refs.layout.current?.toggleSidebar()
  }

  /**
   * 设置页切「默认收起侧边栏」：保存偏好，并在当前正停在工作区时立即生效。
   * 设置弹层盖在工作区上，面板不会重新挂载，所以不能只等下一次 enter()。
   */
  function applySidebarDefaultFromSettings(value) {
    const before = store.getState().sidebarDefaultCollapsed !== false
    store.setSidebarDefaultCollapsed(value)
    const after = store.getState().sidebarDefaultCollapsed !== false
    if (!immersive || before === after) return
    if (after) hideSidebar()
    else restoreSidebar()
  }

  // ---- registrations ------------------------------------------------------

  // `mainRegistered` is probe-only state: without it a missing body is
  // indistinguishable from a body that is registered but not selected.
  let mainRegistered = false
  let mainDispose
  const registerMainPanel = () => ctx.slots.inject('main', () => ctx.slots.register({
    name: 'main',
    key: IDE_PANEL_ID,
    registrant: IDE_NS,
    locale: IDE_NS,
    inject: () => ({
      store,
      translate,
      onBackToChat: backToChat,
      onToggleSidebar: toggleSidebarManually,
      onEnter: enter,
      navigate,
      paletteActions,
      onReferenceToChat: referenceToChat,
    }),
  }, IdePanel))
  ctx.effect(() => {
    const dispose = ctx.slots.inject('main', () => ctx.slots.register({
      name: 'main',
      key: IDE_PANEL_ID,
      registrant: IDE_NS,
      locale: IDE_NS,
      inject: () => ({
        store,
        translate,
        onBackToChat: backToChat,
        onToggleSidebar: toggleSidebarManually,
          onEnter: enter,
        navigate,
        paletteActions,
        onReferenceToChat: referenceToChat,
      }),
    }, IdePanel))
    mainRegistered = true
    mainDispose = dispose
    return () => {
      mainRegistered = false
      mainDispose = undefined
      if (typeof dispose === 'function') dispose()
    }
  }, 'dsh-ide-window: code panel')


  ctx.effect(() => ctx.slots.inject('sidebar.footer.action', () => ctx.slots.register({
    name: 'sidebar.footer.action',
    id: `${IDE_NS}:open`,
    order: 6,
    label: () => translate('title'),
    registrant: IDE_NS,
    locale: IDE_NS,
    inject: () => ({ store, translate, openPanel, backToChat }),
  }, IdeFooterAction)), 'dsh-ide-window: footer action')

  /**
   * Keyboard commands and mouse gestures are owned by this plugin.
   *
   * They are deliberately **not** registered in DSH's shortcut catalog: that
   * catalog is what DSH's own 「编辑快捷键」 dialog lists, and this plugin's
   * shortcuts belong in their own General-settings section instead. Bindings live
   * in this plugin's preferences, one capture-phase listener dispatches them, and
   * the section below edits both kinds.
   */
  // Only macOS counts as macOS; anything else takes the Windows behaviour.
  const reportedPlatform = typeof ctx.shortcuts?.platform === 'string' ? ctx.shortcuts.platform : ''
  const shortcutPlatform = reportedPlatform === 'macos' || reportedPlatform === 'mac' || reportedPlatform === 'darwin'
    ? 'macos'
    : 'windows'
  const shortcutRuntime = ctx.shortcuts?.runtime === 'web' ? 'web' : 'desktop'
  ideRuntimeContext.platform = shortcutPlatform
  ideRuntimeContext.runtime = shortcutRuntime
  idePlatform = idePlatformOf(shortcutPlatform)

  /** The binding in force for one registry command. */
  const shortcutBindingOf = (command) => (
    store.getState().shortcutBindings?.[command.id] ?? ideShortcutDefault(command, shortcutRuntime)
  )

  /** The registry entry behind a command id. */
  const shortcutCommandOf = (id) => IDE_SHORTCUTS.find((entry) => entry.id === id)

  /** Explain which DSH command already owns a combination, if any. */
  const shortcutConflictOf = (binding) => {
    if (typeof ctx.shortcuts?.describeBinding !== 'function') return ''
    try {
      const described = ctx.shortcuts.describeBinding(binding)
      if (described.issue !== null) return String(described.issue)
      if (described.conflicts.length > 0) return `${translate('gestureConflict')}: ${described.conflicts.join(', ')}`
    } catch (error) {
      return error?.message ?? 'invalid'
    }
    return ''
  }

  /** The double-press sequence in force for the palette command. */
  const paletteSequence = () => {
    const command = shortcutCommandOf('code-workspace.search-everywhere')
    if (command === undefined) return { key: 'Shift' }
    return store.getState().shortcutBindings?.[command.id] ?? ideSequenceDefault(command, shortcutRuntime)
  }

  /** Stop capturing keys. */
  const stopShortcutRecord = () => {
    store.setGestureRecording('')
    void ctx.shortcuts?.recording?.(false)?.catch?.(() => undefined)
  }

  /** Capture the next combination (or the next key, for a sequence) for one command. */
  const startShortcutRecord = (id) => {
    const command = shortcutCommandOf(id)
    if (command === undefined || (command.kind !== 'key' && command.kind !== 'sequence')) return
    if (store.getState().gestureRecording === id) {
      stopShortcutRecord()
      return
    }
    store.setGestureRecording(id)
    void ctx.shortcuts?.recording?.(true)?.catch?.(() => undefined)
  }

  /** Restore one command's shipped default. */
  const resetShortcut = (id) => {
    const command = shortcutCommandOf(id)
    if (command === undefined) return
    if (command.kind === 'gesture') store.setGesture(command.action, command.action === 'definition' ? 'double' : 'meta')
    else store.setShortcutBinding(id, null)
    store.setGestureIssue('')
  }

  /** Last key of the double-press sequence, with its timestamp. */
  let lastSequenceKey = { key: '', at: 0 }

  // One capture-phase listener owns key capture, the two keyboard commands and
  // the two pointer gestures, so nothing here depends on DSH's own catalog.
  // Page-level failures have no other trace: record them before they vanish.
  if (typeof globalThis.addEventListener === 'function') {
    ctx.effect(() => {
      const onError = (event) => {
        ideLogRecord('error', 'window', event?.message ?? 'uncaught error', event?.filename ?? '')
      }
      const onRejection = (event) => {
        const reason = event?.reason
        ideLogRecord('error', 'window', 'unhandled rejection', reason?.message ?? String(reason ?? ''))
      }
      globalThis.addEventListener('error', onError)
      globalThis.addEventListener('unhandledrejection', onRejection)
      return () => {
        globalThis.removeEventListener('error', onError)
        globalThis.removeEventListener('unhandledrejection', onRejection)
      }
    }, 'dsh-ide-window: page error listeners')
  }
  if (typeof globalThis.addEventListener === 'function') {
    ctx.effect(() => {
      const onKeydown = (event) => {
      const recording = store.getState().gestureRecording
      if (typeof recording === 'string' && recording !== '') {
        event.preventDefault()
        event.stopPropagation()
        if (event.key === 'Escape') {
          stopShortcutRecord()
          return
        }
        const recordingCommand = shortcutCommandOf(recording)
        if (recordingCommand?.kind === 'sequence') {
          // A sequence records the key itself, so modifiers (Shift, Control…) work.
          if (typeof event.key !== 'string' || event.key === '') return
          store.setShortcutBinding(recording, { key: event.key })
          store.setGestureIssue('')
          stopShortcutRecord()
          return
        }
        const candidate = ideBindingFromEvent(event, shortcutPlatform)
        if (candidate === undefined) return
        const conflict = shortcutConflictOf(candidate)
        if (conflict !== '') {
          store.setGestureIssue(conflict)
          return
        }
        store.setShortcutBinding(recording, candidate)
        store.setGestureIssue('')
        stopShortcutRecord()
        return
      }
      const tag = event.target?.tagName ?? ''
      const editable = tag === 'INPUT' || tag === 'TEXTAREA' || event.target?.isContentEditable === true

      // Two presses of the same key in quick succession open Search Everywhere.
      // The key and the window both come from the registry/user preference.
      const paletteHit = ideSequenceHit(lastSequenceKey, event, paletteSequence(), 400)
      lastSequenceKey = paletteHit.next
      if (paletteHit.hit) {
        event.preventDefault()
        store.setPaletteOpen(true)
        return
      }

      for (const command of IDE_SHORTCUTS) {
        if (command.kind !== 'key') continue
        const binding = shortcutBindingOf(command)
        if (!ideBindingMatches(binding, event, shortcutPlatform)) continue
        // 带修饰键的组合（含 Shift）在输入框里也生效；纯键让输入框先处理。
        if (!ideShortcutAllowedInInput(binding, command.action, editable)) continue
        event.preventDefault()
        if (command.action === 'toggle') openPanel()
        else if (command.action === 'git-window') {
          // 不在代码工作区时先回到工作区并打开；在工作区里是纯开关。
          // 脱离开启后它已经是全局底栏，在哪个页面都能直接开关，不必先跳回去。
          if (immersive || store.getState().gitWindowDetached === true) store.toggleGitWindow()
          else {
            store.setGitWindowOpen(true)
            openPanel()
          }
        }
        else if (command.action === 'float-toggle') toggleFloat()
        else if (command.action === 'float-terminal') openFloatTerminal()
        else if (command.action === 'back') selectPanel(null)
        else if (command.action === 'copy-reference') void copyReferenceShortcut()
        else if (command.action === 'open-table') openTableShortcut()
        return
      }
      }
      globalThis.addEventListener('keydown', onKeydown, true)
      return () => globalThis.removeEventListener('keydown', onKeydown, true)
    }, 'dsh-ide-window: shortcut keydown listener')
  }
  ctx.effect(() => () => {
    for (const timer of ideSessionPollTimers) clearTimeout(timer)
    ideSessionPollTimers.clear()
  }, 'dsh-ide-window: new-session polling timers')

  /**
   * Shift+Space：叫出/收起悬浮助手卡。卡片被设置关掉时说一声，而不是假装切了。
   */
  function toggleFloat() {
    const look = store.getState()
    if (look.floatEnabled !== true) {
      store.setNotice(translate('floatToggleDisabled'))
      return
    }
    // `×` hides the card until DSH restarts, but this shortcut is the one the
    // user presses to call it back: reopening has to clear that flag, otherwise
    // nothing happens and the card looks broken.
    if (look.floatClosed === true) {
      store.setFloatClosed(false)
      store.setFloatOpen(true)
      store.setFloatCollapsed(false)
      return
    }
    const visible = look.floatOpen === true && look.floatClosed !== true
    if (!visible) {
      store.setFloatOpen(true)
      store.setFloatCollapsed(false)
      return
    }
    // Expanded → 收成小球；小球 → 展开。一次按键只走一步。
    store.setFloatCollapsed(look.floatCollapsed !== true)
  }

  /**
   * Alt+2：打开悬浮卡的终端面；已经停在终端时再按一次收成小球。
   *
   * 球上的第二颗圆钮走同一个入口，两个入口不能各自维护一套状态。
   */
  function openFloatTerminal() {
    const look = store.getState()
    if (look.floatEnabled !== true) {
      store.setNotice(translate('floatToggleDisabled'))
      return
    }
    const terminalVisible = look.floatOpen === true
      && look.floatClosed !== true
      && look.floatCollapsed !== true
      && look.floatFace === 'terminal'
    if (terminalVisible) {
      store.setFloatCollapsed(true)
      return
    }
    // 终端会拿到真实 shell，只有完全权限会话才允许打开。按钮也按同一值禁用；
    // 快捷键没有按钮可禁用，必须明确说清楚为什么没反应。
    if (look.floatPermission !== 'danger-full-access') {
      store.setNotice(translate('floatTerminalNeedsFull'))
      return
    }
    store.setFloatClosed(false)
    store.setFloatFace('terminal')
    store.setFloatOpen(true)
    store.setFloatCollapsed(false)
  }

  /**
   * The code workspace's own settings page.
   *
   * It is a `settings.section`, so it gets its own row in the settings navigation
   * instead of being one more collapsible row inside 通用设置. The code view reads
   * these preferences directly: gestures cannot live in DSH's shortcut catalog
   * (that one binds a physical key plus modifiers).
   */
  ctx.effect(() => ctx.slots.inject('settings.section', () => ctx.slots.register({
    name: 'settings.section',
    id: IDE_NS,
    order: 70,
    label: () => translate('settingsNav'),
    registrant: IDE_NS,
    locale: IDE_NS,
    inject: () => ({
      translate,
      store,
      bindings: store.getState().shortcutBindings ?? {},
      platform: shortcutPlatform,
      runtime: shortcutRuntime,
      onPick: (action, choice) => {
        if (!store.setGesture(action, choice)) {
          store.setGestureIssue(translate('gestureConflict'))
          return
        }
        store.setGestureIssue('')
      },
      onRecord: startShortcutRecord,
      onReset: resetShortcut,
      onSidebarDefaultChange: applySidebarDefaultFromSettings,
    }),
  }, IdeWorkspaceSettingsSection)), 'dsh-ide-window: workspace settings')

  // The conversation header's leading seat: global navigation, left of the title.
  ctx.effect(() => ctx.slots.inject('conversation.header.leading', () => ctx.slots.register({
    name: 'conversation.header.leading',
    registrant: IDE_NS,
    locale: IDE_NS,
    inject: () => ({ store, translate, openPanel }),
  }, IdeHeaderEntry)), 'dsh-ide-window: header entry')

  ctx.effect(() => ctx.slots.inject('shell.overlay', () => ctx.slots.register({
    name: 'shell.overlay',
    id: `${IDE_NS}:session`,
    order: 40,
    registrant: IDE_NS,
    locale: IDE_NS,
    inject: () => ({ store }),
  }, IdeSessionTracker)), 'dsh-ide-window: session tracker')

  // 进入工作区后自动检查语言服务版本；有新版时在窗口右上角提示，点击直达设置。
  ctx.effect(() => ctx.slots.inject('shell.overlay', () => ctx.slots.register({
    name: 'shell.overlay',
    id: `${IDE_NS}:lsp-update-toast`,
    order: 65,
    registrant: IDE_NS,
    locale: IDE_NS,
    inject: () => ({
      store,
      translate,
      onOpenLspSettings: () => {
        store.setLspUpdateNotice(null)
        void ideOpenLspSettingsFromToast().then((opened) => {
          if (!opened) store.setNotice(translate('lspUpdateToastOpenFailed'))
        })
      },
    }),
  }, IdeLspUpdateToast)), 'dsh-ide-window: LSP update toast')

  /**
   * The floating quick-ask card.
   *
   * It lives at shell level (the workspace panel clips its own children), sits
   * above other panes, and talks to the Session the workspace is bound to, so
   * its workspace and model are the ones already in use.
   */
  ctx.effect(() => ctx.slots.inject('shell.overlay', () => ctx.slots.register({
    name: 'shell.overlay',
    id: `${IDE_NS}:float`,
    order: 60,
    registrant: IDE_NS,
    locale: IDE_NS,
    inject: () => ({
      store,
      sessions: ctx.get('sessions'),
      modelDirectories: ctx.get('modelDirectories'),
      // The card's terminal face drives the same PTY service the right-side
      // terminal tabs use; absent when that bundle is not installed.
      webTerminals: ctx.get('webTerminals'),
      // The real terminal view follows the application theme, like its sidebar
      // counterpart does. The observable is created once so the card does not
      // resubscribe on every render.
      theme: floatThemeObservable,
      locale: ctx.get('locale'),
      translate,
      // 缩略球悬停列表里的 Git 窗口入口：切回代码工作区并展开窗口。
      openPanel,
      // The float's `/` and `@` menus read the same catalog and the same file
      // listing the conversation's own composer does: one source of truth.
      commandList: async (sessionId) => {
        try {
          const result = await ctx.remote.commands.list(sessionId)
          if (result?.ok === false) return { error: result.error?.message ?? result.error?.code ?? 'failed' }
          return { value: Array.isArray(result?.value) ? result.value : [] }
        } catch (error) {
          return { error: String(error?.message ?? error) }
        }
      },
      skillList: async (sessionId) => {
        try {
          // The Host takes a request object here, not a bare id.
          const result = await ctx.remote.skills.list({ sessionId })
          if (result?.ok === false) return { error: result.error?.message ?? result.error?.code ?? 'failed' }
          const value = result?.value
          return { value: Array.isArray(value) ? value : (Array.isArray(value?.skills) ? value.skills : []) }
        } catch (error) {
          return { error: String(error?.message ?? error) }
        }
      },
      // 会话的模式 = Agent 预设；卡片只展示，切换仍在 DSH 里做。
      modeList: async () => {
        try {
          const result = await ctx.remote.agentPresets.list()
          if (result?.ok === false) return { error: result.error?.message ?? result.error?.code ?? 'failed' }
          const presets = result?.value?.presets
          return { value: Array.isArray(presets) ? presets : [] }
        } catch (error) {
          return { error: String(error?.message ?? error) }
        }
      },
      /** 内置预设的中文/英文名；返回空串表示「不是内置预设」，交给调用方兜底。 */
      modeLabel: (id) => {
        const builtin = { standard: 'Standard', ptc: 'Ptc', minimal: 'Minimal', cordis: 'Cordis' }[id]
        if (builtin === undefined) return ''
        const key = `preset${builtin}Name`
        try {
          const text = typeof presetText === 'function' ? presetText(key) : undefined
          if (typeof text === 'string' && text.trim() !== '' && text !== key) return text
        } catch (error) {
          void error
        }
        return translate(`floatMode${builtin}`)
      },
      workspaceList: async (sessionId, path) => {
        try {
          const result = await ctx.remote.workspaceFiles.list(sessionId, path)
          if (result?.ok === false) return { error: result.error?.message ?? result.error?.code ?? 'failed' }
          const entries = result?.value?.entries
          return { value: Array.isArray(entries) ? entries : [] }
        } catch (error) {
          return { error: String(error?.message ?? error) }
        }
      },
      // An open question can only be answered in the Conversation; the card's
      // button sends the user there instead of faking an answer. The Session the
      // card shows goes with it: that is the conversation holding the card.
      goToChat: (sessionId) => backToChat(sessionId),
      composeText: (text) => composeInChat(text),
      // The card's file chips open files exactly like the conversation's file
      // cards do: one workspace tab, one panel selection, no preview pane.
      openInWorkspace: (path) => {
        if (typeof path !== 'string' || path === '') return false
        if (store.openAt(path, undefined) !== true) return false
        store.setNotice('')
        selectPanel(IDE_PANEL_ID)
        return true
      },
      // Switching a Session is a UI navigation, which lands on the Conversation.
      // The workspace is where the card lives, so the panel is re-selected right
      // after: the card then rebinds to the Session the tracker just adopted.
      openSession: (sessionId) => {
        const uiWorkspace = ctx.get('uiWorkspace')
        if (uiWorkspace === undefined) return
        // Selecting a Session is a UI navigation, and it lands on the
        // Conversation. The workspace has to follow it, or the card would keep
        // showing the old conversation: adopting the id here also re-roots the
        // panel when the two Sessions live in different workspaces.
        const snapshot = ctx.get('sessions')?.list?.getSnapshot?.()
        const row = snapshot?.byId?.[sessionId]
        const root = typeof row?.cwd === 'string' && row.cwd !== '' ? row.cwd : store.getState().rootPath
        try {
          uiWorkspace.openSession(sessionId)
        } catch (error) {
          store.setNotice(`${translate('floatSessionFailed')}: ${error?.message ?? error}`)
          return
        }
        adoptSession(root, sessionId)
      },
      startSession: (sessionId) => {
        const uiWorkspace = ctx.get('uiWorkspace')
        if (uiWorkspace === undefined) return
        const sessionsService = ctx.get('sessions')
        const list = sessionsService?.list
        // 新会话要落在**卡片当前会话所在的工作区**里——不是 DSH 正在看的那条会话
        // 的工作区，也不是面板碰巧显示的那个根：卡片钉着别的会话时，这三者可以不同
        // （用户实测：卡片在 dsh-ide-window，新会话却建到了 misc-workspace）。
        const rows = list?.getSnapshot?.()?.byId ?? {}
        const cardRow = typeof sessionId === 'string' ? rows[sessionId] : undefined
        const cardCwd = typeof cardRow?.cwd === 'string' ? cardRow.cwd.replace(/\/+$/, '') : ''
        const items = ctx.get('workspaces')?.list?.getSnapshot?.()?.items
        const spaces = Array.isArray(items) ? items : []
        const pathOf = (item) => (typeof item?.path === 'string' ? item.path.replace(/\/+$/, '') : '')
        const owner = (typeof sessionId === 'string'
          ? spaces.find((item) => Array.isArray(item?.sessionIds) && item.sessionIds.includes(sessionId))
          : undefined)
          ?? (cardCwd === '' ? undefined : spaces.find((item) => pathOf(item) === cardCwd))
          ?? spaces.find((item) => pathOf(item) === store.getState().rootPath)
        const root = owner?.path ?? cardCwd
        if (owner === undefined) {
          ideLogRecord('warn', 'float', 'new session workspace not found', String(sessionId ?? ''))
        }
        // 用户此刻看的是不是代码工作区：看完这次新建要不要把中栏还回来。
        const wasWorkspace = typeof document !== 'undefined' && document.querySelector('.iw-root') !== null
        const pinned = store.getState().floatFollow === false
        const previous = store.getState().sessionId
        try {
          uiWorkspace.startSession(owner?.workspaceId)
        } catch (error) {
          store.setNotice(`${translate('floatSessionFailed')}: ${error?.message ?? error}`)
          return
        }
        /**
         * 工作区里那条空白会话，就是 DSH 的「新会话」。
         *
         * `connectBlank` 会**复用**它：面板记的会话 id 常常和它相同，靠「id 变了
         * 才收养」永远等不到，卡片就停在原来那条对话上。所以给了几拍之后直接按
         * 空白会话认，并且只认**卡片这个工作区**的那条。
         */
        const blankOfWorkspace = () => {
          const ownerIds = Array.isArray(owner?.sessionIds) ? owner.sessionIds : []
          const target = typeof root === 'string' ? root.replace(/\/+$/, '') : ''
          return Object.values(rows).find((row) => row?.blank === true
            && (ownerIds.includes(row.id) || (target !== '' && row.cwd === target)))
        }
        // `startSession` reports no id, and the Host may reuse an existing blank
        // Session instead of creating one — so the new blank is recognised either
        // by the tracker adopting a new id, or by the blank this workspace owns.
        let tries = 0
        let reopened = 0
        const later = (fn, delay) => {
          const timer = globalThis.setTimeout(() => {
            ideSessionPollTimers.delete(timer)
            fn()
          }, delay)
          ideSessionPollTimers.add(timer)
        }
        const watch = () => {
          tries += 1
          const current = store.getState().sessionId
          if (typeof current === 'string' && current !== previous) {
            // 会话可能落在别的工作区（比如 DSH 自己换了目标）：按它自己的 cwd 定根，
            // 否则面板会带着旧工作区的根去读新会话的文件。
            const row = list?.getSnapshot?.()?.byId?.[current]
            const nextRoot = typeof row?.cwd === 'string' && row.cwd !== '' ? row.cwd : root
            adoptSession(nextRoot, current, { panel: wasWorkspace })
            if (pinned) store.setFloatSessionId(current)
            return
          }
          // 给了 `connectBlank` 几拍去建/复用会话，再按空白会话收：先按 id 变化判，
          // 免得抢在「新 id 还没到」的时候把卡片切到旧的空白上。
          const blank = tries >= 3 ? blankOfWorkspace() : undefined
          if (blank !== undefined) {
            store.rememberSession(blank.id)
            if (pinned) store.setFloatSessionId(blank.id)
            if (wasWorkspace) selectPanel(IDE_PANEL_ID)
            return
          }
          // 还是没有任何变化：用户本来在看代码工作区就把它还回来；在看对话就保持不动。
          if (wasWorkspace && tries >= 2 && reopened < 3 && globalThis.document?.querySelector('.iw-float') === null) {
            reopened += 1
            selectPanel(IDE_PANEL_ID)
          }
          if (tries < 40) later(watch, 200)
        }
        later(watch, 150)
      },
    }),
  }, IdeFloatingAsk)), 'dsh-ide-window: floating assistant')

  // 脱离后的 Git 窗口是一条常驻底栏，挂在 shell 层：代码工作区的面板会裁掉
  // 自己的子元素、也只占中栏，而「脱离」的意思是切到对话或别的面板时它还
  // 贴在同一个位置。
  ctx.effect(() => ctx.slots.inject('shell.overlay', () => ctx.slots.register({
    name: 'shell.overlay',
    id: `${IDE_NS}:git-window`,
    order: 55,
    registrant: IDE_NS,
    locale: IDE_NS,
    inject: () => ({ store, translate }),
  }, IdeGitWindowOverlay)), 'dsh-ide-window: docked Git window bar')

  // 原生 title 的显示延迟太长；快捷键等悬停文字由这个常驻浮层立即显示。
  ctx.effect(() => ctx.slots.inject('shell.overlay', () => ctx.slots.register({
    name: 'shell.overlay',
    id: `${IDE_NS}:quicktip`,
    order: 70,
    registrant: IDE_NS,
    inject: () => ({}),
  }, IdeQuickTip)), 'dsh-ide-window: instant shortcut tips')


  /**
   * The right-Sidebar page type and its body.
   *
   * `sidebar.right.pane.tab` is declared by the right bar's own Session entry,
   * so the body registers through `inject` like every shipped tab does. The type
   * itself is registered once its registry is reachable — a registration issued
   * while the service is still missing would read it as absent and never retry.
   */
  try {
    ctx.inject(['sidebarRightTabs'], (scoped) => {

      // Claim session-scoped file addresses so a reference anywhere in the
      // shell opens here.
      //
      // The band is the highest (`extension`), and ranking inside a band falls
      // to the matched pattern's length — so `…/file/session/**` is both the
      // precise claim and, at 26 characters, the one that beats the generic
      // `dsh-resource://file/**` another viewer may also declare. `canOpen`
      // still vetoes formats the shipped viewers present better, and the
      // toolbar's link toggle is the user-facing switch.
      scoped.effect(() => scoped.sidebarRightTabs.register({
        id: IDE_FILE_TYPE_ID,
        kind: IDE_FILE_KIND,
        patterns: ['dsh-resource://file/session/**'],
        priority: 'extension',
        canOpen: (address) => workspaceUsed && store.getState().jumpEnabled === true && ideIsTextAddress(address),
        title: () => translate('title'),
      }), 'dsh-ide-window: file address type')
    })
  } catch (error) {
    void error
  }

  // The claiming type's body: forwards the address and draws nothing.
  ctx.effect(() => ctx.slots.inject('sidebar.right.pane.tab', () => ctx.slots.register({
    name: 'sidebar.right.pane.tab',
    key: IDE_FILE_TYPE_ID,
    registrant: IDE_NS,
    locale: IDE_NS,
    inject: () => ({ translate, jump: jumpFromAddress }),
  }, IdeFileJump)), 'dsh-ide-window: file jump body')

  ctx.effect(() => () => store.dispose(), 'dsh-ide-window: streams')
}
