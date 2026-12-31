/**
 * Glyphs. Every icon is a plain inline SVG drawn with `currentColor`, so the
 * host theme's text colour drives it and no stylesheet has to know about them.
 */

/** Shared wrapping element: 16px box, stroke-only body. */
function ideSvg(size, children, strokeWidth = 1.3) {
  return h('svg', {
    width: size,
    height: size,
    viewBox: '0 0 16 16',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    'aria-hidden': 'true',
    focusable: 'false',
  }, children)
}

/**
 * The 14px glyphs the composer's `/` and `@` rows use. One switch keeps the
 * set small; DSH draws these at 14px in `--dsw-alias-menu-icon`, so every path
 * is authored on the same 16 grid and scaled down.
 */
function IdeMenuGlyph({ kind = 'file', size = 14 }) {
  const paths = {
    // 文件：别针夹一页纸
    file: ['M5.2 4.4h3.6l2.4 2.4v4.8H5.2z', 'M5.2 8.6h5.4'],
    // 目标：同心圆 + 十字
    goal: ['M8 13.4A5.4 5.4 0 1 0 8 2.6a5.4 5.4 0 0 0 0 10.8z', 'M8 9.9A1.9 1.9 0 1 0 8 6.1a1.9 1.9 0 0 0 0 3.8z'],
    // 计划：勾选清单
    plan: ['M3.2 4.2h.01M5.6 4.2h7.2', 'M3.2 8h.01M5.6 8h7.2', 'M3.2 11.8h.01M5.6 11.8h7.2'],
    // 反馈：纸飞机
    feedback: ['M13.4 2.6 2.6 7.1l4.2 1.6 1.6 4.2z', 'M13.4 2.6 8.8 8.7'],
    // 变更日志：带条目横线的文档
    changelog: ['M4 2.6h5.4l2.4 2.4v8.4H4z', 'M6 7h4.2', 'M6 9.4h4.2', 'M6 11.8h2.2'],
    // 压缩：向内收拢的两条线
    compact: ['M8 2.8v3.4M8 9.8v3.4', 'M6.2 4.6 8 6.4l1.8-1.8', 'M6.2 11.4 8 9.6l1.8 1.8'],
    // 权限：盾牌
    permission: ['M8 2.4 12.6 4v4.1c0 2.5-1.9 4.3-4.6 5.2-2.7-.9-4.6-2.7-4.6-5.2V4z', 'M6.1 7.9 7.4 9.2l2.6-2.6'],
    // 模型：滑杆
    model: ['M3 5.2h10M3 10.8h10', 'M6.2 3.5v3.4M10.4 9.1v3.4'],
    // 下载日志：向下的箭头落到托盘
    export: ['M8 2.8v6.4', 'M5.4 6.9 8 9.5l2.6-2.6', 'M3.4 12.6h9.2'],
    // 技能：星芒
    skill: ['M8 2.6l1.2 3.2 3.2 1.2-3.2 1.2L8 11.4 6.8 8.2 3.6 7l3.2-1.2z'],
    // 对话：气泡
    chat: ['M3.2 4.2h9.6v6.2H7.8L4.6 13V10.4H3.2z'],
    // 文件夹
    folder: ['M2.8 5h4l1.2 1.6h5.2V12H2.8z'],
    // 命令（兜底）
    command: ['M6.2 3.6 3.4 8l2.8 4.4', 'M9.8 3.6 12.6 8l-2.8 4.4'],
    // 上下文 / 通用工具
    tool: ['M8 2.8 13 8l-5 5.2L3 8z'],
  }
  const children = (paths[kind] ?? paths.file).map((d, index) => h('path', { key: `p${index}`, d }))
  return ideSvg(size, children)
}

/** Terminal prompt (`>_`): marks a Tool step in the conversation. */
function IdeTerminalIcon({ size = 15 }) {
  return ideSvg(size, [
    h('rect', { key: 'r', x: 1.4, y: 2.6, width: 13.2, height: 10.8, rx: 3 }),
    h('path', { key: 'p', d: 'M4.6 6.4 6.6 8 4.6 9.6' }),
    h('path', { key: 'u', d: 'M8.4 10h3' }),
  ])
}

