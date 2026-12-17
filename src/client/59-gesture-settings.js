/**
 * 设置里可选的等宽字体（IDEA 字体页常见的那一组）。
 *
 * `url` 是 woff2 下载地址（开源字体，来自 jsDelivr 的 fontsource 包）：系统里没装
 * 的字体按需下载，下载过就留在浏览器缓存里；没有下载源（系统自带、不可再分发）
 * 的字体只在系统里真的装了时才列出来，避免出现「选了没反应」。
 */
const IDE_FONT_FAMILIES = [
  { name: 'JetBrains Mono', url: 'https://cdn.jsdelivr.net/npm/@fontsource/jetbrains-mono@5.3.0/files/jetbrains-mono-latin-400-normal.woff2' },
  { name: 'Fira Code', url: 'https://cdn.jsdelivr.net/npm/@fontsource/fira-code@5.3.0/files/fira-code-latin-400-normal.woff2' },
  { name: 'Source Code Pro', url: 'https://cdn.jsdelivr.net/npm/@fontsource/source-code-pro@5.3.1/files/source-code-pro-latin-400-normal.woff2' },
  { name: 'Cascadia Code', url: 'https://cdn.jsdelivr.net/npm/@fontsource/cascadia-code@5.3.0/files/cascadia-code-latin-400-normal.woff2' },
  { name: 'IBM Plex Mono', url: 'https://cdn.jsdelivr.net/npm/@fontsource/ibm-plex-mono@5.3.0/files/ibm-plex-mono-latin-400-normal.woff2' },
  { name: 'DejaVu Sans Mono', url: 'https://cdn.jsdelivr.net/npm/@fontsource/dejavu-mono@5.3.0/files/dejavu-mono-latin-400-normal.woff2' },
  { name: 'Ubuntu Mono', url: 'https://cdn.jsdelivr.net/npm/@fontsource/ubuntu-mono@5.3.0/files/ubuntu-mono-latin-400-normal.woff2' },
  { name: 'Consolas', url: '' },
  { name: 'Menlo', url: '' },
  { name: 'Monaco', url: '' },
  { name: 'SF Mono', url: '' },
  { name: 'Lucida Console', url: '' },
  { name: 'Andale Mono', url: '' },
  { name: 'Courier New', url: '' },
]

/** 已经通过 FontFace 注册过的下载字体（同一个页面只下载一次）。 */
const ideFontLoaded = new Set()

/** 按需下载一个 woff2 并注册成可用的字族；失败返回 false。 */
async function ideLoadWebFont(name, url) {
  if (ideFontLoaded.has(name)) return true
  for (const source of [url, url.replace('cdn.jsdelivr.net', 'fastly.jsdelivr.net')]) {
    try {
      const response = await fetch(source, { mode: 'cors' })
      if (!response.ok) continue
      const buffer = await response.arrayBuffer()
      const face = new FontFace(name, buffer)
      await face.load()
      globalThis.document?.fonts?.add(face)
      ideFontLoaded.add(name)
      // 装好之后再问「有没有这个字体」才是真的。
      ideFontInstalledCache.delete(name)
      return true
    } catch {
      /* 换下一个镜像再试 */
    }
  }
  return false
}

/** <select> 里「自定义…」的哨兵值（真正的字体名存在偏好里）。 */
const IDE_FONT_CUSTOM = '__custom__'

/** 字族是否真的存在：用 canvas 量字宽，与一个不存在的哨兵字体比较。 */
const ideFontInstalledCache = new Map()

function ideFontInstalled(family) {
  const name = String(family ?? '').trim()
  if (name === '') return true
  if (ideFontInstalledCache.has(name)) return ideFontInstalledCache.get(name)
  let installed = false
  try {
    const context = globalThis.document?.createElement?.('canvas')?.getContext?.('2d')
    if (context !== null && context !== undefined) {
      const sample = 'mmmmmmmmmmlli'
      context.font = '72px "__dsh_missing_font__"'
      const base = context.measureText(sample).width
      context.font = `72px "${name}", "__dsh_missing_font__"`
      installed = Math.abs(context.measureText(sample).width - base) > 0.1
    }
  } catch {
    installed = false
  }
  ideFontInstalledCache.set(name, installed)
  return installed
}

/**
 * 把保存的可下载字体补装回来。
 *
 * `FontFace` 注册只活在当前页面：插件更新、刷新页面之后，选过的 JetBrains Mono
 * 就不再是「已装字体」，CSS 退回系统等宽，用户得重新在菜单里点一次才会下载
 * （用户实测「每次更新插件都要重新下载字体」）。启动时按保存的字族补一次，
 * 字节多数命中浏览器 HTTP 缓存，失败就安静地退回系统等宽。
 */
async function ideEnsureWebFont(family) {
  const name = String(family ?? '').trim()
  if (name === '') return false
  const entry = IDE_FONT_FAMILIES.find((item) => item.name === name)
  if (entry === undefined || entry.url === '') return false
  if (ideFontInstalled(name)) return true
  return ideLoadWebFont(name, entry.url)
}

/** 设置里的字体预览：样例代码用编辑器同款字号与行高，调一下就能看到效果。 */
function IdeFontPreview({ tr, size, lineHeight, family }) {
  const pixel = ideCodeLineHeightPx(size, lineHeight)
  const row = (key, runs) => h('div', { key }, runs)
  return h('div', { className: 'iw-font-preview' }, [
    h('div', { key: 'h', className: 'iw-font-preview-head' }, `${tr('settingsFontPreview')} · ${size} / ${Number(lineHeight).toFixed(1)}`),
    h('div', {
      key: 'code',
      className: 'iw-font-preview-code',
      style: { fontFamily: ideFontStack(family), fontSize: `${size}px`, lineHeight: `${pixel}px` },
    }, [
      row('l1', [
        h('span', { key: 'a', className: 'iw-kw' }, 'public '),
        h('span', { key: 'b', className: 'iw-kw' }, 'class '),
        h('span', { key: 'c', className: 'iw-type' }, 'Demo'),
        ' {',
      ]),
      row('l2', [
        '    ',
        h('span', { key: 'a', className: 'iw-kw' }, 'private '),
        h('span', { key: 'b', className: 'iw-type' }, 'String'),
        ' name = ',
        h('span', { key: 'c', className: 'iw-str' }, '"dsh"'),
        ';',
      ]),
      row('l3', [
        '    ',
        h('span', { key: 'a', className: 'iw-kw' }, 'public '),
        h('span', { key: 'b', className: 'iw-type' }, 'void'),
        h('span', { key: 'c', className: 'iw-fn' }, ' run'),
        '() {}',
      ]),
    ]),
  ])
}

/**
 * The settings row that edits every code-workspace shortcut.
 *
 * The rows are **generated** from `IDE_SHORTCUTS`: add a shortcut to that table
 * and it appears here without touching this file. Keyboard commands are edited
 * in DSH's own 「编辑快捷键」 dialog (this row shows their current binding and
 * points there), pointer gestures are edited in place, and fixed sequences are
 * documented read-only — DSH's catalog cannot bind a click sequence.
 */

