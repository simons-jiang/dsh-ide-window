/**
 * 语言服务目录：设置页里「语言服务」那一段，以及「点了没有服务的语言」时的引导。
 *
 * 每个条目描述「一个服务器能覆盖的语言」：许可、启动方式、扩展名映射，以及
 * 接线用的 `servers` 片段。通用安装/卸载引导来自 `docs/guides/lsp-install.md`
 * 与 `docs/guides/lsp-remove.md`；PHP 走自己的 `lsp-php-install.md`（都是构建时
 * 内联成 `IDE_GUIDES`），这里只做占位符替换——
 * 引导是给 AI 读的，必须能独立完成「装包 → 改 cordis.patch.yml → 重启 DSH」。
 */
const IDE_LSP_SERVERS = [
  {
    id: 'php',
    languages: 'PHP',
    langs: ['php'],
    server: 'dsh-lsp-php',
    license: 'MIT',
    start: 'dsh-lsp-php --stdio',
    install: 'npm install -g dsh-lsp-php',
    remove: 'npm uninstall -g dsh-lsp-php',
    probe: 'npm ls -g dsh-lsp-php --depth=0',
    exts: '.php .phtml',
    extHint: '.php',
    bin: 'dsh-lsp-php',
    yaml: [
      'php:',
      '  command: <node>',
      "  args: ['<prefix>/dsh-lsp-php/bin/dsh-lsp-php.mjs', '--stdio']",
      '  extensionToLanguage:',
      "    '.php': php",
      "    '.phtml': php",
    ].join('\n'),
    guide: 'lsp-php-install',
    noteKey: 'lspNotePhp',
  },
  {
    id: 'typescript',
    languages: 'TypeScript / JavaScript',
    langs: ['ts', 'js'],
    server: 'typescript-language-server',
    license: 'Apache-2.0',
    start: 'typescript-language-server --stdio',
    install: 'npm install -g typescript@6 typescript-language-server',
    remove: 'npm uninstall -g typescript typescript-language-server',
    probe: 'typescript-language-server --version && tsc --version',
    exts: '.ts .tsx .js .jsx .mjs .cjs',
    extHint: '.ts / .tsx / .js',
    bin: 'typescript-language-server',
    yaml: [
      'typescript:',
      '  command: <node>',
      "  args: ['<prefix>/typescript-language-server/lib/cli.mjs', '--stdio']",
      '  initializationOptions:',
      '    tsserver:',
      "      path: '<prefix>/typescript/lib/tsserver.js'",
      '  extensionToLanguage:',
      "    '.ts': typescript",
      "    '.tsx': typescriptreact",
      "    '.js': javascript",
      "    '.jsx': javascriptreact",
      "    '.mjs': javascript",
      "    '.cjs': javascript",
    ].join('\n'),
    noteKey: 'lspNoteTypescript',
  },
  {
    id: 'kotlin',
    languages: 'Kotlin',
    langs: ['kotlin'],
    server: 'dsh-lsp-kotlin',
    license: 'MIT',
    start: 'dsh-lsp-kotlin --stdio',
    install: 'npm install -g dsh-lsp-kotlin',
    remove: 'npm uninstall -g dsh-lsp-kotlin',
    probe: 'npm ls -g dsh-lsp-kotlin --depth=0',
    exts: '.kt .kts',
    extHint: '.kt / .kts',
    bin: 'dsh-lsp-kotlin',
    yaml: [
      'kotlin:',
      '  command: <node>',
      "  args: ['<prefix>/dsh-lsp-kotlin/bin/dsh-lsp-kotlin.mjs', '--stdio']",
      '  extensionToLanguage:',
      "    '.kt': kotlin",
      "    '.kts': kotlin",
    ].join('\n'),
    noteKey: 'lspNoteKotlin',
  },
  {
    id: 'python',
    languages: 'Python',
    langs: ['py'],
    server: 'pyright',
    license: 'MIT',
    start: 'pyright-langserver --stdio',
    install: 'npm install -g pyright',
    remove: 'npm uninstall -g pyright',
    probe: 'pyright --version',
    exts: '.py .pyi',
    extHint: '.py',
    bin: 'pyright-langserver',
    yaml: [
      'python:',
      '  command: <node>',
      "  args: ['<prefix>/pyright/dist/pyright-langserver.js', '--stdio']",
      '  extensionToLanguage:',
      "    '.py': python",
      "    '.pyi': python",
    ].join('\n'),
    noteKey: 'lspNotePython',
  },
  {
    id: 'go',
    languages: 'Go',
    langs: ['go'],
    server: 'gopls',
    license: 'BSD-3-Clause',
    start: 'gopls',
    install: 'go install golang.org/x/tools/gopls@latest',
    remove: 'rm -f "$(go env GOPATH)/bin/gopls"',
    probe: 'gopls version',
    exts: '.go',
    extHint: '.go',
    bin: 'gopls',
    yaml: [
      'go:',
      '  command: gopls',
      '  args: []',
      '  extensionToLanguage:',
      "    '.go': go",
    ].join('\n'),
    noteKey: 'lspNoteGo',
  },
  {
    id: 'cpp',
    languages: 'C / C++',
    langs: ['c', 'cpp'],
    server: 'clangd',
    license: 'Apache-2.0 (LLVM exception)',
    start: 'clangd --background-index',
    installKey: 'lspInstallCpp',
    removeKey: 'lspRemoveCpp',
    probe: 'clangd --version',
    exts: '.c .h .cpp .cc .cxx .hpp',
    extHint: '.c / .cpp',
    bin: 'clangd',
    yaml: [
      'cpp:',
      '  command: clangd',
      "  args: ['--background-index']",
      '  extensionToLanguage:',
      "    '.c': c",
      "    '.h': c",
      "    '.cpp': cpp",
      "    '.cc': cpp",
      "    '.cxx': cpp",
      "    '.hpp': cpp",
    ].join('\n'),
    noteKey: 'lspNoteCpp',
  },
  {
    id: 'shell',
    languages: 'Shell',
    langs: ['sh'],
    server: 'bash-language-server',
    license: 'MIT',
    start: 'bash-language-server start',
    install: 'npm install -g bash-language-server',
    remove: 'npm uninstall -g bash-language-server',
    probe: 'bash-language-server --version',
    exts: '.sh .bash .zsh',
    extHint: '.sh',
    bin: 'bash-language-server',
    yaml: [
      'shell:',
      '  command: <node>',
      "  args: ['<prefix>/bash-language-server/out/server.js', '--stdio']",
      '  extensionToLanguage:',
      "    '.sh': shellscript",
      "    '.bash': shellscript",
      "    '.zsh': shellscript",
    ].join('\n'),
    noteKey: 'lspNoteShell',
  },
  {
    id: 'sql',
    languages: 'SQL',
    langs: ['sql'],
    server: 'sqls',
    license: 'MIT',
    start: 'sqls',
    install: 'go install github.com/sqls-server/sqls@latest',
    remove: 'rm -f "$(go env GOPATH)/bin/sqls"',
    probe: 'sqls --version',
    exts: '.sql',
    extHint: '.sql',
    bin: 'sqls',
    yaml: [
      'sql:',
      '  command: sqls',
      '  args: []',
      '  extensionToLanguage:',
      "    '.sql': sql",
    ].join('\n'),
    noteKey: 'lspNoteSql',
  },
  {
    id: 'data',
    languages: 'JSON / HTML / CSS',
    langs: ['json', 'html', 'css'],
    server: 'vscode-langservers-extracted',
    license: 'MIT',
    start: 'vscode-json-language-server --stdio',
    install: 'npm install -g vscode-langservers-extracted',
    remove: 'npm uninstall -g vscode-langservers-extracted',
    probe: 'vscode-json-language-server --version',
    exts: '.json .jsonc .html .htm .css .scss .less',
    extHint: '.json / .html / .css',
    bin: 'vscode-json-language-server',
    serverIds: ['json', 'html', 'css'],
    yaml: [
      'json:',
      '  command: <node>',
      "  args: ['<prefix>/vscode-langservers-extracted/bin/vscode-json-language-server', '--stdio']",
      '  extensionToLanguage:',
      "    '.json': json",
      "    '.jsonc': jsonc",
      'html:',
      '  command: <node>',
      "  args: ['<prefix>/vscode-langservers-extracted/bin/vscode-html-language-server', '--stdio']",
      '  extensionToLanguage:',
      "    '.html': html",
      "    '.htm': html",
      'css:',
      '  command: <node>',
      "  args: ['<prefix>/vscode-langservers-extracted/bin/vscode-css-language-server', '--stdio']",
      '  extensionToLanguage:',
      "    '.css': css",
      "    '.scss': scss",
      "    '.less': less",
    ].join('\n'),
    noteKey: 'lspNoteData',
  },
]