/** Sparkle: the conversation's 「深度求索中」 marker. */
function IdeSparkleIcon({ size = 15 }) {
  return ideSvg(size, [
    h('path', { key: 'a', d: 'M8 2.2l1.15 3.05L12.2 6.4 9.15 7.55 8 10.6 6.85 7.55 3.8 6.4 6.85 5.25z' }),
    h('path', { key: 'b', d: 'M12.4 10.6l.55 1.45 1.45.55-1.45.55-.55 1.45-.55-1.45-1.45-.55 1.45-.55z' }),
  ])
}

/** Chevron used by the tree rows. */
function IdeChevron({ open, size = 12 }) {
  return ideSvg(size, [
    h('path', {
      key: 'p',
      d: open ? 'M4 6.5 8 10.5 12 6.5' : 'M6.5 4 10.5 8 6.5 12',
    }),
  ])
}

/**
 * Folder glyph: a 1.5px line folder that shares the language of the shipped
 * icons. Expanded folders open the front flap instead of dropping into a
 * different shape, so the tree keeps one silhouette while it unfolds.
 */
function IdeFolderIcon({ open, size = 14 }) {
  return ideSvg(size, [
    h('path', {
      key: 'body',
      d: open
        ? 'M1.9 12.05V4.6c0-.7.55-1.25 1.25-1.25h2.85l1.2 1.4h5.65c.7 0 1.25.55 1.25 1.25v1.15H4.35L3.2 12.05H1.9Z'
        : 'M1.9 12.05V4.6c0-.7.55-1.25 1.25-1.25h2.85l1.2 1.4h5.65c.7 0 1.25.55 1.25 1.25v6.05c0 .7-.55 1.25-1.25 1.25H3.15c-.7 0-1.25-.55-1.25-1.25Z',
    }),
    open
      ? h('path', { key: 'flap', d: 'M4.35 13.4l1.2-4.85h8.55l-1.2 4.85H4.35Z' })
      : null,
  ], 1.5)
}

/** Page outline and its folded corner, shared by every document glyph. */
const IDE_PAGE_PATH = 'M3.6 2.1h5l3.6 3.5v7.8c0 .4-.3.7-.7.7H3.6a.7.7 0 0 1-.7-.7V2.8c0-.4.3-.7.7-.7Z'
const IDE_PAGE_FOLD = 'M8.6 2.3v3.5h3.5'

/** Colour families a file's extension maps to, for the tab and tree tint. */
function ideTintOf(lang) {
  if (lang === 'java') return '#e8a33d'
  if (lang === 'kotlin' || lang === 'scala' || lang === 'groovy') return '#b58cf0'
  if (lang === 'js' || lang === 'ts') return '#e5c07b'
  if (lang === 'json' || lang === 'yaml' || lang === 'toml' || lang === 'conf' || lang === 'properties') return '#89c07a'
  if (lang === 'xml' || lang === 'html') return '#e08f6a'
  if (lang === 'css') return '#6fb3e0'
  if (lang === 'md' || lang === 'txt') return '#9aa4b2'
  if (lang === 'py' || lang === 'go' || lang === 'rs' || lang === 'c' || lang === 'cpp' || lang === 'cs' || lang === 'php' || lang === 'rb' || lang === 'swift') return '#63c8b8'
  if (lang === 'sh' || lang === 'sql' || lang === 'dockerfile' || lang === 'proto') return '#8fb8e8'
  return '#8b95a5'
}

/** Document glyph: a 1.5px outline in the language tint, like the folder. */
function IdeFileIcon({ lang, size = 14 }) {
  const tint = ideTintOf(lang)
  return h('svg', {
    width: size,
    height: size,
    viewBox: '0 0 16 16',
    fill: 'none',
    stroke: tint,
    strokeWidth: 1.5,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    'aria-hidden': 'true',
    focusable: 'false',
    style: { display: 'block' },
  }, [
    h('path', { key: 'page', d: IDE_PAGE_PATH }),
    h('path', { key: 'fold', d: IDE_PAGE_FOLD }),
  ])
}