/**
 * The next gesture in the ring, skipping the one the other action already owns.
 *
 * @returns the gesture to apply, or the current one when nothing is free.
 */
function ideNextGesture(current, taken) {
  const start = IDE_GESTURE_CHOICES.indexOf(current)
  for (let step = 1; step <= IDE_GESTURE_CHOICES.length; step += 1) {
    const candidate = IDE_GESTURE_CHOICES[(start + step) % IDE_GESTURE_CHOICES.length]
    if (candidate !== taken) return candidate
  }
  return current
}

/** Locale label for one gesture choice. */
function ideGestureLabel(choice, platform, tr) {
  if (choice === 'meta' || choice === 'ctrl') return tr(idePlatformOf(platform).gestureLabelKey(choice))
  return tr(IDE_GESTURE_KEYS[choice])
}

/** The gesture actions, in settings order. */
const GESTURE_ACTIONS = ['definition', 'usages', 'chain']

/** One gesture row: a dropdown with the choices this platform can tell apart. */
function IdeGestureSelect(props) {
  const { entry, tr, platform, onPick } = props
  return h('select', {
    className: 'iw-gesture-select',
    value: entry.value,
    title: tr('gesturePickHint'),
    'aria-label': entry.label,
    onChange: (event) => onPick(entry.action, event.target.value),
  }, ideGestureChoices(platform).map((choice) => h('option', {
    key: choice,
    value: choice,
    disabled: entry.taken.includes(choice),
    title: entry.taken.includes(choice) ? tr('gestureTaken') : undefined,
  }, ideGestureLabel(choice, platform, tr))))
}

/** One generated row: label on the left, its control on the right. */
function IdeShortcutRow(props) {
  const { entry, tr, platform, onPick, onRecord, onReset, recording, busy } = props
  const editable = entry.kind === 'key' || entry.kind === 'sequence'
  return h('div', { className: 'iw-gesture-row' }, [
    h('span', { key: 'l', className: 'iw-gesture-label' }, entry.label),
    h('span', { key: 'right', className: 'iw-gesture-right' }, [
      entry.kind === 'gesture'
        ? h(IdeGestureSelect, { key: 'c', entry, tr, platform, onPick })
        : h('span', {
          key: 'k',
          className: `iw-gesture-keys${recording ? ' recording' : ''}`,
        }, recording ? tr('ksRecording') : entry.text),
      editable
        ? h('button', {
          key: 'b',
          type: 'button',
          className: 'iw-gesture-chip',
          disabled: busy === true,
          onClick: () => onRecord(entry.id),
        }, recording ? tr('ksCancel') : tr('ksChange'))
        : null,
      editable
        ? h('button', {
          key: 'r',
          type: 'button',
          className: 'iw-gesture-chip',
          disabled: busy === true || entry.modified !== true,
          onClick: () => onReset(entry.id),
        }, tr('ksReset'))
        : null,
    ]),
  ])
}

/**
 * The General-settings row, expanding into the shortcut list in place.
 *
 * Inline rather than a dialog: `shell.overlay` renders below the settings dialog,
 * so a dialog opened from here would be covered by it.
 */
/**
 * The line under the repository field.
 *
 * A placeholder alone is too faint to confirm a detection, so the row states the
 * path that is really in use, where it came from, and whether it exists.
 */
function mavenRowHint(tr, state) {
  const detected = typeof state.mavenRepoDetected === 'string' ? state.mavenRepoDetected : ''
  const manual = typeof state.mavenRepo === 'string' ? state.mavenRepo : ''
  const inUse = manual !== '' ? manual : detected
  if (inUse === '') {
    return h('div', { key: 'mavenhint', className: 'iw-settings-hint' }, tr('settingsMavenRepoDetecting'))
  }
  const source = manual !== '' ? tr('settingsMavenRepoManual') : tr('settingsMavenRepoAuto')
  const missing = manual === '' && detected !== '' && state.mavenRepoDetectedExists !== true
  return h('div', { key: 'mavenhint', className: `iw-settings-hint${missing ? ' warn' : ''}` }, [
    h('span', { key: 's' }, tr('settingsMavenRepoInUseLine', { source })),
    h('span', { key: 'p', className: 'iw-settings-hint-path' }, inUse),
    missing ? h('span', { key: 'm', className: 'iw-settings-hint-warn' }, ` · ${tr('settingsMavenRepoMissingDir')}`) : null,
  ])
}

/** 插件自身版本的查询与更新（宿主 /dsh-ide/plugin-update）。 */
async function idePluginUpdateQuery(action) {
  const base = typeof document !== 'undefined' && typeof document.baseURI === 'string'
    ? document.baseURI
    : 'http://dsh.internal/'
  try {
    const response = await fetch(new URL('dsh-ide/plugin-update', base).href, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(ideSessionBody({ action })),
    })
    const parsed = await response.json().catch(() => null)
    if (parsed === null) return { ok: false, error: `http-${response.status}`, code: '', details: {} }
    if (parsed.ok !== true) {
      return {
        ok: false,
        error: parsed.error?.message ?? parsed.error?.code ?? 'failed',
        code: typeof parsed.error?.code === 'string' ? parsed.error.code : '',
        details: parsed.error?.details ?? {},
      }
    }
    return { ok: true, value: parsed.value ?? {} }
  } catch (error) {
    return { ok: false, error: String(error?.message ?? error), code: '', details: {} }
  }
}

/** 宿主回的是语言无关的英文诊断；按 code 在界面上翻成当前语言。 */
function idePluginUpdateErrorText(result, tr) {
  if (result?.code === 'plugin-update-not-managed') return tr('settingsVersionLinked')
  if (result?.code === 'plugin-update-no-registry') return tr('settingsVersionNoRegistry')
  if (result?.code === 'plugin-update-unavailable') return tr('settingsVersionUnavailable')
  if (result?.code === 'plugin-update-refused') return tr('settingsVersionRefused')
  return String(result?.error ?? '') || tr('settingsVersionFailed')
}

/**
 * 设置页右上角的版本块：当前版本常驻；进页面时查一次有没有新版本，
 * 点「更新版本」再查一次——一致就显示「已更新到最新版本」，不一致才真的装。
 */