/** 用一个语言 id 找它对应的服务器条目。 */
function ideLspServerOfLang(lang) {
  if (typeof lang !== 'string' || lang === '') return undefined
  return IDE_LSP_SERVERS.find((entry) => entry.langs.includes(lang))
}

/**
 * 这次失败是不是「没有服务器处理这个扩展名」。
 *
 * 宿主把 `LspError` 的 code 原样透传：整个 seam 没挂载是 `lsp-unavailable`
 * （引导页负责），而「有 seam、但没 provider 接这个文件」是 `LSP_UNAVAILABLE`，
 * 后者的 message 以 `no LSP provider handles` 开头。browse 只回传 code 字符串，
 * 没有 message，这时按 code 认。
 */
function ideLspNoProvider(failure) {
  // browse 把多次失败折成一行文字（`LSP_UNAVAILABLE — …`），跳转失败则是
  // 一个带 code/detail 的 Error：两种形状都要认。
  if (typeof failure === 'string') return /^LSP_UNAVAILABLE\b/.test(failure)
  const code = typeof failure?.code === 'string' ? failure.code : ''
  if (code !== 'LSP_UNAVAILABLE') return false
  const detail = String(failure?.detail ?? failure?.message ?? '')
  return detail === '' || /no LSP provider/i.test(detail)
}