/** The letter a Java type badge carries. */
function ideJavaLetter(kind) {
  if (kind === 'interface') return 'I'
  if (kind === 'enum') return 'E'
  if (kind === 'annotation') return '@'
  if (kind === 'record') return 'R'
  if (kind === 'class') return 'C'
  return 'J'
}

/** The colour of a Java type badge. */
function ideJavaTint(kind) {
  if (kind === 'interface') return '#7fb33f'
  if (kind === 'enum') return '#d9963f'
  if (kind === 'annotation') return '#9aa4b2'
  if (kind === 'record' || kind === 'class') return '#4f8fd8'
  return '#8b95a5'
}

/** Java type badge: a 1.5px ring carrying the type letter. */
function IdeJavaIcon({ kind, size = 16 }) {
  const tint = ideJavaTint(kind)
  const letter = ideJavaLetter(kind)
  return h('svg', {
    width: size,
    height: size,
    viewBox: '0 0 16 16',
    fill: 'none',
    'aria-hidden': 'true',
    focusable: 'false',
    style: { display: 'block' },
  }, [
    h('circle', { key: 'ring', cx: 8, cy: 8, r: 6.1, stroke: tint, strokeWidth: 1.5 }),
    h('text', {
      key: 'letter',
      x: 8,
      y: 10.55,
      textAnchor: 'middle',
      fontSize: letter === '@' ? 6.9 : 7.7,
      fontWeight: 600,
      fill: tint,
      fontFamily: 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif',
    }, letter),
  ])
}

/** Method badge: a ring with `m`, the same construction as the Java badges. */
function IdeMethodIcon({ size = 16 }) {
  const tint = '#b48ead'
  return h('svg', {
    width: size,
    height: size,
    viewBox: '0 0 16 16',
    fill: 'none',
    'aria-hidden': 'true',
    focusable: 'false',
    style: { display: 'block' },
  }, [
    h('circle', { key: 'ring', cx: 8, cy: 8, r: 6.1, stroke: tint, strokeWidth: 1.5 }),
    h('text', {
      key: 'letter',
      x: 8,
      y: 10.55,
      textAnchor: 'middle',
      fontSize: 7.7,
      fontWeight: 600,
      fill: tint,
      fontFamily: 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif',
    }, 'm'),
  ])
}

/** The corner letter of a file: the first letter of its type. */
function ideFileLetter(name) {
  const text = typeof name === 'string' ? name : ''
  // A dotfile (`.gitignore`) has no name before its dot: treat the part after
  // the leading dot as the type, the way an editor shows it.
  const trimmed = text.startsWith('.') ? text.slice(1) : text
  const dot = trimmed.lastIndexOf('.')
  const stem = dot >= 0 && dot < trimmed.length - 1 ? trimmed.slice(dot + 1) : trimmed
  const first = stem.trim().charAt(0)
  return first === '' ? '?' : first.toUpperCase()
}

/** Document glyph with the type's initial in the corner. */
function IdeFileBadgeIcon({ letter, tint, size = 16 }) {
  return h('svg', {
    width: size,
    height: size,
    viewBox: '0 0 16 16',
    fill: 'none',
    'aria-hidden': 'true',
    focusable: 'false',
    style: { display: 'block' },
  }, [
    h('path', {
      key: 'page',
      d: IDE_PAGE_PATH,
      stroke: tint,
      strokeWidth: 1.5,
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
    }),
    h('path', {
      key: 'fold',
      d: IDE_PAGE_FOLD,
      stroke: tint,
      strokeWidth: 1.5,
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
    }),
    // Centred in the page: a corner letter collided with the outline at tree
    // sizes and read as a smudge.
    h('text', {
      key: 'badge',
      x: 8,
      y: 10.9,
      textAnchor: 'middle',
      fontSize: 6.8,
      fontWeight: 600,
      fill: tint,
      fontFamily: 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif',
    }, letter),
  ])
}

/**
 * One icon size for every file-shaped glyph: the tree and the tabs must read as
 * the same editor, so neither chooses its own.
 */
