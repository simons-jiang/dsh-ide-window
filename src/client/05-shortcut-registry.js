/**
 * Every shortcut of the code workspace, in one place.
 *
 * Add a new shortcut here and it shows up in the settings section automatically:
 * `key` entries are registered in DSH's shortcut catalog (and therefore listed in
 * DSH's own 「编辑快捷键」 dialog), `gesture` entries are edited in this plugin's
 * row, and `fixed` entries document a click sequence or a hand-written listener
 * that DSH's catalog cannot express. Nothing else in the plugin may hard-code a
 * key, a modifier or a timing window for its own commands.
 */

/** Modifier order used everywhere, so bindings normalize the same way. */
const IDE_SHORTCUT_MODIFIERS = ['control', 'alt', 'shift', 'meta']

/** Physical codes a bare modifier press must never be saved as. */
const IDE_MODIFIER_CODES = new Set([
  'ControlLeft', 'ControlRight', 'AltLeft', 'AltRight', 'ShiftLeft', 'ShiftRight', 'MetaLeft', 'MetaRight',
])

/** Keycap glyphs for the non-letter codes this plugin binds. */
const IDE_KEYCAPS = { Slash: '/', Comma: ',', Period: '.', Backslash: '\\', Backquote: '`', Minus: '-', Equal: '=' }

/** The two click gestures; a third (`shift`) is not a navigation gesture. */
const IDE_GESTURE_CHOICES = ['double', 'meta', 'alt']

/** Locale keys for each gesture choice. */
const IDE_GESTURE_KEYS = { double: 'gestureDouble', meta: 'gestureMeta', ctrl: 'gestureCtrl', alt: 'gestureAlt' }

/**
 * The gestures the settings dropdown offers on one platform.
 *
 * macOS can tell ⌘ from ^, so both are offered; elsewhere the primary modifier
 * *is* Ctrl, so a separate Ctrl entry would be the same physical gesture.
 */
function ideGestureChoices(platform) {
  return idePlatformOf(platform).gestureChoices()
}

/**
 * The registry.
 *
 * - `key`: registered through `ctx.shortcuts`, rebindable in DSH's dialog.
 * - `gesture`: a pointer gesture, rebindable in this plugin's settings row.
 * - `fixed`: a sequence or listener DSH cannot bind; shown read-only so the
 *   section still documents every shortcut the workspace owns.
 */