/**
 * 把一次「没有服务」的失败变成设置引导：记下状态并返回条目。
 *
 * 只对目录里有的语言返回条目；其它语言维持原来的提示（不假装支持）。
 */
function ideLspSetupHint(store, path, failure) {
  if (!ideLspNoProvider(failure)) return undefined
  const lang = ideLangOf(path)
  const entry = ideLspServerOfLang(lang)
  if (entry === undefined) return undefined
  if (store !== undefined) store.setLspKnown(lang, 'missing')
  return entry
}

/**
 * 条目里随语言变化的字段。
 *
 * 命令、扩展名这类是技术标识，两种语言一样；说明与按系统写的安装步骤是给人读
 * 的文案，放在字典里（`noteKey` / `installKey` / `removeKey`），随 DSH 的语言
 * 设置切换。
 */
function ideLspGuideField(entry, field, translate) {
  const key = entry[`${field}Key`]
  if (typeof entry[field] === 'string') return entry[field]
  if (typeof key === 'string') return translate(key)
  return ''
}

/** 引导占位符替换：<node>/<prefix> 用文字说明，不让 AI 照着占位符原样抄。 */
function ideLspGuide(entry, action, tr) {
  const translate = typeof tr === 'function' ? tr : (key) => key
  const guideId = action === 'install' && typeof entry.guide === 'string'
    ? entry.guide
    : (action === 'remove' ? 'lsp-remove' : 'lsp-install')
  const template = ideGuideText(guideId)
  if (template === '') return ''
  const serverId = (entry.serverIds ?? [entry.id]).join(translate('lspServerIdJoin'))
  return template
    .replaceAll('{{LANGUAGE}}', entry.languages)
    .replaceAll('{{SERVER}}', entry.server)
    .replaceAll('{{LICENSE}}', entry.license)
    .replaceAll('{{START}}', entry.start)
    .replaceAll('{{INSTALL}}', ideLspGuideField(entry, 'install', translate))
    .replaceAll('{{REMOVE}}', ideLspGuideField(entry, 'remove', translate))
    .replaceAll('{{PROBE}}', entry.probe)
    .replaceAll('{{BIN}}', entry.bin)
    .replaceAll('{{EXTS}}', entry.exts)
    .replaceAll('{{EXT_HINT}}', entry.extHint)
    .replaceAll('{{SERVER_ID}}', serverId)
    // `<prefix>` 是 npm 的**包目录**（`npm root -g`），不是 `npm prefix -g`：
    // 写成「全局前缀」会让 AI 拼出 `<prefix>/xxx` 这种少一层 lib/node_modules 的路径。
    .replaceAll('{{SERVER_YAML}}', entry.yaml
      .replaceAll('<node>', translate('lspPlaceholderNode'))
      .replaceAll('<prefix>', translate('lspPlaceholderPrefix')))
    .replaceAll('{{NOTE}}', ideLspGuideField(entry, 'note', translate))
}

