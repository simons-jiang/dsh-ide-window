/**
 * 弹窗拖动：Usage 弹层、调用链、差异/历史/选择器、Search Everywhere、LSP 引导弹窗
 * 都挂在 document 上，拖标题栏就能挪位置，方便一边看代码一边看弹层。
 *
 * 只有「标题栏」是抓手（`.iw-pop-head` / `.iw-palette-handle` / `.iw-setup-title`），
 * 按钮、输入框、列表行照常点击；位置用 `transform` 叠加，不改布局，也永远不会被
 * 拖出视口（四周留 8px）。
 */

/** 可拖动的浮层容器。 */
const IDE_DRAG_DIALOGS = '.iw-pop, .iw-palette, .iw-setup'

/** 浮层里的拖动手柄。 */
const IDE_DRAG_HANDLES = '.iw-pop-head, .iw-palette-handle, .iw-setup-title'

/** 拖出边界时至少留在视口内的像素。 */
const IDE_DRAG_MARGIN = 8

/** 每个浮层当前的拖动偏移；浮层卸载后由 WeakMap 自动回收。 */
const ideDragOffsets = new WeakMap()

/** 进行中的拖动，同一时间只有一个。 */
let ideDragState = null

/**
 * 事件目标是不是「拖动手柄」；点在按钮/输入框/链接/列表行上不算。
 *
 * @returns `{ handle, dialog }`，或 undefined。
 */
function ideDragTarget(event) {
  const target = event?.target
  if (target === null || target === undefined || typeof target.closest !== 'function') return undefined
  const handle = target.closest(IDE_DRAG_HANDLES)
  if (handle === null) return undefined
  if (target.closest('button, input, textarea, select, a, .iw-palette-row')) return undefined
  const dialog = handle.closest(IDE_DRAG_DIALOGS)
  return dialog === null ? undefined : { handle, dialog }
}

/**
 * 让页面上所有弹层都可以拖标题栏（全局只挂一次）。
 *
 * @returns 卸载函数（组件卸载时调用）。
 */
function ideAttachDialogDrag(win = globalThis) {
  const doc = win.document
  if (doc === undefined || doc === null) return () => {}
  const onDown = (event) => {
    if (event.button !== 0) return
    const found = ideDragTarget(event)
    if (found === undefined) return
    const rect = found.dialog.getBoundingClientRect()
    const offset = ideDragOffsets.get(found.dialog) ?? { x: 0, y: 0 }
    ideDragState = {
      ...found,
      startX: event.clientX,
      startY: event.clientY,
      origin: offset,
      left: rect.left - offset.x,
      right: rect.right - offset.x,
      top: rect.top - offset.y,
      bottom: rect.bottom - offset.y,
      moved: false,
    }
    event.preventDefault()
    event.stopPropagation()
  }
  const onMove = (event) => {
    const drag = ideDragState
    if (drag === null) return
    const dx = event.clientX - drag.startX
    const dy = event.clientY - drag.startY
    if (drag.moved !== true && Math.abs(dx) + Math.abs(dy) < 3) return
    drag.moved = true
    const clamp = (value, low, high) => Math.min(Math.max(value, low), Math.max(low, high))
    const x = clamp(drag.origin.x + dx, IDE_DRAG_MARGIN - drag.left, win.innerWidth - IDE_DRAG_MARGIN - drag.right)
    const y = clamp(drag.origin.y + dy, IDE_DRAG_MARGIN - drag.top, win.innerHeight - IDE_DRAG_MARGIN - drag.bottom)
    ideDragOffsets.set(drag.dialog, { x, y })
    drag.dialog.style.transform = `translate(${x}px, ${y}px)`
    drag.handle.style.cursor = 'grabbing'
  }
  const onUp = () => {
    if (ideDragState !== null) ideDragState.handle.style.cursor = ''
    ideDragState = null
  }
  doc.addEventListener('pointerdown', onDown, true)
  win.addEventListener('pointermove', onMove, true)
  win.addEventListener('pointerup', onUp, true)
  win.addEventListener('pointercancel', onUp, true)
  return () => {
    doc.removeEventListener('pointerdown', onDown, true)
    win.removeEventListener('pointermove', onMove, true)
    win.removeEventListener('pointerup', onUp, true)
    win.removeEventListener('pointercancel', onUp, true)
  }
}