const IDE_SHORTCUTS = [
  {
    id: 'dsh-ide-window.toggle',
    kind: 'key',
    labelKey: 'shortcutToggle',
    aliases: ['code', 'workspace', 'ide', 'panel', '代码', '工作区', '代码工作区'],
    defaults: {
      desktop: { code: 'Digit2', modifiers: ['primary'] },
      web: { code: 'KeyI', modifiers: ['primary', 'alt'] },
    },
    action: 'toggle',
  },
  {
    id: 'dsh-ide-window.back-to-chat',
    kind: 'key',
    labelKey: 'shortcutBackToChat',
    aliases: ['conversation', 'chat', 'back', '对话', '返回', '代码工作区'],
    defaults: {
      desktop: { code: 'Digit1', modifiers: ['primary'] },
      web: { code: 'KeyU', modifiers: ['primary', 'alt'] },
    },
    action: 'back',
  },
  {
    id: 'dsh-ide-window.git-window',
    kind: 'key',
    labelKey: 'shortcutGitWindow',
    aliases: ['git', 'git window', 'history', 'log', 'Git 窗口', '提交历史', '版本'],
    defaults: {
      // Alt+1 / Alt+2 对应悬浮球弧线上的前两颗圆钮：Git 窗口与终端。后面再加
      // 窗口就顺延 Alt+3 / Alt+4，别再混用 Shift，免得和输入框里的字符冲突。
      desktop: { code: 'Digit1', modifiers: ['alt'] },
      web: { code: 'Digit1', modifiers: ['alt'] },
    },
    action: 'git-window',
  },
  {
    id: 'dsh-ide-window.terminal',
    kind: 'key',
    labelKey: 'shortcutTerminal',
    aliases: ['terminal', 'shell', 'terminal window', '终端', '命令行'],
    defaults: {
      desktop: { code: 'Digit2', modifiers: ['alt'] },
      web: { code: 'Digit2', modifiers: ['alt'] },
    },
    action: 'float-terminal',
  },
  {
    id: 'dsh-ide-window.float-toggle',
    kind: 'key',
    labelKey: 'shortcutFloatToggle',
    aliases: ['float', 'assistant', 'card', '悬浮', '悬浮框', '助手', '浮窗'],
    // Shift+Space 与右下角悬浮球配套；弧线上的 Git / 终端两颗钮走 Alt+1 / Alt+2。
    defaults: {
      desktop: { code: 'Space', modifiers: ['shift'] },
      web: { code: 'Space', modifiers: ['shift'] },
    },
    action: 'float-toggle',
  },
  {
    id: 'code-workspace.search-everywhere',
    kind: 'sequence',
    labelKey: 'shortcutSearchEverywhere',
    // A double press of one key: the listener compares `event.key`, so ShiftLeft
    // and ShiftRight both count and a user can pick any key.
    defaults: { desktop: { key: 'Shift' }, web: { key: 'Shift' } },
    windowMs: 400,
    action: 'palette',
  },
  {
    id: 'code-workspace.find-in-file',
    kind: 'key',
    labelKey: 'shortcutFindInFile',
    aliases: ['find', 'findinfle', '查找', '搜索'],
    // 面板内的文件查找；面板自己派发，不走全局命令。
    defaults: {
      desktop: { code: 'KeyF', modifiers: ['primary'] },
      web: { code: 'KeyF', modifiers: ['primary'] },
    },
    action: 'find-in-file',
  },
  {
    id: 'code-workspace.screenshot',
    kind: 'key',
    labelKey: 'shortcutScreenshot',
    aliases: ['screenshot', 'capture', 'shot', '截图', '截屏'],
    // ⌘⇧4 belongs to macOS itself, so the workspace uses its own combination.
    defaults: {
      desktop: { code: 'KeyS', modifiers: ['primary', 'shift'] },
      web: { code: 'KeyS', modifiers: ['primary', 'shift'] },
    },
    action: 'screenshot',
  },
  {
    id: 'code-workspace.copy-reference-to-chat',
    kind: 'key',
    labelKey: 'shortcutCopyReference',
    aliases: ['reference', 'copy', 'chat', '引用', '复制引用', '对话'],
    // ⌘⇧C copies a reference; on the Web runtime Ctrl+Shift+C belongs to
    // the browser's inspector, so that one uses ⌥ instead of ⇧.
    defaults: {
      desktop: { code: 'KeyC', modifiers: ['primary', 'shift'] },
      web: { code: 'KeyC', modifiers: ['primary', 'alt'] },
    },
    action: 'copy-reference',
  },
  {
    id: 'code-workspace.open-table',
    kind: 'key',
    labelKey: 'shortcutOpenTable',
    aliases: ['data', 'table', 'sql', '数据窗口', '打开表', '数据'],
    defaults: {
      desktop: { code: 'KeyT', modifiers: ['primary', 'alt'] },
      web: { code: 'KeyT', modifiers: ['primary', 'alt'] },
    },
    action: 'open-table',
  },
  {
    id: 'code-workspace.gesture-definition',
    kind: 'gesture',
    labelKey: 'gestureDefinition',
    action: 'definition',
  },
  {
    id: 'code-workspace.gesture-usages',
    kind: 'gesture',
    labelKey: 'gestureUsages',
    action: 'usages',
  },
  {
    id: 'code-workspace.gesture-chain',
    kind: 'gesture',
    labelKey: 'gestureChain',
    action: 'chain',
  },
]