/**
 * 条目在设置页的状态。
 *
 * 两个来源，缺一不可：
 *  - `known`：真实查询学来的（`ok` 查通过、`missing` 宿主说没人接这个扩展名）；
 *  - `detected`：宿主对命令做的文件系统检查（`found`），回答「装了没」。
 *
 * 优先级按「用户下一步该做什么」排：已经能用（ok）> 命令不在（absent，去装）
 * > 装了但 DSH 没接（missing，去改配置）> 命令在、还没查过（installed）
 * > 什么都不知道（''）。
 */
function ideLspStateOf(entry, known, detected) {
  const states = entry.langs.map((lang) => (known ?? {})[lang]).filter((value) => value !== undefined)
  if (states.includes('ok')) return 'ok'
  const probe = (detected ?? {})[entry.id]
  const found = probe !== undefined && typeof probe.found === 'boolean' ? probe.found : undefined
  if (found === false) return 'absent'
  if (states.length > 0 && states.every((value) => value === 'missing')) return 'missing'
  if (found === true) return 'installed'
  return ''
}

/** 问宿主：本机装的 dsh-lsp-java 是哪个版本、npm 上最新是哪个；`update` 会就地升级。 */
async function ideLspUpdateQuery(action) {
  const base = typeof document !== 'undefined' && typeof document.baseURI === 'string'
    ? document.baseURI
    : 'http://dsh.internal/'
  try {
    const response = await fetch(new URL('dsh-ide/lsp-update', base).href, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(ideSessionBody({ action })),
    })
    const parsed = await response.json().catch(() => null)
    if (parsed === null) return { ok: false, error: `http-${response.status}` }
    if (parsed.ok !== true) {
      return {
        ok: false,
        error: parsed.error?.message ?? parsed.error?.code ?? 'failed',
        // 宿主回的是语言无关的诊断信息；按 code 在界面上翻成当前语言。
        code: typeof parsed.error?.code === 'string' ? parsed.error.code : '',
        details: parsed.error?.details ?? {},
        // 升级失败时宿主会把实际执行的命令带回来，界面要能让用户直接复制。
        command: typeof parsed.error?.command === 'string' ? parsed.error.command : '',
      }
    }
    return { ok: true, value: parsed.value ?? {} }
  } catch (error) {
    return { ok: false, error: error instanceof Error && error.message === 'network' ? 'network' : 'network' }
  }
}

/**
 * 问宿主：这些语言服务器的命令在本机装了没。
 *
 * 只查 PATH（外加几个常见的全局 bin 目录），不执行任何命令——一执行就等于
 * 把服务器拉起来建索引，那不是「检测」该干的事。
 */
async function ideLspDetectQuery(entries) {
  const base = typeof document !== 'undefined' && typeof document.baseURI === 'string'
    ? document.baseURI
    : 'http://dsh.internal/'
  const bins = (Array.isArray(entries) ? entries : [])
    .filter((entry) => typeof entry?.bin === 'string' && entry.bin !== '')
    .map((entry) => ({ id: entry.id, bin: entry.bin }))
  if (bins.length === 0) return { ok: true, value: {} }
  try {
    const response = await fetch(new URL('dsh-ide/lsp-detect', base).href, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(ideSessionBody({ bins })),
    })
    const parsed = await response.json().catch(() => null)
    if (parsed === null) return { ok: false, error: `http-${response.status}` }
    if (parsed.ok !== true) return { ok: false, error: parsed.error?.code ?? 'failed' }
    const results = {}
    for (const row of parsed.value?.results ?? []) {
      if (typeof row?.id !== 'string') continue
      results[row.id] = { found: row.found === true, path: typeof row.path === 'string' ? row.path : '' }
    }
    return { ok: true, value: results }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : 'network' }
  }
}

/**
 * 宿主失败码 → 当前语言的说明。
 *
 * 存的是 code 而不是句子，同一个失败在中英文界面都能读；未知的 code 用宿主原文。
 */
function ideLspUpdateErrorText(result, tr) {
  if (result?.code === 'lsp-not-installed') return tr('settingsLspNotInstalled')
  if (result?.code === 'lsp-update-stale') {
    return tr('settingsLspUpdateStale', {
      to: String(result.details?.to ?? ''),
      latest: String(result.details?.latest ?? ''),
    })
  }
  return String(result?.error ?? 'failed')
}

/** 版本行的文字：已装 → 最新 / 已是最新 / 未安装。 */
function ideLspUpdateText(status, tr) {
  if (status === null || status === undefined) return tr('settingsLspUnknown')
  if (status.installed === '') return tr('settingsLspMissing')
  if (status.latest === '') return tr('settingsLspVersionNote', { version: status.installed, note: tr('settingsLspNoNetwork') })
  if (status.updateAvailable === true) return `${status.installed} → ${status.latest}`
  return tr('settingsLspVersionNote', { version: status.installed, note: tr('settingsLspLatest') })
}