function IdeVersionBadge({ tr }) {
  const [status, setStatus] = React.useState({ loading: true, current: '', latest: '', updateAvailable: false })
  const [busy, setBusy] = React.useState(false)
  // 更新结果与错误分开存：刷新状态只清错误，不能把刚做完的「已更新到最新版本」擦掉。
  const [note, setNote] = React.useState('')
  const [error, setError] = React.useState('')
  const live = React.useRef(true)
  React.useEffect(() => () => { live.current = false }, [])
  const check = React.useCallback(async () => {
    const result = await idePluginUpdateQuery('status')
    if (!live.current) return
    if (!result.ok) {
      setError(`${tr('settingsVersionCheckFailed')}: ${idePluginUpdateErrorText(result, tr)}`)
      setStatus({ loading: false, current: '', latest: '', updateAvailable: false })
      return
    }
    setError('')
    setStatus({ loading: false, ...result.value })
  }, [tr])
  React.useEffect(() => { void check() }, [check])
  const runUpdate = async () => {
    setBusy(true)
    setError('')
    setNote('')
    const result = await idePluginUpdateQuery('update')
    if (!live.current) return
    setBusy(false)
    if (!result.ok) {
      setError(`${tr('settingsVersionUpdateFailed')}: ${idePluginUpdateErrorText(result, tr)}`)
      return
    }
    const value = result.value ?? {}
    if (value.upToDate === true) {
      setNote(tr('settingsVersionUpToDate'))
      void check()
      return
    }
    setStatus((previous) => ({ ...previous, current: String(value.to ?? previous.current), updateAvailable: false }))
    setNote(tr('settingsVersionDone', { version: String(value.to ?? '') }))
    void check()
  }
  const label = status.loading
    ? tr('settingsVersionChecking')
    : status.updateAvailable === true
      ? tr('settingsVersionNew', { version: status.latest })
      : tr('settingsVersionLatest')
  return h('div', { className: 'iw-settings-version' }, [
    status.current === '' ? null : h('span', { key: 'v', className: 'iw-settings-version-current' }, `v${status.current}`),
    h('span', {
      key: 's',
      className: `iw-settings-version-state${error !== '' ? ' failed' : note === '' && status.updateAvailable === true ? ' new' : ''}`,
    }, error !== '' ? error : note !== '' ? note : label),
    h('button', {
      key: 'b',
      type: 'button',
      className: 'iw-btn primary',
      disabled: busy === true,
      onClick: () => void runUpdate(),
    }, busy ? tr('settingsVersionUpdating') : tr('settingsVersionUpdate')),
  ])
}

/**
 * The whole 代码工作区 settings page.
 *
 * It used to be one collapsible row inside 通用设置, which crowded that page and
 * hid everything behind an「查看」button. It is now its own section in the settings
 * navigation (like 归档管理), so the content is always visible.
 */