/**
 * The binding a keyboard event describes, or `undefined` for a bare modifier.
 *
 * `primary` is resolved against the platform by the caller, so captured bindings
 * stay platform-neutral.
 */
function ideBindingFromEvent(event, platform) {
  const code = typeof event?.code === 'string' ? event.code : ''
  if (code === '' || IDE_MODIFIER_CODES.has(code)) return undefined
  const modifiers = []
  if (platform === 'macos' ? event.metaKey === true : event.ctrlKey === true) modifiers.push('primary')
  if (platform === 'macos' && event.ctrlKey === true) modifiers.push('control')
  if (event.altKey === true) modifiers.push('alt')
  if (event.shiftKey === true) modifiers.push('shift')
  return { code, modifiers }
}

/**
 * Whether a keyboard event is exactly this binding (no extra, no missing modifier).
 *
 * `primary` is resolved against the platform, so one stored binding works on macOS
 * and on Windows/Linux alike.
 */
function ideBindingMatches(binding, event, platform) {
  if (binding === null || typeof binding?.code !== 'string') return false
  if (event.code !== binding.code) return false
  const wanted = new Set(binding.modifiers.map((modifier) => (
    modifier === 'primary' ? (platform === 'macos' ? 'meta' : 'control') : modifier
  )))
  const held = new Set()
  if (event.metaKey === true) held.add('meta')
  if (event.ctrlKey === true) held.add('control')
  if (event.altKey === true) held.add('alt')
  if (event.shiftKey === true) held.add('shift')
  if (wanted.size !== held.size) return false
  for (const modifier of wanted) if (!held.has(modifier)) return false
  return true
}

/**
 * 输入框里能不能抢这个键。
 *
 * 带修饰键的组合（⌘/Ctrl/⌥/**Shift**）在输入框里也生效；纯键让输入框先处理，
 * 避免抢打字。这里按**绑定**判断而不是看事件的 meta/ctrl/alt——早先那样写漏掉了
 * Shift，于是 `Shift+空格`（用户把悬浮框开关绑到它上面）在输入框里被当成纯键吞掉，
 * 光标一进输入框就叫不出悬浮框（用户实测）。
 */
function ideShortcutAllowedInInput(binding, action, editable) {
  if (editable !== true) return true
  // ⌘1 / Ctrl+1 回对话：即使在输入框里也应该生效。
  if (action === 'back') return true
  return Array.isArray(binding?.modifiers) && binding.modifiers.length > 0
}

/** One binding's keycaps, in the order the platform prints them. */
function ideBindingKeys(binding, platform) {
  if (binding === null || typeof binding?.code !== 'string') return []
  const glyphs = idePlatformOf(platform).bindingGlyphs()
  const held = new Set(binding.modifiers.map((modifier) => (
    modifier === 'primary' ? (platform === 'macos' ? 'meta' : 'control') : modifier
  )))
  const keys = []
  for (const modifier of ['control', 'alt', 'shift', 'meta']) {
    if (held.has(modifier)) keys.push(glyphs[modifier])
  }
  const code = binding.code
  const label = code.startsWith('Key') ? code.slice(3)
    : code.startsWith('Digit') ? code.slice(5)
      : IDE_KEYCAPS[code] ?? code
  keys.push(label)
  return keys
}

/** Filled in by `apply()` so every fragment resolves defaults the same way. */
const ideRuntimeContext = { platform: 'macos', runtime: 'desktop' }

/** The shipped default for a key-press sequence on this runtime. */
function ideSequenceDefault(command, runtime) {
  const table = command?.defaults ?? {}
  return (runtime === 'web' ? table.web : table.desktop) ?? table.desktop ?? { key: 'Shift' }
}

/** How a sequence is written in the UI: 「双击 Shift」. */
function ideSequenceLabel(sequence, tr) {
  const key = typeof sequence?.key === 'string' && sequence.key !== '' ? sequence.key : 'Shift'
  return `${typeof tr === 'function' ? tr('gestureDouble') : '双击'} ${key}`
}