const IDE_ENTRY_ICON_SIZE = 21

/** Folders sit at 20px: one pixel slimmer than the file badge, by request. */
const IDE_FOLDER_ICON_SIZE = 20

/**
 * The icon for one file, by what it is: a Java type keeps its declaration
 * letter, anything else is a document with the type's initial in the corner.
 */
function IdeEntryIcon({ name, kind = '', size = IDE_ENTRY_ICON_SIZE }) {
  if (ideLangOf(name) === 'java') return h(IdeJavaIcon, { kind, size })
  return h(IdeFileBadgeIcon, { letter: ideFileLetter(name), tint: ideTintOf(ideLangOf(name)), size })
}

/** Plus: the composer's attach menu. */
function IdePlusIcon({ size = 16 }) {
  return ideSvg(size, [h('path', { key: 'a', d: 'M8 3.5v9M3.5 8h9' })])
}

/** Chevron: this control opens a menu. */
function IdeChevronDownIcon({ size = 12 }) {
  return ideSvg(size, [h('path', { key: 'a', d: 'M4 6.5 8 10l4-3.5' })])
}

/** Send: an arrow leaving the composer. */
function IdeArrowUpIcon({ size = 16 }) {
  return ideSvg(size, [h('path', { key: 'a', d: 'M8 12.5v-9M4 7.5 8 3.5l4 4' })])
}

/** Stop: the running turn's cancel button. */
function IdeStopMarkIcon({ size = 12 }) {
  return ideSvg(size, [h('rect', { key: 'a', x: 4, y: 4, width: 8, height: 8, rx: 1.6, fill: 'currentColor', stroke: 'none' })])
}

/** Thinking: a speech bubble with a murmur of dots. */
function IdeThinkIcon({ size = 14 }) {
  return ideSvg(size, [
    h('path', { key: 'a', d: 'M3 3.8h10v6.2H7.6L4.8 12.6V10H3z' }),
    h('path', { key: 'b', d: 'M6.1 6.9h.01M8 6.9h.01M9.9 6.9h.01' }),
  ])
}

/** Context injection: a square bracket pair, the "this was supplied" mark. */
function IdeContextIcon({ size = 14 }) {
  return ideSvg(size, [
    h('path', { key: 'a', d: 'M6 3.6H4.2v8.8H6' }),
    h('path', { key: 'b', d: 'M10 3.6h1.8v8.8H10' }),
  ])
}

/** Any other log event: a small flag. */
function IdeNoticeIcon({ size = 14 }) {
  return ideSvg(size, [
    h('path', { key: 'a', d: 'M4.6 2.8v10.4' }),
    h('path', { key: 'b', d: 'M4.6 3.8h7.2L10 6.4l1.8 2.6H4.6z' }),
  ])
}

/** Queue: messages stacked up for the next turn. */
function IdeQueueIcon({ size = 14 }) {
  return ideSvg(size, [
    h('path', { key: 'a', d: 'M3 4.4h10M3 8h10M3 11.6h6' }),
  ])
}

/** Pencil: edit a queued message in place. */
function IdePencilIcon({ size = 14 }) {
  return ideSvg(size, [
    h('path', { key: 'a', d: 'M10.9 2.9 13.1 5.1 6.1 12.1 3.2 12.9l.8-2.9z' }),
    h('path', { key: 'b', d: 'M9.6 4.2 11.8 6.4' }),
  ])
}

/** Trash: remove a queued message. */
function IdeTrashIcon({ size = 14 }) {
  return ideSvg(size, [
    h('path', { key: 'a', d: 'M3.2 4.6h9.6' }),
    h('path', { key: 'b', d: 'M6.2 4.6V3.2h3.6v1.4' }),
    h('path', { key: 'c', d: 'M4.8 4.6 5.4 12.8h5.2l.6-8.2' }),
  ])
}

/** Check: keep the edited queued message. */
function IdeCheckIcon({ size = 14 }) {
  return ideSvg(size, [h('path', { key: 'a', d: 'M3.4 8.5 6.6 11.7 12.6 4.9' })])
}