function IdeWorkspaceSettingsSection(props) {
  const { store, platform, runtime, onPick, onRecord, onReset, onSidebarDefaultChange } = props
  const tr = ideTranslateOf(props)
  const state = useSyncExternalStore(store.subscribe, store.getState, store.getState)
  // 左栏当前选中的分区 id；右栏只画这一块（版面参考 dsh-im 的设置页）。
  const [pane, setPane] = React.useState('shortcuts')
  // The detected repository is only known after the Host answers; ask once if
  // the panel was never mounted, so the row can show what is really in use.
  React.useEffect(() => {
    if (state.mavenRepoDetected !== '') return undefined
    let cancelled = false
    void ideDoctorQuery().then((found) => {
      if (!cancelled && found.ok === true && found.mavenRepo !== '') {
        store.setMavenRepoDetected(found.mavenRepo, found.mavenRepoExists === true)
      }
    })
    return () => { cancelled = true }
  }, [state.mavenRepoDetected, store])
  const gestures = state.gestures ?? { definition: 'double', usages: 'meta', chain: 'alt' }
  const bindings = state.shortcutBindings ?? {}

  // Generated: one row per registry entry, no per-shortcut code here.
  const rows = IDE_SHORTCUTS.map((command) => {
    if (command.kind === 'gesture') {
      return {
        id: command.id,
        kind: 'gesture',
        action: command.action,
        label: tr(command.labelKey),
        value: gestures[command.action],
        // Every other action's gesture is unavailable here: one gesture, one job.
        taken: GESTURE_ACTIONS.filter((key) => key !== command.action).map((key) => gestures[key]),
      }
    }
    if (command.kind === 'sequence') {
      const sequence = bindings[command.id] ?? ideSequenceDefault(command, runtime)
      return {
        id: command.id,
        kind: 'sequence',
        label: tr(command.labelKey),
        text: ideSequenceLabel(sequence, tr),
        modified: bindings[command.id] != null,
      }
    }
    const binding = bindings[command.id] ?? ideShortcutDefault(command, runtime)
    const keys = ideBindingKeys(binding, platform)
    return {
      id: command.id,
      kind: 'key',
      label: tr(command.labelKey),
      text: keys.length === 0 ? tr('ksUnbound') : keys.join(' '),
      modified: bindings[command.id] != null,
    }
  })

  const codeSize = Number.isFinite(state.codeFontSize) ? state.codeFontSize : 12.5
  const lineHeight = Number.isFinite(state.codeLineHeight) ? state.codeLineHeight : IDE_CODE_LINE_HEIGHT_DEFAULT
  const treeSize = Number.isFinite(state.treeFontSize) ? state.treeFontSize : 14.5
  const fontFamily = typeof state.codeFontFamily === 'string' ? state.codeFontFamily : ''
  const knownFamily = IDE_FONT_FAMILIES.some((item) => item.name === fontFamily)
  // 「自定义…」是本地状态：选过别的字体再回来，还要能续用自己输入的名字。
  const [customFamilyOpen, setCustomFamilyOpen] = React.useState(fontFamily !== '' && !knownFamily)
  const customMode = customFamilyOpen || (fontFamily !== '' && !knownFamily)
  const familyInstalled = ideFontInstalled(fontFamily)
  const visibleFamilies = IDE_FONT_FAMILIES.filter((item) => item.url !== '' || ideFontInstalled(item.name))
  // 字体列表用自绘菜单：原生 <select> 的弹出层在部分环境里点不出来。
  const [fontMenu, setFontMenu] = React.useState(null)
  const [fontStatus, setFontStatus] = React.useState({ state: '', name: '' })
  const fontButtonRef = React.useRef(null)
  const fontMenuOpen = fontMenu !== null
  const toggleFontMenu = () => {
    if (fontMenu !== null) {
      setFontMenu(null)
      return
    }
    const rect = fontButtonRef.current?.getBoundingClientRect()
    if (rect === undefined) return
    setFontMenu({
      top: Math.round(rect.bottom + 4),
      left: Math.round(rect.left),
      width: Math.max(Math.round(rect.width), 300),
    })
  }
  const pickFamily = async (value) => {
    setFontMenu(null)
    setFontStatus({ state: '', name: '' })
    if (value === IDE_FONT_CUSTOM) {
      setCustomFamilyOpen(true)
      return
    }
    setCustomFamilyOpen(false)
    const entry = IDE_FONT_FAMILIES.find((item) => item.name === value)
    if (value !== '' && entry !== undefined && entry.url !== '' && !ideFontInstalled(value)) {
      setFontStatus({ state: 'loading', name: value })
      const loaded = await ideLoadWebFont(value, entry.url)
      if (!loaded) {
        setFontStatus({ state: 'failed', name: value })
        return
      }
      setFontStatus({ state: '', name: '' })
    }
    store.setCodeFontFamily(value)
  }
  React.useEffect(() => {
    if (fontMenu === null) return undefined
    const close = () => setFontMenu(null)
    const onDown = (event) => {
      const hit = event.target?.closest?.('.iw-font-menu, .iw-settings-select')
      if (hit !== null && hit !== undefined) return
      close()
    }
    const onKey = (event) => {
      if (event.key === 'Escape') close()
    }
    // 菜单自己可以滚动（14 个字体超过 260px），在列表里滚轮不能把它关掉：
    // 只有别处的滚动才收起菜单。捕获阶段的 scroll 看不到 target 时按外部处理。
    const onScroll = (event) => {
      const inside = event.target?.closest?.('.iw-font-menu')
      if (inside !== null && inside !== undefined) return
      close()
    }
    globalThis.addEventListener('pointerdown', onDown, true)
    globalThis.addEventListener('keydown', onKey, true)
    globalThis.addEventListener('scroll', onScroll, true)
    globalThis.addEventListener('resize', close)
    return () => {
      globalThis.removeEventListener('pointerdown', onDown, true)
      globalThis.removeEventListener('keydown', onKey, true)
      globalThis.removeEventListener('scroll', onScroll, true)
      globalThis.removeEventListener('resize', close)
    }
  }, [fontMenu])
  const floatWidth = Number.isFinite(state.floatDefaultWidth) ? state.floatDefaultWidth : IDE_FLOAT_DEFAULT_WIDTH
  const floatHeight = Number.isFinite(state.floatDefaultHeight) ? state.floatDefaultHeight : IDE_FLOAT_DEFAULT_HEIGHT
  const floatRows = Number.isFinite(state.floatRowLimit) ? state.floatRowLimit : IDE_FLOAT_ROW_LIMIT_DEFAULT
  const floatSizeStepper = (key, label, value, min, max, fallback, set) => h('div', { key, className: 'iw-gesture-row' }, [
    h('span', { key: 'l', className: 'iw-gesture-label' }, label),
    h('span', { key: 's', className: 'iw-gesture-right' }, [
      h('button', {
        key: 'minus',
        type: 'button',
        className: 'iw-gesture-chip',
        onClick: () => set(Math.max(min, value - 20)),
      }, '−'),
      h('span', { key: 'v', className: 'iw-gesture-keys' }, `${value} px`),
      h('button', {
        key: 'plus',
        type: 'button',
        className: 'iw-gesture-chip',
        onClick: () => set(Math.min(max, value + 20)),
      }, '+'),
      h('button', {
        key: 'reset',
        type: 'button',
        className: 'iw-gesture-chip',
        disabled: value === fallback,
        onClick: () => set(fallback),
      }, tr('ksReset')),
    ]),
  ])
  const stepper = (key, label, value, set, options = {}) => {
    const step = Number.isFinite(options.step) ? options.step : 0.5
    const fallback = Number.isFinite(options.fallback) ? options.fallback : (key === 'tree' ? 14.5 : 12.5)
    const text = typeof options.format === 'function' ? options.format(value) : `${value} px`
    const clamp = (next) => {
      if (Number.isFinite(options.min)) return Math.max(options.min, next)
      return next
    }
    return h('div', { key, className: 'iw-gesture-row' }, [
      h('span', { key: 'l', className: 'iw-gesture-label' }, label),
      h('span', { key: 's', className: 'iw-gesture-right' }, [
        h('button', {
          key: 'minus',
          type: 'button',
          className: 'iw-gesture-chip',
          onClick: () => set(clamp(value - step)),
        }, '−'),
        h('span', { key: 'v', className: 'iw-gesture-keys' }, text),
        h('button', {
          key: 'plus',
          type: 'button',
          className: 'iw-gesture-chip',
          onClick: () => set(value + step),
        }, '+'),
        h('button', {
          key: 'reset',
          type: 'button',
          className: 'iw-gesture-chip',
          disabled: value === fallback,
          onClick: () => set(fallback),
        }, tr('ksReset')),
      ]),
    ])
  }

  // 菜单必须渲染在所有控件之后（同一层叠上下文里后出现的在上），
  // 否则后面的「代码字号 / 行高」行会盖在它上面。
  const fontMenuNode = fontMenu === null ? null : h('div', {
    key: 'fontmenu',
    className: 'iw-font-menu',
    role: 'listbox',
    style: { top: `${fontMenu.top}px`, left: `${fontMenu.left}px`, width: `${fontMenu.width}px` },
  }, [
    h('button', {
      key: 'system',
      type: 'button',
      className: `iw-font-option${fontFamily === '' ? ' on' : ''}`,
      onClick: () => pickFamily(''),
    }, tr('settingsFontSystem')),
    ...visibleFamilies.map((entry) => h('button', {
      key: entry.name,
      type: 'button',
      className: `iw-font-option${fontFamily === entry.name ? ' on' : ''}`,
      onClick: () => pickFamily(entry.name),
    }, [
      h('span', { key: 'n' }, entry.name),
      ideFontInstalled(entry.name) ? null : h('span', {
        key: 'm',
        className: 'iw-font-option-missing',
      }, entry.url === '' ? tr('settingsFontMissing') : tr('settingsFontDownloadable')),
    ])),
    h('button', {
      key: 'custom',
      type: 'button',
      className: `iw-font-option${customMode ? ' on' : ''}`,
      onClick: () => pickFamily(IDE_FONT_CUSTOM),
    }, tr('settingsFontCustom')),
  ])

  // 设置分两列（参考 dsh-im 的设置页）：左列是分区标题，右列只画当前分区的内容。
  // 以前每块都要点「设置 ▾ / 查看 N」才展开；现在点标题就是展开，右栏直接把内容铺开。
  const shortcutsBody = h('div', { key: 'body', className: 'iw-settings-pane-body' }, [
    h('div', { key: 'hint', className: 'iw-gesture-hint' }, tr('gestureHint')),
    state.gestureIssue === '' ? null : h('div', { key: 'issue', className: 'iw-gesture-issue' }, state.gestureIssue),
    h('div', { key: 'rows', className: 'iw-gesture-rows' }, rows.map((entry) => h(IdeShortcutRow, {
      key: entry.id,
      entry,
      tr,
      platform,
      onPick,
      onRecord,
      onReset,
      recording: state.gestureRecording === entry.id,
      busy: state.gestureBusy === true,
    }))),
  ])

  const fontBody = h('div', { key: 'body', className: 'iw-settings-pane-body iw-font-settings' }, [
    h('div', { key: 'controls', className: 'iw-font-settings-controls' }, [
      h('div', { key: 'family', className: 'iw-font-family' }, [
        h('span', { key: 'l', className: 'iw-font-family-label' }, tr('settingsFontFamily')),
        h('button', {
          key: 's',
          ref: fontButtonRef,
          type: 'button',
          className: 'iw-settings-select',
          title: tr('settingsFontFamilyHint'),
          'aria-haspopup': 'listbox',
          'aria-expanded': fontMenuOpen,
          onClick: toggleFontMenu,
        }, [
          h('span', { key: 'v', className: 'iw-settings-select-value' },
            customMode ? (fontFamily === '' ? tr('settingsFontCustom') : fontFamily) : (fontFamily === '' ? tr('settingsFontSystem') : fontFamily)),
          h('span', { key: 'c', className: 'iw-settings-select-caret' }),
        ]),
      ]),
      fontStatus.state === 'loading'
        ? h('div', { key: 'missing', className: 'iw-font-hint' }, tr('settingsFontDownloading', { name: fontStatus.name }))
        : fontStatus.state === 'failed'
          ? h('div', { key: 'missing', className: 'iw-font-hint' }, tr('settingsFontDownloadFailed', { name: fontStatus.name }))
          : fontFamily !== '' && !familyInstalled
            ? h('div', { key: 'missing', className: 'iw-font-hint' }, tr('settingsFontNotInstalled', { name: fontFamily }))
            : null,
      customMode ? h('div', { key: 'custom', className: 'iw-font-family' }, [
        h('span', { key: 'l', className: 'iw-font-family-label' }, ''),
        h('input', {
          key: 'i',
          className: 'iw-settings-input',
          type: 'text',
          spellCheck: false,
          placeholder: tr('settingsFontCustomPlaceholder'),
          value: fontFamily,
          onChange: (event) => store.setCodeFontFamily(event.target.value),
        }),
      ]) : null,
      stepper('code', tr('settingsCodeFont'), codeSize, (next) => store.setCodeFontSize(next), { min: 10 }),
      stepper('line', tr('settingsCodeLineHeight'), lineHeight, (next) => store.setCodeLineHeight(next), {
        step: 0.1,
        fallback: IDE_CODE_LINE_HEIGHT_DEFAULT,
        format: (value) => Number(value).toFixed(1),
      }),
      stepper('tree', tr('settingsTreeFont'), treeSize, (next) => store.setTreeFontSize(next), { fallback: 14.5 }),
    ]),
    h(IdeFontPreview, { key: 'preview', tr, size: codeSize, lineHeight, family: fontFamily }),
  ])

  const depsBody = h('div', { key: 'body', className: 'iw-settings-pane-body' }, [
    h('div', { key: 'maven', className: 'iw-settings-maven' }, [
      h('div', { key: 'row', className: 'iw-settings-maven-row' }, [
        h('span', { key: 'l', className: 'iw-settings-item-label' }, tr('settingsMavenRepo')),
        h('input', {
          key: 'i',
          className: 'iw-settings-input',
          type: 'text',
          spellCheck: false,
          defaultValue: state.mavenRepo,
          placeholder: tr('settingsMavenRepoAuto'),
          title: tr('settingsMavenRepoHint'),
          onKeyDown: (event) => {
            if (event.key === 'Enter') event.currentTarget.blur()
          },
          onBlur: (event) => store.setMavenRepo(event.target.value),
        }),
      ]),
      mavenRowHint(tr, state),
    ]),
    // 依赖源码扫描上限：数字输入，回车或失焦生效（值会被夹回范围再写回输入框）。
    h('div', { key: 'jarbudget', className: 'iw-settings-maven' }, [
      h('div', { key: 'row', className: 'iw-settings-maven-row' }, [
        h('span', { key: 'l', className: 'iw-settings-item-label' }, tr('settingsJarBudget')),
        h('input', {
          key: 'i',
          className: 'iw-settings-input',
          type: 'number',
          min: IDE_JAR_BUDGET_MIN,
          max: IDE_JAR_BUDGET_MAX,
          step: 100,
          defaultValue: String(state.jarBudget),
          title: tr('settingsJarBudgetHint'),
          onKeyDown: (event) => {
            if (event.key === 'Enter') event.currentTarget.blur()
          },
          onBlur: (event) => {
            store.setJarBudget(event.target.value)
            const applied = store.getState().jarBudget
            if (Number.isFinite(applied)) event.target.value = String(applied)
          },
        }),
      ]),
      h('div', { key: 'hint', className: 'iw-gesture-hint' }, tr('settingsJarBudgetHint')),
    ]),
  ])

  // 语言服务：左栏标题已经写着「语言服务」，右栏直接列服务器，不再套一层「查看 N」。
  const lspBody = h('div', { key: 'body', className: 'iw-settings-pane-body' }, [
    h(IdeLspServersGroup, { key: 'lspservers', tr, store }),
  ])

  const floatBody = h('div', { key: 'body', className: 'iw-settings-pane-body' }, [
    // The floating card is on by default; this is where it is turned off.
    h('div', { key: 'float', className: 'iw-settings-item' }, [
      h('span', { key: 'l', className: 'iw-settings-item-label' }, tr('settingsFloatEnable')),
      h('button', {
        key: 'b',
        type: 'button',
        className: `iw-gesture-chip${state.floatEnabled !== false ? ' on' : ''}`,
        title: tr('settingsFloatHint'),
        onClick: () => store.setFloatEnabled(state.floatEnabled === false),
      }, state.floatEnabled !== false ? tr('settingsOn') : tr('settingsOff')),
    ]),
    // 默认跟随当前会话；关掉后 DSH 里切会话不带动卡片，只能在卡片里切。
    h('div', { key: 'floatfollow', className: 'iw-settings-item' }, [
      h('span', { key: 'l', className: 'iw-settings-item-label' }, tr('settingsFloatFollow')),
      h('button', {
        key: 'b',
        type: 'button',
        className: `iw-gesture-chip${state.floatFollow !== false ? ' on' : ''}`,
        title: tr('settingsFloatFollowHint'),
        onClick: () => store.setFloatFollow(state.floatFollow === false),
      }, state.floatFollow !== false ? tr('settingsOn') : tr('settingsOff')),
    ]),
    // A card that lives on its own stays visible in other panels too.
    h('div', { key: 'floatdetach', className: 'iw-settings-item' }, [
      h('span', { key: 'l', className: 'iw-settings-item-label' }, tr('settingsFloatDetach')),
      h('button', {
        key: 'b',
        type: 'button',
        className: `iw-gesture-chip${state.floatDetached === true ? ' on' : ''}`,
        title: tr('settingsFloatDetachHint'),
        onClick: () => store.setFloatDetached(state.floatDetached !== true),
      }, state.floatDetached === true ? tr('settingsOn') : tr('settingsOff')),
    ]),
    // Everything the Session logs besides messages: jobs, compaction, retries,
    // approvals, model and permission switches. Off by default — it is a log,
    // and a long turn produces hundreds of rows.
    h('div', { key: 'floatevents', className: 'iw-settings-item' }, [
      h('span', { key: 'l', className: 'iw-settings-item-label' }, tr('settingsFloatEvents')),
      h('button', {
        key: 'b',
        type: 'button',
        className: `iw-gesture-chip${state.floatEvents === true ? ' on' : ''}`,
        title: tr('settingsFloatEventsHint'),
        onClick: () => store.setFloatEvents(state.floatEvents !== true),
      }, state.floatEvents === true ? tr('settingsOn') : tr('settingsOff')),
    ]),
    // 行数上限：卡片最多画多少行。数字输入，回车或失焦生效（填的值会被夹回范围，
    // 夹完把输入框改回真实生效值，免得显示和实际不一致）。
    h('div', { key: 'floatrows', className: 'iw-settings-maven' }, [
      h('div', { key: 'row', className: 'iw-settings-maven-row' }, [
        h('span', { key: 'l', className: 'iw-settings-item-label' }, tr('settingsFloatRows')),
        h('input', {
          key: 'i',
          className: 'iw-settings-input',
          type: 'number',
          min: IDE_FLOAT_ROW_LIMIT_MIN,
          max: IDE_FLOAT_ROW_LIMIT_MAX,
          step: 100,
          defaultValue: String(floatRows),
          title: tr('settingsFloatRowsHint'),
          onKeyDown: (event) => {
            if (event.key === 'Enter') event.currentTarget.blur()
          },
          onBlur: (event) => {
            store.setFloatRowLimit(event.target.value)
            const applied = store.getState().floatRowLimit
            if (Number.isFinite(applied)) event.target.value = String(applied)
          },
        }),
      ]),
      h('div', { key: 'hint', className: 'iw-gesture-hint' }, tr('settingsFloatRowsHint')),
    ]),
    h('div', { key: 'floatsize', className: 'iw-settings-item' }, [
      h('span', { key: 'l', className: 'iw-settings-item-label' }, tr('settingsFloatSize')),
      h('span', { key: 'v', className: 'iw-gesture-keys' }, `${floatWidth} × ${floatHeight} px`),
    ]),
    h('div', { key: 'sizehint', className: 'iw-gesture-hint' }, tr('settingsFloatSizeHint')),
    floatSizeStepper('floatw', tr('settingsFloatWidth'), floatWidth,
      IDE_FLOAT_MIN_WIDTH, IDE_FLOAT_MAX_WIDTH, IDE_FLOAT_DEFAULT_WIDTH,
      (next) => store.setFloatDefaultSize(next, floatHeight)),
    floatSizeStepper('floath', tr('settingsFloatHeight'), floatHeight,
      IDE_FLOAT_MIN_HEIGHT, IDE_FLOAT_MAX_HEIGHT, IDE_FLOAT_DEFAULT_HEIGHT,
      (next) => store.setFloatDefaultSize(floatWidth, next)),
  ])

  // Git 窗口的「是否脱离代码工作区」：默认关闭（只占工作区底部）。打开后它变成
  // 一条常驻底栏，切到对话 / 数据窗口 / 别的面板都还在。这是一个长期模式，所以
  // 放在设置里，而不是做成窗口头部一个顺手就能点到的按钮。
  const gitBody = h('div', { key: 'body', className: 'iw-settings-pane-body' }, [
    // 是否显示 Git 窗口：关掉之后打开代码工作区不再自动展开它（随时可用快捷键叫出来）。
    h('div', { key: 'open', className: 'iw-settings-item' }, [
      h('span', { key: 'l', className: 'iw-settings-item-label' }, tr('settingsGitWindowOpen')),
      h('button', {
        key: 'b',
        type: 'button',
        className: `iw-gesture-chip${state.gitWindowDefault !== false ? ' on' : ''}`,
        title: tr('settingsGitWindowOpenHint'),
        onClick: () => store.setGitWindowDefault(state.gitWindowDefault === false),
      }, state.gitWindowDefault !== false ? tr('settingsOn') : tr('settingsOff')),
    ]),
    h('div', { key: 'openhint', className: 'iw-gesture-hint' }, tr('settingsGitWindowOpenHint')),
    h('div', { key: 'detach', className: 'iw-settings-item' }, [
      h('span', { key: 'l', className: 'iw-settings-item-label' }, tr('settingsGitDetach')),
      h('button', {
        key: 'b',
        type: 'button',
        className: `iw-gesture-chip${state.gitWindowDetached === true ? ' on' : ''}`,
        title: tr('settingsGitDetachHint'),
        onClick: () => store.setGitWindowDetached(state.gitWindowDetached !== true),
      }, state.gitWindowDetached === true ? tr('settingsOn') : tr('settingsOff')),
    ]),
    h('div', { key: 'hint', className: 'iw-gesture-hint' }, tr('settingsGitDetachHint')),
  ])

  // 默认收起侧边栏：只决定进入代码工作区时要不要收起，工具栏的手动开关照常可用。
  const sidebarBody = h('div', { key: 'body', className: 'iw-settings-pane-body' }, [
    h('div', { key: 'collapse', className: 'iw-settings-item' }, [
      h('span', { key: 'l', className: 'iw-settings-item-label' }, tr('settingsSidebarDefaultCollapsed')),
      h('button', {
        key: 'b',
        type: 'button',
        className: `iw-gesture-chip${state.sidebarDefaultCollapsed !== false ? ' on' : ''}`,
        title: tr('settingsSidebarDefaultCollapsedHint'),
        onClick: () => {
          const next = state.sidebarDefaultCollapsed === false
          if (typeof onSidebarDefaultChange === 'function') onSidebarDefaultChange(next)
          else store.setSidebarDefaultCollapsed(next)
        },
      }, state.sidebarDefaultCollapsed !== false ? tr('settingsOn') : tr('settingsOff')),
    ]),
    h('div', { key: 'hint', className: 'iw-gesture-hint' }, tr('settingsSidebarDefaultCollapsedHint')),
  ])

  const panes = [
    { id: 'shortcuts', label: tr('gestureSection'), body: shortcutsBody },
    { id: 'sidebar', label: tr('settingsSidebarGroup'), body: sidebarBody },
    { id: 'font', label: tr('settingsFont'), body: fontBody },
    { id: 'deps', label: tr('settingsDepsGroup'), body: depsBody },
    { id: 'lsp', label: tr('settingsLspGroup'), count: IDE_LSP_SERVERS.length + 1, body: lspBody },
    { id: 'float', label: tr('settingsFloatGroup'), body: floatBody },
    { id: 'git', label: tr('settingsGitGroup'), body: gitBody },
  ]
  const activePane = panes.find((item) => item.id === pane) ?? panes[0]

  return h(React.Fragment, null, [
    h(IdeStyles, { key: 'style' }),
    h('div', { key: 'panel', className: 'iw-settings-wrap' }, [
      // 右上角：当前版本 + 是否有新版本 + 更新按钮。
      h('div', { key: 'head', className: 'iw-settings-head' }, [
        h(IdeVersionBadge, { key: 'version', tr }),
      ]),
      h('div', { key: 'split', className: 'iw-settings-section iw-settings-split' }, [
        h('div', { key: 'nav', className: 'iw-settings-nav', role: 'tablist' }, panes.map((item) => h('button', {
          key: item.id,
          type: 'button',
          role: 'tab',
          'aria-selected': item.id === activePane.id,
          className: `iw-settings-nav-item${item.id === activePane.id ? ' on' : ''}`,
          onClick: () => setPane(item.id),
        }, [
          h('span', { key: 'label', className: 'iw-settings-nav-label' }, item.label),
          item.count === undefined ? null : h('span', { key: 'count', className: 'iw-settings-nav-count' }, `${item.count}`),
        ]))),
        h('div', { key: 'pane', className: 'iw-settings-pane', role: 'tabpanel' }, activePane.body),
      ]),
    ]),
    fontMenuNode,
  ])
}

