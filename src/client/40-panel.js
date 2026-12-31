/**
 * The centre panel: toolbar, tree, tab strip and source view.
 *
 * The panel adopts the Session on screen (and its workspace root) on every
 * render, so switching conversations while the panel is open re-roots the tree
 * instead of showing the previous project.
 */

/** Read the Session currently on screen from the right-Sidebar controller. */
function ideUseMountedSession(sidebarRight) {
  const subscribe = useCallback((listener) => {
    const mounted = sidebarRight?.mounted
    if (mounted === undefined || typeof mounted.subscribe !== 'function') return () => {}
    return mounted.subscribe(listener)
  }, [sidebarRight])
  const getSnapshot = useCallback(() => {
    const mounted = sidebarRight?.mounted
    if (mounted === undefined || typeof mounted.getSnapshot !== 'function') return undefined
    return mounted.getSnapshot()
  }, [sidebarRight])
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
}

/** The sidebar navigation icon for this panel (owner props: `size`, `active`). */
function IdePanelIcon({ size, active }) {
  const box = typeof size === 'number' && size > 0 ? size : 16
  return h('span', {
    style: { display: 'inline-flex', alignItems: 'center', justifyContent: 'center', opacity: active === false ? 0.78 : 1 },
  }, h(IdeTreeIcon, { size: box }))
}

/** One toolbar button. */
function IdeToolButton({ title, on, onClick, children, disabled }) {
  return h('button', {
    type: 'button',
    className: `iw-btn${on === true ? ' on' : ''}`,
    title,
    'data-iw-tip': title,
    'aria-label': title,
    onClick,
    disabled: disabled === true,
    style: disabled === true ? { opacity: 0.4, cursor: 'default' } : undefined,
  }, children)
}

/** The entry in the conversation header: opens the code workspace. */
function IdeHeaderEntry({ t, store, translate, openPanel }) {
  const tr = ideTranslateOf({ t, translate })
  const state = useSyncExternalStore(store.subscribe, store.getState, store.getState)
  const active = state.rootPath !== ''
  return h('button', {
    type: 'button',
    className: `iw-header-entry${active ? ' active' : ''}`,
    ...ideShortcutTipAttributes(tr('title'), 'toggle', state, tr),
    onClick: () => {
      if (typeof openPanel === 'function') openPanel()
    },
  }, [
    h(IdeFileIcon, { key: 'ic', lang: '', size: 14 }),
    h('span', { key: 't', className: 'iw-header-entry-label' }, tr('title')),
  ])
}

/** The project chip, which opens a workspace switcher. */
function IdeProjectMenu({ store, state, projects, tr, onSelectProject }) {
  const [open, setOpen] = useState(false)
  const current = state.rootPath === '' ? tr('title') : ideBasename(state.rootPath)

  // Same dismissal contract as the usage popup: a pointer down anywhere outside.
  useEffect(() => {
    if (!open) return undefined
    const onDown = (event) => {
      const element = event.target
      if (element instanceof Element && element.closest('.iw-project') !== null) return
      setOpen(false)
    }
    globalThis.addEventListener('pointerdown', onDown, true)
    return () => globalThis.removeEventListener('pointerdown', onDown, true)
  }, [open])

  // No "follow" row: the panel always follows the Session. Choosing another
  // project switches to a Session of it, which is how the binding moves.
  const rows = projects.map((project) => ({
    path: project.path,
    title: project.title,
    detail: project.path,
  }))

  return h('div', { className: 'iw-project' }, [
    h('button', {
      key: 'btn',
      type: 'button',
      className: `iw-project-btn${open ? ' open' : ''}`,
      title: tr('projectSwitch'),
      onClick: () => setOpen(!open),
    }, [
      h(IdeFileIcon, { key: 'ic', lang: '', size: 15 }),
      h('span', { key: 'nm', className: 'iw-project-name' }, current),
      h('span', { key: 'c', className: 'iw-project-caret', 'aria-hidden': 'true' }),
    ]),
    open
      ? h('div', { key: 'menu', className: 'iw-project-menu' }, rows.map((row) => h('button', {
        key: row.path === '' ? '#follow' : row.path,
        type: 'button',
        className: row.path === state.rootPath ? 'iw-project-row active' : 'iw-project-row',
        title: row.detail === '' ? row.title : row.detail,
        onClick: () => {
          setOpen(false)
          if (typeof onSelectProject === 'function') onSelectProject(row.path)
        },
      }, [
        h('span', { key: 't', className: 'iw-project-row-title' }, row.title),
        row.detail === '' ? null : h('span', { key: 'p', className: 'iw-project-row-path' }, row.detail.replace(/^\/Users\/[^/]+/, '~')),
      ])))
      : null,
  ])
}