/** Wrap: fold a long line back into the block's width. */
function IdeWrapIcon({ size = 15 }) {
  return ideSvg(size, [
    h('path', { key: 'a', d: 'M2 4h12M2 8h8.5a2 2 0 0 1 0 4H8' }),
    h('path', { key: 'b', d: 'M9.5 10.5 7.5 12l2 1.5' }),
    h('path', { key: 'c', d: 'M2 12h3' }),
  ])
}

/** Crosshair: reveal the active file in the tree. */
function IdeLocateIcon({ size = 15 }) {
  return ideSvg(size, [
    h('circle', { key: 'c', cx: 8, cy: 8, r: 4.2 }),
    h('path', { key: 'a', d: 'M8 1.6v3M8 11.4v3M1.6 8h3M11.4 8h3' }),
  ])
}

/** Arrow down to a bar: expand every folder. */
function IdeExpandAllIcon({ size = 15 }) {
  return ideSvg(size, [
    h('path', { key: 'a', d: 'M8 2.6v8.2M4.6 7.6 8 11l3.4-3.4' }),
    h('path', { key: 'b', d: 'M3.2 13.4h9.6' }),
  ])
}

/** Arrow up to a bar: collapse every folder. */
function IdeCollapseAllIcon({ size = 15 }) {
  return ideSvg(size, [
    h('path', { key: 'a', d: 'M8 13.4V5.2M4.6 8.4 8 5l3.4 3.4' }),
    h('path', { key: 'b', d: 'M3.2 2.6h9.6' }),
  ])
}

/** Navigation-column toggle: the shell's left panel. */
function IdeSidebarIcon({ size = 15 }) {
  return ideSvg(size, [
    h('rect', { key: 'a', x: 2.2, y: 2.8, width: 11.6, height: 10.4, rx: 1.4 }),
    h('path', { key: 'b', d: 'M6.4 2.8v10.4M9.1 6.2 11 8l-1.9 1.8' }),
  ])
}

/** File-tree visibility toggle. */
function IdeTreeIcon({ size = 15 }) {
  return ideSvg(size, [
    h('rect', { key: 'a', x: 2.2, y: 2.8, width: 11.6, height: 10.4, rx: 1.4 }),
    h('path', { key: 'b', d: 'M6.4 2.8v10.4' }),
  ])
}

/** Refresh / re-read. */
function IdeRefreshIcon({ size = 15 }) {
  return ideSvg(size, [
    h('path', { key: 'a', d: 'M13 8a5 5 0 1 1-1.7-3.8' }),
    h('path', { key: 'b', d: 'M13.2 2.4v2.9h-2.9' }),
  ])
}

/** Conversation bubble. */
function IdeChatIcon({ size = 15 }) {
  return ideSvg(size, [
    h('path', { key: 'a', d: 'M2.6 4.2c0-.8.6-1.4 1.4-1.4h8c.8 0 1.4.6 1.4 1.4v5.2c0 .8-.6 1.4-1.4 1.4H7.6L4.4 13v-2.2c-1 0-1.8-.6-1.8-1.4V4.2Z' }),
  ])
}

/**
 * 窗口条上的返回对话泡泡。
 *
 * 标签页里那颗 13px 的对话泡泡放大到 16 网格（1.25 倍），保持气泡加尾巴
 * 的轮廓不变；旁边两颗 DSH 图标是 1px 描边的 regular 图标，所以这里也用
 * 1px 描边，免得放大后比邻居粗一圈。
 */
function IdeWindowChatIcon({ size = 16 }) {
  return ideSvg(size, [
    h('path', {
      key: 'a',
      d: 'M2.6 4.2c0-.8.6-1.4 1.4-1.4h8c.8 0 1.4.6 1.4 1.4v5.2c0 .8-.6 1.4-1.4 1.4H7.6L4.4 13v-2.2c-1 0-1.8-.6-1.8-1.4V4.2Z',
      transform: 'translate(8 8) scale(1.25) translate(-8 -8)',
      vectorEffect: 'non-scaling-stroke',
    }),
  ], 1)
}