/**
 * 进入工作区时发现新版本后，贴在窗口右上角的更新提示。
 *
 * 挂载点在 `shell.overlay`，不能放进代码工作区的 `.iw-root`——面板会裁掉
 * 自己的子元素，而且只占中栏。点击主区域直接打开 设置 → 代码工作区 → 语言服务。
 */
function IdeLspUpdateToast(props) {
  const { store, onOpenLspSettings } = props
  const tr = ideTranslateOf(props)
  const state = useSyncExternalStore(store.subscribe, store.getState, store.getState)
  const [updateState, setUpdateState] = React.useState({ busy: false, updatedTo: '', error: '' })
  const notice = state.lspUpdateNotice
  React.useEffect(() => {
    setUpdateState({ busy: false, updatedTo: '', error: '' })
  }, [notice?.installed, notice?.latest])
  if (notice === null || notice === undefined) return null
  const installed = String(notice.installed ?? '')
  const latest = String(notice.latest ?? '')
  const updated = updateState.updatedTo !== ''
  const dismiss = () => {
    if (updateState.busy) return
    store.setLspUpdateNotice(null)
  }
  const runUpdate = async () => {
    if (updateState.busy || updated) return
    setUpdateState({ busy: true, updatedTo: '', error: '' })
    const result = await ideLspUpdateQuery('update')
    if (result?.ok === true) {
      const to = typeof result.value?.to === 'string' && result.value.to !== '' ? result.value.to : latest
      setUpdateState({ busy: false, updatedTo: to, error: '' })
      return
    }
    setUpdateState({ busy: false, updatedTo: '', error: ideLspUpdateErrorText(result, tr) })
  }
  return h('div', {
    key: 'lsp-update-toast',
    className: 'iw-lsp-update-toast',
    role: 'status',
    'aria-busy': updateState.busy ? 'true' : undefined,
    'data-dsh-theme': ideIsThemeId(state.theme) ? state.theme : undefined,
  }, [
    h('div', { key: 'head', className: 'iw-lsp-update-head' }, [
      h('button', {
        key: 'open',
        type: 'button',
        className: 'iw-lsp-update-open',
        title: tr('lspUpdateToastAction'),
        onClick: onOpenLspSettings,
      }, [
        h('span', { key: 'icon', className: 'iw-lsp-update-icon', 'aria-hidden': 'true' }, h(IdeSparkleIcon, { size: 16 })),
        h('span', { key: 'copy', className: 'iw-lsp-update-copy' }, [
          h('span', { key: 'title', className: 'iw-lsp-update-title' }, updated ? tr('lspUpdateToastUpdatedTitle') : tr('lspUpdateToastTitle')),
          h('span', { key: 'body', className: `iw-lsp-update-body${updated ? ' done' : ''}` }, updated
            ? `${tr('settingsLspUpdated')} ${updateState.updatedTo}`
            : tr('lspUpdateToastBody', { installed, latest })),
          h('span', { key: 'action', className: 'iw-lsp-update-action' }, tr('lspUpdateToastAction')),
        ]),
      ]),
      h('button', {
        key: 'close',
        type: 'button',
        className: 'iw-lsp-update-close',
        'aria-label': tr('lspUpdateToastClose'),
        title: tr('lspUpdateToastClose'),
        disabled: updateState.busy,
        onClick: dismiss,
      }, h(IdeCloseIcon, { size: 10 })),
    ]),
    h('div', { key: 'foot', className: 'iw-lsp-update-foot' }, [
      updateState.error === ''
        ? null
        : h('div', { key: 'error', className: 'iw-lsp-update-status failed' }, `${tr('settingsLspUpdateFailed')}: ${updateState.error}`),
      h('div', { key: 'actions', className: 'iw-lsp-update-actions' }, [
        updated
          ? null
          : h('button', {
            key: 'update',
            type: 'button',
            className: 'iw-btn iw-lsp-update-update',
            disabled: updateState.busy,
            onClick: () => void runUpdate(),
          }, updateState.busy ? tr('settingsLspUpdating') : tr('settingsLspUpdate')),
        h('button', {
          key: 'ignore',
          type: 'button',
          className: 'iw-btn',
          disabled: updateState.busy,
          onClick: dismiss,
        }, tr('lspUpdateToastIgnore')),
      ]),
    ]),
  ])
}