/** The toolbar. */
function IdeToolbar({ store, state, tr, projects, onSelectProject, onToggleSidebar, onBackToChat, onOpenChangelog, onOpenFeedback, treeOpen, onToggleTree }) {
  const treeShown = typeof treeOpen === 'boolean' ? treeOpen : state.treeVisible
  return h('div', { className: 'iw-toolbar' }, [
    h('button', {
      key: 'back-chat',
      type: 'button',
      className: 'iw-back-chat',
      ...ideShortcutTipAttributes(tr('backToChatHint'), 'back', state, tr),
      'aria-label': tr('backToChatHint'),
      onClick: () => {
        if (typeof onBackToChat === 'function') onBackToChat()
      },
    }, h(IdeWindowChatIcon, { size: 16 })),
    h(IdeProjectMenu, { key: 'project', store, state, projects, tr, onSelectProject }),
    // 工作区旁边的分支徽标：和 IDEA 一样，点开就能切分支、提交、推送、更新。
    h(IdeGitChip, { key: 'git', store, state, tr }),
    h('div', { key: 'history', className: 'iw-history' }, [
      h(IdeToolButton, {
        key: 'back',
        title: tr('navBack'),
        disabled: (state.historyBack ?? []).length === 0,
        onClick: () => store.goBack(),
      }, h(IdeArrowLeftIcon, { size: 15 })),
      h(IdeToolButton, {
        key: 'forward',
        title: tr('navForward'),
        disabled: (state.historyForward ?? []).length === 0,
        onClick: () => store.goForward(),
      }, h(IdeArrowRightIcon, { size: 15 })),
    ]),
    h('div', { key: 'gap', className: 'iw-spacer' }),
    h(IdeToolButton, {
      key: 'tree',
      title: treeShown ? tr('hideFiles') : tr('showFiles'),
      on: treeShown,
      onClick: () => {
        if (typeof onToggleTree === 'function') onToggleTree()
        else store.setTreeVisible(!state.treeVisible)
      },
    }, h(IdeTreeIcon, { size: 15 })),
    h(IdeToolButton, {
      key: 'live',
      title: state.watching ? tr('liveOn') : tr('liveOff'),
      on: state.watching,
      onClick: () => store.setWatching(!state.watching),
    }, [h(IdeLiveDot, { key: 'd', on: state.watching }), h('span', { key: 'l' }, tr('live'))]),
    h(IdeToolButton, {
      key: 'refresh',
      title: tr('refreshTree'),
      onClick: () => store.refreshAll(),
    }, h(IdeRefreshIcon, { size: 15 })),
    h(IdeToolButton, {
      key: 'search',
      title: ideShortcutTip(tr('shortcutSearchEverywhere'), 'palette', state, tr),
      onClick: () => store.setPaletteOpen(true),
    }, h(IdeSearchIcon, { size: 15 })),
    h(IdeToolButton, {
      key: 'jump',
      title: state.jumpEnabled === true ? tr('jumpOn') : tr('jumpOff'),
      on: state.jumpEnabled === true,
      onClick: () => store.setJumpEnabled(!state.jumpEnabled),
    }, h(IdeLinkIcon, { size: 15 })),
    h(IdeToolButton, {
      key: 'shell',
      title: tr('toggleNav'),
      onClick: onToggleSidebar,
    }, h(IdeSidebarIcon, { size: 15 })),
    // 变更日志紧挨反馈，两者都在最右侧，避免挤占项目名、分支、历史、搜索等主体功能。
    h(IdeToolButton, {
      key: 'changelog',
      title: tr('changelogTitle'),
      onClick: onOpenChangelog,
    }, [
      h(IdeMenuGlyph, { key: 'icon', kind: 'changelog', size: 15 }),
      h('span', { key: 'label' }, tr('changelogTitle')),
    ]),
    h(IdeToolButton, {
      key: 'feedback',
      title: tr('feedbackTitle'),
      onClick: onOpenFeedback,
    }, [
      h(IdeMenuGlyph, { key: 'icon', kind: 'feedback', size: 15 }),
      h('span', { key: 'label' }, tr('feedbackTitle')),
    ]),
  ])
}

/** The empty state shown while no file is open. */
function IdeEmptyEditor({ tr }) {
  return h('div', { className: 'iw-empty' }, [
    h('div', { key: 't', className: 'iw-empty-title' }, tr('title')),
    h('div', { key: 'h' }, tr('openTabHint')),
  ])
}

/** Opens the setup guide once per page load; closing it keeps it closed. */
let ideSetupDismissed = false

/**
 * The guide shown when the LSP seam is not mounted.
 *
 * Browsing works without a language server; navigating does not. The page used to
 * print two commands, which assumed the user had the repository checked out and
 * could tell which step failed on their own. It now hands over an install guide
 * written for an AI assistant: the user pastes it into any assistant (DSH's own
 * conversation included) and that one probes the machine, installs, and verifies.
 */
/**
 * 弹窗顶部的「检测结果」：DSH 侧三件套装没装、版本与 DSH 是否一致。
 *
 * 0.3.0 起 LSP 是可选组合，「装过语言服务器」不等于「DSH 侧挂上了」。只写
 * 「未就绪」会让人以为要重装语言服务器，所以把探测到的版本摆出来。
 */
function IdeSetupDetected(pipeline, tr) {
  if (pipeline === null || pipeline === undefined) return null
  const rows = Array.isArray(pipeline.packages) ? pipeline.packages : []
  const missingAll = rows.length > 0 && rows.every((row) => row.version === '')
  const warn = pipeline.stale === true || missingAll
  return h('div', { key: 'detected', className: `iw-setup-detected${warn ? ' warn' : ''}` }, [
    h('div', { key: 'title', className: 'iw-setup-detectedtitle' }, tr('setupDetectedTitle')),
    pipeline.dsh === ''
      ? h('div', { key: 'dsh', className: 'iw-setup-detecteddsh' }, tr('setupDetectedDshUnknown'))
      : h('div', { key: 'dsh', className: 'iw-setup-detecteddsh' }, tr('setupDetectedDsh', { version: pipeline.dsh })),
    h('ul', { key: 'list', className: 'iw-setup-detectedlist' }, rows.map((row) => h('li', { key: row.name }, [
      h('span', { key: 'n', className: 'iw-setup-detectedname' }, row.name),
      h('span', { key: 'v', className: 'iw-setup-detectedver' }, row.version === '' ? tr('setupDetectedMissing') : row.version),
    ]))),
    pipeline.stale === true
      ? h('p', { key: 'hint', className: 'iw-setup-detectedhint' }, tr('setupDetectedStale'))
      : missingAll
        ? h('p', { key: 'hint', className: 'iw-setup-detectedhint' }, tr('setupDetectedMissingAll'))
        : pipeline.mounted === true
          ? null
          : Array.isArray(pipeline.servers) && pipeline.servers.length === 0
            ? h('p', { key: 'hint', className: 'iw-setup-detectedhint' }, tr('setupDetectedNoServer'))
            : h('p', { key: 'hint', className: 'iw-setup-detectedhint' }, tr('setupDetectedRestart')),
  ])
}