/**
 * Place a context menu the way editors do: at the pointer, growing upwards.
 *
 * The panel clips its content (`overflow: hidden`) and the shell confines fixed
 * popups to the panel wrapper, so the menu must stay inside `.iw-root`. The
 * height is measured after mount — a menu with sections and separators is
 * taller than any item count suggests, and guessing it left the menu far above
 * the pointer. Opening downwards when it fits and upwards from the pointer
 * otherwise is what makes the menu look attached to the click.
 */
/**
 * The lowest y of the panel that another pane is not covering.
 *
 * The bottom pane of another plugin (the git window) slides over the bottom of
 * the window and paints above this panel, so a popup placed there is hidden
 * behind it. Probing the hit test from the bottom up finds where that pane
 * starts without knowing anything about the other plugin.
 */
function idePanelBottom(root, rect, viewportHeight) {
  const limit = Math.min(viewportHeight - 8, rect.bottom - 8)
  if (typeof document === 'undefined' || typeof document.elementFromPoint !== 'function') return limit
  const x = Math.round(rect.left + Math.min(60, Math.max(12, rect.width / 2)))
  for (let y = Math.round(limit); y > rect.top + 24; y -= 6) {
    const element = document.elementFromPoint(x, y)
    if (element === null) continue
    if (root.contains(element)) return y
  }
  return limit
}