/** 设置里「语言服务」一整组：每行一个服务器，可展开安装/卸载引导。 */
function IdeLspServersGroup({ tr, store }) {
  const state = useSyncExternalStore(store.subscribe, store.getState, store.getState)
  const [guide, setGuide] = React.useState(null)
  const [copyState, setCopyState] = React.useState('')
  const known = state.lspKnown ?? {}
  // 命令装没装：打开设置时问一次宿主（只查 PATH 上的文件，不启动服务器）。
  // 之前这里只有「学来的」状态，于是全新环境一直停在「未检测」，用户没法判断。
  //
  // 进行中的行按 id 记，不要用一个全局布尔：点一行会让整列按钮一起变成
  // 「检测中…」再变回来，看着像「全部重查了一遍」（用户实测反馈）。
  const [detect, setDetect] = React.useState({ pending: {}, failed: false, results: {} })
  const runDetect = React.useCallback(async (entries, options) => {
    const list = Array.isArray(entries) && entries.length > 0 ? entries : IDE_LSP_SERVERS
    // 打开这一页时的自动检测是静默的：不闪按钮，状态直接落位。
    const silent = options?.silent === true
    const ids = list.map((entry) => entry.id)
    if (!silent) {
      setDetect((previous) => ({
        ...previous,
        pending: { ...previous.pending, ...Object.fromEntries(ids.map((id) => [id, true])) },
      }))
    }
    const result = await ideLspDetectQuery(list)
    setDetect((previous) => {
      const pending = { ...previous.pending }
      ids.forEach((id) => delete pending[id])
      return result.ok
        ? { pending, failed: false, results: { ...previous.results, ...result.value } }
        : { ...previous, pending, failed: true }
    })
  }, [])
  React.useEffect(() => { void runDetect(IDE_LSP_SERVERS, { silent: true }) }, [runDetect])
  // Java 服务器（dsh-lsp-java）的版本与一键更新：状态只在打开设置时查一次。
  const [update, setUpdate] = React.useState({ loading: false, busy: false, status: null, message: '', command: '', copied: false })
  const checkUpdate = React.useCallback(async () => {
    setUpdate((previous) => ({ ...previous, loading: true }))
    const result = await ideLspUpdateQuery('status')
    setUpdate((previous) => ({
      ...previous,
      loading: false,
      status: result.ok ? result.value : null,
      // 成功时保留上一条（比如「已更新」），不要让刷新把它擦掉；失败才覆盖。
      message: result.ok ? previous.message : `${tr('settingsLspCheckFailed')}: ${ideLspUpdateErrorText(result, tr)}`,
      command: '',
      copied: false,
    }))
  }, [tr])
  React.useEffect(() => { void checkUpdate() }, [checkUpdate])
  const runUpdate = async () => {
    setUpdate((previous) => ({ ...previous, busy: true, message: '' }))
    const result = await ideLspUpdateQuery('update')
    if (result.ok) {
      const value = result.value ?? {}
      setUpdate((previous) => ({
        ...previous,
        busy: false,
        message: `${tr('settingsLspUpdated')} ${value.to ?? ''}`,
      }))
      void checkUpdate()
    } else {
      setUpdate((previous) => ({
        ...previous,
        busy: false,
        message: `${tr('settingsLspUpdateFailed')}: ${ideLspUpdateErrorText(result, tr)}`,
        command: result.command ?? '',
        copied: false,
      }))
    }
  }
  const openGuide = (entry, action) => {
    setGuide({ id: entry.id, action })
    setCopyState('')
  }
  const copyGuide = (entry, action) => {
    const text = ideLspGuide(entry, action, tr)
    if (text === '') {
      setCopyState('failed')
      return
    }
    setCopyState(ideCopyToClipboard(`${tr('lspGuidePrefix')}\n\n${text}`) ? 'done' : 'failed')
  }
  const stateText = (entry) => {
    const status = ideLspStateOf(entry, known, detect.results)
    if (status === 'ok') return tr('settingsLspOk')
    if (status === 'missing') return tr('settingsLspMissing')
    if (status === 'absent') return tr('settingsLspAbsent')
    if (status === 'installed') return tr('settingsLspInstalled')
    return tr('settingsLspUnknown')
  }
  const stateClass = (entry) => {
    const status = ideLspStateOf(entry, known, detect.results)
    return `iw-lsp-state${status === '' ? ' unknown' : ` ${status}`}`
  }
  // 装了的话把解析到的路径挂在状态上，用户能一眼看出它用的是哪个副本。
  const stateTitle = (entry) => {
    const status = ideLspStateOf(entry, known, detect.results)
    if (status !== 'installed' && status !== 'missing') return ''
    return detect.results[entry.id]?.path ?? ''
  }
  // Java 的服务器是插件默认装的那一个：放进同一个列表，带版本检查和一键更新。
  const javaRow = h('div', { key: 'java', className: 'iw-lsp-row iw-lsp-java' }, [
    h('div', { key: 'head', className: 'iw-lsp-head' }, [
      h('span', { key: 'lang', className: 'iw-lsp-lang' }, tr('settingsLspJava')),
      h('span', {
        key: 'meta',
        className: 'iw-lsp-meta',
        title: update.status?.path ?? '',
      }, ideLspUpdateText(update.status, tr)),
      h('div', { key: 'actions', className: 'iw-lsp-actions' }, [
        update.status?.updateAvailable === true
          ? h('span', { key: 'state', className: 'iw-lsp-state missing' }, tr('settingsLspUpdateAvailable'))
          : null,
        h('button', {
          key: 'check',
          type: 'button',
          className: 'iw-btn',
          disabled: update.loading || update.busy,
          onClick: () => void checkUpdate(),
        }, update.loading ? tr('settingsLspChecking') : tr('settingsLspCheck')),
        h('button', {
          key: 'go',
          type: 'button',
          className: 'iw-btn primary',
          disabled: update.status?.updateAvailable !== true || update.busy,
          onClick: () => void runUpdate(),
        }, update.busy ? tr('settingsLspUpdating') : tr('settingsLspUpdate')),
      ]),
    ]),
    update.message === ''
      ? null
      : h('div', { key: 'msg', className: 'iw-gesture-hint' }, update.message),
    // 失败时把实际执行的命令摆出来：复制到终端就能手动重跑。
    update.command === ''
      ? null
      : h('div', { key: 'cmd', className: 'iw-lsp-cmd' }, [
        h('code', { key: 'text', className: 'iw-lsp-cmd-text' }, update.command),
        h('button', {
          key: 'copy',
          type: 'button',
          className: 'iw-btn',
          onClick: () => {
            const done = ideCopyToClipboard(update.command)
            setUpdate((previous) => ({ ...previous, copied: done }))
          },
        }, update.copied ? tr('settingsLspCommandCopied') : tr('settingsLspCopyCommand')),
      ]),
  ])

  // 列表本体：Java 在第一行，其余按目录顺序。右栏直接用它，旧的折叠区也用它。
  const listNode = h('div', { key: 'list', className: 'iw-lsp-list' }, [javaRow, ...IDE_LSP_SERVERS.map((entry) => h('div', {
    key: entry.id,
    className: 'iw-lsp-row',
  }, [
    h('div', { key: 'head', className: 'iw-lsp-head' }, [
      h('span', { key: 'lang', className: 'iw-lsp-lang' }, entry.languages),
      h('span', { key: 'meta', className: 'iw-lsp-meta' }, `${entry.server} · ${entry.license}`),
      h('div', { key: 'actions', className: 'iw-lsp-actions' }, [
        h('span', {
          key: 'state',
          className: stateClass(entry),
          title: stateTitle(entry),
        }, stateText(entry)),
        h('button', {
          key: 'detect',
          type: 'button',
          className: 'iw-btn',
          disabled: detect.pending[entry.id] === true,
          onClick: () => void runDetect([entry]),
        }, detect.pending[entry.id] === true ? tr('settingsLspDetecting') : tr('settingsLspDetect')),
        h('button', {
          key: 'install',
          type: 'button',
          className: 'iw-btn',
          onClick: () => openGuide(entry, 'install'),
        }, tr('settingsLspInstall')),
        h('button', {
          key: 'remove',
          type: 'button',
          className: 'iw-btn',
          onClick: () => openGuide(entry, 'remove'),
        }, tr('settingsLspRemove')),
      ]),
    ]),
    h('div', { key: 'desc', className: 'iw-lsp-desc' }, `${entry.start} · ${entry.exts}`),
    guide !== null && guide.id === entry.id
      ? h('div', { key: 'guide', className: 'iw-lsp-guide' }, [
        h('div', { key: 'actions', className: 'iw-lsp-guide-actions' }, [
          h('button', {
            key: 'copy',
            type: 'button',
            className: 'iw-btn primary',
            onClick: () => copyGuide(entry, guide.action),
          }, tr('settingsLspCopyWithAction', { copy: tr('settingsLspCopy'), action: guide.action === 'remove' ? tr('settingsLspRemove') : tr('settingsLspInstall') })),
          h('button', {
            key: 'close',
            type: 'button',
            className: 'iw-btn',
            onClick: () => { setGuide(null); setCopyState('') },
          }, tr('settingsLspClose')),
        ]),
        copyState === '' ? null : h('div', {
          key: 'status',
          className: `iw-setup-status${copyState === 'failed' ? ' failed' : ''}`,
          role: 'status',
        }, copyState === 'done' ? tr('settingsLspCopied') : tr('settingsLspCopyFailed')),
        h('textarea', {
          key: 'text',
          className: 'iw-lsp-guide-text',
          readOnly: true,
          rows: 8,
          value: `${tr('lspGuidePrefix')}\n\n${ideLspGuide(entry, guide.action, tr)}`,
          onFocus: (event) => event.target.select(),
        }),
      ])
      : null,
  ]))])

  // 设置页的左栏标题已经写着「语言服务」，这里直接把服务器列表铺开。
  return h('div', { key: 'lsp', className: 'iw-lsp-pane' }, [
    h('div', { key: 'hint', className: 'iw-gesture-hint' }, tr('settingsLspHint')),
    detect.failed
      ? h('div', { key: 'detect-failed', className: 'iw-gesture-hint' }, tr('settingsLspDetectFailed'))
      : null,
    listNode,
  ])
}