function IdeSetupDialog({ tr, open, busy, still, onCheck, onClose, store, pipeline }) {
  // 结果就地显示在按钮下面：横幅在对话框背后，用户看不到。
  const [copyState, setCopyState] = useState('')
  // 剪贴板有可能「报成功但没写进去」（窗口没焦点时 execCommand 会这样），
  // 所以复制完再给一个「显示全文」的入口，任何环境都拿得到这段文字。
  const [showManual, setShowManual] = useState(false)
  // 第一步先选主语言：不是所有人都写 Java，默认塞一份 Java 引导会让人以为插件不支持别的语言。
  const [lang, setLang] = useState('')
  // 语言用下拉选择：语言多了以后全部摊开会把卡片撑得很长。
  const [langMenu, setLangMenu] = useState(null)
  const langButtonRef = React.useRef(null)
  React.useEffect(() => {
    if (langMenu === null) return undefined
    const close = () => setLangMenu(null)
    const onDown = (event) => {
      const hit = event.target?.closest?.('.iw-setup-menu, .iw-setup-select')
      if (hit !== null && hit !== undefined) return
      close()
    }
    const onKey = (event) => {
      if (event.key === 'Escape') close()
    }
    globalThis.addEventListener('pointerdown', onDown, true)
    globalThis.addEventListener('keydown', onKey, true)
    globalThis.addEventListener('scroll', close, true)
    globalThis.addEventListener('resize', close)
    return () => {
      globalThis.removeEventListener('pointerdown', onDown, true)
      globalThis.removeEventListener('keydown', onKey, true)
      globalThis.removeEventListener('scroll', close, true)
      globalThis.removeEventListener('resize', close)
    }
  }, [langMenu])
  // 管道包结果与更新状态：版本不一致时直接一键更新，不再把安装引导当主流程。
  const [pipelineNow, setPipelineNow] = useState(pipeline)
  const [pipelineUpdate, setPipelineUpdate] = useState({ busy: false, done: false, to: '', error: '', command: '', copied: false })
  const [langInstall, setLangInstall] = useState({ busy: false, done: false, error: '', command: '', copied: false })
  const [manualGuideOpen, setManualGuideOpen] = useState(false)
  const [guideFallback, setGuideFallback] = useState(false)
  React.useEffect(() => {
    setPipelineNow(pipeline)
    setPipelineUpdate({ busy: false, done: false, to: '', error: '', command: '', copied: false })
    setLangInstall({ busy: false, done: false, error: '', command: '', copied: false })
    setManualGuideOpen(false)
    setGuideFallback(false)
  }, [pipeline])
  if (open !== true) return null
  const updatable = ideLspPipelineUpdatable(pipelineNow)
  const aligned = ideLspPipelineAligned(pipelineNow)
  const hasServers = Array.isArray(pipelineNow?.servers) && pipelineNow.servers.length > 0
  const pipelineUpdating = updatable && pipelineUpdate.done !== true
  const entry = lang === '' || lang === 'java' || lang === 'other'
    ? undefined
    : IDE_LSP_SERVERS.find((item) => item.id === lang)
  const guide = lang === 'java'
    ? ideGuideText('navigation')
    : entry === undefined ? '' : ideLspGuide(entry, 'install', tr)
  const prefix = lang === 'java' ? tr('setupGuidePrefix') : tr('lspGuidePrefix')
  const pickLanguage = (id) => {
    setLang(id)
    setLangInstall({ busy: false, done: false, error: '', command: '', copied: false })
    setManualGuideOpen(false)
    setCopyState('')
    setShowManual(false)
  }
  const copyGuide = () => {
    if (guide === '') {
      setCopyState('failed')
      return
    }
    setCopyState(ideCopyToClipboard(`${prefix}\n\n${guide}`) ? 'done' : 'failed')
  }
  const langLabel = (id) => {
    if (id === 'java') return tr('setupLanguageJava')
    if (id === 'other') return tr('setupLanguageOther')
    const found = IDE_LSP_SERVERS.find((item) => item.id === id)
    return found === undefined ? id : found.languages
  }
  const toggleLangMenu = () => {
    if (langMenu !== null) {
      setLangMenu(null)
      return
    }
    const rect = langButtonRef.current?.getBoundingClientRect()
    if (rect === undefined) return
    // 下面放不下就往上弹：菜单 11 项约 330px，别让它探出视口。
    const estimate = 330
    const below = Math.round(rect.bottom + 4)
    const viewport = Number(globalThis.innerHeight) || 0
    setLangMenu({
      top: viewport > 0 && below + estimate > viewport ? Math.max(8, Math.round(rect.top - estimate - 4)) : below,
      left: Math.round(rect.left),
      width: Math.max(Math.round(rect.width), 280),
    })
  }
  const runPipelineUpdate = () => {
    if (pipelineUpdate.busy === true) return
    setPipelineUpdate({ busy: true, done: false, to: '', error: '', command: '', copied: false })
    void ideLspPipelineUpdateQuery().then((result) => {
      if (result.ok === true) {
        const value = result.value ?? {}
        const to = typeof value.dsh === 'string' && value.dsh !== '' ? value.dsh : String(pipelineNow?.dsh ?? '')
        const packages = Array.isArray(value.packages) ? value.packages : (pipelineNow?.packages ?? [])
        setPipelineNow((previous) => ({
          ...(previous ?? {}),
          packages,
          // 版本已对齐；mounted 仍是当前宿主进程的真实状态（重启后才会变）。
          stale: false,
        }))
        setPipelineUpdate({ busy: false, done: true, to, error: '', command: '', copied: false })
        return
      }
      setPipelineUpdate({
        busy: false,
        done: false,
        to: '',
        error: ideLspPipelineUpdateErrorText(result, tr),
        command: typeof result.command === 'string' ? result.command : '',
        copied: false,
      })
    })
  }
  const runLangInstall = () => {
    if (langInstall.busy === true || lang === '' || lang === 'other') return
    setLangInstall({ busy: true, done: false, error: '', command: '', copied: false })
    void ideLspInstallQuery(lang).then((result) => {
      if (result.ok === true) {
        const value = result.value ?? {}
        if (value.pipeline !== null && typeof value.pipeline === 'object') {
          setPipelineNow((previous) => ({
            ...(previous ?? {}),
            ...value.pipeline,
            servers: Array.isArray(value.servers)
              ? value.servers
              : Array.isArray(value.pipeline.servers) ? value.pipeline.servers : (previous?.servers ?? []),
          }))
        }
        setLangInstall({ busy: false, done: true, error: '', command: '', copied: false })
        setManualGuideOpen(false)
        return
      }
      setLangInstall({
        busy: false,
        done: false,
        error: ideLspInstallErrorText(result, tr),
        command: typeof result.command === 'string' ? result.command : '',
        copied: false,
      })
      // 安装失败时自动展开原来的复制安装引导，用户也可以再用「收起引导」收起。
      setManualGuideOpen(true)
    })
  }
  const chooser = h('div', { key: 'choose', className: 'iw-setup-choose' }, [
    h('div', { key: 't', className: 'iw-setup-choosetitle' }, tr('setupChooseLanguage')),
    h('p', { key: 'h', className: 'iw-setup-choosehint' }, tr('setupChooseLanguageHint')),
    h('button', {
      key: 's',
      ref: langButtonRef,
      type: 'button',
      className: 'iw-setup-select',
      'aria-haspopup': 'listbox',
      'aria-expanded': langMenu !== null,
      onClick: toggleLangMenu,
    }, [
      h('span', { key: 'v', className: 'iw-setup-select-value' },
        lang === '' ? tr('setupLanguagePlaceholder') : langLabel(lang)),
      h('span', { key: 'c', className: 'iw-setup-select-caret' }),
    ]),
  ])
  const langMenuNode = langMenu === null ? null : h('div', {
    key: 'langmenu',
    className: 'iw-setup-menu',
    role: 'listbox',
    style: { top: `${langMenu.top}px`, left: `${langMenu.left}px`, width: `${langMenu.width}px` },
  }, [
    h('button', {
      key: 'java',
      type: 'button',
      className: `iw-setup-option${lang === 'java' ? ' iw-setup-option--on' : ''}`,
      onClick: () => { pickLanguage('java'); setLangMenu(null) },
    }, tr('setupLanguageJava')),
    ...IDE_LSP_SERVERS.map((item) => h('button', {
      key: item.id,
      type: 'button',
      className: `iw-setup-option${lang === item.id ? ' iw-setup-option--on' : ''}`,
      onClick: () => { pickLanguage(item.id); setLangMenu(null) },
    }, item.languages)),
    h('button', {
      key: 'other',
      type: 'button',
      className: `iw-setup-option${lang === 'other' ? ' iw-setup-option--on' : ''}`,
      onClick: () => { pickLanguage('other'); setLangMenu(null) },
    }, tr('setupLanguageOther')),
  ])
  const steps = [
      // 按钮就放在第 1 步下面：用户读到「点下面的按钮」时手边就是它。
      h('li', { key: 's1' }, [
        tr('setupStepGuide'),
        h('div', { key: 'action', className: 'iw-setup-step-action' }, h('button', {
          key: 'guide',
          type: 'button',
          className: 'iw-btn primary',
          onClick: copyGuide,
        }, tr('setupCopyGuide'))),
        copyState === '' ? null : h('div', {
          key: 'status',
          className: `iw-setup-status${copyState === 'failed' ? ' failed' : ''}`,
          role: 'status',
        }, copyState === 'done' ? tr('setupGuideCopied') : tr('setupGuideFailed')),
        // 剪贴板不可用时至少让用户能选中全文手动复制，别只给一句「失败了」。
        copyState === 'done' && showManual !== true ? h('button', {
          key: 'show',
          type: 'button',
          className: 'iw-setup-linkish',
          onClick: () => setShowManual(true),
        }, tr('setupGuideShow')) : null,
        copyState === 'failed' || showManual === true ? h('textarea', {
          key: 'manual',
          className: 'iw-setup-manual',
          readOnly: true,
          rows: 6,
          value: `${prefix}\n\n${guide}`,
          onFocus: (event) => event.target.select(),
        }) : null,
      ]),
      h('li', { key: 's2' }, tr('setupStepRestart')),
  ]
  // 装的是什么放在步骤下面一行说明：安装细节复制出去的引导里都有，不必占一个编号。
  const serverNote = lang === 'java'
    ? h('p', { key: 'note', className: 'iw-setup-note' }, [
      tr('setupServerNoteJava'),
      h('a', {
        key: 'a',
        href: 'https://www.npmjs.com/package/dsh-lsp-java',
        target: '_blank',
        rel: 'noreferrer',
      }, 'npmjs.com/package/dsh-lsp-java'),
    ])
    : h('p', { key: 'note', className: 'iw-setup-note' },
      tr('setupServerNote', { server: entry?.server ?? '', license: entry?.license ?? '' }))
  // 有已装的管道包、但版本和当前 DSH 对不上：这张卡片的主操作就是更新它们。
  const pipelineBlock = updatable && pipelineUpdate.done !== true
    ? h('div', { key: 'pipeline', className: 'iw-setup-pipeline' }, [
      pipelineUpdate.error === '' ? null : h('div', {
        key: 'error',
        className: 'iw-setup-status failed',
        role: 'status',
      }, pipelineUpdate.error),
      pipelineUpdate.command === '' ? null : h('div', { key: 'cmd', className: 'iw-lsp-cmd' }, [
        h('code', { key: 'text', className: 'iw-lsp-cmd-text' }, pipelineUpdate.command),
        h('button', {
          key: 'copy',
          type: 'button',
          className: 'iw-btn',
          onClick: () => {
            const copied = ideCopyToClipboard(pipelineUpdate.command)
            setPipelineUpdate((previous) => ({ ...previous, copied }))
          },
        }, pipelineUpdate.copied === true ? tr('settingsLspCommandCopied') : tr('settingsLspCopyCommand')),
      ]),
      h('button', {
        key: 'fallback',
        type: 'button',
        className: 'iw-setup-linkish',
        onClick: () => setGuideFallback((previous) => !previous),
      }, guideFallback ? tr('setupPipelineGuideHide') : tr('setupPipelineGuideShow')),
    ])
    : null
  const pipelineDone = pipelineUpdate.done === true
    ? h('div', { key: 'pipeline-done', className: 'iw-setup-status success', role: 'status' },
      tr('setupPipelineUpdated', { version: pipelineUpdate.to }))
    : null
  const langInstallFailed = langInstall.error === ''
    ? null
    : h('div', { key: 'install-error', className: 'iw-setup-pipeline' }, [
      h('div', { key: 'error', className: 'iw-setup-status failed', role: 'status' }, langInstall.error),
      langInstall.command === '' ? null : h('div', { key: 'cmd', className: 'iw-lsp-cmd' }, [
        h('code', { key: 'text', className: 'iw-lsp-cmd-text' }, langInstall.command),
        h('button', {
          key: 'copy',
          type: 'button',
          className: 'iw-btn',
          onClick: () => {
            const copied = ideCopyToClipboard(langInstall.command)
            setLangInstall((previous) => ({ ...previous, copied }))
          },
        }, langInstall.copied === true ? tr('settingsLspCommandCopied') : tr('settingsLspCopyCommand')),
      ]),
    ])
  const langInstallDone = langInstall.done === true
    ? h('div', { key: 'install-done', className: 'iw-setup-status success', role: 'status' }, tr('lspInstallSuccess'))
    : null
  const showLanguageUI = langInstall.done !== true && (pipelineUpdating ? guideFallback : (!aligned || !hasServers))
  // 平时只展示一键安装 + 手动安装两个按钮；复制安装引导由「手动安装」展开，安装失败时自动展开。
  const showInstallGuide = showLanguageUI && lang !== '' && lang !== 'other' && (pipelineUpdating || manualGuideOpen)
  // 只有管道包过期时才用管道包文案；只缺语言服务时正文继续引导选主语言。
  const pipelineFlow = pipelineUpdating || pipelineUpdate.error !== ''
  return h('div', {
    key: 'backdrop',
    className: 'iw-setup-backdrop',
    onPointerDown: onClose,
  }, h('div', {
    key: 'card',
    className: 'iw-setup',
    role: 'dialog',
    'aria-modal': 'true',
    'aria-label': tr('setupTitle'),
    onPointerDown: (event) => event.stopPropagation(),
  }, [
    h('div', { key: 'title', className: 'iw-setup-title' }, tr('setupTitle')),
    h('div', { key: 'body', className: 'iw-setup-body' }, h('p', { key: 'p' }, tr(pipelineFlow ? 'setupBodyPipeline' : 'setupBody'))),
    IdeSetupDetected(pipelineNow, tr),
    pipelineBlock,
    pipelineDone,
    langInstallFailed,
    langInstallDone,
    showLanguageUI ? chooser : null,
    showLanguageUI && lang !== ''
      ? (lang === '' ? null
        : lang === 'other'
          ? h('p', { key: 'other', className: 'iw-setup-choosehint' }, tr('setupLanguageOtherHint'))
          : showInstallGuide
            ? h(React.Fragment, { key: 'guide' }, [
              h('ol', { key: 'steps', className: 'iw-setup-steps' }, steps),
              serverNote,
            ])
            : null)
      : null,
    still === true
      ? h('div', { key: 'still', className: 'iw-setup-still' }, tr('setupStill'))
      : null,
    h('div', { key: 'actions', className: 'iw-setup-actions' }, [
      h('button', {
        key: 'check',
        type: 'button',
        className: 'iw-btn',
        disabled: busy === true || pipelineUpdate.busy === true || langInstall.busy === true,
        onClick: onCheck,
      }, busy === true ? tr('setupChecking') : tr('setupRecheck')),
      h('button', {
        key: 'close',
        type: 'button',
        className: 'iw-btn',
        onClick: onClose,
      }, tr('setupClose')),
      // 主操作固定在右下角，并用 DSH 的实心主按钮样式，避免用户漏看这一行的小按钮。
      pipelineUpdating
        ? h('button', {
          key: 'pipeline-update',
          type: 'button',
          className: 'iw-btn iw-setup-cta',
          disabled: pipelineUpdate.busy === true || busy === true,
          'aria-busy': pipelineUpdate.busy === true ? 'true' : undefined,
          onClick: runPipelineUpdate,
        }, pipelineUpdate.busy === true ? tr('setupPipelineUpdating') : tr('setupPipelineUpdate'))
        : null,
      !pipelineUpdating && showLanguageUI && lang !== '' && lang !== 'other'
        ? h('button', {
          key: 'lang-manual',
          type: 'button',
          className: 'iw-btn',
          'aria-expanded': showInstallGuide ? 'true' : 'false',
          onClick: () => setManualGuideOpen((previous) => !previous),
        }, showInstallGuide ? tr('lspManualInstallHide') : tr('lspManualInstall'))
        : null,
      !pipelineUpdating && showLanguageUI && lang !== '' && lang !== 'other'
        ? h('button', {
          key: 'lang-install',
          type: 'button',
          className: 'iw-btn iw-setup-cta',
          disabled: langInstall.busy === true || busy === true,
          'aria-busy': langInstall.busy === true ? 'true' : undefined,
          onClick: runLangInstall,
        }, langInstall.busy === true ? tr('lspInstallBusy') : tr('lspInstallButton'))
        : null,
    ]),
    // 菜单渲染在卡片最后（fixed 定位），后出现才压得住前面的内容。
    langMenuNode,
  ]))
}