function useMenuPlacement(x, y, width, viewportOnly) {
  const ref = React.useRef(null)
  const [style, setStyle] = React.useState({
    left: `${x}px`,
    top: `${y}px`,
    visibility: 'hidden',
  })
  React.useLayoutEffect(() => {
    const node = ref.current
    if (node === null) return
    const height = node.getBoundingClientRect().height
    // 挂在面板外的浮窗（Git 窗口脱离后）不能被面板的矩形夹住：那样菜单会
    // 从鼠标位置「飞回」面板里。传 viewportOnly 时边界就是视口本身。
    const root = viewportOnly === true || typeof document === 'undefined' ? null : document.querySelector('.iw-root')
    const box = root?.getBoundingClientRect() ?? null
    const viewportWidth = globalThis.innerWidth || 1280
    const viewportHeight = globalThis.innerHeight || 800
    const top = box === null ? 8 : Math.max(8, box.top + 8)
    // Stop above the bottom pane: a popup behind it is worse than a shorter one.
    const bottom = box === null || root === null
      ? viewportHeight - 8
      : idePanelBottom(root, box, viewportHeight)
    const left = box === null ? 8 : Math.max(8, box.left + 8)
    const right = box === null ? viewportWidth - 8 : Math.min(viewportWidth - 8, box.right - 8)
    const size = typeof width === 'number' && width > 0 ? width : 240
    // Below the pointer when it fits, otherwise the menu's bottom sits at the
    // pointer and it grows upwards; a menu taller than the panel scrolls.
    const placedTop = Math.min(y + height <= bottom ? y : Math.max(top, y - height), Math.max(top, bottom - height))
    setStyle({
      left: `${Math.min(Math.max(x, left), Math.max(left, right - size))}px`,
      top: `${placedTop}px`,
      // Cap the height to the space that is actually left below the anchor: the
      // usage and call-chain popups grow as results arrive, and without this
      // they grew straight into the pane below (their bodies scroll instead).
      maxHeight: `${Math.max(140, bottom - placedTop)}px`,
      visibility: 'visible',
    })
  }, [x, y, width, viewportOnly])
  return { ref, style }
}