/**
 * Advance the double-press state machine.
 *
 * @param last - previous `{ key, at }` (mutated by the caller with the result).
 * @param event - the `keydown` event under test.
 * @param sequence - the configured `{ key }`.
 * @param windowMs - how close the two presses must be.
 * @returns `{ hit, next }` — whether the sequence fired, and the state to keep.
 */
function ideSequenceHit(last, event, sequence, windowMs) {
  if (event?.repeat === true) return { hit: false, next: last }
  const key = typeof event?.key === 'string' ? event.key : ''
  if (key === '') return { hit: false, next: last }
  const now = Date.now()
  if (sequence?.key === key && last?.key === key && now - last.at <= windowMs) {
    return { hit: true, next: { key: '', at: 0 } }
  }
  return { hit: false, next: { key, at: now } }
}

/** The shipped default for one keyboard command on this runtime. */
function ideShortcutDefault(command, runtime) {
  const table = command?.defaults ?? {}
  return (runtime === 'web' ? table.web : table.desktop) ?? table.desktop ?? null
}

/** One binding as one readable keycap string: `⌘⇧S` on macOS, `Ctrl+Shift+S` elsewhere. */
function ideBindingLabel(binding, platform) {
  const keys = ideBindingKeys(binding, platform)
  return keys.length === 0 ? '' : keys.join(platform === 'macos' ? '' : '+')
}

/**
 * The shortcut currently in force for one command, ready to show in a tooltip.
 *
 * `command` is a registry entry, or its `id` / `action`; a string is handy at
 * call sites that do not already have the entry. Gestures have no standalone
 * keycap and return an empty string. User overrides are honoured, so a tooltip
 * follows a rebind without a reload.
 */
function ideShortcutLabel(command, state, tr, platform = ideRuntimeContext.platform, runtime = ideRuntimeContext.runtime) {
  const entry = typeof command === 'string'
    ? IDE_SHORTCUTS.find((item) => item.id === command || item.action === command)
    : command
  if (entry === undefined || entry === null) return ''
  if (entry.kind === 'sequence') {
    const sequence = state?.shortcutBindings?.[entry.id] ?? ideSequenceDefault(entry, runtime)
    return ideSequenceLabel(sequence, tr)
  }
  if (entry.kind !== 'key') return ''
  const binding = state?.shortcutBindings?.[entry.id] ?? ideShortcutDefault(entry, runtime)
  return ideBindingLabel(binding, platform)
}

/**
 * A button's hover text with its current shortcut appended.
 *
 * The label is the button's own localized name; the wrapper adds the locale's
 * punctuation around the live keycap text. When the command is unbound (or the
 * entry is a gesture), the plain label is returned.
 */
function ideShortcutTip(label, command, state, tr, platform = ideRuntimeContext.platform, runtime = ideRuntimeContext.runtime) {
  const shortcut = ideShortcutLabel(command, state, tr, platform, runtime)
  if (shortcut === '') return label
  if (typeof tr === 'function') return tr('shortcutTip', { label, shortcut })
  return `${label} (${shortcut})`
}

/**
 * The props for a control whose shortcut hint should appear immediately.
 *
 * Keeping `title` gives the browser its own accessible fallback (and keeps the
 * existing title assertions working); `data-iw-tip` is what the always-mounted
 * `IdeQuickTip` listens for, so the visible bubble no longer waits for the
 * browser's native ~500ms title delay. An absent command produces no tip.
 */
function ideShortcutTipAttributes(label, command, state, tr, platform = ideRuntimeContext.platform, runtime = ideRuntimeContext.runtime) {
  if (command === undefined || command === null) return {}
  const tip = ideShortcutTip(label, command, state, tr, platform, runtime)
  return { title: tip, 'data-iw-tip': tip }
}