/** GitHub issue forms linked from the feedback dialog. */
const IDE_FEEDBACK_ISSUES_URL = 'https://github.com/simons-jiang/dsh-ide-window/issues'
const IDE_FEEDBACK_BUG_URL = `${IDE_FEEDBACK_ISSUES_URL}/new?template=bug_report.yml`
const IDE_FEEDBACK_IDEA_URL = `${IDE_FEEDBACK_ISSUES_URL}/new?template=feedback.yml`
const IDE_CHANGELOG_URL = 'https://github.com/simons-jiang/dsh-ide-window/blob/main/CHANGELOG.md'

/** A small chooser that sends bug reports and experience ideas to GitHub Issues. */
function IdeFeedbackDialog({ tr, open, onClose }) {
  useEffect(() => {
    if (open !== true) return undefined
    const onKey = (event) => {
      if (event.key === 'Escape') onClose()
    }
    globalThis.addEventListener('keydown', onKey)
    return () => globalThis.removeEventListener('keydown', onKey)
  }, [open, onClose])
  if (open !== true) return null

  const option = (key, href, title, hint) => h('a', {
    key,
    className: 'iw-feedback-option',
    href,
    target: '_blank',
    rel: 'noreferrer',
    onClick: onClose,
  }, [
    h('span', { key: 'copy', className: 'iw-feedback-optioncopy' }, [
      h('span', { key: 'title', className: 'iw-feedback-optiontitle' }, title),
      h('span', { key: 'hint', className: 'iw-feedback-optionhint' }, hint),
    ]),
    h('span', { key: 'arrow', className: 'iw-feedback-arrow', 'aria-hidden': 'true' }, '\u2197'),
  ])

  return h('div', {
    key: 'backdrop',
    className: 'iw-setup-backdrop',
    onPointerDown: onClose,
  }, h('div', {
    key: 'card',
    className: 'iw-setup iw-feedback',
    role: 'dialog',
    'aria-modal': 'true',
    'aria-label': tr('feedbackTitle'),
    onPointerDown: (event) => event.stopPropagation(),
  }, [
    h('div', { key: 'title', className: 'iw-setup-title' }, tr('feedbackTitle')),
    h('p', { key: 'intro', className: 'iw-feedback-intro' }, tr('feedbackIntro')),
    h('div', { key: 'options', className: 'iw-feedback-options' }, [
      option('bug', IDE_FEEDBACK_BUG_URL, tr('feedbackBugTitle'), tr('feedbackBugHint')),
      option('idea', IDE_FEEDBACK_IDEA_URL, tr('feedbackIdeaTitle'), tr('feedbackIdeaHint')),
    ]),
    h('div', { key: 'footer', className: 'iw-feedback-footer' }, [
      h('a', {
        key: 'existing',
        className: 'iw-feedback-existing',
        href: IDE_FEEDBACK_ISSUES_URL,
        target: '_blank',
        rel: 'noreferrer',
      }, tr('feedbackExisting')),
      h('button', {
        key: 'close',
        type: 'button',
        className: 'iw-btn',
        onClick: onClose,
      }, tr('feedbackClose')),
    ]),
  ]))
}