/**
 * The tab context menu, mirroring the editor's.
 *
 * Items that need data this plugin does not own — DSH keeps no draft API for
 * 「添加到智能体上下文」 — copy an `@`-reference instead and say so, rather than
 * pretending to do something.
 */
function IdeTabMenu({ store, state, tr, copy }) {
  const menu = state.tabMenu
  const placement = useMenuPlacement(menu?.x ?? 0, menu?.y ?? 0, 240)
  if (menu === null || menu === undefined) return null
  const path = menu.path
  const tab = state.tabs.find((entry) => entry.path === path)
  if (tab === undefined) return null
  const run = (action) => () => {
    store.setTabMenu(null)
    action()
  }
  // Icons on the left and the label next to them, the way an editor's menu reads.
  const items = [
    { key: 'close', icon: IdeCloseIcon, label: tr('tabMenuClose'), run: () => store.closeTab(path) },
    { key: 'others', icon: IdeLayersIcon, label: tr('tabMenuCloseOthers'), run: () => store.closeOthers(path) },
    { key: 'all', icon: IdeStackIcon, label: tr('tabMenuCloseAll'), run: () => store.closeAllTabs() },
    { key: 'unmodified', icon: IdeDotIcon, label: tr('tabMenuCloseUnmodified'), run: () => store.closeUnmodified() },
    { key: 'left', icon: IdeMenuArrowLeftIcon, label: tr('tabMenuCloseLeft'), run: () => store.closeToLeft(path) },
    { key: 'right', icon: IdeMenuArrowRightIcon, label: tr('tabMenuCloseRight'), run: () => store.closeToRight(path) },
    { key: 'readonly', icon: IdeLockIcon, label: tr('tabMenuCloseReadOnly'), run: () => store.closeReadOnly() },
    { key: 'sep1', separator: true },
    { key: 'context', icon: IdeAtIcon, label: tr('tabMenuAddToContext'), run: () => copy(`@${path}`) },
    { key: 'copy', icon: IdeCopyIcon, label: tr('tabMenuCopyPath'), run: () => copy(path) },
  ]
  return h(React.Fragment, null, [
    h(IdeStyles, { key: 'style' }),
    h('div', {
      key: 'backdrop',
      className: 'iw-menu-backdrop',
      onPointerDown: () => store.setTabMenu(null),
      onContextMenu: (event) => {
        event.preventDefault()
        store.setTabMenu(null)
      },
    }, h('div', {
      key: 'menu',
      className: 'iw-menu',
      role: 'menu',
      'aria-label': tr('tabMenuLabel'),
      ref: placement.ref,
      style: placement.style,
      onPointerDown: (event) => event.stopPropagation(),
    }, items.map((item) => (item.separator === true
      ? h('div', { key: item.key, className: 'iw-menu-sep' })
      : h('button', {
        key: item.key,
        type: 'button',
        role: 'menuitem',
        className: 'iw-menu-item',
        onClick: run(item.run),
      }, [
        h('span', { key: 'ic', className: 'iw-menu-icon' }, h(item.icon, { size: 13 })),
        h('span', { key: 'lb', className: 'iw-menu-label' }, item.label),
      ]))))),
  ])
}