/**
 * 点到没有服务器的语言时弹出的安装引导。
 *
 * 和未装 LSP 的引导页同一个套路：按钮复制给 AI，复制不了就给全文手动复制——
 * 失败提示不能只写在横幅上（对话框会盖住它）。
 */
function IdeLspPromptDialog({ tr, store, state, onClose }) {
  const [copyState, setCopyState] = React.useState('')
  const [showManual, setShowManual] = React.useState(false)
  const prompt = state.lspPrompt ?? null
  if (prompt === null) return null
  const entry = IDE_LSP_SERVERS.find((item) => item.id === prompt.id)
  if (entry === undefined) return null
  const guide = ideLspGuide(entry, 'install', tr)
  const copy = () => {
    if (guide === '') {
      setCopyState('failed')
      return
    }
    setCopyState(ideCopyToClipboard(`${tr('lspGuidePrefix')}\n\n${guide}`) ? 'done' : 'failed')
  }
  const close = () => {
    setCopyState('')
    setShowManual(false)
    onClose()
  }
  return h('div', {
    key: 'backdrop',
    className: 'iw-setup-backdrop',
    onPointerDown: close,
  }, h('div', {
    key: 'card',
    className: 'iw-setup',
    role: 'dialog',
    'aria-modal': 'true',
    'aria-label': tr('lspPromptTitle'),
    onPointerDown: (event) => event.stopPropagation(),
  }, [
    h('div', { key: 'title', className: 'iw-setup-title' }, `${tr('lspPromptTitle')}: ${entry.languages}`),
    h('div', { key: 'body', className: 'iw-setup-body' }, h('p', { key: 'p' }, tr('lspPromptBody'))),
    h('ol', { key: 'steps', className: 'iw-setup-steps' }, [
      h('li', { key: 's1' }, [
        tr('lspPromptStepGuide'),
        h('div', { key: 'action', className: 'iw-setup-step-action' }, h('button', {
          key: 'copy',
          type: 'button',
          className: 'iw-btn primary',
          onClick: copy,
        }, tr('lspPromptCopy'))),
        copyState === '' ? null : h('div', {
          key: 'status',
          className: `iw-setup-status${copyState === 'failed' ? ' failed' : ''}`,
          role: 'status',
        }, copyState === 'done' ? tr('setupGuideCopied') : tr('setupGuideFailed')),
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
          value: `${tr('lspGuidePrefix')}\n\n${guide}`,
          onFocus: (event) => event.target.select(),
        }) : null,
      ]),
      h('li', { key: 's2' }, tr('lspPromptStepSettings')),
    ]),
    h('div', { key: 'actions', className: 'iw-setup-actions' }, [
      h('button', { key: 'close', type: 'button', className: 'iw-btn primary', onClick: close }, tr('setupClose')),
    ]),
  ]))
}