/** 变更日志弹窗：展示构建时内联的 CHANGELOG.md 正文。 */
function IdeChangelogDialog({ tr, open, onClose }) {
  useEffect(() => {
    if (open !== true) return undefined
    const onKey = (event) => {
      if (event.key === 'Escape') onClose()
    }
    globalThis.addEventListener('keydown', onKey)
    return () => globalThis.removeEventListener('keydown', onKey)
  }, [open, onClose])
  if (open !== true) return null

  return h('div', {
    key: 'backdrop',
    className: 'iw-setup-backdrop',
    onPointerDown: onClose,
  }, h('div', {
    key: 'card',
    className: 'iw-setup iw-changelog',
    role: 'dialog',
    'aria-modal': 'true',
    'aria-label': tr('changelogTitle'),
    onPointerDown: (event) => event.stopPropagation(),
  }, [
    h('div', { key: 'title', className: 'iw-setup-title' }, tr('changelogTitle')),
    h('div', { key: 'body', className: 'iw-changelog-body' }, h(IdeFloatMarkdown, { text: IDE_CHANGELOG, tr })),
    h('div', { key: 'footer', className: 'iw-changelog-footer' }, [
      h('a', {
        key: 'github',
        className: 'iw-feedback-existing',
        href: IDE_CHANGELOG_URL,
        target: '_blank',
        rel: 'noreferrer',
      }, tr('changelogGitHub')),
      h('button', {
        key: 'close',
        type: 'button',
        className: 'iw-btn',
        onClick: onClose,
      }, tr('changelogClose')),
    ]),
  ]))
}