/** Reference jump toggle: a chain link. */
function IdeLinkIcon({ size = 15 }) {
  return ideSvg(size, [
    h('path', { key: 'a', d: 'M6.4 9.6 9.6 6.4' }),
    h('path', { key: 'b', d: 'M7.1 4.6 8.5 3.2a2.6 2.6 0 0 1 3.7 3.7l-1.4 1.4' }),
    h('path', { key: 'c', d: 'M8.9 11.4 7.5 12.8a2.6 2.6 0 0 1-3.7-3.7l1.4-1.4' }),
  ])
}

/** Menu glyphs: arrows, copy, layers and a lock, all 14px on the same grid. */
function IdeMenuArrowLeftIcon({ size = 13 }) {
  return ideSvg(size, [h('path', { key: 'a', d: 'M11 7H3M6.5 3.5 3 7l3.5 3.5' })])
}

function IdeMenuArrowRightIcon({ size = 13 }) {
  return ideSvg(size, [h('path', { key: 'a', d: 'M3 7h8M7.5 3.5 11 7l-3.5 3.5' })])
}

function IdeCopyIcon({ size = 13 }) {
  return ideSvg(size, [
    h('rect', { key: 'a', x: 5, y: 5, width: 6, height: 6, rx: 1.2 }),
    h('path', { key: 'b', d: 'M9 5V3.6A1.6 1.6 0 0 0 7.4 2H3.6A1.6 1.6 0 0 0 2 3.6v3.8A1.6 1.6 0 0 0 3.6 9H5' }),
  ])
}

function IdeLayersIcon({ size = 13 }) {
  return ideSvg(size, [
    h('rect', { key: 'a', x: 2, y: 2, width: 6, height: 6, rx: 1.2 }),
    h('rect', { key: 'b', x: 6, y: 6, width: 6, height: 6, rx: 1.2 }),
  ])
}

function IdeStackIcon({ size = 13 }) {
  return ideSvg(size, [
    h('path', { key: 'a', d: 'M2 5.5 7 3l5 2.5-5 2.5-5-2.5Z' }),
    h('path', { key: 'b', d: 'M2 9 7 11.5 12 9' }),
  ])
}

function IdeDotIcon({ size = 13 }) {
  return ideSvg(size, [
    h('rect', { key: 'a', x: 2, y: 2, width: 10, height: 10, rx: 2.4 }),
    h('circle', { key: 'b', cx: 7, cy: 7, r: 1.8 }),
  ])
}

function IdeLockIcon({ size = 13 }) {
  return ideSvg(size, [
    h('rect', { key: 'a', x: 3, y: 6, width: 8, height: 6, rx: 1.4 }),
    h('path', { key: 'b', d: 'M5 6V4.6a2 2 0 0 1 4 0V6' }),
  ])
}

function IdeAtIcon({ size = 13 }) {
  return ideSvg(size, [
    h('circle', { key: 'a', cx: 7, cy: 7, r: 2 }),
    h('path', { key: 'b', d: 'M9 7v1.2a1.8 1.8 0 0 0 3.6 0V7A5.6 5.6 0 1 0 7 12.6c1 0 1.9-.2 2.6-.6' }),
  ])
}

/** Search Everywhere: a magnifier. */
function IdeSearchIcon({ size = 15 }) {
  return ideSvg(size, [
    h('circle', { key: 'c', cx: 7, cy: 7, r: 4.2 }),
    h('path', { key: 'h', d: 'M10.2 10.2 13.5 13.5' }),
  ])
}

/** Close a tab. */
function IdeCloseIcon({ size = 10 }) {
  return ideSvg(size, [h('path', { key: 'a', d: 'M4 4l8 8M12 4l-8 8' })])
}

/** Live-refresh indicator: a small pulsing dot. */
function IdeLiveDot({ on }) {
  return h('span', {
    className: `iw-live${on ? ' on' : ''}`,
    title: on ? 'live' : 'paused',
    'aria-hidden': 'true',
  })
}