/**
 * The source context menu: a symbol's name, its `@` reference, or that
 * reference handed to the conversation.
 *
 * A jar tab has no workspace path to hand over, so it keeps the copy-name item
 * only rather than offering a reference that would not resolve.
 */
function IdeSymbolMenu({ store, state, tr, copy, onReferenceToChat }) {
  const menu = state.codeSymbolMenu
  const placement = useMenuPlacement(menu?.x ?? 0, menu?.y ?? 0, 240)
  if (menu === null || menu === undefined) return null
  const close = () => store.setCodeSymbolMenu(null)
  const run = (action) => () => {
    close()
    action()
  }
  const name = menu.symbol === '' ? ideBasename(menu.path) : menu.symbol
  const mention = ideReferenceMention(ideRelativeTo(state.rootPath, menu.path), false)
  // A method or field reference without its line is only half the answer: the
  // line says *where*, the name says *what*. Both are needed for the other side
  // to read that member instead of guessing inside the file.
  const anchor = menu.line > 0 ? `#L${menu.line}` : ''
  const symbolName = String(menu.symbol ?? '').trim()
  const lineSuffix = `${anchor}${symbolName === '' ? '' : ` ${symbolName}`}`
  // 引用格式：com.x.Y#member；同名方法要带参数类型（异步读文件才能判断）。
  // 拿不到（非源码）时退回 @路径#L 行 名字。
  const fallbackReference = `${mention}${lineSuffix}`
  const withReference = (action) => run(() => {
    void ideSymbolReferenceOf(store, menu.path, symbolName, menu.line)
      .then((reference) => action(reference === '' ? fallbackReference : reference))
  })
  const items = [
    { key: 'name', icon: IdeCopyIcon, label: tr('symbolMenuCopyName'), run: run(() => copy(name)) },
    {
      key: 'find',
      icon: IdeSearchIcon,
      label: tr('menuFind'),
      shortcut: 'find-in-file',
      run: run(() => store.setFindRequest({ query: String(name) })),
    },
  ]
  if (menu.jar !== true) {
    items.push({ key: 'ref', icon: IdeLinkIcon, label: tr('symbolMenuCopyReference'), run: withReference((reference) => copy(reference)) })
    if (ideDataWindowAvailable() && /\.(java|kt)$/i.test(menu.path)) {
      items.push({
        key: 'data-window-table',
        icon: IdeFileIcon,
        label: tr('symbolMenuOpenTableInDataWindow'),
        shortcut: 'open-table',
        run: run(() => { void ideDataWindowOpenEntity(store, tr, state.rootPath, menu.path) }),
      })
    }
    if (ideDataWindowAvailable() && /Mapper\.(java|kt)$/i.test(menu.path)) {
      items.push({
        key: 'data-window',
        icon: IdeLinkIcon,
        label: tr('symbolMenuOpenInDataWindow'),
        shortcut: 'open-table',
        run: run(() => {
          void ideDataWindowOpenMapper(store, tr, state.rootPath, menu.path, symbolName, menu.line)
        }),
      })
    }
    items.push({
      key: 'chat',
      icon: IdeAtIcon,
      label: tr('symbolMenuReferenceToChat'),
      shortcut: 'copy-reference',
      run: withReference((reference) => {
        void onReferenceToChat(menu.path, false, lineSuffix, reference)
      }),
    })
  }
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
      'aria-label': tr('symbolMenuLabel'),
      ref: placement.ref,
      style: placement.style,
      onPointerDown: (event) => event.stopPropagation(),
    }, items.map((item) => h('button', {
      key: item.key,
      type: 'button',
      role: 'menuitem',
      className: 'iw-menu-item',
      ...ideShortcutTipAttributes(item.label, item.shortcut, state, tr),
      onClick: item.run,
    }, [
      h('span', { key: 'ic', className: 'iw-menu-icon' }, h(item.icon, { size: 13 })),
      h('span', { key: 'lb', className: 'iw-menu-label' }, item.label),
    ])))),
  ])
}

/** The code gutter's context menu: Git annotate for this file. */
function IdeGutterMenu({ store, state, tr }) {
  const menu = state.codeMenu
  const placement = useMenuPlacement(menu?.x ?? 0, menu?.y ?? 0, 240)
  if (menu === null || menu === undefined) return null
  const path = menu.path
  const on = state.annotate?.[path] === true
  const run = (action) => () => {
    store.setCodeMenu(null)
    action()
  }
  const selection = String(menu.selection ?? '')
  // 从源码上右键进来（有选中文本）只给查找；从行号/Git 条进来才带注解开关。
  const items = menu.source === 'source'
    ? [{
      key: 'find',
      icon: IdeSearchIcon,
      label: tr('menuFind'),
      shortcut: 'find-in-file',
      run: () => store.setFindRequest({ query: selection }),
    }]
    : [
      {
        key: 'annotate',
        icon: IdeClockIcon,
        label: on ? tr('gutterMenuUnannotate') : tr('gutterMenuAnnotate'),
        run: () => store.toggleAnnotate(path),
      },
      {
        key: 'find',
        icon: IdeSearchIcon,
        label: tr('menuFind'),
        shortcut: 'find-in-file',
        run: () => store.setFindRequest({ query: selection }),
      },
    ]
  return h(React.Fragment, null, [
    h(IdeStyles, { key: 'style' }),
    h('div', {
      key: 'backdrop',
      className: 'iw-menu-backdrop',
      onPointerDown: () => store.setCodeMenu(null),
      onContextMenu: (event) => {
        event.preventDefault()
        store.setCodeMenu(null)
      },
    }, h('div', {
      key: 'menu',
      className: 'iw-menu',
      role: 'menu',
      'aria-label': tr('gutterMenuLabel'),
      ref: placement.ref,
      style: placement.style,
      onPointerDown: (event) => event.stopPropagation(),
    }, items.map((item) => h('button', {
      key: item.key,
      type: 'button',
      role: 'menuitem',
      className: 'iw-menu-item',
      ...ideShortcutTipAttributes(item.label, item.shortcut, state, tr),
      onClick: run(item.run),
    }, [
      h('span', { key: 'ic', className: 'iw-menu-icon' }, h(item.icon, { size: 13 })),
      h('span', { key: 'lb', className: 'iw-menu-label' }, item.label),
    ])))),
  ])
}