/** The centre panel entry. */
/** How many times the panel body has rendered; a probe can read it. */
let idePanelRenders = 0

function IdePanel({ t, store, translate, onBackToChat, onToggleSidebar, onEnter, useSessions, useWorkspaces, navigate, paletteActions, onReferenceToChat, surface }) {
  const tr = ideTranslateOf({ t, translate })
  const actions = paletteActions ?? []
  // 右侧栏版：同一套代码页组件，但不接管中栏、不收起左导航，目录树与 Git
  // 窗口有自己独立的开关（默认收起）。
  const sidebar = surface === 'sidebar'

  // 所有弹层共用一套拖动：手柄在标题栏上，面板挂载时装一次、卸载时摘掉。
  useEffect(() => ideAttachDialogDrag(), [])

  // Escape closes whichever context menu is open. The menus are not focusable
  // (they are dismissed by a backdrop press), so the key has to be caught at the
  // window: pressing Escape with a menu open used to do nothing at all.
  useEffect(() => {
    const onKey = (event) => {
      if (event.key !== 'Escape') return
      const state = store.getState()
      if ((state.tabMenu ?? null) === null
        && (state.treeMenu ?? null) === null
        && (state.codeMenu ?? null) === null
        && (state.codeSymbolMenu ?? null) === null) return
      event.preventDefault()
      store.closeMenus?.()
    }
    globalThis.addEventListener('keydown', onKey, true)
    return () => globalThis.removeEventListener('keydown', onKey, true)
  }, [store])

  // Coming back to the window re-reads the active file: a commit changes git's
  // view of it without changing its bytes, so no change frame arrives.
  useEffect(() => {
    const onFocus = () => {
      store.reloadActive?.()
      void store.refreshVcs?.()
      // 外部编辑器或终端里可能刚切过分支/提交过，回到窗口时顺手读一次。
      void store.refreshGit?.()
    }
    globalThis.addEventListener('focus', onFocus)
    return () => globalThis.removeEventListener('focus', onFocus)
  }, [store])

  // The setup guide: one check when the workspace is entered, then on demand.
  const [setupOpen, setSetupOpen] = useState(false)
  const [setupBusy, setSetupBusy] = useState(false)
  const [setupStill, setSetupStill] = useState(false)
  // 宿主回报的三件套版本：弹窗据此说清「没装」还是「装了但版本不对」。
  const [setupPipeline, setSetupPipeline] = useState(null)
  const [feedbackOpen, setFeedbackOpen] = useState(false)
  const [changelogOpen, setChangelogOpen] = useState(false)
  useEffect(() => {
    let cancelled = false
    void ideDoctorQuery().then((found) => {
      if (found.ok === true && found.mavenRepo !== '') store.setMavenRepoDetected(found.mavenRepo, found.mavenRepoExists === true)
      if (found.ok === true && found.lspPipeline !== undefined) setSetupPipeline(found.lspPipeline)
      if (cancelled || found.ok !== true || found.lsp === true) return
      // 侧栏版只展示代码页：语言服务引导只在中栏工作区自动弹出，别盖住侧栏。
      if (!ideSetupDismissed && !sidebar) setSetupOpen(true)
    })
    return () => { cancelled = true }
  }, [])
  const checkSetup = () => {
    setSetupBusy(true)
    setSetupStill(false)
    void ideDoctorQuery().then((found) => {
      setSetupBusy(false)
      if (found.ok === true && found.lspPipeline !== undefined) setSetupPipeline(found.lspPipeline)
      if (found.ok === true && found.lsp === true) {
        setSetupOpen(false)
        store.setNotice(tr('setupReady'))
        return
      }
      setSetupOpen(true)
      setSetupStill(true)
    })
  }
  const closeSetup = () => {
    ideSetupDismissed = true
    setSetupOpen(false)
  }

  idePanelRenders += 1
  const state = useSyncExternalStore(store.subscribe, store.getState, store.getState)
  const tab = state.tabs.find((entry) => entry.path === state.activePath)
  const treeOpen = sidebar ? state.sidebarTreeVisible === true : state.treeVisible === true
  const toggleTree = () => {
    if (sidebar) store.setSidebarTreeVisible(!treeOpen)
    else store.setTreeVisible(!state.treeVisible)
  }

  // Second resolver: the panel asks the same two snapshots the tracker uses, so
  // a tracker that missed its pass cannot leave the panel blank. Both writers
  // compute the same values from the same sources, so they cannot disagree.
  const selectSessions = typeof useSessions === 'function' ? useSessions : () => undefined
  const selectWorkspaces = typeof useWorkspaces === 'function' ? useWorkspaces : () => undefined
  const sessions = selectSessions((snapshot) => snapshot)
  const workspaces = selectWorkspaces((snapshot) => snapshot)
  const resolved = ideResolveTarget(undefined, sessions, workspaces)

  // Every workspace the shell knows about, plus the Session-derived root, which
  // may not belong to a registered workspace yet.
  const projects = []
  const seenPaths = new Set()
  for (const item of Array.isArray(workspaces?.items) ? workspaces.items : []) {
    const path = typeof item?.path === 'string' ? item.path.replace(/\/+$/, '') : ''
    if (path === '' || seenPaths.has(path)) continue
    seenPaths.add(path)
    projects.push({ path, title: typeof item?.title === 'string' && item.title !== '' ? item.title : ideBasename(path) })
  }
  const resolvedRoot = typeof resolved.root === 'string' ? resolved.root.replace(/\/+$/, '') : ''
  if (resolvedRoot !== '' && !seenPaths.has(resolvedRoot)) {
    projects.unshift({ path: resolvedRoot, title: ideBasename(resolvedRoot) })
  }

  const workspaceItems = Array.isArray(workspaces?.items) ? workspaces.items : []
  const sessionOfProject = (path) => {
    if (path === '') return undefined
    const item = workspaceItems.find((entry) => typeof entry?.path === 'string'
      && entry.path.replace(/\/+$/, '') === path)
    const ids = Array.isArray(item?.sessionIds) ? item.sessionIds : []
    return typeof ids[0] === 'string' ? ids[0] : undefined
  }

  // The Session decides which workspace the panel shows. Opening the panel from
  // a conversation therefore lands in that conversation's project, every time.
  // A root change is applied with its Session in one patch: doing it in two
  // steps reloaded the old tabs out of scope and flashed a red error. The
  // current root is read, not subscribed: a manual project switch must not be
  // reverted by this effect re-running on its own patch.
  useEffect(() => {
    if (typeof resolved.sessionId === 'string') {
      if (resolvedRoot !== '' && store.getState().rootPath !== resolvedRoot) {
        store.enterProject(resolvedRoot, resolved.sessionId)
        return
      }
      store.rememberSession(resolved.sessionId)
      return
    }
    if (resolvedRoot !== '') store.setRoot(resolvedRoot)
  }, [resolved.sessionId, resolvedRoot, store])

  /** Switch projects: adopt a Session of that workspace first, then re-root. */
  const selectProject = (path) => {
    const sessionId = sessionOfProject(path)
    if (sessionId === undefined) {
      store.setNotice(tr('projectNoSession'))
      return
    }
    store.enterProject(path, sessionId)
  }

  // Mouse side buttons are the usual back/forward gesture; Chromium would take
  // them as history navigation, so both edges are claimed for the code history.
  useEffect(() => {
    // Only `auxclick` performs the step. `mousedown`/`mouseup` merely suppress
    // the browser's own history navigation, otherwise one press would walk the
    // history three times.
    const isSideButton = (event) => event.button === 3 || event.button === 4
    const suppress = (event) => {
      if (!isSideButton(event)) return
      event.preventDefault()
      event.stopPropagation()
    }
    const onAuxClick = (event) => {
      if (!isSideButton(event)) return
      event.preventDefault()
      event.stopPropagation()
      if (event.button === 3) store.goBack()
      else store.goForward()
    }
    globalThis.addEventListener('mousedown', suppress, true)
    globalThis.addEventListener('mouseup', suppress, true)
    globalThis.addEventListener('auxclick', onAuxClick, true)
    return () => {
      globalThis.removeEventListener('mousedown', suppress, true)
      globalThis.removeEventListener('mouseup', suppress, true)
      globalThis.removeEventListener('auxclick', onAuxClick, true)
    }
  }, [store])

  // Coming back to the window is a reliable moment to re-read open files: an
  // external editor may have saved while this page was in the background.
  useEffect(() => {
    let timer
    const refreshSoon = () => {
      if (timer !== undefined) clearTimeout(timer)
      timer = setTimeout(() => { timer = undefined; store.refreshTabs() }, 200)
    }
    const onVisible = () => { if (document.visibilityState === 'visible') refreshSoon() }
    globalThis.addEventListener('focus', refreshSoon)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      if (timer !== undefined) clearTimeout(timer)
      globalThis.removeEventListener('focus', refreshSoon)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [store])

  // Selecting this panel is what starts the mode: the navigation column folds
  // away and the conversation floats over the panel. Unmounting reverses both.
  useEffect(() => {
    if (typeof onEnter !== 'function') return undefined
    return onEnter()
  }, [onEnter])

  const missing = state.sessionId === null
    ? `session=${state.sessionId === null ? 'none' : state.sessionId} root=${state.rootPath === '' ? 'none' : state.rootPath} remote=${state.remoteReady === true ? 'ready' : 'waiting'}`
    : undefined

  let content
  if (state.sessionId === null || state.rootPath === '') {
    content = h('div', { className: 'iw-empty' }, [
      h('div', { key: 't', className: 'iw-empty-title' }, tr('noWorkspace')),
      h('div', { key: 'h' }, tr('noWorkspaceHint')),
      h('button', {
        key: 'retry',
        type: 'button',
        className: 'iw-btn primary',
        onClick: () => store.retryResolve(),
      }, tr('reload')),
      h('div', {
        key: 'diag',
        style: { marginTop: '10px', fontSize: '11px', opacity: 0.65, fontFamily: 'ui-monospace, monospace' },
      }, missing ?? ''),
    ])
  } else if (tab === undefined) {
    content = h(IdeEmptyEditor, { key: 'empty', tr })
  } else if (tab.status === 'error') {
    content = h('div', { className: 'iw-empty' }, [
      h('div', { key: 't', className: 'iw-empty-title' }, tr('fileNotText')),
      h('div', { key: 'e' }, `${tr('errorPrefix')}${tab.error}`),
      h('button', {
        key: 'r',
        type: 'button',
        className: 'iw-btn primary',
        onClick: () => store.openFile(tab.path),
      }, tr('reload')),
    ])
  } else {
    content = h(IdeCodeView, { key: `code:${tab.path}`, tab, tr, store, navigate })
  }

  const noticeTone = state.noticeTone === 'success' || state.noticeTone === 'warning' || state.noticeTone === 'error'
    ? state.noticeTone
    : 'info'
  const notice = state.liveNotice === ''
    ? null
    : h('div', {
      key: `notice:${state.noticeSeq ?? 0}`,
      className: `iw-toast iw-toast--${noticeTone}`,
      role: noticeTone === 'error' ? 'alert' : 'status',
      onClick: () => store.setNotice(''),
    }, [
      h('span', { key: 'icon', className: 'iw-toast-icon', 'aria-hidden': 'true' },
        noticeTone === 'success' ? '\u2713' : (noticeTone === 'warning' ? '!' : (noticeTone === 'error' ? '\u2715' : 'i'))),
      h('span', { key: 'text', className: 'iw-toast-text' }, state.liveNotice),
    ])

  /** Clipboard write plus the notice DSH shows for a copied value. */
  const copyText = (text) => {
    const clip = globalThis.navigator?.clipboard
    if (clip !== undefined && typeof clip.writeText === 'function') {
      void clip.writeText(text).catch(() => undefined)
    }
    store.setNotice(`${tr('tabMenuCopied')}: ${text}`)
  }

  // The palette is one stylesheet link, so it is applied here rather than in each
  // component: a theme change swaps the file and every rule follows it.
  ideUseTheme(ideIsThemeId(state.theme) ? state.theme : '')
  const codeSize = Number.isFinite(state.codeFontSize) ? state.codeFontSize : 12.5
  const codeLineHeight = Number.isFinite(state.codeLineHeight) ? state.codeLineHeight : IDE_CODE_LINE_HEIGHT_DEFAULT
  const codeFontFamily = typeof state.codeFontFamily === 'string' ? state.codeFontFamily : ''
  const treeSize = Number.isFinite(state.treeFontSize) ? state.treeFontSize : 14.5
  // 侧栏版使用自己的 Git 窗口开关：默认收起，关闭按钮也只关侧栏这一页。
  const gitWindowState = sidebar
    ? { ...state, gitWindowOpen: state.sidebarGitWindowOpen === true }
    : state
  return h('div', {
    className: sidebar ? 'iw-root iw-root--sidebar' : 'iw-root',
    // The shared palette attribute: the theme stylesheet targets this, so any
    // plugin that sets it on its own root gets the same colours.
    'data-dsh-theme': ideIsThemeId(state.theme) ? state.theme : undefined,
    // The editor and the tree share one typographic scale, set in Settings.
    style: {
      '--iw-font-mono': ideFontStack(codeFontFamily),
      '--iw-code-font-size': `${codeSize}px`,
      '--iw-code-line-height': `${ideCodeLineHeightPx(codeSize, codeLineHeight)}px`,
      '--iw-tree-font-size': `${treeSize}px`,
      '--iw-row-height': `${Math.round(treeSize * 1.86)}px`,
    },
  }, [
    h(IdeStyles, { key: 'style' }),
    h(IdeToolbar, { key: 'toolbar', store, state, tr, projects, onSelectProject: selectProject, onToggleSidebar, onBackToChat, onOpenChangelog: () => setChangelogOpen(true), onOpenFeedback: () => setFeedbackOpen(true), treeOpen, onToggleTree: toggleTree }),
    h('div', { key: 'toasts', className: 'iw-toast-layer', 'aria-live': 'polite' }, notice),
    state.themeMenu === true
      ? h(IdeThemePopup, { key: 'themepopup', store, themeId: ideIsThemeId(state.theme) ? state.theme : '', tr })
      : null,

    h(IdeTreeMenu, {
      key: 'treemenu',
      store,
      state,
      tr,
      onReferenceToChat,
    }),
    h(IdeDataWindowEnvPicker, {
      key: 'envpicker',
      store,
      state,
      tr,
    }),
    h(IdeGutterMenu, {
      key: 'guttermenu',
      store,
      state,
      tr,
    }),
    h(IdeSymbolMenu, {
      key: 'symbolmenu',
      store,
      state,
      tr,
      copy: copyText,
      onReferenceToChat,
    }),
    h(IdeTabMenu, {
      key: 'tabmenu',
      store,
      state,
      tr,
      copy: copyText,
    }),
    h(IdeSetupDialog, {
      key: 'setup',
      tr,
      store,
      open: setupOpen,
      busy: setupBusy,
      still: setupStill,
      pipeline: setupPipeline,
      onCheck: checkSetup,
      onClose: closeSetup,
    }),
    h(IdeLspPromptDialog, {
      key: 'lspprompt',
      tr,
      store,
      state,
      onClose: () => store.setLspPrompt(null),
    }),
    h(IdeFeedbackDialog, {
      key: 'feedback',
      tr,
      open: feedbackOpen,
      onClose: () => setFeedbackOpen(false),
    }),
    h(IdeChangelogDialog, {
      key: 'changelog',
      tr,
      open: changelogOpen,
      onClose: () => setChangelogOpen(false),
    }),
    h('div', { key: 'workarea', className: 'iw-workarea' }, [
      h('div', { key: 'body', className: 'iw-body' }, [
        treeOpen ? h(IdeTree, { key: 'tree', store, state, tr }) : null,
        treeOpen ? h(IdeResizer, { key: 'resize', store, state, tr }) : null,
        h('div', { key: 'editor', className: 'iw-editor' }, [
          h(IdeTabStrip, { key: 'tabs', store, state, tr, onBackToChat }),
          tab === undefined
            ? null
            : h(IdeCrumbs, {
              key: 'crumbs',
              // A jar tab has no workspace path: show where it really came from.
              path: tab.kind === 'jar' ? `${tab.dir}/${tab.name}` : tab.path,
            }),
          content,
        ]),
      ]),
      h(IdeGitWindowSlot, {
        key: 'gitwindow',
        store,
        state: gitWindowState,
        tr,
        onCloseGitWindow: sidebar ? () => store.setSidebarGitWindowOpen(false) : undefined,
      }),
    ]),
    h(IdeStatusBar, { key: 'status', store, state, tab, tr }),
    state.paletteOpen
      ? h(IdePalette, {
        key: 'palette',
        store,
        tr,
        actions,
        onClose: () => store.setPaletteOpen(false),
      })
      : null,
  ])
}