/** Live refresh toggle. */
function IdeLiveIcon({ size = 15 }) {
  return ideSvg(size, [
    h('circle', { key: 'a', cx: 8, cy: 8, r: 2.1 }),
    h('path', { key: 'b', d: 'M8 1.8v1.9M8 12.3v1.9M1.8 8h1.9M12.3 8h1.9' }),
    h('path', { key: 'c', d: 'M3.6 3.6l1.3 1.3M11.1 11.1l1.3 1.3M12.4 3.6l-1.3 1.3M4.9 11.1l-1.3 1.3', opacity: 0.6 }),
  ])
}

/** Navigation back: an arrow pointing left. */
function IdeArrowLeftIcon({ size = 15 }) {
  return ideSvg(size, [
    h('path', { key: 'a', d: 'M10.5 3.5 5.5 8l5 4.5' }),
    h('path', { key: 'b', d: 'M5.5 8h7' }),
  ])
}

/** Navigation forward: an arrow pointing right. */
function IdeArrowRightIcon({ size = 15 }) {
  return ideSvg(size, [
    h('path', { key: 'a', d: 'M5.5 3.5 10.5 8l-5 4.5' }),
    h('path', { key: 'b', d: 'M10.5 8h-7' }),
  ])
}

/** A clock: the Git annotate action. */
function IdeClockIcon({ size = 13 }) {
  return ideSvg(size, [
    h('circle', { key: 'a', cx: 7, cy: 7, r: 5 }),
    h('path', { key: 'b', d: 'M7 4.2V7l2 1.3' }),
  ])
}

/** 分支：一条从下方节点弯到右上方节点的曲线，IDEA 的分支图标。 */
function IdeBranchIcon({ size = 14 }) {
  return ideSvg(size, [
    h('circle', { key: 'a', cx: 4.2, cy: 11.8, r: 1.7 }),
    h('circle', { key: 'b', cx: 11.8, cy: 4.2, r: 1.7 }),
    h('path', { key: 'c', d: 'M4.2 10.1V6.6a2.4 2.4 0 0 1 2.4-2.4h3.5' }),
  ])
}

/** 提交：一条线上的一个圆点。 */
function IdeCommitIcon({ size = 14 }) {
  return ideSvg(size, [
    h('circle', { key: 'a', cx: 8, cy: 8, r: 2.4 }),
    h('path', { key: 'b', d: 'M2.4 8h3.2M10.4 8h3.2' }),
  ])
}

/** 推送：向上的箭头落到一条横线上。 */
function IdePushIcon({ size = 14 }) {
  return ideSvg(size, [
    h('path', { key: 'a', d: 'M8 12.4V4.4' }),
    h('path', { key: 'b', d: 'M4.8 7.6 8 4.4l3.2 3.2' }),
    h('path', { key: 'c', d: 'M3.2 2.8h9.6' }),
  ])
}

/** 更新：向下的箭头落进托盘。 */
function IdePullIcon({ size = 14 }) {
  return ideSvg(size, [
    h('path', { key: 'a', d: 'M8 3.2v8' }),
    h('path', { key: 'b', d: 'M4.8 8 8 11.2 11.2 8' }),
    h('path', { key: 'c', d: 'M3.2 13.2h9.6' }),
  ])
}

/** 合并：两条线汇到一个节点。 */
function IdeMergeIcon({ size = 14 }) {
  return ideSvg(size, [
    h('circle', { key: 'a', cx: 4, cy: 4, r: 1.6 }),
    h('circle', { key: 'b', cx: 4, cy: 12, r: 1.6 }),
    h('circle', { key: 'c', cx: 12, cy: 8, r: 1.6 }),
    h('path', { key: 'd', d: 'M5.6 4.6c2.4.6 4.2 1.8 4.9 4.1' }),
    h('path', { key: 'e', d: 'M5.6 11.4c2.4-.6 4.2-1.8 4.9-4.1' }),
  ])
}

/** 回滚：掉头向下的弯箭头。 */
function IdeRollbackIcon({ size = 14 }) {
  return ideSvg(size, [
    h('path', { key: 'a', d: 'M3 4.2v3.3h3.3' }),
    h('path', { key: 'b', d: 'M3.1 7.2a5.2 5.2 0 1 1 1.3 3.6' }),
  ])
}
